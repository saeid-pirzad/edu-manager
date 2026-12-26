"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
function compactState(html, scope) {
  const row = [...html.matchAll(/<button[^>]*>/g)]
    .map((match) => match[0])
    .find((tag) => tag.includes('data-scope="' + scope + '"'));
  assert.ok(row, "Missing compact status row for " + scope);
  const open = row;
  assert.ok(open);
  assert.match(open, /data-workspace-action="backups"/);
  assert.ok(open.includes('data-backup-scope="' + scope + '"'));
  return row.match(/data-state="([^"]+)"/)[1];
}
function compactPermission(dialog, scope) {
  const html = typeof dialog === "string" ? dialog : dialog?.innerHTML || "",
    button = [...html.matchAll(/<button[^>]*>/g)]
      .map((match) => match[0])
      .find(
        (tag) =>
          tag.includes('class="file-access-permission"') &&
          tag.includes('data-scope="' + scope + '"'),
      );
  if (button) assert.match(button, /type="button"/);
  return {
    disabled:
      !button || dialog?.open === false || /\sdisabled(?:\s|>|=)/.test(button),
    html: button,
  };
}
function fileDialog(f) {
  return f.context.document.getElementById("fileAccessDialog");
}
function fileStatusElements(f) {
  const welcome = {
      innerHTML: "",
      querySelector: () => null,
      dataset: {},
      isConnected: true,
    },
    errors = {
      get innerHTML() {
        return fileDialog(f)?.open ? fileDialog(f).innerHTML : "";
      },
      get hidden() {
        return !fileDialog(f)?.open;
      },
    },
    status = { innerHTML: "", hidden: true },
    homeContext = {
      append(element) {
        element.parentElement = homeContext;
      },
    },
    app = {
      querySelector: (selector) =>
        selector === ".schools-welcome .schools-period-context"
          ? homeContext
          : null,
    },
    workspaceBar = {},
    elements = {
      app,
      welcomeFileSummary: welcome,
      singleFileStatus: status,
    };
  welcome.parentElement = homeContext;
  let shows = 0,
    closes = 0;
  f.context.document = {
    getElementById: (id) => elements[id] || null,
    querySelector: (selector) =>
      selector === "#app .workspace-bar" ? workspaceBar : null,
    body: {
      append(element) {
        element.isConnected = true;
        elements[element.id] = element;
      },
    },
    createElement(tag) {
      assert.equal(
        tag,
        "dialog",
        "Only the independent native access dialog may be created",
      );
      const dialog = {
        open: false,
        innerHTML: "",
        dataset: {},
        attributes: {},
        events: {},
        setAttribute(name, value) {
          this.attributes[name] = value;
        },
        addEventListener(name, fn) {
          this.events[name] = fn;
        },
        showModal() {
          this.open = true;
          shows++;
        },
        close() {
          this.open = false;
          closes++;
        },
        remove() {
          this.isConnected = false;
          delete elements[this.id];
        },
        querySelector(selector) {
          if (selector === "button:focus") return null;
          const buttons = [...this.innerHTML.matchAll(/<button[^>]*>/g)].map(
            ([html]) => ({
              html,
              disabled: /\sdisabled(?:\s|>|=)/.test(html),
              dataset: {
                scope: html.match(/data-scope="([^"]+)"/)?.[1],
                fileAccessAction: html.match(
                  /data-file-access-action="([^"]+)"/,
                )?.[1],
              },
              focus() {},
            }),
          );
          if (selector === ".file-access-permission:enabled")
            return (
              buttons.find(
                (button) =>
                  button.html.includes('class="file-access-permission"') &&
                  !button.disabled,
              ) || null
            );
          if (selector === "button:enabled")
            return buttons.find((button) => !button.disabled) || null;
          return null;
        },
      };
      return dialog;
    },
  };
  return {
    welcome,
    errors,
    status,
    elements,
    get shows() {
      return shows;
    },
    get closes() {
      return closes;
    },
  };
}
function fileAccessFixture() {
  const f = fixture(),
    ui = fileStatusElements(f),
    bank = {
      connected: true,
      name: "Classyar-QuestionBank.json",
      state: "permission",
      message: "bank permission required",
    };
  vm.runInContext(
    `singleFile = { handle: { name: "Classyar-Classroom.json", requestPermission() { throw Error("No automatic permission request"); } } };
     singleFilePermissionNeeded = true;
     singleFileMessage = "school permission required";`,
    f.context,
  );
  f.context.EduQuestionBankFileBackup = {
    service: {
      state: () => bank,
      supported: () => true,
      saveNow() {
        throw Error("No automatic bank write");
      },
    },
  };
  return { f, ui, bank };
}
test("connected-file status preserves the background banner until the session closes", () => {
  const { f, ui, bank } = fileAccessFixture();
  f.context.paintWelcomeStorageStatus();
  const before = ui.welcome.innerHTML;
  const query = f.context.document.querySelector;
  let editing = true;
  f.context.document.querySelector = (selector) =>
    selector === "#modal:not(.hidden) #modalBody .session-workspace"
      ? editing
        ? {}
        : null
      : query(selector);
  bank.state = "active";
  bank.savedAt = "2026-12-26T10:00:00Z";
  f.context.paintWelcomeStorageStatus();
  assert.equal(ui.welcome.innerHTML, before);
  editing = false;
  f.context.paintWelcomeStorageStatus();
  assert.equal(compactState(ui.welcome.innerHTML, "bank"), "active");
  assertNoFileOperations(f);
});

function clickFileAccess(f, scope, action = "permission") {
  const button = {
    disabled: false,
    dataset: { scope, fileAccessAction: action },
  };
  return f.context.handleFileAccessAction({
    target: {
      closest(selector) {
        assert.equal(selector, "button[data-file-access-action]");
        return button;
      },
    },
    preventDefault() {},
    stopPropagation() {},
  });
}
function assertNoFileOperations(f) {
  assert.equal(f.writes, 0);
  assert.equal(f.snapshots, 0);
  assert.equal(f.sourceReads, 0);
  assert.equal(f.pickerCalls.length, 0);
  assert.equal(f.getStored(), null);
}
function nextFileAccessTurn() {
  return new Promise((resolve) => setImmediate(resolve));
}

test("the access gate only blocks configured supported files with an actual attention state", () => {
  const f = fixture();
  for (const scope of ["school", "bank"])
    for (const name of ["", "connected.json"])
      for (const supported of [false, true])
        for (const needsAttention of [false, true])
          for (const state of [
            "inactive",
            "active",
            "busy",
            "permission",
            "paused",
            "error",
            "unsupported",
            "unknown",
          ]) {
            const file = Object.freeze({
              scope,
              name,
              supported,
              needsAttention,
              state,
            });
            assert.equal(
              f.context.fileNeedsAccess(file),
              Boolean(name) &&
                supported &&
                ["permission", "paused", "error"].includes(state) &&
                (scope === "bank" || needsAttention),
              JSON.stringify(file),
            );
          }
  assertNoFileOperations(f);
});

test("painting the independent native access dialog preserves the editor and never requests or writes either file", () => {
  const { f, ui } = fileAccessFixture(),
    editor = {
      innerHTML: '<input value="unsaved lesson">',
      classList: { contains: () => false },
    };
  ui.elements.modal = editor;
  f.context.closeModal = f.context.openModal = () => {
    throw Error("Painting must not replace or close the existing editor");
  };
  f.context.paintWelcomeStorageStatus();
  const dialog = fileDialog(f);
  assert.equal(dialog.open, true);
  assert.equal(ui.shows, 1);
  assert.equal(dialog.attributes["aria-labelledby"], "fileAccessTitle");
  assert.equal(dialog.attributes["aria-describedby"], "fileAccessDescription");
  assert.equal(dialog.attributes["aria-modal"], "true");
  assert.equal(dialog.tabIndex, -1);
  assert.equal(ui.elements.modal, editor);
  assert.equal(editor.innerHTML, '<input value="unsaved lesson">');
  assert.equal(compactPermission(dialog, "school").disabled, false);
  assert.equal(compactPermission(dialog, "bank").disabled, false);
  assert.match(ui.welcome.innerHTML, /welcome-storage-indicator/);
  assert.doesNotMatch(
    ui.welcome.innerHTML,
    /file-access-|QuestionBank\.json|Classroom\.json/,
  );
  let prevented = 0,
    stopped = 0;
  dialog.events.cancel({
    preventDefault() {
      prevented++;
    },
  });
  dialog.events.keydown({
    key: "Escape",
    preventDefault() {
      prevented++;
    },
    stopPropagation() {
      stopped++;
    },
  });
  dialog.events.keydown({
    key: "Tab",
    preventDefault() {
      throw Error("Normal dialog keyboard navigation must remain available");
    },
    stopPropagation() {
      stopped++;
    },
  });
  assert.equal(prevented, 2);
  assert.equal(stopped, 2);
  assert.equal(dialog.events.click, f.context.handleFileAccessAction);
  f.context.paintWelcomeStorageStatus();
  assert.equal(
    ui.shows,
    1,
    "Repainting must not repeatedly show a native modal",
  );
  assert.equal(editor.innerHTML, '<input value="unsaved lesson">');
  assertNoFileOperations(f);
});

test("browser dismissal rechecks unresolved access but cannot reopen a successful, settings or retired dialog", () => {
  for (const reason of ["unresolved", "success", "settings", "reset"]) {
    const { f, ui, bank } = fileAccessFixture();
    f.context.paintWelcomeStorageStatus();
    const dialog = fileDialog(f);
    if (reason === "success") {
      vm.runInContext(
        'singleFilePermissionNeeded = false; singleFileNoticeSaved = true; singleFile.savedAt = "2026-12-06T10:00:00Z";',
        f.context,
      );
      bank.state = "active";
      bank.savedAt = "2026-12-06T10:00:00Z";
    } else if (reason === "settings") f.context.state.view = "backups";
    else if (reason === "reset") f.context.resetFileAccessGate();
    dialog.open = false;
    dialog.events.close();
    assert.equal(dialog.open, reason === "unresolved", reason);
    assert.equal(ui.shows, reason === "unresolved" ? 2 : 1, reason);
    if (reason === "reset") assert.equal(fileDialog(f), null);
    assertNoFileOperations(f);
  }
});

test("the native access gate never opens before authenticated workspace readiness or for backup settings", () => {
  for (const flag of [
    "ready",
    "fileMode",
    "blocked",
    "resetBusy",
    "connectionRetired",
    "periodLoading",
    "fullRestoreBusy",
    "locked",
    "shell",
    "backups",
  ]) {
    const { f, ui } = fileAccessFixture();
    if (flag === "ready") f.context.ready = false;
    else if (flag === "locked") {
      f.context.db.settings.password = "password enabled";
      f.context.isAuthenticated = false;
    } else if (flag === "shell") f.context.document.querySelector = () => null;
    else if (flag === "backups") f.context.state.view = "backups";
    else f.context[flag] = true;
    f.context.paintWelcomeStorageStatus();
    assert.equal(fileDialog(f)?.open || false, false, flag);
    assert.equal(ui.shows, 0, flag);
    assertNoFileOperations(f);
  }
  for (const unsupported of [false, true]) {
    const { f, ui, bank } = fileAccessFixture();
    if (unsupported) {
      f.context.window.showSaveFilePicker = undefined;
      f.context.EduQuestionBankFileBackup.service.supported = () => false;
    } else {
      vm.runInContext(
        "singleFile = null; singleFilePermissionNeeded = false;",
        f.context,
      );
      bank.connected = false;
    }
    f.context.paintWelcomeStorageStatus();
    assert.equal(fileDialog(f)?.open || false, false);
    assert.equal(ui.shows, 0);
    assertNoFileOperations(f);
  }
});

test("each connected file requires its own direct click and a pending request blocks duplicate actions", async () => {
  const { f, ui, bank } = fileAccessFixture(),
    schoolPending = deferredFileAction(),
    bankPending = deferredFileAction(),
    calls = [];
  let directClick = false;
  f.context.resumeSingleFile = () => {
    assert.equal(
      directClick,
      true,
      "School approval must start in the direct gesture",
    );
    calls.push("school");
    return schoolPending.promise;
  };
  f.context.renewQuestionBankFilePermission = () => {
    assert.equal(
      directClick,
      true,
      "Bank approval must start in its own gesture",
    );
    calls.push("bank");
    return bankPending.promise;
  };
  f.context.paintWelcomeStorageStatus();
  assert.deepEqual(calls, []);
  directClick = true;
  clickFileAccess(f, "school");
  directClick = false;
  assert.deepEqual(calls, ["school"]);
  assert.equal(vm.runInContext("fileAccessBusy", f.context), true);
  for (const scope of ["school", "bank"])
    assert.equal(compactPermission(fileDialog(f), scope).disabled, true);
  clickFileAccess(f, "school");
  clickFileAccess(f, "bank");
  assert.deepEqual(calls, ["school"]);
  vm.runInContext(
    'singleFilePermissionNeeded = false; singleFileNoticeSaved = true; singleFile.savedAt = "2026-12-06T10:00:00Z";',
    f.context,
  );
  schoolPending.resolve(true);
  await nextFileAccessTurn();
  assert.equal(
    fileDialog(f).open,
    true,
    "The second file still needs its separate approval",
  );
  assert.equal(vm.runInContext("fileAccessBusy", f.context), false);
  assert.equal(compactPermission(fileDialog(f), "school").disabled, true);
  assert.equal(compactPermission(fileDialog(f), "bank").disabled, false);
  directClick = true;
  clickFileAccess(f, "bank");
  directClick = false;
  assert.deepEqual(calls, ["school", "bank"]);
  bank.state = "active";
  bank.savedAt = "2026-12-06T10:01:00Z";
  bankPending.resolve(true);
  await nextFileAccessTurn();
  assert.equal(fileDialog(f).open, false);
  assert.equal(ui.shows, 1);
  assert.equal(compactState(ui.welcome.innerHTML, "school"), "active");
  assert.equal(compactState(ui.welcome.innerHTML, "bank"), "active");
  assertNoFileOperations(f);
});

test("unknown access actions cannot invoke permission operations or navigate", () => {
  const { f } = fileAccessFixture();
  let calls = 0;
  f.context.resumeSingleFile =
    f.context.renewQuestionBankFilePermission =
    f.context.openBackups =
      () => calls++;
  f.context.paintWelcomeStorageStatus();
  for (const action of ["", "delete", "save", "permission-other"])
    for (const scope of ["school", "bank"]) clickFileAccess(f, scope, action);
  assert.equal(calls, 0);
  assert.equal(vm.runInContext("fileAccessBusy", f.context), false);
  assertNoFileOperations(f);
});

test("a conflict-triggered control lock removes the native gate so recovery controls are not masked", () => {
  const { f, ui } = fileAccessFixture();
  f.context.workspace = {};
  f.context.document.querySelectorAll = () => [];
  f.context.syncSessionEditNotice =
    f.context.syncGradeEditAccess =
    f.context.syncShamsiDisabledInputs =
      () => {};
  vm.runInContext(
    fs.readFileSync(
      path.join(__dirname, "../src/workspace/ui/locks-render.js"),
      "utf8",
    ),
    f.context,
  );
  f.context.paintWelcomeStorageStatus();
  const dialog = fileDialog(f),
    generation = vm.runInContext("fileAccessGeneration", f.context);
  assert.equal(dialog.open, true);
  f.context.blocked = true;
  f.context.syncControlLocks();
  assert.equal(fileDialog(f), null);
  assert.equal(dialog.isConnected, false);
  assert.ok(vm.runInContext("fileAccessGeneration", f.context) > generation);
  dialog.events.close();
  assert.equal(fileDialog(f), null);
  assert.equal(ui.shows, 1);
  assertNoFileOperations(f);
});

for (const scope of ["school", "bank"])
  for (const accepted of [false, true])
    test(`recovery settings during a pending ${scope} permission ${accepted ? "invalidate the old request after confirmation" : "preserve it when cancellation is declined"}`, async () => {
      const { f, ui } = fileAccessFixture(),
        pending = deferredFileAction(),
        navigation = deferredFileAction();
      let isCurrent,
        prompts = 0,
        navigations = 0;
      const request = (options) => {
        isCurrent = options.isCurrent;
        return pending.promise;
      };
      f.context.resumeSingleFile = f.context.renewQuestionBankFilePermission =
        request;
      f.context.confirm = () => {
        prompts++;
        return accepted;
      };
      f.context.openBackups = async (options) => {
        assert.equal(options.tab, scope);
        navigations++;
        await navigation.promise;
        f.context.state.view = "backups";
        ui.elements.backupHub = {};
      };
      f.context.paintWelcomeStorageStatus();
      clickFileAccess(f, scope);
      assert.equal(isCurrent(), true);
      const generation = vm.runInContext("fileAccessGeneration", f.context);
      const settings = [...fileDialog(f).innerHTML.matchAll(/<button[^>]*>/g)]
        .map(([tag]) => tag)
        .filter((tag) => tag.includes('data-file-access-action="settings"'));
      assert.ok(settings.length > 0);
      assert.ok(
        settings.every((tag) => !/\sdisabled(?:\s|>|=)/.test(tag)),
        "Recovery settings must stay reachable while a permission waits",
      );
      clickFileAccess(f, scope, "settings");
      await nextFileAccessTurn();
      assert.equal(prompts, 1);
      assert.equal(navigations, accepted ? 1 : 0);
      assert.equal(isCurrent(), !accepted);
      assert.equal(vm.runInContext("fileAccessBusy", f.context), !accepted);
      assert.equal(
        vm.runInContext("fileAccessGeneration", f.context),
        generation + Number(accepted),
      );
      if (accepted) {
        assert.equal(vm.runInContext("fileAccessNavigating", f.context), true);
        const dialogHtml = fileDialog(f).innerHTML,
          welcomeHtml = ui.welcome.innerHTML;
        assert.ok(
          [...dialogHtml.matchAll(/<button[^>]*>/g)].every(([tag]) =>
            /\sdisabled(?:\s|>|=)/.test(tag),
          ),
          "Only active navigation disables recovery controls",
        );
        pending.resolve(true);
        await nextFileAccessTurn();
        assert.equal(vm.runInContext("fileAccessNavigating", f.context), true);
        assert.equal(
          fileDialog(f).innerHTML,
          dialogHtml,
          "A retired permission must not repaint the newer operation",
        );
        assert.equal(ui.welcome.innerHTML, welcomeHtml);
        assert.equal(vm.runInContext("fileAccessError", f.context), "");
        navigation.resolve();
        await nextFileAccessTurn();
        assert.equal(f.context.state.view, "backups");
        assert.equal(fileDialog(f).open, false);
      } else {
        assert.equal(fileDialog(f).open, true);
        assert.equal(vm.runInContext("fileAccessNavigating", f.context), false);
        assert.equal(f.context.state.view, "schools");
        pending.resolve(true);
        await nextFileAccessTurn();
        assert.equal(vm.runInContext("fileAccessBusy", f.context), false);
      }
      assertNoFileOperations(f);
    });

test("a stale access button cannot request permission after its current file no longer requires approval", () => {
  for (const change of [
    "disconnected",
    "active",
    "suspended",
    "unsupported",
    "missing request method",
  ]) {
    const { f, bank } = fileAccessFixture();
    let calls = 0;
    f.context.renewQuestionBankFilePermission = () => {
      calls++;
    };
    if (change === "disconnected") bank.connected = false;
    else if (change === "active") {
      bank.state = "active";
      bank.savedAt = "2026-12-06T10:00:00Z";
    } else if (change === "suspended") bank.state = "paused";
    else if (change === "unsupported")
      f.context.EduQuestionBankFileBackup.service.supported = () => false;
    else {
      vm.runInContext(
        "singleFile.handle.requestPermission = undefined;",
        f.context,
      );
      f.context.resumeSingleFile = () => {
        calls++;
      };
    }
    clickFileAccess(f, change === "missing request method" ? "school" : "bank");
    assert.equal(calls, 0, change);
    assert.equal(vm.runInContext("fileAccessBusy", f.context), false);
    assertNoFileOperations(f);
  }
});

for (const outcome of ["resolved", "rejected"])
  test(`reset invalidates a ${outcome} pending permission result without reopening the gate`, async () => {
    const { f, ui } = fileAccessFixture(),
      pending = deferredFileAction();
    f.context.resumeSingleFile = () => pending.promise;
    f.context.paintWelcomeStorageStatus();
    clickFileAccess(f, "school");
    assert.equal(vm.runInContext("fileAccessBusy", f.context), true);
    f.context.resetFileAccessGate();
    assert.equal(fileDialog(f), null);
    if (outcome === "resolved") pending.resolve(true);
    else pending.reject(Error("obsolete <permission> response"));
    await nextFileAccessTurn();
    assert.equal(fileDialog(f), null);
    assert.equal(ui.shows, 1);
    assert.equal(vm.runInContext("fileAccessBusy", f.context), false);
    assert.equal(vm.runInContext("fileAccessError", f.context), "");
    assertNoFileOperations(f);
  });

test("a failed explicit access request stays recoverable and escapes its error without changing stored data", async () => {
  const { f } = fileAccessFixture(),
    pending = deferredFileAction();
  f.context.resumeSingleFile = () => pending.promise;
  f.context.paintWelcomeStorageStatus();
  clickFileAccess(f, "school");
  pending.reject(Error("permission <img src=x> failed"));
  await nextFileAccessTurn();
  assert.equal(fileDialog(f).open, true);
  assert.equal(vm.runInContext("fileAccessBusy", f.context), false);
  assert.match(fileDialog(f).innerHTML, /permission &lt;img src=x&gt; failed/);
  assert.doesNotMatch(fileDialog(f).innerHTML, /<img/);
  assert.equal(compactPermission(fileDialog(f), "school").disabled, false);
  assert.match(fileDialog(f).innerHTML, /data-file-access-action="settings"/);
  assertNoFileOperations(f);
});

test("backup settings preserve a declined editor discard and open the correct tab after explicit acceptance", async () => {
  const { f, ui } = fileAccessFixture(),
    calls = [];
  let hidden = false,
    acceptDiscard = false;
  const editor = {
    innerHTML: "unsaved editor fields",
    classList: { contains: () => hidden },
  };
  ui.elements.modal = editor;
  f.context.closeModal = () => {
    hidden = acceptDiscard;
  };
  f.context.openBackups = async (options) => {
    calls.push(options.tab);
    f.context.state.view = "backups";
    ui.elements.backupHub = {};
  };
  f.context.paintWelcomeStorageStatus();
  await f.context.openFileAccessSettings("bank");
  assert.deepEqual(calls, []);
  assert.equal(editor.innerHTML, "unsaved editor fields");
  assert.equal(fileDialog(f).open, true);
  assert.equal(vm.runInContext("fileAccessNavigating", f.context), false);
  acceptDiscard = true;
  await f.context.openFileAccessSettings("bank");
  assert.deepEqual(calls, ["bank"]);
  assert.equal(f.context.state.view, "backups");
  assert.equal(fileDialog(f).open, false);
  f.context.paintFileAccessGate();
  assert.equal(
    fileDialog(f).open,
    false,
    "Backup recovery controls must remain reachable",
  );
  assertNoFileOperations(f);
});

test("backup settings explicitly confirm leaving a dirty question-bank form rather than replacing its confirmation", async () => {
  const { f } = fileAccessFixture(),
    calls = [];
  let acceptDiscard = false,
    confirmations = 0,
    draft = "unsaved question";
  f.context.confirm = (message) => {
    assert.match(message, /بانک سؤال/);
    confirmations++;
    return acceptDiscard;
  };
  f.context.EduQuestionBankUI = {
    isMounted: () => true,
    requestLeave(action, options) {
      assert.equal(typeof options.confirmDiscard, "function");
      if (options.confirmDiscard()) {
        draft = "";
        action();
      }
    },
  };
  f.context.openBackups = async (options) => {
    calls.push(options.tab);
  };
  f.context.paintWelcomeStorageStatus();
  await f.context.openFileAccessSettings("school");
  assert.equal(draft, "unsaved question");
  assert.deepEqual(calls, []);
  assert.equal(fileDialog(f).open, true);
  acceptDiscard = true;
  await f.context.openFileAccessSettings("school");
  assert.equal(draft, "");
  assert.deepEqual(calls, ["school"]);
  assert.equal(confirmations, 2);
  assertNoFileOperations(f);
});

test("a backup navigation which does not mount its destination restores the previous route and keeps the gate usable", async () => {
  const { f } = fileAccessFixture();
  f.context.openBackups = async () => {
    f.context.state.view = "backups";
  };
  f.context.paintWelcomeStorageStatus();
  await f.context.openFileAccessSettings("bank");
  assert.equal(f.context.state.view, "schools");
  assert.equal(fileDialog(f).open, true);
  assert.equal(vm.runInContext("fileAccessNavigating", f.context), false);
  assert.equal(compactPermission(fileDialog(f), "bank").disabled, false);
  assertNoFileOperations(f);
});

test("an already-open question-bank confirmation finishes before the native gate and reset cancels deferred observers", () => {
  const { f, ui } = fileAccessFixture(),
    query = f.context.document.querySelector;
  let confirmation = true,
    observations = 0,
    disconnects = 0;
  const observers = [];
  f.context.document.querySelector = (selector) =>
    selector === ".qb-confirm,.qb-backup-confirm"
      ? confirmation
        ? { draft: "keep" }
        : null
      : query(selector);
  f.context.MutationObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target, options) {
      assert.equal(target, ui.elements.app);
      assert.equal(options.childList, true);
      assert.equal(options.subtree, true);
      observations++;
    }
    disconnect() {
      disconnects++;
    }
  };
  f.context.paintWelcomeStorageStatus();
  f.context.paintWelcomeStorageStatus();
  assert.equal(fileDialog(f), null);
  assert.equal(observations, 1);
  observers[0].callback();
  assert.equal(fileDialog(f), null);
  confirmation = false;
  observers[0].callback();
  assert.equal(fileDialog(f).open, true);
  assert.equal(disconnects, 1);
  assert.equal(ui.shows, 1);
  f.context.resetFileAccessGate();
  confirmation = true;
  f.context.paintWelcomeStorageStatus();
  assert.equal(observations, 2);
  f.context.resetFileAccessGate();
  assert.equal(disconnects, 2);
  confirmation = false;
  observers[1].callback();
  assert.equal(
    fileDialog(f),
    null,
    "A reset observer cannot reopen a retired gate",
  );
  assert.equal(ui.shows, 1);
  assertNoFileOperations(f);
});

test("repainting unified storage rows preserves the focused native control and falls back when permission becomes disabled", () => {
  const f = fixture();
  for (const scope of ["school", "bank"])
    for (const control of ["open", "permission"])
      for (const disabled of control === "open" ? [false] : [false, true]) {
        const calls = [],
          focused = { dataset: { scope, storageControl: control } },
          target = {
            disabled,
            focus: (options) =>
              calls.push({
                target: "same",
                preventScroll: options.preventScroll,
              }),
          },
          fallback = {
            focus: (options) =>
              calls.push({
                target: "open",
                preventScroll: options.preventScroll,
              }),
          },
          element = {
            innerHTML: "before",
            querySelector(selector) {
              if (selector === "button:focus") return focused;
              if (
                selector ===
                '[data-storage-control="' +
                  control +
                  '"][data-scope="' +
                  scope +
                  '"]'
              )
                return target;
              if (
                selector ===
                '[data-storage-control="open"][data-scope="' + scope + '"]'
              )
                return fallback;
              throw Error(
                "Unexpected cross-file or cross-control focus selector: " +
                  selector,
              );
            },
          };
        f.context.paintWelcomeFileSummary(element, "after");
        assert.equal(element.innerHTML, "after");
        assert.deepEqual(calls, [
          { target: disabled ? "open" : "same", preventScroll: true },
        ]);
      }
  assert.equal(f.writes, 0);
  assert.equal(f.snapshots, 0);
});

test("unchanged unified status markup never replaces DOM or disturbs focus", () => {
  const f = fixture();
  let writes = 0;
  const element = {
    get innerHTML() {
      return "same";
    },
    set innerHTML(_value) {
      writes++;
    },
    querySelector() {
      throw Error("Focus must not be inspected for unchanged markup");
    },
  };
  f.context.paintWelcomeFileSummary(element, "same");
  assert.equal(writes, 0);
});

test("welcome file statuses are independent compact buttons and keep full filenames only in details", () => {
  const { context } = fixture();
  vm.runInContext(
    `singleFile = {handle:{name:'Classyar-Classroom.json'},savedAt:'2026-11-18T10:00:00Z'}; singleFilePermissionNeeded = true;`,
    context,
  );
  context.EduQuestionBankFileBackup = {
    service: {
      state: () => ({
        connected: true,
        state: "active",
        name: "Classyar-QuestionBank<script>.json",
        savedAt: "2026-11-17T10:00:00Z",
      }),
    },
  };
  let html = vm.runInContext("welcomeFileSummariesHtml()", context);
  assert.equal(compactState(html, "school"), "permission");
  assert.equal(compactState(html, "bank"), "active");
  assert.doesNotMatch(html, /Classyar-|<script>|<time |2026-/);
  const detail = context.EduBackupAutomaticView.summaryHtml({
    ...context.EduQuestionBankFileBackup.service.state(),
    detailed: true,
  });
  assert.match(detail, /Classyar-QuestionBank&lt;script&gt;.json/);
  assert.doesNotMatch(detail, /<script>/);
  assert.match(detail, /<time /);
  context.EduQuestionBankFileBackup.service.state = () => ({
    connected: true,
    state: "permission",
    name: "Classyar-QuestionBank.json",
  });
  vm.runInContext(
    "singleFilePermissionNeeded = false; singleFileNoticeSaved = true;",
    context,
  );
  html = vm.runInContext("welcomeFileSummariesHtml()", context);
  assert.equal(compactState(html, "school"), "active");
  assert.equal(compactState(html, "bank"), "permission");
});
test("school summaries retain state precedence when permission, failure and pending writes overlap", () => {
  const { context } = fixture();
  const cases = [
    { connected: false, expected: "inactive" },
    { connected: true, expected: "paused" },
    { connected: true, saved: true, expected: "active" },
    { connected: true, writing: true, expected: "busy" },
    { connected: true, saved: true, writing: true, expected: "busy" },
    { connected: true, saved: true, failure: true, expected: "error" },
    { connected: true, failure: true, suspension: true, expected: "paused" },
    {
      connected: true,
      failure: true,
      suspension: true,
      permission: true,
      expected: "permission",
    },
    { connected: false, saved: true, writing: true, expected: "inactive" },
  ];
  for (const item of cases) {
    context.scenario = item;
    vm.runInContext(
      `singleFile = scenario.connected ? {
        handle: {name: 'school<script>.json', requestPermission() {}},
        savedAt: scenario.saved ? '2026-11-18T10:00:00Z' : '',
        size: 1250,
        suspension: scenario.suspension ? 'restore' : undefined
      } : null;
      singleFileFailure = !!scenario.failure;
      singleFilePermissionNeeded = !!scenario.permission;
      singleFileNoticeSaved = !!scenario.saved;
      singleFileWriting = scenario.writing ? Promise.resolve() : null;`,
      context,
    );
    assert.equal(context.singleFileViewState().state, item.expected);
    assert.equal(
      context.singleFileViewState().size,
      item.connected ? 1250 : undefined,
    );
    assert.equal(
      context.singleFileViewState().needsReview,
      !!(item.failure || item.permission || item.suspension),
    );
    const panel = context.singleFilePanel();
    assert.ok(panel.includes('data-state="' + item.expected + '"'));
    assert.doesNotMatch(panel, /<script>/);
  }
});
test("welcome summaries keep canonical school and bank states independent without rendering file metadata", () => {
  const f = fixture();
  let bank;
  f.context.EduQuestionBankFileBackup = {
    service: { state: () => bank },
  };
  for (const schoolReview of [false, true])
    for (const connected of [false, true])
      for (const state of [
        "inactive",
        "active",
        "busy",
        "permission",
        "paused",
        "error",
        "unsupported",
      ]) {
        bank = {
          connected,
          state,
          name: 'bank<&".json',
          savedAt: "2026-11-17T10:00:00Z",
          size: 1500,
        };
        f.context.schoolReview = schoolReview;
        vm.runInContext(
          `singleFile = {handle: {name: 'school.json'},savedAt:'2026-11-18T10:00:00Z',size:2000};
          singleFileFailure = schoolReview;
          singleFileNoticeSaved = true;`,
          f.context,
        );
        const html = f.context.welcomeFileSummariesHtml();
        assert.equal(
          compactState(html, "school"),
          schoolReview ? "error" : "active",
        );
        const expected =
          !connected && !["error", "unsupported"].includes(state)
            ? "inactive"
            : state;
        assert.equal(compactState(html, "bank"), expected);
        assert.doesNotMatch(
          html,
          /bank&lt;|school\.json|<script>|<time |2026-/,
        );
      }
  assert.equal(f.writes, 0);
  assert.equal(f.snapshots, 0);
  assert.equal(f.getStored(), null);
});
test("welcome file status distinguishes unverified legacy connections and unsupported browsers without storage operations", () => {
  const f = fixture();
  vm.runInContext(
    `singleFile = {handle:{name:'school.json'},size:1500};singleFileNoticeSaved=true;`,
    f.context,
  );
  let html = f.context.welcomeFileSummariesHtml();
  assert.equal(compactState(html, "school"), "paused");
  assert.doesNotMatch(html, /کیلوبایت|بایت|welcome-storage-strip/);
  vm.runInContext("delete singleFile.size", f.context);
  html = f.context.welcomeFileSummariesHtml();
  assert.doesNotMatch(html, /حجم نامشخص|welcome-storage-size/);
  assert.doesNotMatch(html, /(?:۰|0) بایت|<time|school\.json/);
  delete f.context.window.showSaveFilePicker;
  html = f.context.welcomeFileSummariesHtml();
  assert.equal(compactState(html, "school"), "unsupported");
  assert.equal(compactState(html, "bank"), "unsupported");
  assert.equal(f.writes, 0);
  assert.equal(f.sourceReads, 0);
  assert.equal(f.snapshots, 0);
  assert.equal(f.getStored(), null);
});
test("school permission action stays disabled unless the handle can actually request and no file operation is pending", () => {
  const f = fixture(),
    picker = f.context.window.showSaveFilePicker;
  for (const requestable of [false, true])
    for (const supported of [false, true])
      for (const choosing of [false, true])
        for (const writing of [false, true]) {
          f.context.scenario = { requestable, choosing, writing };
          f.context.window.showSaveFilePicker = supported ? picker : undefined;
          vm.runInContext(
            `singleFile={handle:{name:'school.json',requestPermission:scenario.requestable?()=>{throw Error('Rendering must never request permission');}:undefined}};
          singleFilePermissionNeeded=true;singleFileChoosing=scenario.choosing;singleFileWriting=scenario.writing?Promise.resolve():null;`,
            f.context,
          );
          const html = f.context.EduBackupAutomaticView.accessHtml({
            files: f.context.storageFileViews(),
          });
          assert.equal(
            compactPermission(html, "school").disabled,
            !(requestable && supported && !choosing && !writing),
          );
        }
  assert.equal(f.writes, 0);
  assert.equal(f.snapshots, 0);
  assert.equal(f.pickerCalls.length, 0);
  assert.equal(f.getStored(), null);
});
test("painting school summaries preserves button availability and avoids redundant DOM writes", () => {
  const f = fixture(),
    buttons = Object.fromEntries(
      ["choose", "save", "stop"].map((key) => [key, {}]),
    );
  let changes = 0;
  const element = () => {
      let content = "";
      return {
        get innerHTML() {
          return content;
        },
        set innerHTML(value) {
          changes++;
          content = value;
        },
        closest: () => ({
          querySelector: (selector) => buttons[selector.match(/="([^"]+)"/)[1]],
        }),
      };
    },
    welcome = element(),
    summary = element(),
    picker = f.context.window.showSaveFilePicker;
  f.context.document = {
    querySelector: () => null,
    getElementById: (id) =>
      id === "singleFileSummary"
        ? summary
        : id === "welcomeFileSummary"
          ? welcome
          : null,
  };
  for (const connected of [false, true])
    for (const choosing of [false, true])
      for (const writing of [false, true])
        for (const supported of [false, true]) {
          f.context.connected = connected;
          f.context.choosing = choosing;
          f.context.writing = writing;
          f.context.window.showSaveFilePicker = supported ? picker : undefined;
          vm.runInContext(
            `singleFile = connected ? {handle: {name: 'school.json'}} : null;
            singleFileChoosing = choosing;
            singleFileWriting = writing ? Promise.resolve() : null;`,
            f.context,
          );
          f.context.paintSingleFileBanner();
          assert.equal(
            buttons.choose.disabled,
            !supported || choosing || writing,
          );
          assert.equal(
            buttons.save.disabled,
            !supported || choosing || writing || !connected,
          );
          assert.equal(buttons.stop.disabled, buttons.save.disabled);
          const before = changes;
          f.context.paintSingleFileBanner();
          assert.equal(changes, before);
        }
  assert.equal(f.writes, 0);
  assert.equal(f.sourceReads, 0);
  assert.equal(f.snapshots, 0);
  assert.equal(f.getStored(), null);
});
test("bank painting updates only its unified row and scoped permission button without creating separate notices", () => {
  const f = fixture(),
    { welcome, errors } = fileStatusElements(f);
  let bank, supported;
  vm.runInContext(
    `singleFile={handle:{name:'school.json'},savedAt:'2026-11-18T10:00:00Z'};singleFileNoticeSaved=true;`,
    f.context,
  );
  f.context.EduQuestionBankFileBackup = {
    service: {
      state: () => bank,
      supported: () => supported,
      saveNow() {
        throw Error("Painting must never request permission or write");
      },
    },
  };
  for (const state of ["error", "permission", "paused", "active", "inactive"])
    for (const connected of [false, true])
      for (supported of [false, true]) {
        bank = {
          state,
          connected,
          name: "bank<script>.json",
          message: "check <file>",
          savedAt: "2026-11-17T10:00:00Z",
        };
        f.context.paintQuestionBankFileNotice();
        assert.equal(compactState(welcome.innerHTML, "school"), "active");
        assert.equal(
          compactState(welcome.innerHTML, "bank"),
          !supported
            ? "unsupported"
            : !connected && state !== "error"
              ? "inactive"
              : state,
        );
        assert.equal(
          compactPermission(fileDialog(f), "bank").disabled,
          !(state === "permission" && connected && supported),
        );
        assert.equal(compactPermission(fileDialog(f), "school").disabled, true);
        assert.doesNotMatch(
          welcome.innerHTML + errors.innerHTML,
          /<script>|<file>|single-file-permission-action|single-file-notice/,
        );
        if (state === "error" && connected && supported) {
          assert.equal(errors.hidden, false);
          assert.match(errors.innerHTML, /check &lt;file&gt;/);
        }
      }
  assert.equal(f.writes, 0);
  assert.equal(f.getStored(), null);
});
function fixture() {
  let contents = "",
    modified = 1,
    writes = 0,
    aborts = 0,
    fail = false;
  let stored = null,
    snapshots = 0,
    sourceReads = 0,
    pollCallback = null,
    pollDelay = null,
    debounceCallback = null,
    debounceDelay = null;
  const deliveries = [],
    pickerCalls = [],
    nameStorage = new Map();
  const handle = {
    name: "Classyar-Classroom.json",
    getFile: async () => {
      const captured = contents;
      return {
        name: handle.name,
        size: captured.length,
        lastModified: modified,
        text: async () => captured,
      };
    },
    queryPermission: async () => "granted",
    requestPermission: async () => "granted",
    createWritable: async () => {
      let pending;
      return {
        write: async (value) => {
          if (fail) throw Error("disk full");
          pending = value;
        },
        close: async () => {
          contents = pending;
          modified++;
          writes++;
        },
        abort: async () => {
          aborts++;
        },
      };
    },
  };
  const context = vm.createContext({
    crypto: require("node:crypto").webcrypto,
    TextEncoder,
    ready: true,
    fileMode: false,
    db: { settings: {} },
    isAuthenticated: true,
    state: { view: "schools" },
    periodLoading: false,
    blocked: false,
    resetBusy: false,
    fullRestoreBusy: false,
    connectionRetired: false,
    document: { getElementById: () => null, querySelector: () => null },
    window: {
      showSaveFilePicker: async (options) => {
        pickerCalls.push(options);
        return handle;
      },
    },
    localStorage: {
      getItem: (key) => nameStorage.get(key) ?? null,
      setItem: (key, value) => nameStorage.set(key, String(value)),
      removeItem: (key) => nameStorage.delete(key),
    },
    navigator: {},
    setInterval(callback, delay) {
      pollCallback = callback;
      pollDelay = delay;
      return 1;
    },
    clearInterval() {
      pollCallback = null;
    },
    setTimeout(callback, delay) {
      debounceCallback = callback;
      debounceDelay = delay;
      return 1;
    },
    clearTimeout() {
      debounceCallback = null;
    },
    confirm: () => true,
    esc: (value) =>
      String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;"),
    setStatus() {},
    validateFullBackup(value) {
      if (
        value?.format !== "EduManager.FullBackup" ||
        (value.version !== undefined && value.version !== 2) ||
        !Array.isArray(value.stores?.records)
      )
        throw Error("invalid full backup");
    },
    legacyBackupReplacement(value) {
      if (
        value?.format !== undefined ||
        !Array.isArray((value?.db || value)?.schools)
      )
        throw Error("unsupported legacy backup");
      return {
        format: "EduManager.FullBackup",
        version: 2,
        stores: { records: [] },
      };
    },
    uid: () => "file-" + Math.random(),
    broadcast() {},
    recordFullBackupDelivery: (value) => deliveries.push(value),
    readRecord: async () => stored && { ...stored },
    transactionDone: (tx) => tx.finished,
    connection: {
      transaction: () => {
        let finish, fail;
        let pending = 0;
        const finished = new Promise((resolve, reject) => {
          finish = resolve;
          fail = reject;
        });
        return {
          finished,
          abort() {
            fail(Error("aborted"));
          },
          objectStore: (storeName) => ({
            get: () => {
              pending++;
              const request = {};
              queueMicrotask(() => {
                request.result =
                  storeName === "records"
                    ? {
                        value: {
                          token: context.durableInstallationToken || "",
                        },
                      }
                    : stored && { ...stored };
                request.onsuccess();
                if (!--pending) finish();
              });
              return request;
            },
            put: (value) => {
              stored = { ...value };
            },
            delete: () => {
              stored = null;
            },
          }),
        };
      },
    },
    sourceValue: 1,
    readBackupSourceSignature: async () => {
      sourceReads++;
      return "source:" + context.sourceValue;
    },
    snapshotInstallation: async ({ onSourceSignature } = {}) => {
      snapshots++;
      const value = context.sourceValue;
      onSourceSignature?.("source:" + value);
      return {
        format: "EduManager.FullBackup",
        exportedAt: new Date().toISOString(),
        stores: { records: [{ value }] },
      };
    },
  });
  for (const name of [
    "src/domain/calendar.js",
    "src/ui/backup-automatic-view.js",
    "src/workspace/backups/single-file-name.js",
    "src/domain/single-file-policy.js",
    "src/workspace/backups/single-file-view.js",
    "src/workspace/backups/file-access-gate.js",
    "src/workspace/backups/single-file.js",
  ])
    vm.runInContext(
      fs.readFileSync(path.join(__dirname, "..", name), "utf8"),
      context,
    );
  return {
    context,
    handle,
    deliveries,
    pickerCalls,
    nameStorage,
    get contents() {
      return contents;
    },
    get writes() {
      return writes;
    },
    get aborts() {
      return aborts;
    },
    get snapshots() {
      return snapshots;
    },
    get sourceReads() {
      return sourceReads;
    },
    get pollDelay() {
      return pollDelay;
    },
    get debounceDelay() {
      return debounceDelay;
    },
    async tick() {
      assert.equal(typeof pollCallback, "function");
      pollCallback();
      await vm.runInContext("singleFileWriting", context);
    },
    async runDebounce() {
      assert.equal(typeof debounceCallback, "function");
      const callback = debounceCallback;
      debounceCallback = null;
      callback();
      await vm.runInContext("singleFileWriting", context);
    },
    externalEdit() {
      contents = "external";
      modified++;
    },
    replaceContents(value) {
      contents = value;
      modified++;
    },
    failWrites() {
      fail = true;
    },
    getStored: () => stored && { ...stored },
    setStored: (value) => {
      stored = value;
    },
  };
}
test("classroom rejects another feature's filename before reading, confirming or writing", async () => {
  const f = fixture();
  let reads = 0,
    confirms = 0;
  f.handle.name = "Classyar-QuestionBank.json";
  f.handle.getFile = async () => {
    reads++;
    throw Error("must not read");
  };
  f.context.confirm = () => {
    confirms++;
    return true;
  };
  await assert.rejects(f.context.chooseSingleFile(), /Classyar-Classroom/);
  assert.equal(reads, 0);
  assert.equal(confirms, 0);
  assert.equal(f.writes, 0);
  assert.equal(f.getStored(), null);
});
test("classroom file selection rejects a question-bank backup before confirmation or writes", async () => {
  const f = fixture(),
    bank =
      "\uFEFF" +
      JSON.stringify({
        format: "classyar-question-bank",
        version: 1,
        courses: [],
        units: [],
        questions: [],
        exams: [],
        revision: 0,
      });
  f.handle.getFile = async () => ({
    size: bank.length,
    lastModified: 1,
    text: async () => bank,
  });
  let confirms = 0;
  f.context.confirm = () => {
    confirms++;
    return true;
  };
  await assert.rejects(f.context.chooseSingleFile(), /بانک سؤال/);
  assert.equal(confirms, 0);
  assert.equal(f.writes, 0);
  assert.equal(f.getStored(), null);
  assert.equal(f.contents, "");
});
test("an existing classroom connection cannot overwrite a question-bank file even with matching metadata and explicit permission", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  const stored = f.getStored(),
    before = f.contents,
    writes = f.writes;
  const bank = JSON.stringify({ format: "classyar-question-bank", version: 1 });
  f.handle.getFile = async () => ({
    size: stored.size,
    lastModified: stored.modified,
    text: async () => bank,
  });
  f.context.sourceValue++;
  assert.equal(await f.context.syncSingleFile(), false);
  assert.equal(await f.context.resumeSingleFile(), false);
  assert.equal(f.writes, writes);
  assert.equal(f.contents, before);
});
for (const [label, contents] of [
  ["corrupt JSON", "{broken"],
  ["foreign JSON", '{"format":"unrelated-backup","data":[1,2,3]}'],
  ["unrecognized JSON", '{"hello":"world"}'],
  ["scalar JSON", "null"],
  ["array JSON", "[]"],
  [
    "invalid FullBackup",
    '{"format":"EduManager.FullBackup","version":2,"stores":{}}',
  ],
  [
    "unsupported FullBackup version",
    '{"format":"EduManager.FullBackup","version":999,"stores":{"records":[]}}',
  ],
])
  test("a correct classroom filename cannot authorize " + label, async () => {
    const f = fixture();
    f.replaceContents(contents);
    let confirmations = 0;
    f.context.confirm = () => {
      confirmations++;
      return true;
    };
    await assert.rejects(f.context.chooseSingleFile(), /فایل تغییر نکرد/);
    assert.equal(confirmations, 0);
    assert.equal(f.writes, 0);
    assert.equal(f.getStored(), null);
    assert.equal(f.contents, contents);
  });
for (const [label, contents] of [
  ["empty new file", ""],
  [
    "validated full backup",
    JSON.stringify({
      format: "EduManager.FullBackup",
      version: 2,
      stores: { records: [] },
    }),
  ],
  [
    "validated legacy backup",
    JSON.stringify({ version: 25, db: { schools: [] } }),
  ],
])
  test("classroom selection permits " + label, async () => {
    const f = fixture();
    f.replaceContents(contents);
    let confirmations = 0;
    f.context.confirm = () => {
      confirmations++;
      return true;
    };
    assert.equal(await f.context.chooseSingleFile(), true);
    assert.equal(confirmations, contents ? 1 : 0);
    assert.equal(f.writes, 1);
    assert.ok(f.getStored().savedAt);
    assert.equal(JSON.parse(f.contents).format, "EduManager.FullBackup");
  });
test("a rejected destination preserves the previous connection and its confirmed file", async () => {
  const f = fixture(),
    bad = fixture();
  await f.context.chooseSingleFile();
  const before = f.contents,
    connectionId = f.getStored().connectionId;
  bad.replaceContents('{"format":"foreign-backup"}');
  f.context.window.showSaveFilePicker = async () => bad.handle;
  await assert.rejects(f.context.chooseSingleFile(), /فایل تغییر نکرد/);
  assert.equal(f.getStored().connectionId, connectionId);
  assert.equal(f.contents, before);
  assert.equal(bad.writes, 0);
  assert.notEqual(vm.runInContext("singleFileTimer", f.context), null);
});
for (const contents of [
  "{broken",
  '{"format":"unrelated-backup","data":[1,2,3]}',
  '{"format":"EduManager.FullBackup","version":999,"stores":{"records":[]}}',
])
  test(
    "matching metadata cannot bypass destination content validation: " +
      contents,
    async () => {
      const f = fixture();
      await f.context.chooseSingleFile();
      const stored = f.getStored(),
        before = f.contents,
        writes = f.writes,
        deliveries = f.deliveries.length;
      f.handle.getFile = async () => ({
        name: f.handle.name,
        size: stored.size,
        lastModified: stored.modified,
        text: async () => contents,
      });
      f.context.sourceValue++;
      assert.equal(await f.context.syncSingleFile(), false);
      assert.equal(await f.context.resumeSingleFile(), false);
      assert.equal(f.writes, writes);
      assert.equal(f.contents, before);
      assert.equal(f.deliveries.length, deliveries);
      assert.equal(vm.runInContext("singleFileTimer", f.context), null);
    },
  );
test("unreadable nonempty destination content cannot authorize a classroom write", async () => {
  const f = fixture();
  f.handle.getFile = async () => ({
    name: f.handle.name,
    size: 20,
    lastModified: 1,
  });
  await assert.rejects(f.context.chooseSingleFile(), /خواندن محتوای فایل/);
  assert.equal(f.writes, 0);
  assert.equal(f.getStored(), null);
});
test("file error text stays visible below its unified row and clears after recovery without returning to tools", () => {
  const f = fixture(),
    { welcome, errors } = fileStatusElements(f);
  vm.runInContext("singleFile={handle:{name:'school.json'}}", f.context);
  f.context.showSingleFileFallback(true);
  f.context.singleFileStatus("write failed");
  assert.equal(compactState(welcome.innerHTML, "school"), "error");
  assert.match(errors.innerHTML, /write failed/);
  assert.equal(errors.hidden, false);
  f.context.showSingleFileFallback(false);
  f.context.singleFileStatus("saved");
  assert.equal(errors.hidden, true);
  assert.doesNotMatch(errors.innerHTML, /write failed/);
});
test("automatic file sync skips period transitions without failing or disconnecting the mirror", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  f.context.periodLoading = true;
  assert.equal(await f.context.syncSingleFile(), false);
  assert.equal(f.writes, 1);
  assert.equal(vm.runInContext("singleFileFailure", f.context), false);
  f.context.periodLoading = false;
  assert.equal(await f.context.syncSingleFile(), true);
  assert.equal(f.writes, 2);
});
test("automatic file writing pauses during system restoration without disconnecting the chosen file", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  const contents = f.contents,
    writes = f.writes;
  f.context.fullRestoreBusy = true;
  assert.equal(await f.context.syncSingleFile(), false);
  assert.equal(f.contents, contents);
  assert.equal(f.writes, writes);
  assert.ok(f.getStored());
  f.context.fullRestoreBusy = false;
  assert.equal(await f.context.syncSingleFile(), true);
});
test("a snapshot interrupted by a period switch does not pause or fail automatic file saving", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  const snapshot = f.context.snapshotInstallation;
  f.context.snapshotInstallation = async () => {
    throw Object.assign(Error("period moved"), {
      code: "BACKUP_CONTEXT_CHANGED",
    });
  };
  assert.equal(await f.context.syncSingleFile(), false);
  assert.equal(f.writes, 1);
  assert.equal(vm.runInContext("singleFileFailure", f.context), false);
  assert.equal(vm.runInContext("singleFileTimer", f.context), 1);
  f.context.snapshotInstallation = snapshot;
  assert.equal(await f.context.syncSingleFile(), true);
  assert.equal(f.writes, 2);
});
test("single-file backup replaces the same JSON with additions, edits and deletions", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  assert.equal(JSON.parse(f.contents).stores.records[0].value, 1);
  f.context.snapshotInstallation = async () => ({
    format: "EduManager.FullBackup",
    version: 2,
    stores: { records: [{ value: 2 }, { value: 3 }] },
  });
  await f.context.syncSingleFile();
  assert.equal(JSON.parse(f.contents).stores.records.length, 2);
  f.context.snapshotInstallation = async () => ({
    format: "EduManager.FullBackup",
    version: 2,
    stores: { records: [] },
  });
  assert.equal(await f.context.syncSingleFile(), false);
  assert.equal(
    f.writes,
    2,
    "empty replacement requires a separate acknowledgement",
  );
  await f.context.resumeSingleFile();
  assert.equal(JSON.parse(f.contents).stores.records.length, 0);
  assert.equal(f.writes, 3);
});

test("a restored file connection stays suspended on reopen until the named overwrite is acknowledged", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  const previous = f.contents;
  f.setStored({ ...f.getStored(), suspension: "restore" });
  await f.context.restoreSingleFile();
  assert.equal(f.writes, 1);
  assert.equal(vm.runInContext("singleFileTimer", f.context), null);
  assert.equal(await f.context.syncSingleFile(), false);
  let warning;
  f.context.confirm = (message) => {
    warning = message;
    return false;
  };
  assert.equal(await f.context.resumeSingleFile(), false);
  assert.match(warning, /Classyar-Classroom\.json/);
  assert.equal(f.contents, previous);
  assert.equal(f.getStored().suspension, "restore");
  f.context.confirm = () => true;
  assert.equal(await f.context.resumeSingleFile(), true);
  assert.equal(f.getStored().suspension, undefined);
  assert.equal(f.writes, 2);
});

test("a confirmed content baseline blocks an empty automatic startup snapshot without touching the file", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  const previous = f.contents;
  assert.ok(f.getStored().contentBaseline);
  f.context.snapshotInstallation = async () => ({
    format: "EduManager.FullBackup",
    version: 2,
    stores: { records: [] },
  });
  await f.context.restoreSingleFile();
  assert.equal(f.contents, previous);
  assert.equal(f.writes, 1);
  assert.equal(f.getStored().suspension, "source-drop");
  assert.equal(vm.runInContext("singleFileTimer", f.context), null);
  await f.context.restoreSingleFile();
  assert.equal(
    f.writes,
    1,
    "reopening must not bypass the persisted suspension",
  );
});

test("ordinary student edits and small deletions sync while a large drop is suspended", async () => {
  const f = fixture();
  let students = 24;
  f.context.snapshotInstallation = async () => ({
    format: "EduManager.FullBackup",
    version: 2,
    stores: {
      records: [
        {
          logical: "class:c",
          value: {
            students: Array.from({ length: students }, (_, id) => ({ id })),
            lessons: [],
          },
        },
      ],
    },
  });
  await f.context.chooseSingleFile();
  students = 23;
  f.context.sourceValue++;
  await f.tick();
  assert.equal(f.writes, 2);
  students = 4;
  f.context.sourceValue++;
  await f.tick();
  assert.equal(f.writes, 2);
  assert.equal(f.getStored().suspension, "source-drop");
  f.context.confirm = () => false;
  assert.equal(await f.context.resumeSingleFile(), false);
  f.context.confirm = () => true;
  assert.equal(await f.context.resumeSingleFile(), true);
  assert.equal(f.getStored().contentBaseline.students, 4);
});

test("a legacy saved connection derives its safety baseline from the still-unchanged JSON before startup publishing", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  const previous = f.contents,
    stored = f.getStored();
  delete stored.contentBaseline;
  f.setStored(stored);
  const getFile = f.handle.getFile;
  f.handle.getFile = async () => ({
    ...(await getFile()),
    text: async () => f.contents,
  });
  f.context.snapshotInstallation = async () => ({
    format: "EduManager.FullBackup",
    version: 2,
    stores: { records: [] },
  });
  await f.context.restoreSingleFile();
  assert.equal(f.contents, previous);
  assert.equal(f.writes, 1);
  assert.equal(f.getStored().suspension, "source-drop");
});

test("archiving students preserves the educational baseline and does not suspend autosave", async () => {
  const f = fixture();
  let archived = false;
  const roster = Array.from({ length: 24 }, (_, id) => ({ id }));
  f.context.snapshotInstallation = async () => ({
    format: "EduManager.FullBackup",
    version: 2,
    stores: {
      records: [
        {
          logical: "class:c",
          value: {
            students: archived ? [] : roster,
            archivedStudents: archived ? roster : [],
            lessons: [],
          },
        },
      ],
    },
  });
  await f.context.chooseSingleFile();
  archived = true;
  f.context.sourceValue++;
  await f.tick();
  assert.equal(f.writes, 2);
  assert.equal(f.getStored().contentBaseline.students, 24);
  assert.equal(f.getStored().suspension, undefined);
});

test("recorded zero grades count as content and loss of the complete educational payload is blocked even with class shells retained", async () => {
  const f = fixture();
  let populated = true;
  f.context.snapshotInstallation = async () => ({
    format: "EduManager.FullBackup",
    version: 2,
    stores: {
      records: [
        { logical: "meta", value: { layout: [{ id: "s", classes: ["c"] }] } },
        {
          logical: "class:c",
          value: {
            students: [],
            lessons: populated
              ? [{ kardaneshScores: { student: { practical: 0, theory: 0 } } }]
              : [],
          },
        },
      ],
    },
  });
  await f.context.chooseSingleFile();
  assert.equal(f.getStored().contentBaseline.grades, 2);
  const previous = f.contents;
  populated = false;
  f.context.sourceValue++;
  await f.tick();
  assert.equal(f.contents, previous);
  assert.equal(f.writes, 1);
  assert.equal(f.getStored().suspension, "source-drop");
});

test("acknowledging a suspended connection never bypasses externally edited file checks", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  f.setStored({ ...f.getStored(), suspension: "restore" });
  await f.context.restoreSingleFile();
  f.externalEdit();
  assert.equal(await f.context.resumeSingleFile(), false);
  assert.equal(f.contents, "external");
  assert.equal(f.writes, 1);
});

test("API presence and granted permissions do not activate a rejected first write", async () => {
  const f = fixture();
  f.handle.createWritable = async () => {
    throw Object.assign(Error("platform blocked"), { name: "NotAllowedError" });
  };
  assert.equal(await f.context.chooseSingleFile(), false);
  assert.equal(f.contents, "");
  assert.equal(f.getStored().savedAt, "");
  assert.equal(vm.runInContext("singleFileTimer", f.context), null);
  assert.equal(vm.runInContext("singleFileFailure", f.context), true);
  assert.match(vm.runInContext("singleFileMessage", f.context), /اجازه نوشتن/);
  assert.doesNotMatch(
    f.context.singleFilePanel(),
    /data-workspace-action="export-full"/,
  );
  assert.doesNotMatch(
    f.context.singleFilePanel(),
    /id="singleFileFallback" hidden/,
  );
});

test("timer starts only after first close and nonempty-file confirmation", async () => {
  const f = fixture();
  const original = f.handle.createWritable;
  f.handle.createWritable = async () => {
    assert.equal(vm.runInContext("singleFileTimer", f.context), null);
    const stream = await original();
    const close = stream.close;
    stream.close = async () => {
      assert.equal(vm.runInContext("singleFileTimer", f.context), null);
      await close();
    };
    return stream;
  };
  assert.equal(await f.context.chooseSingleFile(), true);
  assert.notEqual(vm.runInContext("singleFileTimer", f.context), null);
  assert.ok(f.getStored().savedAt);
});

test("failed or empty first close never confirms activation", async () => {
  for (const close of [
    async () => {
      throw Error("close failed");
    },
    async () => {},
  ]) {
    const f = fixture();
    f.handle.createWritable = async () => ({
      write: async () => {},
      close,
      abort: async () => {},
    });
    assert.equal(await f.context.chooseSingleFile(), false);
    assert.equal(f.getStored().savedAt, "");
    assert.equal(vm.runInContext("singleFileTimer", f.context), null);
  }
});
for (const [label, alter] of [
  ["truncated", (json) => json.slice(0, -1)],
  ["different valid JSON", (json) => json.replace('"value":1', '"value":9')],
])
  for (const connected of [false, true])
    test(`${label} write cannot confirm ${connected ? "an existing" : "the first"} classroom backup`, async () => {
      const f = fixture();
      if (connected) await f.context.chooseSingleFile();
      const savedAt = f.getStored()?.savedAt || "",
        deliveries = f.deliveries.length,
        create = f.handle.createWritable;
      f.handle.createWritable = async () => {
        const stream = await create(),
          write = stream.write;
        stream.write = async (json) => write(alter(json));
        return stream;
      };
      const saved = connected
        ? await f.context.syncSingleFile()
        : await f.context.chooseSingleFile();
      assert.equal(saved, false);
      assert.equal(f.getStored().savedAt, savedAt);
      assert.equal(f.deliveries.length, deliveries);
      assert.equal(vm.runInContext("singleFileTimer", f.context), null);
      assert.equal(vm.runInContext("singleFileFailure", f.context), true);
      assert.match(
        vm.runInContext("singleFileMessage", f.context),
        /مطابقت ندارد.*ذخیره تأیید نشد/,
      );
    });

test("pending initial activation stays paused after reload and can recover with save now", async () => {
  const f = fixture();
  const original = f.handle.createWritable;
  f.handle.createWritable = async () => {
    throw Error("not writable");
  };
  await f.context.chooseSingleFile();
  await f.context.restoreSingleFile();
  assert.equal(vm.runInContext("singleFileTimer", f.context), null);
  assert.match(vm.runInContext("singleFileMessage", f.context), /تأیید نشده/);
  f.handle.createWritable = original;
  assert.equal(await f.context.resumeSingleFile(), true);
  assert.notEqual(vm.runInContext("singleFileTimer", f.context), null);
  assert.equal(vm.runInContext("singleFileFailure", f.context), false);
});

for (const permission of ["prompt", "denied"]) {
  test(`restored ${permission} file permission remains visibly paused until an explicit successful save`, async () => {
    const f = fixture();
    await f.context.chooseSingleFile();
    const previous = f.contents,
      { welcome, errors } = fileStatusElements(f);
    f.handle.queryPermission = async () => permission;
    await f.context.restoreSingleFile();
    assert.equal(vm.runInContext("singleFileTimer", f.context), null);
    assert.equal(vm.runInContext("singleFileFailure", f.context), true);
    assert.equal(compactState(welcome.innerHTML, "school"), "permission");
    assert.equal(compactPermission(fileDialog(f), "school").disabled, false);
    assert.match(
      vm.runInContext("singleFileMessage", f.context),
      /مجوز فایل نیاز به تأیید دارد/,
    );
    assert.equal(f.contents, previous);
    assert.equal(f.writes, 1);
    // A later render uses this same persistent flag, so the warning does not
    // disappear when the user navigates to a different screen.
    assert.doesNotMatch(
      f.context.singleFilePanel(),
      /id="singleFileFallback" hidden/,
    );
    assert.equal(await f.context.resumeSingleFile(), true);
    assert.notEqual(vm.runInContext("singleFileTimer", f.context), null);
    assert.equal(vm.runInContext("singleFileFailure", f.context), false);
    assert.equal(compactState(welcome.innerHTML, "school"), "active");
    assert.equal(compactPermission(fileDialog(f), "school").disabled, true);
    assert.equal(errors.hidden, true);
    assert.equal(f.writes, 2);
  });
}
test("restored granted permission resumes saving and records only confirmed writes", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  assert.equal(f.deliveries.length, 1);
  assert.equal(f.deliveries[0].kind, "automatic-file");
  assert.equal(f.deliveries[0].name, f.handle.name);
  await f.context.restoreSingleFile();
  assert.equal(f.writes, 2);
  assert.equal(f.deliveries.length, 2);
  assert.notEqual(vm.runInContext("singleFileTimer", f.context), null);
  f.failWrites();
  assert.equal(await f.context.syncSingleFile(), false);
  assert.equal(f.deliveries.length, 2);
});
test("explicit successful disconnect clears a permission warning without restarting saving or deleting the file", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  const previous = f.contents,
    { welcome, errors } = fileStatusElements(f);
  f.handle.queryPermission = async () => "prompt";
  await f.context.restoreSingleFile();
  assert.equal(compactState(welcome.innerHTML, "school"), "permission");
  assert.equal(compactPermission(fileDialog(f), "school").disabled, false);
  await f.context.disableSingleFile();
  assert.equal(vm.runInContext("singleFileFailure", f.context), false);
  assert.equal(compactState(welcome.innerHTML, "school"), "inactive");
  assert.equal(compactPermission(fileDialog(f), "school").disabled, true);
  assert.equal(errors.hidden, true);
  assert.equal(vm.runInContext("singleFileTimer", f.context), null);
  assert.equal(vm.runInContext("singleFile", f.context), null);
  assert.equal(f.getStored(), null);
  assert.equal(f.contents, previous);
  assert.equal(f.writes, 1);
  assert.match(
    vm.runInContext("singleFileMessage", f.context),
    /اتصال متوقف شد.*حذف نشده/,
  );
  assert.doesNotMatch(welcome.innerHTML, /ذخیرهٔ خودکار فعال/);
});

test("the backup hub keeps the connected school filename visible after a successful save", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  const html = f.context.singleFilePanel();
  assert.match(html, /class="backup-file-summary" id="singleFileSummary"/);
  assert.ok(html.includes(f.handle.name));
  assert.match(html, /آخرین ذخیره/);
  assert.match(
    html,
    /class="single-file-notice backup-automatic-notice" id="singleFileStatus" data-backup-file-status hidden/,
  );
});

test("the school filename summary updates without requiring the home banner", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  const summary = { innerHTML: "" };
  f.context.document = {
    querySelector: () => null,
    getElementById: (id) => (id === "singleFileSummary" ? summary : null),
  };
  f.context.paintSingleFileBanner();
  assert.ok(summary.innerHTML.includes(f.handle.name));
  assert.match(summary.innerHTML, /آخرین ذخیره/);
  await f.context.disableSingleFile();
  assert.match(summary.innerHTML, /بدون اتصال/);
  assert.match(summary.innerHTML, /انتخاب نشده/);
  assert.ok(!summary.innerHTML.includes(f.handle.name));
});

test("missing picker offers a manual backup without pretending automatic support", () => {
  const f = fixture();
  delete f.context.window.showSaveFilePicker;
  assert.match(
    f.context.singleFilePanel(),
    /<details class="backup-automatic" open>/,
  );
  assert.match(
    f.context.singleFilePanel(),
    /<summary><span>ذخیره خودکار<\/span>/,
  );
  assert.match(
    f.context.singleFilePanel(),
    /data-workspace-action="single-file-choose" disabled/,
  );
  assert.match(f.context.singleFilePanel(), /در دسترس نیست/);
  assert.doesNotMatch(
    f.context.singleFilePanel(),
    /data-workspace-action="export-full"/,
  );
});

test("save now takes a fresh snapshot after an older in-flight write", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  let release, entered;
  const started = new Promise((resolve) => {
    entered = resolve;
  });
  const original = f.handle.createWritable;
  let delayOnce = true;
  f.handle.createWritable = async () => {
    const stream = await original();
    const write = stream.write;
    stream.write = async (json) => {
      if (delayOnce) {
        delayOnce = false;
        entered();
        await new Promise((resolve) => {
          release = resolve;
        });
      }
      await write(json);
    };
    return stream;
  };
  const old = f.context.syncSingleFile();
  await started;
  f.context.snapshotInstallation = async () => ({
    format: "EduManager.FullBackup",
    version: 2,
    stores: { records: [{ value: 2 }] },
  });
  const requested = f.context.resumeSingleFile();
  await Promise.resolve();
  release();
  await Promise.all([old, requested]);
  assert.equal(JSON.parse(f.contents).stores.records[0].value, 2);
});

test("permission service rejection pauses and reports instead of rejecting", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  f.handle.requestPermission = async () => {
    throw Error("permission service failed");
  };
  assert.equal(await f.context.resumeSingleFile(), false);
  assert.equal(vm.runInContext("singleFileTimer", f.context), null);
  assert.match(
    vm.runInContext("singleFileMessage", f.context),
    /permission service failed/,
  );
});

test("sync and async Web Lock failures are contained and pause timers", async () => {
  for (const request of [
    () => {
      throw Error("lock failed");
    },
    async () => {
      throw Error("lock failed");
    },
  ]) {
    const f = fixture();
    await f.context.chooseSingleFile();
    f.context.navigator.locks = { request };
    assert.equal(await f.context.syncSingleFile(), false);
    assert.equal(vm.runInContext("singleFileTimer", f.context), null);
    assert.match(
      vm.runInContext("singleFileMessage", f.context),
      /lock failed/,
    );
  }
});

test("disconnected or replaced persistent settings cannot be resurrected by a stale tab", async () => {
  for (const replacement of [null, { connectionId: "another-connection" }]) {
    const f = fixture();
    await f.context.chooseSingleFile();
    const previous = f.contents;
    f.setStored(replacement);
    assert.equal(await f.context.syncSingleFile(), false);
    assert.equal(f.contents, previous);
    assert.deepEqual(f.getStored(), replacement);
    assert.equal(vm.runInContext("singleFile", f.context), null);
  }
});

test("stop message aborts an in-flight stream and cannot recreate its configuration", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  const previous = f.contents;
  const original = f.handle.createWritable;
  f.handle.createWritable = async () => {
    const stream = await original();
    const write = stream.write;
    stream.write = async (json) => {
      await write(json);
      f.setStored(null);
      f.context.singleFileChanged({
        type: "single-file-changed",
        connectionId: null,
      });
    };
    return stream;
  };
  assert.equal(await f.context.syncSingleFile(), false);
  assert.equal(f.aborts, 1);
  assert.equal(f.contents, previous);
  assert.equal(f.getStored(), null);
});

test("persistent disconnect aborts an in-flight stream even without BroadcastChannel", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  const previous = f.contents;
  const original = f.handle.createWritable;
  f.handle.createWritable = async () => {
    const stream = await original();
    const write = stream.write;
    stream.write = async (json) => {
      await write(json);
      f.setStored(null);
    };
    return stream;
  };
  assert.equal(await f.context.syncSingleFile(), false);
  assert.equal(f.aborts, 1);
  assert.equal(f.contents, previous);
  assert.equal(f.getStored(), null);
});

test("metadata compare-and-set cannot overwrite a replacement or recreate a deleted connection", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  for (const replacement of [null, { connectionId: "replacement" }]) {
    f.setStored(replacement);
    assert.equal(await f.context.persistSingleFile(), false);
    assert.deepEqual(f.getStored(), replacement);
  }
});
test("cancelled picker or refused replacement never writes", async () => {
  const f = fixture();
  f.context.window.showSaveFilePicker = async () => {
    throw Object.assign(Error("cancel"), { name: "AbortError" });
  };
  await f.context.chooseSingleFile();
  f.context.window.showSaveFilePicker = async () => f.handle;
  const existing = JSON.stringify({
    format: "EduManager.FullBackup",
    version: 2,
    stores: { records: [] },
  });
  f.replaceContents(existing);
  f.context.confirm = () => false;
  await f.context.chooseSingleFile();
  assert.equal(f.writes, 0);
  assert.equal(f.contents, existing);
});
test("external changes pause writing rather than overwriting another editor or tab", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  f.externalEdit();
  assert.equal(await f.context.syncSingleFile(), false);
  assert.equal(f.contents, "external");
  assert.match(vm.runInContext("singleFileMessage", f.context), /بیرون/);
});
test("external edits during the final connection check never open or overwrite a stream", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  const getFile = f.handle.getFile,
    readRecord = f.context.readRecord,
    writes = f.writes;
  let inspected = false,
    changed = false,
    opened = 0;
  f.handle.getFile = async () => {
    const file = await getFile();
    inspected = true;
    return file;
  };
  f.context.readRecord = async (store, key) => {
    const row = await readRecord(store, key);
    if (inspected && !changed && store === "records") {
      changed = true;
      f.externalEdit();
    }
    return row;
  };
  f.handle.createWritable = async () => {
    opened++;
    throw Error("must not open");
  };
  assert.equal(await f.context.syncSingleFile(), false);
  assert.equal(changed, true);
  assert.equal(opened, 0);
  assert.equal(f.writes, writes);
  assert.equal(f.contents, "external");
  assert.match(vm.runInContext("singleFileMessage", f.context), /بیرون/);
});
test("failed writes abort and preserve the last complete file", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  const previous = f.contents;
  f.failWrites();
  assert.equal(await f.context.syncSingleFile(), false);
  assert.equal(f.contents, previous);
  assert.equal(f.aborts, 1);
  assert.match(vm.runInContext("singleFileMessage", f.context), /disk full/);
});
test("reset during a pending snapshot never empties the external backup", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  const previous = f.contents;
  f.context.snapshotInstallation = async () => {
    f.context.resetBusy = true;
    return { stores: {} };
  };
  assert.equal(await f.context.syncSingleFile(), false);
  assert.equal(f.contents, previous);
});
test("stopping leaves the file untouched and removes the connection", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  const previous = f.contents;
  await f.context.disableSingleFile();
  assert.equal(await f.context.syncSingleFile(), false);
  assert.equal(f.contents, previous);
});
test("permission denial pauses automatic saving without claiming success", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  f.handle.requestPermission = async () => "denied";
  await f.context.resumeSingleFile();
  assert.equal(vm.runInContext("singleFileTimer", f.context), null);
  assert.match(vm.runInContext("singleFileMessage", f.context), /اجازه/);
  assert.equal(f.writes, 1);
});

test("an unrestorable full snapshot never opens a stream or overwrites the last confirmed automatic backup", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  const before = f.contents,
    writes = f.writes,
    deliveries = f.deliveries.length;
  let opened = 0;
  f.handle.createWritable = async () => {
    opened++;
    throw Error("must not open");
  };
  f.context.validateFullBackup = () => {
    throw Error("damaged historical report");
  };
  assert.equal(await f.context.syncSingleFile(), false);
  assert.equal(opened, 0);
  assert.equal(f.contents, before);
  assert.equal(f.writes, writes);
  assert.equal(f.deliveries.length, deliveries);
  assert.equal(vm.runInContext("singleFileTimer", f.context), null);
  assert.equal(vm.runInContext("singleFileFailure", f.context), true);
  assert.match(
    vm.runInContext("singleFileMessage", f.context),
    /damaged historical report/,
  );
});

test("permission notices escape their message and keep the command exclusively in the native access dialog", async () => {
  const f = fixture();
  fileStatusElements(f);
  await f.context.chooseSingleFile();
  f.handle.queryPermission = async () => "prompt";
  await f.context.restoreSingleFile();
  const html = f.context.singleFileNoticeHtml('<img src=x onerror="unsafe">');
  assert.match(html, /class="single-file-message" role="status"/);
  assert.match(
    html,
    /<strong class="backup-file-purpose">اطلاعات مدرسه<[/]strong>/,
  );
  assert.match(
    html,
    /<bdi class="backup-notice-filename" dir="ltr">Classyar-Classroom\.json<[/]bdi>/,
  );
  assert.match(html, /class="backup-file-detail"/);
  assert.match(html, /&lt;img src=x onerror=&quot;unsafe&quot;&gt;/);
  assert.doesNotMatch(html, /<img/);
  assert.doesNotMatch(html, /<button|data-workspace-action/);
  assert.equal(compactPermission(fileDialog(f), "school").disabled, false);
  const panel = f.context.singleFilePanel();
  assert.doesNotMatch(panel, /single-file-permission-action/);
  assert.match(panel, /data-backup-file-action="save"[^>]*>ذخیره اکنون/);
  assert.equal((panel.match(/<button/g) || []).length, 3);
});

test("permission notices and native access details escape filenames while action labels describe the correct scope", async () => {
  const f = fixture();
  fileStatusElements(f);
  await f.context.chooseSingleFile();
  f.context.singleFileStatus("Needs permission", { permission: true });
  f.handle.name = 'Classyar-<img src=x onerror="unsafe">&.json';
  f.context.paintFileAccessGate();
  const html = f.context.singleFileNoticeHtml();
  assert.match(
    html,
    /<bdi class="backup-notice-filename" dir="ltr">Classyar-&lt;img src=x onerror=&quot;unsafe&quot;&gt;&amp;\.json<[/]bdi>/,
  );
  assert.match(
    fileDialog(f).innerHTML,
    /Classyar-&lt;img src=x onerror=&quot;unsafe&quot;&gt;&amp;\.json/,
  );
  assert.match(
    compactPermission(fileDialog(f), "school").html,
    /aria-label="تأیید مجوز فایل · اطلاعات مدرسه"/,
  );
  assert.doesNotMatch(html, /<img/);
  assert.doesNotMatch(fileDialog(f).innerHTML, /<img/);
  assert.doesNotMatch(html, /<button|data-workspace-action/);
});

test("bank permission retry directly calls only its service without approving replacement or writing the school backup", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  const before = {
    contents: f.contents,
    writes: f.writes,
    snapshots: f.snapshots,
    stored: f.getStored(),
  };
  let callerActive = true,
    calls = 0;
  const result = Promise.resolve(false);
  f.context.document.querySelector = () => null;
  f.context.EduQuestionBankFileBackup = {
    service: {
      supported: () => true,
      state: () => ({ state: "permission", connected: true }),
      saveNow(...args) {
        assert.equal(callerActive, true);
        assert.equal(
          args[0],
          undefined,
          "replacement approval must stay omitted",
        );
        assert.equal(typeof args[1].isCurrent, "function");
        assert.equal(args[1].isCurrent(), true);
        calls++;
        return result;
      },
    },
  };
  const pending = f.context.renewQuestionBankFilePermission();
  callerActive = false;
  assert.equal(calls, 1, "service must be called before the click returns");
  assert.equal(pending, result);
  assert.equal(await pending, false);
  assert.equal(f.contents, before.contents);
  assert.equal(f.writes, before.writes);
  assert.equal(f.snapshots, before.snapshots);
  assert.deepEqual(f.getStored(), before.stored);
});

test("bank permission retry does nothing when unsupported, no longer needed, or blocked by a bank confirmation or save", () => {
  const f = fixture();
  let calls = 0,
    supported = true,
    state = "permission",
    blocked = false;
  f.context.document.querySelector = () => (blocked ? {} : null);
  assert.equal(f.context.renewQuestionBankFilePermission(), false);
  f.context.EduQuestionBankFileBackup = {
    service: {
      supported: () => supported,
      state: () => ({ state }),
      saveNow() {
        calls++;
      },
    },
  };
  supported = false;
  assert.equal(f.context.renewQuestionBankFilePermission(), false);
  supported = true;
  for (state of ["inactive", "active", "paused", "busy", "error"])
    assert.equal(f.context.renewQuestionBankFilePermission(), false);
  state = "permission";
  blocked = true;
  assert.equal(f.context.renewQuestionBankFilePermission(), false);
  assert.equal(calls, 0);
  assert.equal(f.writes, 0);
});

test("native permission command requires a real connection, permission support and an explicit permission warning", async () => {
  const f = fixture();
  fileStatusElements(f);
  f.context.singleFileStatus("Needs permission", { permission: true });
  assert.doesNotMatch(f.context.singleFileNoticeHtml(), /<button/);
  assert.equal(compactPermission(fileDialog(f), "school").disabled, true);
  await f.context.chooseSingleFile();
  f.context.singleFileStatus("Ordinary progress");
  assert.doesNotMatch(f.context.singleFileNoticeHtml(), /<button/);
  assert.equal(compactPermission(fileDialog(f), "school").disabled, true);
  f.context.singleFileStatus("Needs permission", { permission: true });
  assert.equal(compactPermission(fileDialog(f), "school").disabled, false);
  assert.doesNotMatch(f.context.singleFileNoticeHtml(), /<button/);
  const requestPermission = f.handle.requestPermission;
  delete f.handle.requestPermission;
  f.context.paintFileAccessGate();
  assert.doesNotMatch(f.context.singleFileNoticeHtml(), /<button/);
  assert.equal(compactPermission(fileDialog(f), "school").disabled, true);
  f.handle.requestPermission = requestPermission;
  delete f.context.window.showSaveFilePicker;
  f.context.paintFileAccessGate();
  assert.doesNotMatch(f.context.singleFileNoticeHtml(), /<button/);
  assert.equal(compactPermission(fileDialog(f), "school").disabled, true);
  assert.doesNotMatch(
    f.context.singleFilePanel(),
    /single-file-permission-action/,
  );
});

test("permission retry requests browser permission synchronously before awaiting storage", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  let requested = false;
  f.handle.requestPermission = () => {
    requested = true;
    return Promise.resolve("granted");
  };
  const current = f.context.singleFileCurrent;
  f.context.singleFileCurrent = (...args) => {
    assert.equal(requested, true);
    return current(...args);
  };
  const retry = f.context.resumeSingleFile();
  assert.equal(
    requested,
    true,
    "permission request must occur in the caller's click gesture",
  );
  assert.equal(await retry, true);
});

test("denied unified-row retry preserves the last healthy file and a successful retry disables only its permission action", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  const before = f.contents;
  const { welcome, errors, status } = fileStatusElements(f);
  f.handle.queryPermission = async () => "prompt";
  await f.context.restoreSingleFile();
  assert.equal(compactPermission(fileDialog(f), "school").disabled, false);
  assert.doesNotMatch(status.innerHTML, /single-file-permission-action/);
  f.handle.requestPermission = async () => "denied";
  assert.equal(await f.context.resumeSingleFile(), false);
  assert.equal(f.contents, before);
  assert.equal(f.writes, 1);
  assert.equal(compactPermission(fileDialog(f), "school").disabled, false);
  assert.doesNotMatch(status.innerHTML, /single-file-permission-action/);
  assert.equal(compactState(welcome.innerHTML, "school"), "permission");
  f.handle.requestPermission = async () => "granted";
  assert.equal(await f.context.resumeSingleFile(), true);
  assert.equal(f.writes, 2);
  assert.equal(compactPermission(fileDialog(f), "school").disabled, true);
  assert.equal(compactState(welcome.innerHTML, "school"), "active");
  assert.equal(errors.hidden, true);
  assert.doesNotMatch(status.innerHTML, /single-file-permission-action/);
});

for (const errorName of ["NotAllowedError", "SecurityError"]) {
  test(
    errorName +
      " write failure offers a native permission retry without redundant inline commands",
    async () => {
      const f = fixture();
      fileStatusElements(f);
      f.handle.createWritable = async () => {
        throw Object.assign(Error("permission needed"), { name: errorName });
      };
      assert.equal(await f.context.chooseSingleFile(), false);
      assert.equal(compactPermission(fileDialog(f), "school").disabled, false);
      assert.doesNotMatch(f.context.singleFileNoticeHtml(), /<button/);
      assert.match(f.context.singleFileNoticeHtml(), /اجازه مجدد/);
      assert.equal(f.contents, "");
    },
  );
}

test("disk failures do not present a misleading permission action", async () => {
  const f = fixture();
  fileStatusElements(f);
  await f.context.chooseSingleFile();
  f.failWrites();
  assert.equal(await f.context.syncSingleFile(), false);
  assert.match(f.context.singleFileNoticeHtml(), /disk full/);
  assert.equal(compactPermission(fileDialog(f), "school").disabled, true);
  assert.doesNotMatch(
    f.context.singleFileNoticeHtml(),
    /single-file-permission-action/,
  );
});

test("disconnect and replacement in another tab remove a stale permission action", async () => {
  for (const disconnect of [true, false]) {
    const f = fixture();
    fileStatusElements(f);
    await f.context.chooseSingleFile();
    f.handle.queryPermission = async () => "prompt";
    await f.context.restoreSingleFile();
    assert.equal(compactPermission(fileDialog(f), "school").disabled, false);
    if (disconnect) await f.context.disableSingleFile();
    else
      f.context.singleFileChanged({
        type: "single-file-changed",
        connectionId: "other-tab",
      });
    assert.doesNotMatch(
      f.context.singleFileNoticeHtml(),
      /single-file-permission-action/,
    );
    assert.equal(compactPermission(fileDialog(f), "school").disabled, true);
  }
});

for (const duringStream of [false, true]) {
  test(
    "automatic backup refuses old-installation snapshots " +
      (duringStream ? "before stream close" : "before stream open"),
    async () => {
      const f = fixture();
      let epoch = "old";
      f.context.installationToken = "old";
      f.context.durableInstallationToken = "old";
      f.context.RESET_RECORD_KEY = "@installation-reset";
      f.context.readRecord = async (store) =>
        store === "records" ? { value: { token: epoch } } : f.getStored();
      await f.context.chooseSingleFile();
      const before = f.contents,
        writes = f.writes;
      if (duringStream) {
        const create = f.handle.createWritable;
        f.handle.createWritable = async () => {
          const stream = await create(),
            write = stream.write;
          stream.write = async (json) => {
            await write(json);
            epoch = "new";
            f.context.durableInstallationToken = "new";
          };
          return stream;
        };
      } else {
        epoch = "new";
        f.context.durableInstallationToken = "new";
      }
      assert.equal(await f.context.syncSingleFile(), false);
      assert.equal(f.writes, writes);
      assert.equal(f.contents, before);
      assert.equal(f.aborts, duringStream ? 1 : 0);
    },
  );
}

test("three unchanged automatic poll ticks perform only source checks and no full snapshots or writes", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  const initial = f.contents,
    delivered = f.deliveries.length;
  for (let tick = 0; tick < 3; tick++) await f.tick();
  assert.equal(f.snapshots, 1);
  assert.equal(f.sourceReads, 3);
  assert.equal(f.writes, 1);
  assert.equal(f.contents, initial);
  assert.equal(f.deliveries.length, delivered);
  assert.equal(f.pollDelay, 30000);
});

test("manual save and explicit permission retry still force a full confirmed write when data is unchanged", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  await f.tick();
  assert.equal(f.snapshots, 1);
  assert.equal(await f.context.syncSingleFile(), true);
  assert.equal(await f.context.resumeSingleFile(), true);
  assert.equal(f.snapshots, 3);
  assert.equal(f.writes, 3);
  assert.equal(f.deliveries.length, 3);
});

test("a changed source causes exactly one new compact automatic snapshot and subsequent idle ticks skip it", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  f.context.sourceValue = 2;
  await f.tick();
  assert.equal(JSON.parse(f.contents).stores.records[0].value, 2);
  assert.equal(f.writes, 2);
  assert.equal(f.snapshots, 2);
  assert.equal(f.contents, JSON.stringify(JSON.parse(f.contents)));
  await f.tick();
  assert.equal(f.snapshots, 2);
  assert.equal(f.writes, 2);
});

test("a source mutation during the stream is not marked clean and schedules a catch-up snapshot", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  f.context.sourceValue = 2;
  const create = f.handle.createWritable;
  let mutate = true;
  f.handle.createWritable = async () => {
    const stream = await create(),
      write = stream.write;
    stream.write = async (value) => {
      await write(value);
      if (mutate) {
        mutate = false;
        f.context.sourceValue = 3;
        f.context.scheduleSingleFile();
      }
    };
    return stream;
  };
  await f.tick();
  assert.equal(JSON.parse(f.contents).stores.records[0].value, 2);
  assert.equal(
    vm.runInContext("singleFileSavedSource.signature", f.context),
    "source:2",
  );
  assert.equal(f.debounceDelay, 2000);
  await f.runDebounce();
  assert.equal(JSON.parse(f.contents).stores.records[0].value, 3);
  assert.equal(f.snapshots, 3);
  assert.equal(f.writes, 3);
  await f.tick();
  assert.equal(f.snapshots, 3);
});

test("an edit arriving after capture but before snapshot return is detected on the next automatic tick", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  f.context.sourceValue = 2;
  const snapshot = f.context.snapshotInstallation;
  f.context.snapshotInstallation = async (options) => {
    const captured = await snapshot(options);
    f.context.sourceValue = 3;
    return captured;
  };
  await f.tick();
  assert.equal(JSON.parse(f.contents).stores.records[0].value, 2);
  assert.equal(
    vm.runInContext("singleFileSavedSource.signature", f.context),
    "source:2",
  );
  f.context.snapshotInstallation = snapshot;
  await f.tick();
  assert.equal(JSON.parse(f.contents).stores.records[0].value, 3);
  assert.equal(f.writes, 3);
});

test("external file edits are rejected even when the automatic source fingerprint is otherwise unchanged", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  f.externalEdit();
  await f.tick();
  assert.equal(f.contents, "external");
  assert.equal(f.writes, 1);
  assert.equal(f.snapshots, 1);
  assert.equal(vm.runInContext("singleFileFailure", f.context), true);
  assert.match(vm.runInContext("singleFileMessage", f.context), /بیرون/);
});

for (const code of ["GRADE_DRAFT_INVALID", "BACKUP_DRAFT_UNREADABLE"]) {
  test(
    "the automatic clean check never hides " +
      code +
      " behind an unchanged signature",
    async () => {
      const f = fixture();
      await f.context.chooseSingleFile();
      const initial = f.contents;
      f.context.readBackupSourceSignature = async () => {
        throw Object.assign(Error("Synthetic invalid draft"), { code });
      };
      await f.tick();
      assert.equal(f.snapshots, 1);
      assert.equal(f.writes, 1);
      assert.equal(f.contents, initial);
      assert.equal(vm.runInContext("singleFileFailure", f.context), true);
      assert.match(
        vm.runInContext("singleFileMessage", f.context),
        /Synthetic invalid draft/,
      );
    },
  );
}

test("automatic idle checks still reject a replaced installation before reading or writing the source", async () => {
  const f = fixture();
  let epoch = "old";
  f.context.installationToken = "old";
  f.context.durableInstallationToken = "old";
  f.context.readRecord = async (store) =>
    store === "records" ? { value: { token: epoch } } : f.getStored();
  await f.context.chooseSingleFile();
  const initial = f.contents;
  epoch = "replacement";
  await f.tick();
  assert.equal(f.contents, initial);
  assert.equal(f.sourceReads, 0);
  assert.equal(f.snapshots, 1);
  assert.equal(f.writes, 1);
  assert.match(vm.runInContext("singleFileMessage", f.context), /جایگزین/);
});

test("file selection proposes the stable classroom name directly in the click before any await", async () => {
  const f = fixture(),
    expected = "Classyar-Classroom.json",
    choosing = f.context.chooseSingleFile();
  assert.equal(f.pickerCalls.length, 1, "picker cannot wait for a snapshot");
  assert.equal(f.pickerCalls[0].suggestedName, expected);
  assert.equal(f.pickerCalls[0].excludeAcceptAllOption, true);
  assert.equal(await choosing, true);
});

test("automatic writes and save-now retain the same file and do not consume new filename numbers", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  const metadata = f.nameStorage.get("EduManager.singleFileNames"),
    selected = f.getStored().handle;
  f.context.sourceValue++;
  await f.tick();
  await f.context.resumeSingleFile();
  assert.equal(f.writes, 3);
  assert.equal(f.pickerCalls.length, 1);
  assert.equal(f.getStored().handle, selected);
  assert.equal(f.nameStorage.get("EduManager.singleFileNames"), metadata);
  await f.context.chooseSingleFile();
  assert.equal(
    f.pickerCalls[1].suggestedName,
    f.pickerCalls[0].suggestedName.replace(/\.json$/, "(1).json"),
  );
});

test("choosing a fresh numbered file preserves the earlier file and only updates the new handle", async () => {
  const f = fixture(),
    next = fixture();
  await f.context.chooseSingleFile();
  const previous = f.contents;
  let proposed;
  f.context.window.showSaveFilePicker = async (options) => {
    proposed = options.suggestedName;
    next.handle.name = proposed;
    return next.handle;
  };
  f.context.sourceValue = 2;
  assert.equal(await f.context.chooseSingleFile(), true);
  assert.equal(
    proposed,
    f.pickerCalls[0].suggestedName.replace(/\.json$/, "(1).json"),
  );
  assert.equal(f.contents, previous);
  assert.equal(f.writes, 1);
  assert.equal(next.writes, 1);
  assert.equal(f.getStored().handle, next.handle);
  f.context.sourceValue = 3;
  await f.context.resumeSingleFile();
  assert.equal(next.writes, 2);
  assert.equal(f.contents, previous);
  assert.equal(JSON.parse(next.contents).stores.records[0].value, 3);
  await f.context.disableSingleFile();
  const lastNewFile = next.contents;
  assert.equal(await f.context.syncSingleFile(), false);
  assert.equal(next.contents, lastNewFile);
  assert.equal(f.contents, previous);
});

test("canceling a new picker retains the prior connection, file and next available filename", async () => {
  const f = fixture(),
    proposals = [];
  await f.context.chooseSingleFile();
  const previous = f.contents,
    connectionId = f.getStored().connectionId;
  f.context.window.showSaveFilePicker = async (options) => {
    proposals.push(options.suggestedName);
    throw Object.assign(Error("cancel"), { name: "AbortError" });
  };
  await f.context.chooseSingleFile();
  assert.equal(f.contents, previous);
  assert.equal(f.getStored().connectionId, connectionId);
  assert.equal(vm.runInContext("singleFileTimer", f.context), 1);
  f.context.window.showSaveFilePicker = async (options) => {
    proposals.push(options.suggestedName);
    return f.handle;
  };
  assert.equal(await f.context.chooseSingleFile(), true);
  assert.equal(proposals[1], proposals[0]);
  assert.equal(f.writes, 2);
});

test("rejecting existing-file overwrite keeps its contents and releases the unused suggestion", async () => {
  const f = fixture(),
    existing = fixture(),
    proposals = [];
  await f.context.chooseSingleFile();
  const previous = f.contents,
    connectionId = f.getStored().connectionId;
  const existingContents = JSON.stringify({
    format: "EduManager.FullBackup",
    version: 2,
    stores: { records: [] },
  });
  existing.replaceContents(existingContents);
  f.context.confirm = () => false;
  f.context.window.showSaveFilePicker = async (options) => {
    proposals.push(options.suggestedName);
    return existing.handle;
  };
  await f.context.chooseSingleFile();
  assert.equal(existing.contents, existingContents);
  assert.equal(existing.writes, 0);
  assert.equal(f.contents, previous);
  assert.equal(f.getStored().connectionId, connectionId);
  assert.equal(vm.runInContext("singleFileTimer", f.context), 1);
  f.context.confirm = () => true;
  assert.equal(await f.context.chooseSingleFile(), true);
  assert.equal(proposals[1], proposals[0]);
  assert.equal(existing.writes, 1);
  assert.equal(f.contents, previous);
});

test("a failed first write consumes the created file's number without touching the previous backup", async () => {
  const f = fixture(),
    next = fixture(),
    retry = fixture(),
    proposals = [];
  await f.context.chooseSingleFile();
  const previous = f.contents;
  next.failWrites();
  f.context.window.showSaveFilePicker = async (options) => {
    proposals.push(options.suggestedName);
    return proposals.length === 1 ? next.handle : retry.handle;
  };
  assert.equal(await f.context.chooseSingleFile(), false);
  assert.equal(f.contents, previous);
  assert.equal(next.writes, 0);
  assert.equal(await f.context.chooseSingleFile(), true);
  assert.match(proposals[0], /\(1\)\.json$/);
  assert.match(proposals[1], /\(2\)\.json$/);
  assert.equal(f.contents, previous);
});

test("repeated clicks cannot start concurrent pickers or reserve unused duplicate names", async () => {
  const f = fixture();
  let releasePicker,
    calls = 0;
  f.context.window.showSaveFilePicker = () => {
    calls++;
    return new Promise((resolve) => {
      releasePicker = resolve;
    });
  };
  const first = f.context.chooseSingleFile();
  assert.equal(calls, 1);
  assert.equal(await f.context.chooseSingleFile(), false);
  assert.equal(calls, 1);
  releasePicker(f.handle);
  assert.equal(await first, true);
  f.context.window.showSaveFilePicker = async (options) => {
    assert.match(options.suggestedName, /\(1\)\.json$/);
    return f.handle;
  };
  assert.equal(await f.context.chooseSingleFile(), true);
});

test("unavailable filename metadata never prevents an otherwise valid automatic backup", async () => {
  const f = fixture();
  f.context.localStorage = {
    getItem() {
      throw Error("unavailable");
    },
    setItem() {
      throw Error("unavailable");
    },
  };
  assert.equal(await f.context.chooseSingleFile(), true);
  await f.context.chooseSingleFile();
  assert.equal(f.writes, 2);
  assert.match(f.pickerCalls[1].suggestedName, /\(1\)\.json$/);
});

function deferredFileAction() {
  let resolve, reject;
  const promise = new Promise((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

for (const change of ["navigation", "backup tab", "connection", "installation"])
  test(`a pending classroom picker cannot publish after ${change} changes`, async () => {
    const f = fixture(),
      next = fixture();
    f.context.state = { view: "backups" };
    f.context.installationToken = "original";
    f.context.durableInstallationToken = "original";
    f.context.readRecord = async (store) =>
      store === "records"
        ? { value: { token: f.context.durableInstallationToken } }
        : f.getStored();
    let activeTab = "school";
    f.context.backupHubSession = {
      isCurrent: (tab) => activeTab === tab,
    };
    await f.context.chooseSingleFile();
    const previous = f.getStored(),
      contents = f.contents,
      pending = deferredFileAction();
    f.context.window.showSaveFilePicker = () => pending.promise;
    const choosing = f.context.chooseSingleFile();
    if (change === "navigation") f.context.state.view = "schools";
    else if (change === "backup tab") activeTab = "bank";
    else if (change === "connection")
      f.context.connection = { ...f.context.connection };
    else {
      f.context.installationToken = "replacement";
      f.context.durableInstallationToken = "replacement";
    }
    pending.resolve(next.handle);
    await assert.rejects(choosing, {
      code: "SINGLE_FILE_CONTEXT_CHANGED",
    });
    assert.equal(f.getStored().connectionId, previous.connectionId);
    assert.equal(f.contents, contents);
    assert.equal(f.writes, 1);
    assert.equal(next.writes, 0);
    assert.equal(next.contents, "");
    assert.notEqual(vm.runInContext("singleFileTimer", f.context), null);
  });

test("an abandoned picker preserves the restored installation's new file configuration", async () => {
  const f = fixture(),
    next = fixture();
  f.context.installationToken = "original";
  f.context.durableInstallationToken = "original";
  f.context.readRecord = async (store) =>
    store === "records"
      ? { value: { token: f.context.durableInstallationToken } }
      : f.getStored();
  await f.context.chooseSingleFile();
  const contents = f.contents,
    pending = deferredFileAction();
  f.context.window.showSaveFilePicker = () => pending.promise;
  const choosing = f.context.chooseSingleFile();
  f.context.connection = { ...f.context.connection };
  f.context.installationToken = "restored";
  f.context.durableInstallationToken = "restored";
  const restored = {
    key: "EduManager.singleFile",
    connectionId: "restored-file",
    handle: next.handle,
    suspension: "restore",
  };
  f.setStored(restored);
  f.context.restoredFileForAudit = restored;
  vm.runInContext(
    "pauseSingleFile(); singleFile = restoredFileForAudit",
    f.context,
  );
  pending.resolve(next.handle);
  await assert.rejects(choosing, { code: "SINGLE_FILE_CONTEXT_CHANGED" });
  assert.equal(f.getStored().connectionId, restored.connectionId);
  assert.equal(vm.runInContext("singleFile", f.context), restored);
  assert.equal(vm.runInContext("singleFileTimer", f.context), null);
  assert.equal(f.contents, contents);
  assert.equal(next.writes, 0);
  assert.equal(next.contents, "");
});

test("navigation during destination reading preserves the existing connection and its active timer", async () => {
  const f = fixture(),
    next = fixture();
  f.context.state = { view: "backups" };
  await f.context.chooseSingleFile();
  const previous = f.getStored(),
    contents = f.contents,
    reading = deferredFileAction(),
    entered = deferredFileAction();
  next.replaceContents(contents);
  const getFile = next.handle.getFile;
  next.handle.getFile = async () => {
    const file = await getFile();
    file.text = () => {
      entered.resolve();
      return reading.promise;
    };
    return file;
  };
  let confirmations = 0;
  f.context.confirm = () => {
    confirmations++;
    return true;
  };
  f.context.window.showSaveFilePicker = async () => next.handle;
  const choosing = f.context.chooseSingleFile();
  await entered.promise;
  f.context.state.view = "schools";
  reading.resolve(contents);
  await assert.rejects(choosing, { code: "SINGLE_FILE_CONTEXT_CHANGED" });
  assert.equal(confirmations, 0);
  assert.equal(f.getStored().connectionId, previous.connectionId);
  assert.equal(f.contents, contents);
  assert.equal(next.contents, contents);
  assert.equal(next.writes, 0);
  assert.notEqual(vm.runInContext("singleFileTimer", f.context), null);
});

for (const connected of [false, true])
  test(`file selection compares the original ${connected ? "connected" : "disconnected"} configuration inside its transaction`, async () => {
    const f = fixture(),
      next = fixture();
    if (connected) await f.context.chooseSingleFile();
    const contents = f.contents,
      previous = vm.runInContext("singleFile", f.context),
      originalTransaction = f.context.connection.transaction;
    let replaced = false;
    f.context.connection.transaction = (...args) => {
      if (!replaced) {
        replaced = true;
        f.setStored({
          key: "EduManager.singleFile",
          connectionId: "newer-peer-file",
          handle: next.handle,
        });
      }
      return originalTransaction(...args);
    };
    f.context.window.showSaveFilePicker = async () => next.handle;
    await assert.rejects(f.context.chooseSingleFile(), {
      code: "SINGLE_FILE_CONNECTION_CHANGED",
    });
    assert.equal(f.getStored().connectionId, "newer-peer-file");
    assert.equal(vm.runInContext("singleFile", f.context), previous);
    assert.equal(f.contents, contents);
    assert.equal(next.contents, "");
    assert.equal(next.writes, 0);
    assert.equal(
      vm.runInContext("singleFileTimer !== null", f.context),
      connected,
    );
  });

for (const permission of ["granted", "denied"])
  test(`an abandoned ${permission} permission request neither writes nor pauses the existing automatic backup`, async () => {
    const f = fixture();
    f.context.state = { view: "backups" };
    await f.context.chooseSingleFile();
    const previous = f.getStored(),
      contents = f.contents,
      pending = deferredFileAction();
    f.handle.requestPermission = () => pending.promise;
    const saving = f.context.resumeSingleFile();
    f.context.state.view = "schools";
    pending.resolve(permission);
    await assert.rejects(saving, { code: "SINGLE_FILE_CONTEXT_CHANGED" });
    assert.equal(f.getStored().connectionId, previous.connectionId);
    assert.equal(f.contents, contents);
    assert.equal(f.writes, 1);
    assert.notEqual(vm.runInContext("singleFileTimer", f.context), null);
    assert.equal(
      vm.runInContext("singleFilePermissionNeeded", f.context),
      false,
    );
  });

test("a manual disconnect abandoned before its storage callback preserves the configuration and restarts its prior timer", async () => {
  const f = fixture();
  f.context.state = { view: "backups" };
  await f.context.chooseSingleFile();
  const previous = f.getStored(),
    contents = f.contents,
    stopping = f.context.disableSingleFile();
  f.context.state.view = "schools";
  await assert.rejects(stopping, { code: "SINGLE_FILE_CONTEXT_CHANGED" });
  assert.equal(f.getStored().connectionId, previous.connectionId);
  assert.equal(
    vm.runInContext("singleFile", f.context).connectionId,
    previous.connectionId,
  );
  assert.equal(f.contents, contents);
  assert.equal(f.writes, 1);
  assert.notEqual(vm.runInContext("singleFileTimer", f.context), null);
});

test("background automatic backups remain active after leaving the backup page", async () => {
  const f = fixture();
  f.context.state = { view: "backups" };
  await f.context.chooseSingleFile();
  f.context.state.view = "schools";
  f.context.sourceValue++;
  await f.tick();
  assert.equal(f.writes, 2);
  assert.equal(
    JSON.parse(f.contents).stores.records[0].value,
    f.context.sourceValue,
  );
  assert.notEqual(vm.runInContext("singleFileTimer", f.context), null);
});

for (const action of ["choose", "save"])
  for (const phase of ["snapshot", "stream"])
    test(`a manual ${action} abandoned during its ${phase} preserves files, configuration and the previous automatic timer`, async () => {
      const f = fixture(),
        next = fixture();
      f.context.state = { view: "backups" };
      await f.context.chooseSingleFile();
      const previous = f.getStored(),
        contents = f.contents,
        pending = deferredFileAction(),
        entered = deferredFileAction(),
        destination = action === "choose" ? next : f;
      if (action === "choose")
        f.context.window.showSaveFilePicker = async () => next.handle;
      if (phase === "snapshot") {
        const snapshot = f.context.snapshotInstallation;
        f.context.snapshotInstallation = async (...args) => {
          entered.resolve();
          await pending.promise;
          return snapshot(...args);
        };
      } else {
        const open = destination.handle.createWritable;
        destination.handle.createWritable = async () => {
          const stream = await open();
          return {
            ...stream,
            async write(value) {
              await stream.write(value);
              entered.resolve();
              await pending.promise;
            },
          };
        };
      }
      const operation =
        action === "choose"
          ? f.context.chooseSingleFile()
          : f.context.resumeSingleFile();
      await entered.promise;
      f.context.state.view = "schools";
      pending.resolve();
      await assert.rejects(operation, { code: "SINGLE_FILE_CONTEXT_CHANGED" });
      assert.equal(f.getStored().connectionId, previous.connectionId);
      assert.equal(
        vm.runInContext("singleFile", f.context).connectionId,
        previous.connectionId,
      );
      assert.equal(f.contents, contents);
      assert.equal(f.writes, 1);
      assert.equal(next.contents, "");
      assert.equal(next.writes, 0);
      assert.notEqual(vm.runInContext("singleFileTimer", f.context), null);
      assert.equal(vm.runInContext("singleFileFailure", f.context), false);
      if (phase === "stream") assert.equal(destination.aborts, 1);
    });

test("returning to the school tab does not revive a pending picker from its earlier visit", async () => {
  const f = fixture(),
    next = fixture();
  f.context.state = { view: "backups" };
  let generation = 0;
  f.context.backupHubSession = {
    captureTab: () => {
      const captured = generation;
      return () => captured === generation;
    },
  };
  await f.context.chooseSingleFile();
  const previous = f.getStored(),
    pending = deferredFileAction();
  f.context.window.showSaveFilePicker = () => pending.promise;
  const choosing = f.context.chooseSingleFile();
  generation += 2;
  pending.resolve(next.handle);
  await assert.rejects(choosing, { code: "SINGLE_FILE_CONTEXT_CHANGED" });
  assert.equal(f.getStored().connectionId, previous.connectionId);
  assert.equal(next.writes, 0);
  assert.notEqual(vm.runInContext("singleFileTimer", f.context), null);
});

test("a bank permission retry carries the banner page's lifetime without coupling to the school file", async () => {
  const f = fixture(),
    pending = deferredFileAction();
  f.context.state = { view: "schools" };
  f.context.document.querySelector = () => null;
  let supplied,
    calls = 0;
  f.context.EduQuestionBankFileBackup = {
    service: {
      supported: () => true,
      state: () => ({ state: "permission" }),
      saveNow(approval, options) {
        assert.equal(approval, undefined);
        supplied = options;
        calls++;
        return pending.promise.then(() => options.isCurrent());
      },
    },
  };
  const saving = f.context.renewQuestionBankFilePermission();
  assert.equal(calls, 1, "request stays in the explicit click gesture");
  assert.equal(supplied.isCurrent(), true);
  f.context.temporarySchoolFile = { connectionId: "school-file" };
  vm.runInContext("singleFile = temporarySchoolFile", f.context);
  assert.equal(
    supplied.isCurrent(),
    true,
    "school connection remains independent",
  );
  f.context.state.view = "classes";
  pending.resolve();
  assert.equal(await saving, false);
  assert.equal(f.writes, 0);
  assert.equal(f.getStored(), null);
});

for (const tab of ["school", "bank"])
  test(`the bank permission banner remains usable from the active ${tab} backup tab and expires when that tab changes`, () => {
    const f = fixture();
    f.context.state = { view: "backups", backupTab: tab };
    f.context.document.querySelector = () => null;
    let generation = 0,
      supplied;
    f.context.backupHubSession = {
      captureTab(expected) {
        assert.equal(expected, tab);
        const captured = generation;
        return () => captured === generation;
      },
    };
    f.context.EduQuestionBankFileBackup = {
      service: {
        supported: () => true,
        state: () => ({ state: "permission" }),
        saveNow(approval, options) {
          assert.equal(approval, undefined);
          supplied = options;
          return true;
        },
      },
    };
    assert.equal(f.context.renewQuestionBankFilePermission(), true);
    assert.equal(supplied.isCurrent(), true);
    generation++;
    assert.equal(supplied.isCurrent(), false);
    assert.equal(f.writes, 0);
  });

for (const action of ["choose", "save"])
  test(`a manual ${action} interrupted after close starts reports its partial file result explicitly`, async () => {
    const f = fixture(),
      next = fixture();
    f.context.state = { view: "backups" };
    await f.context.chooseSingleFile();
    const previous = f.getStored(),
      pending = deferredFileAction(),
      entered = deferredFileAction(),
      destination = action === "choose" ? next : f,
      open = destination.handle.createWritable;
    if (action === "choose")
      f.context.window.showSaveFilePicker = async () => next.handle;
    destination.handle.createWritable = async () => {
      const stream = await open();
      return {
        ...stream,
        async close() {
          entered.resolve();
          await pending.promise;
          return stream.close();
        },
      };
    };
    const operation =
      action === "choose"
        ? f.context.chooseSingleFile()
        : f.context.resumeSingleFile();
    await entered.promise;
    f.context.state.view = "schools";
    pending.resolve();
    await assert.rejects(operation, (error) => {
      assert.equal(error.code, "SINGLE_FILE_CONTEXT_CHANGED");
      assert.equal(error.fileCommitStarted, true);
      assert.match(error.message, /ممکن است فایل تغییر کرده باشد/);
      return true;
    });
    assert.equal(
      JSON.parse(destination.contents).format,
      "EduManager.FullBackup",
    );
    assert.equal(destination.writes, action === "choose" ? 1 : 2);
    assert.equal(f.getStored().connectionId, previous.connectionId);
    assert.equal(
      f.deliveries.length,
      1,
      "the interrupted write is never reported as delivered",
    );
    assert.equal(vm.runInContext("singleFileTimer", f.context), null);
  });

for (const action of ["picker", "permission", "snapshot"])
  test(`a late ${action} rejection from an abandoned manual action cannot fail the healthy existing backup`, async () => {
    const f = fixture(),
      next = fixture();
    f.context.state = { view: "backups" };
    await f.context.chooseSingleFile();
    const previous = f.getStored(),
      contents = f.contents,
      entered = deferredFileAction();
    let reject;
    const pending = new Promise((_resolve, fail) => {
      reject = fail;
    });
    let operation;
    if (action === "picker") {
      f.context.window.showSaveFilePicker = () => pending;
      operation = f.context.chooseSingleFile();
    } else if (action === "permission") {
      f.handle.requestPermission = () => pending;
      operation = f.context.resumeSingleFile();
    } else {
      f.context.window.showSaveFilePicker = async () => next.handle;
      f.context.snapshotInstallation = () => {
        entered.resolve();
        return pending;
      };
      operation = f.context.chooseSingleFile();
      await entered.promise;
    }
    f.context.state.view = "schools";
    reject(Error("late file failure"));
    await assert.rejects(operation, { code: "SINGLE_FILE_CONTEXT_CHANGED" });
    assert.equal(f.getStored().connectionId, previous.connectionId);
    assert.equal(f.contents, contents);
    assert.equal(next.writes, 0);
    assert.notEqual(vm.runInContext("singleFileTimer", f.context), null);
    assert.equal(vm.runInContext("singleFileFailure", f.context), false);
  });

async function restoredFileFixture() {
  const original = fixture(),
    source = fixture();
  await original.context.chooseSingleFile();
  const previous = original.contents;
  const text = JSON.stringify(await original.context.snapshotInstallation());
  source.replaceContents(text);
  source.handle.name = "Classyar-Classroom(2).json";
  const file = await source.handle.getFile();
  original.context.workspace = { id: "restored-workspace" };
  original.context.installationToken = "";
  const target = {
    connectionId: "restored-source",
    handle: source.handle,
    modified: file.lastModified,
    size: file.size,
    savedAt: "",
    suspension: "restore-source",
    restoreSourceHash: await original.context.singleFileRestoreHash(text),
  };
  original.context.target = target;
  vm.runInContext(
    "pauseSingleFile(); singleFile = target; singleFileSavedSource = null;",
    original.context,
  );
  original.setStored({ key: "EduManager.singleFile", ...target });
  return { original, source, target, previous, text, file };
}

test("restore continuation writes and polls only its selected source, leaving the old connected file unchanged", async () => {
  const { original, source, target, previous } = await restoredFileFixture();
  const writesBefore = original.writes;
  assert.equal(
    await original.context.continueRestoredSingleFile(
      target,
      Promise.resolve(true),
    ),
    true,
  );
  assert.equal(original.writes, writesBefore);
  assert.equal(original.contents, previous);
  assert.equal(source.writes, 1);
  assert.equal(original.getStored().handle, source.handle);
  assert.ok(original.getStored().savedAt);
  assert.equal(original.getStored().suspension, undefined);
  assert.equal(
    original.getStored().restoreSourceHash,
    await original.context.singleFileRestoreHash(source.contents),
  );
  original.context.sourceValue++;
  await original.tick();
  assert.equal(source.writes, 2);
  assert.equal(original.contents, previous);
});

test("permission refusal restores a pending source and save-now grants only that new source without an old-file overwrite prompt", async () => {
  const { original, source, target, previous } = await restoredFileFixture();
  assert.equal(
    await original.context.continueRestoredSingleFile(
      target,
      Promise.resolve(false),
    ),
    false,
  );
  assert.equal(original.getStored().handle, source.handle);
  assert.equal(source.writes, 0);
  assert.equal(original.contents, previous);
  assert.equal(
    vm.runInContext("singleFilePermissionNeeded", original.context),
    true,
  );
  original.context.confirm = () => {
    throw Error("Restore source has already been explicitly approved");
  };
  assert.equal(await original.context.resumeSingleFile(), true);
  assert.equal(source.writes, 1);
  assert.equal(original.contents, previous);
});

test("same-size and same-timestamp source mutation after the final connection check never opens a restore-source stream", async () => {
  const { original, source, target, previous, text, file } =
    await restoredFileFixture();
  let reads = 0,
    streams = 0;
  const writable = source.handle.createWritable;
  source.handle.createWritable = (...args) => {
    streams++;
    return writable(...args);
  };
  const changed = text.replace('"value":1', '"value":2');
  assert.notEqual(changed, text);
  assert.equal(changed.length, text.length);
  source.handle.getFile = async () => ({
    ...file,
    text: async () => (++reads >= 3 ? changed : text),
  });
  assert.equal(
    await original.context.continueRestoredSingleFile(
      target,
      Promise.resolve(true),
    ),
    false,
  );
  assert.equal(streams, 0);
  assert.equal(source.writes, 0);
  assert.equal(original.contents, previous);
  assert.equal(original.context.ready, true);
  assert.equal(original.context.blocked, false);
  assert.equal(original.getStored().suspension, "restore-source");
});

test("disk failure while continuing a successful restore leaves the restored database usable and never resumes the old file", async () => {
  const { original, source, target, previous } = await restoredFileFixture();
  source.failWrites();
  assert.equal(
    await original.context.continueRestoredSingleFile(
      target,
      Promise.resolve(true),
    ),
    false,
  );
  assert.equal(original.context.ready, true);
  assert.equal(original.context.blocked, false);
  assert.equal(original.contents, previous);
  assert.equal(source.writes, 0);
  assert.equal(original.getStored().handle, source.handle);
  assert.equal(vm.runInContext("singleFileTimer", original.context), null);
});

test("a stale post-restore permission completion cannot write or resume either file", async () => {
  const { original, source, target, previous } = await restoredFileFixture();
  let allow;
  const pending = original.context.continueRestoredSingleFile(
    target,
    new Promise((resolve) => {
      allow = resolve;
    }),
  );
  original.context.installationToken = "replacement";
  allow(true);
  assert.equal(await pending, false);
  assert.equal(source.writes, 0);
  assert.equal(original.contents, previous);
  assert.equal(vm.runInContext("singleFileTimer", original.context), null);
});

test("restored-source permission never approves a later whole-data loss without separate replacement consent", async () => {
  const { original, source, target, previous } = await restoredFileFixture();
  const backup = {
    format: "EduManager.FullBackup",
    stores: {
      records: [
        {
          logical: "class:source",
          value: { students: Array.from({ length: 12 }, (_, id) => ({ id })) },
        },
      ],
    },
  };
  const text = JSON.stringify(backup);
  source.replaceContents(text);
  const file = await source.handle.getFile();
  Object.assign(target, {
    modified: file.lastModified,
    size: file.size,
    restoreSourceHash: await original.context.singleFileRestoreHash(text),
    contentBaseline:
      original.context.EduSingleFilePolicy.contentBaseline(backup),
  });
  original.setStored({ key: "EduManager.singleFile", ...target });
  // The currently restored installation has since lost its educational data.
  assert.equal(
    await original.context.continueRestoredSingleFile(
      target,
      Promise.resolve(true),
    ),
    false,
  );
  assert.equal(source.writes, 0);
  assert.equal(source.contents, text);
  assert.equal(original.contents, previous);
  assert.equal(original.getStored().suspension, "source-drop");
  let asked = 0;
  original.context.confirm = () => {
    asked++;
    return false;
  };
  assert.equal(await original.context.resumeSingleFile(), false);
  assert.equal(asked, 1);
  assert.equal(source.writes, 0);
});

async function pinSingleFileMetadata(f) {
  const file = await f.handle.getFile();
  f.handle.getFile = async () => {
    const text = f.contents;
    return { ...file, text: async () => text };
  };
  return file;
}

test("every successful classroom write persists the exact confirmed content fingerprint", async () => {
  const f = fixture();
  await f.context.chooseSingleFile();
  const initialHash = f.getStored().contentHash;
  assert.equal(initialHash, await f.context.singleFileRestoreHash(f.contents));
  f.context.sourceValue = 2;
  assert.equal(await f.context.syncSingleFile(), true);
  assert.notEqual(f.getStored().contentHash, initialHash);
  assert.equal(
    f.getStored().contentHash,
    await f.context.singleFileRestoreHash(f.contents),
  );
});

for (const force of [false, true])
  for (const changedSource of [false, true])
    test(`same-metadata external content cannot pass force=${force}, changed-source=${changedSource}`, async () => {
      const f = fixture();
      await f.context.chooseSingleFile();
      const before = f.contents,
        fingerprint = f.getStored().contentHash,
        changed = before.replace('"value":1', '"value":9');
      assert.notEqual(changed, before);
      assert.equal(changed.length, before.length);
      await pinSingleFileMetadata(f);
      f.replaceContents(changed);
      if (changedSource) f.context.sourceValue = 2;
      let streams = 0;
      const create = f.handle.createWritable;
      f.handle.createWritable = (...args) => {
        streams++;
        return create(...args);
      };
      assert.equal(await f.context.syncSingleFile({ force }), false);
      assert.equal(streams, 0);
      assert.equal(f.writes, 1);
      assert.equal(f.contents, changed);
      assert.equal(f.getStored().contentHash, fingerprint);
      assert.equal(vm.runInContext("singleFileFailure", f.context), true);
      assert.match(
        vm.runInContext("singleFileMessage", f.context),
        /محتوای فایل.*بیرون/,
      );
    });

for (const force of [false, true])
  test(`a same-metadata change during the final connection check cannot pass force=${force}`, async () => {
    const f = fixture();
    await f.context.chooseSingleFile();
    const before = f.contents,
      changed = before.replace('"value":1', '"value":9');
    await pinSingleFileMetadata(f);
    if (force) f.context.sourceValue = 2;
    const read = f.context.readRecord;
    let checks = 0;
    f.context.readRecord = async (...args) => {
      const value = await read(...args);
      if (args[0] === "drafts" && ++checks === (force ? 3 : 2))
        f.replaceContents(changed);
      return value;
    };
    assert.equal(await f.context.syncSingleFile({ force }), false);
    assert.ok(checks >= (force ? 3 : 2));
    assert.equal(f.writes, 1);
    assert.equal(f.contents, changed);
  });

test("selection fingerprints its initial destination before asynchronous connection publication", async () => {
  const f = fixture(),
    initial = JSON.stringify(await f.context.snapshotInstallation()),
    changed = initial.replace('"value":1', '"value":9');
  f.replaceContents(initial);
  await pinSingleFileMetadata(f);
  const persist = f.context.persistSingleFile;
  f.context.persistSingleFile = async (...args) => {
    const result = await persist(...args);
    f.replaceContents(changed);
    return result;
  };
  assert.equal(await f.context.chooseSingleFile(), false);
  assert.equal(f.writes, 0);
  assert.equal(f.contents, changed);
  assert.equal(f.getStored().savedAt, "");
  assert.equal(
    f.getStored().contentHash,
    await f.context.singleFileRestoreHash(initial),
  );
});

async function legacyUnverifiedFileFixture() {
  const f = fixture();
  await f.context.chooseSingleFile();
  const stored = f.getStored();
  delete stored.contentHash;
  delete stored.restoreSourceHash;
  f.setStored(stored);
  await f.context.restoreSingleFile();
  return f;
}

test("legacy connections without a byte fingerprint never adopt file contents during startup or automatic saving", async () => {
  const f = await legacyUnverifiedFileFixture(),
    before = f.contents;
  assert.equal(f.writes, 1);
  assert.equal(f.getStored().contentHash, undefined);
  assert.equal(vm.runInContext("singleFileTimer", f.context), null);
  assert.equal(await f.context.syncSingleFile({ force: false }), false);
  assert.equal(f.writes, 1);
  assert.equal(f.contents, before);
  assert.equal(f.getStored().contentHash, undefined);
  assert.match(vm.runInContext("singleFileMessage", f.context), /اتصال قدیمی/);
});

test("an old connection requires explicit file-named replacement consent before its first fingerprinted write", async () => {
  const f = await legacyUnverifiedFileFixture(),
    before = f.contents;
  let confirmations = 0;
  f.context.confirm = (message) => {
    confirmations++;
    assert.ok(message.includes(f.handle.name));
    assert.match(message, /جایگزین/);
    return false;
  };
  assert.equal(await f.context.resumeSingleFile(), false);
  assert.equal(confirmations, 1);
  assert.equal(f.contents, before);
  assert.equal(f.writes, 1);
  assert.equal(f.getStored().contentHash, undefined);
  f.context.confirm = () => true;
  f.context.sourceValue = 2;
  assert.equal(await f.context.resumeSingleFile(), true);
  assert.equal(f.writes, 2);
  assert.equal(JSON.parse(f.contents).stores.records[0].value, 2);
  assert.equal(
    f.getStored().contentHash,
    await f.context.singleFileRestoreHash(f.contents),
  );
});

test("an external same-metadata edit after approving an old connection is not adopted or overwritten", async () => {
  const f = await legacyUnverifiedFileFixture(),
    changed = f.contents.replace('"value":1', '"value":9');
  await pinSingleFileMetadata(f);
  f.context.confirm = () => {
    f.replaceContents(changed);
    return true;
  };
  assert.equal(await f.context.resumeSingleFile(), false);
  assert.equal(f.writes, 1);
  assert.equal(f.contents, changed);
  assert.equal(f.getStored().contentHash, undefined);
});

test("abandoning an old connection approval cannot persist a newly trusted fingerprint", async () => {
  const f = await legacyUnverifiedFileFixture(),
    before = f.contents;
  f.context.confirm = () => {
    f.context.state.view = "reports";
    return true;
  };
  await assert.rejects(f.context.resumeSingleFile(), {
    code: "SINGLE_FILE_CONTEXT_CHANGED",
  });
  assert.equal(f.writes, 1);
  assert.equal(f.contents, before);
  assert.equal(f.getStored().contentHash, undefined);
});

test("failed old-connection enrollment keeps its file and unverified configuration until a separately approved retry", async () => {
  const f = await legacyUnverifiedFileFixture(),
    before = f.contents;
  const create = f.handle.createWritable;
  let fail = true;
  f.handle.createWritable = (...args) => {
    if (fail) throw Error("Synthetic disk failure");
    return create(...args);
  };
  f.context.confirm = () => true;
  assert.equal(await f.context.resumeSingleFile(), false);
  assert.equal(f.writes, 1);
  assert.equal(f.contents, before);
  assert.equal(f.getStored().contentHash, undefined);
  fail = false;
  f.context.confirm = () => false;
  assert.equal(await f.context.resumeSingleFile(), false);
  assert.equal(f.writes, 1);
  f.context.confirm = () => true;
  assert.equal(await f.context.resumeSingleFile(), true);
  assert.equal(f.writes, 2);
  assert.equal(
    f.getStored().contentHash,
    await f.context.singleFileRestoreHash(f.contents),
  );
});

for (const [label, change] of [
  ["disconnect", "singleFile = null"],
  ["connection replacement", "connection = {}"],
  ["installation replacement", "globalThis.installationToken = 'replacement'"],
  ["reset", "resetBusy = true"],
])
  test(`a no-op verification cannot report success after ${label} during its final digest`, async () => {
    const f = fixture();
    await f.context.chooseSingleFile();
    const before = f.contents,
      delivered = f.deliveries.length,
      hash = f.context.singleFileRestoreHash;
    f.context.singleFileRestoreHash = async (text) => {
      const digest = await hash(text);
      vm.runInContext(change, f.context);
      return digest;
    };
    assert.equal(await f.context.syncSingleFile({ force: false }), false);
    assert.equal(f.writes, 1);
    assert.equal(f.contents, before);
    assert.equal(f.deliveries.length, delivered);
  });
