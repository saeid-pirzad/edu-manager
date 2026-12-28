"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");

// Real dialog/dirty guards, edit leases and activity commands with a small DOM.
// Only markup parsing, unrelated attendance rendering and persistence are stubbed.
function fixture() {
  let c, root;
  const session = {
      id: "session",
      schoolId: "school",
      classId: "class",
      lessonId: "lesson",
      date: "2026-12-28",
      period: 0,
      attendance: {},
      scores: [
        {
          studentId: "student",
          type: "classGrade",
          value: 17,
          note: "Saved activity",
        },
      ],
      roster: [{ id: "student", name: "Synthetic student" }],
    },
    other = { ...structuredClone(session), id: "other" },
    lesson = { name: "Lesson", gradeMode: "kardanesh" },
    classroom = { name: "Class", students: session.roster },
    ui = { hidden: true, confirmations: 0, discard: false, writes: 0 },
    modal = {
      classList: {
        contains: () => ui.hidden,
        add: () => {
          ui.hidden = true;
        },
        remove: () => {
          ui.hidden = false;
        },
      },
      setAttribute() {},
      querySelector: () => ({ focus() {} }),
    },
    body = {
      isConnected: true,
      scrollTop: 0,
      set innerHTML(html) {
        if (root) {
          root.isConnected = false;
          root.form.isConnected = false;
        }
        root = makeRoot(
          /data-session-id="([^"]*)"/.exec(html)?.[1] || "other-dialog",
        );
      },
    };
  function makeRoot(id) {
    const form = {
        dataset: {},
        isConnected: true,
        elements: {},
        matches: () => false,
        querySelectorAll: () => Object.values(form.elements),
        querySelector: () => null,
        scrollIntoView() {},
        closest: () => result,
        contains: (node) => Object.values(form.elements).includes(node),
      },
      edit = { dataset: { session: id, index: "0" }, closest: () => result },
      result = {
        isConnected: true,
        dataset: { sessionId: id },
        form,
        edit,
        contains: (node) => node === form || form.contains(node),
        querySelectorAll: () => [],
        querySelector(selector) {
          if (selector === ".session-entry-form") return form;
          if (
            selector.startsWith(
              '[data-workspace-action="session-activity-edit"]',
            )
          )
            return edit;
          if (selector === ".session-context")
            return { insertAdjacentHTML() {} };
          if (selector.includes("data-session-tab"))
            return {
              dataset: { sessionTab: "activity" },
              getAttribute: () => "true",
            };
          return null;
        },
      };
    for (const [name, value] of Object.entries({
      studentId: "",
      type: "classGrade",
      value: "",
      note: "",
    })) {
      form[name] = form.elements[name] = {
        name,
        type: "text",
        value,
        focus() {},
        select() {},
        matches: () => true,
      };
    }
    form.studentId.options = [
      { value: "" },
      { value: "student" },
      { value: "next" },
    ];
    form.studentId.selectedIndex = 1;
    return result;
  }
  c = vm.createContext({
    workspace: { id: "workspace" },
    connection: {},
    installationToken: "install",
    db: { settings: { academicYear: "1405-1406" }, sessions: [session, other] },
    currentSessionId: null,
    busy: 0,
    periodLoading: false,
    resetBusy: false,
    connectionRetired: false,
    document: {
      addEventListener() {},
      body: { classList: { toggle() {} } },
      activeElement: null,
      querySelector(selector) {
        if (selector.includes("aria-busy"))
          return !ui.hidden &&
            root?.form.dataset.sessionActivitySaving === "true"
            ? root.form
            : null;
        if (selector.includes(".session-entry-form")) return root?.form;
        if (selector.includes("data-session-tab"))
          return root?.querySelector(selector);
        if (selector.includes(".session-attendance-search"))
          return { value: "" };
        return root;
      },
      querySelectorAll: () => (ui.hidden || !root ? [] : [root.form]),
      getElementById: (id) =>
        id === "modal" ? modal : id === "modalBody" ? body : {},
    },
    getSessionById: (id) => c.db.sessions.find((item) => item.id === id),
    getClassObj: () => classroom,
    findClass: () => classroom,
    getLessonObj: () => lesson,
    getSchool: () => ({ name: "School" }),
    getDayIdxFromDate: () => 0,
    DAYS: ["Monday"],
    faDate: String,
    toShamsi: String,
    sessionScheduleSelection: () => ({ options: "", summary: "" }),
    EduAcademicYear: {
      range: () => ({ start: "2026-09-23", end: "2027-09-22" }),
      contains: () => true,
    },
    getSortedStudents: () => [],
    sessionStudents: () => [],
    sessionRoster: () => session.roster,
    EduIcons: { html: () => "<svg></svg>" },
    esc: String,
    TYPE_LABELS: { classGrade: "Class grade", positive: "Positive" },
    parseGrade: (text) => ({ ok: true, value: Number(text) }),
    confirm() {
      ui.confirmations++;
      return ui.discard;
    },
    assertEntityWritable() {},
    setControlLock() {},
    lockControls() {},
    syncControlLocks() {},
    setTimeout() {},
    requestAnimationFrame() {},
    initShamsiPickers() {},
    closeShamsiCalendar() {},
    render() {},
    captureSessionTeachingDrafts: () => [],
    mountSessionTeachingPanel() {},
    restoreSessionTeachingDrafts() {},
    async saveDBV24() {
      ui.writes++;
      await ui.save?.();
    },
  });
  for (const file of [
    "ui/dialogs.js",
    "legacy/sessions/dialog.js",
    "legacy/sessions/view-refresh.js",
    "workspace/sessions/actions.js",
    "workspace/sessions/edit-access.js",
  ])
    vm.runInContext(
      fs.readFileSync(path.join(__dirname, "../src", file), "utf8"),
      c,
    );
  c.showModal = c.legacy_showModal;
  c.old = { openSessionModal: c.legacy_openSessionModal };
  c.EduV24 = {
    releaseSessionEditAccess: c.releaseSessionEditAccess,
    hasSuspendedSessionActivityDraft: c.hasSuspendedSessionActivityDraft,
  };
  c.showSessionPanel = () => {};
  c.refreshSessionAttendanceProgress = () => {};
  c.filterSessionAttendance = () => {};
  c.sessionActivityRecordsHtml = () => "";
  c.bindSessionActivityRecords = () => {};
  c.prepareSessionActivityRecords = () => {};
  c.refreshSessionActivityRecords = () => {};
  c.sessionActivityControlMatches = () => true;
  c.captureSessionControlFocus = () => () => {};
  c.openNewSessionDialogV24(session);
  const form = () => root.form,
    draft = () => {
      form().studentId.value = "student";
      form().value.value = "18";
      form().note.value = "Unsaved add activity";
    };
  return {
    c,
    ui,
    session,
    other,
    form,
    draft,
    root: () => root,
    save: () =>
      c.addSessionScoreV24({ preventDefault() {}, target: form() }, "session"),
  };
}

test("an unsaved added activity prompts on close and replacement and stays intact when declined", () => {
  const f = fixture();
  assert.equal(f.c.hasRecordEditorChanges(), false);
  f.draft();
  assert.equal(f.c.hasRecordEditorChanges(), true);
  f.c.closeModal();
  assert.equal(f.ui.hidden, false);
  assert.equal(f.c.openSessionModalV24(f.other), false);
  assert.equal(f.ui.confirmations, 2);
  assert.equal(f.form().note.value, "Unsaved add activity");
  assert.equal(f.c.currentSessionId, "session");
  f.ui.discard = true;
  f.c.closeModal();
  assert.equal(f.ui.hidden, true);
  f.c.openSessionModalV24(f.session);
  assert.equal(f.form().note.value, "");
  assert.equal(f.c.hasRecordEditorChanges(), false);
});

test("same-session metadata refresh retains an add draft and its original dirty baseline", () => {
  const f = fixture();
  const baseline = f.form().dataset.savedState,
    previous = f.form();
  f.draft();
  f.form().type.value = "positive";
  f.form().value.value = "";
  f.c.openSessionModalV24(f.session);
  assert.notEqual(f.form(), previous);
  assert.equal(f.ui.confirmations, 0);
  assert.equal(f.form().note.value, "Unsaved add activity");
  assert.equal(
    f.form().value.value,
    "",
    "a deliberately cleared count stays blank",
  );
  assert.equal(f.form().dataset.savedState, baseline);
  assert.equal(f.c.hasRecordEditorChanges(), true);
});

for (const context of ["connection", "workspace", "installation", "database"]) {
  test(`a replaced ${context} cannot bypass activity discard protection or carry its draft`, () => {
    const f = fixture();
    f.draft();
    if (context === "connection") f.c.connection = {};
    if (context === "workspace") f.c.workspace = { id: "other-workspace" };
    if (context === "installation") f.c.installationToken = "other-install";
    if (context === "database") f.c.db = structuredClone(f.c.db);
    const selected = f.c.db.sessions[0];
    assert.equal(f.c.openSessionModalV24(selected), false);
    assert.equal(f.ui.confirmations, 1);
    assert.equal(f.form().note.value, "Unsaved add activity");
    f.ui.discard = true;
    f.c.openSessionModalV24(selected);
    assert.equal(f.form().note.value, "");
    assert.equal(f.c.hasRecordEditorChanges(), false);
  });
}

test("editing and cancelling an existing activity retains a suspended add draft and its dirty state", () => {
  const f = fixture();
  f.draft();
  f.form().type.value = "positive";
  f.form().value.value = "";
  const baseline = f.form().dataset.savedState;
  f.c.editSessionScoreV24(f.root().edit);
  assert.equal(f.form().note.value, "Saved activity");
  assert.equal(f.c.recordEditorState(f.form()), f.form().dataset.savedState);
  assert.equal(
    f.c.hasRecordEditorChanges(),
    true,
    "the hidden add draft still needs protection",
  );
  f.c.closeModal();
  assert.equal(f.ui.hidden, false);
  f.c.openSessionModalV24(f.session);
  assert.equal(f.c.cancelSessionScoreEditV24(f.form()), true);
  assert.equal(f.form().note.value, "Unsaved add activity");
  assert.equal(f.form().value.value, "");
  assert.equal(f.form().dataset.savedState, baseline);
  assert.equal(f.c.hasRecordEditorChanges(), true);
});

test("saving an edited activity restores the suspended add draft without marking it saved", async () => {
  const f = fixture();
  f.draft();
  f.c.editSessionScoreV24(f.root().edit);
  f.form().note.value = "Edited activity";
  await f.save();
  assert.equal(f.session.scores[0].note, "Edited activity");
  assert.equal(f.form().note.value, "Unsaved add activity");
  assert.equal(f.form().dataset.activityMode, "add");
  assert.equal(f.c.hasRecordEditorChanges(), true);
});

test("pending activity save blocks close and replacement until its original form completes", async () => {
  const f = fixture();
  f.draft();
  let complete;
  f.ui.save = () =>
    new Promise((resolve) => {
      complete = resolve;
    });
  const original = f.form(),
    saving = f.save();
  assert.equal(original.dataset.sessionActivitySaving, "true");
  f.c.closeModal();
  assert.equal(f.c.openSessionModalV24(f.session), false);
  assert.equal(f.c.openSessionModalV24(f.other), false);
  assert.equal(f.form(), original);
  assert.equal(f.ui.hidden, false);
  assert.equal(f.ui.confirmations, 0);
  complete();
  await saving;
  assert.equal(original.dataset.sessionActivitySaving, undefined);
  assert.equal(original.note.value, "");
  assert.equal(f.c.hasRecordEditorChanges(), false);
});

test("new input typed while an added activity saves remains dirty and untouched", async () => {
  const f = fixture();
  f.draft();
  f.ui.save = async () => {
    f.form().note.value = "New unsaved activity";
  };
  await f.save();
  assert.equal(f.session.scores.at(-1).note, "Unsaved add activity");
  assert.equal(f.form().note.value, "New unsaved activity");
  assert.equal(f.c.hasRecordEditorChanges(), true);
});

test("new edit input during a save compares against the newly committed baseline", async () => {
  const f = fixture();
  f.c.editSessionScoreV24(f.root().edit);
  f.form().note.value = "Committed edit";
  f.ui.save = async () => {
    f.form().note.value = "Saved activity";
  };
  await f.save();
  assert.equal(f.session.scores[0].note, "Committed edit");
  assert.equal(f.form().note.value, "Saved activity");
  assert.equal(
    f.c.hasRecordEditorChanges(),
    true,
    "reverting during save differs from the commit",
  );
  f.c.openSessionModalV24(f.session);
  assert.equal(f.c.hasRecordEditorChanges(), true);
  f.form().note.value = "Committed edit";
  assert.equal(f.c.hasRecordEditorChanges(), false);
});

test("failed activity persistence retains the form, original baseline and a reusable save gate", async () => {
  const f = fixture();
  f.draft();
  const original = f.form(),
    baseline = original.dataset.savedState;
  f.ui.save = async () => {
    throw Error("Synthetic write failure");
  };
  await assert.rejects(f.save(), /Synthetic write failure/);
  assert.equal(f.form(), original);
  assert.equal(original.note.value, "Unsaved add activity");
  assert.equal(original.dataset.savedState, baseline);
  assert.equal(original.dataset.sessionActivitySaving, undefined);
  assert.equal(f.c.hasRecordEditorChanges(), true);
  f.ui.save = null;
  await f.save();
  assert.equal(f.c.hasRecordEditorChanges(), false);
});

test("late activity save after connection replacement cannot clear or rebaseline the form", async () => {
  const f = fixture();
  f.draft();
  const baseline = f.form().dataset.savedState;
  f.ui.save = async () => {
    f.c.connection = {};
  };
  await f.save();
  assert.equal(f.form().note.value, "Unsaved add activity");
  assert.equal(f.form().dataset.savedState, baseline);
  assert.equal(f.c.hasRecordEditorChanges(), true);
});
