"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { fixture } = require("./academic-year-fixture.cjs");
test("new academic year copies definitions and active roster but clears every grade and session", async () => {
  const f = fixture(),
    before = JSON.stringify(f.c.db);
  await f.c.createAcademicYear();
  const next = f.effects.installs[0].data,
    cls = next.schools[0].classes[0],
    lesson = cls.lessons[0];
  assert.equal(next.schemaVersion, 27);
  assert.equal(next.settings.academicYear, "1406-1407");
  assert.equal(next.settings.academicTerm, undefined);
  assert.deepEqual(Object.values(lesson.assessmentScores), [{}, {}, {}, {}]);
  assert.equal(cls.students.length, 1);
  assert.equal(cls.archivedStudents.length, 0);
  assert.deepEqual(lesson.poudmans[0].podScores, {});
  assert.deepEqual(lesson.poudmans[0].units[0].unitScores, {});
  assert.deepEqual(lesson.poudmans[0].units[0].competencyScores, {});
  assert.equal(lesson.gradingPolicy.confirmed, false);
  assert.equal(lesson.gradingPolicy.year, "1406-1407");
  assert.equal(next.sessions.length, 0);
  assert.equal(next.notHeldSessions.length, 0);
  assert.equal(JSON.stringify(f.c.db), before);
  assert.equal(f.effects.switches[0], "new-year");
});
test("blank academic year does not inherit directory or timetable", async () => {
  const f = fixture();
  f.nodes.academicYearCopy.checked = false;
  await f.c.createAcademicYear();
  const next = f.effects.installs[0].data;
  assert.equal(next.schools.length, 0);
  assert.deepEqual(next.masterSchedule, {});
  assert.equal(next.settings.academicYear, "1406-1407");
});
