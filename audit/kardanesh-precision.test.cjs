"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
function fixture() {
  const c = vm.createContext({ structuredClone });
  for (const file of [
    "domain/data-boundary.js",
    "domain/grade-math.js",
    "domain/grade-policy.js",
    "domain/reporting/academic-results.js",
    "workspace/domain/defaults-numbers.js",
    "workspace/courses/rules.js",
    "workspace/drafts/inputs.js",
    "workspace/grading/events.js",
  ])
    vm.runInContext(
      fs.readFileSync(path.join(__dirname, "../src", file), "utf8"),
      c,
    );
  return c;
}

test("vocational mask separates digits without reinterpreting explicit decimals or other grade types", () => {
  const c = fixture();
  c.findClass = () => ({});
  c.getLessonObj = () => ({ gradingPolicy: { subjectType: "vocational" } });
  for (const [raw, shown] of [
    ["1", "1"],
    ["16", "16"],
    ["166", "16.6"],
    ["1667", "16.67"],
    ["۰۹۵۰", "09.50"],
    ["2000", "20.00"],
    ["0000", "00.00"],
    ["16.679", "16.679"],
    ["9.5", "9.5"],
    ["", ""],
    ["21", "21"],
    ["2050", "20.50"],
    ["12x3", "12x3"],
  ]) {
    const input = {
      dataset: { kind: "k" },
      value: raw,
      selectionStart: raw.length,
      selectionEnd: raw.length,
      setSelectionRange(start, end) {
        this.selectionStart = start;
        this.selectionEnd = end;
      },
    };
    c.maskVocationalGradeInput(input);
    assert.equal(input.value, shown, raw);
    assert.equal(
      input.selectionStart,
      shown.length,
      "caret remains at end: " + raw,
    );
  }
  const input = { dataset: { kind: "pod" }, value: "1667" };
  c.maskVocationalGradeInput(input);
  assert.equal(input.value, "1667");
  input.dataset.kind = "k";
  c.getLessonObj = () => ({ gradingPolicy: { subjectType: "general" } });
  c.maskVocationalGradeInput(input);
  assert.equal(input.value, "1667");
});
test("new vocational inputs retain two decimal digits without rounding or rejecting longer decimals", () => {
  const c = fixture();
  for (const [raw, value] of [
    ["16.679", 16.67],
    ["۱۶٫۶۷۹۹۹۹۹۹۹", 16.67],
    ["١٦٫٦٧٩", 16.67],
    ["9.999999", 9.99],
    [".009", 0],
    ["20.000000000000", 20],
  ]) {
    const result = c.parseGrade(raw, { maxDecimals: 2 });
    assert.equal(result.ok, true, raw);
    assert.equal(result.value, value, raw);
    assert.equal(Number(result.normalized), value);
  }
  for (const raw of [
    "20.001",
    "20.000000000000000001",
    "21",
    "-1",
    "1e1",
    "12.3x",
  ])
    assert.equal(c.parseGrade(raw, { maxDecimals: 2 }).ok, false, raw);
  assert.equal(
    c.parseGrade("16.679123").value,
    16.679123,
    "historical/general precision remains readable",
  );
});
test("draft, editor value and committed intent use the same truncated vocational input", () => {
  const c = fixture();
  const lesson = {
    gradeMode: "kardanesh",
    gradingPolicy: { subjectType: "vocational" },
  };
  const note = { dataset: {} };
  const input = {
    dataset: {
      kind: "k",
      class: "class",
      lesson: "lesson",
      student: "student",
      field: "assessment1Practical",
    },
    value: "۱۶٫۶۷۹",
    setAttribute() {},
    closest: () => null,
    parentElement: { querySelector: () => note },
  };
  Object.assign(c, {
    resetBusy: false,
    connectionRetired: false,
    periodLoading: false,
    draftTimer: null,
    db: { settings: {} },
    workspace: { revision: 1 },
    assessmentContext: { handles: () => false },
    canEditGradeInput: () => true,
    findClass: () => ({}),
    getLessonObj: () => lesson,
    drafts: new Map(),
    inputKey: () => "draft",
    storeDrafts() {},
    clearTimeout() {},
    setTimeout: () => 1,
  });
  c.gradeInput(input);
  assert.equal(input.value, "16.67");
  assert.equal(c.drafts.get("draft").value, "16.67");
  assert.equal(c.parseDraft(c.drafts.get("draft")).value, 16.67);
  assert.equal(note.dataset.state, "pending");
});
test("current assessments use one two-decimal result for grades, status and reports", () => {
  const c = fixture();
  const lesson = {
    gradingPolicy: c.EduPolicy.defaults("dual", "1405-1406"),
    assessmentScores: {
      "assessment-1": { student: { practical: 16.67, theory: 10 } },
    },
  };
  const before = JSON.stringify(lesson);
  const result = c.EduReportGrades.assessment(
    lesson,
    "student",
    "assessment-1",
  );
  assert.equal(result.final, 14.66);
  assert.equal(result.passed, true);
  assert.equal(result.practical, 16.67);
  assert.equal(result.adjustedPractical, undefined);
  assert.equal(result.exactFinal, undefined);
  assert.equal(c.EduReportGrades.assessmentFinalForReport(result), "14.66");
  assert.equal(
    c.EduReportGrades.assessmentFinalForReport(result, null, null, {
      workbook: true,
    }),
    14.66,
  );
  const boundaryPolicy = {
    ...lesson.gradingPolicy,
    dualConfigurable: true,
    passMin: 14.665,
  };
  const boundaryLesson = { ...lesson, gradingPolicy: boundaryPolicy };
  const currentBoundary = c.EduReportGrades.assessment(
    boundaryLesson,
    "student",
    "assessment-1",
  );
  const historicalBoundary = c.EduReportGrades.assessment(
    boundaryLesson,
    "student",
    "assessment-1",
    { truncateFinal: false },
  );
  assert.equal(currentBoundary.final, 14.66);
  assert.equal(currentBoundary.passed, false);
  assert.equal(historicalBoundary.final, 14.669);
  assert.equal(historicalBoundary.passed, true);
  lesson.assessmentScores["assessment-1"].student = {
    practical: 15.71,
    theory: 10,
  };
  const failed = c.EduReportGrades.assessment(
    lesson,
    "student",
    "assessment-1",
  );
  assert.equal(failed.final, 13.99);
  assert.equal(failed.passed, false);
  assert.equal(c.EduReportGrades.assessmentFinalForReport(failed), "13.99");
  lesson.assessmentScores["assessment-1"].student = {
    practical: 16.67,
    theory: 10,
  };
  assert.equal(JSON.stringify(lesson), before);
});
