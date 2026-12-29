"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const read = (file) =>
    fs.readFileSync(path.join(__dirname, "../src", file), "utf8"),
  plain = (value) => JSON.parse(JSON.stringify(value));

function fixture() {
  const c = vm.createContext({ structuredClone, Intl, Date, esc: String });
  for (const file of [
    "domain/calendar.js",
    "domain/academic-year.js",
    "domain/data-boundary.js",
    "domain/grade-policy.js",
    "domain/teaching-log.js",
    "domain/reporting/date-ranges.js",
    "domain/reporting/attendance.js",
    "domain/reporting/parent-performance.js",
    "domain/reporting/periodic-model.js",
    "workspace/reports/teaching.js",
    "workspace/reports/student.js",
    "workspace/reports/finalize.js",
    "services/grading-results.js",
  ])
    vm.runInContext(read(file), c, { filename: file });
  const student = { id: "student", name: "هنرجو", code: "001" },
    computer = {
      id: "computer",
      name: "رایانه‌کار",
      gradeMode: "standard",
      poudmans: [],
      teacher: "دبیر",
    },
    source = {
      id: "source",
      name: "دروس مهارتی",
      usage: "supplemental",
      gradeMode: "standard",
      poudmans: [],
    },
    classroom = {
      id: "class",
      name: "یازدهم",
      students: [student],
      archivedStudents: [],
      lessons: [computer, source],
    },
    session = (id, date, period, attendance, supplemental = false) => ({
      id,
      schoolId: "school",
      classId: "class",
      lessonId: "computer",
      date,
      period,
      roster: [structuredClone(student)],
      attendance: { student: attendance },
      scores: [
        {
          studentId: "student",
          type: "classGrade",
          value: 18.25,
          note: "تمرین",
        },
      ],
      teachingLog: {
        topics: [{ id: "topic-" + id, title: "تمرین رایانه", done: true }],
        note: "یادداشت درس",
      },
      ...(supplemental
        ? { scheduledLessonId: "source", scheduledLessonName: "دروس مهارتی" }
        : {}),
    }),
    data = {
      schemaVersion: 27,
      settings: { academicYear: "1405-1406" },
      schools: [{ id: "school", name: "هنرستان", classes: [classroom] }],
      sessions: [
        session("saturday", "2026-10-31", 0, "present"),
        session("monday", "2026-11-02", 0, "absent", true),
      ],
    };
  Object.assign(c, {
    db: data,
    workspace: { id: "year", year: "1405-1406", scope: "academic-year" },
    knownStudents: (cls) => [...cls.students, ...(cls.archivedStudents || [])],
    getSortedStudents: (cls) => cls.students,
    individualKarnameh: () => "",
    finalText: () => "—",
    gradeStatus: () => "",
  });
  return { c, data, classroom, computer, source, student };
}

test("Saturday ordinary and Monday supplemental attendance/activity appear once under the actual lesson", () => {
  const f = fixture(),
    before = JSON.stringify(f.data);
  for (const audience of ["management", "parent"]) {
    const report = f.c.EduReportModel.build(
      f.data,
      {
        schoolId: "school",
        classId: "class",
        audience,
        studentId: "student",
        mode: "annual",
        date: "2026-11-02",
      },
      { generatedAt: "2026-12-29T10:00:00Z" },
    );
    assert.equal(report.sessions.length, 2);
    assert.equal(report.lessons.length, 1);
    assert.equal(report.lessons[0].lessonName, "رایانه‌کار");
    assert.deepEqual(
      plain(report.sessions.map((session) => session.lessonId)),
      ["computer", "computer"],
    );
    assert.equal(report.sessions[1].date, "2026-11-02");
    assert.equal(report.sessions[1].period, 0);
    assert.equal(report.sessions[1].marks[0].value, 18.25);
    assert.equal(report.summary.present, 1);
    assert.equal(report.summary.absent, 1);
    if (audience === "parent") {
      assert.equal(report.parentPerformance.lessons.length, 1);
      assert.equal(report.parentPerformance.lessons[0].lessonId, "computer");
    }
  }
  assert.equal(JSON.stringify(f.data), before);
});

test("teacher reports offer only real lessons and group supplemental evidence under the chosen lesson", () => {
  const f = fixture(),
    directory = f.c.teachingReportDirectory(f.data, { classId: "class" });
  assert.deepEqual(plain(directory.lessons.map(({ lesson }) => lesson.id)), [
    "computer",
  ]);
  const report = f.c.buildTeachingReportModel(f.data, {
    classId: "class",
    lessonId: "computer",
  });
  assert.equal(report.lessons.length, 1);
  assert.equal(report.lessons[0].sessions, 2);
  assert.deepEqual(plain(report.lessons[0].days.map((day) => day.date)), [
    "2026-10-31",
    "2026-11-02",
  ]);
  assert.throws(
    () =>
      f.c.buildTeachingReportModel(f.data, {
        classId: "class",
        lessonId: "source",
      }),
    /انتخاب‌شده/,
  );
});

test("student attendance and report lesson selectors omit supplemental course definitions", () => {
  const f = fixture();
  const lessons = f.c.karnamehLessons(
    [{ data: f.data }],
    "school",
    f.classroom,
  );
  assert.deepEqual(plain(lessons.map((lesson) => lesson.id)), ["computer"]);
  const count = f.c.annualReportAttendance(
    f.classroom,
    f.computer,
    "student",
    f.data,
  );
  assert.equal(count.present, 1);
  assert.equal(count.absent, 1);
  const html = f.c.annualDetailedReport(f.classroom, "student");
  assert.match(html, /رایانه‌کار/);
  assert.doesNotMatch(html, /دروس مهارتی/);
});

test("the initial class report selector excludes supplemental slots and clears a stale source selection", () => {
  const f = fixture();
  Object.assign(f.c, {
    window: {
      EduStudentReports: {
        getStudents: () => [],
        controlsHtml: () => "",
      },
    },
    karnamehFilter: {
      schoolId: "school",
      classId: "class",
      lessonId: "source",
      studentId: "",
    },
  });
  vm.runInContext(read("legacy/reports/student.js"), f.c);
  const html = f.c.renderKarnamehTabHtml({ classReport: true });
  assert.match(html, /<option value="computer"/);
  assert.doesNotMatch(html, /<option value="source"/);
  assert.equal(f.c.karnamehFilter.lessonId, "");
});

test("renaming a source or destination and reusing their old names never mixes report identities", () => {
  const f = fixture();
  f.source.name = "زمان تمرین تکمیلی";
  f.computer.name = "رایانه‌کار پیشرفته";
  f.classroom.lessons.push(
    { ...structuredClone(f.source), id: "source-new", name: "دروس مهارتی" },
    { ...structuredClone(f.computer), id: "computer-new", name: "رایانه‌کار" },
  );
  const next = structuredClone(f.data.sessions[1]);
  Object.assign(next, {
    id: "next-monday",
    date: "2026-11-09",
    lessonId: "computer-new",
    scheduledLessonId: "source-new",
  });
  f.data.sessions.push(next);
  const before = JSON.stringify(f.data);
  for (const audience of ["management", "parent"]) {
    const report = f.c.EduReportModel.build(
      f.data,
      {
        schoolId: "school",
        classId: "class",
        audience,
        studentId: "student",
        mode: "annual",
        date: "2026-11-09",
      },
      { generatedAt: "2026-12-29T10:00:00Z" },
    );
    assert.equal(report.lessons.length, 2);
    assert.deepEqual(
      plain(report.sessions.map((session) => session.lessonId)),
      ["computer", "computer", "computer-new"],
    );
    assert.equal(report.summary.present, 1);
    assert.equal(report.summary.absent, 2);
  }
  for (const [lessonId, count] of [
    ["computer", 2],
    ["computer-new", 1],
  ]) {
    const report = f.c.buildTeachingReportModel(f.data, {
      classId: "class",
      lessonId,
    });
    assert.equal(report.lessons.length, 1);
    assert.equal(report.lessons[0].sessions, count);
  }
  assert.equal(f.data.sessions[1].scheduledLessonName, "دروس مهارتی");
  assert.equal(JSON.stringify(f.data), before);
});

test("compatibility report renderers do not request independent grades for supplemental slots", () => {
  const f = fixture(),
    calculated = [];
  Object.assign(f.c, {
    getStudentObj: () => f.student,
    gradeNumberText: String,
    faDate: String,
    todayISO: () => "2026-11-02",
    calcStudentLesson: (classroom, lesson) => {
      calculated.push(lesson.id);
      assert.notEqual(lesson.usage, "supplemental");
      return {
        avgM: 18.25,
        avgP: null,
        final: 18.25,
        posCount: 0,
        negCount: 0,
        hwCount: 0,
        att: { present: 1, absent: 1, late: 0, leave: 0 },
      };
    },
  });
  vm.runInContext(read("legacy/reports/student.js"), f.c);
  for (const html of [
    f.c.legacy_buildOverviewKarnamehHtml(f.classroom),
    f.c.legacy_buildDetailedKarnamehHtml(f.classroom, f.student.id),
    f.c.legacy_generateParentReportText(f.student, f.classroom),
  ]) {
    assert.match(html, /رایانه‌کار/);
    assert.doesNotMatch(html, /دروس مهارتی/);
  }
  assert.deepEqual(calculated, ["computer", "computer", "computer"]);
});

test("annual grade export excludes supplemental definitions without changing actual lesson grade calculations", () => {
  const f = fixture(),
    calculated = [],
    service = f.c.EduGradingResults({
      getData: () => f.data,
      legacyCalc: (cls, lesson) => {
        calculated.push(lesson.id);
        return { details: {}, final: null };
      },
      policy: f.c.EduPolicy,
      grades: {},
      knownStudents: (cls) => cls.students,
      academicYear: f.c.EduAcademicYear,
      clone: structuredClone,
    }),
    rows = service.annualTechnicalRows(
      [{ period: f.c.workspace, data: f.data }],
      "school",
      "class",
    );
  assert.deepEqual(plain(rows.map((row) => row.lessonId)), ["computer"]);
  assert.deepEqual(calculated, ["computer"]);
});

test("freezing a report never emits a separate supplemental grade or asks for its missing scores", () => {
  const f = fixture();
  f.classroom.lessons = [f.source];
  f.c.calcV24 = () => {
    throw Error("Supplemental grades must not be calculated");
  };
  const report = f.c.finalReportData();
  assert.deepEqual(plain(report.classes[0].students[0].lessons), []);
  assert.ok(
    report.missing.every((message) => !message.includes(f.source.name)),
  );
});

test("copying the next academic year keeps the supplemental source and timetable identity without creating assessment scores", async () => {
  const { fixture: yearFixture } = require("./academic-year-fixture.cjs"),
    f = yearFixture();
  const source = {
    id: "source",
    name: "دروس مهارتی",
    usage: "supplemental",
    gradeMode: "standard",
    poudmans: [],
    courseInfo: { year: "1405-1406" },
  };
  f.c.db.schools[0].classes[0].lessons.push(source);
  const classId = f.c.db.schools[0].classes[0].id,
    schoolId = f.c.db.schools[0].id;
  f.c.db.masterSchedule["2-0-all"] = { schoolId, classId, lessonId: source.id };
  await f.c.createAcademicYear();
  const next = f.effects.installs[0].data,
    copied = next.schools[0].classes[0].lessons.find(
      (lesson) => lesson.id === "source",
    );
  assert.equal(copied.usage, "supplemental");
  assert.equal(copied.courseInfo.year, "1406-1407");
  assert.equal(Object.hasOwn(copied, "assessmentScores"), false);
  assert.equal(Object.hasOwn(copied, "kardaneshScores"), false);
  assert.equal(next.masterSchedule["2-0-all"].lessonId, "source");
  assert.deepEqual(next.sessions, []);
});
