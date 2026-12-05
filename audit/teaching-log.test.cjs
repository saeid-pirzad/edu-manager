"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  plain = (value) => JSON.parse(JSON.stringify(value));
function fixture() {
  const c = vm.createContext({
    structuredClone,
    TYPE_LABELS: { classGrade: "Grade" },
    old: {
      defaultDB: () => ({
        settings: {},
        schools: [],
        sessions: [],
        masterSchedule: {},
        activeDays: [0, 1, 2, 3, 4, 5],
        periods: 6,
      }),
    },
  });
  for (const file of [
    "domain/calendar.js",
    "domain/academic-year.js",
    "domain/data-boundary.js",
    "domain/teaching-log.js",
    "domain/grade-math.js",
    "domain/grade-policy.js",
    "domain/attendance-reminders.js",
    "domain/reporting/attendance.js",
    "domain/reporting/date-ranges.js",
    "domain/reporting/parent-performance.js",
    "domain/reporting/periodic-model.js",
    "workspace/domain/defaults-numbers.js",
    "legacy/validation/database.js",
    "legacy/students/roster.js",
    "workspace/grading/scope.js",
    "workspace/courses/rules.js",
    "workspace/validation/database.js",
    "data/workspace-records.js",
    "validation/full-backup.js",
  ])
    vm.runInContext(
      fs.readFileSync(path.join(__dirname, "../src", file), "utf8"),
      c,
      { filename: file },
    );
  c.old.validateDB = c.legacy_validateDB;
  const data = {
      schemaVersion: 26,
      settings: {
        academicYear: "1405-1406",
        academicTerm: "اول",
        password: "",
      },
      schools: [
        {
          id: "school",
          name: "School",
          classes: [
            {
              id: "class",
              name: "Class",
              students: [{ id: "student", name: "Student" }],
              archivedStudents: [],
              lessons: [
                {
                  id: "lesson",
                  name: "Lesson",
                  poudmans: [],
                  kardaneshScores: {},
                },
              ],
            },
          ],
        },
      ],
      sessions: [
        {
          id: "session",
          schoolId: "school",
          classId: "class",
          lessonId: "lesson",
          date: "2026-11-02",
          period: 0,
          roster: [{ id: "student", name: "Student" }],
          attendance: {},
          scores: [],
        },
      ],
      notHeldSessions: [],
      masterSchedule: {},
      activeDays: [0, 1, 2, 3, 4, 5],
      periods: 6,
    },
    log = {
      topics: [
        { id: "topic1", title: "تمرین ping و تحلیل نتیجه", done: false },
        { id: "topic2", title: "  رفع خطای شبکه 🛠️  ", done: true },
      ],
      note: "PRIVATE_TEACHER_NOTE\nمرحله بعد: تمرین عملی\r\n<script>test</script>",
    },
    codec = c.EduWorkspaceRecords.create({
      clone: structuredClone,
      normalizeDB: c.normalizeDB,
      isDataObject: c.isDataObject,
      isSafeRecordId: c.isSafeRecordId,
    }),
    rows = (input = data) =>
      [...codec.collectRecords(input)].map(([logical, value]) => ({
        workspace: "first",
        key: "first|" + logical,
        logical,
        value,
      })),
    backup = (input = data) => ({
      format: "EduManager.FullBackup",
      version: 2,
      schemaVersion: 26,
      activeWorkspace: "first",
      exportedAt: "2026-12-05T12:00:00Z",
      gradeDrafts: [],
      stores: {
        catalog: [
          {
            id: "first",
            year: "1405-1406",
            term: "اول",
            termKind: "first",
            revision: 1,
            closed: false,
            createdAt: "2026-09-23T00:00:00Z",
          },
        ],
        records: rows(input),
        events: [],
        undo: [],
        reports: [],
        backups: [],
      },
    }),
    validateBackup = c.EduFullBackupValidator.create({
      backupStores: [
        "catalog",
        "records",
        "events",
        "undo",
        "reports",
        "backups",
      ],
      assertSafeDataTree: c.assertSafeDataTree,
      isDataObject: c.isDataObject,
      isSafeRecordId: c.isSafeRecordId,
      validateReportNotes() {},
      decodeWorkspaceRecords: codec.decodeWorkspaceRecords,
      normalizeDB: c.normalizeDB,
      validateFrozenReport() {},
      validatedUndoCandidate() {},
      isSupportedGradeDraft: () => false,
    });
  return {
    c,
    api: c.EduTeachingLog,
    data,
    log,
    codec,
    rows,
    backup,
    validateBackup,
  };
}
function freeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) freeze(child);
  }
  return value;
}
test("optional teaching log reads defaults without adding fields or exposing a mutable source", () => {
  const f = fixture(),
    old = freeze(structuredClone(f.data.sessions[0])),
    read = f.api.read(old);
  assert.deepEqual(plain(read), { topics: [], note: "" });
  assert.equal(Object.hasOwn(old, "teachingLog"), false);
  const session = freeze({
      ...structuredClone(old),
      teachingLog: structuredClone(f.log),
    }),
    copy = f.api.read(session);
  copy.topics[0].done = true;
  copy.note = "changed";
  assert.equal(session.teachingLog.topics[0].done, false);
  assert.equal(session.teachingLog.note, f.log.note);
  assert.equal(f.api.validate(undefined), true);
});
test("immutable topic and note commands never edit earlier logs or unrelated session information", () => {
  const f = fixture(),
    source = freeze(structuredClone(f.log)),
    before = JSON.stringify(source),
    added = f.api.reduce(source, {
      type: "add",
      id: "topic3",
      title: "نصب ابزار",
    }),
    renamed = f.api.reduce(added, {
      type: "rename",
      id: "topic3",
      title: "  نصب ابزار جدید  ",
    }),
    done = f.api.reduce(renamed, { type: "done", id: "topic3", done: true }),
    removed = f.api.reduce(done, { type: "remove", id: "topic1" }),
    note = f.api.reduce(removed, { type: "note", value: "\nیادداشت جدید\n" });
  assert.equal(JSON.stringify(source), before);
  assert.equal(added.topics.at(-1).done, false);
  assert.equal(renamed.topics.at(-1).title, "  نصب ابزار جدید  ");
  assert.equal(renamed.topics.at(-1).done, false);
  assert.equal(done.topics.at(-1).done, true);
  assert.deepEqual(
    Array.from(removed.topics, (topic) => topic.id),
    ["topic2", "topic3"],
  );
  assert.equal(note.note, "\nیادداشت جدید\n");
  assert.equal(removed.note, f.log.note);
  assert.throws(() =>
    f.api.reduce(source, { type: "add", id: "topic1", title: "duplicate" }),
  );
  assert.throws(() =>
    f.api.reduce(source, { type: "done", id: "missing", done: true }),
  );
  assert.throws(() =>
    f.api.reduce(source, { type: "done", id: "topic1", done: "true" }),
  );
  assert.throws(() => f.api.reduce(source, { type: "note", value: null }));
  assert.throws(() => f.api.reduce(source, { type: "constructor" }));
  assert.equal(JSON.stringify(source), before);
});
test("strict limits count Unicode code points and reject malformed, sparse or duplicate records", () => {
  const f = fixture(),
    topic = { id: "topic", title: "📚".repeat(500), done: false },
    valid = { topics: [topic], note: "📚".repeat(10000) };
  assert.equal(f.api.validate(valid), true);
  assert.equal(
    f.api.validate({
      topics: Array.from({ length: 100 }, (_, i) => ({
        ...topic,
        id: "topic" + i,
      })),
      note: "",
    }),
    true,
  );
  const malformed = [
    null,
    [],
    {},
    { topics: [] },
    { note: "" },
    { topics: [], note: "", extra: "ignored?" },
    { topics: [topic, topic], note: "" },
    { topics: [{ ...topic, title: "📚".repeat(501) }], note: "" },
    { topics: [{ ...topic, title: " \n\t " }], note: "" },
    { topics: [{ ...topic, done: 1 }], note: "" },
    { topics: [{ ...topic, id: "__proto__" }], note: "" },
    { topics: [{ ...topic, id: "bad|id" }], note: "" },
    { topics: [{ ...topic, recordedAt: "2026-12-05" }], note: "" },
    { topics: new Array(1), note: "" },
    { topics: [], note: "📚".repeat(10001) },
    {
      topics: Array.from({ length: 101 }, (_, i) => ({
        ...topic,
        id: "topic" + i,
      })),
      note: "",
    },
  ];
  for (const input of malformed)
    assert.throws(() => f.api.validate(input), {
      code: "TEACHING_LOG_INVALID",
    });
  const accessor = { topics: [] };
  Object.defineProperty(accessor, "note", {
    enumerable: true,
    get() {
      throw Error("getter should not run");
    },
  });
  assert.throws(() => f.api.validate(accessor), {
    code: "TEACHING_LOG_INVALID",
  });
});
test("runtime normalization and actual record/JSON/full-backup round trips preserve private teaching data exactly", () => {
  const f = fixture();
  f.data.sessions[0].teachingLog = structuredClone(f.log);
  f.data.sessions[0].attendance.student = "late:0";
  f.data.sessions[0].scores.push({
    studentId: "student",
    type: "classGrade",
    value: 0,
  });
  const before = structuredClone(f.data),
    normalized = f.c.normalizeDB(f.data),
    serialized = JSON.parse(JSON.stringify(f.backup(normalized))),
    checked = f.validateBackup.prepare(serialized),
    decoded = f.codec.decodeWorkspaceRecords(checked.value.stores.records, {
      workspaceId: "first",
    }).data;
  assert.deepEqual(plain(normalized.sessions[0].teachingLog), f.log);
  assert.deepEqual(
    plain(checked.periods[0].data.sessions[0].teachingLog),
    f.log,
  );
  assert.deepEqual(plain(decoded.sessions[0].teachingLog), f.log);
  assert.deepEqual(plain(decoded.sessions[0].attendance), {
    student: "late:0",
  });
  assert.deepEqual(plain(decoded.sessions[0].scores), [
    { studentId: "student", type: "classGrade", value: 0 },
  ]);
  assert.deepEqual(f.data, before);
  const parent = f.c.EduReportModel.build(
    decoded,
    {
      mode: "daily",
      date: "2026-11-02",
      schoolId: "school",
      classId: "class",
      studentId: "student",
      audience: "parent",
    },
    { generatedAt: "2026-12-05T12:00:00Z" },
  );
  assert.doesNotMatch(
    JSON.stringify(parent),
    /PRIVATE_TEACHER_NOTE|رفع خطای شبکه|teachingLog/,
  );
  assert.equal(parent.summary.late, 1);
  assert.equal(parent.summary.recordedMarks, 1);
});
test("runtime and complete backup reject malformed teaching logs instead of dropping or repairing content", () => {
  const f = fixture();
  for (const log of [
    null,
    { topics: [], note: 123 },
    { topics: [{ id: "t", title: "", done: false }], note: "" },
    { topics: [f.log.topics[0], f.log.topics[0]], note: "" },
  ]) {
    const data = structuredClone(f.data);
    data.sessions[0].teachingLog = log;
    assert.throws(() => f.c.normalizeDB(data), {
      code: "TEACHING_LOG_INVALID",
    });
    assert.throws(
      () => f.validateBackup(JSON.parse(JSON.stringify(f.backup(data)))),
      { code: "TEACHING_LOG_INVALID" },
    );
  }
});
test("missing teaching validator fails closed for teaching data but leaves legacy banks and backups readable", () => {
  const f = fixture();
  f.c.EduTeachingLog = undefined;
  assert.doesNotThrow(() => f.c.normalizeDB(f.data));
  assert.doesNotThrow(() => f.validateBackup(f.backup()));
  f.data.sessions[0].teachingLog = f.log;
  assert.throws(() => f.c.normalizeDB(f.data), /اعتبارسنجی/);
  assert.throws(() => f.validateBackup(f.backup()), /اعتبارسنجی/);
});
test("even unfinished-only plans or whitespace notes protect a session from empty-session deletion", () => {
  const f = fixture(),
    session = structuredClone(f.data.sessions[0]);
  assert.equal(f.c.EduAttendanceReminders.isEmptySession(session), true);
  assert.equal(f.api.hasContent(undefined), false);
  assert.equal(f.api.hasContent({ topics: [], note: "" }), false);
  for (const log of [
    { topics: [f.log.topics[0]], note: "" },
    { topics: [], note: "PRIVATE_NOTE" },
    { topics: [], note: " " },
  ]) {
    assert.equal(f.api.hasContent(log), true);
    session.teachingLog = log;
    assert.equal(f.c.EduAttendanceReminders.isEmptySession(session), false);
  }
});
