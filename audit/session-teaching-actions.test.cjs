"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");

const plain = (value) => JSON.parse(JSON.stringify(value));
function deferred() {
  let resolve;
  const promise = new Promise((accept) => {
    resolve = accept;
  });
  return { promise, resolve };
}

// Persistence deliberately models the existing save boundary: failure reloads
// the last durable database. These tests exercise commands, not that boundary.
function fixture(log) {
  const session = {
      id: "session",
      schoolId: "school",
      classId: "class",
      lessonId: "lesson",
      date: "2026-11-05",
      period: 0,
      attendance: { student: "present" },
      scores: [{ studentId: "student", type: "positive", value: 0.25 }],
      roster: [{ id: "student", name: "Synthetic student" }],
    },
    unrelated = {
      ...structuredClone(session),
      id: "unrelated",
      teachingLog: { topics: [], note: "Other session private note" },
    },
    writes = [],
    dom = {
      editable: true,
      token: 0,
      confirm: true,
      confirmations: [],
      locks: 0,
      refreshes: 0,
      remembers: 0,
    },
    persistence = { wait: null, error: null, commits: 0, durable: null },
    topics = {
      innerHTML: "original durable topics",
      contains: (node) =>
        topics.children.some((row) =>
          Object.values(row.nodes || {}).includes(node),
        ),
      children: [],
      visits: 0,
      querySelectorAll: () => {
        topics.visits++;
        return topics.children.filter((row) => row.dataset?.teachingTopicId);
      },
      querySelector: () =>
        topics.children.find(
          (row) => row.className === "session-teaching-empty",
        ) || null,
      insertBefore(row, position) {
        const previous = this.children.indexOf(row);
        if (previous !== -1) this.children.splice(previous, 1);
        const index = position
          ? this.children.indexOf(position)
          : this.children.length;
        this.children.splice(index, 0, row);
      },
      append(row) {
        this.children.push(row);
      },
    },
    feedback = { textContent: "", hidden: true };
  if (log !== undefined) session.teachingLog = structuredClone(log);
  function makeRow(topic) {
    const row = {
      dataset: { teachingTopicId: topic.id, done: String(topic.done) },
      remove() {
        topics.children.splice(topics.children.indexOf(row), 1);
      },
      nodes: {
        "[data-teaching-topic-toggle]": { checked: topic.done },
        "label span": { textContent: topic.title },
      },
      querySelector(selector) {
        return this.nodes[selector];
      },
    };
    for (const selector of [
      "[data-teaching-topic-edit]",
      "[data-teaching-topic-delete]",
    ]) {
      const attributes = new Map([
        [
          "aria-label",
          (selector.includes("edit") ? "ویرایش سرفصل: " : "حذف سرفصل: ") +
            topic.title,
        ],
      ]);
      row.nodes[selector] = {
        getAttribute: (key) => attributes.get(key),
        setAttribute: (key, value) => attributes.set(key, value),
      };
    }
    for (const [selector, name] of [
      ["[data-teaching-topic-toggle]", "teachingTopicToggle"],
      ["[data-teaching-topic-edit]", "teachingTopicEdit"],
      ["[data-teaching-topic-delete]", "teachingTopicDelete"],
    ])
      Object.assign(row.nodes[selector], {
        dataset: { [name]: topic.id },
        isConnected: true,
        closest: (target) =>
          target === ".session-teaching-topic" ? row : root,
        matches: (target) => target === selector,
        focus() {
          c.document.activeElement = this;
        },
      });
    return row;
  }
  topics.children = (log?.topics || []).map(makeRow);
  let root;
  function makeForm(kind, name, value) {
    const nodes = {
        "[data-teaching-topic-label]": { textContent: "New topic" },
        ".session-teaching-topic-submit": {
          dataset: {},
          classList: { toggle() {} },
          setAttribute() {},
        },
        '[data-workspace-action="teaching-topic-cancel"]': { hidden: true },
      },
      input = { name, type: name === "note" ? "textarea" : "text", value };
    input.focus = () => {
      c.document.activeElement = input;
    };
    return {
      dataset: {},
      elements: { [name]: input },
      classList: { contains: (label) => label === kind },
      closest: () => root,
      querySelector: (selector) => nodes[selector] || null,
      querySelectorAll: () => [input],
      pending: false,
    };
  }
  const topicForm = makeForm("session-teaching-topic-form", "title", ""),
    noteForm = makeForm("session-teaching-note-form", "note", log?.note || "");
  root = {
    dataset: { sessionId: "session" },
    isConnected: true,
    querySelector(selector) {
      const selected =
        /^\[(data-teaching-topic-(?:toggle|edit|delete))="([^"]*)"\]$/.exec(
          selector,
        );
      if (selected)
        return (
          topics.children
            .find((row) => row.dataset?.teachingTopicId === selected[2])
            ?.querySelector("[" + selected[1] + "]") || null
        );
      return (
        {
          ".session-teaching-topics": topics,
          ".session-teaching-topic-form": topicForm,
          ".session-teaching-note-form": noteForm,
          "[data-teaching-feedback]": feedback,
        }[selector] || null
      );
    },
    querySelectorAll: () => [topicForm, noteForm],
  };
  dom.accessRoot = root;
  const c = vm.createContext({
    workspace: { id: "first", closed: false },
    db: { settings: {}, schools: [], sessions: [session, unrelated] },
    connection: {},
    installationToken: "installation",
    currentSessionId: "session",
    periodLoading: false,
    resetBusy: false,
    connectionRetired: false,
    busy: 0,
    document: {
      activeElement: null,
      body: {},
      querySelectorAll: () => [topicForm, noteForm],
      createElement(tag) {
        if (tag === "template")
          return {
            content: {},
            set innerHTML(html) {
              this.content.firstElementChild = makeRow({
                id: /data-teaching-topic-id="([^"]*)"/.exec(html)[1],
                title: /<span dir="auto">([\s\S]*?)<\/span>/.exec(html)[1],
                done: html.includes('data-done="true"'),
              });
            },
          };
        const row = {
          remove() {
            topics.children.splice(topics.children.indexOf(row), 1);
          },
        };
        return row;
      },
    },
    currentSessionEditAccess: () => ({ root: dom.accessRoot }),
    assertSessionEditable(id) {
      if (
        !dom.editable ||
        c.workspace.closed ||
        id !== "session" ||
        c.periodLoading ||
        c.resetBusy ||
        c.connectionRetired
      )
        throw Error("Session is read-only");
      return dom.token;
    },
    isSessionEditable: (id, token) =>
      id === "session" &&
      dom.editable &&
      !c.workspace.closed &&
      (token === undefined || token === dom.token),
    getSessionById: (id) => c.db.sessions.find((item) => item.id === id),
    uid: (() => {
      let next = 0;
      return () => "new-topic-" + ++next;
    })(),
    esc: (value) =>
      String(value).replace(/[&<>"']/g, (character) => {
        return {
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        }[character];
      }),
    EduIcons: { html: () => "<svg></svg>" },
    confirm: (message) => {
      dom.confirmations.push(message);
      return dom.confirm;
    },
    recordEditorState: (form) =>
      JSON.stringify(
        Object.values(form.elements).map((input) => [input.name, input.value]),
      ),
    rememberRecordEditor(form) {
      form.dataset.savedState = c.recordEditorState(form);
      dom.remembers++;
    },
    beginRecordEditorSave(form) {
      assert.equal(form.pending, false);
      form.pending = true;
      dom.locks++;
      return () => {
        form.pending = false;
        dom.locks--;
      };
    },
    syncControlLocks: () => dom.refreshes++,
    async saveDBV24(scope) {
      writes.push(plain(scope));
      c.busy++;
      try {
        if (persistence.wait) await persistence.wait;
        if (persistence.error) {
          c.db = structuredClone(persistence.durable);
          throw persistence.error;
        }
        persistence.durable = structuredClone(c.db);
        persistence.commits++;
      } finally {
        c.busy--;
      }
    },
  });
  for (const filename of [
    "domain/data-boundary.js",
    "domain/teaching-log.js",
    "workspace/sessions/actions.js",
    "workspace/sessions/teaching.js",
  ])
    vm.runInContext(
      fs.readFileSync(path.join(__dirname, "../src", filename), "utf8"),
      c,
    );
  c.rememberRecordEditor(topicForm);
  c.rememberRecordEditor(noteForm);
  persistence.durable = structuredClone(c.db);
  return {
    c,
    session,
    unrelated,
    writes,
    dom,
    root,
    topics,
    feedback,
    topicForm,
    noteForm,
    persistence,
    control(dataset, checked = false) {
      const topic = c.EduTeachingLog.read(
          c.getSessionById("session"),
        ).topics.find((item) => item.id === dataset.teachingTopicToggle),
        renderedTopic = { dataset: { done: String(topic?.done ?? false) } };
      return {
        dataset,
        checked,
        isConnected: true,
        closest: (selector) =>
          selector === ".session-teaching-topic" ? renderedTopic : root,
      };
    },
    log: () => plain(c.getSessionById("session").teachingLog),
    run: (control, action) => c.runSessionTeachingAction(control, action),
  };
}

const oneTopic = () => ({
  topics: [{ id: "topic", title: "IP addressing", done: false }],
  note: "",
});

test("rendering topics and checking draft state never creates stored teaching data", () => {
  const f = fixture(undefined),
    before = JSON.stringify(f.c.db);
  assert.match(
    f.c.sessionTeachingTopicsHtml(f.session),
    /session-teaching-empty/,
  );
  for (const form of [f.topicForm, f.noteForm])
    assert.equal(form.dataset.savedState, f.c.recordEditorState(form));
  f.noteForm.elements.note.value = "Draft only";
  assert.notEqual(
    f.noteForm.dataset.savedState,
    f.c.recordEditorState(f.noteForm),
  );
  assert.equal(Object.hasOwn(f.session, "teachingLog"), false);
  assert.equal(JSON.stringify(f.c.db), before);
  assert.equal(f.writes.length, 0);
});

for (const [label, change] of [
  ["read-only session", (f) => (f.dom.editable = false)],
  ["closed term", (f) => (f.c.workspace.closed = true)],
  ["disconnected root", (f) => (f.root.isConnected = false)],
  ["foreign root", (f) => (f.dom.accessRoot = {})],
  ["root for another session", (f) => (f.root.dataset.sessionId = "other")],
  ["switched current session", (f) => (f.c.currentSessionId = "other")],
  ["missing session", (f) => (f.c.db.sessions = [])],
  ["pending save", (f) => (f.c.busy = 1)],
  ["period loading", (f) => (f.c.periodLoading = true)],
  ["reset in progress", (f) => (f.c.resetBusy = true)],
  ["retired connection", (f) => (f.c.connectionRetired = true)],
])
  test(`all teaching mutations reject ${label} before any write`, async () => {
    for (const action of ["add", "note", "toggle", "remove"]) {
      const f = fixture(oneTopic());
      f.topicForm.elements.title.value = "New topic";
      f.noteForm.elements.note.value = "New private note";
      const control = f.control(
        {
          teachingTopicToggle: "topic",
          teachingTopicDelete: "topic",
        },
        true,
      );
      change(f);
      const before = JSON.stringify(f.c.db),
        invoke = {
          add: () => f.c.saveTeachingTopic(f.topicForm),
          note: () => f.c.saveTeachingNote(f.noteForm),
          toggle: () => f.c.toggleTeachingTopic(control),
          remove: () => f.c.deleteTeachingTopic(control),
        }[action];
      await assert.rejects(invoke());
      assert.equal(JSON.stringify(f.c.db), before);
      assert.equal(f.writes.length, 0);
      assert.equal(f.dom.confirmations.length, 0);
      assert.equal(f.dom.locks, 0);
      if (action === "toggle") assert.equal(control.checked, false);
    }
  });

for (const done of [false, true])
  for (const reason of ["busy", "read-only"])
    test(`rejected ${reason} toggle restores the rendered ${done ? "completed" : "unfinished"} checkbox`, async () => {
      const log = oneTopic();
      log.topics[0].done = done;
      const f = fixture(log),
        before = JSON.stringify(f.c.db),
        control = f.control({ teachingTopicToggle: "topic" }, !done);
      if (reason === "busy") f.c.busy = 1;
      else f.dom.editable = false;
      assert.equal(
        await f.run(control, () => f.c.toggleTeachingTopic(control)),
        false,
      );
      assert.equal(control.checked, done);
      assert.equal(JSON.stringify(f.c.db), before);
      assert.equal(f.topics.innerHTML, "original durable topics");
      assert.equal(f.writes.length, 0);
      assert.equal(f.persistence.commits, 0);
      assert.equal(f.feedback.hidden, false);
    });

for (const [label, change] of [
  ["revoked lease", (f) => f.dom.token++],
  ["workspace switch", (f) => (f.c.workspace.id = "second")],
  ["connection replacement", (f) => (f.c.connection = {})],
  ["installation replacement", (f) => (f.c.installationToken = "other")],
  ["database replacement", (f) => (f.c.db = structuredClone(f.c.db))],
  [
    "session object replacement",
    (f) => (f.c.db.sessions[0] = structuredClone(f.session)),
  ],
])
  test(`captured teaching editor rejects ${label} before mutation`, async () => {
    const f = fixture(oneTopic()),
      editor = f.c.currentTeachingEditor(f.noteForm);
    change(f);
    const before = JSON.stringify(f.c.db);
    await assert.rejects(
      f.c.commitSessionTeaching(editor, { type: "note", value: "Stale write" }),
    );
    assert.equal(JSON.stringify(f.c.db), before);
    assert.equal(f.writes.length, 0);
  });

test("teaching CRUD persists only the selected session without touching student evidence", async () => {
  const f = fixture(undefined),
    original = plain(f.session),
    otherBefore = plain(f.unrelated);
  f.topicForm.elements.title.value = "  IP addressing  ";
  assert.equal(await f.c.saveTeachingTopic(f.topicForm), true);
  assert.deepEqual(f.log(), {
    topics: [{ id: "new-topic-1", title: "IP addressing", done: false }],
    note: "",
  });
  assert.equal(f.topicForm.elements.title.value, "");
  for (const form of [f.topicForm, f.noteForm])
    assert.equal(form.dataset.savedState, f.c.recordEditorState(form));
  assert.equal(
    f.c.editTeachingTopic(f.control({ teachingTopicEdit: "new-topic-1" })),
    true,
  );
  f.topicForm.elements.title.value = "Subnetting";
  await f.c.saveTeachingTopic(f.topicForm);
  await f.c.toggleTeachingTopic(
    f.control({ teachingTopicToggle: "new-topic-1" }, true),
  );
  f.noteForm.elements.note.value = "Covered IPv4; review masks next lesson.";
  await f.c.saveTeachingNote(f.noteForm);
  assert.equal(f.log().topics[0].done, true);
  assert.equal(f.log().topics[0].title, "Subnetting");
  for (const form of [f.topicForm, f.noteForm])
    assert.equal(form.dataset.savedState, f.c.recordEditorState(form));
  await f.c.deleteTeachingTopic(
    f.control({ teachingTopicDelete: "new-topic-1" }),
  );
  assert.deepEqual(f.log(), {
    topics: [],
    note: "Covered IPv4; review masks next lesson.",
  });
  assert.deepEqual(plain(f.unrelated), otherBefore);
  const studentEvidence = plain(f.session);
  delete studentEvidence.teachingLog;
  delete original.teachingLog;
  assert.deepEqual(studentEvidence, original);
  assert.equal(f.writes.length, 5);
  assert.ok(f.writes.every((scope) => scope.sessionId === "session"));
  assert.ok(
    f.writes.every((scope) =>
      Object.keys(scope).every((key) => ["sessionId", "action"].includes(key)),
    ),
  );
  assert.equal(f.persistence.commits, 5);
  assert.equal(f.dom.locks, 0);
});

for (const [label, fail] of [
  ["success", false],
  ["write failure", true],
])
  test(`completion checkbox remains durable while waiting and after ${label}`, async () => {
    const f = fixture(oneTopic()),
      gate = deferred(),
      control = f.control({ teachingTopicToggle: "topic" }, true);
    f.persistence.wait = gate.promise;
    if (fail) f.persistence.error = Error("Injected quota failure");
    const result = f.run(control, () => f.c.toggleTeachingTopic(control));
    assert.equal(control.checked, false);
    assert.equal(f.topics.innerHTML, "original durable topics");
    assert.equal(f.persistence.commits, 0);
    gate.resolve();
    assert.equal(await result, !fail);
    if (fail) {
      assert.equal(control.checked, false);
      assert.equal(f.topics.innerHTML, "original durable topics");
      assert.equal(f.log().topics[0].done, false);
      assert.equal(f.feedback.hidden, false);
      assert.match(f.feedback.textContent, /Injected quota failure/);
    } else {
      assert.equal(f.log().topics[0].done, true);
      assert.equal(
        f.topics.children[0].querySelector("[data-teaching-topic-toggle]")
          .checked,
        true,
      );
      assert.equal(f.feedback.hidden, true);
    }
  });

for (const kind of ["topic", "note"])
  test(`failed ${kind} save preserves submitted text, dirty draft and unlocks controls`, async () => {
    const f = fixture(oneTopic()),
      form = kind === "topic" ? f.topicForm : f.noteForm,
      input = kind === "topic" ? form.elements.title : form.elements.note,
      savedState = form.dataset.savedState;
    input.value = "Important unsaved teaching evidence";
    f.persistence.error = Error("Injected storage failure");
    const remembers = f.dom.remembers;
    assert.equal(
      await f.run(form, () =>
        kind === "topic"
          ? f.c.saveTeachingTopic(form)
          : f.c.saveTeachingNote(form),
      ),
      false,
    );
    assert.equal(input.value, "Important unsaved teaching evidence");
    assert.equal(form.dataset.savedState, savedState);
    assert.equal(f.dom.remembers, remembers);
    assert.notEqual(form.dataset.savedState, f.c.recordEditorState(form));
    assert.equal(form.pending, false);
    assert.equal(f.dom.locks, 0);
    assert.equal(f.persistence.commits, 0);
    assert.equal(f.topics.innerHTML, "original durable topics");
  });

for (const kind of ["topic", "note"])
  test(`${kind} text typed while a save is pending remains unsaved after commit`, async () => {
    const f = fixture(undefined),
      form = kind === "topic" ? f.topicForm : f.noteForm,
      input = kind === "topic" ? form.elements.title : form.elements.note,
      gate = deferred();
    input.value = "Submitted evidence";
    const submitted = f.c.recordEditorState(form);
    f.persistence.wait = gate.promise;
    const result =
      kind === "topic"
        ? f.c.saveTeachingTopic(form)
        : f.c.saveTeachingNote(form);
    assert.equal(form.pending, true);
    input.value = "New evidence typed during pending write";
    gate.resolve();
    assert.equal(await result, true);
    assert.equal(input.value, "New evidence typed during pending write");
    assert.equal(form.dataset.savedState, submitted);
    assert.notEqual(form.dataset.savedState, f.c.recordEditorState(form));
    assert.equal(
      kind === "topic" ? f.log().topics[0].title : f.log().note,
      "Submitted evidence",
    );
    assert.equal(form.pending, false);
  });

for (const [label, log, invoke] of [
  [
    "last note",
    { topics: [], note: "Existing note" },
    (f) => {
      f.noteForm.elements.note.value = "";
      return f.c.saveTeachingNote(f.noteForm);
    },
  ],
  [
    "last topic",
    oneTopic(),
    (f) => f.c.deleteTeachingTopic(f.control({ teachingTopicDelete: "topic" })),
  ],
])
  test(`clearing the ${label} removes the optional field instead of storing an empty plan`, async () => {
    const f = fixture(log);
    assert.equal(await invoke(f), true);
    assert.equal(Object.hasOwn(f.session, "teachingLog"), false);
    assert.equal(
      Object.hasOwn(f.persistence.durable.sessions[0], "teachingLog"),
      false,
    );
    assert.equal(f.writes.length, 1);
  });

for (const [label, fill] of [
  ["blank title", (f) => (f.topicForm.elements.title.value = " \n ")],
  ["long title", (f) => (f.topicForm.elements.title.value = "A".repeat(501))],
  [
    "long Unicode title",
    (f) => (f.topicForm.elements.title.value = "😀".repeat(501)),
  ],
  ["long note", (f) => (f.noteForm.elements.note.value = "A".repeat(10001))],
  [
    "long Unicode note",
    (f) => (f.noteForm.elements.note.value = "😀".repeat(10001)),
  ],
  [
    "full topic capacity",
    (f) => {
      f.session.teachingLog.topics = Array.from(
        { length: 100 },
        (_, index) => ({
          id: "topic-" + index,
          title: "Topic " + index,
          done: false,
        }),
      );
      f.topicForm.elements.title.value = "Excess topic";
    },
  ],
])
  test(`${label} is rejected before mutation, reset or persistence`, async () => {
    const f = fixture(oneTopic());
    fill(f);
    const before = JSON.stringify(f.c.db),
      remembers = f.dom.remembers;
    await assert.rejects(
      label.includes("note")
        ? f.c.saveTeachingNote(f.noteForm)
        : f.c.saveTeachingTopic(f.topicForm),
    );
    assert.equal(JSON.stringify(f.c.db), before);
    assert.equal(f.writes.length, 0);
    assert.equal(f.dom.remembers, remembers);
    assert.equal(f.dom.locks, 0);
  });

test("exact Unicode title and note limits are accepted without truncation", async () => {
  const f = fixture(undefined);
  f.topicForm.elements.title.value = "😀".repeat(500);
  await f.c.saveTeachingTopic(f.topicForm);
  f.noteForm.elements.note.value = "😀".repeat(10000);
  await f.c.saveTeachingNote(f.noteForm);
  assert.equal([...f.log().topics[0].title].length, 500);
  assert.equal([...f.log().note].length, 10000);
  assert.equal(f.writes.length, 2);
});

test("declining topic deletion or discarding an edit preserves drafts and database", async () => {
  const f = fixture(oneTopic()),
    before = JSON.stringify(f.c.db);
  f.dom.confirm = false;
  f.topicForm.elements.title.value = "Keep this draft";
  assert.equal(
    f.c.editTeachingTopic(f.control({ teachingTopicEdit: "topic" })),
    false,
  );
  assert.equal(f.c.cancelTeachingTopic(f.topicForm), false);
  assert.equal(
    await f.c.deleteTeachingTopic(f.control({ teachingTopicDelete: "topic" })),
    false,
  );
  assert.equal(f.topicForm.elements.title.value, "Keep this draft");
  assert.equal(JSON.stringify(f.c.db), before);
  assert.equal(f.writes.length, 0);
});

test("a committed old dialog never resets or refreshes a replacement session window", async () => {
  const f = fixture(undefined),
    gate = deferred();
  f.topicForm.elements.title.value = "Submitted topic";
  f.persistence.wait = gate.promise;
  const result = f.c.saveTeachingTopic(f.topicForm),
    remembers = f.dom.remembers;
  f.c.currentSessionId = "unrelated";
  f.root.isConnected = false;
  gate.resolve();
  assert.equal(await result, true);
  assert.equal(f.topicForm.elements.title.value, "Submitted topic");
  assert.equal(f.dom.remembers, remembers);
  assert.equal(f.topics.innerHTML, "original durable topics");
  assert.equal(f.dom.refreshes, 0);
  assert.equal(f.persistence.commits, 1);
  assert.equal(f.dom.locks, 0);
});

const twoTopics = () => ({
  topics: [
    { id: "topic", title: "First topic", done: false },
    { id: "second", title: "Second topic", done: true },
  ],
  note: "",
});

test("saving a note never traverses or replaces teaching rows or their controls", async () => {
  const f = fixture(twoTopics()),
    rows = [...f.topics.children],
    nodes = rows.map((row) => ({ ...row.nodes })),
    focused = rows[1].querySelector("[data-teaching-topic-edit]");
  f.c.document.activeElement = focused;
  f.noteForm.elements.note.value = "New private note";
  await f.c.saveTeachingNote(f.noteForm);
  assert.equal(f.topics.visits, 0);
  for (const [index, row] of rows.entries()) {
    assert.equal(f.topics.children[index], row);
    for (const [selector, node] of Object.entries(nodes[index]))
      assert.equal(row.querySelector(selector), node);
  }
  assert.equal(f.c.document.activeElement, focused);
});

test("toggling completion patches the durable checkbox in place and retains every sibling control", async () => {
  const f = fixture(twoTopics()),
    rows = [...f.topics.children],
    control = rows[0].querySelector("[data-teaching-topic-toggle]"),
    sibling = rows[1].querySelector("[data-teaching-topic-toggle]"),
    gate = deferred();
  f.c.document.activeElement = control;
  control.checked = true;
  f.persistence.wait = gate.promise;
  const saving = f.c.toggleTeachingTopic(control);
  assert.equal(control.checked, false);
  gate.resolve();
  await saving;
  assert.equal(f.topics.children[0], rows[0]);
  assert.equal(f.topics.children[1], rows[1]);
  assert.equal(rows[0].querySelector("[data-teaching-topic-toggle]"), control);
  assert.equal(rows[1].querySelector("[data-teaching-topic-toggle]"), sibling);
  assert.equal(control.checked, true);
  assert.equal(rows[0].dataset.done, "true");
  assert.equal(f.c.document.activeElement, control);
});

test("renaming a topic patches only its text and accessible labels without replacing controls", async () => {
  const f = fixture(twoTopics()),
    row = f.topics.children[0],
    nodes = { ...row.nodes },
    sibling = f.topics.children[1];
  f.c.editTeachingTopic(row.querySelector("[data-teaching-topic-edit]"));
  f.topicForm.elements.title.value = '<New & "safe" title>';
  await f.c.saveTeachingTopic(f.topicForm);
  assert.equal(f.topics.children[0], row);
  assert.equal(f.topics.children[1], sibling);
  for (const [selector, node] of Object.entries(nodes))
    assert.equal(row.querySelector(selector), node);
  assert.equal(nodes["label span"].textContent, '<New & "safe" title>');
  assert.equal(
    nodes["[data-teaching-topic-edit]"].getAttribute("aria-label"),
    'ویرایش سرفصل: <New & "safe" title>',
  );
  assert.equal(
    nodes["[data-teaching-topic-delete]"].getAttribute("aria-label"),
    'حذف سرفصل: <New & "safe" title>',
  );
});

test("adding and removing keyed topics retains surviving rows and shows one empty state", async () => {
  const f = fixture(twoTopics()),
    first = f.topics.children[0],
    second = f.topics.children[1];
  f.topicForm.elements.title.value = "Third topic";
  await f.c.saveTeachingTopic(f.topicForm);
  const third = f.topics.children[2];
  assert.equal(f.topics.children[0], first);
  assert.equal(f.topics.children[1], second);
  assert.equal(third.dataset.teachingTopicId, "new-topic-1");
  await f.c.deleteTeachingTopic(
    second.querySelector("[data-teaching-topic-delete]"),
  );
  assert.equal(f.topics.children.length, 2);
  assert.equal(f.topics.children[0], first);
  assert.equal(f.topics.children[1], third);
  await f.c.deleteTeachingTopic(
    first.querySelector("[data-teaching-topic-delete]"),
  );
  await f.c.deleteTeachingTopic(
    third.querySelector("[data-teaching-topic-delete]"),
  );
  assert.equal(f.topics.children.length, 1);
  const empty = f.topics.children[0];
  assert.equal(empty.className, "session-teaching-empty");
  f.c.refreshSessionTeachingTopics(f.root, f.session);
  assert.equal(f.topics.children[0], empty);
  assert.equal(f.topics.children.length, 1);
});

test("a failed rename leaves the original row, text and controls intact", async () => {
  const f = fixture(twoTopics()),
    row = f.topics.children[0],
    nodes = { ...row.nodes };
  f.c.editTeachingTopic(row.querySelector("[data-teaching-topic-edit]"));
  f.topicForm.elements.title.value = "Uncommitted rename";
  f.persistence.error = Error("Synthetic write failure");
  await assert.rejects(
    f.c.saveTeachingTopic(f.topicForm),
    /Synthetic write failure/,
  );
  assert.equal(f.topics.children[0], row);
  for (const [selector, node] of Object.entries(nodes))
    assert.equal(row.querySelector(selector), node);
  assert.equal(nodes["label span"].textContent, "First topic");
  assert.equal(f.topics.visits, 0);
});
