"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
function fixture() {
  const effects = [],
    modals = [];
  const controls = {
    sessNewDate: { value: "2026-10-24" },
    sessNewClass: { value: "class" },
    sessNewLesson: { value: "lesson" },
  };
  const target = {
    school: { id: "school" },
    classObj: {
      id: "class",
      lessons: [{ id: "lesson" }],
      students: [{ id: "student", name: "Original" }],
    },
  };
  const c = vm.createContext({
    workspace: { id: "first", year: "1405-1406" },
    connection: {},
    state: { view: "schedule" },
    periodLoading: false,
    resetBusy: false,
    connectionRetired: false,
    db: {
      settings: { academicYear: "1405-1406", weekStartDate: "2026-10-24" },
      schools: [{ id: "school", classes: [target.classObj] }],
      sessions: [],
      periods: 6,
      activeDays: [0, 1, 2, 3, 4, 5],
      masterSchedule: {
        "0-0-all": { schoolId: "school", classId: "class", lessonId: "lesson" },
      },
    },
    assertEntityWritable() {},
    assertSessionEditable: () => {
      c.assertEntityWritable();
      return "isolated-edit-lease";
    },
    isSessionEditable: () => true,
    document: { getElementById: (id) => controls[id] },
    flushDrafts: async () => {},
    writer: Promise.resolve(),
    findClassById: () => target,
    getDayIdxFromDate: (date) =>
      (new Date(date + "T00:00:00Z").getUTCDay() + 1) % 7,
    DAYS: ["Saturday", "Sunday"],
    faDate: (date) => date,
    confirm: () => true,
    alert: () => effects.push("warning"),
    uid: () => "new-session",
    snapshotRoster: (cls) => structuredClone(cls.students),
    saveDBV24: async () => effects.push("save"),
    openSessionModal: (session) => modals.push(session),
    openNewSessionDialogV24: (session) => modals.push(session),
    getSessionById: (id) => c.db.sessions.find((session) => session.id === id),
  });
  for (const name of ["calendar.js", "academic-year.js", "session-slots.js"])
    vm.runInContext(
      fs.readFileSync(path.join(__dirname, "../src/domain", name), "utf8"),
      c,
    );
  for (const name of ["sessions/actions.js", "schedule/actions.js"])
    vm.runInContext(
      fs.readFileSync(path.join(__dirname, "../src/workspace", name), "utf8"),
      c,
    );
  return { c, effects, modals, controls, target };
}
for (const [day, period] of [
  [-1, 0],
  [0, 12],
]) {
  test(`schedule session rejects invalid slot ${day}/${period}`, async () => {
    const f = fixture();
    await assert.rejects(f.c.startSessionFromMasterV24(day, period));
    assert.equal(f.c.db.sessions.length + f.effects.length, 0);
  });
}
for (const missing of ["class", "lesson"]) {
  test(`schedule session rejects missing ${missing} before mutation`, async () => {
    const f = fixture();
    if (missing === "class") f.c.findClassById = () => null;
    else f.controls.sessNewLesson.value = "foreign";
    await assert.rejects(
      f.c.startSessionFromMasterV24(0, 0),
      missing === "class"
        ? /کلاس انتخاب‌شده دیگر وجود ندارد/
        : /درس انتخاب‌شده دیگر در این کلاس وجود ندارد/,
    );
    assert.equal(f.c.db.sessions.length + f.effects.length, 0);
    assert.equal(f.modals.length, 0);
  });
}
test("weekday mismatch is blocked even when confirmation would be accepted", async () => {
  const f = fixture();
  f.c.confirm = () => true;
  await assert.rejects(f.c.startSessionFromMasterV24(1, 0), /تاریخ انتخاب‌شده/);
  assert.equal(f.c.db.sessions.length, 0);
});
test("new schedule session snapshots its roster and keeps selected school and lesson", async () => {
  const f = fixture();
  await f.c.startSessionFromMasterV24(0, 0);
  f.target.classObj.students[0].name = "Later";
  assert.equal(f.c.db.sessions[0].roster[0].name, "Original");
  assert.equal(f.c.db.sessions[0].schoolId, "school");
  assert.equal(f.c.db.sessions[0].lessonId, "lesson");
  assert.deepEqual(f.effects, ["save"]);
});
for (const archivedOnly of [false, true])
  test(`new scheduled session rejects a class without active students: archived only ${archivedOnly}`, async () => {
    const f = fixture();
    f.target.classObj.students = [];
    f.target.classObj.archivedStudents = archivedOnly
      ? [{ id: "archived", name: "Historical student" }]
      : [];
    const before = JSON.stringify(f.c.db);
    await assert.rejects(
      f.c.startSessionFromMasterV24(0, 0),
      /ابتدا هنرجویان این کلاس را ثبت کنید/,
    );
    assert.equal(JSON.stringify(f.c.db), before);
    assert.equal(f.effects.length, 0);
    assert.equal(f.modals.length, 0);
  });
test("students removed during draft flush are checked before creating a scheduled session", async () => {
  const f = fixture();
  f.c.flushDrafts = async () => {
    f.target.classObj.students = [];
  };
  await assert.rejects(
    f.c.startSessionFromMasterV24(0, 0),
    /ابتدا هنرجویان این کلاس را ثبت کنید/,
  );
  assert.equal(f.c.db.sessions.length, 0);
  assert.equal(f.effects.length, 0);
  assert.equal(f.modals.length, 0);
});
for (const roster of [[], [{ id: "archived", name: "Historical student" }]])
  test(`existing scheduled session remains readable without current active students: frozen members ${roster.length}`, async () => {
    const f = fixture(),
      existing = {
        id: "existing",
        schoolId: "school",
        classId: "class",
        date: "2026-10-24",
        period: 0,
        lessonId: "lesson",
        attendance: roster.length ? { archived: "present" } : {},
        scores: [],
        roster: structuredClone(roster),
      };
    f.target.classObj.students = [];
    f.target.classObj.archivedStudents = structuredClone(roster);
    f.c.db.sessions.push(existing);
    const before = JSON.stringify(f.c.db);
    assert.equal(await f.c.startSessionFromMasterV24(0, 0), true);
    assert.equal(JSON.stringify(f.c.db), before);
    assert.deepEqual(f.effects, []);
    assert.deepEqual(f.modals, [existing]);
  });
test("existing different-lesson session is preserved rather than overwritten", async () => {
  const f = fixture();
  const existing = {
    id: "existing",
    classId: "class",
    date: "2026-10-24",
    period: 0,
    lessonId: "previous",
    scores: [{ value: 18 }],
  };
  f.c.db.sessions.push(existing);
  await assert.rejects(f.c.startSessionFromMasterV24(0, 0), /تداخل جلسه/);
  assert.equal(f.c.db.sessions.length, 1);
  assert.equal(existing.scores[0].value, 18);
  assert.equal(f.modals.length, 0);
  assert.deepEqual(f.effects, []);
});
test("changed selection during draft flush aborts session creation", async () => {
  const f = fixture();
  f.c.flushDrafts = async () => {
    f.controls.sessNewClass.value = "other";
  };
  await assert.rejects(f.c.startSessionFromMasterV24(0, 0), /انتخاب جلسه/);
  assert.equal(f.c.db.sessions.length, 0);
});

test("replaced class control invalidates the original session selection", async () => {
  const f = fixture();
  f.c.flushDrafts = async () => {
    f.controls.sessNewClass = { value: "other" };
  };
  await assert.rejects(f.c.startSessionFromMasterV24(0, 0), /انتخاب جلسه/);
  assert.equal(f.c.db.sessions.length, 0);
});
test("late session creation does not open a modal on a replacement bank", async () => {
  const f = fixture();
  f.c.saveDBV24 = async () => {
    f.c.connection = {};
  };
  await f.c.startSessionFromMasterV24(0, 0);
  assert.equal(f.modals.length, 0);
});
test("concurrent schedule-session submissions do not create duplicates", async () => {
  const f = fixture();
  let release;
  f.c.flushDrafts = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  const first = f.c.startSessionFromMasterV24(0, 0);
  assert.equal(await f.c.startSessionFromMasterV24(0, 0), false);
  release();
  await first;
  assert.equal(f.c.db.sessions.length, 1);
});

test("schedule creation rejects another class at the selected date and period", async () => {
  const f = fixture();
  f.c.db.sessions.push({
    id: "occupied",
    classId: "other-class",
    lessonId: "lesson",
    date: "2026-10-24",
    period: 0,
  });
  await assert.rejects(f.c.startSessionFromMasterV24(0, 0), /تداخل جلسه/);
  assert.equal(f.c.db.sessions.length, 1);
  assert.equal(f.effects.length, 0);
  assert.equal(f.modals.length, 0);
});
