"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const clone = structuredClone,
  plain = (value) => JSON.parse(JSON.stringify(value));
function fixture({
  second = true,
  protectedSecond = false,
  closedSecond = false,
} = {}) {
  const periods = new Map(),
    data = new Map(),
    rows = new Map(),
    markers = new Map([
      [
        "@installation-reset",
        { key: "@installation-reset", value: { token: "installation-a" } },
      ],
    ]),
    local = new Map(),
    effects = {
      writes: [],
      drafts: [],
      creates: [],
      broadcasts: [],
      renders: 0,
      prompts: 0,
    },
    timers = new Map();
  let token = 0,
    timer = 0;
  const storage = new Proxy(
    {},
    {
      ownKeys: () => [...local.keys()],
      getOwnPropertyDescriptor: () => ({
        enumerable: true,
        configurable: true,
      }),
      get: (_target, key) =>
        key === "getItem"
          ? (name) => local.get(name) ?? null
          : key === "setItem"
            ? (name, value) => local.set(name, value)
            : key === "removeItem"
              ? (name) => local.delete(name)
              : local.get(key),
    },
  );
  const connection = {
    transaction(name, mode) {
      assert.ok(
        name === "drafts" ||
          (Array.isArray(name) &&
            name.includes("drafts") &&
            name.includes("records")),
      );
      let resolve, reject;
      const tx = {
        done: new Promise((yes, no) => {
          resolve = yes;
          reject = no;
        }),
      };
      const request = (value) => {
        const req = {};
        queueMicrotask(() => {
          try {
            req.result = clone(value);
            req.onsuccess?.();
            queueMicrotask(resolve);
          } catch (error) {
            reject(error);
            req.error = error;
            req.onerror?.();
          }
        });
        return req;
      };
      tx.abort = () => reject(Error("transaction aborted"));
      tx.objectStore = (store) => ({
        get: (key) => request((store === "records" ? markers : rows).get(key)),
        put: (row) => {
          assert.equal(mode, "readwrite");
          rows.set(row.key, clone(row));
          effects.drafts.push(clone(row));
        },
        index: () => ({
          getAll: (id) =>
            request([...rows.values()].filter((row) => row.workspace === id)),
        }),
      });
      return tx;
    },
  };
  const c = vm.createContext({
    captureSaveFeedback: () => null,
    structuredClone,
    Map,
    clone,
    connection,
    installationToken: "installation-a",
    documentToken: "document-a",
    localStorage: storage,
    draftWriter: Promise.resolve(),
    writer: Promise.resolve(),
    draftWritesPending: 0,
    draftRecoveryFailed: false,
    busy: 0,
    drafts: new Map(),
    blocked: false,
    ready: true,
    resetBusy: false,
    connectionRetired: false,
    periodLoading: false,
    isAuthenticated: true,
    state: {
      view: "lesson",
      tab: "grades",
      schoolId: "school",
      classId: "classroom",
      lessonId: "lesson",
    },
    document: { querySelectorAll: () => [], getElementById: () => null },
    setTimeout: (callback) => {
      timers.set(++timer, callback);
      return timer;
    },
    clearTimeout: (id) => timers.delete(id),
    uid: () => "token_" + ++token,
    setStatus() {},
    rememberGradeDraftReferences: (_items, message) => message,
    paintStatus() {},
    scheduleSingleFile() {},
    confirm: () => true,
    prompt: () => {
      effects.prompts++;
      return "correct";
    },
    verifyPassword: async (value, hash) =>
      value === "correct" && hash === "protected",
    normalizedName: (value) => String(value).trim(),
    academicTermKind: (term) => ({ اول: "first", دوم: "second" })[term] || null,
    transactionDone: (tx) => tx.done,
    requestPromise: (request) =>
      new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      }),
    assertWorkspaceReadable() {
      if (
        !c.ready ||
        c.blocked ||
        c.resetBusy ||
        c.connectionRetired ||
        c.periodLoading ||
        (c.db.settings.password && !c.isAuthenticated)
      )
        throw Error("not readable");
    },
    broadcast: (value) => effects.broadcasts.push(clone(value)),
    validateV24(value) {
      for (const school of value.schools)
        for (const classroom of school.classes)
          for (const lesson of classroom.lessons)
            for (const grade of Object.values(lesson.kardaneshScores || {}))
              for (const field of [
                "practical",
                "theory",
                "midtermPractical",
                "midtermTheory",
              ])
                if (
                  grade[field] != null &&
                  (grade[field] < 0 || grade[field] > 20)
                )
                  throw Error("invalid grade");
      return true;
    },
    getSortedStudents: (classroom) => classroom.students,
    esc: (value) => String(value ?? "").replaceAll('"', "&quot;"),
    gradeStatus: () => "status",
    refreshPolicyResults() {},
    historicalRoster: (classroom) => clone(classroom.students),
    render: () => {
      effects.renders++;
    },
    flushDrafts: async () => c.contextUnderTest.flush({ strict: true }),
    preserveAsyncTarget: () => {
      const source = c.workspace.id;
      return () => {
        if (source !== c.workspace.id) throw Error("workspace changed");
      };
    },
    showModal() {},
  });
  for (const file of [
    "domain/revision.js",
    "domain/grade-math.js",
    "domain/data-boundary.js",
    "domain/grade-policy.js",
    "domain/reporting/academic-results.js",
    "domain/grade-drafts.js",
    "domain/history-changes.js",
    "data/commit-plan.js",
    "data/workspace-records.js",
    "workspace/domain/defaults-numbers.js",
    "workspace/grading/scope.js",
    "workspace/grading/cells.js",
    "services/grading-results.js",
    "workspace/grading/results.js",
    "workspace/grading/assessment-context.js",
    "workspace/grading/editors.js",
    "workspace/drafts/persistence.js",
    "workspace/drafts/inputs.js",
  ])
    vm.runInContext(
      fs.readFileSync(path.join(__dirname, "../src", file), "utf8"),
      c,
    );
  vm.runInContext("globalThis.contextUnderTest=assessmentContext", c);
  c.isSupportedGradeDraft = c.EduGradeDrafts.isSupportedGradeDraft;
  const codec = c.EduWorkspaceRecords.create({
    clone,
    normalizeDB: (value) => clone(value),
    isDataObject: c.isDataObject,
    isSafeRecordId: c.isSafeRecordId,
  });
  Object.assign(c, codec);
  const database = (kind) => ({
    schemaVersion: 26,
    settings: {
      academicYear: "1405-1406",
      academicTerm: kind === "first" ? "اول" : "دوم",
      password: kind === "second" && protectedSecond ? "protected" : "",
    },
    schools: [
      {
        id: "school",
        name: "School",
        classes: [
          {
            id: "classroom",
            name: "Class",
            students: [{ id: "student", name: "Student" }],
            archivedStudents: [],
            lessons: ["lesson", "other"].map((id) => ({
              id,
              name: "Course " + id,
              teacher: "Teacher",
              gradeMode: "kardanesh",
              poudmans: [],
              kardaneshScores: {
                student: { practical: kind === "first" ? 12 : 18, theory: 10 },
              },
            })),
          },
        ],
      },
    ],
    sessions: [
      {
        id: kind + "_session",
        date: "2026-11-02",
        classId: "classroom",
        lessonId: "lesson",
        attendance: {},
        scores: [],
      },
    ],
    masterSchedule: {},
    migrationWarnings: [],
  });
  const add = (kind) => {
    const row = {
      id: kind,
      year: "1405-1406",
      term: kind === "first" ? "اول" : "دوم",
      termKind: kind,
      revision: 1,
      closed: kind === "second" && closedSecond,
    };
    periods.set(kind, row);
    data.set(kind, database(kind));
    return clone(row);
  };
  add("first");
  if (second) add("second");
  c.workspace = clone(periods.get("first"));
  c.db = clone(data.get("first"));
  c.committed = new Map(
    [...codec.collectRecords(c.db)].map(([key, value]) => [
      key,
      JSON.stringify(value),
    ]),
  );
  c.getClassObj = () => c.db.schools[0].classes[0];
  c.getLessonObj = (classroom, id) =>
    classroom?.lessons.find((lesson) => lesson.id === id);
  c.findClass = () => c.db.schools[0].classes[0];
  c.ensureAcademicAssessmentTerm = async (kind) => {
    if (!periods.has(kind)) {
      add(kind);
      data.get(kind).sessions = [];
      for (const lesson of data.get(kind).schools[0].classes[0].lessons)
        lesson.kardaneshScores = {};
      effects.creates.push(kind);
    }
    return clone(periods.get(kind));
  };
  c.readWorkspaceSnapshot = async (id) => {
    const value = clone(data.get(id));
    return {
      period: clone(periods.get(id)),
      data: value,
      records: new Map(
        [...codec.collectRecords(value)].map(([key, record]) => [
          key,
          JSON.stringify(record),
        ]),
      ),
    };
  };
  c.readAssessmentSnapshot = async (id, identity, expectedInstallation) => {
    if (
      (markers.get("@installation-reset")?.value?.token || "") !==
      expectedInstallation
    )
      throw Object.assign(Error("installation changed"), {
        code: "INSTALLATION_CHANGED",
      });
    const snapshot = await c.readWorkspaceSnapshot(id);
    const allRows = [...snapshot.records].map(([logical, json]) => ({
      key: id + "|" + logical,
      workspace: id,
      logical,
      value: JSON.parse(json),
    }));
    return {
      period: snapshot.period,
      ...codec.decodeAssessmentRecords(
        allRows.filter(
          (row) =>
            row.logical === "meta" ||
            row.logical === "class:" + identity.classId,
        ),
        { workspaceId: id, ...identity },
      ),
    };
  };
  c.EduRecordTransaction = {
    async commit(args) {
      if (
        (markers.get("@installation-reset")?.value?.token || "") !==
        args.expectedInstallation
      )
        throw Object.assign(Error("installation changed"), {
          code: "INSTALLATION_CHANGED",
        });
      const live = periods.get(args.workspace.id);
      if (live.revision !== args.workspace.revision) {
        const error = Error("conflict");
        error.code = "WORKSPACE_CONFLICT";
        throw error;
      }
      if (args.queueDraftChanges) {
        const tx = connection.transaction(["records", "drafts"], "readwrite");
        args.queueDraftChanges({
          transaction: tx,
          catalog: live,
          abort: () => tx.abort(),
        });
        await tx.done;
      }
      if (!args.changed.length && !args.removed.length) return clone(live);
      effects.writes.push({ id: live.id, changed: plain(args.changed) });
      for (const [key, json] of args.changed) {
        const value = JSON.parse(json);
        if (key === "class:classroom")
          data.get(live.id).schools[0].classes[0] = value;
      }
      const next = { ...live, revision: live.revision + 1 };
      periods.set(live.id, next);
      return clone(next);
    },
  };
  const identity = {
    schoolId: "school",
    classId: "classroom",
    lessonId: "lesson",
  };
  const input = (context, field, value) => ({
    dataset: {
      assessmentContext: context.token,
      class: context.classroom.id,
      lesson: context.lesson.id,
      student: "student",
      field,
    },
    value,
    setAttribute() {},
    parentElement: { querySelector: () => ({ textContent: "", dataset: {} }) },
    closest: () => null,
  });
  return {
    c,
    context: c.contextUnderTest,
    periods,
    data,
    rows,
    markers,
    local,
    effects,
    timers,
    identity,
    input,
  };
}

test("assessment context displays, persists and commits the same two retained decimal digits", async () => {
  const f = recoveryFixture(true);
  const context = await f.select();
  const input = f.input(context, "assessment1Practical", "۱۶٫۶۷۹۹۹۹۹۹۹");
  f.context.input(input);
  assert.equal(input.value, "16.67");
  await f.context.flush({ strict: true });
  const lesson = f.data.get("first").schools[0].classes[0].lessons[0];
  assert.equal(
    lesson.assessmentScores["assessment-1"].student.practical,
    16.67,
  );
});

for (const annual of [false, true])
  test(
    "saving actual lesson grades keeps a sibling supplemental definition free of grade fields: " +
      (annual ? "annual" : "legacy"),
    async () => {
      const f = recoveryFixture(annual),
        source = {
          id: "supplemental",
          name: "زمان تکمیلی",
          usage: "supplemental",
          gradeMode: "standard",
          poudmans: [],
        };
      f.data.get("first").schools[0].classes[0].lessons.push(clone(source));
      f.c.db.schools[0].classes[0].lessons.push(clone(source));
      const context = await f.select(),
        field = annual ? "assessment1Theory" : "theory";
      for (const value of ["18.25", "19.50"]) {
        f.context.input(f.input(context, field, value));
        await f.context.flush({ strict: true });
        const live = f.c.db.schools[0].classes[0].lessons.find(
            (lesson) => lesson.id === source.id,
          ),
          stored = f.data
            .get("first")
            .schools[0].classes[0].lessons.find(
              (lesson) => lesson.id === source.id,
            );
        assert.deepEqual(plain(live), source);
        assert.deepEqual(plain(stored), source);
        assert.equal(Object.hasOwn(live, "assessmentScores"), false);
        assert.equal(Object.hasOwn(live, "kardaneshScores"), false);
        assert.doesNotThrow(() => f.c.assertSafeDataTree(f.c.db));
      }
      assert.equal(f.effects.writes.length, 2);
    },
  );

function mountedInputs(f, context, fields) {
  const rows = new Map(),
    notes = [],
    inputs = fields.map(([field, value, studentId = "student"]) => {
      const note = { textContent: "", dataset: {} },
        input = f.input(context, field, value),
        attributes = new Map();
      if (!rows.has(studentId))
        rows.set(studentId, {
          dataset: {},
          notes: [],
          inputs: [],
          querySelector(selector) {
            if (selector === "[data-grade]") return this.inputs[0] || null;
            return selector === '.grade-note[data-state="error"]'
              ? this.notes.find((item) => item.dataset.state === "error") ||
                  null
              : null;
          },
          querySelectorAll() {
            return this.notes;
          },
        });
      const row = rows.get(studentId);
      row.inputs.push(input);
      row.notes.push(note);
      notes.push(note);
      input.dataset.kind = "k";
      input.dataset.student = studentId;
      input.setAttribute = (key, content) => attributes.set(key, content);
      input.getAttribute = (key) => attributes.get(key) ?? null;
      input.parentElement.querySelector = () => note;
      input.closest = () => row;
      return input;
    });
  f.c.document.querySelectorAll = (selector) =>
    ["[data-grade]", "[data-assessment-context]"].includes(selector)
      ? inputs
      : selector === ".gradebook .assessment-student"
        ? [...rows.values()]
        : [];
  return { inputs, notes, row: rows.values().next().value, rows };
}

function recoveryFixture(annual = false) {
  const f = fixture({ second: false });
  if (annual) {
    vm.runInContext(
      fs.readFileSync(
        path.join(__dirname, "../src/domain/academic-year-model.js"),
        "utf8",
      ),
      f.c,
    );
    const period = f.periods.get("first"),
      data = f.data.get("first");
    period.scope = "academic-year";
    delete period.term;
    delete period.termKind;
    data.schemaVersion = 27;
    delete data.settings.academicTerm;
    for (const lesson of data.schools[0].classes[0].lessons) {
      lesson.assessmentScores = Object.fromEntries(
        [1, 2, 3, 4].map((n) => ["assessment-" + n, {}]),
      );
      delete lesson.kardaneshScores;
    }
    f.c.workspace = clone(period);
    f.c.db = clone(data);
  }
  const stage = annual ? "assessment-1" : "final",
    field = annual ? "assessment1Theory" : "theory";
  return Object.assign(f, {
    select: () =>
      f.context.select(annual ? "annual" : "first", stage, f.identity),
    recovered(owner, value, options = {}) {
      const key =
        "Edu24.drafts.first." +
        owner +
        "-assessment-9_classroom-6_lesson-" +
        stage;
      return {
        key,
        workspace: "first",
        generation: 1,
        updatedAt: "2026-12-09T10:00:00.000Z",
        entries: [
          {
            kind: "k",
            classId: "classroom",
            lid: "lesson",
            sid: "student",
            field,
            value,
            baseRevision: 1,
          },
        ],
        ...options,
      };
    },
    grade: () => {
      const lesson = f.data.get("first").schools[0].classes[0].lessons[0];
      return annual
        ? lesson.assessmentScores["assessment-1"]?.student?.theory
        : lesson.kardaneshScores.student?.theory;
    },
  });
}

function atomicAssessmentTransaction(
  f,
  { failStore = "", failKey = "", atomicDrafts = false } = {},
) {
  const base = f.c.connection.transaction.bind(f.c.connection),
    stores = {
      records: new Map(),
      catalog: new Map(),
      events: new Map(),
      undo: new Map(),
      drafts: new Map(),
    };
  for (const [id, data] of f.data) {
    stores.catalog.set(id, clone(f.periods.get(id)));
    for (const [logical, value] of f.c.collectRecords(data))
      stores.records.set(id + "|" + logical, {
        key: id + "|" + logical,
        workspace: id,
        logical,
        value: clone(value),
      });
  }
  stores.records.set(
    "@installation-reset",
    clone(f.markers.get("@installation-reset")),
  );
  f.c.EduDataStoreRuntime = { transactionDone: (tx) => tx.done };
  f.c.connection.transaction = (names, mode) => {
    if (!Array.isArray(names) || (!names.includes("catalog") && !atomicDrafts))
      return base(names, mode);
    assert.equal(mode, "readwrite");
    stores.drafts = clone(f.rows);
    const staged = clone(stores);
    let resolve,
      reject,
      pending = 0,
      aborted = false;
    const tx = {
      done: new Promise((yes, no) => {
        resolve = yes;
        reject = no;
      }),
      abort() {
        aborted = true;
        reject(Error("Atomic assessment transaction aborted"));
      },
      objectStore(name) {
        assert.ok(names.includes(name));
        const key = (row) =>
          ["records", "drafts"].includes(name) ? row.key : row.id;
        const read = (value) => {
          const request = {};
          pending++;
          queueMicrotask(() => {
            if (aborted) return;
            request.result = clone(value());
            request.onsuccess?.();
            if (--pending || aborted) return;
            for (const [name, rows] of Object.entries(staged))
              stores[name] = rows;
            f.rows.clear();
            for (const [id, row] of stores.drafts) f.rows.set(id, clone(row));
            for (const [id, period] of stores.catalog) {
              f.periods.set(id, clone(period));
              f.data.set(
                id,
                f.c.decodeWorkspaceRecords(
                  [...stores.records.values()].filter(
                    (row) => row.workspace === id,
                  ),
                  { workspaceId: id },
                ).data,
              );
            }
            resolve();
          });
          return request;
        };
        return {
          get: (id) => read(() => staged[name].get(id)),
          index: () => ({
            getAll: (id) =>
              read(() =>
                [...staged[name].values()].filter(
                  (row) => row.workspace === id,
                ),
              ),
          }),
          put(row) {
            if (
              failStore === name + ".put" &&
              (!failKey || key(row) === failKey)
            )
              throw Error("Synthetic " + failStore);
            staged[name].set(key(row), clone(row));
          },
          add(row) {
            if (failStore === name + ".add")
              throw Error("Synthetic " + failStore);
            staged[name].set("event-" + staged[name].size, clone(row));
          },
          delete(id) {
            staged[name].delete(id);
          },
        };
      },
    };
    return tx;
  };
  vm.runInContext(
    fs.readFileSync(
      path.join(__dirname, "../src/data/record-transaction.js"),
      "utf8",
    ),
    f.c,
  );
  return stores;
}

for (const annual of [false, true]) {
  for (const raw of ["17", "99", "0", ""]) {
    test(
      (annual ? "annual" : "legacy") +
        " independent empty assessment owner cannot hide another raw draft " +
        JSON.stringify(raw),
      async () => {
        const f = recoveryFixture(annual),
          a = f.recovered("ownerA", raw),
          b = f.recovered("ownerB", "", {
            entries: [],
            generation: 2,
            updatedAt: "2026-12-09T10:01:00.000Z",
          });
        f.rows.set(a.key, clone(a));
        f.rows.set(b.key, clone(b));
        await f.select();
        assert.equal(f.context.pending, 1);
        assert.equal(f.context.snapshot().entries[0].value, raw);
        assert.deepEqual(f.rows.get(a.key), a);
      },
    );
  }
  test(
    (annual ? "annual" : "legacy") +
      " same-owner newest empty generation suppresses its older document",
    async () => {
      const f = recoveryFixture(annual),
        old = f.recovered("ownerA", "17");
      old.key += ".document1";
      const tombstone = {
        ...clone(old),
        key: old.key.replace("document1", "document2"),
        entries: [],
        generation: 2,
        updatedAt: "2026-12-09T10:01:00.000Z",
      };
      f.local.set(old.key, JSON.stringify(old));
      f.rows.set(tombstone.key, tombstone);
      await f.select();
      assert.equal(f.context.pending, 0);
    },
  );
  test(
    (annual ? "annual" : "legacy") +
      " committed recovered source is consumed and does not resurrect after reopening",
    async () => {
      const f = recoveryFixture(annual),
        source = f.recovered("ownerA", "17");
      f.rows.set(source.key, clone(source));
      f.local.set(source.key, JSON.stringify(source));
      await f.select();
      await f.context.flush({ strict: true });
      assert.equal(f.grade(), 17);
      assert.equal(f.context.pending, 0);
      assert.deepEqual(f.rows.get(source.key).entries, []);
      assert.equal(JSON.parse(f.local.get(source.key)).entries.length, 0);
      assert.equal(
        f.c.EduGradeDrafts.portableGradeDrafts(
          [...f.rows.values()],
          [...f.periods.values()],
        ).length,
        0,
      );
      await f.context.dispose({ abandon: true });
      await f.select();
      assert.equal(f.context.pending, 0);
    },
  );
}

for (const localOnly of [false, true]) {
  test(
    "assessment source changed during adoption is preserved" +
      (localOnly ? " in local-only storage" : " in IndexedDB"),
    async () => {
      const f = recoveryFixture(true),
        source = f.recovered("ownerA", "17");
      f.rows.set(source.key, clone(source));
      await f.select();
      const changed = f.recovered("ownerA", "18", {
          generation: 2,
          updatedAt: "2026-12-09T10:02:00.000Z",
        }),
        commit = f.c.EduRecordTransaction.commit;
      f.c.EduRecordTransaction.commit = async (args) => {
        if (localOnly) f.local.set(changed.key, JSON.stringify(changed));
        else f.rows.set(changed.key, clone(changed));
        return commit(args);
      };
      await f.context.flush({ strict: true });
      assert.equal(f.grade(), 17);
      assert.deepEqual(
        localOnly
          ? JSON.parse(f.local.get(changed.key))
          : f.rows.get(changed.key),
        changed,
      );
      await f.context.dispose({ abandon: true });
      await f.select();
      assert.equal(f.context.pending, 1);
      assert.equal(f.context.snapshot().entries[0].value, "18");
      assert.equal(f.context.snapshot().entries[0].review, true);
    },
  );
}

test("a source changed without advancing metadata is not consumed", async () => {
  const f = recoveryFixture(true),
    source = f.recovered("ownerA", "17");
  f.rows.set(source.key, clone(source));
  await f.select();
  f.rows.get(source.key).entries[0].value = "18";
  await f.context.flush({ strict: true });
  assert.equal(f.rows.get(source.key).entries[0].value, "18");
});

test("failed assessment grade write preserves recovered sources and their local copies", async () => {
  const f = recoveryFixture(true),
    source = f.recovered("ownerA", "17");
  f.rows.set(source.key, clone(source));
  f.local.set(source.key, JSON.stringify(source));
  await f.select();
  f.c.EduRecordTransaction.commit = async () => {
    throw Error("Synthetic grade failure");
  };
  await assert.rejects(
    f.context.flush({ strict: true }),
    /Synthetic grade failure/,
  );
  assert.deepEqual(f.rows.get(source.key), source);
  assert.equal(f.local.get(source.key), JSON.stringify(source));
  assert.equal(f.grade(), undefined);
  assert.equal(f.context.pending, 1);
});

test("a recovered no-op grade consumes only its source without fabricating revision or history", async () => {
  const f = recoveryFixture(false),
    source = f.recovered("ownerA", "10");
  f.c.deriveClass(f.data.get("first").schools[0].classes[0]);
  f.c.db = clone(f.data.get("first"));
  f.rows.set(source.key, clone(source));
  await f.select();
  await f.context.flush({ strict: true });
  assert.equal(f.grade(), 10);
  assert.equal(f.periods.get("first").revision, 1);
  assert.equal(f.effects.writes.length, 0);
  assert.deepEqual(f.rows.get(source.key).entries, []);
});

for (const failStore of ["records.put", "events.add", "drafts.put"]) {
  test(
    "real assessment transaction rolls back grades and source consumption on " +
      failStore,
    async () => {
      const f = recoveryFixture(true),
        source = f.recovered("ownerA", "17");
      f.rows.set(source.key, clone(source));
      f.local.set(source.key, JSON.stringify(source));
      const stores = atomicAssessmentTransaction(f, { failStore });
      await f.select();
      await assert.rejects(
        f.context.flush({ strict: true }),
        new RegExp("Synthetic " + failStore),
      );
      assert.equal(stores.catalog.get("first").revision, 1);
      assert.equal(
        stores.records.get("first|class:classroom").value.lessons[0]
          .assessmentScores["assessment-1"].student,
        undefined,
      );
      assert.deepEqual(f.rows.get(source.key), source);
      assert.equal(f.local.get(source.key), JSON.stringify(source));
      assert.equal(f.context.pending, 1);
    },
  );
}

test("real assessment transaction commits the grade and consumed source atomically", async () => {
  const f = recoveryFixture(true),
    source = f.recovered("ownerA", "17");
  f.rows.set(source.key, clone(source));
  f.local.set(source.key, JSON.stringify(source));
  const stores = atomicAssessmentTransaction(f);
  await f.select();
  await f.context.flush({ strict: true });
  assert.equal(stores.catalog.get("first").revision, 2);
  assert.equal(
    stores.records.get("first|class:classroom").value.lessons[0]
      .assessmentScores["assessment-1"].student.theory,
    17,
  );
  assert.deepEqual(stores.drafts.get(source.key).entries, []);
  await f.context.dispose({ abandon: true });
  await f.select();
  assert.equal(f.context.pending, 0);
});

test("real no-op assessment transaction retires recovered sources without grade history or revision changes", async () => {
  const f = recoveryFixture(true),
    source = f.recovered("ownerA", "17");
  f.data.get("first").schools[0].classes[0].lessons[0].assessmentScores[
    "assessment-1"
  ].student = { theory: 17 };
  f.c.deriveClass(f.data.get("first").schools[0].classes[0]);
  f.c.db = clone(f.data.get("first"));
  f.rows.set(source.key, clone(source));
  const stores = atomicAssessmentTransaction(f);
  await f.select();
  await f.context.flush({ strict: true });
  assert.equal(stores.catalog.get("first").revision, 1);
  assert.equal(stores.events.size, 0);
  assert.deepEqual(stores.drafts.get(source.key).entries, []);
});

test("an exhausted recovered generation cannot consume its source or create an unsafe replacement draft", async () => {
  const f = recoveryFixture(true),
    source = f.recovered("ownerA", "17", {
      generation: Number.MAX_SAFE_INTEGER,
    });
  f.rows.set(source.key, clone(source));
  const stores = atomicAssessmentTransaction(f);
  await f.select();
  await assert.rejects(f.context.flush({ strict: true }), /نسخهٔ پیش‌نویس/);
  assert.equal(stores.catalog.get("first").revision, 1);
  assert.deepEqual(f.rows.get(source.key), source);
  assert.ok(
    [...f.rows.values()].every((row) => Number.isSafeInteger(row.generation)),
  );
  assert.equal(f.context.snapshot().generation, Number.MAX_SAFE_INTEGER);
});

test("local-only recovered source is retired even when its old local mirror cannot be replaced", async () => {
  const f = recoveryFixture(true),
    source = f.recovered("ownerA", "17");
  f.local.set(source.key, JSON.stringify(source));
  await f.select();
  const storage = f.c.localStorage;
  f.c.localStorage = new Proxy(storage, {
    get(target, key) {
      return key === "setItem"
        ? () => {
            throw Error("local quota");
          }
        : target[key];
    },
  });
  await f.context.flush({ strict: true });
  assert.equal(f.grade(), 17);
  assert.deepEqual(f.rows.get(source.key).entries, []);
  f.c.localStorage = storage;
  await f.context.dispose({ abandon: true });
  await f.select();
  assert.equal(f.context.pending, 0);
});

for (const localOnly of [false, true]) {
  test(
    "a newer same-owner document head survives source retirement" +
      (localOnly ? " in local storage" : " in IndexedDB"),
    async () => {
      const f = recoveryFixture(true),
        source = f.recovered("ownerA", "17");
      source.key += ".document1";
      f.rows.set(source.key, clone(source));
      atomicAssessmentTransaction(f);
      await f.select();
      const changed = {
        ...clone(source),
        key: source.key.replace("document1", "document2"),
        generation: 2,
        updatedAt: "2026-12-09T10:02:00.000Z",
      };
      changed.entries[0].value = "18";
      if (localOnly) f.local.set(changed.key, JSON.stringify(changed));
      else f.rows.set(changed.key, changed);
      await f.context.flush({ strict: true });
      assert.deepEqual(f.rows.get(source.key).entries, source.entries);
      await f.context.dispose({ abandon: true });
      await f.select();
      assert.equal(f.context.pending, 1);
      assert.equal(f.context.snapshot().entries[0].value, "18");
      assert.equal(f.context.snapshot().entries[0].review, true);
    },
  );
}

for (const discard of [false, true]) {
  test(
    "unselected conflicting assessment input survives " +
      (discard ? "discard" : "grade commit"),
    async () => {
      const f = recoveryFixture(true),
        older = f.recovered("ownerA", "19"),
        selected = f.recovered("ownerB", "17", {
          updatedAt: "2026-12-09T10:01:00.000Z",
        });
      f.rows.set(older.key, clone(older));
      f.rows.set(selected.key, clone(selected));
      await f.select();
      assert.equal(f.context.snapshot().entries[0].value, "17");
      if (discard) await f.context.dispose({ discard: true });
      else {
        await f.context.flush({ strict: true });
        await f.context.dispose({ abandon: true });
      }
      assert.deepEqual(f.rows.get(older.key), older);
      assert.equal(f.rows.get(selected.key).entries.length, 0);
      await f.select();
      assert.equal(f.context.pending, 1);
      assert.equal(f.context.snapshot().entries[0].value, "19");
    },
  );
}

test("editing an adopted raw input acknowledges its original source but not an unrelated value", async () => {
  const f = recoveryFixture(true),
    older = f.recovered("ownerA", "19"),
    selected = f.recovered("ownerB", "17", {
      updatedAt: "2026-12-09T10:01:00.000Z",
    });
  f.rows.set(older.key, clone(older));
  f.rows.set(selected.key, clone(selected));
  const context = await f.select();
  f.context.input(f.input(context, "assessment1Theory", "18"));
  await f.context.flush({ strict: true });
  assert.equal(f.grade(), 18);
  assert.deepEqual(f.rows.get(older.key), older);
  assert.equal(f.rows.get(selected.key).entries.length, 0);
});

for (const raw of ["17", "99", "0", ""]) {
  test(
    "discarding adopted assessment raw " +
      JSON.stringify(raw) +
      " cannot recover it again",
    async () => {
      const f = recoveryFixture(true),
        source = f.recovered("ownerA", raw);
      f.rows.set(source.key, clone(source));
      f.local.set(source.key, JSON.stringify(source));
      const stores = atomicAssessmentTransaction(f, { atomicDrafts: true });
      await f.select();
      await f.context.dispose({ discard: true });
      assert.equal(stores.catalog.get("first").revision, 1);
      assert.equal(stores.events.size, 0);
      assert.equal(f.grade(), undefined);
      assert.equal(f.rows.get(source.key).entries.length, 0);
      assert.equal(JSON.parse(f.local.get(source.key)).entries.length, 0);
      await f.select();
      assert.equal(f.context.pending, 0);
    },
  );
}

test("a failed source-retirement write rolls back explicit discard and retains memory and local data", async () => {
  const f = recoveryFixture(true),
    source = f.recovered("ownerA", "99");
  f.rows.set(source.key, clone(source));
  f.local.set(source.key, JSON.stringify(source));
  atomicAssessmentTransaction(f, {
    atomicDrafts: true,
    failStore: "drafts.put",
    failKey: source.key,
  });
  await f.select();
  await assert.rejects(
    f.context.dispose({ discard: true }),
    /Synthetic drafts.put/,
  );
  assert.equal(f.context.pending, 1);
  assert.equal(f.context.snapshot().entries[0].value, "99");
  assert.deepEqual(f.rows.get(source.key), source);
  assert.equal(f.local.get(source.key), JSON.stringify(source));
  assert.equal(
    [...f.rows.values()].filter((row) => !row.entries.length).length,
    0,
  );
});

test("explicit discard remains available after assessment becomes stale, closed or unauthenticated", async () => {
  const f = recoveryFixture(true),
    source = f.recovered("ownerA", "99");
  f.rows.set(source.key, clone(source));
  const context = await f.select();
  context.stale = true;
  context.authenticated = false;
  context.period.closed = true;
  f.c.workspace.revision = 2;
  await f.context.dispose({ discard: true });
  assert.equal(f.context.pending, 0);
  assert.equal(f.rows.get(source.key).entries.length, 0);
  assert.equal(f.effects.writes.length, 0);
});

test("discard preserves a new input entered while its cleanup transaction is queued", async () => {
  const f = recoveryFixture(true),
    source = f.recovered("ownerA", "99");
  f.rows.set(source.key, clone(source));
  const context = await f.select();
  let release;
  f.c.draftWriter = new Promise((resolve) => {
    release = resolve;
  });
  const discard = f.context.dispose({ discard: true });
  f.context.input(f.input(context, "assessment1Theory", "18"));
  release();
  await assert.rejects(discard, /پیش‌نویس هنگام کنارگذاشتن/);
  await f.c.draftWriter;
  assert.equal(f.context.pending, 1);
  assert.equal(f.context.snapshot().entries[0].value, "18");
  assert.deepEqual(f.rows.get(source.key), source);
});

test("discard fails safely if it cannot inspect a recovered owner's local head", async () => {
  const f = recoveryFixture(true),
    source = f.recovered("ownerA", "99");
  f.rows.set(source.key, clone(source));
  atomicAssessmentTransaction(f, { atomicDrafts: true });
  await f.select();
  f.c.localStorage = new Proxy(
    {},
    {
      ownKeys() {
        throw Error("Synthetic local access denied");
      },
      get() {
        return () => null;
      },
    },
  );
  await assert.rejects(
    f.context.dispose({ discard: true }),
    /Synthetic local access denied/,
  );
  assert.equal(f.context.pending, 1);
  assert.deepEqual(f.rows.get(source.key), source);
  assert.equal(
    [...f.rows.values()].filter((row) => !row.entries.length).length,
    0,
  );
});

test("discard rejects a replaced installation without clearing the selected raw input", async () => {
  const f = recoveryFixture(true),
    source = f.recovered("ownerA", "99");
  f.rows.set(source.key, clone(source));
  await f.select();
  f.markers.get("@installation-reset").value.token = "installation-b";
  await assert.rejects(f.context.dispose({ discard: true }), {
    code: "INSTALLATION_CHANGED",
  });
  assert.equal(f.context.pending, 1);
  assert.deepEqual(f.rows.get(source.key), source);
});

test("discard cannot recreate local rows after replacement wins immediately after its transaction", async () => {
  const f = recoveryFixture(true),
    source = f.recovered("ownerA", "99");
  f.rows.set(source.key, clone(source));
  await f.select();
  const done = f.c.transactionDone;
  f.c.transactionDone = (tx) =>
    done(tx).then(() => {
      f.c.installationToken = "installation-b";
      f.rows.clear();
      f.local.clear();
    });
  await assert.rejects(f.context.dispose({ discard: true }), {
    code: "ASSESSMENT_CONTEXT_CHANGED",
  });
  assert.equal(f.rows.size, 0);
  assert.equal(f.local.size, 0);
});

test("a completed discard cannot clear a newer selected assessment context", async () => {
  const f = recoveryFixture(true),
    source = f.recovered("ownerA", "99");
  f.rows.set(source.key, clone(source));
  await f.select();
  const done = f.c.transactionDone;
  let replaced = false,
    newer;
  f.c.transactionDone = (tx) =>
    done(tx).then(async () => {
      if (replaced) return;
      replaced = true;
      await f.context.dispose({ abandon: true });
      f.c.documentToken = "document-b";
      newer = await f.select();
    });
  await assert.rejects(f.context.dispose({ discard: true }), {
    code: "ASSESSMENT_CONTEXT_CHANGED",
  });
  assert.equal(f.context.resolve(newer.classroom, newer.lesson), newer);
});

test("a mixed assessment commit must not label a remaining invalid grade as saved", async () => {
  const f = fixture(),
    selected = await f.context.select("second", "final", f.identity),
    { inputs, notes, row } = mountedInputs(f, selected, [
      ["theory", "99"],
      ["practical", "18"],
    ]);
  for (const input of inputs) f.context.input(input);
  await f.context.flush();
  assert.equal(f.context.pending, 1);
  assert.equal(notes[0].dataset.state, "error");
  assert.equal(notes[0].textContent, "خارج از بازهٔ ۰ تا ۲۰");
  assert.equal(inputs[0].getAttribute("aria-invalid"), "true");
  assert.equal(notes[1].dataset.state, "saved");
  assert.equal(row.dataset.editState, "error");
  assert.equal(
    f.data.get("second").schools[0].classes[0].lessons[0].kardaneshScores
      .student.theory,
    10,
  );
  inputs[0].value = "۱۹٫۱۲۳۴۵۶۷";
  f.context.input(inputs[0]);
  assert.equal(inputs[0].value, "19.12");
  assert.equal(notes[0].textContent, "در انتظار ذخیره");
  assert.equal(inputs[0].getAttribute("aria-invalid"), "false");
});

for (const kind of ["first", "second"])
  for (const stage of ["midterm", "final"])
    for (const invalid of ["", "99"])
      test(`${kind} ${stage} preserves ${invalid || "blank"} errors while saving a genuine zero`, async () => {
        const f = fixture(),
          context = await f.context.select(kind, stage, f.identity),
          practical = stage === "midterm" ? "midtermPractical" : "practical",
          theory = stage === "midterm" ? "midtermTheory" : "theory",
          { inputs, notes, row } = mountedInputs(f, context, [
            [theory, invalid],
            [practical, "0"],
          ]);
        for (const input of inputs) f.context.input(input);
        assert.equal(row.dataset.editState, "error");
        await f.context.flush();
        assert.equal(f.context.pending, 1);
        assert.equal(notes[0].dataset.state, "error");
        assert.equal(inputs[0].getAttribute("aria-invalid"), "true");
        assert.equal(notes[1].dataset.state, "saved");
        assert.equal(inputs[1].getAttribute("aria-invalid"), "false");
        assert.equal(row.dataset.editState, "error");
        const grade =
          f.data.get(kind).schools[0].classes[0].lessons[0].kardaneshScores
            .student;
        assert.equal(grade[practical], 0);
        assert.equal(grade[theory], stage === "final" ? 10 : undefined);
        assert.match(
          f.context.cell(
            context.classroom,
            context.lesson,
            context.classroom.students[0],
            theory,
          ),
          /aria-invalid="true"/,
        );
      });

test("an assessment value typed during another cell's commit remains pending rather than falsely saved", async () => {
  const f = fixture(),
    context = await f.context.select("second", "final", f.identity),
    { inputs, notes, row } = mountedInputs(f, context, [
      ["practical", "18"],
      ["theory", "19"],
    ]),
    commit = f.c.EduRecordTransaction.commit;
  let release, entered;
  const started = new Promise((resolve) => (entered = resolve)),
    paused = new Promise((resolve) => (release = resolve));
  f.c.EduRecordTransaction.commit = async (args) => {
    entered();
    await paused;
    return commit(args);
  };
  f.context.input(inputs[0]);
  const saving = f.context.flush();
  await started;
  f.context.input(inputs[1]);
  release();
  await saving;
  assert.equal(f.context.pending, 1);
  assert.equal(notes[0].dataset.state, "saved");
  assert.equal(notes[1].dataset.state, "pending");
  assert.equal(row.dataset.editState, "pending");
  assert.equal(
    f.data.get("second").schools[0].classes[0].lessons[0].kardaneshScores
      .student.theory,
    10,
  );
  await f.context.flush({ strict: true });
  assert.equal(f.context.pending, 0);
  assert.equal(notes[1].dataset.state, "saved");
  assert.equal(row.dataset.editState, "saved");
  assert.equal(
    f.data.get("second").schools[0].classes[0].lessons[0].kardaneshScores
      .student.theory,
    19,
  );
});

test("clearing one assessment cell preserves another cell's error and renders the cleared value as empty", async () => {
  const f = fixture(),
    context = await f.context.select("second", "final", f.identity),
    { inputs, notes, row } = mountedInputs(f, context, [
      ["theory", "99"],
      ["practical", "99"],
    ]);
  for (const input of inputs) f.context.input(input);
  f.context.clear(inputs[1]);
  assert.equal(row.dataset.editState, "error");
  await f.context.flush();
  assert.equal(f.context.pending, 1);
  assert.equal(notes[0].dataset.state, "error");
  assert.equal(notes[1].dataset.state, "idle");
  assert.equal(inputs[1].getAttribute("aria-invalid"), "false");
  assert.equal(inputs[1].value, "");
  assert.equal(row.dataset.editState, "error");
  assert.equal(
    f.data.get("second").schools[0].classes[0].lessons[0].kardaneshScores
      .student.practical,
    undefined,
  );
});

test("a stale assessment render disables its fields and clear controls without changing the stored grades", async () => {
  const f = fixture(),
    context = await f.context.select("second", "final", f.identity),
    before = JSON.stringify(f.data.get("second"));
  f.context.workspaceChanged({ workspace: "second", revision: 2 });
  const html = f.context.cell(
    context.classroom,
    context.lesson,
    context.classroom.students[0],
    "theory",
    { value: 10 },
  );
  assert.match(html, /readonly aria-readonly="true"/);
  assert.match(html, /data-clear-grade[^>]+ disabled/);
  assert.equal(JSON.stringify(f.data.get("second")), before);
});

test("a clean annual editor uses the saved course settings while retaining its selected stage", async () => {
  const f = recoveryFixture(true),
    lesson = f.data.get("first").schools[0].classes[0].lessons[0];
  lesson.gradingPolicy = {
    ...f.c.EduPolicy.defaults("dual", "1405-1406"),
    subjectType: "general",
  };
  f.c.db = clone(f.data.get("first"));
  const context = await f.context.select("annual", "assessment-2", f.identity);
  vm.runInContext('assessmentSelectedStage = "assessment-2"', f.c);
  const original = f.c.getClassObj();
  assert.match(
    f.c.buildAssessmentEditor(original, original.lessons[0]),
    /aria-label="Student نمره"/,
  );

  lesson.name = "Updated course";
  Object.assign(lesson.gradingPolicy, {
    subjectType: "vocational",
    practicalWeight: 60,
    dualConfigurable: true,
  });
  f.periods.get("first").revision++;
  f.c.workspace = clone(f.periods.get("first"));
  f.c.db = clone(f.data.get("first"));
  const classroom = f.c.getClassObj(),
    html = f.c.buildAssessmentEditor(classroom, classroom.lessons[0]);
  assert.match(html, /Updated course/);
  assert.match(
    html,
    /data-field="assessment2Practical"[^>]+aria-label="Student عملی"/,
  );
  assert.match(
    html,
    /data-field="assessment2Theory"[^>]+aria-label="Student تئوری"/,
  );
  assert.match(html, /۶۰٪/);
  assert.match(html, /aria-readonly="true"/);
  assert.doesNotMatch(html, /data-assessment-context|صفحه را دوباره بارگذاری/);
  assert.equal(context.abandoned, true);
  assert.equal(f.effects.writes.length, 0);
});

test("refreshing an annual editor retains drafts and external conflict locks", async () => {
  for (const dirty of [true, false]) {
    const f = recoveryFixture(true),
      context = await f.select();
    if (dirty) f.context.input(f.input(context, "assessment1Theory", "99"));
    else f.context.workspaceChanged({ workspace: "first", revision: 2 });
    f.c.workspace = { ...f.c.workspace, revision: 2 };
    const classroom = f.c.getClassObj(),
      html = f.c.buildAssessmentEditor(classroom, classroom.lessons[0]);
    assert.match(html, /aria-readonly="true"/);
    assert.equal(context.abandoned, undefined);
    if (dirty) {
      assert.match(html, /value="99"/);
      assert.equal(f.context.snapshot().entries[0].value, "99");
      await f.c.draftWriter;
    }
    assert.equal(f.effects.writes.length, 0);
  }
});

test("a stale assessment with a pending draft instructs reload and retains the proposed value for review", async () => {
  const f = fixture(),
    context = await f.context.select("second", "final", f.identity),
    input = f.input(context, "theory", "99");
  f.context.input(input);
  f.context.workspaceChanged({ workspace: "second", revision: 2 });
  assert.equal(f.context.readOnly(input), true);
  assert.throws(() => f.context.input(input), /صفحه را دوباره بارگذاری/);
  const classroom = f.c.db.schools[0].classes[0],
    html = f.c.buildAssessmentEditor(classroom, classroom.lessons[0]);
  assert.match(html, /صفحه را دوباره بارگذاری/);
  assert.doesNotMatch(html, /مرحله را دوباره انتخاب کنید/);
  await f.c.draftWriter;
  const snapshot = f.context.snapshot();
  assert.equal(snapshot.entries.length, 1);
  assert.equal(snapshot.entries[0].value, "99");
  assert.equal(snapshot.entries[0].review, true);
  assert.equal(
    [...f.rows.values()].find((row) => row.entries.length).entries[0].value,
    "99",
  );
  assert.equal(f.effects.writes.length, 0);
});

test("rerendered assessment notes retain their error state before another field receives input", async () => {
  const f = fixture(),
    context = await f.context.select("second", "final", f.identity);
  f.context.input(f.input(context, "theory", "99"));
  const html = f.context.cell(
    context.classroom,
    context.lesson,
    context.classroom.students[0],
    "theory",
  );
  assert.match(html, /aria-invalid="true"/);
  assert.match(html, /class="grade-note"[^>]+data-state="error"/);
  const { inputs, row } = mountedInputs(f, context, [["practical", "18"]]);
  f.context.input(inputs[0]);
  assert.equal(row.dataset.editState, "error");
});

test("assessment refresh keeps each student's error and saved states separate", async () => {
  const f = fixture();
  for (const data of f.data.values())
    data.schools[0].classes[0].students.push({
      id: "other-student",
      name: "Other Student",
    });
  const context = await f.context.select("second", "final", f.identity),
    { inputs, notes, rows } = mountedInputs(f, context, [
      ["theory", "99"],
      ["practical", "0"],
      ["theory", "19", "other-student"],
      ["practical", "20", "other-student"],
    ]);
  for (const input of inputs) f.context.input(input);
  await f.context.flush();
  assert.equal(f.context.pending, 1);
  assert.equal(rows.get("student").dataset.editState, "error");
  assert.equal(rows.get("other-student").dataset.editState, "saved");
  assert.equal(notes[0].dataset.state, "error");
  for (const note of notes.slice(1)) assert.equal(note.dataset.state, "saved");
  const grades =
    f.data.get("second").schools[0].classes[0].lessons[0].kardaneshScores;
  assert.equal(grades.student.theory, 10);
  assert.equal(grades.student.practical, 0);
  assert.equal(grades["other-student"].theory, 19);
  assert.equal(grades["other-student"].practical, 20);
});

test("selecting any of the four assessments leaves the active year workspace, sessions and application state unchanged", async () => {
  const f = fixture({ second: false }),
    before = JSON.stringify(f.c.db),
    source = f.c.workspace,
    state = f.c.state;
  for (const kind of ["first", "second"])
    for (const stage of ["midterm", "final"]) {
      const selected = await f.context.select(kind, stage, f.identity);
      assert.equal(selected.period.id, kind);
      assert.equal(selected.stage, stage);
      assert.equal(f.c.workspace, source);
      assert.equal(f.c.state, state);
      assert.equal(JSON.stringify(f.c.db), before);
    }
  assert.deepEqual(f.effects.creates, ["second"]);
  assert.equal(f.effects.writes.length, 0);
});

test("the actual assessment editor renders four flat stage buttons and selected foreign grades", async () => {
  const f = fixture();
  await f.context.select("second", "midterm", f.identity);
  const classroom = f.c.db.schools[0].classes[0],
    html = f.c.buildAssessmentEditor(classroom, classroom.lessons[0]);
  assert.equal(
    (html.match(/data-workspace-action="assessment-stage"/g) || []).length,
    4,
  );
  assert.ok(html.includes("میان‌ترم اول") && html.includes("پایان‌ترم دوم"));
  assert.ok(html.includes('data-assessment-context="'));
  assert.ok(
    html.includes('data-term="دوم" data-stage="midterm" aria-pressed="true"'),
  );
});

test("foreign assessment input writes only its target stage and preserves the active db and session references", async () => {
  const f = fixture(),
    source = f.c.workspace,
    database = f.c.db,
    before = JSON.stringify(database),
    ctx = await f.context.select("second", "midterm", f.identity);
  f.context.input(f.input(ctx, "midtermPractical", "19"));
  await f.context.flush({ strict: true });
  assert.equal(f.c.workspace, source);
  assert.equal(f.c.db, database);
  assert.equal(JSON.stringify(database), before);
  assert.equal(
    f.data.get("second").schools[0].classes[0].lessons[0].kardaneshScores
      .student.midtermPractical,
    19,
  );
  assert.equal(
    f.data.get("first").schools[0].classes[0].lessons[0].kardaneshScores.student
      .midtermPractical,
    undefined,
  );
  assert.deepEqual(
    f.effects.writes.map((row) => row.id),
    ["second"],
  );
  assert.equal(f.context.pending, 0);
  assert.equal(f.c.busy, 0);
});

test("editing the active assessment updates its catalog and committed grades while preserving entity references", async () => {
  const f = fixture(),
    db = f.c.db,
    classroom = db.schools[0].classes[0],
    lesson = classroom.lessons[0],
    ctx = await f.context.select("first", "final", f.identity);
  f.context.input(f.input(ctx, "practical", "0"));
  await f.context.flush({ strict: true });
  assert.equal(f.c.db, db);
  assert.equal(f.c.db.schools[0].classes[0], classroom);
  assert.equal(classroom.lessons[0], lesson);
  assert.equal(lesson.kardaneshScores.student.practical, 0);
  assert.equal(f.c.workspace.revision, 2);
  assert.equal(
    JSON.parse(f.c.committed.get("class:classroom")).lessons[0].kardaneshScores
      .student.practical,
    0,
  );
});

test("invalid pending assessment values persist in the existing portable draft schema and block stage changes", async () => {
  const f = fixture(),
    ctx = await f.context.select("second", "final", f.identity);
  f.context.input(f.input(ctx, "theory", "99"));
  await f.c.draftWriter;
  assert.equal(f.context.hasDrafts(), true);
  await assert.rejects(f.context.flush({ strict: true }));
  await assert.rejects(f.context.select("first", "midterm", f.identity));
  const row = [...f.rows.values()].find((value) => value.entries.length);
  assert.equal(row.workspace, "second");
  assert.equal(row.entries[0].kind, "k");
  assert.equal(row.entries[0].baseRevision, 1);
  assert.equal(row.entries[0].value, "99");
  assert.equal(f.c.isSupportedGradeDraft(row.entries[0]), true);
  const portable = f.c.EduGradeDrafts.portableGradeDrafts(
    [row],
    [...f.periods.values()],
  );
  assert.equal(portable.length, 1);
  assert.equal(portable[0].entries[0].value, "99");
  assert.equal(f.effects.writes.length, 0);
});

test("protected assessment selection verifies the target password before revealing or editing its grade data", async () => {
  const f = fixture({ protectedSecond: true });
  f.c.prompt = () => null;
  await assert.rejects(f.context.select("second", "final", f.identity));
  assert.equal(
    f.context.resolve(
      f.c.db.schools[0].classes[0],
      f.c.db.schools[0].classes[0].lessons[0],
    ),
    null,
  );
  assert.equal(f.effects.writes.length, 0);
  f.c.prompt = () => "correct";
  const ctx = await f.context.select("second", "final", f.identity);
  f.context.input(f.input(ctx, "theory", "17"));
  await f.context.flush({ strict: true });
  assert.equal(
    f.data.get("second").schools[0].classes[0].lessons[0].kardaneshScores
      .student.theory,
    17,
  );
});

test("a closed selected assessment is read-only while the active year remains unchanged", async () => {
  const f = fixture({ closedSecond: true }),
    ctx = await f.context.select("second", "final", f.identity),
    input = f.input(ctx, "theory", "20");
  assert.equal(f.context.readOnly(input), true);
  assert.throws(() => f.context.input(input));
  assert.equal(f.c.workspace.closed, false);
  assert.equal(f.effects.writes.length, 0);
  assert.ok(
    f.context
      .cell(ctx.classroom, ctx.lesson, ctx.classroom.students[0], "theory", {
        value: 10,
      })
      .includes('readonly aria-readonly="true"'),
  );
});

test("a target revision conflict keeps the draft for review and writes neither workspace", async () => {
  const f = fixture(),
    ctx = await f.context.select("second", "final", f.identity),
    input = f.input(ctx, "theory", "16");
  f.context.input(input);
  f.periods.get("second").revision++;
  await assert.rejects(
    f.context.flush({ strict: true }),
    (error) => error.code === "WORKSPACE_CONFLICT",
  );
  assert.equal(f.context.pending, 1);
  assert.equal(
    [...f.rows.values()].find((row) => row.entries.length).entries[0].review,
    true,
  );
  assert.equal(f.effects.writes.length, 0);
  assert.equal(f.c.workspace.revision, 1);
});

test("assessment commits wait for the existing writer queue before touching their target", async () => {
  const f = fixture(),
    ctx = await f.context.select("second", "midterm", f.identity);
  let resume;
  f.c.writer = new Promise((resolve) => {
    resume = resolve;
  });
  f.context.input(f.input(ctx, "midtermTheory", "18"));
  const operation = f.context.flush({ strict: true });
  await Promise.resolve();
  assert.equal(f.effects.writes.length, 0);
  resume();
  await operation;
  assert.equal(f.effects.writes.length, 1);
  assert.equal(f.c.busy, 0);
});

test("newer drafts belonging to another lesson cannot hide the selected lesson's recovered inputs", async () => {
  const f = fixture(),
    entry = (lid, value, field = "theory") => ({
      kind: "k",
      classId: "classroom",
      lid,
      sid: "student",
      pid: "",
      uid: "",
      field,
      value,
      baseRevision: 1,
    });
  f.rows.set("Edu24.drafts.second.old-assessment-classroom-lesson", {
    key: "Edu24.drafts.second.old-assessment-classroom-lesson",
    workspace: "second",
    generation: 1,
    updatedAt: "2026-11-02T00:00:00Z",
    entries: [entry("lesson", "15")],
  });
  f.rows.set("Edu24.drafts.second.new-assessment-classroom-other", {
    key: "Edu24.drafts.second.new-assessment-classroom-other",
    workspace: "second",
    generation: 10,
    updatedAt: "2026-11-02T01:00:00Z",
    entries: [entry("other", "99")],
  });
  const unrelated = clone(
      f.rows.get("Edu24.drafts.second.new-assessment-classroom-other"),
    ),
    ctx = await f.context.select("second", "final", f.identity);
  assert.equal(f.context.pending, 1);
  assert.ok(
    f.context
      .cell(ctx.classroom, ctx.lesson, ctx.classroom.students[0], "theory", {
        value: 10,
      })
      .includes('value="15"'),
  );
  await f.context.flush({ strict: true });
  assert.deepEqual(f.rows.get(unrelated.key), unrelated);
  assert.equal(
    f.data.get("second").schools[0].classes[0].lessons[0].kardaneshScores
      .student.theory,
    15,
  );
});

test("draft recovery merges independent cells from compatible assessment owners", async () => {
  const f = fixture();
  for (const [index, field] of ["practical", "theory"].entries()) {
    const key =
      "Edu24.drafts.second.owner" + index + "-assessment-classroom-lesson";
    f.rows.set(key, {
      key,
      workspace: "second",
      generation: index + 1,
      updatedAt: "2026-11-02T0" + index + ":00:00Z",
      entries: [
        {
          kind: "k",
          classId: "classroom",
          lid: "lesson",
          sid: "student",
          field,
          value: String(15 + index),
          baseRevision: 1,
        },
      ],
    });
  }
  await f.context.select("second", "final", f.identity);
  assert.equal(f.context.pending, 2);
  await f.context.flush({ strict: true });
  const grade =
    f.data.get("second").schools[0].classes[0].lessons[0].kardaneshScores
      .student;
  assert.equal(grade.practical, 15);
  assert.equal(grade.theory, 16);
});

test("abandoning a context after restore prevents its queued draft write from recreating old rows", async () => {
  const f = fixture(),
    ctx = await f.context.select("second", "final", f.identity);
  let resume;
  f.c.draftWriter = new Promise((resolve) => {
    resume = resolve;
  });
  f.context.input(f.input(ctx, "theory", "99"));
  await f.context.dispose({ abandon: true });
  f.c.installationToken = "installation-b";
  resume();
  await f.c.draftWriter;
  assert.equal(f.effects.drafts.length, 0);
  assert.equal(f.context.pending, 0);
  assert.equal(f.effects.writes.length, 0);
});

test("unrelated active-year revision changes do not redirect or invalidate a foreign assessment write", async () => {
  const f = fixture(),
    ctx = await f.context.select("second", "final", f.identity);
  f.c.workspace = { ...f.c.workspace, revision: 2 };
  f.context.input(f.input(ctx, "theory", "18"));
  await f.context.flush({ strict: true });
  assert.equal(f.c.workspace.id, "first");
  assert.equal(f.c.workspace.revision, 2);
  assert.equal(f.effects.writes[0].id, "second");
});

test("the actual stage action keeps global workspace and source sessions stable", async () => {
  const f = fixture({ second: false }),
    workspace = f.c.workspace,
    sessions = f.c.db.sessions;
  await f.c.openAssessmentStage({
    dataset: { term: "دوم", stage: "final" },
    closest: () => null,
  });
  assert.equal(f.c.workspace, workspace);
  assert.equal(f.c.db.sessions, sessions);
  assert.equal(f.c.state.lessonId, "lesson");
  assert.equal(f.c.state.tab, "grades");
  assert.deepEqual(f.effects.creates, ["second"]);
});

test("recovery adopts only the visible assessment stage and leaves hidden-stage review drafts untouched", async () => {
  const f = fixture(),
    key = "Edu24.drafts.second.previous-assessment";
  const original = {
    key,
    workspace: "second",
    generation: 3,
    updatedAt: "2026-11-02T00:00:00Z",
    entries: [
      {
        kind: "k",
        classId: "classroom",
        lid: "lesson",
        sid: "student",
        field: "theory",
        value: "99",
        baseRevision: 0,
        review: true,
      },
      {
        kind: "k",
        classId: "classroom",
        lid: "lesson",
        sid: "student",
        field: "midtermTheory",
        value: "17",
        baseRevision: 1,
      },
    ],
  };
  f.rows.set(key, clone(original));
  await f.context.select("second", "midterm", f.identity);
  assert.equal(f.context.pending, 1);
  await f.context.flush({ strict: true });
  assert.deepEqual(f.rows.get(key).entries, [original.entries[0]]);
  assert.ok(f.rows.get(key).generation > original.generation);
  assert.equal(
    f.data.get("second").schools[0].classes[0].lessons[0].kardaneshScores
      .student.midtermTheory,
    17,
  );
  await f.context.select("second", "final", f.identity);
  assert.equal(f.context.pending, 1);
  await assert.rejects(f.context.flush({ strict: true }));
});

test("a stage cannot write another stage's raw fields through a tampered input", async () => {
  const f = fixture(),
    ctx = await f.context.select("second", "midterm", f.identity);
  assert.throws(() => f.context.input(f.input(ctx, "theory", "18")));
  assert.equal(f.context.pending, 0);
  assert.equal(f.effects.writes.length, 0);
});

test("memory snapshot retains compatible pending grades when both persistent draft stores fail", async () => {
  const f = fixture(),
    ctx = await f.context.select("second", "final", f.identity);
  f.c.localStorage = {
    setItem() {
      throw Error("local quota");
    },
  };
  f.c.connection.transaction = () => {
    throw Error("IDB quota");
  };
  f.context.input(f.input(ctx, "theory", "99"));
  await assert.rejects(f.c.draftWriter);
  const row = f.context.snapshot();
  assert.equal(row.workspace, "second");
  assert.equal(row.entries[0].value, "99");
  assert.equal(
    f.c.EduGradeDrafts.portableGradeDrafts([row], [...f.periods.values()])
      .length,
    1,
  );
  row.entries[0].value = "changed";
  assert.equal(f.context.snapshot().entries[0].value, "99");
});

test("ordinary active-source saves make its selected assessment read-only with a visible reselection notice", async () => {
  const f = fixture(),
    selected = await f.context.select("first", "midterm", f.identity),
    input = f.input(selected, "midtermTheory", "18"),
    before = JSON.stringify(f.c.db),
    classroom = f.c.db.schools[0].classes[0];
  f.c.workspace = { ...f.c.workspace, revision: 2 };
  assert.equal(f.context.readOnly(input), true);
  const html = f.c.buildAssessmentEditor(classroom, classroom.lessons[0]);
  assert.match(html, /صفحه را دوباره بارگذاری/);
  assert.throws(() => f.context.input(input));
  assert.equal(f.context.pending, 0);
  assert.equal(f.effects.writes.length, 0);
  assert.equal(JSON.stringify(f.c.db), before);
});

test("a delayed assessment draft cannot recreate rows after another tab replaces the installation before its notification arrives", async () => {
  const f = fixture(),
    ctx = await f.context.select("second", "final", f.identity);
  let resume;
  f.c.draftWriter = new Promise((resolve) => {
    resume = resolve;
  });
  f.context.input(f.input(ctx, "theory", "99"));
  f.markers.set("@installation-reset", {
    key: "@installation-reset",
    value: { token: "installation-b" },
  });
  assert.equal(
    f.c.installationToken,
    "installation-a",
    "the old tab has not received the replacement event",
  );
  resume();
  await assert.rejects(
    f.c.draftWriter,
    (error) => error.code === "INSTALLATION_CHANGED",
  );
  assert.equal(f.effects.drafts.length, 0);
  assert.equal(f.rows.size, 0);
  assert.equal(
    f.local.size,
    0,
    "the obsolete local copy cannot resurface after reload",
  );
  assert.equal(
    f.context.pending,
    1,
    "the rejected input remains available in memory",
  );
});

test("a rejected old-installation assessment persist preserves a different replacement local draft at the same key", async () => {
  const f = fixture(),
    ctx = await f.context.select("second", "final", f.identity);
  let resume;
  f.c.draftWriter = new Promise((resolve) => {
    resume = resolve;
  });
  f.context.input(f.input(ctx, "theory", "99"));
  const key = [...f.local.keys()][0],
    replacement = JSON.stringify({ entries: [{ value: "restored draft" }] });
  f.local.set(key, replacement);
  f.markers.set("@installation-reset", {
    key: "@installation-reset",
    value: { token: "installation-b" },
  });
  resume();
  await assert.rejects(
    f.c.draftWriter,
    (error) => error.code === "INSTALLATION_CHANGED",
  );
  assert.equal(f.local.get(key), replacement);
  assert.equal(f.effects.drafts.length, 0);
});

test("assessment drafts remain writable for an installation created before reset markers existed", async () => {
  const f = fixture();
  f.c.installationToken = "";
  f.markers.clear();
  const ctx = await f.context.select("second", "final", f.identity);
  f.context.input(f.input(ctx, "theory", "99"));
  await f.c.draftWriter;
  assert.equal(f.effects.drafts.length, 1);
  assert.equal(f.rows.size, 1);
  assert.equal(f.local.size, 1);
});

for (const replaceBeforeCommit of [false, true]) {
  test(
    "assessment grade commit uses the real atomic installation guard" +
      (replaceBeforeCommit
        ? " despite identical restored revision and suppressed notifications"
        : " with the matching selected installation"),
    async () => {
      const f = fixture(),
        ctx = await f.context.select("second", "final", f.identity),
        base = f.c.connection.transaction.bind(f.c.connection),
        writes = [];
      const stores = {
        records: new Map(),
        catalog: new Map([...f.periods].map(([id, row]) => [id, clone(row)])),
        events: new Map(),
        undo: new Map(),
      };
      for (const [id, data] of f.data)
        for (const [logical, value] of f.c.collectRecords(data))
          stores.records.set(id + "|" + logical, {
            key: id + "|" + logical,
            workspace: id,
            logical,
            value: clone(value),
          });
      stores.records.set(
        "@installation-reset",
        clone(f.markers.get("@installation-reset")),
      );
      f.c.EduDataStoreRuntime = { transactionDone: (tx) => tx.done };
      f.c.connection.transaction = (names, mode) => {
        if (!Array.isArray(names) || !names.includes("catalog"))
          return base(names, mode);
        assert.deepEqual(Array.from(names), [
          "records",
          "catalog",
          "events",
          "undo",
        ]);
        assert.equal(mode, "readwrite");
        if (replaceBeforeCommit) {
          stores.records.get("@installation-reset").value.token =
            "installation-b";
          f.markers.get("@installation-reset").value.token = "installation-b";
        }
        const staged = clone(stores);
        let resolve,
          reject,
          pending = 0,
          aborted = false;
        const tx = {
          done: new Promise((yes, no) => {
            resolve = yes;
            reject = no;
          }),
          abort() {
            aborted = true;
            reject(Error("aborted"));
          },
          objectStore(name) {
            assert.ok(names.includes(name));
            return {
              get(key) {
                const request = {};
                pending++;
                queueMicrotask(() => {
                  if (aborted) return;
                  request.result = clone(staged[name].get(key));
                  request.onsuccess?.();
                  if (!--pending && !aborted) {
                    for (const [n, rows] of Object.entries(staged))
                      stores[n] = rows;
                    resolve();
                  }
                });
                return request;
              },
              put(row) {
                writes.push([name, clone(row)]);
                staged[name].set(
                  name === "records" ? row.key : row.id,
                  clone(row),
                );
              },
              add(row) {
                writes.push([name, clone(row)]);
                staged[name].set("event", clone(row));
              },
              delete(key) {
                writes.push([name, key]);
                staged[name].delete(key);
              },
            };
          },
        };
        return tx;
      };
      vm.runInContext(
        fs.readFileSync(
          path.join(__dirname, "../src/data/record-transaction.js"),
          "utf8",
        ),
        f.c,
      );
      f.context.input(f.input(ctx, "theory", "17"));
      await f.c.draftWriter;
      const operation = f.context.flush({ strict: true });
      if (replaceBeforeCommit) {
        await assert.rejects(
          operation,
          (error) => error.code === "INSTALLATION_CHANGED",
        );
        assert.equal(writes.length, 0);
        assert.equal(stores.catalog.get("second").revision, 1);
        assert.equal(
          stores.records.get("second|class:classroom").value.lessons[0]
            .kardaneshScores.student.theory,
          10,
        );
        assert.equal(f.c.installationToken, "installation-a");
        assert.equal(ctx.entries.values().next().value.review, true);
      } else {
        await operation;
        assert.equal(stores.catalog.get("second").revision, 2);
        assert.equal(
          stores.records.get("second|class:classroom").value.lessons[0]
            .kardaneshScores.student.theory,
          17,
        );
      }
    },
  );
}
test("assessment selection captures installation before an awaited stage lookup", async () => {
  const f = fixture(),
    ensure = f.c.ensureAcademicAssessmentTerm;
  f.c.ensureAcademicAssessmentTerm = async (kind) => {
    const period = await ensure(kind);
    f.c.installationToken = "installation-b";
    return period;
  };
  await assert.rejects(f.context.select("second", "final", f.identity));
  assert.equal(f.effects.writes.length, 0);
  assert.equal(f.context.pending, 0);
});
test("a selected assessment never refreshes its expected epoch from newer global state", async () => {
  const f = fixture(),
    ctx = await f.context.select("second", "final", f.identity);
  f.context.input(f.input(ctx, "theory", "17"));
  await f.c.draftWriter;
  f.c.installationToken = "installation-b";
  f.markers.get("@installation-reset").value.token = "installation-b";
  await assert.rejects(
    f.context.flush({ strict: true }),
    (error) => error.code === "INSTALLATION_CHANGED",
  );
  assert.equal(f.effects.writes.length, 0);
  assert.equal(ctx.installation, "installation-a");
});
test("assessment commits preserve all unrelated class and schedule metadata from targeted snapshots", async () => {
  const f = fixture(),
    target = f.data.get("second");
  target.schools.push({
    id: "other-school",
    name: "Other",
    classes: [{ id: "other-class", students: [], lessons: [] }],
  });
  target.masterSchedule = {
    "day0-0-all": {
      schoolId: "other-school",
      classId: "other-class",
      lessonId: "other-course",
    },
  };
  const ctx = await f.context.select("second", "final", f.identity),
    commit = f.c.EduRecordTransaction.commit;
  f.c.EduRecordTransaction.commit = async (args) => {
    assert.deepEqual(plain(args.records.get("meta").layout), [
      { id: "school", name: "School", classes: ["classroom"] },
      { id: "other-school", name: "Other", classes: ["other-class"] },
    ]);
    assert.deepEqual(
      plain(args.records.get("meta").masterSchedule),
      target.masterSchedule,
    );
    assert.equal(
      args.changed.some(([key]) => key === "meta"),
      false,
    );
    assert.equal(args.expectedInstallation, "installation-a");
    return commit(args);
  };
  f.context.input(f.input(ctx, "theory", "17"));
  await f.context.flush({ strict: true });
  assert.equal(target.schools[1].classes[0].id, "other-class");
});
for (const invalid of [
  "unknown-kind",
  "malformed-entries",
  "malformed-generation",
]) {
  test(
    "assessment recovery rejects " +
      invalid +
      " in the newest saved row instead of resurrecting the older local grade",
    async () => {
      const f = fixture(),
        key = "Edu24.drafts.second.owner-assessment-classroom-lesson",
        old = {
          key,
          workspace: "second",
          generation: 1,
          updatedAt: "2026-11-02T00:00:00Z",
          entries: [
            {
              kind: "k",
              classId: "classroom",
              lid: "lesson",
              sid: "student",
              field: "theory",
              value: "15",
              baseRevision: 1,
            },
          ],
        },
        newer = clone(old);
      newer.generation = 2;
      newer.updatedAt = "2026-11-02T01:00:00Z";
      if (invalid === "unknown-kind") newer.entries[0].kind = "future";
      if (invalid === "malformed-entries") newer.entries = {};
      if (invalid === "malformed-generation") newer.generation = -1;
      f.local.set(key, JSON.stringify(old));
      f.rows.set(key, newer);
      await assert.rejects(
        f.context.select("second", "final", f.identity),
        (error) => error.code === "GRADE_DRAFT_INVALID",
      );
      assert.equal(f.effects.writes.length, 0);
      assert.equal(f.context.pending, 0);
      assert.equal(f.rows.get(key), newer);
    },
  );
}
test("assessment recovery preserves a long invalid newest value for review without older grade resurrection", async () => {
  const f = fixture(),
    key = "Edu24.drafts.second.owner-assessment-classroom-lesson",
    old = {
      key,
      workspace: "second",
      generation: 1,
      updatedAt: "2026-11-02T00:00:00Z",
      entries: [
        {
          kind: "k",
          classId: "classroom",
          lid: "lesson",
          sid: "student",
          field: "theory",
          value: "15",
          baseRevision: 1,
        },
      ],
    },
    newer = clone(old);
  newer.generation = 2;
  newer.updatedAt = "2026-11-02T01:00:00Z";
  newer.entries[0].value = "9".repeat(101);
  f.local.set(key, JSON.stringify(old));
  f.rows.set(key, newer);
  const ctx = await f.context.select("second", "final", f.identity);
  assert.equal(ctx.entries.get("student|theory").value, "9".repeat(101));
  await assert.rejects(f.context.flush({ strict: true }));
  assert.equal(f.effects.writes.length, 0);
});

test("assessment recovery selects the newest row before validating superseded malformed local entries", async () => {
  const f = fixture(),
    key = "Edu24.drafts.second.owner-assessment-classroom-lesson",
    old = {
      key,
      workspace: "second",
      generation: 1,
      updatedAt: "2026-11-02T00:00:00Z",
      entries: {},
    },
    newer = {
      ...old,
      generation: 2,
      updatedAt: "2026-11-02T01:00:00Z",
      entries: [],
    };
  f.local.set(key, JSON.stringify(old));
  f.rows.set(key, newer);
  await f.context.select("second", "final", f.identity);
  assert.equal(f.context.pending, 0);
});
