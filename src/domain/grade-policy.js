(function (root) {
  "use strict";
  const clone = (x) => structuredClone(x);
  const digits = (x) =>
    String(x ?? "")
      .replace(/[۰-۹]/g, (c) => c.charCodeAt(0) - 1776)
      .replace(/[٠-٩]/g, (c) => c.charCodeAt(0) - 1632)
      .replace(/[٫،]/g, ".")
      .trim();
  function decimal(x) {
    const [a, e = "0"] = String(x).toLowerCase().split("e"),
      [w, f = ""] = a.split(".");
    let n = BigInt(w + f),
      scale = f.length - Number(e);
    return scale >= 0
      ? { n, d: 10n ** BigInt(scale) }
      : { n: n * 10n ** BigInt(-scale), d: 1n };
  }
  function atLeast(grade, threshold) {
    const minimum = decimal(threshold);
    return grade.n * minimum.d >= minimum.n * grade.d;
  }
  function weightedGrade(practical, theory, weight) {
    return {
      n:
        practical.n * theory.d * weight.n +
        theory.n * practical.d * (100n * weight.d - weight.n),
      d: 100n * weight.d * practical.d * theory.d,
    };
  }
  function decimalText(grade) {
    if (grade.n === 0n) return "0";
    // Both weighted grades and display projections have a power-of-ten denominator.
    const digits = grade.n.toString(),
      scale = grade.d.toString().length - 1,
      exponent = digits.length - scale - 1,
      significant = digits.replace(/0+$/, "");
    if (exponent < -6)
      return (
        significant[0] +
        (significant.length > 1 ? "." + significant.slice(1) : "") +
        "e" +
        exponent
      );
    const padded = digits.padStart(scale + 1, "0"),
      fraction = padded.slice(-scale).replace(/0+$/, "");
    return padded.slice(0, -scale) + (fraction ? "." + fraction : "");
  }
  function quarterAdjustment(raw, theory, weight) {
    const quarter = (4n * raw.n + raw.d - 1n) / raw.d;
    if (quarter * raw.d === 4n * raw.n) return null;
    if (weight.n === 0n) return { quarterRoundingUnavailable: true };
    // Solve the weighted formula for the practical grade, keeping theory fixed.
    const final = { n: quarter, d: 4n },
      practical = practicalForWeightedFinal(final, theory, weight);
    if (practical.n > 20n * practical.d)
      return { quarterRoundingUnavailable: true };
    return { practical, final };
  }
  function defaults(method = "dual", year = "") {
    return {
      version: 1,
      revision: 1,
      method,
      year,
      branch: method === "dual" ? "kardanesh" : "fani",
      grade: "",
      field: "",
      code: "",
      authority: "",
      circularNumber: "",
      circularDate: "",
      reference: "",
      confirmed: false,
      practicalWeight: 70,
      theoryMin: method === "dual" ? 10 : 0,
      practicalMin: 0,
      passMin: 14,
      mostamarMax: 5,
      competencyFactor: 5,
      competencyMin: 2,
      moduleMin: 12,
      continuousStep: 0.5,
      requireGate: false,
      unitCount: 1,
    };
  }
  function validate(p) {
    if (
      p?.modularScope !== undefined &&
      (!["module", "unit"].includes(p.modularScope) ||
        (p.modularScope === "unit" && p.method !== "modular"))
    )
      throw Error("سطح ارزشیابی پودمانی نامعتبر است.");
    if (
      p?.dualConfigurable !== undefined &&
      typeof p.dualConfigurable !== "boolean"
    )
      throw Error("وضعیت تنظیم ضرایب نامعتبر است.");
    if (
      p?.subjectType !== undefined &&
      !["general", "vocational"].includes(p.subjectType)
    )
      throw Error("نوع درس نامعتبر است.");
    if (p?.subjectType === "general" && p.method !== "dual")
      throw Error("درس عمومی نمره مستقیم دارد.");
    if (
      !p ||
      ![1, 2].includes(p.version) ||
      (p.version === 2) !== unitBased(p) ||
      !Number.isSafeInteger(p.revision) ||
      p.revision < 1 ||
      !["dual", "modular"].includes(p.method)
    )
      throw Error("نسخه یا روش ارزشیابی نامعتبر است.");
    if (
      !["kardanesh", "fani"].includes(p.branch) ||
      !["", "10", "11", "12"].includes(p.grade)
    )
      throw Error("شاخه یا پایه نامعتبر است.");
    if ((p.branch === "kardanesh") !== (p.method === "dual"))
      throw Error("کاردانش باید نظری و عملی و فنی‌وحرفه‌ای باید پودمانی باشد.");
    for (const k of [
      "year",
      "field",
      "code",
      "authority",
      "circularNumber",
      "circularDate",
      "reference",
    ])
      if (typeof p[k] !== "string" || p[k].length > 2000)
        throw Error("مشخصات ابلاغیه نامعتبر است: " + k);
    if (
      !/^\d{4}-\d{4}$/.test(p.year) ||
      Number(p.year.slice(5)) - Number(p.year.slice(0, 4)) !== 1
    )
      throw Error("سال تحصیلی مانند 1405-1406 باشد.");
    if (typeof p.confirmed !== "boolean" || typeof p.requireGate !== "boolean")
      throw Error("وضعیت تأیید نامعتبر است.");
    if (p.confirmed && !p.code.trim())
      throw Error("برای تأیید قواعد، کد درس / استاندارد را تکمیل کنید.");
    for (const k of [
      "practicalWeight",
      "theoryMin",
      "practicalMin",
      "passMin",
      "mostamarMax",
      "competencyFactor",
      "competencyMin",
      "moduleMin",
      "continuousStep",
    ])
      if (typeof p[k] !== "number" || !Number.isFinite(p[k]))
        throw Error("عدد قواعد نامعتبر است: " + k);
    if (
      p.practicalWeight < 0 ||
      p.practicalWeight > 100 ||
      [p.theoryMin, p.practicalMin, p.passMin, p.moduleMin].some(
        (x) => x < 0 || x > 20,
      )
    )
      throw Error("وزن باید صفر تا صد و حدنصاب صفر تا بیست باشد.");
    if (
      p.mostamarMax <= 0 ||
      p.mostamarMax > 20 ||
      p.competencyFactor <= 0 ||
      p.mostamarMax + 3 * p.competencyFactor !== 20
    )
      throw Error("حداکثر مستمر + سه برابر ضریب شایستگی باید ۲۰ باشد.");
    if (
      ![1, 2, 3].includes(p.competencyMin) ||
      p.continuousStep <= 0 ||
      p.continuousStep > p.mostamarMax ||
      !Number.isInteger(p.unitCount) ||
      p.unitCount < 1 ||
      p.unitCount > 10
    )
      throw Error("گام مستمر، حد شایستگی یا تعداد واحد نامعتبر است.");
    return true;
  }
  function parse(value, p, field, kind) {
    const text = digits(value);
    if (!text)
      return {
        ok: false,
        message: "برای حذف نمره از دکمه پاک‌کردن استفاده کنید.",
      };
    if (!/^(?:\d{1,2}(?:\.\d{1,6})?|\.\d{1,6})$/.test(text))
      return {
        ok: false,
        message: "عدد معتبر با حداکثر شش رقم اعشار وارد کنید.",
      };
    const v = Number(text);
    const competency = kind === "pod" || kind === "unit";
    let max = 20;
    if (competency) max = field === "c" ? 3 : p.mostamarMax;
    if (v < 0 || v > max)
      return { ok: false, message: "بازه مجاز صفر تا " + max + " است." };
    if (competency && field === "c" && ![1, 2, 3].includes(v))
      return { ok: false, message: "شایستگی فقط ۱، ۲ یا ۳ است." };
    if (competency && field === "m") {
      const a = decimal(v),
        b = decimal(p.continuousStep);
      if ((a.n * b.d) % (a.d * b.n) !== 0n)
        return {
          ok: false,
          message: "نمره مستمر باید مضربی از " + p.continuousStep + " باشد.",
        };
    }
    return { ok: true, value: v };
  }
  function moduleGradeRange(policy) {
    const scale = 1000000n,
      step = decimal(policy.continuousStep),
      maximum = decimal(policy.mostamarMax),
      factor = decimal(policy.competencyFactor);
    // Find the smallest multiple of the configured step that the grade
    // editor can represent with its six-decimal input precision.
    const { n: increment } = reduceGradeFraction(step.n * scale, step.d);
    const top = ((maximum.n * scale) / (maximum.d * increment)) * increment;
    const final = {
      n: top * factor.d + 3n * factor.n * scale,
      d: scale * factor.d,
    };
    return {
      mostamarMax: finiteRatio(top, scale),
      maxGrade: finiteRatio(final.n, final.d),
      usableStep: finiteRatio(increment, scale),
      canPass: atLeast(final, policy.moduleMin),
    };
  }
  function dualSettings(p, { minimumTheory = 10 } = {}) {
    return p.dualConfigurable === true
      ? { ...p, theoryMin: Math.max(minimumTheory, p.theoryMin ?? 0) }
      : {
          ...p,
          practicalWeight: 70,
          theoryMin: minimumTheory,
          practicalMin: 0,
          passMin: 14,
        };
  }
  function dual(
    p,
    practical,
    theory,
    { roundUp = false, truncateFinal = false, minimumTheory = 10 } = {},
  ) {
    if (p.subjectType === "general")
      return {
        final: theory ?? null,
        complete: theory != null,
        passed: null,
        reason: theory == null ? "نمره ثبت نشده است." : "",
      };
    p = dualSettings(p, { minimumTheory });
    if (practical == null || theory == null)
      return {
        final: null,
        passed: null,
        complete: false,
        reason: "هر دو نمره نظری و عملی لازم است.",
      };
    const rawPractical = decimal(practical),
      theoryGrade = decimal(theory),
      weight = decimal(p.practicalWeight),
      raw = weightedGrade(rawPractical, theoryGrade, weight),
      adjustment = roundUp ? quarterAdjustment(raw, theoryGrade, weight) : null,
      practicalGrade = adjustment?.practical || rawPractical,
      finalGrade = roundUp
        ? adjustment?.final || raw
        : truncateFinal
          ? { n: (100n * raw.n) / raw.d, d: 100n }
          : raw,
      final = finiteRatio(finalGrade.n, finalGrade.d),
      practicalPassed = atLeast(practicalGrade, p.practicalMin),
      finalPassed = atLeast(finalGrade, p.passMin),
      reasons = [];
    if (!atLeast(theoryGrade, p.theoryMin))
      reasons.push("نظری کمتر از " + p.theoryMin);
    if (!practicalPassed) reasons.push("عملی کمتر از " + p.practicalMin);
    if (!finalPassed) reasons.push("نهایی کمتر از " + p.passMin);
    let roundingDetails = {};
    if (adjustment?.practical) {
      const adjustedPractical = finiteRatio(practicalGrade.n, practicalGrade.d);
      roundingDetails = {
        rawFinal: finiteRatio(raw.n, raw.d),
        adjustedPractical,
      };
      if (
        !practicalPassed &&
        Number(adjustedPractical.toFixed(6)) >= p.practicalMin
      )
        roundingDetails.adjustedPracticalDisplay =
          Number((practicalGrade.n * 1000000n) / practicalGrade.d) / 1000000;
      if (
        !practicalPassed &&
        gradeWorkbookNumber(adjustedPractical) >= p.practicalMin
      ) {
        const scale = 10n ** 15n;
        roundingDetails.adjustedPracticalWorkbookDisplay = decimalText({
          n: (practicalGrade.n * scale) / practicalGrade.d,
          d: scale,
        });
      }
    } else if (adjustment?.quarterRoundingUnavailable) {
      roundingDetails.quarterRoundingUnavailable = true;
      const inWorkbook = decimal(gradeWorkbookNumber(final));
      if (inWorkbook.n * raw.d !== raw.n * inWorkbook.d) {
        roundingDetails.exactFinal = decimalText(raw);
        if (!finalPassed) roundingDetails.exactFinalBelowMinimum = true;
      }
    } else if (!roundUp && !truncateFinal) {
      const projected = decimal(final);
      if (projected.n * raw.d !== raw.n * projected.d) {
        roundingDetails.exactFinal = decimalText(raw);
        if (!finalPassed) roundingDetails.exactFinalBelowMinimum = true;
      }
    }
    return {
      final,
      ...roundingDetails,
      passed: reasons.length === 0,
      complete: true,
      reason: reasons.join("؛ "),
      threshold: p.passMin,
    };
  }
  function moduleResult(p, g = {}) {
    g = Object.assign(Object.create(null), isDataObject(g) ? g : null);
    const complete = g.m != null && g.c != null;
    if (!complete)
      return {
        final: null,
        passed: null,
        complete: false,
        reason:
          g.m == null && g.c == null
            ? "نمره‌ای ثبت نشده"
            : g.m == null
              ? "مستمر ثبت نشده"
              : "شایستگی ثبت نشده",
      };
    const x = decimal(g.m),
      y = decimal(p.competencyFactor),
      n = x.n * y.d + BigInt(g.c) * y.n * x.d,
      d = x.d * y.d,
      t = decimal(p.moduleMin);
    const final = finiteRatio(n, d),
      belowMinimum = n * t.d < t.n * d,
      shown = decimal(final.toFixed(2)),
      needsExactDisplay = n * shown.d !== shown.n * d,
      reasons = [];
    if (g.c < p.competencyMin) reasons.push("حد شایستگی احراز نشده");
    if (belowMinimum)
      reasons.push(
        (unitBased(p) ? "نمره واحد کار کمتر از " : "نمره پودمان کمتر از ") +
          p.moduleMin,
      );
    return {
      final,
      ...(needsExactDisplay
        ? {
            exactFinal: decimalText({ n, d }),
            ...(belowMinimum ? { exactFinalBelowMinimum: true } : {}),
          }
        : {}),
      passed: !reasons.length,
      complete: true,
      reason: reasons.join("؛ "),
      threshold: p.moduleMin,
    };
  }
  // Retained for validating historical frozen reports that stored lesson totals.
  function moduleAggregate(modules) {
    const present = modules.filter((x) => x.final != null),
      complete = modules.length > 0 && modules.every((x) => x.complete);
    const average = present.length
      ? present.reduce((n, x) => n + x.final, 0) / present.length
      : null;
    const passed = complete ? modules.every((x) => x.passed) : null;
    return {
      complete,
      passed,
      provisionalAverage: average,
      final: passed ? average : null,
      reason: !complete
        ? "پودمان ناقص"
        : passed
          ? ""
          : "نیازمند جبران: " +
            modules
              .filter((x) => !x.passed)
              .map((x) => x.name)
              .join("، "),
    };
  }
  function lesson(p, pods, sid) {
    if (unitBased(p)) {
      const modules = pods.map((pod) => {
        const units = (pod.units || []).map((unit) => {
          const score = ownScoreRecord(unit.competencyScores, sid);
          return {
            id: unit.id,
            name: unit.name,
            inputs: { m: score.m ?? null, c: score.c ?? null },
            ...moduleResult(p, score),
          };
        });
        const complete =
          units.length > 0 && units.every((unit) => unit.complete);
        return {
          id: pod.id,
          name: pod.name,
          units,
          final: null,
          passed: null,
          provisionalAverage: null,
          complete,
          reason: complete ? "" : "واحدهای کار ناقص",
        };
      });
      const complete =
        modules.length > 0 && modules.every((pod) => pod.complete);
      return {
        modules,
        unitBased: true,
        complete,
        final: null,
        passed: null,
        provisionalAverage: null,
        reason: complete ? "" : "واحدهای کار ناقص",
      };
    }
    const modules = pods.map((pod) => ({
      id: pod.id,
      name: pod.name,
      ...moduleResult(p, ownScoreRecord(pod.podScores, sid)),
    }));
    const complete = modules.length > 0 && modules.every((pod) => pod.complete);
    return {
      modules,
      complete,
      final: null,
      passed: null,
      provisionalAverage: null,
      reason: complete ? "" : "پودمان ناقص",
    };
  }
  function unitBased(policy) {
    return policy?.method === "modular" && policy.modularScope === "unit";
  }
  function hasGrades(l) {
    const has = (bank, fields) =>
      Object.values(bank || {}).some((record) =>
        fields.some((field) => record?.[field] != null),
      );
    if (l.gradeMode === "kardanesh") {
      const general = l.gradingPolicy?.subjectType === "general";
      if (
        Object.values(l.assessmentScores || {}).some((bank) =>
          has(bank, general ? ["theory"] : ["practical", "theory"]),
        ) ||
        has(
          l.kardaneshScores,
          general
            ? ["theory", "midtermTheory"]
            : ["practical", "theory", "midtermPractical", "midtermTheory"],
        )
      )
        return true;
    }
    return (l.poudmans || []).some(
      (pod) =>
        has(pod.podScores, ["m", "c"]) ||
        (pod.units || []).some(
          (unit) =>
            has(unit.unitScores, ["m", "p"]) ||
            has(unit.competencyScores, ["m", "c"]),
        ),
    );
  }
  function sessionAffectsGrade(lesson, session) {
    return (
      !lesson.gradingPolicy &&
      lesson.gradeMode !== "kardanesh" &&
      (session.scores || []).some(
        ({ type }) => type === "mostamar" || type === "payani",
      )
    );
  }
  function inactiveAssessments(lesson) {
    const direct = lesson.gradeMode === "kardanesh";
    if (direct && lesson.gradingPolicy?.subjectType !== "general") return [];
    const records = [];
    const add = (bank, stage, practical, theory) => {
      for (const [studentId, score] of Object.entries(bank || {}))
        for (const [key, field] of [
          [practical, "practical"],
          ...(direct ? [] : [[theory, "theory"]]),
        ])
          if (score[key] != null)
            records.push({
              bank,
              key,
              stage,
              studentId,
              field,
              value: score[key],
            });
    };
    for (const [stage, bank] of Object.entries(lesson.assessmentScores || {}))
      add(bank, stage, "practical", "theory");
    add(lesson.kardaneshScores, "midterm", "midtermPractical", "midtermTheory");
    add(lesson.kardaneshScores, "final", "practical", "theory");
    return records;
  }
  function retainInactiveAssessments(lesson) {
    const inactive = inactiveAssessments(lesson);
    if (!inactive.length) return;
    lesson.excludedAssessmentScores ||= [];
    for (const { bank, key, ...record } of inactive) {
      delete bank[record.studentId][key];
      if (!Object.keys(bank[record.studentId]).length)
        delete bank[record.studentId];
      lesson.excludedAssessmentScores.push(record);
    }
  }
  // Descriptive corrections are separate from the historical grading policy.
  function identity(l, year, classroom) {
    const policy = l.gradingPolicy || {},
      metadata = l.courseInfo || {};
    const info = {};
    for (const key of ["year", "grade", "field", "code", "authority"])
      info[key] =
        typeof metadata[key] === "string"
          ? metadata[key]
          : typeof policy[key] === "string"
            ? policy[key]
            : "";
    info.year = year ?? info.year;
    if (!info.grade && ["10", "11", "12"].includes(classroom?.grade))
      info.grade = classroom.grade;
    if (!info.field && typeof classroom?.field === "string")
      info.field = classroom.field;
    info.branch =
      (policy.method || (l.gradeMode === "kardanesh" ? "dual" : "modular")) ===
      "dual"
        ? "kardanesh"
        : "fani";
    return info;
  }
  function freshCopy(l, id, newYear, newId) {
    const next = clone(l);
    next.id = id;
    delete next.excludedAssessmentScores;
    next.kardaneshScores = {};
    if (next.assessmentScores) {
      next.assessmentScores = Object.fromEntries(
        Object.keys(next.assessmentScores).map((slot) => [slot, {}]),
      );
      delete next.kardaneshScores;
    }
    next.courseInfo = identity(l, newYear);
    if (next.usage === "supplemental") {
      delete next.kardaneshScores;
      delete next.assessmentScores;
      delete next.gradingPolicy;
      next.gradeMode = "standard";
      next.poudmans = [];
      return next;
    }
    for (const p of next.poudmans) {
      p.id = newId();
      p.podScores = {};
      for (const u of p.units) {
        u.id = newId();
        u.unitScores = {};
        if (u.competencyScores !== undefined) u.competencyScores = {};
      }
    }
    if (next.gradingPolicy) {
      Object.assign(next.gradingPolicy, next.courseInfo);
      next.gradingPolicy.year = newYear;
      next.gradingPolicy.revision = 1;
      next.gradingPolicy.confirmed = false;
      next.gradingPolicy.circularNumber = "";
      next.gradingPolicy.circularDate = "";
      next.gradingPolicy.reference = "";
    }
    return next;
  }
  function describe(l) {
    if (l.usage === "supplemental")
      return "زنگ مکمل؛ ثبت جلسه برای درس مقصد، بدون کارنامهٔ مستقل";
    if (l.gradingPolicy?.subjectType === "general")
      return "درس عمومی؛ هر مرحله یک نمره از صفر تا بیست";
    const p =
      l.gradingPolicy?.method === "dual"
        ? dualSettings(l.gradingPolicy)
        : l.gradingPolicy;
    if (!p) return "قواعد قبلی — بدون مرجع ابلاغیه";
    return (
      (p.branch === "fani" ? "فنی‌وحرفه‌ای" : "کاردانش") +
      " | پایه " +
      identity(l).grade +
      " | " +
      p.year +
      " | " +
      (p.method === "dual"
        ? "نظری " +
          (100 - p.practicalWeight) +
          "٪ + عملی " +
          p.practicalWeight +
          "٪؛ حد نهایی " +
          p.passMin +
          "، نظری " +
          p.theoryMin +
          "، عملی " +
          p.practicalMin
        : (unitBased(p)
            ? "واحدهای کار پودمان؛ مستمر تا "
            : "پودمانی؛ مستمر تا ") +
          p.mostamarMax +
          " + شایستگی × " +
          p.competencyFactor +
          "؛ حد " +
          p.moduleMin) +
      " | " +
      (p.confirmed ? "قواعد تأییدشده توسط کاربر" : "قواعد پیش‌نویس")
    );
  }
  root.EduPolicy = {
    defaults,
    validate,
    parse,
    moduleGradeRange,
    dual,
    assessment: (p, practical, theory, options = {}) =>
      dual(p, practical, theory, { ...options, roundUp: true }),
    dualSettings,
    moduleResult,
    moduleAggregate,
    unitBased,
    lesson,
    hasGrades,
    sessionAffectsGrade,
    inactiveAssessments,
    retainInactiveAssessments,
    freshCopy,
    identity,
    describe,
    clone,
  };
})(globalThis);
