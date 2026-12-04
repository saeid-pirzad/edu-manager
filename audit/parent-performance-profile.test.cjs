"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
function api() {
  const c = vm.createContext({});
  for (const file of ["attendance.js", "parent-performance.js"])
    vm.runInContext(
      fs.readFileSync(
        path.join(__dirname, "../src/domain/reporting", file),
        "utf8",
      ),
      c,
    );
  return c.EduReportParentPerformance;
}
const plain = (value) => JSON.parse(JSON.stringify(value));
function session(id, date, period, scores, extra = {}) {
  return {
    id,
    classId: "class",
    className: "Class",
    lessonId: "lesson",
    lessonName: "Lesson",
    date,
    period,
    academicTerm: "اول",
    participants: [
      {
        studentId: "selected",
        attendance: { status: "present", minutes: null },
        scores,
      },
      {
        studentId: "private",
        attendance: { status: "absent", minutes: null },
        scores: [{ type: "positive", value: 100, note: "PRIVATE_NOTE" }],
      },
    ],
    ...extra,
  };
}
function model(sessions) {
  return {
    audience: "parent",
    academicTerm: "اول و دوم",
    class: { id: "class", name: "Class" },
    student: { id: "selected" },
    sessions,
  };
}
function freeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const item of Object.values(value)) freeze(item);
  }
  return value;
}
test("parent profile reports exact point amounts and keeps activity separate from grades", () => {
  const m = freeze(
    model([
      session("earlier", "2026-10-01", 0, [
        { type: "classGrade", value: 0, note: "Zero is recorded" },
        { type: "positive", value: 0.1 },
        { type: "positive", value: 0.2 },
        { type: "positive", value: 0 },
        { type: "negative", value: 0.5, note: "Review" },
        { type: "homework", value: 2 },
        { type: "activity", value: 100 },
        { type: "unknown", value: 999, note: "Other observation" },
      ]),
      session("later", "2026-10-02", 1, [{ type: "classGrade", value: 20 }]),
    ]),
  );
  const before = JSON.stringify(m),
    p = plain(api().build(m)),
    lesson = p.lessons[0];
  assert.equal(lesson.positive.sum, 0.3);
  assert.equal(lesson.positive.count, 3);
  assert.equal(lesson.negative.sum, 0.5);
  assert.equal(lesson.netPoints, -0.2);
  assert.equal(lesson.grades.average, 10);
  assert.equal(lesson.grades.sum, 20);
  assert.equal(lesson.grades.overflow, false);
  assert.equal(lesson.grades.min, 0);
  assert.equal(lesson.grades.max, 20);
  assert.equal(lesson.grades.latest.value, 20);
  assert.equal(lesson.homework.sum, 2);
  assert.equal(lesson.activity.sum, 100);
  assert.equal(lesson.otherCount, 1);
  assert.equal(lesson.noteCount, 3);
  assert.equal(lesson.recordCount, 9);
  assert.equal(p.totals.grades.average, null);
  assert.equal(p.totals.grades.sum, null);
  assert.equal(p.totals.grades.min, null);
  assert.equal(p.totals.grades.latest, null);
  assert.equal(p.totals.netPoints, -0.2);
  assert.equal(JSON.stringify(m), before);
  assert.doesNotMatch(JSON.stringify(p), /PRIVATE_NOTE|private/);
});
test("missing and invalid values stay visible but never become zero or enter arithmetic", () => {
  const p = plain(
    api().build(
      model([
        session("x", "2026-10-01", 0, [
          ...[
            null,
            undefined,
            "",
            "  ",
            "18",
            true,
            NaN,
            Infinity,
            -1,
            21,
            0,
          ].map((value) => ({ type: "classGrade", value })),
          { type: "negative", note: "NOTE_ONLY" },
          { type: "negative", value: "0.5" },
          { type: "negative", value: -1 },
          { type: "negative", value: 0 },
        ]),
      ]),
    ),
  );
  const lesson = p.lessons[0];
  assert.deepEqual(
    [
      lesson.grades.count,
      lesson.grades.numericCount,
      lesson.grades.missingCount,
      lesson.grades.invalidCount,
    ],
    [11, 1, 4, 6],
  );
  assert.equal(lesson.grades.average, 0);
  assert.equal(lesson.grades.sum, 0);
  assert.equal(lesson.grades.latest.value, 0);
  assert.equal(lesson.negative.count, 4);
  assert.equal(lesson.negative.numericCount, 1);
  assert.equal(lesson.negative.missingCount, 1);
  assert.equal(lesson.negative.invalidCount, 2);
  assert.equal(lesson.negative.sum, 0);
  assert.equal(lesson.positive.sum, null);
  assert.equal(lesson.netPoints, 0);
  assert.equal(
    lesson.records.find((row) => row.note === "NOTE_ONLY").value,
    null,
  );
  assert.equal(
    lesson.records.find((row) => row.note === "NOTE_ONLY").valueStatus,
    "missing",
  );
  assert.equal(
    lesson.records.find((row) => row.value === "18").valueStatus,
    "invalid",
  );
  assert.equal(
    lesson.records.find((row) => row.value === 0).valueStatus,
    "numeric",
  );
});
test("equal lesson names do not merge identities and an ungraded lesson remains present", () => {
  const p = plain(
    api().build(
      model([
        session("a", "2026-10-01", 0, [{ type: "classGrade", value: 10 }]),
        session("b", "2026-10-01", 1, [{ type: "classGrade", value: 20 }], {
          lessonId: "lesson2",
        }),
        session("c", "2026-10-02", 0, [], { lessonId: "lesson3" }),
        session(
          "elsewhere",
          "2026-10-02",
          1,
          [{ type: "positive", value: 999 }],
          { classId: "different-class" },
        ),
        session("not-member", "2026-10-02", 2, [], {
          participants: [
            {
              studentId: "private",
              scores: [{ type: "positive", value: 1000 }],
            },
          ],
        }),
      ]),
    ),
  );
  assert.equal(p.lessons.length, 3);
  assert.deepEqual(
    p.lessons.map((row) => row.grades.average),
    [10, 20, null],
  );
  assert.equal(p.lessons[2].recordCount, 0);
  assert.equal(p.lessons[2].grades.sum, null);
  assert.equal(p.lessons[2].positive.sum, null);
  assert.equal(p.lessons[2].netPoints, null);
  assert.equal(p.totals.sessions, 3);
  assert.equal(p.totals.grades.numericCount, 2);
  assert.equal(p.totals.grades.average, null);
});

test("class-grade totals are exact, separate from other grade types, and may exceed twenty", () => {
  const profile = plain(
      api().build(
        model([
          session("s1", "2026-10-01", 0, [
            { type: "classGrade", value: 17 },
            { type: "mostamar", value: 20 },
            { type: "payani", value: 19 },
            { type: "classGrade", value: 21 },
            { type: "classGrade", value: "18" },
            { type: "classGrade", value: null },
          ]),
          session("s2", "2026-10-02", 0, [
            { type: "classGrade", value: 18 },
            { type: "classGrade", value: 0 },
          ]),
          session(
            "s3",
            "2026-10-02",
            1,
            [
              { type: "classGrade", value: 0.1 },
              { type: "classGrade", value: 0.2 },
            ],
            { lessonId: "lesson2" },
          ),
        ]),
      ),
    ),
    classGrades = profile.lessons[0].grades.byType.find(
      (row) => row.type === "classGrade",
    );
  assert.equal(classGrades.sum, 35);
  assert.equal(classGrades.numericCount, 3);
  assert.equal(classGrades.invalidCount, 2);
  assert.equal(classGrades.missingCount, 1);
  assert.equal(classGrades.average, 35 / 3);
  assert.equal(profile.lessons[0].grades.sum, 74);
  assert.equal(profile.lessons[1].grades.sum, 0.3);
  assert.equal(profile.totals.grades.sum, null);
  assert.equal(profile.totals.grades.byType[2].sum, null);
});
test("attendance preserves separate raw late counts and excludes leave or unset from the rate", () => {
  const sessions = ["present", "late", "absent", "leave", "unknown"].map(
    (status, i) =>
      session("s" + i, "2026-10-01", i, [], {
        participants: [
          {
            studentId: "selected",
            attendance: { status, minutes: status === "late" ? 10 : null },
            scores: [],
          },
        ],
      }),
  );
  const p = plain(api().build(model(sessions))),
    att = p.lessons[0].attendance;
  assert.deepEqual(
    [att.present, att.late, att.absent, att.leave, att.unknown],
    [1, 1, 1, 1, 1],
  );
  assert.equal(att.rate, 66.7);
  assert.equal(att.lateMinutes, 10);
  assert.equal(att.lateMinutesRecorded, 1);
  assert.deepEqual(p.totals.attendance, att);
});
test("stable chronological evidence and latest grade use date then bell then session identity", () => {
  const p = plain(
    api().build(
      model([
        session("last", "2026-10-03", 2, [{ type: "classGrade", value: 18 }], {
          academicTerm: "دوم",
          moduleName: "Module",
          unitName: "Unit",
        }),
        session("z", "2026-10-02", 0, [{ type: "classGrade", value: 16 }]),
        session("a", "2026-10-02", 0, [{ type: "classGrade", value: 14 }]),
        session("first", "2026-10-01", 1, [
          { type: "mostamar", value: 12 },
          { type: "payani", value: 10 },
        ]),
      ]),
    ),
  );
  const lesson = p.lessons[0];
  assert.deepEqual(
    lesson.records.map((record) => record.value),
    [12, 10, 14, 16, 18],
  );
  assert.deepEqual(lesson.grades.latest, {
    value: 18,
    date: "2026-10-03",
    period: 2,
    academicTerm: "دوم",
  });
  assert.equal(
    lesson.grades.byType.find((row) => row.type === "mostamar").average,
    12,
  );
  assert.equal(
    lesson.grades.byType.find((row) => row.type === "classGrade").average,
    16,
  );
  assert.equal(lesson.records.at(-1).moduleName, "Module");
  assert.equal(lesson.records.at(-1).unitName, "Unit");
});
test("overflow is explicit, no partial net is exposed, and tiny values survive", () => {
  const p = plain(
    api().build(
      model([
        session("x", "2026-10-01", 0, [
          { type: "positive", value: Number.MAX_VALUE },
          { type: "positive", value: Number.MAX_VALUE },
          { type: "negative", value: Number.MAX_VALUE },
          { type: "negative", value: Number.MAX_VALUE },
          { type: "activity", value: 1e-100 },
          { type: "activity", value: 2e-100 },
        ]),
      ]),
    ),
  );
  assert.equal(p.lessons[0].positive.sum, null);
  assert.equal(p.lessons[0].positive.overflow, true);
  assert.equal(p.lessons[0].netPoints, null);
  assert.equal(p.lessons[0].netPointsOverflow, true);
  assert.equal(p.lessons[0].activity.sum, 3e-100);
  assert.doesNotThrow(() => JSON.stringify(p));
});
test("a management report or missing selected identity cannot disclose peer records", () => {
  const m = model([
    session("s", "2026-10-01", 0, [{ type: "positive", value: 1 }]),
  ]);
  for (const input of [
    { ...m, audience: "management" },
    { ...m, student: null },
    { ...m, class: null },
  ]) {
    const p = plain(api().build(input));
    assert.equal(p.lessons.length, 0);
    assert.equal(p.totals.recordCount, 0);
    assert.equal(p.totals.positive.sum, null);
  }
});
