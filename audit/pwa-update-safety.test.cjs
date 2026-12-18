"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const deferred = () => {
    let resolve, reject;
    const promise = new Promise((yes, no) => {
      resolve = yes;
      reject = no;
    });
    return { promise, resolve, reject };
  },
  tick = () => new Promise((resolve) => setImmediate(resolve));
async function fixture({ protocol = "https:" } = {}) {
  const handlers = new Map(),
    timers = new Map(),
    channels = [],
    elements = new Map(),
    effects = [],
    element = () => ({
      dataset: {},
      disabled: false,
      hidden: false,
      inert: false,
      textContent: "",
      title: "",
      isConnected: true,
      closest: () => null,
      getClientRects: () => [{}],
      focus() {},
      label: { textContent: "" },
      set id(value) {
        elements.set(value, this);
      },
      append(child) {
        child.parentElement = this;
      },
      querySelector(selector) {
        if (selector === "span") return this.label;
        if (selector.startsWith("#")) return lookup(selector.slice(1));
        if (selector.endsWith(".workspace-tool-actions"))
          return lookup("tools");
        if (selector.endsWith(".login-box")) return lookup("header");
        return null;
      },
      setAttribute(name, value) {
        this[name] = value;
      },
    }),
    lookup = (id) => {
      if (!elements.has(id)) elements.set(id, element());
      return elements.get(id);
    },
    registration = {
      waiting: { postMessage: (message) => effects.push(message.type) },
      update: async () => {},
      addEventListener() {},
    },
    c = vm.createContext({
      workspace: { id: "first" },
      connection: {},
      busy: 0,
      drafts: new Map(),
      writer: Promise.resolve(),
      draftWriter: Promise.resolve(),
      singleFileWriting: null,
      draftWritesPending: 0,
      draftRecoveryFailed: false,
      assertWorkspaceReadable() {},
      flushDrafts: async () => {},
      assessmentContext: { hasDrafts: () => false },
      hasRecordEditorChanges: () => false,
      location: { protocol, reload: () => effects.push("reload") },
      isSecureContext: true,
      MessageChannel: class {
        constructor() {
          this.port1 = {
            onmessage: null,
            closed: false,
            close() {
              this.closed = true;
            },
          };
          this.port2 = { receiver: this.port1 };
          channels.push(this);
        }
      },
      matchMedia: () => ({ matches: false }),
      EduIcons: { html: () => "" },
      localStorage: { getItem: () => "seen" },
      navigator: {
        onLine: true,
        serviceWorker: {
          register: async () => registration,
          ready: Promise.resolve(),
          addEventListener: (name, callback) => handlers.set(name, callback),
        },
      },
      document: {
        body: { append() {} },
        createElement: element,
        getElementById: lookup,
        addEventListener() {},
      },
      addEventListener: (name, callback) => handlers.set(name, callback),
      confirm: () => {
        effects.push("confirm");
        return true;
      },
      setTimeout: (callback, delay) => {
        const id = timers.size + 1;
        timers.set(id, { callback, delay });
        return id;
      },
      clearTimeout() {},
    });
  c.window = c;
  vm.runInContext(
    fs.readFileSync(
      path.join(__dirname, "../src/services/update-preparation.js"),
      "utf8",
    ),
    c,
  );
  vm.runInContext(
    fs.readFileSync(
      path.join(__dirname, "../src/workspace/core/public-api.js"),
      "utf8",
    ),
    c,
  );
  let prepares = 0;
  c.EduV24 = {
    prepareForUpdate: async () => {
      prepares++;
      return c.prepareForUpdate();
    },
  };
  vm.runInContext(
    fs.readFileSync(
      path.join(__dirname, "../src/pwa/install-update.js"),
      "utf8",
    ),
    c,
  );
  await handlers.get("load")();
  return {
    c,
    effects,
    channels,
    elements,
    registration,
    handlers,
    timers,
    update: () => elements.get("mobileUpdate").onclick(),
    prepares: () => prepares,
  };
}
for (const kind of ["writer", "draftWriter", "singleFileWriting"])
  test("PWA activation waits for the actual " + kind + " promise", async () => {
    const f = await fixture(),
      pending = deferred();
    f.c[kind] = pending.promise;
    const update = f.update();
    await tick();
    assert.deepEqual(f.effects, []);
    assert.equal(f.elements.get("mobileUpdate").disabled, true);
    pending.resolve();
    await update;
    assert.deepEqual(f.effects, ["confirm", "APPLY_UPDATE"]);
    assert.equal(f.prepares(), 2);
  });
test("an active grade flush finishes before confirmation or worker activation", async () => {
  const f = await fixture(),
    pending = deferred();
  f.c.flushDrafts = () => pending.promise;
  const update = f.update();
  await tick();
  assert.deepEqual(f.effects, []);
  pending.resolve();
  await update;
  assert.deepEqual(f.effects, ["confirm", "APPLY_UPDATE"]);
});
test("a writer queued during an earlier writer drain is awaited too", async () => {
  const f = await fixture(),
    first = deferred(),
    second = deferred();
  f.c.writer = first.promise;
  const update = f.update();
  await tick();
  f.c.writer = second.promise;
  first.resolve();
  await tick();
  assert.deepEqual(f.effects, []);
  second.resolve();
  await update;
  assert.deepEqual(f.effects, ["confirm", "APPLY_UPDATE"]);
});
test("a mutation queued by confirmation is drained before APPLY_UPDATE", async () => {
  const f = await fixture(),
    pending = deferred();
  f.c.confirm = () => {
    f.effects.push("confirm");
    f.c.writer = pending.promise;
    return true;
  };
  const update = f.update();
  await tick();
  assert.deepEqual(f.effects, ["confirm"]);
  pending.resolve();
  await update;
  assert.deepEqual(f.effects, ["confirm", "APPLY_UPDATE"]);
});
test("a failed pending save blocks activation, displays its error and permits retry", async () => {
  const f = await fixture(),
    pending = deferred();
  f.c.writer = pending.promise;
  const update = f.update();
  await tick();
  pending.reject(Error("ordinary write failed"));
  await update;
  assert.deepEqual(f.effects, []);
  assert.match(
    f.elements.get("pwaUpdateMessage").textContent,
    /ordinary write failed/,
  );
  assert.equal(f.elements.get("mobileUpdate").disabled, false);
  f.c.writer = Promise.resolve();
  await f.update();
  assert.deepEqual(f.effects, ["confirm", "APPLY_UPDATE"]);
});
for (const kind of ["grade", "record", "assessment", "draftRecovery"])
  test("an unresolved " + kind + " edit blocks update activation", async () => {
    const f = await fixture();
    if (kind === "grade")
      f.c.flushDrafts = async () => {
        throw Error("invalid grade");
      };
    else if (kind === "record") f.c.hasRecordEditorChanges = () => true;
    else if (kind === "assessment")
      f.c.assessmentContext.hasDrafts = () => true;
    else f.c.draftRecoveryFailed = true;
    await f.update();
    assert.deepEqual(f.effects, []);
    assert.equal(f.elements.get("mobileUpdate").disabled, false);
    assert.ok(f.elements.get("pwaUpdateMessage").textContent);
  });
test("switching the installation context while saves drain aborts activation", async () => {
  const f = await fixture(),
    pending = deferred();
  f.c.writer = pending.promise;
  const update = f.update();
  await tick();
  f.c.connection = {};
  pending.resolve();
  await update;
  assert.deepEqual(f.effects, []);
  assert.match(f.elements.get("pwaUpdateMessage").textContent, /اطلاعات/);
});
test("repeated clicks cannot create overlapping update preparations", async () => {
  const f = await fixture(),
    pending = deferred();
  f.c.writer = pending.promise;
  const first = f.update();
  await tick();
  await f.update();
  assert.equal(f.prepares(), 1);
  pending.resolve();
  await first;
  assert.deepEqual(f.effects, ["confirm", "APPLY_UPDATE"]);
});
test("declining confirmation leaves the waiting worker untouched", async () => {
  const f = await fixture();
  f.c.confirm = () => false;
  await f.update();
  assert.deepEqual(f.effects, []);
  assert.equal(f.prepares(), 1);
  assert.equal(f.elements.get("mobileUpdate").disabled, false);
});
test("an app without the safe persistence barrier never activates an update", async () => {
  const f = await fixture();
  delete f.c.EduV24.prepareForUpdate;
  await f.update();
  assert.deepEqual(f.effects, []);
  assert.equal(f.elements.get("mobileUpdate").disabled, false);
});

for (const ending of ["blocked", "postFailure"])
  test(
    "update surfaces lock until activation and restore exact state/focus after " +
      ending,
    async () => {
      const f = await fixture(),
        app = f.c.document.getElementById("app"),
        modal = f.c.document.getElementById("modal"),
        nav = f.c.document.getElementById("uiBottomNav"),
        help = f.elements.get("mobileHelp"),
        install = f.elements.get("mobileInstall");
      app.inert = true;
      help.disabled = true;
      let focuses = 0;
      f.c.document.activeElement = {
        isConnected: true,
        closest: () => null,
        getClientRects: () => [{}],
        focus: () => {
          focuses++;
        },
      };
      if (ending === "postFailure")
        f.registration.waiting.postMessage = () => {
          throw Error("worker retired");
        };
      await f.update();
      if (ending !== "postFailure") {
        assert.equal(modal.inert, true);
        assert.equal(nav.inert, true);
        assert.equal(install.disabled, true);
        f.handlers.get("message")({ data: { type: "UPDATE_BLOCKED" } });
      }
      assert.equal(app.inert, true);
      assert.equal(modal.inert, false);
      assert.equal(nav.inert, false);
      assert.equal(help.disabled, true);
      assert.equal(install.disabled, false);
      assert.equal(f.elements.get("mobileUpdate").disabled, false);
      assert.equal(focuses, 1);
    },
  );
test("a blocked update started from a closed menu returns focus to the header shortcut", async () => {
  const f = await fixture(),
    menuUpdate = f.elements.get("pwaMenuUpdate"),
    shortcut = f.elements.get("mobileUpdate");
  f.c.document.activeElement = menuUpdate;
  shortcut.focus = () => (f.c.document.activeElement = shortcut);
  await menuUpdate.onclick();
  menuUpdate.getClientRects = () => [];
  f.handlers.get("message")({ data: { type: "UPDATE_BLOCKED" } });
  assert.equal(f.c.document.activeElement, shortcut);
  assert.match(f.elements.get("pwaUpdateMessage").textContent, /پنجره دیگری/);
  assert.doesNotMatch(
    f.elements.get("mobileStatus").textContent,
    /پنجره دیگری/,
  );
});

test("editing remains locked through controller replacement and reload is requested once", async () => {
  const f = await fixture();
  await f.update();
  assert.equal(f.c.document.getElementById("app").inert, true);
  assert.equal(f.c.document.getElementById("modal").inert, true);
  f.handlers.get("controllerchange")();
  assert.deepEqual(f.effects, ["confirm", "APPLY_UPDATE", "reload"]);
});

for (const scope of ["active year", "another year"])
  test(
    "unsaved report notes in " +
      scope +
      " block activation without discarding text",
    async () => {
      const f = await fixture(),
        pending = new Map([[scope, "unsaved report note"]]);
      let retries = 0;
      f.c.EduPeriodicReports = {
        hasPendingNotes: () => pending.size > 0,
        retryNotes: () => {
          retries++;
          return false;
        },
      };
      await f.update();
      assert.deepEqual(f.effects, []);
      assert.equal(retries, 1);
      assert.equal(pending.get(scope), "unsaved report note");
      assert.equal(f.elements.get("mobileUpdate").disabled, false);
      assert.ok(f.elements.get("pwaUpdateMessage").textContent);
      f.handlers.get("controllerchange")();
      assert.deepEqual(f.effects, []);
    },
  );
test("report notes saved by retry allow activation only after persistence finishes", async () => {
  const f = await fixture(),
    pending = deferred();
  let unsaved = true;
  f.c.EduPeriodicReports = {
    hasPendingNotes: () => unsaved,
    retryNotes: async () => {
      await pending.promise;
      unsaved = false;
      return true;
    },
  };
  const update = f.update();
  await tick();
  assert.deepEqual(f.effects, []);
  pending.resolve();
  await update;
  assert.equal(unsaved, false);
  assert.deepEqual(f.effects, ["confirm", "APPLY_UPDATE"]);
});
test("a report note introduced during confirmation is checked again before activation", async () => {
  const f = await fixture();
  let unsaved = false;
  f.c.EduPeriodicReports = {
    hasPendingNotes: () => unsaved,
    retryNotes: () => false,
  };
  f.c.confirm = () => {
    f.effects.push("confirm");
    unsaved = true;
    return true;
  };
  await f.update();
  assert.deepEqual(f.effects, ["confirm"]);
  assert.equal(unsaved, true);
  assert.equal(f.elements.get("mobileUpdate").disabled, false);
});

test("a report note queued while an ordinary writer drains is rechecked before confirmation", async () => {
  const f = await fixture(),
    pending = deferred();
  let unsaved = false;
  f.c.EduPeriodicReports = {
    hasPendingNotes: () => unsaved,
    retryNotes: () => false,
  };
  f.c.writer = pending.promise;
  const update = f.update();
  await tick();
  unsaved = true;
  pending.resolve();
  await update;
  assert.deepEqual(f.effects, []);
  assert.equal(unsaved, true);
  assert.equal(f.elements.get("mobileUpdate").disabled, false);
});

test("slow activation keeps editing locked and a late controller replacement reloads once", async () => {
  const f = await fixture();
  const shortcut = f.elements.get("mobileUpdate");
  assert.equal(shortcut.parentElement, f.elements.get("header"));
  await f.update();
  assert.equal(shortcut.parentElement, f.elements.get("pwaUpdateFeedback"));
  [...f.timers.values()].find((timer) => timer.delay === 15000).callback();
  assert.equal(f.c.document.getElementById("app").inert, true);
  assert.equal(f.c.document.getElementById("modal").inert, true);
  assert.equal(f.elements.get("mobileUpdate").disabled, false);
  assert.equal(
    f.elements.get("mobileUpdate").label.textContent,
    "بازکردن دوباره برنامه",
  );
  f.registration.waiting = null;
  f.handlers.get("online")();
  assert.equal(f.elements.get("mobileUpdate").hidden, false);
  f.handlers.get("controllerchange")();
  f.handlers.get("controllerchange")();
  assert.deepEqual(f.effects, ["confirm", "APPLY_UPDATE", "reload"]);
});

test("an activation that never finishes has an explicit saved-state reopen action", async () => {
  const f = await fixture();
  await f.update();
  [...f.timers.values()].find((timer) => timer.delay === 15000).callback();
  await f.update();
  await f.update();
  assert.equal(f.c.document.getElementById("app").inert, true);
  assert.equal(f.prepares(), 2);
  assert.deepEqual(f.effects, ["confirm", "APPLY_UPDATE", "reload"]);
});

test("reconnecting retries cache readiness once and ignores stale worker/request completions", async () => {
  const f = await fixture(),
    requests = [];
  const worker = (name) => ({
    state: "activated",
    postMessage(message, ports) {
      requests.push({ name, message, receiver: ports[0].receiver });
    },
  });
  const first = worker("first"),
    next = worker("next");
  f.c.navigator.serviceWorker.controller = first;
  f.registration.active = first;
  f.c.navigator.onLine = false;
  f.handlers.get("offline")();
  assert.equal(requests.length, 0);
  f.c.navigator.onLine = true;
  f.handlers.get("online")();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].message.type, "OFFLINE_STATUS");
  f.c.navigator.serviceWorker.controller = next;
  requests[0].receiver.onmessage({ data: { ready: true } });
  assert.equal(requests[0].receiver.closed, true);
  assert.equal(
    f.c.EduPWA.getStatus().offlineReady,
    false,
    "retired controller cannot claim readiness",
  );
  f.handlers.get("online")();
  f.handlers.get("online")();
  assert.equal(requests.length, 3);
  assert.deepEqual(
    requests.map((request) => request.name),
    ["first", "next", "next"],
  );
  requests[1].receiver.onmessage({ data: { ready: true } });
  assert.equal(
    f.c.EduPWA.getStatus().offlineReady,
    false,
    "older completion cannot replace the current status request",
  );
  requests[2].receiver.onmessage({ data: { ready: true } });
  assert.equal(f.c.EduPWA.getStatus().offlineReady, true);
  assert.equal(f.elements.get("mobileStatus").dataset.offlineReady, "true");
});

test("reconnecting a direct file without a registration never probes unavailable service-worker APIs", async () => {
  const f = await fixture({ protocol: "file:" });
  delete f.c.navigator.serviceWorker;
  f.handlers.get("online")();
  assert.equal(f.channels.length, 0);
  assert.equal(f.c.EduPWA.getStatus().offlineReady, false);
});
