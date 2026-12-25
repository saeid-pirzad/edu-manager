"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const source = fs.readFileSync(
  path.join(__dirname, "../src/ui/course/table-api.js"),
  "utf8",
);
function fixture() {
  const c = vm.createContext({});
  vm.runInContext(
    source.slice(0, source.indexOf("installCourseTableEvents();")),
    c,
  );
  return c;
}
function gradeModule(context, file) {
  vm.runInContext(
    fs.readFileSync(path.join(__dirname, "../src", file), "utf8"),
    context,
    { filename: file },
  );
}
test("module and unit pickers mount only the selected grades and retain their choices", () => {
  const context = fixture();
  const pods = ["one", "two"].map((id) => ({
    id,
    units: [{ id: `${id}_first` }, { id: `${id}_second` }],
  }));
  const lesson = {
    id: "lesson",
    gradingPolicy: { method: "modular", modularScope: "unit" },
    poudmans: pods,
  };
  const classroom = {
    id: "class",
    students: [{ id: "learner" }, { id: "other" }],
    lessons: [lesson],
  };
  const mounted = [];
  const panel = {
    dataset: { modulePanel: "one" },
    set outerHTML(value) {
      [this.dataset.modulePanel] = value.split(":");
      mounted.push(value);
    },
  };
  const search = { value: "رضایی" },
    message = { hidden: false };
  const pickers = ["one", "two"].map((id) => ({
    dataset: { unitModule: id },
    hidden: id !== "one",
  }));
  let locks = 0;
  context.P = { unitBased: () => true };
  context.api = {
    findClass: () => classroom,
    context: () => ({ id: "workspace" }),
    students: (room) => room.students,
    knownStudents: (room) => room.students,
    lockControls: () => locks++,
  };
  context.modularGradePanel = (_classroom, _lesson, students, pod, unit) =>
    `${pod.id}:${unit.id}:${students.map((student) => student.id).join(",")}`;
  const root = {
    dataset: {
      moduleSelectionKey: context.moduleSelectionKey(classroom, lesson),
      moduleClass: classroom.id,
      moduleLesson: lesson.id,
      moduleStudent: "learner",
    },
    querySelectorAll: (selector) =>
      selector === "[data-unit-picker]" ? pickers : [],
    querySelector: (selector) =>
      ({
        "[data-module-panel]": panel,
        "[data-assessment-search]": search,
        ".gradebook-no-results": message,
      })[selector],
  };
  context.selectGradeModule({ value: "two", closest: () => root });
  assert.equal(pickers[0].hidden, true);
  assert.equal(pickers[1].hidden, false);
  assert.equal(search.value, "");
  assert.equal(message.hidden, true);
  context.selectGradeUnit({
    value: "two_second",
    dataset: { unitModule: "two" },
    closest: () => root,
  });
  context.selectGradeModule({ value: "missing", closest: () => root });
  context.selectGradeModule({ value: "one", closest: () => root });
  context.selectGradeModule({ value: "two", closest: () => root });
  assert.deepEqual(mounted, [
    "two:two_first:learner",
    "two:two_second:learner",
    "one:one_first:learner",
    "two:two_second:learner",
  ]);
  assert.equal(locks, 4);
});
test("module selection is isolated by workspace, class and lesson", () => {
  const context = fixture();
  let id = "first";
  context.api = { context: () => ({ id }) };
  const original = context.moduleSelectionKey(
    { id: "class" },
    { id: "lesson" },
  );
  id = "second";
  assert.notEqual(
    original,
    context.moduleSelectionKey({ id: "class" }, { id: "lesson" }),
  );
  id = "first";
  assert.notEqual(
    original,
    context.moduleSelectionKey({ id: "other" }, { id: "lesson" }),
  );
  assert.notEqual(
    original,
    context.moduleSelectionKey({ id: "class" }, { id: "other" }),
  );
});

test("large modular gradebook renders one unit and refreshes each mounted result once", () => {
  const c = fixture();
  for (const file of [
    "domain/grade-math.js",
    "domain/data-boundary.js",
    "domain/grade-policy.js",
    "workspace/domain/defaults-numbers.js",
    "workspace/courses/results.js",
  ])
    gradeModule(c, file);
  const policy = {
    ...c.EduPolicy.defaults("modular", "1405-1406"),
    modularScope: "unit",
    version: 2,
    continuousStep: 0.005,
  };
  const students = Array.from({ length: 5 }, (_, i) => ({
    id: `s${i}`,
    name: `Learner ${i}`,
  }));
  const pods = Array.from({ length: 20 }, (_, i) => ({
    id: `p${i}`,
    name: `Module ${i}`,
    units: Array.from({ length: 10 }, (_, j) => ({
      id: `u${i}_${j}`,
      name: `Unit ${j}`,
      competencyScores: Object.fromEntries(
        students.map((student) => [student.id, { m: 2.345, c: 2 }]),
      ),
    })),
  }));
  const lesson = {
      id: "lesson",
      name: "Course",
      gradingPolicy: policy,
      poudmans: pods,
    },
    otherLesson = { ...lesson, id: "other", poudmans: structuredClone(pods) },
    classroom = { id: "class", students, lessons: [lesson, otherLesson] };
  otherLesson.poudmans[0].units[0].competencyScores.s0.m = 0;
  let calculations = 0;
  const original = c.EduPolicy.moduleResult;
  c.EduPolicy.moduleResult = (...args) => {
    calculations++;
    return original(...args);
  };
  Object.assign(c, {
    P: c.EduPolicy,
    esc: String,
    api: {
      context: () => ({ id: "workspace" }),
      gradeCell: () => "<input data-grade>",
      finalText: c.finalText,
      status: c.policyStatus,
    },
  });
  const html = c.modularGradebook(classroom, lesson, students);
  assert.equal((html.match(/data-module-panel=/g) || []).length, 1);
  assert.equal((html.match(/data-unit-panel=/g) || []).length, 1);
  assert.equal((html.match(/<input data-grade>/g) || []).length, 10);
  assert.equal(calculations, students.length);
  assert.match(html, />12\.345<\/strong>/);
  assert.match(html, /class="gradebook-pass-mark">حد قبولی <bdi>۱۲<\/bdi>/);

  const cellFor = (student) => {
    const status = {},
      row = { dataset: {}, querySelector: () => status };
    return {
      status,
      row,
      dataset: { unitFinal: `p0|u0_0|${student.id}` },
      closest: () => row,
    };
  };
  const cells = students.map(cellFor),
    otherCell = cellFor(students[0]),
    gradebook = (course, rows) => ({
      classList: { contains: () => true },
      dataset: { moduleClass: classroom.id, moduleLesson: course.id },
      querySelectorAll: () => rows,
    });
  Object.assign(c, {
    findClass: () => classroom,
    document: {
      querySelectorAll: () => [
        gradebook(lesson, cells),
        gradebook(otherLesson, [otherCell]),
      ],
    },
  });
  calculations = 0;
  c.EduPolicy.lesson = () =>
    assert.fail("should not calculate the whole lesson");
  c.refreshPolicyResults();
  assert.equal(calculations, students.length + 1);
  assert.ok(cells.every((cell) => cell.textContent === "12.345"));
  assert.ok(cells.every((cell) => cell.row.dataset.resultState === "passed"));
  assert.ok(cells.every((cell) => cell.status.textContent === "قبول"));
  assert.equal(otherCell.textContent, "10.00");
  assert.equal(otherCell.row.dataset.resultState, "review");
  assert.equal(otherCell.status.textContent, "نیازمند جبران");
  assert.match(otherCell.status.title, /نمره واحد کار کمتر از/);
});
