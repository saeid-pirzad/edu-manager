"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const context = vm.createContext({});
vm.runInContext(
  fs.readFileSync(
    path.join(__dirname, "../assets/scripts/frozen-report-validator.js"),
    "utf8",
  ),
  context,
);
const dependencies = {
  assertSafeDataTree: () => {},
  isDataObject: (value) =>
    !!value && typeof value === "object" && !Array.isArray(value),
  isSafeRecordId: (value) =>
    typeof value === "string" && /^[A-Za-z0-9_-]{1,120}$/.test(value),
  // Assessment recalculation is covered by browser tests using real domain math.
  weightedKardanesh: () => {
    throw Error("Unexpected assessment in legacy fixture");
  },
};
const validate = (report) =>
  context.EduFrozenReportValidator.validate(report, dependencies);
const fixture = () => ({
  id: "r1",
  workspace: "w1",
  year: "1405-1406",
  term: "اول",
  at: "2026-10-25T00:00:00Z",
  classes: [
    {
      school: "مدرسه",
      name: "کلاس",
      students: [
        {
          id: "s1",
          name: "هنرجو",
          average: 16,
          lessons: [
            {
              id: "l1",
              name: "درس",
              mode: "kardanesh",
              practical: 18,
              theory: 12,
              final: 16.2,
              passed: true,
            },
          ],
        },
      ],
    },
  ],
});
test("legacy frozen reports validate without adding fabricated assessments", () => {
  const report = fixture(),
    original = JSON.stringify(report);
  assert.equal(validate(report), true);
  assert.equal(JSON.stringify(report), original);
  assert.equal(report.classes[0].students[0].lessons[0].assessments, undefined);
});
test("frozen reports reject invalid scores and malformed dates", () => {
  for (const value of [-1, 21, Infinity, NaN, "18"]) {
    const report = fixture();
    report.classes[0].students[0].lessons[0].final = value;
    assert.throws(() => validate(report));
  }
  const report = fixture();
  report.at = "not-a-date";
  assert.throws(() => validate(report));
});
test("frozen reports reject duplicate student, lesson and module identities", () => {
  const students = fixture();
  students.classes[0].students.push(
    structuredClone(students.classes[0].students[0]),
  );
  assert.throws(() => validate(students));
  const lessons = fixture();
  const student = lessons.classes[0].students[0];
  student.lessons.push(structuredClone(student.lessons[0]));
  assert.throws(() => validate(lessons));
  const modules = fixture();
  modules.classes[0].students[0].lessons[0].modules = [
    { id: "m1", name: "اول" },
    { id: "m1", name: "دوم" },
  ];
  assert.throws(() => validate(modules));
});

function annualFixture() {
  const c = vm.createContext({ structuredClone });
  for (const file of [
    "domain/data-boundary.js",
    "domain/grade-math.js",
    "domain/grade-policy.js",
    "domain/reporting/academic-results.js",
    "workspace/domain/defaults-numbers.js",
    "validation/frozen-report.js",
  ])
    vm.runInContext(
      fs.readFileSync(path.join(__dirname, "../src", file), "utf8"),
      c,
      { filename: file },
    );
  const report = fixture();
  report.scope = "academic-year";
  delete report.term;
  const student = report.classes[0].students[0],
    lesson = student.lessons[0],
    stages = [
      [0, 0],
      [12, 15],
      [18, 20],
      [16, 10],
    ].map(([practical, theory], index) => ({
      assessmentId: "assessment-" + (index + 1),
      practical,
      theory,
      ...c.weightedKardanesh(practical, theory),
      complete: true,
      threshold: 14,
      practicalWeight: 70,
    }));
  const result = c.EduReportGrades.annual(stages);
  Object.assign(lesson, {
    practical: null,
    theory: null,
    final: result.final,
    passed: result.passed,
    assessments: { version: 2, stages },
  });
  student.average = result.final;
  return {
    report,
    validate: () =>
      c.EduFrozenReportValidator.validate(report, {
        assertSafeDataTree: c.assertSafeDataTree,
        isDataObject: c.isDataObject,
        isSafeRecordId: c.isSafeRecordId,
        weightedKardanesh: c.weightedKardanesh,
        gradePolicy: c.EduPolicy,
        academicGrades: c.EduReportGrades,
      }),
  };
}

test("annual frozen reports preserve four real results and exact zero without mutating the source", () => {
  const f = annualFixture(),
    before = JSON.stringify(f.report);
  assert.equal(f.validate(), true);
  assert.equal(
    f.report.classes[0].students[0].lessons[0].assessments.stages[0].final,
    0,
  );
  assert.equal(JSON.stringify(f.report), before);
});

for (const value of [null, undefined, "stage", 0, false, [], {}])
  test(`malformed annual frozen assessment ${JSON.stringify(value)} gets a clear validation error before property access`, () => {
    const f = annualFixture();
    f.report.classes[0].students[0].lessons[0].assessments.stages[0] = value;
    const before = JSON.stringify(f.report);
    assert.throws(
      f.validate,
      (error) =>
        error.name !== "TypeError" &&
        /ساختار کارنامه ثابت معتبر نیست/.test(error.message),
    );
    assert.equal(JSON.stringify(f.report), before);
  });

test("a sparse annual frozen assessment bank is rejected with a clear validation error", () => {
  const f = annualFixture();
  delete f.report.classes[0].students[0].lessons[0].assessments.stages[2];
  const before = JSON.stringify(f.report);
  assert.throws(f.validate, /ساختار کارنامه ثابت معتبر نیست/);
  assert.equal(JSON.stringify(f.report), before);
});
