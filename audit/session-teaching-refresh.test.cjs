"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");

// Use the real modal dirty/pending guards, workspace forwarding, edit lease and
// teaching draft capture/restore. Only the legacy markup builder is synthetic.
function fixture() {
  let c, root;
  const session = {
      id: "session",
      schoolId: "school",
      classId: "class",
      lessonId: "lesson",
      teachingLog: {
        topics: [{ id: "topic", title: "Saved topic", done: false }],
        note: "Saved note",
      },
    },
    other = { ...structuredClone(session), id: "other" },
    ui = { hidden: true, confirmations: 0, pending: false, foreign: null },
    button = { isConnected: true, setAttribute() {} },
    modal = {
      classList: {
        contains: () => ui.hidden,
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
      querySelector: () => null,
      set innerHTML(id) {
        if (root) root.isConnected = false;
        root = makeRoot(id);
      },
    };
  function makeForm(field, value) {
    const input = { name: field, type: "text", value },
      attributes = new Map(),
      nodes = new Map([
        [
          ".session-teaching-topic-submit",
          {
            dataset: {},
            classList: { toggle() {} },
            setAttribute: (name, value) => attributes.set(name, value),
            getAttribute: (name) => attributes.get(name) ?? null,
          },
        ],
      ]),
      form = {
        dataset: {},
        elements: { [field]: input },
        querySelectorAll: () => [input],
        querySelector: (selector) => {
          if (!nodes.has(selector))
            nodes.set(selector, { textContent: "", hidden: true });
          return nodes.get(selector);
        },
      };
    form.dataset.savedState = c.recordEditorState(form);
    return form;
  }
  function makeRoot(id) {
    const selected = c.db.sessions.find((item) => item.id === id),
      forms = [
        makeForm("title", ""),
        makeForm("note", selected.teachingLog.note),
      ],
      result = {
        isConnected: true,
        dataset: { sessionId: id },
        forms,
        contains: (node) => node === button || forms.includes(node),
        querySelector(selector) {
          if (selector === ".session-teaching-topic-form") return forms[0];
          if (selector === ".session-teaching-note-form") return forms[1];
          if (selector === ".session-context")
            return { insertAdjacentHTML() {} };
          if (selector.includes("data-session-tab"))
            return { dataset: { sessionTab: "teaching" } };
          return null;
        },
        querySelectorAll: () => [],
      };
    return result;
  }
  c = vm.createContext({
    workspace: { id: "first", closed: false },
    db: { sessions: [session, other], settings: {} },
    connection: {},
    installationToken: "installation",
    currentSessionId: null,
    busy: 0,
    document: {
      addEventListener() {},
      body: { classList: { toggle() {} } },
      querySelector: (selector) =>
        selector.includes("aria-busy") ? (ui.pending ? {} : null) : root,
      querySelectorAll: () => [
        ...(ui.hidden ? [] : root?.forms || []),
        ...(ui.foreign ? [ui.foreign] : []),
      ],
      getElementById: (id) =>
        id === "modal" ? modal : id === "modalBody" ? body : {},
    },
    setTimeout() {},
    initShamsiPickers() {},
    confirm() {
      ui.confirmations++;
      return false;
    },
    assertEntityWritable() {},
    esc: String,
    EduIcons: { html: () => "<svg></svg>" },
    lockControls() {},
    syncControlLocks() {},
    getSessionById: (id) => c.db.sessions.find((item) => item.id === id),
    old: {
      openSessionModal(selected, options) {
        c.currentSessionId = selected.id;
        ui.beforeModal?.();
        const result = c.showModalV24("Session", selected.id, options);
        ui.afterModal?.();
        return result;
      },
    },
  });
  for (const file of [
    "ui/dialogs.js",
    "workspace/ui/install.js",
    "workspace/grading/edit-access.js",
    "workspace/sessions/teaching.js",
    "workspace/sessions/edit-access.js",
  ])
    vm.runInContext(
      fs.readFileSync(path.join(__dirname, "../src", file), "utf8"),
      c,
    );
  c.old.showModal = c.legacy_showModal;
  c.mountSessionTeachingPanel = () => {};
  c.openSessionModalV24(session);
  const draft = () => {
    root.forms[0].dataset.topicId = "topic";
    root.forms[0].elements.title.value = "Unsubmitted renamed topic";
    root.forms[1].elements.note.value = "Unsubmitted private note";
  };
  return { c, ui, session, other, draft, root: () => root };
}

test("same-session metadata refresh retains both dirty teaching drafts and their original baselines without a discard prompt", () => {
  const f = fixture();
  f.draft();
  const original = f.root(),
    baselines = original.forms.map((form) => form.dataset.savedState),
    before = JSON.stringify(f.c.db);
  assert.equal(f.c.hasRecordEditorChanges(), true);
  assert.equal(f.c.openSessionModalV24(f.session), true);
  assert.notEqual(f.root(), original);
  assert.equal(f.ui.confirmations, 0);
  assert.equal(
    f.root().forms[0].elements.title.value,
    "Unsubmitted renamed topic",
  );
  const restoredTopic = f.root().forms[0],
    submit = restoredTopic.querySelector(".session-teaching-topic-submit");
  assert.equal(restoredTopic.dataset.topicId, "topic");
  assert.equal(submit.getAttribute("aria-label"), "ذخیره سرفصل");
  assert.equal(submit.dataset.uiVariant, "solid");
  assert.equal(
    restoredTopic.querySelector(
      '[data-workspace-action="teaching-topic-cancel"]',
    ).hidden,
    false,
  );
  assert.equal(
    f.root().forms[1].elements.note.value,
    "Unsubmitted private note",
  );
  assert.deepEqual(
    f.root().forms.map((form) => form.dataset.savedState),
    baselines,
  );
  assert.equal(f.c.hasRecordEditorChanges(), true);
  assert.equal(JSON.stringify(f.c.db), before);
});

test("a same-session refresh still refuses a pending teaching save and leaves the original drafts untouched", () => {
  const f = fixture();
  f.draft();
  const original = f.root();
  f.ui.pending = true;
  assert.equal(f.c.openSessionModalV24(f.session), false);
  assert.equal(f.root(), original);
  assert.equal(
    f.root().forms[1].elements.note.value,
    "Unsubmitted private note",
  );
  assert.equal(f.ui.confirmations, 0);
  assert.equal(f.c.hasRecordEditorChanges(), true);
});

test("preserving teaching drafts never exempts a different dirty record editor", () => {
  const f = fixture();
  f.draft();
  const original = f.root();
  f.ui.foreign = {
    dataset: { savedState: "old" },
    querySelectorAll: () => [{ name: "other", value: "Unsaved other form" }],
  };
  assert.equal(f.c.openSessionModalV24(f.session), false);
  assert.equal(f.root(), original);
  assert.equal(f.ui.confirmations, 1);
  assert.equal(f.c.hasRecordEditorChanges(), true);
});

for (const [label, change] of [
  [
    "workspace switch",
    (f) => {
      f.c.workspace.id = "second";
    },
  ],
  [
    "connection replacement",
    (f) => {
      f.c.connection = {};
    },
  ],
  [
    "installation replacement",
    (f) => {
      f.c.installationToken = "other";
    },
  ],
  [
    "database replacement",
    (f) => {
      f.c.db = structuredClone(f.c.db);
    },
  ],
  [
    "session replacement",
    (f) => {
      f.c.db.sessions[0] = structuredClone(f.session);
    },
  ],
  [
    "detached source root",
    (f) => {
      f.root().isConnected = false;
    },
  ],
  [
    "released edit lease",
    (f) => {
      f.c.releaseSessionEditAccess();
    },
  ],
])
  test(`teaching preservation cannot bypass the discard guard after ${label}`, () => {
    const f = fixture();
    f.draft();
    const original = f.root();
    f.ui.beforeModal = () => change(f);
    assert.equal(f.c.openSessionModalV24(f.session), false);
    assert.equal(f.root(), original);
    assert.equal(f.ui.confirmations, 1);
    assert.equal(
      f.root().forms[0].elements.title.value,
      "Unsubmitted renamed topic",
    );
  });

test("opening another session retains the ordinary discard confirmation", () => {
  const f = fixture();
  f.draft();
  const original = f.root();
  assert.equal(f.c.openSessionModalV24(f.other), false);
  assert.equal(f.root(), original);
  assert.equal(f.ui.confirmations, 1);
  assert.equal(f.c.currentSessionId, f.session.id);
});

test("a bank replacement after markup renders cannot receive the former teaching draft", () => {
  const f = fixture();
  f.draft();
  f.ui.afterModal = () => {
    f.c.installationToken = "replacement";
  };
  assert.equal(f.c.openSessionModalV24(f.session), true);
  assert.equal(f.root().forms[0].elements.title.value, "");
  assert.equal(f.root().forms[1].elements.note.value, "Saved note");
});
