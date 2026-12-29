"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");

function fixture() {
  const lessons = [
    { id: "computer", name: "رایانه‌کار", poudmans: [] },
    { id: "graphics", name: "گرافیک", poudmans: [] },
    {
      id: "skills",
      name: "زمان مهارتی دلخواه",
      usage: "supplemental",
      poudmans: [],
    },
  ];
  const classroom = { id: "c", name: "کلاس نمونه", students: [], lessons },
    target = { value: "" },
    chosenClass = { value: "c" },
    root = {
      dataset: {
        sessionDay: "2",
        sessionPeriod: "0",
        sessionScheduledLesson: "skills",
        sessionSourceSchool: "s",
        sessionSourceClass: "c",
      },
      querySelector: (selector) =>
        selector === "#sessNewClass" ? chosenClass : target,
    },
    form = {
      dataset: {
        sessionSchool: "s",
        sessionClass: "c",
        sessionLesson: "computer",
      },
    };
  const context = vm.createContext({
    db: {
      settings: { academicYear: "1405-1406", weekStartDate: "2026-12-26" },
      activeDays: [0, 1, 2, 3, 4, 5],
      periods: 6,
      schools: [
        { id: "s", classes: [classroom] },
        { id: "elsewhere", classes: [{ id: "other", lessons: [] }] },
      ],
      sessions: [],
      masterSchedule: {
        ...Object.fromEntries(
          [0, 1, 2, 3].map((p) => [
            "0-" + p + "-all",
            { schoolId: "s", classId: "c", lessonId: "computer" },
          ]),
        ),
        "2-0-all": { schoolId: "s", classId: "c", lessonId: "skills" },
        "2-1-all": { schoolId: "s", classId: "c", lessonId: "graphics" },
      },
    },
    currentSessionId: "existing",
    getSessionById: (id) => context.db.sessions.find((s) => s.id === id),
    getDayIdxFromDate: (date) =>
      (new Date(date + "T00:00:00Z").getUTCDay() + 1) % 7,
    DAYS: [
      "شنبه",
      "یکشنبه",
      "دوشنبه",
      "سه‌شنبه",
      "چهارشنبه",
      "پنجشنبه",
      "جمعه",
    ],
    todayISO: () => "2026-12-28",
    esc: (value) =>
      String(value).replace(
        /[&<>"']/g,
        (c) =>
          ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;",
          })[c],
      ),
    EduIcons: { html: () => "<svg></svg>" },
    state: {
      view: "lesson",
      schoolId: "s",
      classId: "c",
      lessonId: "skills",
      tab: "grades",
    },
    getClassObj: () => classroom,
    getLessonObj: (c, id) => c.lessons.find((l) => l.id === id),
    getSchool: () => ({ id: "s", name: "مدرسه" }),
    headerHtml: () => "",
    breadcrumbHtml: () => "",
    classroomTabsHtml: (_label, tabs) => tabs.map((t) => t.title).join("|"),
  });
  for (const file of [
    "src/domain/calendar.js",
    "src/domain/academic-year.js",
    "src/domain/session-slots.js",
    "src/legacy/ui/lesson.js",
  ])
    vm.runInContext(
      fs.readFileSync(path.join(__dirname, "..", file), "utf8"),
      context,
    );
  const input = (mode) => ({
    dataset: { sessionCalendar: mode, sessionId: "existing" },
    closest: () => (mode === "master" ? root : form),
  });
  return {
    c: context,
    root,
    form,
    input,
    target,
    chosenClass,
    classroom,
    lessons,
  };
}

test("ordinary Saturday course retains only its own dates and bells", () => {
  const { c, input } = fixture();
  assert.equal(
    c.sessionCalendarDateAllowed(input("lesson"), "2026-12-26"),
    true,
  );
  assert.equal(
    c.sessionCalendarDateAllowed(input("lesson"), "2026-12-28"),
    false,
  );
  assert.deepEqual(
    Array.from(
      c.EduSessionSlots.matchingPeriods(c.db, {
        schoolId: "s",
        classId: "c",
        lessonId: "computer",
        date: "2026-12-26",
      }),
    ),
    [0, 1, 2, 3],
  );
});

test("occupied-slot preview exposes the recorded owner even before selecting a supplemental destination", () => {
  const { c, classroom } = fixture();
  c.db.sessions.push({
    id: "record",
    schoolId: "s",
    classId: "c",
    lessonId: "computer",
    date: "2026-12-28",
    period: 0,
  });
  classroom.lessons[0].name = '<img src=x onerror="bad()">';
  const before = JSON.stringify(c.db),
    html = c.sessionSlotPreviewHtml("2026-12-28", 0);
  assert.match(html, /data-session="record"/);
  assert.match(html, /بازکردن ثبت قبلی/);
  assert.match(html, /&lt;img/);
  assert.doesNotMatch(html, /<img|data-mutating/);
  assert.equal(c.sessionSlotPreviewHtml("2026-12-28", 1), "");
  assert.equal(c.sessionSlotPreviewHtml("2026-12-29", 0), "");
  assert.equal(c.sessionSlotPreviewHtml("", 0), "");
  assert.equal(JSON.stringify(c.db), before);
});

test("the shared previous-session action rejects stale dates, bells and removed records without mutation", () => {
  const { c } = fixture(),
    opened = [],
    record = {
      id: "record",
      schoolId: "s",
      classId: "c",
      lessonId: "computer",
      date: "2026-12-28",
      period: 0,
    },
    form = {
      elements: { date: { value: record.date }, period: { value: "1" } },
    },
    host = {
      matches: () => false,
      querySelector: (selector) =>
        selector === ".session-create-form" ? form : null,
    },
    button = {
      isConnected: true,
      closest: () => host,
      dataset: { session: record.id, date: record.date, period: "0" },
    };
  c.db.sessions.push(record);
  c.openExistingSession = (id) => opened.push(id);
  c.getSessionById = (id) => c.db.sessions.find((session) => session.id === id);
  const before = JSON.stringify(c.db);
  c.openSessionSlotRecord(button);
  assert.deepEqual(opened, ["record"]);
  form.elements.period.value = "2";
  assert.throws(() => c.openSessionSlotRecord(button));
  form.elements.period.value = "1";
  form.elements.date.value = "2026-12-29";
  assert.throws(() => c.openSessionSlotRecord(button));
  form.elements.date.value = record.date;
  button.isConnected = false;
  assert.throws(() => c.openSessionSlotRecord(button));
  assert.equal(JSON.stringify(c.db), before);
  button.isConnected = true;
  c.db.sessions = [];
  assert.throws(() => c.openSessionSlotRecord(button));
  assert.deepEqual(opened, ["record"]);
});

test("Monday source calendar works before selecting destination and stays Monday for any actual course", () => {
  const { c, input, target } = fixture();
  for (const id of ["", "computer", "graphics"]) {
    target.value = id;
    assert.equal(
      c.sessionCalendarDateAllowed(input("master"), "2026-12-28"),
      true,
      id,
    );
    assert.equal(
      c.sessionCalendarDateAllowed(input("master"), "2026-12-26"),
      false,
      id,
    );
  }
});

test("source calendar still enforces exact source bell, class, school, parity and active day", () => {
  const { c, input, root, chosenClass } = fixture();
  root.dataset.sessionPeriod = "1";
  assert.equal(
    c.sessionCalendarDateAllowed(input("master"), "2026-12-28"),
    false,
  );
  root.dataset.sessionPeriod = "0";
  chosenClass.value = "other";
  assert.equal(
    c.sessionCalendarDateAllowed(input("master"), "2026-12-28"),
    false,
  );
  chosenClass.value = "c";
  root.dataset.sessionSourceSchool = "elsewhere";
  assert.equal(
    c.sessionCalendarDateAllowed(input("master"), "2026-12-28"),
    false,
  );
  root.dataset.sessionSourceSchool = "s";
  c.db.masterSchedule["2-0-even"] = {
    schoolId: "s",
    classId: "c",
    lessonId: "graphics",
  };
  assert.equal(
    c.sessionCalendarDateAllowed(input("master"), "2027-01-04"),
    false,
  );
  c.db.activeDays = [0];
  assert.equal(
    c.sessionCalendarDateAllowed(input("master"), "2026-12-28"),
    false,
  );
});

test("source history never expands ordinary destination create calendar", () => {
  const { c, input, form } = fixture();
  c.db.sessions.push({
    id: "existing",
    schoolId: "s",
    classId: "c",
    lessonId: "computer",
    scheduledLessonId: "skills",
    scheduledLessonName: "زمان مهارتی دلخواه",
    date: "2026-12-28",
    period: 0,
  });
  assert.equal(
    c.sessionCalendarDateAllowed(input("lesson"), "2026-12-28"),
    false,
  );
  assert.match(
    c.sessionScheduleSelection(
      { schoolId: "s", classId: "c", lessonId: "computer", date: "2026-12-28" },
      "",
      c.db.sessions,
    ).options,
    /زنگی تعریف نشده/,
  );
  form.dataset.sessionScheduledLesson = "skills";
  form.dataset.sessionLesson = "skills";
  delete c.db.masterSchedule["2-0-all"];
  assert.equal(
    c.sessionCalendarDateAllowed(input("lesson"), "2026-12-28"),
    true,
  );
  assert.equal(c.sessionCalendarDateAllowed(input("edit"), "2026-12-28"), true);
  assert.equal(
    c.sessionCalendarDateAllowed(input("edit"), "2026-12-26"),
    false,
  );
});

test("supplemental lesson page offers actual destinations and no grade tab or bulk cross-course deletion", () => {
  const { c, classroom, lessons } = fixture();
  const html = c.renderLesson();
  assert.equal(c.state.tab, "sessions");
  assert.doesNotMatch(html, /lessonGradesArea|ui-lesson:5/);
  assert.match(html, /data-session-scheduled-lesson="skills"/);
  const choices = html.match(
    /<select name="destinationLessonId"[^>]*>([\s\S]*?)<\/select>/,
  )[1];
  assert.match(choices, /value="computer"/);
  assert.match(choices, /value="graphics"/);
  assert.doesNotMatch(choices, /value="skills"/);
  const sessions = [
    {
      classId: "c",
      lessonId: "computer",
      scheduledLessonId: "skills",
      date: "2026-12-28",
      period: 0,
    },
    { classId: "c", lessonId: "computer", date: "2026-12-26", period: 0 },
  ];
  assert.equal(c.lessonSessionsFor(classroom, lessons[2], sessions).length, 1);
  assert.equal(c.lessonSessionsFor(classroom, lessons[0], sessions).length, 2);
});
