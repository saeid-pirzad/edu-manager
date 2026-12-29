"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const context = vm.createContext({
  structuredClone,
  assertSafeDataTree() {},
  isSafeRecordId: (value) =>
    typeof value === "string" && /^[A-Za-z0-9_-]{1,120}$/.test(value),
  TYPE_LABELS: { classGrade: "نمره", mostamar: "مستمر", pos: "مثبت" },
});
for (const file of [
  "domain/calendar.js",
  "domain/academic-year.js",
  "domain/academic-year-model.js",
  "domain/grade-policy.js",
  "domain/academic-year-courses.js",
  "domain/session-slots.js",
  "legacy/validation/database.js",
  "data/workspace-records.js",
  "validation/undo.js",
])
  vm.runInContext(
    fs.readFileSync(path.join(__dirname, "../src", file), "utf8"),
    context,
  );
const model = context.EduAcademicYearModel,
  slots = context.EduSessionSlots,
  courses = context.EduAcademicYearCourses,
  plain = (value) => JSON.parse(JSON.stringify(value)),
  catalog = {
    id: "annual",
    scope: "academic-year",
    year: "1405-1406",
    revision: 1,
    closed: false,
  },
  actualLesson = () => ({
    id: "computer",
    name: "رایانه کار",
    gradeMode: "standard",
    poudmans: [],
    assessmentScores: Object.fromEntries(model.slots.map((slot) => [slot, {}])),
  }),
  supplementalLesson = () => ({
    id: "flexible",
    name: "دروس مهارتی",
    usage: "supplemental",
    gradeMode: "standard",
    poudmans: [],
  }),
  fixture = () => ({
    schemaVersion: 27,
    settings: { academicYear: "1405-1406", weekStartDate: "2026-10-03" },
    activeDays: [0, 1, 2, 3, 4],
    periods: 4,
    schools: [
      {
        id: "school",
        name: "مدرسه",
        classes: [
          {
            id: "class",
            name: "کلاس",
            students: [{ id: "student", name: "هنرجو" }],
            archivedStudents: [],
            lessons: [actualLesson(), supplementalLesson()],
          },
        ],
      },
    ],
    masterSchedule: {
      "0-0-all": { schoolId: "school", classId: "class", lessonId: "computer" },
      "2-0-all": { schoolId: "school", classId: "class", lessonId: "flexible" },
    },
    sessions: [],
    notHeldSessions: [],
  }),
  session = () => ({
    id: "meeting",
    schoolId: "school",
    classId: "class",
    lessonId: "computer",
    scheduledLessonId: "flexible",
    scheduledLessonName: "دروس مهارتی",
    date: "2026-10-05",
    period: 0,
    poudmanId: null,
    unitId: null,
    attendance: {},
    scores: [],
    roster: [{ id: "student", name: "هنرجو" }],
  }),
  classroom = (db) => db.schools[0].classes[0],
  validate = (db) => {
    context.legacy_validateDB(db);
    model.validate(db, catalog);
  },
  changes = (current, previous = null) =>
    slots.changes({
      changed: [["session:meeting", JSON.stringify(current)]],
      before: previous ? [{ key: "session:meeting", value: previous }] : [],
      removed: [],
    });

test("supplemental sessions keep actual lesson ownership and source provenance without creating official grades", () => {
  const db = fixture();
  db.sessions.push(session());
  const before = JSON.stringify(db);
  validate(db);
  slots.assertScheduled(changes(db.sessions[0]), db);
  assert.equal(JSON.stringify(db), before);
  const source = classroom(db).lessons[1];
  model.initializeLesson(source);
  assert.equal(Object.hasOwn(source, "assessmentScores"), false);
  source.name = "زمان تمرین آزاد";
  validate(db);
  assert.equal(db.sessions[0].scheduledLessonName, "دروس مهارتی");
});

test("source calendar accepts Monday before destination choice while ordinary computer calendar stays Saturday", () => {
  const db = fixture(),
    current = session();
  assert.deepEqual(
    plain(slots.matchingPeriods(db, { ...current, lessonId: "flexible" })),
    [0],
  );
  assert.throws(() =>
    slots.assertScheduled(changes({ ...current, lessonId: "flexible" }), db),
  );
  const normal = { ...current };
  delete normal.scheduledLessonId;
  delete normal.scheduledLessonName;
  assert.deepEqual(plain(slots.matchingPeriods(db, normal)), []);
  assert.deepEqual(
    plain(slots.matchingPeriods(db, { ...normal, date: "2026-10-03" })),
    [0],
  );
  assert.throws(() => slots.assertScheduled(changes(normal), db));
  assert.throws(() =>
    slots.assertScheduled(changes({ ...current, date: "2026-10-03" }), db),
  );
});

test("supplemental source respects alternating weeks, active weekdays and exact bell", () => {
  const db = fixture(),
    current = session();
  db.masterSchedule["2-0-odd"] = db.masterSchedule["2-0-all"];
  delete db.masterSchedule["2-0-all"];
  slots.assertScheduled(changes(current), db);
  assert.throws(() =>
    slots.assertScheduled(changes({ ...current, date: "2026-10-12" }), db),
  );
  assert.throws(() =>
    slots.assertScheduled(changes({ ...current, period: 1 }), db),
  );
  db.activeDays = [0];
  assert.throws(() => slots.assertScheduled(changes(current), db));
});

test("malformed source fields, ordinary sources, missing sources and supplemental destinations are rejected", () => {
  for (const edit of [
    (x) => {
      delete x.scheduledLessonName;
    },
    (x) => {
      delete x.scheduledLessonId;
    },
    (x) => {
      x.scheduledLessonId = "missing";
    },
    (x) => {
      x.scheduledLessonId = "computer";
    },
    (x) => {
      x.scheduledLessonName = " ";
    },
    (x) => {
      x.scheduledLessonName = 1;
    },
    (x) => {
      x.lessonId = "flexible";
    },
  ]) {
    const db = fixture(),
      current = session();
    edit(current);
    db.sessions.push(current);
    assert.throws(() => validate(db));
    assert.throws(() => model.validate(db, catalog));
  }
  const db = fixture();
  classroom(db).lessons[1].usage = undefined;
  assert.throws(() => validate(db));
});

test("cross-class source cannot grant permission and a new normal session cannot belong to a supplemental lesson", () => {
  const db = fixture(),
    source = classroom(db).lessons.pop();
  db.schools[0].classes.push({
    id: "other",
    name: "دیگر",
    students: [],
    lessons: [source],
  });
  db.sessions.push(session());
  assert.throws(() => validate(db));
  assert.throws(() => slots.assertScheduled(changes(db.sessions[0]), db));
  const normal = fixture(),
    x = session();
  x.lessonId = "flexible";
  delete x.scheduledLessonId;
  delete x.scheduledLessonName;
  normal.sessions.push(x);
  assert.throws(() => validate(normal));
});

test("supplemental lessons reject official grades, policy and modules without erasing any submitted data", () => {
  for (const edit of [
    (l) => {
      l.usage = "normal";
    },
    (l) => {
      l.gradeMode = "kardanesh";
    },
    (l) => {
      l.gradingPolicy = {};
    },
    (l) => {
      l.kardaneshScores = { student: { theory: 0 } };
    },
    (l) => {
      l.assessmentScores = { "assessment-1": { student: { theory: 12 } } };
    },
    (l) => {
      l.excludedAssessmentScores = [{ studentId: "student", value: 10 }];
    },
    (l) => {
      l.poudmans = [{ id: "pod", name: "پودمان", units: [] }];
    },
  ]) {
    const db = fixture(),
      source = classroom(db).lessons[1];
    edit(source);
    const before = JSON.stringify(source);
    assert.throws(() => validate(db));
    assert.throws(() => model.initializeLesson(source));
    assert.equal(JSON.stringify(source), before);
  }
});

test("source and destination are immutable after creation while date moves and activity edits retain provenance", () => {
  const previous = session();
  for (const field of [
    "schoolId",
    "classId",
    "lessonId",
    "scheduledLessonId",
    "scheduledLessonName",
  ]) {
    const current = { ...previous, [field]: "changed" };
    assert.throws(() => changes(current, previous));
  }
  const removed = { ...previous };
  delete removed.scheduledLessonId;
  delete removed.scheduledLessonName;
  assert.throws(() => changes(removed, previous));
  assert.throws(() => changes(previous, removed));
  const attended = { ...previous, attendance: { student: "present" } };
  assert.equal(changes(attended, previous).guarded.length, 0);
  const moved = { ...previous, date: "2026-10-12" };
  slots.assertScheduled(changes(moved, previous), fixture());
  const unscheduled = fixture();
  unscheduled.masterSchedule = {};
  slots.assertScheduled(changes(attended, previous), unscheduled);
});

test("persisted source usage and deletion are protected by actual sessions and cancellation history", () => {
  const previous = classroom(fixture());
  for (const history of [
    [session()],
    [
      {
        id: "cancelled",
        lessonId: "flexible",
        classId: "class",
        date: "2026-10-05",
        period: 0,
      },
    ],
  ]) {
    const removed = structuredClone(previous);
    removed.lessons.pop();
    assert.throws(() =>
      courses.mirrorClass(previous, removed, previous, { sessions: history }),
    );
    const converted = structuredClone(previous);
    delete converted.lessons[1].usage;
    assert.throws(() =>
      courses.mirrorClass(previous, converted, previous, { sessions: history }),
    );
    const renamed = structuredClone(previous);
    renamed.lessons[1].name = "نام جدید";
    assert.equal(
      courses.mirrorClass(previous, renamed, previous, { sessions: history })
        .lessons[1].name,
      "نام جدید",
    );
  }
  const ordinary = structuredClone(previous);
  ordinary.lessons[0].usage = "supplemental";
  assert.throws(() =>
    courses.mirrorClass(previous, ordinary, previous, {
      sessions: [session()],
    }),
  );
});

test("source rename does not interpret destination module ids as source modules", () => {
  const previous = classroom(fixture()),
    current = structuredClone(previous);
  current.lessons[1].name = "مکمل جدید";
  const x = { ...session(), poudmanId: "target_module", unitId: "target_unit" };
  assert.equal(
    courses.mirrorClass(previous, current, previous, { sessions: [x] })
      .lessons[1].name,
    "مکمل جدید",
  );
});

test("a source cancellation is valid without a destination and owns the same physical time slot", () => {
  const db = fixture();
  db.notHeldSessions.push({
    id: "cancel",
    lessonId: "flexible",
    classId: "class",
    schoolId: "school",
    date: "2026-10-05",
    period: 0,
  });
  model.validate(db, catalog);
  db.sessions.push(session());
  assert.throws(() => model.validate(db, catalog), /تکراری/);
});

const isDataObject = (value) =>
    value !== null && typeof value === "object" && !Array.isArray(value),
  codec = context.EduWorkspaceRecords.create({
    clone: structuredClone,
    normalizeDB(value) {
      validate(value);
      return value;
    },
    isDataObject,
    isSafeRecordId: context.isSafeRecordId,
  }),
  decode = (records) =>
    codec.decodeWorkspaceRecords(
      [...records].map(([logical, value]) => ({ logical, value })),
    ).data,
  validateUndo = (undo, records) =>
    context.EduUndoValidator.validate(undo, records, catalog, {
      assertSafeDataTree: context.assertSafeDataTree,
      isDataObject,
      isSafeRecordId: context.isSafeRecordId,
      clone: structuredClone,
      ...codec,
    });

test("JSON and record round-trips preserve source identity, historical name and actual lesson ownership", () => {
  const db = fixture();
  db.sessions.push(session());
  classroom(db).lessons[1].name = "نام جدید زنگ مکمل";
  db.masterSchedule = {};
  const restored = decode(codec.collectRecords(JSON.parse(JSON.stringify(db))));
  assert.deepEqual(plain(restored), db);
  assert.equal(restored.sessions[0].lessonId, "computer");
  assert.equal(restored.sessions[0].scheduledLessonId, "flexible");
  assert.equal(restored.sessions[0].scheduledLessonName, "دروس مهارتی");
  assert.equal(
    Object.hasOwn(classroom(restored).lessons[1], "assessmentScores"),
    false,
  );
});

for (const removed of ["computer", "flexible"])
  test(`same-name recreation of ${removed} cannot inherit historical references of its deleted identity`, () => {
    const db = fixture();
    db.sessions.push(session());
    db.masterSchedule = {};
    classroom(db).lessons.find((lesson) => lesson.id === removed).id =
      removed + "_new";
    const before = JSON.stringify(db);
    assert.throws(() => decode(codec.collectRecords(db)));
    assert.equal(JSON.stringify(db), before);
  });

test("restoring a supplemental session through undo requires both its original source and destination", () => {
  const db = fixture(),
    records = codec.collectRecords(db),
    undo = {
      id: catalog.id,
      revision: catalog.revision,
      action: "بازگردانی حذف جلسه",
      before: [{ key: "session:meeting", value: session() }],
    },
    restored = decode(validateUndo(undo, records));
  assert.deepEqual(plain(restored.sessions[0]), session());
  assert.equal(db.sessions.length, 0);
  for (const removed of ["computer", "flexible"]) {
    const replacement = structuredClone(db);
    replacement.masterSchedule = {};
    classroom(replacement).lessons.find((lesson) => lesson.id === removed).id =
      removed + "_new";
    const current = codec.collectRecords(replacement),
      before = JSON.stringify([...current]);
    assert.throws(() => validateUndo(undo, current));
    assert.equal(JSON.stringify([...current]), before);
  }
});

test("source cancellation keeps its source identity and cannot acquire destination provenance", () => {
  const db = fixture(),
    marker = {
      id: "cancelled_source",
      schoolId: "school",
      classId: "class",
      lessonId: "flexible",
      date: "2026-10-05",
      period: 0,
    };
  db.notHeldSessions.push(marker);
  const restored = decode(codec.collectRecords(db));
  assert.equal(restored.notHeldSessions[0].lessonId, "flexible");
  assert.equal(restored.sessions.length, 0);
  marker.scheduledLessonId = "flexible";
  marker.scheduledLessonName = "دروس مهارتی";
  assert.throws(() => decode(codec.collectRecords(db)));
});
