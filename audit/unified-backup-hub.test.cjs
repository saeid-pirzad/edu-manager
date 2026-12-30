"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function fixture() {
  let release,
    hidden = true,
    checks = 0,
    clicks = 0,
    hub = null;
  const body = { firstChild: { id: "original-content" } },
    app = { firstChild: { id: "original-page" } },
    modal = { classList: { contains: () => hidden } },
    listeners = new Map(),
    input = {
      click: () => clicks++,
      addEventListener: (type, listener) => listeners.set(type, listener),
      removeEventListener: (type) => listeners.delete(type),
    },
    shown = [];
  const context = vm.createContext({
    state: { view: "schools" },
    writer: new Promise((resolve) => {
      release = resolve;
    }),
    window: { EduQuestionBankUI: { isPageActive: () => false } },
    document: {
      getElementById: (id) =>
        id === "modal"
          ? modal
          : id === "modalBody"
            ? body
            : id === "app"
              ? app
              : id === "backupHub"
                ? hub
                : id === "importFile"
                  ? input
                  : null,
    },
    preserveAsyncTarget: () => () => checks++,
    esc: String,
    lastExternalBackupLabel: () => "هنوز پشتیبانی دریافت نشده است.",
    singleFilePanel: () => "<details>automatic file</details>",
    render: () => {
      shown.push({ view: context.state.view, tab: context.state.backupTab });
      return false;
    },
  });
  vm.runInContext(
    fs.readFileSync(
      path.join(__dirname, "../src/workspace/backups/period-import.js"),
      "utf8",
    ),
    context,
  );
  return {
    context,
    body,
    app,
    shown,
    release,
    checks: () => checks,
    clicks: () => clicks,
    hide: (value) => (hidden = value),
    hub: (value) => (hub = value),
    cancel: () => listeners.get("cancel")?.(),
  };
}

test("a delayed backup opener does not replace newer modal content", async () => {
  const f = fixture(),
    pending = f.context.openBackups();
  f.body.firstChild = { id: "newer-modal" };
  f.release();
  await pending;
  assert.equal(f.checks(), 1);
  assert.equal(f.shown.length, 0);
});

test("a delayed backup opener does not reopen a modal the user closed", async () => {
  const f = fixture();
  f.hide(false);
  const pending = f.context.openBackups();
  f.hide(true);
  f.release();
  await pending;
  assert.equal(f.shown.length, 0);
});

test("a delayed backup opener preserves navigation to a newer page", async () => {
  const f = fixture(),
    pending = f.context.openBackups();
  f.app.firstChild = { id: "reports-page" };
  f.release();
  await pending;
  assert.equal(f.shown.length, 0);
});

test("only the latest queued backup request can present a hub", async () => {
  const f = fixture(),
    first = f.context.openBackups({ tab: "school" }),
    second = f.context.openBackups({ tab: "bank" });
  f.release();
  await Promise.all([first, second]);
  assert.equal(f.checks(), 2);
  assert.equal(f.shown.length, 1);
  assert.equal(f.shown[0].view, "backups");
  assert.equal(f.shown[0].tab, "bank");
});

test("reopening the active backup page defaults to school and honors an explicit bank target without rerendering", async () => {
  const f = fixture(),
    selected = [];
  f.context.state = { view: "backups", backupTab: "bank" };
  f.context.existingHub = {
    isCurrent: () => true,
    selectTab: (tab) => selected.push(tab),
  };
  vm.runInContext("backupHubSession=existingHub", f.context);
  const opening = f.context.openBackups();
  f.release();
  await opening;
  await f.context.openBackups({ tab: "bank" });
  assert.deepEqual(selected, ["school", "bank"]);
  assert.equal(f.shown.length, 0);
});

test("navigation refused by the existing editor guard does not dispose the active hub", async () => {
  const f = fixture();
  let disposals = 0;
  f.context.existingHub = {
    isCurrent: () => false,
    dispose: () => disposals++,
  };
  vm.runInContext("backupHubSession=existingHub", f.context);
  const pending = f.context.openBackups();
  f.release();
  await pending;
  assert.equal(f.shown.length, 1);
  assert.equal(disposals, 0);
  assert.equal(
    vm.runInContext("backupHubSession===existingHub", f.context),
    true,
  );
});

test("school restore selection requires the live school panel and captures its lifetime before clicking", () => {
  const f = fixture();
  let current = false,
    generation = 0;
  f.hub({});
  f.hide(false);
  f.context.session = {
    isCurrent: (scope) => !scope || (current && scope === "school"),
    captureTab: (scope) => {
      const captured = generation;
      return () => current && scope === "school" && captured === generation;
    },
  };
  vm.runInContext("backupHubSession=session", f.context);
  assert.throws(() => f.context.chooseBackupImport(), /اطلاعات مدرسه/);
  assert.equal(f.clicks(), 0);
  current = true;
  f.context.chooseBackupImport();
  assert.equal(f.clicks(), 1);
  assert.equal(
    vm.runInContext("backupHubImportOrigin.isCurrent()", f.context),
    true,
  );
  current = false;
  generation++;
  assert.equal(
    vm.runInContext("backupHubImportOrigin.isCurrent()", f.context),
    false,
  );
  current = true;
  assert.equal(
    vm.runInContext("backupHubImportOrigin.isCurrent()", f.context),
    false,
    "returning to the same panel must not revive its abandoned file picker",
  );
  f.cancel();
  assert.equal(
    vm.runInContext("backupHubImportOrigin===null", f.context),
    true,
  );
});

test("a backup tab action lease expires permanently after a real tab switch", () => {
  const f = fixture(),
    panels = {
      school: {},
      bank: { replaceChildren() {} },
    },
    tabs = ["school", "bank"].map((tab) => ({
      dataset: { backupTab: tab },
      setAttribute() {},
      focus() {},
    })),
    root = {
      isConnected: true,
      querySelectorAll: () => tabs,
      addEventListener() {},
      removeEventListener() {},
    },
    host = {};
  const originalGetElement = f.context.document.getElementById;
  f.context.document.getElementById = (id) =>
    ({
      backupPageHost: host,
      backupHub: root,
      backupSchoolPanel: panels.school,
      backupBankPanel: panels.bank,
    })[id] || originalGetElement(id);
  f.context.state = { view: "backups", backupTab: "school" };
  f.context.connection = {};
  f.context.workspace = { id: "period" };
  f.context.backupShareSession = null;
  f.context.paintSingleFileBanner = () => {};
  f.context.MutationObserver = class {
    observe() {}
    disconnect() {}
  };
  f.context.window.EduQuestionBankBackupUI = { mount: () => () => {} };
  f.context.mountBackupHubPage();
  const captured = vm.runInContext(
    "backupHubSession.captureTab('school')",
    f.context,
  );
  assert.equal(captured(), true);
  vm.runInContext("backupHubSession.selectTab('school')", f.context);
  assert.equal(captured(), true, "selecting the current tab keeps its lease");
  vm.runInContext("backupHubSession.selectTab('bank')", f.context);
  assert.equal(captured(), false);
  vm.runInContext("backupHubSession.selectTab('school')", f.context);
  assert.equal(captured(), false, "an abandoned action cannot be revived");
  const fresh = vm.runInContext(
    "backupHubSession.captureTab('school')",
    f.context,
  );
  assert.equal(fresh(), true);
  root.isConnected = false;
  assert.equal(fresh(), false);
});
