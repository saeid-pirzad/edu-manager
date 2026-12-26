"use strict";

const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { fixture } = require("./modular-unit-reports.test.cjs");

test("parent text exposes the independent units, zero, missing component and status", () => {
  const { c, lesson, classroom } = fixture(),
    source = structuredClone(c.db),
    before = JSON.stringify(source),
    result = c.calcV24(classroom, lesson, "student", source),
    grades = c.modularReportText(lesson, result, "student"),
    parent = c.parentReportV24(classroom.students[0], classroom, source);
  assert.ok(parent.includes(grades));
  assert.match(parent, /واحد 0: مستمر 0 \| شایستگی 3 \| 15 \/ قبول/);
  assert.match(parent, /واحد 1: مستمر 4\.5 \| شایستگی 3 \| 19\.50/);
  assert.match(parent, /واحد 2: مستمر 1 \| شایستگی 1 \| 6 \/ نیازمند جبران/);
  assert.match(parent, /واحد 3: مستمر 2 \| شایستگی —/);
  assert.match(parent, /نیازمند جبران/);
  assert.doesNotMatch(
    parent,
    /نهایی:|نهایی درس|میانگین|PRIVATE|\| 20(?:\.00)? \/ /,
  );
  assert.equal(JSON.stringify(source), before);
});

test("parent grades and attendance use captured durable data throughout", () => {
  const { c, lesson } = fixture(),
    durable = structuredClone(c.db),
    durableClass = durable.schools[0].classes[0],
    durableLesson = durableClass.lessons[0];
  durableLesson.name = "درس ذخیره‌شده";
  durableLesson.poudmans[0].units[1].competencyScores.student.m = 3.5;
  durable.sessions.push({
    id: "saved-session",
    classId: "class",
    lessonId: lesson.id,
    date: "2026-11-17",
    period: 0,
    attendance: { student: "absent" },
    scores: [],
  });
  c.db.schools[0].classes[0].lessons[0].name = "UNCOMMITTED";
  const before = JSON.stringify(durable),
    parent = c.parentReportV24(durableClass.students[0], durableClass, durable);
  assert.match(parent, /درس ذخیره‌شده/);
  assert.match(parent, /غایب 1/);
  assert.match(parent, /واحد 1: مستمر 3\.5 \| شایستگی 3 \| 18\.50/);
  assert.doesNotMatch(parent, /UNCOMMITTED|19\.50|نهایی:/);
  const liveClass = c.db.schools[0].classes[0];
  assert.equal(
    c.parentReportV24(liveClass.students[0], liveClass, durable),
    parent,
  );
  assert.equal(
    c.parentReportV24(liveClass.students[0], liveClass, { schools: [] }),
    undefined,
  );
  const missingStudent = structuredClone(durable);
  missingStudent.schools[0].classes[0].students = [];
  assert.equal(
    c.parentReportV24(liveClass.students[0], liveClass, missingStudent),
    undefined,
  );
  assert.equal(JSON.stringify(durable), before);
});

test("module-based parent reports retain each module's score and status", () => {
  const { c, lesson, classroom } = fixture();
  lesson.gradingPolicy.version = 1;
  delete lesson.gradingPolicy.modularScope;
  lesson.poudmans[0].podScores.student = { m: 0, c: 3 };
  lesson.poudmans[1].podScores.student = { m: 0, c: 1 };
  const text = c.parentReportV24(classroom.students[0], classroom);
  assert.match(text, /پودمان 0: مستمر 0 \| شایستگی 3 \| 15 \/ قبول/);
  assert.match(text, /پودمان 1: مستمر 0 \| شایستگی 1 \| 5 \/ نیازمند جبران/);
  assert.doesNotMatch(text, /واحد 0:|واحد 1:|\nنهایی|میانگین/);
});

test("live and immutable unit rows expose each result's own status without module totals", () => {
  const { c, lesson, report } = fixture(),
    snapshot = report(),
    saved = snapshot.classes[0].students[0].lessons[0],
    before = JSON.stringify(snapshot);
  for (const html of [
    c.modularOverviewCell(lesson, "student"),
    c.frozenLessonRows(saved),
  ]) {
    assert.equal((html.match(/class="report-unit-status"/g) || []).length, 4);
    assert.match(html, /نیازمند جبران/);
    assert.doesNotMatch(html, /report-modular-final|نهایی درس/);
  }
  assert.equal(JSON.stringify(snapshot), before);
});
