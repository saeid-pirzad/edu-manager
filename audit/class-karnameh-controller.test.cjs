"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");

function fixture() {
  const report = { classList: { add() {} } },
    output = { isConnected: true, innerHTML: "", querySelector: () => report },
    classroom = {
      id: "class",
      name: "Class",
      students: [{ id: "active", name: "Active Pupil" }],
      lessons: [
        { id: "lesson", name: "Lesson" },
        { id: "other-lesson", name: "Other Lesson" },
      ],
    },
    school = { id: "school", name: "School", classes: [classroom] },
    parts = [{ period: { id: "second" }, data: { schools: [school] } }],
    calls = [];
  const context = vm.createContext({
    AbortController,
    workspace: { id: "second", year: "1405-1406" },
    state: { view: "reports", reportTab: "class-karnameh" },
    karnamehFilter: {
      schoolId: "school",
      classId: "class",
      studentId: "first-term-only",
      lessonId: "",
    },
    captureWorkspaceContext: () => ({ id: "second" }),
    document: {
      getElementById: (id) => (id === "karnamehTabOutput" ? output : null),
    },
    assertAnnualLessonCompatibility() {},
    knownStudents: (classroom) => classroom.students,
    esc: (value) => String(value),
  });
  vm.runInContext(
    fs.readFileSync(
      path.join(__dirname, "../src/workspace/reports/student.js"),
      "utf8",
    ),
    context,
  );
  context.prepareKarnamehSnapshot = async () => ({
    context: { id: "second" },
    parts,
  });
  context.classKarnamehLessons = (classroom, scope) => {
    calls.push({ classroom, scope });
    return "<div>ANNUAL_SCOPED_LESSONS</div>";
  };
  context.initKarnamehStageControls = () => {};
  return { context, output, calls, parts };
}

test("class report is independent of a previous individual pupil selection", async () => {
  const { context, output, calls, parts } = fixture();
  const before = JSON.stringify(parts);
  await context.renderAcademicKarnameh(output, { ...context.karnamehFilter });
  assert.match(output.innerHTML, /ANNUAL_SCOPED_LESSONS/);
  assert.match(output.innerHTML, /karnameh-class-exports/);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].classroom.id, "class");
  assert.equal(calls[0].scope.schoolId, "school");
  assert.equal(calls[0].scope.schoolName, "School");
  assert.equal(calls[0].scope.lessonId, "");
  assert.equal(!!calls[0].scope.student, false);
  assert.equal(calls[0].classroom.students[0].id, "active");
  assert.doesNotMatch(
    output.innerHTML,
    /periodic-karnameh-pagination|karnameh-student-sheet/,
  );
  assert.equal(JSON.stringify(parts), before);
});

test("class report rejects a class outside the requested school", async () => {
  const { context, output, calls } = fixture();
  context.karnamehFilter.schoolId = "other-school";
  await context.renderAcademicKarnameh(output, { ...context.karnamehFilter });
  assert.match(output.innerHTML, /role="alert"/);
  assert.doesNotMatch(
    output.innerHTML,
    /ANNUAL_SCOPED_LESSONS|data-workspace-action="print"/,
  );
  assert.equal(calls.length, 0);
});

test("class report forwards the selected lesson without limiting the annual pupil roster", async () => {
  const { context, output, calls, parts } = fixture();
  context.karnamehFilter.lessonId = "other-lesson";
  const before = JSON.stringify(parts);
  await context.renderAcademicKarnameh(output, { ...context.karnamehFilter });
  assert.match(output.innerHTML, /ANNUAL_SCOPED_LESSONS/);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].scope.lessonId, "other-lesson");
  assert.equal(!!calls[0].scope.student, false);
  assert.equal(calls[0].classroom.students.length, 1);
  assert.equal(JSON.stringify(parts), before);
});

test("lesson-scoped class reports retain active and archived pupils from both terms", async () => {
  const { context, output, calls, parts } = fixture(),
    first = JSON.parse(JSON.stringify(parts[0]));
  first.period.id = "first";
  first.data.schools[0].classes[0].students = [
    { id: "first-term-only", name: "Historical Pupil" },
  ];
  first.data.schools[0].classes[0].archivedStudents = [
    { id: "archived", name: "Archived Pupil" },
  ];
  parts.unshift(first);
  context.knownStudents = (classroom) => [
    ...classroom.students,
    ...(classroom.archivedStudents || []),
  ];
  context.karnamehFilter.lessonId = "lesson";
  const before = JSON.stringify(parts);
  await context.renderAcademicKarnameh(output, { ...context.karnamehFilter });
  assert.match(output.innerHTML, /ANNUAL_SCOPED_LESSONS/);
  assert.equal(calls.length, 1);
  assert.deepEqual(
    new Set(Array.from(calls[0].classroom.students, (student) => student.id)),
    new Set(["active", "first-term-only", "archived"]),
  );
  assert.equal(calls[0].scope.lessonId, "lesson");
  assert.equal(JSON.stringify(parts), before);
});

test("a delayed class report cannot overwrite a different report tab", async () => {
  const { context, output, calls, parts } = fixture();
  let release;
  context.prepareKarnamehSnapshot = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  const pending = context.renderAcademicKarnameh(output, {
    ...context.karnamehFilter,
  });
  context.state.reportTab = "daily";
  output.innerHTML = "NEW_TAB_REPORT";
  release({ context: { id: "second" }, parts });
  await pending;
  assert.equal(output.innerHTML, "NEW_TAB_REPORT");
  assert.equal(calls.length, 0);
});

test("a delayed class report cannot publish tables for a stale lesson selection", async () => {
  const { context, output, calls, parts } = fixture();
  let release;
  context.prepareKarnamehSnapshot = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  const pending = context.renderAcademicKarnameh(output, {
    ...context.karnamehFilter,
  });
  context.karnamehFilter.lessonId = "another-lesson";
  output.innerHTML = "NEW_LESSON_REPORT";
  release({ context: { id: "second" }, parts });
  await pending;
  assert.equal(output.innerHTML, "NEW_LESSON_REPORT");
  assert.equal(calls.length, 0);
});
