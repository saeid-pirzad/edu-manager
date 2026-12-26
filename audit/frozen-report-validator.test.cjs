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
  report.vocationalTheoryMinimum = 10;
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
    c,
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

test("new annual snapshots keep independent assessments and reject aggregate results", () => {
  const f = annualFixture(),
    student = f.report.classes[0].students[0],
    lesson = student.lessons[0];
  f.report.gradeAggregation = "none";
  student.average = null;
  lesson.final = null;
  lesson.passed = null;
  assert.equal(f.validate(), true);
  for (const [record, property, value] of [
    [student, "average", 15],
    [lesson, "final", 15],
    [lesson, "passed", false],
    [lesson.assessments.stages[0], "final", 1],
    [lesson.assessments.stages[0], "complete", false],
    [f.report, "gradeAggregation", "unsupported"],
  ]) {
    const original = record[property];
    record[property] = value;
    assert.throws(f.validate, /ساختار کارنامه ثابت معتبر نیست/);
    record[property] = original;
  }
});

test("quarter-up snapshots preserve raw inputs, rounded results, and infeasible adjustments", () => {
  const f = annualFixture(),
    student = f.report.classes[0].students[0],
    lesson = student.lessons[0];
  f.report.gradeAggregation = "none";
  f.report.assessmentRounding = "quarter-up";
  student.average = lesson.final = lesson.passed = null;
  lesson.assessments.stages = [
    [0, 0],
    [17, 14],
    [20, 19.5],
    [16, 16],
  ].map(([practical, theory], index) => ({
    assessmentId: "assessment-" + (index + 1),
    practicalWeight: 70,
    practical,
    theory,
    ...f.c.EduPolicy.assessment({ dualConfigurable: false }, practical, theory),
  }));
  const [, rounded, limited] = lesson.assessments.stages;
  assert.equal(rounded.final, 16.25);
  assert.equal(rounded.rawFinal, 16.1);
  assert.equal(rounded.theory, 14);
  assert.equal(rounded.practical, 17);
  assert.ok(rounded.adjustedPractical > 17);
  assert.equal(limited.final, 19.85);
  assert.equal(limited.quarterRoundingUnavailable, true);
  assert.equal(limited.adjustedPractical, undefined);
  const before = JSON.stringify(f.report);
  assert.equal(f.validate(), true);
  assert.equal(JSON.stringify(f.report), before);
  f.c.esc = String;
  f.c.gradeStatus = () => "تکمیل";
  vm.runInContext(
    fs.readFileSync(
      path.join(__dirname, "../src/workspace/reports/student.js"),
      "utf8",
    ),
    f.c,
  );
  assert.match(
    f.c.frozenLessonRows(lesson, { roundedAssessments: true }),
    /<td>17\.25<\/td><td>14<\/td><td>16\.25<\/td>/,
  );
  for (const [record, property, value] of [
    [f.report, "assessmentRounding", undefined],
    [f.report, "assessmentRounding", "nearest"],
    [rounded, "adjustedPractical", 17.25],
    [rounded, "rawFinal", 16.25],
    [rounded, "final", 16.5],
    [rounded, "reason", "نظری کمتر از ۱۰"],
    [rounded, "threshold", undefined],
    [rounded, "threshold", null],
    [rounded, "policyConfirmed", false],
    [rounded, "unitBased", true],
    [limited, "quarterRoundingUnavailable", undefined],
    [limited, "final", 20],
  ]) {
    const original = record[property],
      existed = Object.hasOwn(record, property);
    record[property] = value;
    assert.throws(f.validate, /ساختار کارنامه ثابت معتبر نیست/);
    if (existed) record[property] = original;
    else delete record[property];
  }
  assert.equal(f.validate(), true);
});

test("new annual snapshots keep one two-decimal result for vocational courses without an explicit policy", () => {
  const f = annualFixture(),
    student = f.report.classes[0].students[0],
    lesson = student.lessons[0];
  f.report.gradeAggregation = "none";
  student.average = lesson.final = lesson.passed = lesson.policy = null;
  for (const [mode, final] of [
    ["exact", 14.669],
    ["truncate-2", 14.66],
  ]) {
    f.report.assessmentRounding = mode;
    lesson.assessments.stages = lesson.assessments.stages.map((stage) => ({
      assessmentId: stage.assessmentId,
      practicalWeight: 70,
      practical: 16.67,
      theory: 10,
      ...f.c.EduPolicy.dual({}, 16.67, 10, {
        truncateFinal: mode === "truncate-2",
      }),
    }));
    assert.equal(lesson.assessments.stages[0].final, final);
    assert.equal(f.validate(), true);
  }
  const [stage] = lesson.assessments.stages;
  assert.equal(Object.hasOwn(stage, "exactFinal"), false);
  assert.equal(Object.hasOwn(stage, "rawFinal"), false);
  stage.exactFinal = "14.669";
  assert.throws(f.validate, /ساختار کارنامه ثابت معتبر نیست/);
  delete stage.exactFinal;
  stage.final = 14.669;
  assert.throws(f.validate, /ساختار کارنامه ثابت معتبر نیست/);
});

test("new frozen general stages require direct grades without a practical score or reported threshold", () => {
  const f = annualFixture(),
    student = f.report.classes[0].students[0],
    lesson = student.lessons[0];
  f.report.gradeAggregation = "none";
  f.report.assessmentRounding = "quarter-up";
  student.average = lesson.final = lesson.passed = null;
  lesson.policy = {
    ...f.c.EduPolicy.defaults("dual", f.report.year),
    subjectType: "general",
  };
  lesson.assessments.stages = lesson.assessments.stages.map((stage) => ({
    assessmentId: stage.assessmentId,
    practicalWeight: 70,
    practical: null,
    theory: stage.theory,
    ...f.c.EduPolicy.assessment(lesson.policy, null, stage.theory),
  }));
  assert.equal(f.validate(), true);
  lesson.assessments.stages[0].practical = 1;
  assert.throws(f.validate, /ساختار کارنامه ثابت معتبر نیست/);
  lesson.assessments.stages[0].practical = null;
  lesson.assessments.stages[0].threshold = 14;
  assert.throws(f.validate, /ساختار کارنامه ثابت معتبر نیست/);
});

test("marked archives can omit preexisting display derivations but cannot substitute or partially declare them", () => {
  const f = annualFixture(),
    student = f.report.classes[0].students[0],
    lesson = student.lessons[0];
  f.report.gradeAggregation = "none";
  f.report.assessmentRounding = "quarter-up";
  student.average = lesson.final = lesson.passed = null;
  lesson.policy = {
    ...f.c.EduPolicy.defaults("dual", f.report.year),
    dualConfigurable: true,
    passMin: 20,
  };
  const theory = 19.999999999999996;
  lesson.assessments.stages = lesson.assessments.stages.map((stage) => ({
    assessmentId: stage.assessmentId,
    practicalWeight: 70,
    practical: 20,
    theory,
    ...f.c.EduPolicy.assessment(lesson.policy, 20, theory),
  }));
  const [stage] = lesson.assessments.stages;
  assert.equal(stage.exactFinal, "19.9999999999999988");
  assert.equal(stage.exactFinalBelowMinimum, true);
  assert.equal(f.validate(), true);
  delete stage.exactFinal;
  assert.throws(f.validate, /ساختار کارنامه ثابت معتبر نیست/);
  delete stage.exactFinalBelowMinimum;
  assert.equal(f.validate(), true);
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

test("frozen reports retain historical written thresholds while new reports require ten", () => {
  const f = annualFixture();
  const student = f.report.classes[0].students[0];
  const lesson = student.lessons[0];
  f.report.gradeAggregation = "none";
  f.report.assessmentRounding = "quarter-up";
  student.average = lesson.final = lesson.passed = null;
  delete f.report.vocationalTheoryMinimum;
  const stages = (minimumTheory) =>
    [1, 2, 3, 4].map((number) => ({
      assessmentId: "assessment-" + number,
      practicalWeight: 70,
      practical: 20,
      theory: 0,
      ...f.c.EduPolicy.assessment({}, 20, 0, { minimumTheory }),
    }));
  lesson.assessments.stages = stages(0);
  const before = JSON.stringify(f.report);
  assert.equal(f.validate(), true);
  assert.equal(JSON.stringify(f.report), before);
  f.report.vocationalTheoryMinimum = 10;
  assert.throws(f.validate);
  lesson.assessments.stages = stages(10);
  assert.equal(f.validate(), true);
  assert.equal(lesson.assessments.stages[0].passed, false);
  f.report.vocationalTheoryMinimum = 9;
  assert.throws(f.validate);
});

test("a sparse annual frozen assessment bank is rejected with a clear validation error", () => {
  const f = annualFixture();
  delete f.report.classes[0].students[0].lessons[0].assessments.stages[2];
  const before = JSON.stringify(f.report);
  assert.throws(f.validate, /ساختار کارنامه ثابت معتبر نیست/);
  assert.equal(JSON.stringify(f.report), before);
});
