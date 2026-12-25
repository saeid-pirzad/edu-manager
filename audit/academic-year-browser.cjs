"use strict";
const { main } = require("./data-integrity.cjs");

async function annualFlow() {
  const cases = [],
    check = (id, name, pass, details = {}) =>
      cases.push({ id: "YEAR-" + id, name, pass: !!pass, ...details });
  document.getElementById("pwaWelcomeLater")?.click();
  const initial = EduV24.test.getState();
  check(
    "initial",
    "fresh install owns an academic year without semester identity",
    initial.db.schemaVersion === 27 &&
      initial.workspace.scope === "academic-year" &&
      !Object.hasOwn(initial.workspace, "term") &&
      !Object.hasOwn(initial.db.settings, "academicTerm"),
  );
  const year = "1405-1406",
    now = new Date().toISOString();
  const legacy = (kind) => {
    const data = defaultDB();
    data.schemaVersion = 26;
    data.settings.academicYear = year;
    data.settings.academicTerm = kind === "first" ? "اول" : "دوم";
    const policy = EduPolicy.defaults("dual", year);
    policy.code = "C01";
    policy.confirmed = true;
    data.schools = [
      {
        id: "school_a",
        name: "مدرسهٔ آزمون",
        classes: [
          {
            id: "class_a",
            name: "کلاس آزمون",
            students: [
              { id: "student_a", name: "هنرجوی اول", code: "001" },
              { id: "student_b", name: "هنرجوی دوم", code: "002" },
            ],
            archivedStudents: [
              { id: "student_z", name: "هنرجوی بایگانی", code: "003" },
            ],
            lessons: [
              {
                id: "lesson_dual",
                name: "درس عملی و نظری",
                teacher: "دبیر",
                gradeMode: "kardanesh",
                gradingPolicy: policy,
                weightMostamar: 40,
                weightPayani: 60,
                poudmans: [],
                kardaneshScores: {
                  student_a: {
                    practical: kind === "first" ? 0 : 20,
                    theory: 18,
                    midtermPractical: 14,
                    midtermTheory: 16,
                  },
                },
              },
            ],
          },
        ],
      },
    ];
    const classroom = data.schools[0].classes[0];
    const generalPolicy = { ...policy, code: "G01", subjectType: "general" };
    classroom.lessons.push({
      id: "lesson_general",
      name: "درس عمومی",
      gradeMode: "kardanesh",
      gradingPolicy: generalPolicy,
      weightMostamar: 40,
      weightPayani: 60,
      poudmans: [],
      kardaneshScores: {
        student_a: {
          midtermTheory: kind === "first" ? 0 : 15,
          theory: kind === "first" ? 20 : 18,
        },
      },
    });
    for (const unitBased of [false, true]) {
      const modularPolicy = {
        ...EduPolicy.defaults("modular", year),
        code: unitBased ? "U01" : "F01",
        confirmed: true,
        ...(unitBased
          ? { version: 2, modularScope: "unit", unitCount: 2 }
          : {}),
      };
      classroom.lessons.push({
        id: unitBased ? "lesson_units" : "lesson_modular",
        name: unitBased ? "درس واحد کار" : "درس پودمانی",
        gradeMode: "standard",
        gradingPolicy: modularPolicy,
        kardaneshScores: {},
        weightMostamar: 40,
        weightPayani: 60,
        poudmans: [
          {
            id: unitBased ? "pod_units" : "pod_a",
            name: "پودمان اول",
            podScores: unitBased
              ? {}
              : { student_a: { m: 0, c: 2, gate: false } },
            units: (unitBased ? [1, 2] : [1]).map((n) => ({
              id: (unitBased ? "work_" : "unit_a_") + n,
              name: "واحد " + n,
              unitScores: {},
              ...(unitBased
                ? {
                    competencyScores: {
                      student_a: { m: n === 1 ? 4 : 0, c: n === 1 ? 3 : 2 },
                    },
                  }
                : {}),
            })),
          },
        ],
      });
    }
    classroom.lessons.push({
      id: "lesson_legacy",
      name: "سابقهٔ واحدی",
      gradeMode: "standard",
      kardaneshScores: {},
      weightMostamar: 40,
      weightPayani: 60,
      poudmans: [
        {
          id: "pod_legacy",
          name: "بخش قدیمی",
          units: [
            {
              id: "unit_legacy",
              name: "واحد قدیمی",
              unitScores: { student_a: { m: 10, p: 14 } },
            },
          ],
        },
      ],
    });
    const other = structuredClone(classroom.lessons[0]);
    other.id = "lesson_other";
    other.kardaneshScores = {};
    data.schools.push({
      id: "school_b",
      name: "مدرسه دوم",
      classes: [
        {
          id: "class_b",
          name: "کلاس دوم",
          students: [{ id: "student_other", name: "هنرجوی دیگر", code: "010" }],
          archivedStudents: [],
          lessons: [other],
        },
      ],
    });
    data.masterSchedule = {
      "0-0-all": {
        schoolId: "school_a",
        classId: "class_a",
        lessonId: "lesson_dual",
      },
    };
    data.sessions = [
      {
        id: "session_same",
        schoolId: "school_a",
        classId: "class_a",
        lessonId: "lesson_dual",
        date: kind === "first" ? "2026-09-26" : "2027-01-23",
        period: 0,
        poudmanId: null,
        unitId: null,
        roster: structuredClone(data.schools[0].classes[0].students),
        attendance: { student_a: "present", student_b: "absent" },
        scores: [],
      },
    ];
    return {
      period: {
        id: "source_" + kind,
        year,
        term: data.settings.academicTerm,
        termKind: kind,
        revision: 3,
        closed: false,
        createdAt: now,
        updatedAt: now,
      },
      data,
    };
  };
  const parts = [legacy("first"), legacy("second")],
    backup = {
      format: "EduManager.FullBackup",
      version: 2,
      schemaVersion: 26,
      exportedAt: now,
      activeWorkspace: "source_first",
      stores: {
        catalog: parts.map((p) => p.period),
        records: [],
        events: [],
        undo: [],
        reports: [],
        backups: [],
      },
      reportDrafts: {},
      gradeDrafts: [],
    };
  for (const { period, data } of parts) {
    const { schools, sessions, ...metadata } = structuredClone(data),
      records = new Map([
        [
          "meta",
          {
            ...metadata,
            layout: schools.map((school) => ({
              id: school.id,
              name: school.name,
              classes: school.classes.map((c) => c.id),
            })),
          },
        ],
        ...schools.flatMap((school) =>
          school.classes.map((c) => ["class:" + c.id, c]),
        ),
        ...sessions.map((session) => ["session:" + session.id, session]),
      ]);
    for (const [logical, value] of records)
      backup.stores.records.push({
        key: period.id + "|" + logical,
        workspace: period.id,
        logical,
        value,
      });
  }
  window.auditLegacyInstallation = structuredClone(backup);
  EduV24.previewFullBackup(backup);
  check(
    "preview",
    "legacy file previews as one academic year before replacement",
    !!document.getElementById("fullRestoreConfirmed"),
  );
  document.getElementById("fullRestoreConfirmed").checked = true;
  await EduV24.restoreFullBackup();
  let state = EduV24.test.getState(),
    lesson = state.db.schools[0].classes[0].lessons[0];
  check(
    "restore",
    "restoring both old semesters installs one canonical annual workspace",
    state.db.schemaVersion === 27 &&
      state.workspace.scope === "academic-year" &&
      !Object.hasOwn(lesson, "kardaneshScores"),
  );
  check(
    "sessions",
    "both dates and colliding source ids survive annual conversion",
    state.db.sessions.length === 2 &&
      new Set(state.db.sessions.map((session) => session.id)).size === 2,
  );
  check(
    "scores",
    "all four assessments and zero retain their original identities",
    lesson.assessmentScores["assessment-2"].student_a.practical === 0 &&
      lesson.assessmentScores["assessment-4"].student_a.practical === 20 &&
      lesson.assessmentScores["assessment-1"].student_a.theory === 16,
  );
  const annual = await EduV24.prepareReportSnapshot({ annual: true });
  const technical = EduV24.annualTechnicalRows(
      annual.parts,
      "school_a",
      "class_a",
      "student_a",
    ),
    independent = technical.find((row) => row.lessonId === "lesson_units"),
    modular = technical.find((row) => row.lessonId === "lesson_modular");
  check(
    "unit-results",
    "work-unit grades remain independent and never manufacture a course total",
    independent.unitBased &&
      independent.final === null &&
      independent.units.length === 2 &&
      independent.units[1].mostamar === 0,
  );
  check(
    "module-results",
    "official module inputs retain zero without applying the retired gate flag",
    modular.modules[0].continuous === 0 && modular.modules[0].competency === 2,
  );
  const view = EduV24.createPeriodicKarnamehView(annual.parts, {
    schoolId: "school_a",
    classId: "class_a",
    student: { id: "student_a", name: "هنرجوی اول", code: "001" },
  });
  const doc = new DOMParser().parseFromString(view.html(), "text/html");
  check(
    "report-layout",
    "annual report renders assessment, module, work-unit and legacy tables",
    doc.querySelectorAll("table").length >= 4 &&
      !doc.body.textContent.includes("نوبت اول") &&
      doc.body.textContent.includes("ارزشیابی"),
  );
  const packet = globalThis.EduDeputyExchange.build({
    sender: { code: "T01", name: "دبیر" },
    schoolId: "school_a",
    schoolCode: "S01",
    parts: annual.parts,
    packetId: "packet_annual",
    exportedAt: now,
  });
  const deputyRows = globalThis.EduDeputyExchange.gradeRows(packet);
  check(
    "deputy",
    "deputy exchange contains one annual source and all four independent assessments",
    packet.version === 2 &&
      packet.periods.length === 1 &&
      packet.periods[0].scope === "academic-year" &&
      deputyRows.find(
        (row) =>
          row.lessonId === "lesson_dual" && row.studentId === "student_a",
      ).stages.length === 4,
  );
  check(
    "snapshot",
    "daily and annual reports use the same complete year source",
    annual.parts.length === 1 &&
      annual.data.sessions.length === 2 &&
      !Object.hasOwn(annual.data.settings, "academicTerm"),
  );
  const exported = await EduV24.snapshotInstallation();
  EduV24.validateFullBackup(exported);
  check(
    "json",
    "export is version 27 and contains one year plus the original migration archive",
    exported.version === 3 &&
      exported.schemaVersion === 27 &&
      exported.stores.catalog.length === 1 &&
      exported.stores.backups.some(
        (row) => row.migrationArchive?.schemaVersion === 26,
      ),
  );
  window.__annualRestoredFixture = structuredClone(state.db);
  db.notHeldSessions.push({
    id: "annual-marker-other-class",
    date: "2026-10-25",
    period: 1,
    schoolId: "school_b",
    classId: "class_b",
    lessonId: "lesson_other",
    reason: "official_holiday",
    reasonDetail: "",
    recordedAt: now,
  });
  await EduV24.saveDB({ action: "Annual cross-feature marker fixture" });
  goSchool("school_a");
  goClass("class_a");
  goLesson("lesson_dual");
  setTab("grades");
  document.querySelector("#lessonGradesArea [data-grade-edit-action]").click();
  for (const number of [1, 2, 3, 4]) {
    const button = document.querySelector(
      '[data-workspace-action="assessment-stage"][data-stage="assessment-' +
        number +
        '"]',
    );
    button.click();
    for (
      let i = 0;
      i < 80 &&
      !document.querySelector(
        '[data-field="assessment' +
          number +
          'Theory"][data-assessment-context]',
      );
      i++
    )
      await new Promise((resolve) => setTimeout(resolve, 10));
    const input = document.querySelector(
      '[data-field="assessment' + number + 'Theory"][data-student="student_b"]',
    );
    if (!input) throw Error("Annual grade editor missing stage " + number);
    input.value = String(10 + number);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await EduV24.flushDrafts({ strict: true });
    const scores =
      EduV24.test.getState().db.schools[0].classes[0].lessons[0]
        .assessmentScores;
    check(
      "edit-" + number,
      "grade editing targets only assessment " + number,
      scores["assessment-" + number].student_b.theory === 10 + number &&
        Object.entries(scores).every(
          ([slot, bank]) =>
            Number(slot.slice(-1)) <= number ||
            bank.student_b?.theory === undefined,
        ),
    );
  }
  // Real IndexedDB regression: independent owners must survive another tab's
  // empty row, while an acknowledged source must not revive after save/discard.
  {
    const active = EduV24.getReportContext(),
      prefix = "Edu24.drafts." + active.id + ".",
      suffix = "-assessment-7_class_a-11_lesson_dual-assessment-4",
      sourceKey = prefix + "browser-sourceA" + suffix,
      otherKey = prefix + "browser-sourceB" + suffix,
      connection = EduV24.test.getConnection(),
      raw = (value) => ({
        kind: "k",
        classId: "class_a",
        lid: "lesson_dual",
        sid: "student_b",
        field: "assessment4Theory",
        value,
        baseRevision: EduV24.getReportContext().revision,
        review: true,
      }),
      put = async (rows) => {
        const tx = connection.transaction("drafts", "readwrite"),
          done = EduDataStoreRuntime.transactionDone(tx);
        for (const row of rows) tx.objectStore("drafts").put(row);
        await done;
      },
      row = (key, generation, entries) => ({
        key,
        workspace: active.id,
        generation,
        updatedAt: new Date().toISOString(),
        entries,
      }),
      openStage = async () => {
        const selector =
            '[data-field="assessment4Theory"][data-student="student_b"][data-assessment-context]',
          previous =
            document.querySelector(selector)?.dataset.assessmentContext;
        document
          .querySelector(
            '[data-workspace-action="assessment-stage"][data-stage="assessment-4"]',
          )
          .click();
        for (let attempt = 0; attempt < 160; attempt++) {
          const input = document.querySelector(selector);
          if (input && input.dataset.assessmentContext !== previous)
            return input;
          await new Promise((resolve) => setTimeout(resolve, 25));
        }
        throw Error("Annual recovered stage did not open");
      };
    await put([row(sourceKey, 100, [raw("19")]), row(otherKey, 101, [])]);
    const adopted = await openStage();
    check(
      "independent-draft-owner",
      "another owner's empty draft does not hide a recovered annual input",
      adopted.value === "19" && EduV24.getReportContext().pendingDrafts === 1,
    );
    adopted.value = "18";
    adopted.dispatchEvent(new Event("input", { bubbles: true }));
    await EduV24.flushDrafts({ strict: true });
    const reopened = await openStage();
    check(
      "consumed-draft-owner",
      "editing and saving a recovered input atomically retires its original source",
      reopened.value === "18" && EduV24.getReportContext().pendingDrafts === 0,
    );
    await put([row(sourceKey, 200, [raw("19")])]);
    const beforeSourceChange = await openStage();
    await put([row(sourceKey, 201, [raw("17")])]);
    beforeSourceChange.value = "18";
    beforeSourceChange.dispatchEvent(new Event("input", { bubbles: true }));
    await EduV24.flushDrafts({ strict: true });
    const changedSource = await openStage();
    check(
      "changed-draft-owner",
      "a source edited after adoption remains available for review after save",
      changedSource.value === "17" &&
        EduV24.getReportContext().pendingDrafts === 1,
    );
    const originalConfirm = window.confirm;
    try {
      window.confirm = () => true;
      await EduV24.discardDrafts();
    } finally {
      window.confirm = originalConfirm;
    }
    const discarded = await openStage();
    check(
      "discarded-draft-owner",
      "explicitly discarded recovered input does not revive or change the saved grade",
      discarded.value === "18" && EduV24.getReportContext().pendingDrafts === 0,
    );
  }
  const savedAssessments = EduV24.validateFullBackup(
    await EduV24.snapshotInstallation(),
  )[0].data;
  check(
    "assessment-marker-isolation",
    "editing one class retains another class cancellation marker",
    savedAssessments.notHeldSessions.some(
      (row) => row.id === "annual-marker-other-class",
    ),
  );
  closeModal();
  await EduV24.openAcademicYear();
  check(
    "year-menu",
    "year management exposes year creation and year closure without semester actions",
    !!document.getElementById("academicYearCreate") &&
      !document.querySelector('[data-workspace-action="new-second-period"]') &&
      !document.getElementById("periodTerm"),
  );
  document.getElementById("academicYearValue").value = "1406-1407";
  document
    .getElementById("academicYearCreate")
    .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  for (
    let i = 0;
    i < 160 &&
    (EduV24.test.getState().workspace.year !== "1406-1407" ||
      !EduV24.getReportContext().ready);
    i++
  )
    await new Promise((resolve) => setTimeout(resolve, 10));
  state = EduV24.test.getState();
  check(
    "new-year",
    "a new year copies definitions while clearing sessions and every assessment",
    state.workspace.year === "1406-1407" &&
      state.db.sessions.length === 0 &&
      state.db.schools[0].classes[0].lessons.every((course) =>
        Object.values(course.assessmentScores).every(
          (bank) => !Object.keys(bank).length,
        ),
      ),
  );
  const previous = exported.activeWorkspace;
  await EduV24.switchPeriod(previous);
  check(
    "switch",
    "returning to the previous academic year preserves its full history",
    EduV24.test.getState().workspace.year === year &&
      EduV24.test.getState().db.sessions.length === 2,
  );
  window.auditFixture = structuredClone(EduV24.test.getState().db);
  return cases;
}
async function run({ evaluate, cases, cdp }) {
  await evaluate(
    require("node:fs").readFileSync(
      require("node:path").join(
        __dirname,
        "../assets/scripts/deputy-exchange-legacy.js",
      ),
      "utf8",
    ),
  );
  cases.push(...(await evaluate("(" + annualFlow.toString() + ")()")));
  for (const width of [320, 375, 768, 1280]) {
    await cdp("Emulation.setDeviceMetricsOverride", {
      width,
      height: 850,
      deviceScaleFactor: 1,
      mobile: false,
    });
    cases.push(
      ...(await evaluate(
        `(async () => { const out=[]; for (const [name,open] of [["schools",()=>goSchools()],["grades",()=>{goSchool("school_a");goClass("class_a");goLesson("lesson_dual");setTab("grades");}]]) {open();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));out.push({id:"YEAR-viewport-${width}-"+name,name:"annual view contains viewport",pass:document.documentElement.scrollWidth<=innerWidth+1,width:innerWidth,content:document.documentElement.scrollWidth});}return out;})()`,
      )),
    );
  }
}
if (require.main === module)
  main({
    stage: "academic-year-end-to-end",
    runBaseline: false,
    runExtra: run,
  }).catch((error) => {
    console.error(error);
    process.exitCode = 2;
  });
module.exports = { annualFlow, run };
