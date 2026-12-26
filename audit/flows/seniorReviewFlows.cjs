"use strict";
module.exports = async function seniorReviewFlows() {
  const results = [],
    record = (id, name, pass, observed = {}) =>
      results.push({ id, name, pass: !!pass, observed }),
    original = structuredClone(db),
    slots = ["assessment-1", "assessment-2", "assessment-3", "assessment-4"],
    main = (data) =>
      data.schools
        .find((s) => s.id === "school_a")
        .classes.find((c) => c.id === "class_a")
        .lessons.find((l) => l.id === "lesson_dual"),
    parts = (data) => [
      {
        period: {
          id: EduV24.getReportContext().id,
          scope: "academic-year",
          year: data.settings.academicYear,
        },
        data,
      },
    ];
  try {
    for (const [id, value, final] of [
      ["R01", 1e-100, 0],
      ["R02", 13.999999, 13.99],
    ]) {
      const data = structuredClone(original);
      for (const slot of slots)
        main(data).assessmentScores[slot].student_a = {
          practical: value,
          theory: value,
        };
      const row = EduV24.annualGradeRows(
        parts(EduV24.normalizeDB(data)),
        "school_a",
        "class_a",
        "student_a",
      ).find((x) => x.lessonId === "lesson_dual");
      record(
        id,
        "each assessment preserves finite raw inputs and two-decimal results below the pass threshold",
        row.final === null &&
          row.passed === null &&
          row.components.length === 4 &&
          row.components.every(
            (stage) =>
              stage.practical === value &&
              stage.theory === value &&
              stage.final === final &&
              stage.exactFinal === undefined &&
              stage.adjustedPractical === undefined &&
              stage.passed === false,
          ),
        { components: row.components },
      );
    }
    const legacy = structuredClone(original),
      technicalLesson = legacy.schools[0].classes[0].lessons.find(
        (l) => l.id === "lesson_modular",
      );
    delete technicalLesson.gradingPolicy;
    for (const pod of technicalLesson.poudmans) delete pod.podScores;
    technicalLesson.poudmans[0].units[0].unitScores.student_a = {
      m: 18,
      p: 16,
    };
    const data = EduV24.normalizeDB(legacy),
      technical = EduV24.annualTechnicalRows(
        parts(data),
        "school_a",
        "class_a",
        "student_a",
      ),
      model = EduPeriodicReports.build(data, {
        mode: "annual",
        date: "2026-10-25",
        schoolId: "school_a",
        classId: "class_a",
        studentId: "student_a",
        audience: "parent",
        detailLevel: "summary",
      });
    model.technicalGrades = technical;
    record(
      "R03",
      "legacy unit calculations remain visible inside annual reports",
      technical.every(
        (row) =>
          row.final === null ||
          (EduPeriodicReports.documentHtml(model).includes(
            EduV24.finalText(row),
          ) &&
            EduPeriodicReports.textReport(model).includes(
              EduV24.finalText(row),
            )),
      ),
    );
    const before = EduV24.getReportContext(),
      annual = await EduV24.prepareReportSnapshot({ annual: true });
    record(
      "R04",
      "annual reports use exactly the selected year owner",
      annual.parts.length === 1 &&
        annual.parts[0].period.id === before.id &&
        annual.parts[0].period.scope === "academic-year" &&
        !Object.hasOwn(annual.parts[0].period, "term"),
    );
    for (const slot of slots) main(db).assessmentScores[slot] = {};
    for (const slot of ["assessment-2", "assessment-4"])
      for (const student of db.schools[0].classes[0].students)
        main(db).assessmentScores[slot][student.id] = {
          practical: 18,
          theory: 12,
        };
    await saveDB();
    await EduV24.finalizePeriod();
    record(
      "R05",
      "year closing never fabricates missing assessment inputs",
      !EduV24.getReportContext().closed &&
        EduV24.annualGradeRows(
          parts(db),
          "school_a",
          "class_a",
          "student_a",
        ).find((row) => row.lessonId === "lesson_dual").complete === false,
    );
    closeModal();
    state.schoolId = "school_a";
    state.classId = "class_a";
    state.lessonId = "lesson_dual";
    await openBulkScoreModal("lesson_dual");
    document.querySelector("#modalBody [data-grade-edit-action]").click();
    const input = document.querySelector(
      '#modalBody [data-grade][data-student="student_a"][data-field$="Practical"]',
    );
    if (!input) throw Error("Annual practical input missing");
    input.value = "99";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    let backupError = "";
    try {
      await EduV24.snapshotInstallation();
    } catch (e) {
      backupError = e.message;
    }
    record(
      "R06",
      "a durable backup remains available with an invalid uncommitted assessment",
      !backupError,
      { backupError },
    );
    input.value = "18";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await EduV24.flushDrafts({ strict: true });
    closeModal();
    goSchool("school_a");
    goClass("class_a");
    goLesson("lesson_modular");
    const form = document.querySelector(".session-create-form"),
      existing = db.sessions.find((x) => x.lessonId === "lesson_dual");
    form.elements.date.value = existing.date;
    form.elements.date.dispatchEvent(new Event("change", { bubbles: true }));
    const bell = String(existing.period + 1);
    if (![...form.elements.period.options].some((o) => o.value === bell))
      form.elements.period.add(new Option("Audit occupied bell", bell));
    form.elements.period.value = bell;
    const oldConfirm = window.confirm;
    let confirmation = "",
      conflictError = "";
    window.confirm = (message) => {
      confirmation = message;
      return true;
    };
    try {
      await addManualSession(
        { preventDefault() {}, target: form },
        "lesson_modular",
      );
    } catch (e) {
      conflictError = e.message;
    } finally {
      window.confirm = oldConfirm;
    }
    record(
      "R07",
      "starting a lesson cannot silently open another lesson's session",
      conflictError.includes(
        "\u062a\u062f\u0627\u062e\u0644 \u062c\u0644\u0633\u0647",
      ) &&
        !confirmation &&
        document.getElementById("modal").classList.contains("hidden"),
      { conflictError },
    );
    closeModal();
    const count = getSessionById(existing.id).scores.length;
    openSessionModal(getSessionById(existing.id));
    await globalThis.__unlockRecordedSessionForAudit(existing.id);
    showSessionPanel("activity");
    const activity = document.querySelector(".session-entry-form");
    activity.elements.studentId.value = "student_a";
    activity.elements.type.value = "classGrade";
    activity.elements.value.value = "1000";
    activity.elements.note.value = "";
    let error = "";
    try {
      await addSessionScore(
        { preventDefault() {}, target: activity },
        existing.id,
      );
    } catch (e) {
      error = e.message;
    }
    record(
      "R08",
      "a class grade cannot bypass its 0-20 range",
      !!error && getSessionById(existing.id).scores.length === count,
      { error },
    );
    closeModal();
  } catch (error) {
    record("R99", "annual senior review completed", false, {
      error: error.stack || error.message,
    });
  }
  return results;
};
