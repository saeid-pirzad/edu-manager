"use strict";

const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");

function fixture() {
  const c = vm.createContext({
    esc: (value) =>
      String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll('"', "&quot;"),
    num: String,
    periodicReportBodyHtml: (model, gradeHtml, options) =>
      JSON.stringify({
        classId: model.class.id,
        sessions: model.sessions.map((session) => session.id),
        gradeHtml,
        options,
      }),
  });
  vm.runInContext(
    fs.readFileSync(
      path.join(__dirname, "../src/reports/periodic/class-document.js"),
      "utf8",
    ),
    c,
  );
  const row = (id, classId, schoolId = "school") => ({
      id,
      classId,
      schoolId,
      className: "Same",
      studentId: "shared-pupil",
    }),
    model = {
      audience: "management",
      school: { id: "school", name: "School" },
      class: null,
      sessions: [
        row("B_SESSION", "b"),
        row("A_LATER", "a"),
        row("A_EARLY", "a"),
        row("FOREIGN_SCHOOL", "a", "elsewhere"),
        row("UNRELATED_CLASS", "elsewhere"),
      ],
      students: [
        row("A_PUPIL", "a"),
        row("B_PUPIL", "b"),
        row("UNSCOPED_NAME", ""),
      ],
      annualGrades: [
        row("A_ANNUAL", "a"),
        row("B_ANNUAL", "b"),
        row("G_ANNUAL", "g"),
      ],
      technicalGrades: [row("A_TECHNICAL", "a"), row("B_TECHNICAL", "b")],
      currentGrades: [row("A_CURRENT", "a"), row("B_CURRENT", "b")],
      note: "GLOBAL_NOTE",
      warnings: ["GLOBAL_WARNING"],
    },
    classrooms = [
      { id: "b", name: "Same", schoolId: "school" },
      { id: "a", name: "Same", schoolId: "school" },
      { id: "g", name: "ZZZ grade only", schoolId: "school" },
      { id: "outside", name: "Outside", schoolId: "elsewhere" },
    ];
  let first = "A_GRADE_PAGE_1",
    calls = 0;
  const aView = {
      count: 2,
      html: () => {
        calls++;
        return first;
      },
    },
    gradeView = {
      classViews: [
        { classId: "a", className: "Same", view: aView },
        {
          classId: "b",
          className: "Same",
          view: { count: 1, html: () => "B_GRADE" },
        },
        {
          classId: "g",
          className: "ZZZ grade only",
          view: { count: 1, html: () => "G_GRADE" },
        },
      ],
    };
  return {
    c,
    model,
    classrooms,
    gradeView,
    aView,
    setPage: (value) => {
      first = value;
    },
    calls: () => calls,
  };
}

test("management sections keep every report array inside the class and school identity even when names and pupil IDs match", () => {
  const { c, model, classrooms, gradeView } = fixture(),
    before = JSON.stringify(model),
    groups = c.managementClassReports(model, classrooms, gradeView);
  assert.deepEqual(
    Array.from(groups, (group) => group.classId),
    ["a", "b", "g"],
  );
  for (const group of groups) {
    for (const key of [
      "sessions",
      "students",
      "annualGrades",
      "technicalGrades",
      "currentGrades",
    ])
      assert.ok(
        group.model[key].every(
          (row) =>
            row.classId === group.classId && row.schoolId === model.school.id,
        ),
      );
    assert.equal(group.model.class.id, group.classId);
    assert.equal(group.model.note, "");
    assert.equal(group.model.warnings.length, 0);
  }
  assert.deepEqual(
    Array.from(groups[0].model.sessions, (row) => row.id),
    ["A_LATER", "A_EARLY"],
  );
  assert.equal(groups[2].model.sessions.length, 0);
  assert.equal(groups[2].model.annualGrades[0].id, "G_ANNUAL");
  assert.equal(JSON.stringify(model), before);
});

test("class grades stay lazy and follow the independent view without changing another class or the export model", () => {
  const { c, model, classrooms, gradeView, aView, setPage, calls } = fixture(),
    before = JSON.stringify(model),
    groups = c.managementClassReports(model, classrooms, gradeView);
  assert.equal(calls(), 0);
  assert.equal(groups[0].view, aView);
  assert.equal(groups[0].gradeHtml, "A_GRADE_PAGE_1");
  setPage("A_GRADE_PAGE_2");
  assert.equal(groups[0].gradeHtml, "A_GRADE_PAGE_2");
  assert.equal(groups[1].gradeHtml, "B_GRADE");
  assert.equal(JSON.stringify(model), before);
});

test("selected class cannot be widened by catalogue, grade views or foreign rows", () => {
  const { c, model, classrooms, gradeView } = fixture();
  model.class = { id: "b", name: "Same" };
  const groups = c.managementClassReports(model, classrooms, gradeView);
  assert.deepEqual(
    Array.from(groups, (group) => group.classId),
    ["b"],
  );
  assert.equal(groups[0].model.students[0].id, "B_PUPIL");
  assert.equal(groups[0].gradeHtml, "B_GRADE");
});

test("class order uses numeric class labels and stable IDs while parent reports remain independent", () => {
  const { c, model } = fixture(),
    groups = c.managementClassReports(model, [
      { id: "ten", name: "Class 10" },
      { id: "z", name: "Class 2" },
      { id: "a", name: "Class 2" },
    ]);
  assert.deepEqual(
    Array.from(groups, (group) => group.classId),
    ["a", "z", "ten"],
  );
  model.audience = "parent";
  assert.equal(
    c.managementClassReports(model, [{ id: "a", name: "Class" }]).length,
    0,
  );
});

test("pure presentation callers discover historical classes by identity without merging same labels", () => {
  const { c, model } = fixture();
  model.sessions = model.sessions.filter(
    (session) =>
      session.schoolId === "school" && session.classId !== "elsewhere",
  );
  const groups = c.managementClassReports(model);
  assert.deepEqual(
    Array.from(groups, (group) => group.classId),
    ["a", "b", "g"],
  );
  assert.equal(groups[0].model.students[0].id, "A_PUPIL");
  assert.equal(groups[1].model.students[0].id, "B_PUPIL");
});

test("class documents render exactly one ordered group per class with only the first open and escaped labels", () => {
  const { c, model, classrooms, gradeView } = fixture();
  classrooms[0].name = '<script>"';
  const groups = c.managementClassReports(model, classrooms, gradeView),
    html = c.managementClassDocumentsHtml(groups);
  assert.equal((html.match(/data-report-class-id=/g) || []).length, 3);
  assert.equal((html.match(/ open>/g) || []).length, 1);
  assert.ok(
    html.includes('data-report-class-id="' + groups[0].classId + '" open>'),
  );
  assert.match(html, /&lt;script>&quot;/);
  assert.doesNotMatch(html, /<script>/);
  assert.equal((html.match(/"classScoped":true/g) || []).length, 3);
  assert.ok(html.includes('"sessions":["B_SESSION"]'));
  assert.ok(html.includes('"gradeHtml":"G_GRADE"'));
});
