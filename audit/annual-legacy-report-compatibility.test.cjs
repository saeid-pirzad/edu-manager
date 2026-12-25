"use strict";

const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { fixture } = require("./modular-unit-reports.test.cjs");

function annualFixture({ general = false } = {}) {
  const f = fixture(),
    { c, classroom, lesson } = f;
  c.workspace = {
    id: "annual",
    year: "1405-1406",
    scope: "academic-year",
  };
  classroom.name = "کلاس <script>unsafe</script>";
  classroom.students[0].name = "هنرجو <b>unsafe</b>";
  lesson.name = "درس <img src=x onerror=unsafe>";
  lesson.gradeMode = "kardanesh";
  lesson.gradingPolicy = c.EduPolicy.defaults("dual", c.workspace.year);
  if (general) lesson.gradingPolicy.subjectType = "general";
  lesson.assessmentScores = {
    "assessment-1": { student: { practical: 0, theory: 0 } },
    "assessment-2": { student: { practical: 12, theory: 15 } },
    "assessment-3": { student: { practical: 18, theory: 20 } },
    "assessment-4": { student: { practical: 16, theory: 10 } },
  };
  c.db.sessions = ["present", "absent", "late:10", "leave", undefined].map(
    (status, index) => ({
      id: "session-" + index,
      schoolId: "school",
      classId: classroom.id,
      lessonId: lesson.id,
      date: "2026-11-17",
      period: index,
      roster: [{ id: "student", name: "هنرجو" }],
      attendance: status === undefined ? {} : { student: status },
      scores: [],
    }),
  );
  // Neither another lesson/school nor a historical roster without this pupil
  // may become an attendance observation for the selected learner.
  c.db.sessions.push(
    {
      ...structuredClone(c.db.sessions[0]),
      id: "other-school",
      schoolId: "other",
    },
    {
      ...structuredClone(c.db.sessions[0]),
      id: "other-lesson",
      lessonId: "other",
    },
    {
      ...structuredClone(c.db.sessions[0]),
      id: "before-enrollment",
      roster: [{ id: "other-pupil", name: "دیگر" }],
      attendance: { "other-pupil": "present" },
    },
  );
  return f;
}

test("annual compatibility HTML reuses the four-assessment sheet and actual scoped attendance", () => {
  const { c, classroom, lesson } = annualFixture(),
    before = JSON.stringify(c.db),
    result = c.calcV24(classroom, lesson, "student"),
    html = c.detailedV24(classroom, "student");
  assert.equal(Object.hasOwn(result, "att"), false);
  assert.equal(result.complete, true);
  assert.equal(result.final, null);
  assert.equal(result.passed, null);
  assert.match(html, /karnameh-assessment-table/);
  for (const number of ["۱", "۲", "۳", "۴"])
    assert.ok(html.includes("ارزشیابی " + number));
  assert.match(html, />۰\.۰۰<\/span>/);
  assert.match(html, /حضور و غیاب سال تحصیلی/);
  assert.match(html, /data-workspace-action="print"/);
  assert.match(html, /<td>2<\/td><td>1<\/td><td>1<\/td><td>1<\/td><td>1<\/td>/);
  assert.match(html, /درس &lt;img src=x onerror=unsafe&gt;/);
  assert.match(html, /هنرجو &lt;b&gt;unsafe&lt;\/b&gt;/);
  assert.doesNotMatch(
    html,
    /<script>|<img |<b>unsafe|undefined|نوبت |میان‌ترم|پایان‌ترم/,
  );
  assert.equal(JSON.stringify(c.db), before);
});

test("annual compatibility text exposes all four real banks, zero and an incomplete grade", () => {
  const { c, classroom, lesson } = annualFixture(),
    before = JSON.stringify(c.db),
    text = c.parentReportV24(classroom.students[0], classroom);
  assert.match(text, /1405-1406\nکلاس/);
  assert.match(text, /ارزشیابی ۱: عملی 0 \| نظری 0 \| 0\.00/);
  assert.match(text, /ارزشیابی ۲: عملی 12\.142857 \| نظری 15 \| 13\.00/);
  assert.match(text, /ارزشیابی ۳: عملی 18\.214286 \| نظری 20 \| 18\.75/);
  assert.match(text, /ارزشیابی ۴: عملی 16\.071429 \| نظری 10 \| 14\.25/);
  assert.match(text, /حاضر 2 \| غایب 1 \| مرخصی 1 \| تأخیر 1 \| تعیین‌نشده 1/);
  assert.doesNotMatch(
    text,
    /undefined|نوبت|میان‌ترم|پایان‌ترم|\nنهایی|میانگین/,
  );
  assert.equal(JSON.stringify(c.db), before);
  delete lesson.assessmentScores["assessment-4"].student.theory;
  const incomplete = c.parentReportV24(classroom.students[0], classroom),
    html = c.detailedV24(classroom, "student");
  assert.match(incomplete, /ارزشیابی ۴: عملی 16 \| نظری — \| —/);
  assert.doesNotMatch(incomplete, /\nنهایی|میانگین/);
  assert.match(html, /data-grade-complete="false"/);
  assert.equal(c.calcV24(classroom, lesson, "student").final, null);
});

test("annual parent compatibility uses the supplied durable source instead of live grades or attendance", () => {
  const { c, classroom } = annualFixture(),
    durable = structuredClone(c.db),
    savedClass = durable.schools[0].classes[0];
  savedClass.name = "کلاس ذخیره‌شده";
  savedClass.lessons[0].assessmentScores["assessment-3"].student.theory = 10;
  durable.settings = { academicYear: "1404-1405" };
  durable.sessions[0].attendance.student = "absent";
  const before = JSON.stringify(durable),
    text = c.parentReportV24(classroom.students[0], classroom, durable);
  assert.match(text, /کلاس ذخیره‌شده/);
  assert.match(text, /1404-1405\nکلاس/);
  assert.doesNotMatch(text, /1405-1406/);
  assert.match(text, /ارزشیابی ۳: عملی 18\.214286 \| نظری 10 \| 15\.75/);
  assert.match(text, /حاضر 1 \| غایب 2 \| مرخصی 1 \| تأخیر 1 \| تعیین‌نشده 1/);
  assert.equal(JSON.stringify(durable), before);
  assert.equal(
    c.parentReportV24(classroom.students[0], classroom, { schools: [] }),
    undefined,
  );
});

test("annual general compatibility renders four direct grades without vocational components", () => {
  const { c, classroom } = annualFixture({ general: true }),
    text = c.parentReportV24(classroom.students[0], classroom),
    html = c.detailedV24(classroom, "student");
  assert.match(text, /ارزشیابی ۱: 0 — تکمیل/);
  assert.match(text, /ارزشیابی ۴: 10 — تکمیل/);
  assert.doesNotMatch(text, /عملی|نظری|undefined|\nنهایی|میانگین/);
  assert.match(html, /data-grade-mode="general"/);
  assert.doesNotMatch(html, /data-karnameh-field="practical"/);
});

test("annual modular compatibility retains independent unit grades without artificial course totals", () => {
  const { c, classroom } = fixture();
  c.workspace = { id: "annual", year: "1405-1406", scope: "academic-year" };
  const text = c.parentReportV24(classroom.students[0], classroom),
    html = c.detailedV24(classroom, "student");
  assert.match(text, /واحد 0: مستمر 0 \| شایستگی 3 \| 15\.00/);
  assert.match(text, /واحد 3: مستمر 2 \| شایستگی —/);
  assert.doesNotMatch(text, /undefined|نهایی درس|نوبت|میانگین/);
  assert.match(html, /karnameh-unit-competency-table/);
  assert.doesNotMatch(html, /undefined|PRIVATE/);
});

test("annual compatibility rejects removed identities and resolves stale metadata from current data", () => {
  const { c, classroom } = annualFixture(),
    stale = structuredClone(classroom);
  stale.name = "STALE-CLASS";
  stale.students[0].name = "STALE-PUPIL";
  stale.lessons[0].assessmentScores["assessment-1"].student.theory = 20;
  const html = c.detailedV24(stale, "student"),
    text = c.parentReportV24(stale.students[0], stale);
  assert.doesNotMatch(html + text, /STALE/);
  assert.match(text, /ارزشیابی ۱: عملی 0 \| نظری 0 \| 0\.00/);
  assert.match(c.detailedV24(classroom, "missing"), /دانش‌آموز یافت نشد/);
  assert.match(
    c.detailedV24({ id: "missing" }, "student"),
    /دانش‌آموز یافت نشد/,
  );
  assert.equal(c.parentReportV24({ id: "missing" }, classroom), undefined);
});
