"use strict";

// Immutable historical-report validation; caller supplies domain helpers.
globalThis.EduFrozenReportValidator = Object.freeze({
  hasRecordedGrades(lesson) {
    const hasModuleInputs = (item) =>
      item?.inputs?.m != null || item?.inputs?.c != null;
    if (lesson.assessments?.version === 2)
      return (
        Array.isArray(lesson.assessments.stages) &&
        lesson.assessments.stages.some(
          (stage) => stage?.practical != null || stage?.theory != null,
        )
      );
    if (lesson.policy?.method === "modular")
      return (
        Array.isArray(lesson.modules) &&
        lesson.modules.some((module) =>
          Array.isArray(module?.units)
            ? module.units.some(hasModuleInputs)
            : hasModuleInputs(module),
        )
      );
    return lesson.mostamar != null || lesson.payani != null;
  },
  validate(
    report,
    {
      assertSafeDataTree,
      isDataObject,
      isSafeRecordId,
      weightedKardanesh,
      gradePolicy,
      academicGrades,
    },
  ) {
    const fail = () => {
      throw Error(
        "ساختار کارنامه ثابت معتبر نیست؛ فایل اصلی را برای بررسی نگه دارید.",
      );
    };
    const text = (value) => typeof value === "string" && value.length <= 10000;
    const score = (value) =>
      value == null ||
      (typeof value === "number" &&
        Number.isFinite(value) &&
        value >= 0 &&
        value <= 20);
    const optionalBoolean = (value) =>
      value == null || typeof value === "boolean";
    const derivedPresentationFields = [
      "exactFinal",
      "exactFinalBelowMinimum",
      "adjustedPracticalDisplay",
      "adjustedPracticalWorkbookDisplay",
    ];
    const checkInputs = (item, policy, required = false) => {
      if (item.inputs === undefined && !required) return;
      const inputs = item.inputs;
      if (
        !isDataObject(inputs) ||
        Object.keys(inputs).length !== 2 ||
        !Object.hasOwn(inputs, "m") ||
        !Object.hasOwn(inputs, "c")
      )
        fail();
      for (const field of ["m", "c"])
        if (
          inputs[field] !== null &&
          (typeof inputs[field] !== "number" ||
            !Number.isFinite(inputs[field]) ||
            !gradePolicy.parse(inputs[field], policy, field, "pod").ok)
        )
          fail();
      const expected = gradePolicy.moduleResult(policy, inputs);
      if (
        item.final !== expected.final ||
        item.complete !== expected.complete ||
        item.passed !== expected.passed ||
        ((item.exactFinal !== undefined ||
          item.exactFinalBelowMinimum !== undefined) &&
          (item.exactFinal !== expected.exactFinal ||
            item.exactFinalBelowMinimum !== expected.exactFinalBelowMinimum)) ||
        (required &&
          (item.reason !== expected.reason ||
            item.threshold !== expected.threshold))
      )
        fail();
    };
    assertSafeDataTree(report);
    const independent = report?.gradeAggregation === "none";
    const roundedAssessments = report?.assessmentRounding === "quarter-up";
    const truncateFinal = report?.assessmentRounding === "truncate-2";
    const weightedAssessments =
      report?.assessmentRounding === "exact" || truncateFinal;
    const explicitCalculation = roundedAssessments || weightedAssessments;
    const minimumTheory = report?.vocationalTheoryMinimum ?? 0;
    if (report?.vocationalTheoryMinimum !== undefined && minimumTheory !== 10)
      fail();
    const coversArchivedGrades =
      report?.studentCoverage === "active-and-archived-grades";
    if (
      !isDataObject(report) ||
      !isSafeRecordId(report.id) ||
      !isSafeRecordId(report.workspace) ||
      !text(report.year) ||
      (report.scope === "academic-year"
        ? Object.hasOwn(report, "term")
        : !text(report.term)) ||
      (report.gradeAggregation !== undefined &&
        (!independent || report.scope !== "academic-year")) ||
      (report.assessmentRounding !== undefined &&
        (!independent || !explicitCalculation)) ||
      (report.studentCoverage !== undefined &&
        (!independent || !explicitCalculation || !coversArchivedGrades)) ||
      typeof report.at !== "string" ||
      !Number.isFinite(Date.parse(report.at)) ||
      !Array.isArray(report.classes)
    )
      fail();
    let hasArchivedStudent = false;
    for (const c of report.classes) {
      if (
        !isDataObject(c) ||
        !text(c.school) ||
        !text(c.name) ||
        !Array.isArray(c.students)
      )
        fail();
      const students = new Set();
      for (const st of c.students) {
        const archived = st?.membership === "archived";
        if (
          !isDataObject(st) ||
          !isSafeRecordId(st.id) ||
          students.has(st.id) ||
          !text(st.name) ||
          (st.code !== undefined && !text(st.code)) ||
          !score(st.average) ||
          (independent && st.average !== null) ||
          !Array.isArray(st.lessons) ||
          (st.membership !== undefined &&
            (!coversArchivedGrades || !archived || !st.lessons.length))
        )
          fail();
        hasArchivedStudent ||= archived;
        students.add(st.id);
        const lessons = new Set();
        for (const l of st.lessons) {
          if (
            !isDataObject(l) ||
            !isSafeRecordId(l.id) ||
            lessons.has(l.id) ||
            !text(l.name) ||
            (l.mode !== undefined &&
              !["standard", "kardanesh"].includes(l.mode)) ||
            !optionalBoolean(l.passed) ||
            (l.reason !== undefined && !text(l.reason)) ||
            (l.teacher !== undefined && !text(l.teacher)) ||
            (l.policy != null && !isDataObject(l.policy)) ||
            (l.courseInfo != null && !isDataObject(l.courseInfo)) ||
            (independent &&
              l.mode === "kardanesh" &&
              l.assessments?.version !== 2) ||
            [
              "practical",
              "theory",
              "mostamar",
              "payani",
              "final",
              "threshold",
            ].some((key) => !score(l[key])) ||
            (archived && !EduFrozenReportValidator.hasRecordedGrades(l))
          )
            fail();
          lessons.add(l.id);
          if (
            l.policy?.version !== undefined ||
            (independent && l.policy != null)
          ) {
            if (!gradePolicy || ![1, 2].includes(l.policy.version)) fail();
            gradePolicy.validate(l.policy);
            if ((l.policy.method === "dual") !== (l.mode === "kardanesh"))
              fail();
          }
          if (l.assessments !== undefined) {
            if (
              l.mode !== "kardanesh" ||
              !isDataObject(l.assessments) ||
              ![1, 2].includes(l.assessments.version)
            )
              fail();
            const annual = l.assessments.version === 2;
            if (
              annual &&
              (!Array.isArray(l.assessments.stages) ||
                l.assessments.stages.length !== 4)
            )
              fail();
            for (const [index, stage] of (annual
              ? [0, 1, 2, 3]
              : ["midterm", "final"]
            ).entries()) {
              const r = annual
                ? l.assessments.stages[stage]
                : l.assessments[stage];
              if (!isDataObject(r)) fail();
              if (
                annual &&
                (r.assessmentId !== "assessment-" + (index + 1) ||
                  r.practicalWeight !==
                    (l.policy?.dualConfigurable === true
                      ? l.policy.practicalWeight
                      : 70))
              )
                fail();
              if (
                !score(r.practical) ||
                !score(r.theory) ||
                (!archived &&
                  l.policy?.subjectType !== "general" &&
                  r.practical == null) ||
                (explicitCalculation &&
                  l.policy?.subjectType === "general" &&
                  r.practical !== null) ||
                (!archived && r.theory == null) ||
                (archived &&
                  (r.practical === undefined || r.theory === undefined)) ||
                !score(r.final) ||
                (!archived && r.complete !== true) ||
                (r.reason !== undefined && !text(r.reason)) ||
                !score(r.threshold)
              )
                fail();
              if (l.policy?.dualConfigurable === true) {
                if (!gradePolicy || l.policy.method !== "dual") fail();
                gradePolicy.validate(l.policy);
              }
              if (roundedAssessments && !gradePolicy?.assessment) fail();
              if (weightedAssessments && !gradePolicy?.dual) fail();
              const expected = roundedAssessments
                ? gradePolicy.assessment(
                    l.policy ?? { dualConfigurable: false },
                    r.practical,
                    r.theory,
                    { minimumTheory },
                  )
                : weightedAssessments || l.policy?.dualConfigurable === true
                  ? gradePolicy.dual(l.policy ?? {}, r.practical, r.theory, {
                      truncateFinal,
                      minimumTheory,
                    })
                  : l.policy?.subjectType === "general"
                    ? { final: r.theory, passed: null }
                    : weightedKardanesh(r.practical, r.theory, {
                        minimumTheory,
                      });
              if (explicitCalculation) {
                const resultFields = Object.keys(expected),
                  hasDerivedPresentation = derivedPresentationFields.some(
                    (field) => Object.hasOwn(r, field),
                  ),
                  allowedFields = new Set([
                    "assessmentId",
                    "practicalWeight",
                    "practical",
                    "theory",
                    ...resultFields,
                  ]);
                if (
                  resultFields.some(
                    (field) =>
                      r[field] !== expected[field] &&
                      (hasDerivedPresentation ||
                        !derivedPresentationFields.includes(field)),
                  ) ||
                  Object.keys(r).some((field) => !allowedFields.has(field))
                )
                  fail();
                continue;
              }
              if (
                r.final !== expected.final ||
                r.passed !== expected.passed ||
                r.adjustedPractical !== expected.adjustedPractical ||
                r.rawFinal !== expected.rawFinal ||
                r.quarterRoundingUnavailable !==
                  expected.quarterRoundingUnavailable
              )
                fail();
              if (
                r.threshold != null &&
                r.threshold !==
                  (l.policy?.subjectType === "general"
                    ? null
                    : l.policy?.dualConfigurable === true
                      ? l.policy.passMin
                      : 14)
              )
                fail();
            }
            if (annual) {
              if (!independent && !academicGrades) fail();
              const expected = independent
                ? { final: null, passed: null }
                : academicGrades.annual(l.assessments.stages, {
                    general: l.policy?.subjectType === "general",
                    threshold:
                      l.policy?.dualConfigurable === true
                        ? l.policy.passMin
                        : 14,
                  });
              if (
                l.practical !== null ||
                l.theory !== null ||
                l.final !== expected.final ||
                l.passed !== expected.passed
              )
                fail();
            } else if (
              l.practical !== l.assessments.final.practical ||
              l.theory !== l.assessments.final.theory ||
              l.final !== l.assessments.final.final ||
              l.passed !== l.assessments.final.passed
            )
              fail();
          }
          if (l.modules != null) {
            if (
              !Array.isArray(l.modules) ||
              (independent && l.policy?.method !== "modular")
            )
              fail();
            const modules = new Set();
            for (const m of l.modules) {
              if (
                !isDataObject(m) ||
                !isSafeRecordId(m.id) ||
                modules.has(m.id) ||
                !text(m.name) ||
                !score(m.final) ||
                !optionalBoolean(m.passed) ||
                !optionalBoolean(m.complete) ||
                (m.reason !== undefined && !text(m.reason))
              )
                fail();
              modules.add(m.id);
            }
          }
          if (
            l.unitBased === true ||
            l.policy?.modularScope === "unit" ||
            l.modules?.some((module) => module.units !== undefined)
          ) {
            if (
              !gradePolicy ||
              !gradePolicy.unitBased(l.policy) ||
              l.policy.version !== 2
            )
              fail();
          }
          if (
            [1, 2].includes(l.policy?.version) &&
            l.policy.method === "modular"
          ) {
            if (
              !gradePolicy ||
              l.mode !== "standard" ||
              !Array.isArray(l.modules) ||
              !l.modules.length
            )
              fail();
            gradePolicy.validate(l.policy);
            if (gradePolicy.unitBased(l.policy)) {
              if (
                l.unitBased !== true ||
                l.final !== null ||
                l.passed !== null ||
                l.provisionalAverage != null ||
                l.mostamar != null ||
                l.payani != null ||
                l.practical != null ||
                l.theory != null
              )
                fail();
              const unitIds = new Set();
              for (const module of l.modules) {
                if (
                  !Array.isArray(module.units) ||
                  module.inputs !== undefined ||
                  module.final !== null ||
                  module.passed !== null ||
                  module.provisionalAverage != null ||
                  (independent &&
                    (!module.units.length || (!archived && !module.complete)))
                )
                  fail();
                for (const unit of module.units) {
                  if (
                    !isDataObject(unit) ||
                    !isSafeRecordId(unit.id) ||
                    unitIds.has(unit.id) ||
                    !text(unit.name) ||
                    !score(unit.final) ||
                    typeof unit.complete !== "boolean" ||
                    !optionalBoolean(unit.passed) ||
                    !text(unit.reason)
                  )
                    fail();
                  unitIds.add(unit.id);
                  checkInputs(unit, l.policy, true);
                }
                if (
                  module.complete !==
                  (module.units.length > 0 &&
                    module.units.every((unit) => unit.complete))
                )
                  fail();
              }
              if (l.complete !== l.modules.every((module) => module.complete))
                fail();
              continue;
            }
            for (const module of l.modules) {
              if (
                typeof module.complete !== "boolean" ||
                (module.complete
                  ? module.final == null || typeof module.passed !== "boolean"
                  : module.final != null || module.passed != null) ||
                (module.passed === true && module.final < l.policy.moduleMin)
              )
                fail();
              checkInputs(module, l.policy, independent);
            }
            if (independent) {
              if (
                l.final !== null ||
                l.passed !== null ||
                l.provisionalAverage != null ||
                (!archived && l.modules.some((module) => !module.complete))
              )
                fail();
            } else {
              // Older snapshots may lack raw inputs. Validate their aggregate.
              const expected = gradePolicy.moduleAggregate(l.modules);
              if (l.final !== expected.final || l.passed !== expected.passed)
                fail();
            }
          }
        }
        // Old reports can contain historical averages calculated by a previous
        // method. Only enforce the current contract for fully policy-based data.
        if (
          !independent &&
          st.lessons.length &&
          st.lessons.every(
            (lesson) =>
              [1, 2].includes(lesson.policy?.version) &&
              ["dual", "modular"].includes(lesson.policy.method),
          )
        ) {
          const averagedLessons = st.lessons.filter(
            (lesson) => !gradePolicy.unitBased(lesson.policy),
          );
          const average =
            averagedLessons.length &&
            averagedLessons.every((lesson) => lesson.final != null)
              ? averagedLessons.reduce((sum, lesson) => sum + lesson.final, 0) /
                averagedLessons.length
              : null;
          if (st.average !== average) fail();
        }
      }
    }
    if (coversArchivedGrades && !hasArchivedStudent) fail();
    return true;
  },
});
