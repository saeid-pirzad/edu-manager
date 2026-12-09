"use strict";

const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");

function fixture() {
  const c = vm.createContext({ structuredClone, Intl });
  for (const name of [
    "domain/calendar.js",
    "domain/academic-year.js",
    "domain/data-boundary.js",
    "domain/grade-math.js",
    "domain/grade-policy.js",
    "domain/reporting/academic-results.js",
    "legacy/grading/calculation.js",
    "legacy/grading/kardanesh.js",
    "services/grading-results.js",
  ])
    vm.runInContext(
      fs.readFileSync(path.join(__dirname, "../src", name), "utf8"),
      c,
      { filename: name },
    );
  const lesson = {
      id: "lesson",
      name: "Legacy course",
      gradeMode: "standard",
      weightMostamar: 40,
      weightPayani: 60,
      poudmans: [
        {
          id: "module",
          name: "Module",
          units: [{ id: "unit", name: "Unit", unitScores: {} }],
        },
      ],
    },
    classroom = {
      id: "class",
      name: "Class",
      students: [{ id: "student", name: "Student" }],
      lessons: [lesson],
    },
    data = {
      schemaVersion: 27,
      settings: { academicYear: "1405-1406" },
      schools: [{ id: "school", classes: [classroom] }],
      sessions: [],
    },
    service = c.EduGradingResults({
      getData: () => data,
      legacyCalc: c.legacy_calcStudentLesson,
      policy: c.EduPolicy,
      grades: c.EduReportGrades,
      academicYear: c.EduAcademicYear,
      weightedKardanesh: () => assert.fail("Unexpected vocational weighting"),
      knownStudents: (value) => value.students,
      clone: structuredClone,
      ownScoreRecord: c.ownScoreRecord,
    }),
    meeting = (id, date, m, p) => ({
      id,
      date,
      period: 0,
      schoolId: "school",
      classId: classroom.id,
      lessonId: lesson.id,
      poudmanId: "module",
      unitId: "unit",
      roster: structuredClone(classroom.students),
      attendance: { student: "present" },
      scores: [
        { studentId: "student", type: "mostamar", value: m },
        { studentId: "student", type: "payani", value: p },
      ],
    });
  return { c, lesson, classroom, data, service, meeting };
}

test("out-of-year legacy session grades stay stored but do not complete an annual report", () => {
  const { lesson, classroom, data, service, meeting } = fixture();
  data.sessions.push(meeting("outside", "2025-11-17", 20, 20));
  const before = JSON.stringify(data),
    result = service.calcV24(classroom, lesson, "student"),
    rows = service.annualTechnicalRows(
      [{ period: { scope: "academic-year" }, data }],
      "school",
      "class",
      "student",
    );
  assert.equal(result.final, null);
  assert.equal(result.att.present, 0);
  assert.equal(rows[0].final, null);
  assert.equal(rows[0].complete, false);
  assert.equal(rows[0].legacyUnits[0].mostamar, null);
  assert.equal(JSON.stringify(data), before);
});

test("annual legacy calculations include both exact year boundaries, zero and only in-year adjustments", () => {
  const { c, lesson, classroom, data, service, meeting } = fixture(),
    range = c.EduAcademicYear.range(data.settings.academicYear);
  lesson.poudmans[0].units[0].applyOptions = { pos: true };
  const outside = meeting("outside", "2027-10-01", 20, 20),
    last = meeting("end", range.end, 8, 12);
  outside.scores.push({ studentId: "student", type: "positive", value: 10 });
  last.scores.push({ studentId: "student", type: "positive", value: 0.25 });
  data.sessions.push(
    outside,
    meeting("start", range.start, 0, 0),
    meeting("before", "2026-09-22", 20, 20),
    last,
  );
  const before = JSON.stringify(data),
    result = service.calcV24(classroom, lesson, "student");
  assert.equal(result.final, 10.65);
  assert.equal(result.posCount, 1);
  assert.equal(result.att.present, 2);
  data.sessions = [meeting("zero", range.start, 0, 0), outside];
  assert.equal(service.calcV24(classroom, lesson, "student").final, 0);
  data.sessions = JSON.parse(before).sessions;
  assert.equal(JSON.stringify(data), before);
});

test("an explicit snapshot uses its own year rather than the live workspace year", () => {
  const { c, lesson, classroom, data, service, meeting } = fixture(),
    previous = structuredClone(data);
  previous.settings.academicYear = "1404-1405";
  previous.sessions = [meeting("previous", "2025-11-17", 12, 14)];
  data.sessions = [meeting("current", "2026-11-17", 0, 0)];
  const before = JSON.stringify(previous);
  assert.equal(
    service.calcV24(classroom, lesson, "student", previous).final,
    13.2,
  );
  assert.equal(service.calcV24(classroom, lesson, "student").final, 0);
  assert.equal(JSON.stringify(previous), before);
  assert.equal(
    c.EduAcademicYear.contains("1404-1405", previous.sessions[0].date),
    true,
  );
});

test("legacy archives keep historical semantics and official unit inputs are not removed", () => {
  const { lesson, classroom, data, service, meeting } = fixture();
  data.sessions = [meeting("old", "2025-11-17", 20, 20)];
  data.schemaVersion = 26;
  assert.equal(service.calcV24(classroom, lesson, "student").final, 20);
  data.schemaVersion = 27;
  lesson.poudmans[0].units[0].unitScores = { student: { m: 0, p: 0 } };
  assert.equal(service.calcV24(classroom, lesson, "student").final, 0);
  assert.equal(data.sessions[0].scores[0].value, 20);
});
