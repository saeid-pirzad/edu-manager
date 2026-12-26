"use strict";
module.exports = async function postFixFlows() {
  const cases = [],
    record = (id, name, pass, observed = {}) =>
      cases.push({ id, name, pass: !!pass, observed }),
    slots = ["assessment-1", "assessment-2", "assessment-3", "assessment-4"],
    hasRecordedStages = (stages) =>
      stages?.length === slots.length &&
      stages.every(
        (stage, index) =>
          stage.assessmentId === slots[index] &&
          stage.practical === 18 &&
          stage.theory === 12 &&
          stage.rawFinal === undefined &&
          stage.final === 16.2 &&
          stage.exactFinal === undefined &&
          stage.adjustedPractical === undefined,
      ),
    main = () =>
      db.schools
        .find((s) => s.id === "school_a")
        .classes.find((c) => c.id === "class_a")
        .lessons.find((l) => l.id === "lesson_dual"),
    readAll = (store) =>
      new Promise((resolve, reject) => {
        const request = EduV24.test
          .getConnection()
          .transaction(store)
          .objectStore(store)
          .getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      }),
    put = (store, value) =>
      new Promise((resolve, reject) => {
        const tx = EduV24.test.getConnection().transaction(store, "readwrite");
        tx.objectStore(store).put(value);
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error);
      });
  try {
    closeModal();
    for (const [index, value] of [1e-100, Number.MIN_VALUE].entries()) {
      const data = structuredClone(db),
        lesson = data.schools[0].classes[0].lessons[0];
      for (const slot of slots)
        lesson.assessmentScores[slot].student_a = {
          practical: value,
          theory: value,
        };
      const normalized = EduV24.normalizeDB(data),
        row = EduV24.annualGradeRows(
          [
            {
              period: {
                scope: "academic-year",
                year: data.settings.academicYear,
              },
              data: normalized,
            },
          ],
          "school_a",
          "class_a",
          "student_a",
        )[0],
        serialized = JSON.parse(JSON.stringify(row));
      record(
        "P0" + (index + 1),
        "tiny imported inputs retain their precision and serialize a zero final",
        row.final === null &&
          row.components.length === slots.length &&
          serialized.components.length === slots.length &&
          row.components.every(
            (stage, index) =>
              stage.assessmentId === slots[index] &&
              stage.practical === value &&
              stage.theory === value &&
              stage.final === 0 &&
              stage.exactFinal === undefined &&
              stage.adjustedPractical === undefined &&
              serialized.components[index].final === 0,
          ),
        { value, results: row.components.map((stage) => stage.final) },
      );
    }
    const session = db.sessions.find((s) => s.lessonId === "lesson_dual"),
      officialBefore = JSON.stringify(
        EduV24.annualGradeRows(
          [
            {
              period: {
                scope: "academic-year",
                year: db.settings.academicYear,
              },
              data: db,
            },
          ],
          "school_a",
          "class_a",
          "student_a",
        ).find((row) => row.lessonId === "lesson_dual"),
      );
    openSessionModal(session);
    await globalThis.__unlockRecordedSessionForAudit(session.id);
    showSessionPanel("activity");
    for (const value of ["0", "20", "1000"]) {
      const form = document.querySelector(".session-entry-form");
      form.elements.studentId.value = "student_a";
      form.elements.type.value = value === "1000" ? "activity" : "classGrade";
      form.elements.value.value = value;
      form.elements.note.value = "annual audit boundary";
      await addSessionScore({ preventDefault() {}, target: form }, session.id);
      record(
        value === "1000" ? "P05" : value === "0" ? "P03" : "P04",
        "session evidence remains distinct from official assessments",
        getSessionById(session.id).scores.some(
          (s) =>
            s.value === Number(value) &&
            s.type === (value === "1000" ? "activity" : "classGrade"),
        ) &&
          JSON.stringify(
            EduV24.annualGradeRows(
              [
                {
                  period: {
                    scope: "academic-year",
                    year: db.settings.academicYear,
                  },
                  data: db,
                },
              ],
              "school_a",
              "class_a",
              "student_a",
            ).find((row) => row.lessonId === "lesson_dual"),
          ) === officialBefore,
      );
    }
    const corrupt = structuredClone(db);
    corrupt.sessions
      .find((s) => s.id === session.id)
      .scores.push({
        studentId: "student_a",
        type: "classGrade",
        value: 1000,
        note: "",
      });
    let rejected = false;
    try {
      EduV24.normalizeDB(corrupt);
    } catch {
      rejected = true;
    }
    record("P06", "JSON import cannot bypass the class-grade range", rejected);
    const legacy = structuredClone(db);
    legacy.schemaVersion = 25;
    legacy.settings.academicTerm = "\u0627\u0648\u0644";
    for (const school of legacy.schools)
      for (const classroom of school.classes)
        for (const lesson of classroom.lessons) {
          delete lesson.assessmentScores;
          lesson.kardaneshScores = {};
        }
    for (const row of legacy.sessions)
      row.scores = row.scores.filter((s) => s.type !== "classGrade");
    const migrated = EduV24.normalizeDB(legacy);
    record(
      "P07",
      "legacy activity semantics remain readable before annual conversion",
      migrated.schemaVersion === 26 &&
        migrated.sessions.some((s) =>
          s.scores.some((x) => x.type === "activity" && x.value === 1000),
        ),
    );
    const daily = EduPeriodicReports.build(db, {
      mode: "daily",
      date: session.date,
      schoolId: "school_a",
      classId: "class_a",
      studentId: "student_a",
      audience: "parent",
      detailLevel: "full",
    });
    record(
      "P08",
      "reports distinguish class grades from activity points",
      daily.sessions.some((s) =>
        s.marks.some((m) => m.type === "classGrade"),
      ) &&
        generateSessionReportText(
          getSessionById(session.id),
          db.schools[0].classes[0],
          main(),
        ).includes("\u0646\u0645\u0631\u0647 \u06a9\u0644\u0627\u0633\u06cc"),
    );
    closeModal();
    for (const school of db.schools)
      for (const classroom of school.classes)
        for (const lesson of classroom.lessons) {
          if (lesson.gradingPolicy) lesson.gradingPolicy.confirmed = true;
          for (const student of [
            ...classroom.students,
            ...classroom.archivedStudents,
          ])
            if (lesson.gradeMode === "kardanesh") {
              for (const slot of slots)
                lesson.assessmentScores[slot][student.id] = {
                  ...(lesson.gradingPolicy?.subjectType === "general"
                    ? {}
                    : { practical: 18 }),
                  theory: 12,
                };
            } else
              for (const pod of lesson.poudmans) {
                if (lesson.gradingPolicy?.method === "modular") {
                  if (EduPolicy.unitBased(lesson.gradingPolicy))
                    for (const unit of pod.units)
                      unit.competencyScores[student.id] = { m: 2, c: 2 };
                  else pod.podScores[student.id] = { m: 2, c: 2 };
                } else
                  for (const unit of pod.units)
                    unit.unitScores[student.id] = { m: 18, p: 16 };
              }
        }
    const archivedStudent = { id: uid(), name: "هنرجوی انتقال‌یافته" };
    db.schools[0].classes[0].archivedStudents.push(archivedStudent);
    main().assessmentScores[slots[0]][archivedStudent.id] = { practical: 0 };
    main().assessmentScores[slots[1]][archivedStudent.id] = {
      practical: 16.67,
      theory: 10,
    };
    await saveDB();
    const owner = EduV24.getReportContext().id,
      year = EduV24.getReportContext().year,
      beforeReports = (await readAll("reports")).filter(
        (r) => r.workspace === owner,
      ).length;
    const closes = await Promise.allSettled([
        EduV24.finalizePeriod(),
        EduV24.finalizePeriod(),
      ]),
      frozenRows = (await readAll("reports")).filter(
        (r) => r.workspace === owner,
      );
    record(
      "P09",
      "concurrent year closing issues exactly one frozen report",
      EduV24.getReportContext().closed &&
        frozenRows.length === beforeReports + 1,
      {
        settled: closes.map((x) => x.status),
        issued: frozenRows.length - beforeReports,
      },
    );
    const frozen = frozenRows.at(-1),
      grade = frozen.classes[0].students[0].lessons[0];
    record(
      "P10",
      "annual frozen reports save the two-decimal assessment results without aggregate grades",
      frozen.gradeAggregation === "none" &&
        frozen.assessmentRounding === "truncate-2" &&
        frozen.classes[0].students[0].average === null &&
        grade.final === null &&
        grade.passed === null &&
        grade.assessments?.version === 2 &&
        hasRecordedStages(grade.assessments.stages),
    );
    const archivedSnapshot = frozen.classes[0].students.find(
        (student) => student.id === archivedStudent.id,
      ),
      archivedStage = archivedSnapshot?.lessons[0]?.assessments.stages[0],
      archivedCompleted = archivedSnapshot?.lessons[0]?.assessments.stages[1],
      backupWithArchive = await EduV24.snapshotInstallation();
    record(
      "P10-ARCHIVED",
      "incomplete archived grades freeze in the source class without blocking closure",
      archivedSnapshot?.membership === "archived" &&
        archivedSnapshot.lessons.length === 1 &&
        archivedStage?.practical === 0 &&
        archivedStage.theory === null &&
        archivedStage.final === null &&
        archivedStage.complete === false &&
        archivedCompleted?.final === 14.66 &&
        archivedCompleted.exactFinal === undefined &&
        archivedCompleted.passed === true &&
        frozen.studentCoverage === "active-and-archived-grades" &&
        backupWithArchive.requiredFeatures.includes(
          "frozen-archived-grades-v1",
        ) &&
        EduV24.validateFullBackup(backupWithArchive).length > 0,
    );
    await EduV24.showFrozenReport(frozen.id);
    record(
      "P11",
      "annual assessment labels render without aggregate grade or undefined semester fields",
      document
        .getElementById("modalBody")
        .textContent.includes(
          "\u0627\u0631\u0632\u0634\u06cc\u0627\u0628\u06cc",
        ) &&
        !document.querySelector("#modalBody .frozen-average") &&
        !document.getElementById("modalBody").textContent.includes("undefined"),
    );
    {
      closeModal();
      goSchool("school_a");
      goClass("class_a");
      goLesson("lesson_dual");
      setTab("grades");
      const stage = document.querySelector(
        '#lessonGradesArea button[data-stage="assessment-3"]',
      );
      stage?.click();
      for (let attempt = 0; attempt < 80; attempt++) {
        if (stage?.getAttribute("aria-pressed") === "true") break;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      const final = document.querySelector(
          '#lessonGradesArea [data-assessment-final="student_a"]',
        ),
        row = final?.closest(".assessment-student"),
        roundingNote = row?.querySelector("[data-assessment-rounding]"),
        passMark = document.querySelector(
          "#lessonGradesArea .gradebook-pass-mark bdi",
        ),
        fields = [...(row?.querySelectorAll("input[data-grade]") || [])].map(
          (field) => ({
            value: field.value,
            readOnly: field.disabled || field.readOnly,
          }),
        );
      record(
        "P11-CLOSED-GRADEBOOK",
        "switching assessments in a newly closed year retains its issued results and read-only entered grades",
        stage?.getAttribute("aria-pressed") === "true" &&
          final?.dataset.stage === "assessment-3" &&
          final?.textContent === "16.20" &&
          !roundingNote &&
          passMark?.textContent === "۱۴" &&
          fields.map((field) => field.value).join(",") === "18,12" &&
          fields.every((field) => field.readOnly),
        {
          stage: final?.dataset.stage,
          final: final?.textContent,
          fields,
          noteHidden: roundingNote?.hidden,
          passMark: passMark?.textContent,
        },
      );
    }
    const closedCatalog = (await readAll("catalog")).find(
      (item) => item.id === owner,
    );
    const closedAssessment = async () => {
      const { parts } = await EduV24.prepareReportSnapshot({ annual: true });
      return EduV24.annualGradeRows(
        parts,
        "school_a",
        "class_a",
        "student_a",
      ).find((row) => row.lessonId === "lesson_dual").components[0];
    };
    const currentClosure = await closedAssessment();
    const legacyClosure = structuredClone(frozen);
    legacyClosure.assessmentRounding = "quarter-up";
    for (const classroom of legacyClosure.classes)
      for (const student of classroom.students)
        for (const lesson of student.lessons)
          if (lesson.assessments?.version === 2)
            lesson.assessments.stages = lesson.assessments.stages.map(
              ({ assessmentId, practicalWeight, practical, theory }) => ({
                assessmentId,
                practicalWeight,
                practical,
                theory,
                ...EduPolicy.assessment(lesson.policy || {}, practical, theory),
              }),
            );
    const legacyCatalog = { ...closedCatalog };
    delete legacyCatalog.closedReportId;
    let oldClosure;
    try {
      await put("reports", legacyClosure);
      await put("catalog", legacyCatalog);
      oldClosure = await closedAssessment();
    } finally {
      await put("reports", frozen);
      await put("catalog", closedCatalog);
    }
    record(
      "P11-CLOSURE",
      "ordinary reports and their exports follow the issued rule for both older and current closed years",
      closedCatalog.closedReportId === frozen.id &&
        currentClosure.final === 16.2 &&
        oldClosure.final === 16.25 &&
        oldClosure.adjustedPractical !== undefined,
      {
        issuedReport: closedCatalog.closedReportId,
        current: currentClosure.final,
        older: oldClosure.final,
      },
    );
    const historical = structuredClone(frozen);
    historical.id = "legacy_report_without_assessments";
    delete historical.scope;
    delete historical.gradeAggregation;
    delete historical.assessmentRounding;
    delete historical.studentCoverage;
    historical.term = "\u0627\u0648\u0644";
    const oldGrade = {
      ...structuredClone(grade),
      practical: 18,
      theory: 12,
      final: 16.2,
      passed: true,
    };
    delete oldGrade.assessments;
    historical.classes = [
      {
        ...historical.classes[0],
        students: [
          {
            ...historical.classes[0].students[0],
            average: 16.2,
            lessons: [oldGrade],
          },
        ],
      },
    ];
    await put("reports", historical);
    await EduV24.showFrozenReport(historical.id);
    record(
      "P12",
      "historical frozen reports remain readable without invented assessments",
      document
        .getElementById("modalBody")
        .textContent.includes(
          "\u0646\u0633\u062e\u0647 \u0642\u062f\u06cc\u0645\u06cc",
        ),
    );
    const bad = await EduV24.snapshotInstallation();
    bad.stores.reports.find(
      (r) => r.id === frozen.id,
    ).classes[0].students[0].lessons[0].assessments.stages[0].practical = 99;
    let badRejected = false;
    try {
      EduV24.validateFullBackup(bad);
    } catch {
      badRejected = true;
    }
    record(
      "P13",
      "malformed annual frozen inputs cannot enter restore",
      badRejected,
    );
    closeModal();
    await EduV24.reopenPeriod();
    closeModal();
    const openCatalog = (await readAll("catalog")).find(
      (item) => item.id === owner,
    );
    record(
      "P14-REOPEN",
      "reopening removes the current closure reference and resumes current grading while retaining the archive",
      openCatalog.closed === false &&
        !Object.hasOwn(openCatalog, "closedReportId") &&
        (await closedAssessment()).final === 16.2 &&
        (await readAll("reports")).some((item) => item.id === frozen.id),
    );
    const immutable = JSON.stringify(
      (await readAll("reports")).find((r) => r.id === frozen.id),
    );
    main().assessmentScores["assessment-1"].student_a.practical = 19;
    await saveDB();
    record(
      "P14",
      "editing a reopened year does not rewrite issued reports",
      JSON.stringify(
        (await readAll("reports")).find((r) => r.id === frozen.id),
      ) === immutable,
    );
    main().assessmentScores["assessment-1"].student_a.practical = 18;
    await saveDB();
    const other = (await EduV24.snapshotInstallation()).stores.catalog.find(
      (row) => row.year !== year,
    );
    for (const [index, periodIds] of [
      { first: owner, second: owner },
      { first: other?.id, second: owner },
      { first: owner, second: other?.id },
    ].entries()) {
      const snapshot = await EduV24.prepareReportSnapshot({
        annual: true,
        periodIds,
      });
      record(
        "P" + (15 + index),
        "retired semester options cannot redirect the selected annual scope",
        snapshot.parts.length === 1 &&
          snapshot.parts[0].period.id === owner &&
          snapshot.context.members.length === 1,
      );
    }
    state.view = "reports";
    state.reportTab = "annual";
    EduPeriodicReports.selectScope("school_a", "class_a");
    render();
    await new Promise((r) => setTimeout(r, 80));
    const annual = await EduPeriodicReports.generate(),
      gradeRow = (model) =>
        model?.annualGrades.find(
          (row) =>
            row.studentId === "student_a" && row.lessonId === "lesson_dual",
        ),
      hasIndependentGrades = (row) =>
        row?.final === null && hasRecordedStages(row.components);
    record(
      "P18",
      "annual reports use one year owner and all four assessments",
      annual?.periods.length === 1 &&
        annual.periods[0].id === owner &&
        hasIndependentGrades(gradeRow(annual)),
    );
    const note = "Annual year note retained during restore";
    EduPeriodicReports.note(note);
    await EduPeriodicReports.flushNotes?.();
    state.schoolId = "school_a";
    state.classId = "class_a";
    state.lessonId = "lesson_dual";
    await openBulkScoreModal("lesson_dual");
    document.querySelector("#modalBody [data-grade-edit-action]").click();
    let input = document.querySelector(
      '#modalBody [data-grade][data-student="student_a"][data-field$="Practical"]',
    );
    if (!input) throw Error("Annual input missing");
    const field = input.dataset.field,
      slot = "assessment-" + field.match(/assessment([1-4])/)[1];
    input.value = "99";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    const pending = await EduV24.snapshotInstallation();
    EduV24.validateFullBackup(pending);
    record(
      "P19",
      "backup separates invalid raw drafts from durable annual grades",
      pending.gradeDrafts.some(
        (row) =>
          row.workspace === owner &&
          row.entries.some(
            (entry) =>
              entry.sid === "student_a" &&
              entry.field === field &&
              entry.value === "99",
          ),
      ) && main().assessmentScores[slot].student_a.practical === 18,
    );
    record(
      "P20",
      "backup declares the canonical annual schema",
      pending.version === 3 && pending.schemaVersion === 27,
    );
    input.value = "18";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await EduV24.flushDrafts({ strict: true });
    closeModal();
    EduV24.previewFullBackup(pending);
    document.getElementById("fullRestoreConfirmed").checked = true;
    await EduV24.restoreFullBackup();
    record(
      "P21",
      "restored invalid drafts remain review-only in their original assessment",
      EduV24.getReportContext().id === owner &&
        EduV24.test
          .getState()
          .drafts.some(
            (entry) =>
              entry.field === field && entry.value === "99" && entry.review,
          ) &&
        main().assessmentScores[slot].student_a.practical === 18,
    );
    const notes = EduPeriodicReports.getDrafts(owner),
      entry = Object.entries(notes).find(([, value]) => value === note);
    record(
      "P22",
      "report notes retain annual ownership and annual keys",
      !!entry &&
        entry[0].includes("year:" + year + ";academic-year:" + year) &&
        EduV24.getReportContext().notesWorkspaceId === owner,
      { keys: Object.keys(notes) },
    );
    await EduV24.discardDrafts();
    state.view = "reports";
    state.reportTab = "annual";
    EduPeriodicReports.selectScope("school_a", "class_a");
    render();
    await new Promise((r) => setTimeout(r, 80));
    const restored = await EduPeriodicReports.generate();
    record(
      "P23",
      "restored annual reports retain grades and year-scoped notes",
      hasIndependentGrades(gradeRow(restored)) && restored.note === note,
    );
  } catch (error) {
    record("P99", "annual post-fix flow completed", false, {
      error: error.stack || error.message,
    });
  }
  closeModal();
  return cases;
};
