"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");

function fixture() {
  const writes = [],
    opens = [],
    dialogs = [],
    source = {
      id: "support",
      name: "دروس مهارتی",
      usage: "supplemental",
      poudmans: [],
    },
    classroom = {
      id: "class",
      name: "Class",
      students: [{ id: "student", name: "Student" }],
      lessons: [
        { id: "computer", name: "رایانه‌کار", poudmans: [] },
        { id: "design", name: "طراحی", poudmans: [] },
        source,
      ],
    },
    school = { id: "school", name: "School", classes: [classroom] },
    panel = {
      dataset: {
        sessionDay: "2",
        sessionPeriod: "0",
        sessionScheduledLesson: "support",
        sessionSourceClass: "class",
        sessionSourceSchool: "school",
      },
      isConnected: true,
    },
    controls = {
      sessNewDate: { value: "2026-10-26", closest: () => panel },
      sessNewClass: { value: "class" },
      sessNewLesson: { value: "computer" },
      sessDate: { value: "2026-11-02" },
      sessPeriod: { value: "1", type: "select-one" },
      modalBody: { firstElementChild: panel },
      modal: { classList: { contains: () => false } },
    };
  panel.parentElement = controls.modalBody;
  controls.modalBody.contentRoot = panel;
  controls.modalBody.querySelector = () => controls.modalBody.contentRoot;
  let serial = 0;
  const c = vm.createContext({
    structuredClone,
    installationToken: "install",
    workspace: { id: "year", year: "1405-1406" },
    connection: {},
    state: {
      view: "master",
      schoolId: "school",
      classId: "class",
      lessonId: "support",
    },
    currentSessionId: null,
    periodLoading: false,
    resetBusy: false,
    connectionRetired: false,
    db: {
      settings: { academicYear: "1405-1406", weekStartDate: "2026-10-24" },
      schools: [school],
      sessions: [],
      periods: 6,
      activeDays: [0, 1, 2, 3, 4, 5],
      masterSchedule: Object.fromEntries([
        ...[0, 1, 2, 3].map((period) => [
          "0-" + period + "-all",
          { schoolId: "school", classId: "class", lessonId: "computer" },
        ]),
        [
          "2-0-all",
          { schoolId: "school", classId: "class", lessonId: "support" },
        ],
      ]),
    },
    assertEntityWritable() {
      if (c.workspace.closed) throw Error("closed");
    },
    assertSessionEditable: () => "edit",
    isSessionEditable: () => true,
    writer: Promise.resolve(),
    flushDrafts: async () => {},
    todayISO: () => "2026-10-26",
    asciiDigits: String,
    getDayIdxFromDate: (date) =>
      (new Date(date + "T00:00:00Z").getUTCDay() + 1) % 7,
    findClassById: (id) =>
      c.db.schools
        .flatMap((s) => s.classes.map((classObj) => ({ school: s, classObj })))
        .find((x) => x.classObj.id === id),
    findClass: (id) => c.findClassById(id)?.classObj,
    getClassObj: (sid, cid) =>
      c.db.schools.find((s) => s.id === sid)?.classes.find((x) => x.id === cid),
    getLessonObj: (cls, id) => cls?.lessons.find((x) => x.id === id),
    getSessionById: (id) => c.db.sessions.find((x) => x.id === id),
    uid: () => "session-" + ++serial,
    snapshotRoster: (cls) => structuredClone(cls.students),
    saveDBV24: async (scope) => writes.push(structuredClone(scope)),
    openSessionModal: (session) => opens.push(session),
    openNewSessionDialogV24: (session) => opens.push(session),
    document: { getElementById: (id) => controls[id] },
    showModal: (title, html) => {
      dialogs.push({ title, html });
      controls.modalBody.firstElementChild = {
        isConnected: true,
        parentElement: controls.modalBody,
        contains: (button) => button === controls.pickerButton,
      };
      controls.modalBody.contentRoot = controls.modalBody.firstElementChild;
      controls.supplementalSessionLesson = { value: "" };
      controls.pickerButton = {};
    },
    esc: (v) => String(v).replace(/</g, "&lt;").replace(/"/g, "&quot;"),
    faDate: String,
    getPeriodName: (p) => String(p + 1),
    DAYS: [
      "شنبه",
      "یکشنبه",
      "دوشنبه",
      "سه‌شنبه",
      "چهارشنبه",
      "پنجشنبه",
      "جمعه",
    ],
  });
  for (const name of [
    "core/icons",
    "domain/calendar",
    "domain/academic-year",
    "domain/data-boundary",
    "domain/session-slots",
    "domain/attendance-reminders",
    "workspace/sessions/actions",
    "workspace/schedule/actions",
    "legacy/ui/dashboard",
  ])
    vm.runInContext(
      fs.readFileSync(path.join(__dirname, "../src", name + ".js"), "utf8"),
      c,
    );
  c.getMasterEntry = (day, period, date) =>
    c.EduSessionSlots.entry(c.db, day, period, date);
  const request = {
    date: "2026-10-26",
    day: 2,
    period: 0,
    schoolId: "school",
    classId: "class",
    lessonId: "support",
  };
  const form = {
    isConnected: true,
    dataset: {
      sessionSchool: "school",
      sessionClass: "class",
      sessionLesson: "support",
      sessionScheduledLesson: "support",
    },
    elements: { destinationLessonId: { value: "computer" } },
    date: { value: "2026-10-26" },
    period: { value: "1" },
  };
  return {
    c,
    writes,
    opens,
    dialogs,
    classroom,
    school,
    source,
    panel,
    controls,
    request,
    form,
    weekly: () => c.startSessionFromMasterV24(2, 0),
    manual: () =>
      c.addManualSessionV24({ preventDefault() {}, target: form }, "support"),
    choose: async (id = "computer") => {
      controls.supplementalSessionLesson.value = id;
      return c.startSupplementalSessionV24(controls.pickerButton);
    },
  };
}

test("Monday supplemental weekly slot creates a real computer session without changing Saturday schedule", async () => {
  const f = fixture(),
    before = JSON.stringify(f.c.db.masterSchedule);
  await f.weekly();
  const session = f.c.db.sessions[0];
  assert.equal(session.lessonId, "computer");
  assert.equal(session.scheduledLessonId, "support");
  assert.equal(session.scheduledLessonName, "دروس مهارتی");
  assert.equal(session.date, "2026-10-26");
  assert.equal(session.period, 0);
  assert.equal(f.dialogs.length, 0);
  assert.equal(f.opens[0], session);
  assert.equal(JSON.stringify(f.c.db.masterSchedule), before);
});

test("destination choice is per date: next Monday may target another course", async () => {
  const f = fixture();
  await f.weekly();
  f.controls.sessNewDate.value = "2026-11-02";
  f.controls.sessNewLesson.value = "design";
  await f.weekly();
  assert.deepEqual(
    Array.from(f.c.db.sessions, (s) => s.lessonId),
    ["computer", "design"],
  );
  assert.equal(
    f.c.db.sessions.every((s) => s.scheduledLessonId === "support"),
    true,
  );
});

for (const origin of ["weekly", "manual", "today"])
  test(
    origin +
      " assigns each supplemental bell independently on each source date",
    async () => {
      const f = fixture();
      f.c.db.periods = 12;
      for (let period = 0; period < 12; period++)
        f.c.db.masterSchedule["2-" + period + "-all"] = {
          schoolId: "school",
          classId: "class",
          lessonId: "support",
        };
      const schedule = JSON.stringify(f.c.db.masterSchedule);
      for (const [week, date] of ["2026-10-26", "2026-11-02"].entries()) {
        f.c.todayISO = () => date;
        for (let period = 0; period < 12; period++) {
          const target = (period + week) % 2 ? "design" : "computer";
          if (origin === "weekly") {
            f.panel.dataset.sessionPeriod = String(period);
            f.controls.sessNewDate.value = date;
            f.controls.sessNewLesson.value = target;
            await f.c.startSessionFromMasterV24(2, period);
          } else if (origin === "manual") {
            f.form.date.value = date;
            f.form.period.value = String(period + 1);
            f.form.elements.destinationLessonId.value = target;
            await f.manual();
          } else {
            await f.c.startTodaySessionV24({ ...f.request, date, period });
            await f.choose(target);
          }
          const session = f.c.db.sessions.at(-1);
          assert.equal(session.date, date);
          assert.equal(session.period, period);
          assert.equal(session.lessonId, target);
          assert.equal(session.scheduledLessonId, "support");
          assert.equal(session.scheduledLessonName, f.source.name);
          assert.equal(f.opens.at(-1), session);
        }
      }
      assert.equal(f.c.db.sessions.length, 24);
      assert.equal(
        new Set(f.c.db.sessions.map((session) => session.id)).size,
        24,
      );
      assert.equal(f.writes.length, 24);
      assert.equal(JSON.stringify(f.c.db.masterSchedule), schedule);
    },
  );

for (const mutation of [
  "empty-target",
  "supplemental-target",
  "wrong-day",
  "wrong-bell",
  "foreign-class",
  "foreign-school",
  "missing-source",
  "normal-source",
])
  test(
    "weekly supplemental creation rejects " + mutation + " before writing",
    async () => {
      const f = fixture();
      if (mutation === "empty-target") f.controls.sessNewLesson.value = "";
      if (mutation === "supplemental-target")
        f.controls.sessNewLesson.value = "support";
      if (mutation === "wrong-day") f.controls.sessNewDate.value = "2026-10-24";
      if (mutation === "wrong-bell") f.panel.dataset.sessionPeriod = "1";
      if (mutation === "foreign-class") f.controls.sessNewClass.value = "other";
      if (mutation === "foreign-school")
        f.panel.dataset.sessionSourceSchool = "other";
      if (mutation === "missing-source")
        f.panel.dataset.sessionScheduledLesson = "gone";
      if (mutation === "normal-source") f.source.usage = "ordinary";
      await assert.rejects(f.weekly);
      assert.equal(f.writes.length, 0);
      assert.equal(f.c.db.sessions.length, 0);
    },
  );

for (const mutation of [
  "destination",
  "source",
  "weekday",
  "class",
  "schedule",
  "usage",
])
  test(
    "pending supplemental weekly creation rechecks " + mutation,
    async () => {
      const f = fixture();
      f.c.flushDrafts = async () => {
        if (mutation === "destination")
          f.controls.sessNewLesson.value = "design";
        if (mutation === "source")
          f.panel.dataset.sessionScheduledLesson = "computer";
        if (mutation === "weekday") f.panel.dataset.sessionDay = "0";
        if (mutation === "class") f.panel.dataset.sessionSourceClass = "other";
        if (mutation === "schedule") delete f.c.db.masterSchedule["2-0-all"];
        if (mutation === "usage") delete f.source.usage;
      };
      await assert.rejects(f.weekly);
      assert.equal(f.c.db.sessions.length, 0);
    },
  );

test("source lesson form uses its own Monday schedule and selected actual destination", async () => {
  const f = fixture();
  await f.manual();
  assert.equal(f.c.db.sessions[0].lessonId, "computer");
  assert.equal(f.c.db.sessions[0].scheduledLessonId, "support");
  assert.equal(f.dialogs.length, 0);
});
test("source lesson form refuses a destination changed during draft flush", async () => {
  const f = fixture();
  f.c.flushDrafts = async () => {
    f.form.elements.destinationLessonId.value = "design";
  };
  await assert.rejects(f.manual);
  assert.equal(f.writes.length, 0);
});
test("ordinary manual computer creation cannot borrow Monday source implicitly", async () => {
  const f = fixture();
  await assert.rejects(() =>
    f.c.addManualSessionV24(
      {
        preventDefault() {},
        target: { date: { value: "2026-10-26" }, period: { value: "1" } },
      },
      "computer",
    ),
  );
  assert.equal(f.writes.length, 0);
});
test("supplemental date correction follows the source Monday and preserves real lesson and snapshot", async () => {
  const f = fixture();
  await f.weekly();
  const session = f.c.db.sessions[0];
  f.c.currentSessionId = session.id;
  await f.c.changeSessionDateV24(session.id);
  assert.equal(session.date, "2026-11-02");
  f.controls.sessDate.value = "2026-10-31";
  await assert.rejects(() => f.c.changeSessionDateV24(session.id));
  assert.equal(session.date, "2026-11-02");
  assert.equal(session.lessonId, "computer");
});

test("Today source opens an empty target chooser and only chosen target creates a session", async () => {
  const f = fixture();
  await f.c.startTodaySessionV24(f.request);
  assert.equal(f.c.db.sessions.length, 0);
  assert.equal(f.dialogs.length, 1);
  assert.equal(f.controls.supplementalSessionLesson.value, "");
  assert.doesNotMatch(f.dialogs[0].html, /<option value="support"/);
  await f.choose();
  assert.equal(f.c.db.sessions[0].lessonId, "computer");
  assert.equal(f.c.db.sessions[0].scheduledLessonId, "support");
});
test("Today source continuation opens its stored destination directly and agenda shows that session", async () => {
  const f = fixture();
  await f.weekly();
  f.source.name = "مکمل جدید";
  await f.c.startTodaySessionV24(f.request);
  assert.equal(f.dialogs.length, 0);
  assert.equal(f.c.db.sessions.length, 1);
  assert.equal(f.c.db.sessions[0].scheduledLessonName, "دروس مهارتی");
  const html = f.c.renderTodayAgenda();
  assert.match(html, /data-session="session-1"/);
  assert.match(html, /رایانه‌کار/);
  assert.match(html, /مکمل جدید/);
});
for (const mutation of [
  "closed-modal",
  "detached-root",
  "replaced-root",
  "midnight",
  "source-usage",
  "source-schedule",
  "target-usage",
  "changed-target",
  "replaced-database",
])
  test("supplemental target chooser rejects " + mutation, async () => {
    const f = fixture();
    await f.c.startTodaySessionV24(f.request);
    if (mutation === "closed-modal")
      f.controls.modal.classList.contains = () => true;
    if (mutation === "detached-root")
      f.controls.modalBody.firstElementChild.isConnected = false;
    if (mutation === "replaced-root") {
      f.controls.modalBody.firstElementChild = { isConnected: true };
      f.controls.modalBody.contentRoot = f.controls.modalBody.firstElementChild;
    }
    if (mutation === "midnight") f.c.todayISO = () => "2026-10-27";
    if (mutation === "source-usage") delete f.source.usage;
    if (mutation === "source-schedule") delete f.c.db.masterSchedule["2-0-all"];
    if (mutation === "target-usage")
      f.classroom.lessons[0].usage = "supplemental";
    if (mutation === "changed-target")
      f.c.flushDrafts = async () => {
        f.controls.supplementalSessionLesson.value = "design";
      };
    if (mutation === "replaced-database") f.c.db = structuredClone(f.c.db);
    await assert.rejects(() => f.choose());
    assert.equal(f.c.db.sessions.length, 0);
    assert.equal(f.writes.length, 0);
  });
test("source chooser never steals a physical bell already assigned to another lesson", async () => {
  const f = fixture();
  await f.c.startTodaySessionV24(f.request);
  f.c.db.sessions.push({
    id: "existing",
    schoolId: "school",
    classId: "class",
    lessonId: "design",
    date: "2026-10-26",
    period: 0,
  });
  await assert.rejects(() => f.choose());
  assert.equal(f.writes.length, 0);
  assert.equal(f.c.db.sessions.length, 1);
});

for (const reason of ["ordinary-record", "previous-source", "other-class"])
  test(
    "Today exposes the recorded session instead of offering a duplicate supplemental start: " +
      reason,
    async () => {
      const f = fixture();
      if (reason === "other-class")
        f.school.classes.push({
          id: "other",
          name: "Other class",
          students: [],
          lessons: [{ id: "previous", name: "Previous course" }],
        });
      const session = {
        id: "previous-session",
        schoolId: "school",
        classId: reason === "other-class" ? "other" : "class",
        lessonId: reason === "other-class" ? "previous" : "design",
        date: f.request.date,
        period: 0,
        attendance: { student: "present" },
        scores: [{ studentId: "student", type: "classGrade", value: 17.25 }],
        ...(reason === "previous-source"
          ? { scheduledLessonId: "old-support" }
          : {}),
      };
      f.c.db.sessions.push(session);
      const before = JSON.stringify(f.c.db),
        html = f.c.renderTodayAgenda();
      assert.match(html, /data-session="previous-session"/);
      assert.match(html, /مشاهدهٔ ثبت قبلی/);
      assert.match(html, /برنامهٔ فعلی/);
      assert.ok(
        html.includes(reason === "other-class" ? "Previous course" : "طراحی"),
      );
      assert.ok(html.includes("دروس مهارتی"));
      assert.equal(JSON.stringify(f.c.db), before);
      let conflict;
      try {
        await f.c.startTodaySessionV24(f.request);
      } catch (error) {
        conflict = error;
      }
      assert.ok(conflict);
      assert.ok(
        conflict.message.includes(
          reason === "other-class" ? "Previous course" : "طراحی",
        ),
      );
      assert.match(conflict.message, /ثبت قبلی/);
      assert.equal(JSON.stringify(f.c.db), before);
      assert.equal(f.writes.length, 0);
    },
  );
test("source metadata still permits an empty placeholder but attendance or malformed source prevents deletion", async () => {
  const f = fixture();
  await f.weekly();
  const session = f.c.db.sessions[0];
  assert.equal(f.c.EduAttendanceReminders.isEmptySession(session), true);
  session.scheduledLessonName = "x".repeat(10000);
  assert.equal(f.c.EduAttendanceReminders.isEmptySession(session), true);
  delete session.scheduledLessonId;
  assert.equal(f.c.EduAttendanceReminders.isEmptySession(session), false);
  session.scheduledLessonId = "support";
  session.attendance.student = "present";
  assert.equal(f.c.EduAttendanceReminders.isEmptySession(session), false);
});

for (const supplemental of [false, true])
  for (const change of ["closed", "detached", "replaced"])
    test(
      (supplemental ? "supplemental" : "ordinary") +
        " weekly start is cancelled when its modal is " +
        change +
        " while drafts flush",
      async () => {
        const f = fixture();
        if (!supplemental) {
          delete f.panel.dataset.sessionScheduledLesson;
          delete f.panel.dataset.sessionSourceClass;
          delete f.panel.dataset.sessionSourceSchool;
          f.panel.dataset.sessionDay = "0";
          f.controls.sessNewDate.value = "2026-10-24";
        }
        f.c.flushDrafts = async () => {
          if (change === "closed")
            f.controls.modal.classList.contains = () => true;
          if (change === "detached") f.panel.isConnected = false;
          if (change === "replaced") {
            f.controls.modalBody.firstElementChild = { isConnected: true };
            f.controls.modalBody.contentRoot =
              f.controls.modalBody.firstElementChild;
          }
        };
        await assert.rejects(f.weekly, /فرم|صفحه|انتخاب/);
        assert.equal(f.writes.length, 0);
        assert.equal(f.c.db.sessions.length, 0);
        assert.equal(f.opens.length, 0);
      },
    );

test("weekly supplemental empty destination asks for the actual lesson explicitly", async () => {
  const f = fixture();
  f.controls.sessNewLesson.value = "";
  await assert.rejects(f.weekly, /درس مقصد همین جلسهٔ مکمل را انتخاب کنید/);
  assert.equal(f.writes.length, 0);
});

test("the Today source chooser uses the same explicit empty-destination feedback", async () => {
  const f = fixture();
  await f.c.startTodaySessionV24(f.request);
  await assert.rejects(
    () => f.choose(""),
    /درس مقصد همین جلسهٔ مکمل را انتخاب کنید/,
  );
  assert.equal(f.writes.length, 0);
  assert.equal(f.c.db.sessions.length, 0);
});

test("selecting a supplemental definition as the real target explains the required ordinary destination", async () => {
  const f = fixture();
  f.controls.sessNewLesson.value = "support";
  await assert.rejects(f.weekly, /زنگ مکمل نمی‌تواند درس مقصد باشد.*درس مستقل/);
  assert.equal(f.writes.length, 0);
});

test("a vanished weekly setup form yields actionable feedback without touching data", async () => {
  const f = fixture();
  delete f.controls.sessNewClass;
  await assert.rejects(f.weekly, /فرم شروع جلسه دیگر باز نیست.*دوباره/);
  assert.equal(f.writes.length, 0);
  assert.equal(f.c.db.sessions.length, 0);
});

for (const origin of ["weekly", "picker"])
  for (const entity of ["destination", "source"])
    test(
      origin +
        " never adopts a same-name recreated " +
        entity +
        " during flush",
      async () => {
        const f = fixture();
        if (origin === "picker") await f.c.startTodaySessionV24(f.request);
        f.c.flushDrafts = async () => {
          const oldId = entity === "destination" ? "computer" : "support",
            previous = f.classroom.lessons.find(
              (lesson) => lesson.id === oldId,
            ),
            replacement = { ...previous, id: oldId + "-recreated" };
          f.classroom.lessons = f.classroom.lessons.filter(
            (lesson) => lesson.id !== oldId,
          );
          f.classroom.lessons.push(replacement);
          for (const entry of Object.values(f.c.db.masterSchedule))
            if (entry.lessonId === oldId) entry.lessonId = replacement.id;
        };
        await assert.rejects(
          origin === "weekly" ? f.weekly : () => f.choose(),
          entity === "destination" ? /درس.*کلاس.*دوباره/ : /زنگ مکمل.*دوباره/,
        );
        assert.equal(f.writes.length, 0);
        assert.equal(f.c.db.sessions.length, 0);
        assert.equal(f.opens.length, 0);
      },
    );

test("weekly source continues stored history after source timetable removal without rewriting its identity", async () => {
  const f = fixture();
  await f.weekly();
  const session = f.c.db.sessions[0],
    before = JSON.stringify(session);
  f.c.db.masterSchedule = {};
  f.source.name = "نام جدید مکمل";
  await f.weekly();
  assert.equal(JSON.stringify(session), before);
  assert.equal(f.writes.length, 1);
  assert.equal(f.opens.length, 2);
  assert.equal(f.opens[1], session);
});

for (const origin of ["weekly", "picker"])
  test(
    origin +
      " start tolerates a hidden read-only notice before the same live form",
    async () => {
      const f = fixture();
      if (origin === "picker") await f.c.startTodaySessionV24(f.request);
      f.controls.modalBody.firstElementChild = {
        className: "control-lock-note standalone-lock-note",
        hidden: true,
        parentElement: f.controls.modalBody,
      };
      await (origin === "weekly" ? f.weekly() : f.choose());
      assert.equal(f.c.db.sessions.length, 1);
      assert.equal(f.c.db.sessions[0].lessonId, "computer");
      assert.equal(f.c.db.sessions[0].scheduledLessonId, "support");
      assert.equal(f.writes.length, 1);
      assert.equal(f.opens.length, 1);
    },
  );
