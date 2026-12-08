"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");

function fixture() {
  const report = { classList: { add() {} } },
    output = { isConnected: true, innerHTML: "", querySelector: () => report },
    classroom = { id: "class", name: "Class", students: [], lessons: [] },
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
    },
    captureWorkspaceContext: () => ({ id: "second" }),
    document: { getElementById: () => output },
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
  context.createPeriodicKarnamehView = (source, scope) => {
    calls.push({ source, scope });
    return { count: 2, html: () => "<div>ANNUAL_SCOPED_SHEETS</div>" };
  };
  context.initPeriodicKarnameh = () => {};
  return { context, output, calls, parts };
}

test("class report is independent of a previous individual pupil selection", async () => {
  const { context, output, calls, parts } = fixture();
  const before = JSON.stringify(parts);
  await context.renderAcademicKarnameh(output, { ...context.karnamehFilter });
  assert.match(output.innerHTML, /ANNUAL_SCOPED_SHEETS/);
  assert.match(output.innerHTML, /karnameh-class-exports/);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].scope.classId, "class");
  assert.equal(Object.hasOwn(calls[0].scope, "student"), false);
  assert.equal(JSON.stringify(parts), before);
});

test("class report rejects a class outside the requested school", async () => {
  const { context, output, calls } = fixture();
  context.karnamehFilter.schoolId = "other-school";
  await context.renderAcademicKarnameh(output, { ...context.karnamehFilter });
  assert.match(output.innerHTML, /role="alert"/);
  assert.doesNotMatch(
    output.innerHTML,
    /ANNUAL_SCOPED_SHEETS|data-workspace-action="print"/,
  );
  assert.equal(calls.length, 0);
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
