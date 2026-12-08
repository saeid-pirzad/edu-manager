const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
function fixture(filter = {}) {
  const c = vm.createContext({
    db: {
      schools: [
        {
          id: "school-a",
          name: "School A",
          classes: [
            {
              id: "class-a",
              name: "Class A",
              lessons: [
                { id: "lesson-a", name: "Lesson A" },
                { id: "lesson-a-2", name: "Lesson A Second" },
              ],
              students: [{ id: "active-a", name: "Active A" }],
              archivedStudents: [{ id: "archived-a", name: "Archived A" }],
            },
          ],
        },
        {
          id: "school-b",
          name: "School B",
          classes: [
            {
              id: "class-b",
              name: "Class B",
              lessons: [{ id: "lesson-b", name: "Lesson B" }],
              students: [{ id: "active-b", name: "Active B" }],
              archivedStudents: [],
            },
          ],
        },
      ],
      sessions: [],
    },
    window: {
      EduStudentReports: {
        getStudents: () => [],
        controlsHtml: () => "<div data-student-report-range-fixture></div>",
        invalidate() {},
      },
    },
    karnamehFilter: {
      schoolId: "",
      classId: "",
      studentId: "",
      lessonId: "",
      ...filter,
    },
    esc: (value) =>
      String(value).replaceAll('"', "&quot;").replaceAll("<", "&lt;"),
    getSortedStudents: (classroom) => classroom.students,
    render() {},
  });
  vm.runInContext(
    fs.readFileSync(path.join(__dirname, "../src/core/icons.js"), "utf8"),
    c,
  );
  vm.runInContext(
    fs.readFileSync(
      path.join(__dirname, "../src/legacy/reports/student.js"),
      "utf8",
    ),
    c,
  );
  return c;
}
test("student report selection is disabled until a class is selected", () => {
  const c = fixture();
  const html = c.renderKarnamehTabHtml();
  assert.match(html, /id="karnamehStudent"[^>]*disabled/);
  assert.doesNotMatch(html, /Active A|Active B|Archived A/);
  assert.match(html, /<optgroup label="School A">/);
  assert.doesNotMatch(html, /data-workspace-action="karnameh-excel"/);
});

test("class report has school, class and lesson filters; exports belong beside the generated report", () => {
  const c = fixture({
    schoolId: "school-a",
    classId: "class-a",
    studentId: "archived-a",
  });
  const html = c.renderKarnamehTabHtml({ classReport: true });
  assert.match(html, /class-karnameh-controls/);
  assert.match(html, /کارنامهٔ کلاس/);
  assert.match(html, /id="karnamehSchool"/);
  assert.match(html, /id="karnamehClass"/);
  assert.match(html, /id="karnamehLesson"/);
  assert.match(html, /<option value=""[^>]*>همهٔ? (?:درس|دروس)/);
  assert.match(html, /value="lesson-a"/);
  assert.match(html, /value="lesson-a-2"/);
  assert.doesNotMatch(html, /value="lesson-b"/);
  assert.doesNotMatch(html, /data-workspace-action="karnameh-excel"/);
  assert.doesNotMatch(
    html,
    /id="karnamehStudent"|student-report-range|student-report-pagination/,
  );
  assert.equal(c.karnamehFilter.studentId, "archived-a");
});

test("class report has no export before a class report is generated", () => {
  const c = fixture();
  const html = c.renderKarnamehTabHtml({ classReport: true });
  assert.doesNotMatch(html, /data-workspace-action="karnameh-excel"/);
  assert.match(html, /id="karnamehLesson"[^>]*disabled/);
  assert.doesNotMatch(html, /value="lesson-a"|value="lesson-b"/);
  assert.equal(c.karnamehFilter.studentId, "");
});
test("class-scoped report selector shows only its students and distinguishes archived identities", () => {
  const c = fixture({ classId: "class-a", studentId: "archived-a" });
  const html = c.renderKarnamehTabHtml();
  assert.match(html, /Archived A — بایگانی/);
  assert.match(html, /Active A/);
  assert.doesNotMatch(html, /Active B/);
  assert.equal(c.karnamehFilter.studentId, "archived-a");
});
test("stale class or foreign student filters cannot survive a school change", () => {
  const c = fixture({
    schoolId: "school-b",
    classId: "class-a",
    studentId: "active-a",
  });
  c.renderKarnamehTabHtml();
  assert.equal(c.karnamehFilter.classId, "");
  assert.equal(c.karnamehFilter.studentId, "");
  c.karnamehFilter.classId = "class-b";
  c.karnamehFilter.studentId = "active-a";
  c.renderKarnamehTabHtml();
  assert.equal(c.karnamehFilter.studentId, "active-b");
});
test("switching class clears the previously selected individual report", () => {
  const c = fixture({
    classId: "class-a",
    studentId: "active-a",
    lessonId: "lesson-a",
  });
  c.updateKarnamehFilter("classId", "class-b");
  assert.equal(c.karnamehFilter.studentId, "");
  assert.equal(c.karnamehFilter.lessonId, "");
  c.karnamehFilter.lessonId = "lesson-b";
  c.updateKarnamehFilter("schoolId", "school-a");
  assert.equal(c.karnamehFilter.classId, "");
  assert.equal(c.karnamehFilter.lessonId, "");
});

test("choosing one class-report lesson preserves the class and cannot impose a pupil filter", () => {
  const c = fixture({
    schoolId: "school-a",
    classId: "class-a",
    studentId: "archived-a",
  });
  c.updateKarnamehFilter("lessonId", "lesson-a-2");
  const html = c.renderKarnamehTabHtml({ classReport: true });
  assert.equal(c.karnamehFilter.schoolId, "school-a");
  assert.equal(c.karnamehFilter.classId, "class-a");
  assert.equal(c.karnamehFilter.studentId, "archived-a");
  assert.equal(c.karnamehFilter.lessonId, "lesson-a-2");
  assert.match(html, /value="lesson-a-2" selected/);
  assert.doesNotMatch(html, /id="karnamehStudent"|student-report-pagination/);
  c.updateKarnamehFilter("lessonId", "");
  c.renderKarnamehTabHtml({ classReport: true });
  assert.equal(c.karnamehFilter.lessonId, "");
});

test("selecting a class automatically opens its first active student", () => {
  const c = fixture({ classId: "class-a" });
  const html = c.renderKarnamehTabHtml();
  assert.equal(c.karnamehFilter.studentId, "active-a");
  assert.match(html, /value="active-a" selected/);
});

test("a class with only archived students opens its available historical report", () => {
  const c = fixture({ classId: "class-a" });
  c.db.schools[0].classes[0].students = [];
  const html = c.renderKarnamehTabHtml();
  assert.equal(c.karnamehFilter.studentId, "archived-a");
  assert.match(html, /value="archived-a" selected>Archived A/);
  for (const direction of ["previous", "next"])
    assert.match(
      html,
      new RegExp(
        '<button[^>]*data-student-report-nav="' + direction + '"[^>]*disabled',
      ),
    );
});

test("historical session rosters remain selectable only within their school and class", () => {
  const c = fixture({
    schoolId: "school-a",
    classId: "class-a",
    studentId: "roster-a",
  });
  c.db.sessions.push(
    {
      schoolId: "school-a",
      classId: "class-a",
      roster: [{ id: "roster-a", name: "Historical Roster A" }],
    },
    {
      schoolId: "school-b",
      classId: "class-a",
      roster: [{ id: "foreign-school", name: "Foreign School Roster" }],
    },
    {
      schoolId: "school-a",
      classId: "class-b",
      roster: [{ id: "foreign-class", name: "Foreign Class Roster" }],
    },
  );
  const html = c.renderKarnamehTabHtml();
  assert.equal(c.karnamehFilter.studentId, "roster-a");
  assert.match(html, /value="roster-a" selected>Historical Roster A/);
  assert.doesNotMatch(html, /Foreign School Roster|Foreign Class Roster/);
});

test("a first-term-only pupil stays selected while annual metadata loads and becomes a named option", () => {
  const c = fixture({
    schoolId: "school-a",
    classId: "class-a",
    studentId: "first-term-a",
  });
  let annualStudents;
  c.window.EduStudentReports.getStudents = (schoolId, classId) => {
    assert.equal(schoolId, "school-a");
    assert.equal(classId, "class-a");
    return annualStudents;
  };
  const pending = c.renderKarnamehTabHtml();
  assert.equal(c.karnamehFilter.studentId, "first-term-a");
  assert.match(pending, /value="first-term-a" selected>/);
  annualStudents = [{ id: "first-term-a", name: "First Term Historical A" }];
  const ready = c.renderKarnamehTabHtml();
  assert.equal(c.karnamehFilter.studentId, "first-term-a");
  assert.match(ready, /value="first-term-a" selected>First Term Historical A/);
  assert.match(
    ready,
    /data-student-report-nav="previous"[^>]*data-key="archived-a"/,
  );
  assert.match(ready, /data-student-report-nav="next"[^>]*disabled/);
});

test("verified annual metadata rejects an unknown pupil and restores the active default", () => {
  const c = fixture({
    schoolId: "school-a",
    classId: "class-a",
    studentId: "unknown-a",
  });
  const html = c.renderKarnamehTabHtml();
  assert.equal(c.karnamehFilter.studentId, "active-a");
  assert.doesNotMatch(html, /value="unknown-a"/);
});
