"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm"),
  path = require("node:path");
const c = vm.createContext({ structuredClone });
for (const name of [
  "academic-year",
  "academic-year-model",
  "grade-policy",
  "session-slots",
  "supplemental-migration",
])
  vm.runInContext(
    fs.readFileSync(
      path.join(__dirname, "../src/domain/" + name + ".js"),
      "utf8",
    ),
    c,
  );
const M = c.EduSupplementalMigration;
const plain = (value) => JSON.parse(JSON.stringify(value));
function fixture() {
  const lesson = (id) => ({
    id,
    name: id,
    gradeMode: "standard",
    poudmans: [],
    assessmentScores: { "assessment-1": {} },
  });
  return new Map([
    [
      "meta",
      {
        layout: [{ id: "school", classes: ["class"] }],
        masterSchedule: {
          "2-2-all": {
            schoolId: "school",
            classId: "class",
            lessonId: "theory",
          },
        },
        notHeldSessions: [
          {
            id: "closed",
            classId: "class",
            lessonId: "theory",
            date: "2026-10-05",
            period: 0,
          },
        ],
        supplementalPlans: {
          theory: {
            classId: "class",
            destinations: { one: "computer", two: "drawing" },
          },
        },
      },
    ],
    [
      "class:class",
      {
        id: "class",
        lessons: [lesson("theory"), lesson("computer"), lesson("drawing")],
      },
    ],
    ...["one", "two"].map((id, period) => [
      "session:" + id,
      {
        id,
        schoolId: "school",
        classId: "class",
        lessonId: "theory",
        date: "2026-11-30",
        period: period + 2,
        roster: [{ id: "student", name: "Student" }],
        attendance: { student: "late:12" },
        scores: [
          {
            studentId: "student",
            type: "classGrade",
            value: 17.25,
            note: "Original",
          },
        ],
        teachingLog: { topics: [], note: "Private plan" },
        poudmanId: null,
        unitId: null,
      },
    ]),
  ]);
}
test("one session transfers immediately, preserves other saved choices and converts the source only after the last transfer", () => {
  const before = fixture(),
    first = M.build(before, "class", "theory", "one");
  assert.equal(first.get("session:one").lessonId, "computer");
  assert.deepEqual(first.get("session:two"), before.get("session:two"));
  assert.deepEqual(first.get("class:class"), before.get("class:class"));
  assert.deepEqual(
    plain(first.get("meta").supplementalPlans.theory.destinations),
    { two: "drawing" },
  );
  assert.equal(M.transition(before, first).sessions.size, 1);
  const sessions = [...first]
    .filter(([key]) => key.startsWith("session:"))
    .map(([, s]) => s);
  assert.equal(
    M.isPendingSource(
      first.get("meta").supplementalPlans,
      "class",
      "theory",
      sessions,
    ),
    true,
  );
  assert.equal(M.isPendingSource({}, "class", "theory", sessions), false);
  assert.equal(
    M.isPendingSource(
      first.get("meta").supplementalPlans,
      "other",
      "theory",
      sessions,
    ),
    false,
  );
  const final = M.build(first, "class", "theory", "two");
  assert.equal(M.transition(first, final).sessions.size, 1);
  assert.equal(final.get("class:class").lessons[0].usage, "supplemental");
  assert.equal(final.get("meta").supplementalPlans, undefined);
  assert.deepEqual(final.get("session:one"), first.get("session:one"));
  assert.throws(() => M.build(first, "class", "theory", "one"));
});
test("a remaining session needs no destination yet; partial transfer retains its restore marker", () => {
  const before = fixture();
  delete before.get("meta").supplementalPlans.theory.destinations.two;
  const after = M.build(before, "class", "theory", "one");
  assert.deepEqual(
    plain(after.get("meta").supplementalPlans.theory.destinations),
    {},
  );
  assert.equal(M.transition(before, after).sessions.size, 1);
  assert.throws(() => M.build(after, "class", "theory", "two"));
  after.get("session:two").attendance.student = "absent";
  assert.throws(() => M.transition(before, after));
});
test("migration preserves all session data, markers and schedule while assigning different destinations", () => {
  const before = fixture(),
    original = JSON.stringify([...before]),
    after = M.build(before, "class", "theory");
  assert.equal(JSON.stringify([...before]), original);
  for (const [id, target] of [
    ["one", "computer"],
    ["two", "drawing"],
  ]) {
    const s = after.get("session:" + id);
    assert.equal(s.lessonId, target);
    assert.equal(s.scheduledLessonId, "theory");
    const restored = structuredClone(s);
    restored.lessonId = "theory";
    delete restored.scheduledLessonId;
    delete restored.scheduledLessonName;
    assert.deepEqual(restored, before.get("session:" + id));
  }
  assert.deepEqual(
    after.get("meta").masterSchedule,
    before.get("meta").masterSchedule,
  );
  assert.deepEqual(
    after.get("meta").notHeldSessions,
    before.get("meta").notHeldSessions,
  );
  assert.equal(after.get("class:class").lessons[0].usage, "supplemental");
  assert.equal(after.get("meta").supplementalPlans, undefined);
  const transfer = M.transition(before, after);
  const changes = c.EduSessionSlots.changes({
    changed: [...after]
      .filter(([key]) => key.startsWith("session:"))
      .map(([k, v]) => [k, JSON.stringify(v)]),
    before: [...before].map(([key, value]) => ({ key, value })),
    removed: [],
    migratedRecords: transfer.sessions,
  });
  assert.equal(changes.guarded.length, 0);
  assert.throws(() =>
    c.EduSessionSlots.changes({
      changed: [["session:one", JSON.stringify(after.get("session:one"))]],
      before: [{ key: "session:one", value: before.get("session:one") }],
      removed: [],
    }),
  );
});
for (const [label, mutate] of [
  [
    "missing destination",
    (r) => delete r.get("meta").supplementalPlans.theory.destinations.two,
  ],
  ["deleted destination", (r) => r.get("class:class").lessons.pop()],
  [
    "supplemental destination",
    (r) => (r.get("class:class").lessons[1].usage = "supplemental"),
  ],
  [
    "new unreviewed session",
    (r) => r.set("session:new", { ...r.get("session:one"), id: "new" }),
  ],
  [
    "official grade",
    (r) =>
      (r.get("class:class").lessons[0].assessmentScores[
        "assessment-1"
      ].student = { theory: 12 }),
  ],
  [
    "legacy final grade",
    (r) => (r.get("session:one").scores[0].type = "payani"),
  ],
  ["module link", (r) => (r.get("session:one").poudmanId = "module")],
])
  test("migration rejects " + label, () => {
    const r = fixture();
    mutate(r);
    assert.throws(() => M.build(r, "class", "theory"));
  });
for (const [label, mutate] of [
  ["attendance", (r) => (r.get("session:one").attendance.student = "absent")],
  ["grade", (r) => (r.get("session:one").scores[0].value = 20)],
  ["date", (r) => (r.get("session:one").date = "2026-12-01")],
  ["missing session", (r) => r.delete("session:two")],
  ["schedule", (r) => (r.get("meta").masterSchedule = {})],
  [
    "unrelated lesson",
    (r) => (r.get("class:class").lessons[1].name = "changed"),
  ],
])
  test("atomic migration rejects changed " + label, () => {
    const before = fixture(),
      after = M.build(before, "class", "theory");
    mutate(after);
    assert.throws(() => M.transition(before, after));
  });
test("draft schema rejects malformed selections and accepts unresolved deleted IDs for later correction", () => {
  assert.throws(() =>
    M.validatePlans({
      theory: { classId: "class", destinations: { one: "theory" } },
    }),
  );
  assert.throws(() =>
    M.validatePlans({ theory: { classId: "class", destinations: [] } }),
  );
  M.validatePlans({
    theory: { classId: "class", destinations: { deleted: "deleted-target" } },
  });
  assert.equal(
    plain(M.inspect(fixture(), "class", "theory").pending).length,
    0,
  );
});
