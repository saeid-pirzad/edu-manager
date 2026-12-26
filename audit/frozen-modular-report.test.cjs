"use strict";

const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");

function fixture() {
  const c = vm.createContext({
    structuredClone,
    workspace: {
      id: "first",
      year: "1405-1406",
      term: "اول",
      termKind: "first",
    },
    getSortedStudents: (classroom) => classroom.students,
    knownStudents: (classroom) => [
      ...classroom.students,
      ...(classroom.archivedStudents || []),
    ],
    window: {},
    esc: (value) =>
      String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;"),
  });
  for (const file of [
    "domain/data-boundary.js",
    "domain/grade-math.js",
    "domain/grade-policy.js",
    "domain/reporting/academic-results.js",
    "workspace/domain/defaults-numbers.js",
    "legacy/grading/calculation.js",
    "legacy/grading/kardanesh.js",
    "services/grading-results.js",
    "workspace/grading/results.js",
    "workspace/courses/results.js",
    "workspace/reports/finalize.js",
    "workspace/reports/student.js",
    "validation/frozen-report.js",
    "legacy/students/archive.js",
  ])
    vm.runInContext(
      fs.readFileSync(path.join(__dirname, "../src", file), "utf8"),
      c,
      { filename: file },
    );
  c.old = { calcStudentLesson: c.legacy_calcStudentLesson };
  c.gradeStatus = c.policyStatus;
  const grades = [{ m: 3.5, c: 3 }, { m: 0, c: 2 }, { m: 1.5 }, {}],
    lesson = {
      id: "lesson",
      name: "درس پودمانی",
      gradeMode: "standard",
      gradingPolicy: c.EduPolicy.defaults("modular", "1405-1406"),
      poudmans: grades.map((inputs, index) => ({
        id: "module-" + index,
        name: "پودمان " + index,
        units: [],
        podScores: { student: inputs, other: { m: 5, c: 3 } },
      })),
    },
    classroom = {
      id: "class",
      name: "کلاس",
      students: [{ id: "student", name: "هنرجو" }],
      archivedStudents: [
        { id: "archived", name: "بایگانی" },
        { id: "other", name: "هنرجوی دیگر" },
      ],
      lessons: [lesson],
    };
  c.db = {
    schools: [{ id: "school", name: "مدرسه", classes: [classroom] }],
    sessions: [],
  };
  const report = () => {
    const { classes } = c.finalReportData();
    return {
      id: "report",
      workspace: "first",
      year: "1405-1406",
      ...(c.workspace.scope === "academic-year"
        ? {
            scope: "academic-year",
            gradeAggregation: "none",
            assessmentRounding: "quarter-up",
            ...(classes.some((classroom) =>
              classroom.students.some(
                (student) => student.membership === "archived",
              ),
            )
              ? { studentCoverage: "active-and-archived-grades" }
              : {}),
          }
        : { term: "اول" }),
      at: "2026-11-02T00:00:00.000Z",
      classes,
    };
  };
  return { c, lesson, classroom, report };
}

test("frozen annual modules preserve detached per-student raw inputs, exact zero and partial progress", () => {
  const { c, lesson, report } = fixture(),
    snapshot = report(),
    modules = snapshot.classes[0].students[0].lessons[0].modules;
  assert.equal(c.finalReportData().missing.length, 0);
  assert.deepEqual(
    JSON.parse(JSON.stringify(modules.map((module) => module.inputs))),
    [
      { m: 3.5, c: 3 },
      { m: 0, c: 2 },
      { m: 1.5, c: null },
      { m: null, c: null },
    ],
  );
  assert.equal(modules[0].final, 18.5);
  assert.equal(modules[1].final, 10);
  assert.equal(modules[2].final, null);
  assert.equal(c.validateFrozenReport(snapshot), true);
  const before = JSON.stringify(snapshot);
  lesson.poudmans[0].podScores.student.m = 5;
  lesson.poudmans[0].name = "نام جدید";
  assert.equal(JSON.stringify(snapshot), before);
});

test("closing the current year requires every module grade and keeps the individual results in the frozen report", () => {
  const { c, lesson, report } = fixture();
  c.workspace.scope = "academic-year";
  const progress = c.finalReportData();
  assert.equal(progress.missing.length, 2);
  assert.match(progress.missing[0], /پودمان 2$/);
  assert.match(progress.missing[1], /پودمان 3$/);

  lesson.poudmans[2].podScores.student.c = 2;
  lesson.poudmans[3].podScores.student = { m: 2, c: 2 };
  assert.equal(c.finalReportData().missing.length, 0);
  const snapshot = report();
  const student = snapshot.classes[0].students[0],
    saved = student.lessons[0];
  assert.equal(student.average, null);
  assert.equal(saved.passed, null);
  assert.equal(saved.final, null);
  assert.equal(saved.modules[1].passed, false);
  assert.equal(saved.modules[1].final, 10);
  assert.equal(c.validateFrozenReport(snapshot), true);
  const html = c.frozenLessonRows(saved, { independent: true });
  assert.match(html, /18\.50/);
  assert.match(html, /<strong>10<\/strong>/);
  assert.match(html, /نیازمند جبران/);
  assert.doesNotMatch(html, /نهایی درس|report-modular-final/);

  const withoutVersion = structuredClone(snapshot);
  delete withoutVersion.classes[0].students[0].lessons[0].policy.version;
  assert.throws(() => c.validateFrozenReport(withoutVersion));
  const withoutPolicy = structuredClone(snapshot);
  withoutPolicy.classes[0].students[0].lessons[0].policy = null;
  assert.throws(() => c.validateFrozenReport(withoutPolicy));
});

test("an annual frozen report preserves zero and partial marks across archived pupils' real courses", async () => {
  const { c, lesson, classroom, report } = fixture();
  c.workspace.scope = "academic-year";
  for (const [index, module] of lesson.poudmans.entries()) {
    module.podScores.student = { m: 2, c: 2 };
    module.podScores.other = index === 1 ? { m: 0 } : {};
  }
  const annualStages = (general) =>
    Object.fromEntries(
      [1, 2, 3, 4].map((stage) => [
        "assessment-" + stage,
        {
          student: general ? { theory: 20 } : { practical: 20, theory: 20 },
          ...(stage === 2
            ? { other: general ? { theory: 0 } : { practical: 0 } }
            : {}),
        },
      ]),
    );
  const dual = {
    id: "dual",
    name: "درس عملی و نظری",
    gradeMode: "kardanesh",
    gradingPolicy: c.EduPolicy.defaults("dual", c.workspace.year),
    assessmentScores: annualStages(false),
    poudmans: [],
  };
  classroom.lessons.push(
    dual,
    {
      ...dual,
      id: "general",
      name: "درس عمومی",
      gradingPolicy: { ...dual.gradingPolicy, subjectType: "general" },
      assessmentScores: annualStages(true),
    },
    {
      ...lesson,
      id: "unit_course",
      name: "درس واحد کار",
      gradingPolicy: {
        ...lesson.gradingPolicy,
        version: 2,
        modularScope: "unit",
      },
      poudmans: [
        {
          id: "unit_module",
          name: "پودمان واحدها",
          units: [
            {
              id: "unit",
              name: "واحد اول",
              competencyScores: { student: { m: 5, c: 3 }, other: { c: 1 } },
            },
            {
              id: "unit_empty",
              name: "واحد دوم",
              competencyScores: { student: { m: 5, c: 3 } },
            },
          ],
        },
      ],
    },
    {
      ...lesson,
      id: "unused",
      name: "درس بدون نمره بایگانی",
      poudmans: [
        {
          id: "unused_module",
          name: "پودمان بدون نمره بایگانی",
          units: [],
          podScores: { student: { m: 5, c: 3 } },
        },
      ],
    },
  );
  const destination = {
    id: "destination",
    name: "کلاس مقصد",
    students: [classroom.archivedStudents[1]],
    archivedStudents: [],
    lessons: [
      {
        ...dual,
        id: "destination_lesson",
        assessmentScores: Object.fromEntries(
          [1, 2, 3, 4].map((stage) => [
            "assessment-" + stage,
            { other: { practical: 20, theory: 20 } },
          ]),
        ),
      },
    ],
  };
  c.db.schools[0].classes.push(destination);
  assert.equal(c.finalReportData().missing.length, 0);
  const snapshot = report(),
    [active, archived] = snapshot.classes[0].students,
    [moduleLesson, dualLesson, generalLesson, unitLesson] = archived.lessons,
    unit = unitLesson.modules[0].units[0];
  assert.equal(snapshot.studentCoverage, "active-and-archived-grades");
  assert.equal(active.membership, undefined);
  assert.equal(archived.id, "other");
  assert.equal(archived.membership, "archived");
  assert.equal(archived.lessons.length, 4);
  const [destinationStudent] = snapshot.classes[1].students;
  assert.equal(destinationStudent.id, archived.id);
  assert.equal(destinationStudent.membership, undefined);
  assert.equal(destinationStudent.lessons[0].assessments.stages[1].final, 20);
  assert.equal(moduleLesson.modules[1].inputs.m, 0);
  assert.equal(moduleLesson.modules[1].inputs.c, null);
  assert.equal(dualLesson.assessments.stages[1].practical, 0);
  assert.equal(dualLesson.assessments.stages[1].theory, null);
  assert.equal(dualLesson.assessments.stages[1].final, null);
  assert.equal(generalLesson.assessments.stages[1].final, 0);
  assert.equal(unit.inputs.c, 1);
  assert.equal(unit.inputs.m, null);
  assert.equal(unit.complete, false);
  assert.equal(unit.passed, null);
  assert.equal(c.validateFrozenReport(snapshot), true);
  assert.equal(
    c.validateFrozenReport(JSON.parse(JSON.stringify(snapshot))),
    true,
  );

  let html = "";
  Object.assign(c, {
    connection: {},
    preserveAsyncTarget: () => () => {},
    readRecord: async () => snapshot,
    showModal: (_heading, content) => {
      html = content;
    },
  });
  await c.showFrozenReport(snapshot.id);
  assert.match(html, /هنرجوی بایگانی‌شده/);
  const archivedHtml = html
    .split("هنرجوی بایگانی‌شده")[1]
    .split("</article>")[0];
  assert.doesNotMatch(archivedHtml, /درس بدون نمره بایگانی/);
  assert.doesNotMatch(archivedHtml, /ارزشیابی ۱|ارزشیابی ۳|ارزشیابی ۴/);

  for (const [object, field, invalid] of [
    [snapshot, "studentCoverage", undefined],
    [archived, "membership", undefined],
    [archived, "lessons", []],
    [dualLesson.assessments.stages[1], "final", 0],
    [dualLesson.assessments.stages[1], "theory", undefined],
    [generalLesson.assessments.stages[1], "practical", 0],
    [moduleLesson.modules[1], "final", 0],
    [unit, "passed", false],
    [unit, "exactFinal", "0"],
  ]) {
    const valid = object[field];
    object[field] = invalid;
    assert.throws(
      () => c.validateFrozenReport(snapshot),
      /ساختار کارنامه ثابت معتبر نیست/,
    );
    object[field] = valid;
  }
  assert.equal(c.validateFrozenReport(snapshot), true);
  c.db.schools[0].classes.pop();
  classroom.students = [];
  assert.equal(c.finalReportData().missing.length, 0);
});

test("frozen module rows reveal completed, failed, partial and empty modules with their real inputs", () => {
  const { c, report } = fixture(),
    lesson = report().classes[0].students[0].lessons[0],
    before = JSON.stringify(lesson),
    html = c.frozenLessonRows(lesson);
  for (let index = 0; index < 4; index++)
    assert.match(html, new RegExp('data-module-id="module-' + index + '"'));
  for (const fragment of [
    "18.50",
    "<strong>10</strong>",
    "<b>3.5</b>",
    "<b>0</b>",
    "<b>1.5</b>",
  ])
    assert.ok(html.includes(fragment), fragment);
  assert.doesNotMatch(html, /<strong>20(?:\.00)?<\/strong>/);
  assert.equal(JSON.stringify(lesson), before);
});

test("result-only old frozen reports remain valid and show every module without fabricating raw grades", () => {
  const { c, report } = fixture(),
    snapshot = report(),
    lesson = snapshot.classes[0].students[0].lessons[0];
  for (const module of lesson.modules) delete module.inputs;
  const before = JSON.stringify(snapshot);
  assert.equal(c.validateFrozenReport(snapshot), true);
  const html = c.frozenLessonRows(lesson);
  assert.match(html, /18\.50/);
  assert.match(html, /<strong>10<\/strong>/);
  assert.equal((html.match(/<b>—<\/b>/g) || []).length, 8);
  assert.equal(JSON.stringify(snapshot), before);
});

test("frozen raw module inputs are validated against policy limits, step, shape and exact result", () => {
  const { c, report } = fixture();
  for (const inputs of [
    null,
    [],
    { m: 3.5 },
    { m: 3.5, c: 3, extra: 1 },
    { m: "3.5", c: 3 },
    { m: NaN, c: 3 },
    { m: Infinity, c: 3 },
    { m: -0.5, c: 3 },
    { m: 5.5, c: 3 },
    { m: 3.25, c: 3 },
    { m: 3.5, c: 0 },
    { m: 3.5, c: 4 },
    { m: 3.5, c: 2.5 },
    { m: 3.5, c: null },
    { m: null, c: null },
    { m: 4, c: 3 },
    { m: undefined, c: 3 },
  ]) {
    const snapshot = report();
    snapshot.classes[0].students[0].lessons[0].modules[0].inputs = inputs;
    assert.throws(
      () => c.validateFrozenReport(snapshot),
      JSON.stringify(inputs),
    );
  }
});

test("frozen raw input validation rejects a forged complete, passed or aggregate grade", () => {
  const { c, report } = fixture();
  for (const change of [
    { final: 19 },
    { complete: false },
    { passed: false },
  ]) {
    const snapshot = report();
    Object.assign(
      snapshot.classes[0].students[0].lessons[0].modules[0],
      change,
    );
    assert.throws(() => c.validateFrozenReport(snapshot));
  }
});

test("archive report delegates to the shared year-wide guarded route instead of the current-term modal", () => {
  const { c, classroom } = fixture();
  let reads = 0,
    renders = 0;
  c.state = { schoolId: "school", classId: classroom.id };
  c.getClassObj = () => classroom;
  c.findClassById = () => ({ school: { id: "school" }, classObj: classroom });
  c.assertWorkspaceReadable = () => reads++;
  c.EduV24 = { openKarnamehStudent: c.openKarnamehStudent };
  c.closeModal = () => {};
  c.render = () => renders++;
  c.showModal = () => assert.fail("Must not render the old term-only modal");
  c.showArchivedKarnameh("archived");
  assert.equal(reads, 1);
  assert.equal(renders, 1);
  assert.equal(c.state.view, "reports");
  assert.equal(c.karnamehFilter.classId, classroom.id);
  assert.equal(c.karnamehFilter.studentId, "archived");
  c.assertWorkspaceReadable = () => {
    throw Error("authentication required");
  };
  assert.throws(() => c.showArchivedKarnameh("archived"), /authentication/);
  assert.equal(renders, 1);
});
