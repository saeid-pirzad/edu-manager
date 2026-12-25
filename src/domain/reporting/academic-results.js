(function (root) {
  "use strict";

  // Pure academic report calculations. Callers supply scoped, validated data;
  // this module never reads a workspace, storage, selection or report DOM.
  function settings(lesson) {
    return lesson.gradingPolicy?.method === "dual"
      ? root.EduPolicy.dualSettings(lesson.gradingPolicy)
      : {
          practicalWeight: 70,
          theoryMin: 0,
          practicalMin: 0,
          passMin: 14,
        };
  }

  function weights(lesson) {
    return weightsForPractical(settings(lesson).practicalWeight);
  }
  function weightsForPractical(practical) {
    if (!Number.isFinite(practical)) return { practical: null, theory: null };
    const weight = fraction(practical);
    return {
      practical,
      theory: finiteRatio(100n * weight.d - weight.n, weight.d),
    };
  }

  function assessment(
    lesson,
    studentId,
    stage = "final",
    { fallbackPolicy = null, roundUp = true } = {},
  ) {
    const annualStage = /^assessment-[1-4]$/.test(stage);
    if (!["midterm", "final"].includes(stage) && !annualStage)
      throw Error("مرحله ارزشیابی نامعتبر است.");
    const grade = ownScoreRecord(
        annualStage
          ? lesson?.assessmentScores?.[stage]
          : lesson?.kardaneshScores,
        studentId,
      ),
      policy = lesson.gradingPolicy || fallbackPolicy,
      practical =
        policy?.subjectType === "general"
          ? null
          : (grade[stage === "midterm" ? "midtermPractical" : "practical"] ??
            null),
      theory = grade[stage === "midterm" ? "midtermTheory" : "theory"] ?? null;
    if (annualStage)
      return {
        practical,
        theory,
        ...(roundUp
          ? root.EduPolicy.assessment(policy || {}, practical, theory)
          : root.EduPolicy.dual(policy || {}, practical, theory)),
      };
    if (policy?.method === "dual" || policy?.subjectType === "general")
      return {
        practical,
        theory,
        ...root.EduPolicy.dual(policy, practical, theory),
      };

    // Historical teacher assessments have no policy explanation field and
    // always expose threshold 14, including incomplete assessments. Preserve
    // that DTO while using the same exact fixed 70/30 policy calculation.
    const { final, passed } = root.EduPolicy.dual(
      { dualConfigurable: false },
      practical,
      theory,
    );
    return {
      practical,
      theory,
      final,
      passed,
      complete: practical !== null && theory !== null,
      threshold: 14,
    };
  }

  function fraction(value) {
    const [mantissa, exponent = "0"] = String(value).toLowerCase().split("e"),
      negative = mantissa.startsWith("-"),
      [whole, decimal = ""] = mantissa.replace("-", "").split(".");
    const n = BigInt(whole + decimal) * (negative ? -1n : 1n),
      scale = decimal.length - Number(exponent);
    return scale >= 0
      ? { n, d: 10n ** BigInt(scale) }
      : { n: n * 10n ** BigInt(-scale), d: 1n };
  }

  // Historical frozen reports store the former four-stage lesson total.
  function annual(components, { general = false, threshold = 14 } = {}) {
    if (!Array.isArray(components) || components.length !== 4)
      throw Error("نتیجهٔ سالانه به چهار مرحلهٔ ارزشیابی نیاز دارد.");
    const complete = components.every((item) => item.complete);
    let final = null,
      passed = null;
    if (complete) {
      let total = { n: 0n, d: 1n };
      // Compute from raw inputs, not rounded/displayed stage results. Keeping
      // the rational sum preserves imported tiny values and exact thresholds.
      for (const item of components) {
        const p = fraction(general ? 0 : item.practical),
          t = fraction(item.theory),
          weight = fraction(item.practicalWeight),
          n = general
            ? t.n
            : weight.n * p.n * t.d + (100n * weight.d - weight.n) * t.n * p.d,
          d = general ? t.d : 100n * weight.d * p.d * t.d;
        total = reduceGradeFraction(total.n * d + n * total.d, total.d * d);
      }
      final = finiteRatio(total.n, total.d * 4n);
      const minimum = fraction(threshold);
      passed = general ? null : total.n * minimum.d >= minimum.n * total.d * 4n;
    }
    return { complete, final, passed, threshold: general ? null : threshold };
  }

  function modular(lesson, studentId) {
    return root.EduPolicy.lesson(
      lesson.gradingPolicy,
      lesson.poudmans,
      studentId,
    );
  }

  root.EduReportGrades = Object.freeze({
    stages: (annual = true) =>
      [
        { term: "اول", stage: "midterm", label: "میان‌ترم اول" },
        { term: "اول", stage: "final", label: "پایان‌ترم اول" },
        { term: "دوم", stage: "midterm", label: "میان‌ترم دوم" },
        { term: "دوم", stage: "final", label: "پایان‌ترم دوم" },
      ].map((item, index) => ({
        ...item,
        assessmentId: "assessment-" + (index + 1),
        label: annual
          ? "ارزشیابی " + (index + 1).toLocaleString("fa-IR")
          : item.label,
      })),
    settings,
    weights,
    weightsForPractical,
    assessment,
    practicalForResult(result, { display = false, workbook = false } = {}) {
      const adjusted = result?.adjustedPractical;
      if (adjusted == null) return result?.practical ?? null;
      if (workbook) return result.adjustedPracticalWorkbookDisplay ?? adjusted;
      return display
        ? (result.adjustedPracticalDisplay ?? Number(adjusted.toFixed(6)))
        : adjusted;
    },
    withAssessmentPrecision(result, policy) {
      if (
        !result?.quarterRoundingUnavailable &&
        result?.adjustedPractical == null
      )
        return result;
      const precision = root.EduPolicy.assessment(
        policy || {},
        result.practical,
        result.theory,
      );
      return {
        ...result,
        exactFinal: precision.exactFinal,
        exactFinalBelowMinimum: precision.exactFinalBelowMinimum,
        adjustedPracticalDisplay: precision.adjustedPracticalDisplay,
        adjustedPracticalWorkbookDisplay:
          precision.adjustedPracticalWorkbookDisplay,
      };
    },
    finalForWorkbook(result, formatFinal) {
      if (result?.complete !== true || !Number.isFinite(result.final))
        return null;
      if (result.exactFinal != null)
        return result.exactFinal === String(result.final) &&
          gradeWorkbookNumber(result.final) === result.final
          ? result.final
          : formatFinal(result);
      if (result.quarterRoundingUnavailable) return result.final;
      const display = formatFinal(result);
      return display === result.final.toFixed(2) ? result.final : display;
    },
    directForWorkbook(value) {
      if (!Number.isFinite(value)) return null;
      return gradeWorkbookNumber(value) === value ? value : String(value);
    },
    annual,
    modular,
  });
})(globalThis);
