"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const source = (file) =>
  fs.readFileSync(path.join(__dirname, "..", file), "utf8");

function fixture() {
  const selected = { id: "selected", name: "SELECTED_HISTORICAL" },
    other = { id: "other", name: "OTHER_PRIVATE" },
    unknown = { id: "unknown", name: "UNKNOWN_HISTORICAL" },
    lesson = { id: "lesson", name: "LESSON", teacher: "TEACHER", poudmans: [] },
    cls = {
      id: "class",
      name: "CLASS",
      students: [other, unknown],
      archivedStudents: [{ ...selected, name: "SELECTED_CURRENT" }],
      lessons: [lesson],
    },
    school = { id: "school", name: "SCHOOL", classes: [cls] },
    session = {
      id: "session",
      schoolId: school.id,
      classId: cls.id,
      lessonId: lesson.id,
      date: "2026-10-31",
      period: 0,
      roster: [selected, other, unknown],
      attendance: { selected: "late:10", other: "absent" },
      scores: [],
    },
    c = vm.createContext({
      db: { schools: [school], sessions: [session] },
      document: { getElementById: () => null },
      getClassObj: () => cls,
      getLessonObj: () => lesson,
      findClassById: () => ({ school, classObj: cls }),
      sessionStudents: (cl, x) => x.roster || cl.students,
      sessionStudent: (cl, x, id) =>
        (x.roster || cl.students).find((st) => st.id === id),
      esc: String,
      faDate: String,
      todayISO: () => session.date,
      getPeriodName: () => "PERIOD",
    });
  vm.runInContext(source("src/domain/reporting/attendance.js"), c);
  vm.runInContext(source("src/legacy/reports/session-text.js"), c);
  return { c, session, cls, lesson };
}

test("schedule session list includes late students as present and uses the complete historical roster as denominator", () => {
  const f = fixture();
  f.session.attendance.other = "present";
  f.session.roster.push({ id: "absent", name: "ABSENT" });
  f.session.attendance.absent = "absent";
  let html = "";
  const recent = { innerHTML: "" },
    count = { textContent: "" },
    panel = { dataset: { sessionDay: "0", sessionPeriod: "0" } },
    history = {
      dataset: { historyClass: "class" },
      closest(selector) {
        assert.equal(selector, ".session-start-panel");
        return panel;
      },
      querySelector(selector) {
        if (selector === "header > span") return count;
        if (selector === ".session-setup-recent") return recent;
        assert.equal(selector, ".session-history-pager");
        return null;
      },
    };
  f.c.document.querySelector = (selector) => {
    assert.equal(selector, "#modalBody .session-setup-history");
    return history;
  };
  Object.assign(f.c, {
    DAYS: ["SATURDAY"],
    getMasterEntry: () => ({ classId: "class", lessonId: "lesson" }),
    getDayIdxFromDate: () => 0,
    toShamsi: String,
    showModal: (title, body) => (html = body),
  });
  vm.runInContext(source("src/core/icons.js"), f.c);
  vm.runInContext(source("src/legacy/schedule/timetable.js"), f.c);
  f.c.legacy_clickMasterCell(0, 0);
  assert.match(html, /<svg class="ui-icon"/);
  assert.equal(history.dataset.historyPage, "0");
  assert.equal(count.textContent, "۱ جلسه");
  assert.match(recent.innerHTML, /2\/4 حاضر/);
  assert.doesNotMatch(recent.innerHTML, /1\/3 حاضر/);
});

for (const late of ["late", "late:0", "late:10"]) {
  test(`copied session report includes ${late} in present and the separate lateness subset`, () => {
    const f = fixture();
    f.session.attendance.selected = late;
    f.session.attendance.other = "present";
    f.session.attendance.unknown = "leave";
    const before = JSON.stringify(f.c.db),
      text = f.c.generateSessionReportText(f.session, f.cls, f.lesson);
    assert.match(text, /حاضر \(2 نفر\): SELECTED_HISTORICAL، OTHER_PRIVATE/);
    assert.match(text, /تأخیر \(1 نفر\): SELECTED_HISTORICAL/);
    assert.match(text, /مرخصی \(1 نفر\): UNKNOWN_HISTORICAL/);
    assert.match(text, /غایب \(0 نفر\)/);
    assert.equal(JSON.stringify(f.c.db), before);
  });
}
