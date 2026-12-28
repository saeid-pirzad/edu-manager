"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  crypto = require("node:crypto");

function fixture({ activeFile = true, fileFailed = false } = {}) {
  let restarts = 0;
  const form = { dataset: {} };
  const c = vm.createContext({
    fileMode: false,
    ready: true,
    connectionRetired: false,
    resetBusy: false,
    blocked: false,
    periodLoading: false,
    workspace: { id: "school-year" },
    installationToken: "original-installation",
    TextEncoder,
    crypto: crypto.webcrypto,
    singleFile: { savedAt: "2026-11-01T00:00:00.000Z" },
    singleFileFailure: fileFailed,
    singleFileTimer: activeFile ? 1 : null,
    singleFileWriting: null,
    draftTimer: null,
    flushing: null,
    writer: Promise.resolve(),
    draftWriter: Promise.resolve(),
    connection: { version: 26, close() {} },
    RESET_RECORD_KEY: "@installation-reset",
    document: {
      querySelector: () => form,
      getElementById: (id) =>
        id === "wipeText" ? { value: "حذف" } : { checked: true },
    },
    confirm: () => true,
    uid: () => "new-reset-token",
    clearTimeout() {},
    beginRecordEditorSave: () => () => {},
    pauseSingleFile() {
      c.singleFileTimer = null;
    },
    startSingleFile() {
      restarts++;
      c.singleFileTimer = 1;
    },
    resetDatabase: async () => {
      throw Error("simulated reset transaction failure");
    },
    openDatabase: async () => ({ version: 26, close() {} }),
    readRecord: async () => ({ value: { token: "original-installation" } }),
    showRecordEditorError() {},
  });
  const fileSource = fs.readFileSync(
    path.join(__dirname, "../src/workspace/backups/single-file.js"),
    "utf8",
  );
  vm.runInContext(
    fileSource.slice(
      fileSource.indexOf("async function singleFileRestoreHash("),
      fileSource.indexOf("async function assertSingleFileText("),
    ),
    c,
  );
  vm.runInContext(
    fs.readFileSync(
      path.join(__dirname, "../src/workspace/data/wipe.js"),
      "utf8",
    ),
    c,
  );
  return { c, form, restarts: () => restarts };
}

function withConnectedFile() {
  const f = fixture();
  const contents = '{"school":1}';
  let removed = 0,
    resets = 0,
    locked = false;
  const handle = {
    name: "Classyar-Classroom.json",
    kind: "file",
    requestPermission: async () => "granted",
    getFile: async () => ({
      name: handle.name,
      size: contents.length,
      lastModified: 1,
      text: async () => contents,
    }),
    isSameEntry: async (other) => other === handle,
    remove: async () => {
      removed++;
    },
  };
  f.c.singleFile = {
    handle,
    connectionId: "school-only",
    size: 12,
    modified: 1,
    contentHash: crypto.createHash("sha256").update(contents).digest("hex"),
  };
  f.form.dataset.deleteConnectedFile = "true";
  vm.runInContext("wipeFileTarget=singleFile", f.c);
  f.c.singleFileKey = "EduManager.singleFile";
  f.c.navigator = {
    locks: {
      async request(_key, action) {
        locked = true;
        try {
          return await action();
        } finally {
          locked = false;
        }
      },
    },
  };
  f.c.readRecord = async (store) =>
    store === "drafts"
      ? { connectionId: "school-only", handle }
      : { value: { token: "original-installation" } };
  f.c.assertClassroomFileName = (name) => {
    if (name !== "Classyar-Classroom.json") throw Error("foreign file");
  };
  f.c.assertSingleFileDestination = async () => {};
  f.c.resetDatabase = async () => {
    resets++;
    return { close() {} };
  };
  f.c.broadcast =
    f.c.forgetInstallation =
    f.c.rememberRecordEditor =
    f.c.closeModal =
    f.c.resetScreen =
      () => {};
  f.c.completeResetCleanup = async () => {};
  f.c.location = { reload() {} };
  return {
    ...f,
    handle,
    contents,
    locked: () => locked,
    removed: () => removed,
    resets: () => resets,
  };
}

test("school wipe removes only its captured file before clearing its independent database", async () => {
  const f = withConnectedFile();
  assert.equal(await f.c.confirmWipe(), true);
  assert.equal(f.removed(), 1);
  assert.equal(f.resets(), 1);
});

test("school wipe reads both fingerprints inside the named file lock before deletion", async () => {
  const f = withConnectedFile(),
    read = f.handle.getFile,
    remove = f.handle.remove;
  let hashes = 0;
  f.handle.getFile = async () => {
    assert.equal(f.locked(), true);
    const file = await read();
    file.text = async () => {
      assert.equal(f.locked(), true);
      hashes++;
      return f.contents;
    };
    return file;
  };
  f.handle.remove = async () => {
    assert.equal(f.locked(), true);
    assert.equal(hashes, 2);
    await remove();
  };
  assert.equal(await f.c.confirmWipe(), true);
  assert.equal(f.removed(), 1);
  assert.equal(f.resets(), 1);
});

for (const stage of ["initial", "after-validation"]) {
  test(`school wipe preserves same-size and same-mtime changed content: ${stage}`, async () => {
    const f = withConnectedFile(),
      read = f.handle.getFile;
    let text = stage === "initial" ? '{"school":2}' : f.contents;
    f.handle.getFile = async () => ({
      ...(await read()),
      text: async () => text,
    });
    f.c.assertSingleFileDestination = async () => {
      text = '{"school":2}';
    };
    assert.equal(await f.c.confirmWipe(), false);
    assert.equal(f.removed(), 0);
    assert.equal(f.resets(), 0);
  });
}

test("legacy file connection without a confirmed fingerprint is never silently adopted for deletion", async () => {
  const f = withConnectedFile(),
    errors = [];
  delete f.c.singleFile.contentHash;
  f.c.showRecordEditorError = (error) => errors.push(error.message);
  assert.equal(await f.c.confirmWipe(), false);
  assert.equal(f.removed(), 0);
  assert.equal(f.resets(), 0);
  assert.ok(errors.some((message) => message.includes("ذخیره اکنون")));
  assert.equal(f.c.singleFile.contentHash, undefined);
});

test("a restored-file fingerprint remains a valid deletion baseline", async () => {
  const f = withConnectedFile();
  f.c.singleFile.restoreSourceHash = f.c.singleFile.contentHash;
  delete f.c.singleFile.contentHash;
  assert.equal(await f.c.confirmWipe(), true);
  assert.equal(f.removed(), 1);
});

for (const stage of [
  "permission",
  "identity",
  "file-read",
  "text",
  "hash",
  "validation",
  "final-text",
]) {
  for (const change of [
    "connection",
    "installation",
    "workspace",
    "target",
    "handle",
    "form",
  ]) {
    test(`school wipe rejects a changed ${change} during asynchronous ${stage}`, async () => {
      const f = withConnectedFile();
      const alter = () => {
        if (change === "connection")
          f.c.connection = { version: 27, close() {} };
        if (change === "installation") f.c.installationToken = "replacement";
        if (change === "workspace") f.c.workspace.id = "another-year";
        if (change === "target") f.c.singleFile = { ...f.c.singleFile };
        if (change === "handle") f.c.singleFile.handle = { ...f.handle };
        if (change === "form")
          f.c.document.querySelector = () => ({ dataset: {} });
      };
      if (stage === "permission")
        f.handle.requestPermission = async () => {
          alter();
          return "granted";
        };
      if (stage === "identity")
        f.handle.isSameEntry = async () => {
          alter();
          return true;
        };
      if (stage === "validation")
        f.c.assertSingleFileDestination = async () => alter();
      if (stage === "file-read") {
        const read = f.handle.getFile;
        f.handle.getFile = async () => {
          const file = await read();
          alter();
          return file;
        };
      }
      if (stage === "hash")
        f.c.crypto = {
          subtle: {
            async digest(...args) {
              const hash = await crypto.webcrypto.subtle.digest(...args);
              alter();
              return hash;
            },
          },
        };
      if (stage === "text" || stage === "final-text") {
        const read = f.handle.getFile;
        let reads = 0;
        f.handle.getFile = async () => ({
          ...(await read()),
          text: async () => {
            if (++reads === (stage === "final-text" ? 2 : 1)) alter();
            return f.contents;
          },
        });
      }
      assert.equal(await f.c.confirmWipe(), false);
      assert.equal(f.removed(), 0);
      assert.equal(f.resets(), 0);
    });
  }
}

test("matching connection ids cannot authorize deletion of a different stored file handle", async () => {
  const f = withConnectedFile();
  f.c.readRecord = async (store) =>
    store === "drafts"
      ? { connectionId: "school-only", handle: { name: f.handle.name } }
      : { value: { token: "original-installation" } };
  assert.equal(await f.c.confirmWipe(), false);
  assert.equal(f.removed(), 0);
  assert.equal(f.resets(), 0);
});

for (const failure of [
  "hash-read",
  "hash-compute",
  "identity",
  "identity-unsupported",
  "lock-unsupported",
  "validation",
]) {
  test(`school wipe preserves the file and database after ${failure} failure`, async () => {
    const f = withConnectedFile();
    if (failure === "hash-read") {
      const read = f.handle.getFile;
      f.handle.getFile = async () => ({
        ...(await read()),
        text: async () => {
          throw Error("read failed");
        },
      });
    }
    if (failure === "hash-compute")
      f.c.crypto = {
        subtle: {
          digest: async () => {
            throw Error("hash failed");
          },
        },
      };
    if (failure === "identity")
      f.handle.isSameEntry = async () => {
        throw Error("identity failed");
      };
    if (failure === "identity-unsupported") delete f.handle.isSameEntry;
    if (failure === "lock-unsupported") delete f.c.navigator.locks;
    if (failure === "validation")
      f.c.assertSingleFileDestination = async () => {
        throw Error("invalid backup");
      };
    assert.equal(await f.c.confirmWipe(), false);
    assert.equal(f.removed(), 0);
    assert.equal(f.resets(), 0);
  });
}

test("school wipe captures the last verified fingerprint after an in-flight automatic save settles", async () => {
  const f = withConnectedFile(),
    contents = '{"school":3}',
    target = f.c.singleFile;
  f.c.singleFileWriting = Promise.resolve().then(() => {
    target.modified = 2;
    target.contentHash = crypto
      .createHash("sha256")
      .update(contents)
      .digest("hex");
    f.handle.getFile = async () => ({
      name: f.handle.name,
      size: contents.length,
      lastModified: 2,
      text: async () => contents,
    });
  });
  assert.equal(await f.c.confirmWipe(), true);
  assert.equal(f.removed(), 1);
  assert.equal(f.resets(), 1);
});

test("an installation changed while physical removal completes never clears the replacement database", async () => {
  const f = withConnectedFile(),
    remove = f.handle.remove;
  f.handle.remove = async () => {
    await remove();
    f.c.installationToken = "replacement";
  };
  assert.equal(await f.c.confirmWipe(), false);
  assert.equal(f.removed(), 1);
  assert.equal(f.resets(), 0);
  assert.equal(f.restarts(), 0);
});

test("a file connection replaced during validation is detected by the final persisted identity check", async () => {
  const f = withConnectedFile(),
    readRecord = f.c.readRecord;
  let replaced = false;
  f.c.assertSingleFileDestination = async () => {
    replaced = true;
  };
  f.c.readRecord = async (store) =>
    replaced && store === "drafts"
      ? { connectionId: "new-connection", handle: f.handle }
      : readRecord(store);
  assert.equal(await f.c.confirmWipe(), false);
  assert.equal(f.removed(), 0);
  assert.equal(f.resets(), 0);
});

test("school wipe never discards a pending bank draft or interrupts its file write", async () => {
  const f = withConnectedFile();
  f.c.EduQuestionBankUI = { hasPendingChanges: () => true };
  assert.equal(await f.c.confirmWipe(), false);
  assert.equal(f.removed(), 0);
  assert.equal(f.resets(), 0);
});

for (const failure of ["invalid-name", "denied", "remove-failed"]) {
  test(`school wipe reuses its live connection after ${failure} instead of leaking it on retry`, async () => {
    const f = withConnectedFile();
    const source = f.c.connection;
    let opens = 0;
    f.c.openDatabase = async () => {
      opens++;
      throw Error("A live connection must not be replaced");
    };
    if (failure === "invalid-name") f.handle.name = "legacy-school.json";
    if (failure === "denied") f.handle.requestPermission = async () => "denied";
    if (failure === "remove-failed")
      f.handle.remove = async () => {
        throw Error("OS refused");
      };
    assert.equal(await f.c.confirmWipe(), false);
    assert.equal(await f.c.confirmWipe(), false);
    assert.equal(opens, 0);
    assert.equal(f.c.connection, source);
    assert.equal(f.c.ready, true);
    assert.equal(f.removed(), 0);
    assert.equal(f.resets(), 0);
  });
}

for (const failure of [
  "denied",
  "unsupported",
  "foreign-file",
  "connection-changed",
  "external-edit",
  "file-remove-failed",
]) {
  test(
    "school wipe preserves its database and file when " + failure,
    async () => {
      const f = withConnectedFile();
      if (failure === "denied")
        f.handle.requestPermission = async () => "denied";
      if (failure === "unsupported") delete f.handle.remove;
      if (failure === "foreign-file")
        f.handle.name = "Classyar-QuestionBank.json";
      if (failure === "connection-changed")
        f.c.readRecord = async () => ({ connectionId: "different" });
      if (failure === "external-edit")
        f.handle.getFile = async () => ({
          name: f.handle.name,
          size: 99,
          lastModified: 2,
        });
      if (failure === "file-remove-failed")
        f.handle.remove = async () => {
          throw Error("OS refused");
        };
      assert.equal(await f.c.confirmWipe(), false);
      assert.equal(f.removed(), 0);
      assert.equal(f.resets(), 0);
    },
  );
}

test("a reset failure after physical school-file removal reports that outcome and never restarts writing", async () => {
  const f = withConnectedFile();
  const errors = [];
  f.c.resetDatabase = async () => {
    throw Error("reset transaction failed");
  };
  f.c.showRecordEditorError = (error) => errors.push(error.message);
  assert.equal(await f.c.confirmWipe(), false);
  assert.equal(f.removed(), 1);
  assert.equal(f.restarts(), 0);
  assert.ok(errors.some((message) => message.includes("فایل متصل حذف شد")));
});

test("failed wipe resumes the previously active automatic file backup after reopening the original database", async () => {
  const { c, restarts } = fixture();
  assert.equal(await c.confirmWipe(), false);
  assert.equal(c.ready, true);
  assert.equal(c.connectionRetired, false);
  assert.equal(c.resetBusy, false);
  assert.equal(restarts(), 1);
  assert.equal(c.singleFileTimer, 1);
});

for (const config of [{ activeFile: false }, { fileFailed: true }]) {
  test(`failed wipe does not silently enable a paused or failed file connection: ${JSON.stringify(config)}`, async () => {
    const { c, restarts } = fixture(config);
    await c.confirmWipe();
    assert.equal(restarts(), 0);
    assert.equal(c.singleFileTimer, null);
  });
}
