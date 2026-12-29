"use strict";
const { main } = require("./data-integrity.cjs");

// Only synthetic data in the harness's isolated browser profile is changed.
async function deletionFlow() {
  const cases = [],
    check = (id, pass) =>
      cases.push({ id: "ENTITY-CANCELLATION-" + id, name: id, pass: !!pass }),
    wait = async (predicate) => {
      for (let attempt = 0; attempt < 200; attempt++) {
        if (await predicate()) return;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      throw Error("Synthetic cancellation deletion did not settle.");
    },
    canonical = (value) => {
      if (Array.isArray(value)) return value.map(canonical);
      if (value && typeof value === "object")
        return Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, canonical(value[key])]),
        );
      return value;
    },
    same = (left, right) =>
      JSON.stringify(canonical(left)) === JSON.stringify(canonical(right)),
    records = (snapshot) =>
      [...snapshot.stores.records].sort((a, b) => a.key.localeCompare(b.key)),
    lesson = (id) => ({
      id,
      name: id,
      teacher: "",
      gradeMode: "kardanesh",
      weightMostamar: 40,
      weightPayani: 60,
      periodsPerWeek: 1,
      gradingPolicy: EduPolicy.defaults("dual", "1405-1406"),
      assessmentScores: Object.fromEntries(
        [1, 2, 3, 4].map((number) => ["assessment-" + number, {}]),
      ),
      poudmans: [],
    }),
    classroom = (id, lessons) => ({
      id,
      name: id,
      students: [{ id: id + "_student", name: "Synthetic student", code: "1" }],
      archivedStudents: [],
      lessons,
    }),
    marker = (id, schoolId, classId, lessonId, period) => ({
      id,
      schoolId,
      classId,
      lessonId,
      date: "2026-10-01",
      period,
      recordedAt: "2026-10-01T10:00:00.000Z",
      reason: "exam",
      reasonDetail: "",
    });
  const original = await EduV24.snapshotInstallation(),
    active = original.activeWorkspace,
    data = defaultDB();
  data.settings.academicYear = "1405-1406";
  data.settings.password = "";
  data.schools = [
    {
      id: "audit_school",
      name: "audit_school",
      classes: [
        classroom("audit_class", [
          lesson("audit_lesson"),
          lesson("audit_other_lesson"),
        ]),
        classroom("audit_other_class", [lesson("audit_third_lesson")]),
      ],
    },
    {
      id: "audit_other_school",
      name: "audit_other_school",
      classes: [classroom("audit_last_class", [lesson("audit_last_lesson")])],
    },
  ];
  data.sessions = [
    {
      id: "audit_unrelated_session",
      schoolId: "audit_other_school",
      classId: "audit_last_class",
      lessonId: "audit_last_lesson",
      date: "2026-10-01",
      period: 5,
      poudmanId: null,
      unitId: null,
      roster: structuredClone(data.schools[1].classes[0].students),
      attendance: { audit_last_class_student: "present" },
      scores: [],
    },
  ];
  data.schools[1].classes[0].lessons[0].assessmentScores["assessment-2"] = {
    audit_last_class_student: { practical: 0, theory: 0 },
  };
  data.notHeldSessions = [
    marker("audit_marker_1", "audit_school", "audit_class", "audit_lesson", 0),
    marker("audit_marker_2", "audit_school", "audit_class", "audit_lesson", 1),
    marker(
      "audit_marker_3",
      "audit_school",
      "audit_class",
      "audit_other_lesson",
      2,
    ),
    marker(
      "audit_marker_4",
      "audit_school",
      "audit_other_class",
      "audit_third_lesson",
      3,
    ),
    marker(
      "audit_marker_5",
      "audit_other_school",
      "audit_last_class",
      "audit_last_lesson",
      4,
    ),
  ];
  data.masterSchedule = {
    "0-0-all": {
      schoolId: "audit_school",
      classId: "audit_class",
      lessonId: "audit_lesson",
    },
    "0-1-all": {
      schoolId: "audit_school",
      classId: "audit_class",
      lessonId: "audit_other_lesson",
    },
    "0-2-all": {
      schoolId: "audit_other_school",
      classId: "audit_last_class",
      lessonId: "audit_last_lesson",
    },
  };
  const normalized = EduV24.normalizeDB(data),
    fixture = structuredClone(original),
    period = fixture.stores.catalog.find((entry) => entry.id === active);
  period.year = "1405-1406";
  period.closed = false;
  delete period.closedAt;
  delete period.closedReportId;
  fixture.stores.catalog = [period];
  fixture.stores.records = [
    ...EduWorkspaceRecords.create({ clone: structuredClone }).collectRecords(
      normalized,
    ),
  ].map(([logical, value]) => ({
    key: active + "|" + logical,
    workspace: active,
    logical,
    value,
  }));
  for (const name of ["events", "undo", "reports", "gradeDrafts", "backups"])
    fixture.stores[name] = [];
  delete fixture.requiredFeatures;
  fixture.reportDrafts = {};
  const restore = async (value = fixture) => {
      closeModal();
      EduV24.previewFullBackup(structuredClone(value));
      document.getElementById("fullRestoreConfirmed").checked = true;
      await EduV24.restoreFullBackup();
      await EduV24.test.settle();
    },
    matches = (kind, item) =>
      kind === "school"
        ? item.schoolId === "audit_school"
        : kind === "class"
          ? item.classId === "audit_class"
          : item.lessonId === "audit_lesson",
    exists = (kind, source) => {
      const school = source.schools.find((item) => item.id === "audit_school"),
        cls = school?.classes.find((item) => item.id === "audit_class");
      return kind === "school"
        ? !!school
        : kind === "class"
          ? !!cls
          : !!cls?.lessons.some((item) => item.id === "audit_lesson");
    },
    submit = async (kind) => {
      goSchool("audit_school");
      goClass("audit_class");
      if (kind === "lesson") deleteLesson("audit_lesson");
      else if (kind === "class") deleteClass("audit_class");
      else deleteSchool("audit_school");
      const input = document.getElementById("deleteEntityName");
      if (!input) throw Error("Synthetic deletion form is missing.");
      input.value = "audit_" + kind;
      input.form.requestSubmit();
      await wait(
        () =>
          !!document.getElementById("deleteEntityError")?.textContent ||
          !document.querySelector("#modal:not(.hidden) #deleteEntityName"),
      );
    };
  for (const kind of ["lesson", "class", "school"]) {
    await restore();
    const beforeBlocked = await EduV24.snapshotInstallation(),
      beforeBlockedData = structuredClone(EduV24.test.getState().db);
    await submit(kind);
    const blocked = await EduV24.snapshotInstallation();
    check(
      kind + "-cancellation-history-blocks-deletion",
      !!document.getElementById("deleteEntityError")?.textContent &&
        exists(kind, EduV24.test.getState().db) &&
        same(EduV24.test.getState().db, beforeBlockedData) &&
        same(records(blocked), records(beforeBlocked)) &&
        same(blocked.stores.catalog, beforeBlocked.stores.catalog) &&
        same(blocked.stores.events, beforeBlocked.stores.events) &&
        same(blocked.stores.undo, beforeBlocked.stores.undo),
    );
    const removableFixture = structuredClone(fixture),
      removableMeta = removableFixture.stores.records.find(
        (row) => row.logical === "meta",
      ).value;
    removableMeta.notHeldSessions = removableMeta.notHeldSessions.filter(
      (item) => !matches(kind, item),
    );
    await restore(removableFixture);
    const before = await EduV24.snapshotInstallation(),
      beforeData = structuredClone(EduV24.test.getState().db),
      unrelatedRecords = records(before).filter(
        (row) => row.logical !== "meta" && row.logical !== "class:audit_class",
      );
    await submit(kind);
    const deleted = await EduV24.snapshotInstallation(),
      current = EduV24.test.getState().db,
      undo = deleted.stores.undo.find((row) => row.id === active),
      oldMeta = undo?.before.find((row) => row.key === "meta")?.value;
    check(
      kind + "-confirmed-without-owned-history",
      !exists(kind, current) &&
        !document.getElementById("deleteEntityError")?.textContent &&
        same(
          current.notHeldSessions,
          beforeData.notHeldSessions.filter((item) => !matches(kind, item)),
        ) &&
        same(current.sessions, beforeData.sessions) &&
        EduV24.validateFullBackup(deleted).length === 1,
    );
    check(
      kind + "-unrelated-data",
      unrelatedRecords
        .filter(
          (row) =>
            kind !== "school" || row.logical !== "class:audit_other_class",
        )
        .every((row) =>
          same(
            row,
            deleted.stores.records.find((item) => item.key === row.key),
          ),
        ) &&
        Object.values(current.masterSchedule).every(
          (item) => !matches(kind, item),
        ) &&
        !!current.masterSchedule["0-2-all"],
    );
    check(
      kind + "-undo-captures-cancellations",
      same(oldMeta?.notHeldSessions, beforeData.notHeldSessions),
    );
    await EduV24.undoLast();
    const undone = await EduV24.snapshotInstallation();
    check(
      kind + "-undo-restores-exact-records",
      exists(kind, EduV24.test.getState().db) &&
        same(records(undone), records(before)) &&
        EduV24.validateFullBackup(undone).length === 1,
    );

    await restore(removableFixture);
    const beforeFailure = await EduV24.snapshotInstallation(),
      beforeFailureData = structuredClone(EduV24.test.getState().db);
    EduV24.test.failNextWrite();
    await submit(kind);
    const failed = await EduV24.snapshotInstallation();
    check(
      kind + "-failed-write-rolls-back-exactly",
      !!document.getElementById("deleteEntityError")?.textContent &&
        exists(kind, EduV24.test.getState().db) &&
        same(EduV24.test.getState().db, beforeFailureData) &&
        same(records(failed), records(beforeFailure)) &&
        same(failed.stores.catalog, beforeFailure.stores.catalog) &&
        same(failed.stores.events, beforeFailure.stores.events) &&
        same(failed.stores.undo, beforeFailure.stores.undo),
    );
  }
  return cases;
}

async function run({ evaluate, cases }) {
  cases.push(...(await evaluate("(" + deletionFlow.toString() + ")()")));
}
if (require.main === module)
  main({
    stage: "entity-cancellation-deletion",
    runBaseline: false,
    runExtra: run,
  }).catch((error) => {
    console.error(error);
    process.exitCode = 2;
  });
module.exports = run;
