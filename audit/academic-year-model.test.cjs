"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const context = vm.createContext({ structuredClone, Intl, Date });
for (const name of ["calendar", "academic-year", "academic-year-model"])
  vm.runInContext(
    fs.readFileSync(
      path.join(__dirname, "../src/domain/" + name + ".js"),
      "utf8",
    ),
    context,
  );
const model = context.EduAcademicYearModel,
  plain = (value) => JSON.parse(JSON.stringify(value));
function part(role = "first") {
  return {
    period: {
      id: role,
      year: "1405-1406",
      termKind: role,
      term: role === "first" ? "اول" : "دوم",
      revision: 3,
      closed: false,
    },
    data: {
      schemaVersion: 26,
      settings: {
        academicYear: "1405-1406",
        academicTerm: role === "first" ? "اول" : "دوم",
      },
      masterSchedule: {},
      activeDays: [0, 1, 2, 3, 4],
      periods: 6,
      schools: [
        {
          id: "school",
          name: "مدرسه",
          classes: [
            {
              id: "class",
              name: "کلاس",
              students: [{ id: "student", name: "هنرجو", code: "001" }],
              archivedStudents: [],
              lessons: [
                {
                  id: "lesson",
                  name: "درس",
                  gradeMode: "kardanesh",
                  kardaneshScores: {},
                  poudmans: [],
                },
              ],
            },
          ],
        },
      ],
      sessions: [],
      notHeldSessions: [],
      migrationWarnings: [],
    },
  };
}
const classroom = (p) => p.data.schools[0].classes[0],
  lesson = (p) => classroom(p).lessons[0],
  convertedLesson = (result) => result.data.schools[0].classes[0].lessons[0];
const session = (id = "session", date = "2026-09-23", period = 0) => ({
  id,
  date,
  period,
  schoolId: "school",
  classId: "class",
  lessonId: "lesson",
  roster: [{ id: "student", name: "هنرجو" }],
  attendance: { student: "present" },
  scores: [],
});

test("annual conversion keeps four independent results, zero and source snapshots", () => {
  const first = part(),
    second = part("second");
  lesson(first).kardaneshScores.student = {
    midtermTheory: 0,
    midtermPractical: 10,
    theory: 12,
    practical: 14,
    final: 13,
  };
  lesson(second).kardaneshScores.student = {
    midtermTheory: 15,
    midtermPractical: 16,
    theory: 19,
    practical: 20,
  };
  const input = JSON.stringify([first, second]),
    result = model.convert([first, second]);
  assert.equal(JSON.stringify([first, second]), input);
  assert.deepEqual(plain(convertedLesson(result).assessmentScores), {
    "assessment-1": { student: { practical: 10, theory: 0 } },
    "assessment-2": { student: { practical: 14, theory: 12 } },
    "assessment-3": { student: { practical: 16, theory: 15 } },
    "assessment-4": { student: { practical: 20, theory: 19 } },
  });
  assert.equal(result.data.schemaVersion, 27);
  assert.equal(result.catalog.scope, "academic-year");
  assert.equal(Object.hasOwn(result.catalog, "term"), false);
  assert.equal(Object.hasOwn(result.catalog, "termKind"), false);
  assert.equal(Object.hasOwn(result.data.settings, "academicTerm"), false);
  assert.equal(
    Object.hasOwn(convertedLesson(result), "kardaneshScores"),
    false,
  );
  assert.deepEqual(plain(result.archive), [first, second]);
});
test("one legacy part creates no invented scores for absent stages", () => {
  const result = model.convert([part("second")]);
  assert.deepEqual(
    plain(convertedLesson(result).assessmentScores),
    Object.fromEntries(model.slots.map((slot) => [slot, {}])),
  );
});
test("sessions from both sources remain in one year and colliding ids are mapped", () => {
  const first = part(),
    second = part("second");
  first.data.sessions = [session()];
  second.data.sessions = [session("session", "2027-01-21")];
  const result = model.convert([first, second]);
  assert.equal(result.data.sessions.length, 2);
  assert.equal(new Set(result.data.sessions.map((row) => row.id)).size, 2);
  for (const original of [first, second]) {
    const mapped = result.sourceMap[original.period.id].sessions.session;
    assert.deepEqual(
      plain(result.data.sessions.find((row) => row.id === mapped)),
      { ...original.data.sessions[0], id: mapped },
    );
  }
});
test("conversion never silently deduplicates sessions occupying the same physical bell", () => {
  const first = part(),
    second = part("second");
  first.data.sessions = [session()];
  second.data.sessions = [session("other")];
  assert.throws(() => model.convert([first, second]), {
    code: "ACADEMIC_YEAR_CONVERSION_CONFLICT",
    path: "2026-09-23|0",
  });
});
test("cancellation reasons are retained and cannot replace a real session", () => {
  const first = part(),
    second = part("second");
  second.data.notHeldSessions = [
    {
      id: "cancelled",
      date: "2026-12-22",
      period: 0,
      schoolId: "school",
      classId: "class",
      lessonId: "lesson",
      reason: "exams",
      reasonDetail: "امتحانات",
    },
  ];
  assert.deepEqual(
    plain(model.convert([first, second]).data.notHeldSessions),
    second.data.notHeldSessions,
  );
  first.data.sessions = [session("session", "2026-12-22")];
  assert.throws(() => model.convert([first, second]), {
    code: "ACADEMIC_YEAR_CONVERSION_CONFLICT",
  });
});
test("historical students and their scores survive without reactivating them", () => {
  const first = part(),
    second = part("second");
  classroom(second).students = [];
  lesson(first).kardaneshScores.student = { theory: 18 };
  const result = model.convert([first, second]),
    c = result.data.schools[0].classes[0];
  assert.equal(c.students.length, 0);
  assert.deepEqual(plain(c.archivedStudents), classroom(first).students);
  assert.equal(
    c.lessons[0].assessmentScores["assessment-2"].student.theory,
    18,
  );
});
test("different student identities never merge by name or duplicate code", () => {
  const first = part(),
    second = part("second");
  classroom(second).students[0].id = "different";
  assert.throws(() => model.convert([first, second]), {
    code: "ACADEMIC_YEAR_CONVERSION_CONFLICT",
  });
});
test("module and work-unit official grades are merged only when compatible", () => {
  const first = part(),
    second = part("second");
  for (const p of [first, second])
    lesson(p).poudmans = [
      {
        id: "pod",
        name: "پودمان",
        podScores: {},
        units: [
          { id: "unit", name: "واحد", unitScores: {}, competencyScores: {} },
        ],
      },
    ];
  lesson(first).poudmans[0].podScores = { student: { m: 0, c: 2 } };
  lesson(second).poudmans[0].units[0].competencyScores = {
    student: { m: 4, c: 3 },
  };
  const result = convertedLesson(model.convert([first, second]));
  assert.deepEqual(plain(result.poudmans[0].podScores), {
    student: { m: 0, c: 2 },
  });
  assert.deepEqual(plain(result.poudmans[0].units[0].competencyScores), {
    student: { m: 4, c: 3 },
  });
  lesson(second).poudmans[0].podScores = { student: { m: 5, c: 3 } };
  assert.throws(() => model.convert([first, second]), {
    code: "ACADEMIC_YEAR_CONVERSION_CONFLICT",
  });
});
test("legacy unit scores are not averaged or overwritten to manufacture an annual result", () => {
  const first = part(),
    second = part("second");
  for (const p of [first, second])
    lesson(p).poudmans = [
      {
        id: "pod",
        units: [
          { id: "unit", unitScores: { student: { m: p === first ? 10 : 20 } } },
        ],
      },
    ];
  assert.throws(() => model.convert([first, second]), {
    code: "ACADEMIC_YEAR_CONVERSION_CONFLICT",
  });
});
test("duplicate roles, incompatible year labels, unknown roles and future schemas stop conversion", () => {
  assert.throws(() => model.convert([part(), part()]), {
    code: "ACADEMIC_YEAR_CONVERSION_CONFLICT",
  });
  const bad = part("second");
  bad.period.year = "1406-1407";
  assert.throws(() => model.convert([part(), bad]), {
    code: "ACADEMIC_YEAR_CONVERSION_CONFLICT",
  });
  assert.throws(() => model.convert([part("summer")]), {
    code: "ACADEMIC_YEAR_CONVERSION_CONFLICT",
  });
  const future = part();
  future.data.schemaVersion = 27;
  assert.throws(() => model.convert([future]), {
    code: "ACADEMIC_YEAR_CONVERSION_CONFLICT",
  });
});
test("an unscoped legacy source cannot silently choose the active roster from another source", () => {
  const unknown = part();
  unknown.period.id = "unknown";
  delete unknown.period.termKind;
  unknown.period.term = "سوابق پیشین";
  unknown.data.settings.academicTerm = "سوابق پیشین";
  const before = JSON.stringify(unknown);
  assert.equal(model.convert([unknown]).data.schemaVersion, 27);
  for (const other of [
    part(),
    {
      ...structuredClone(unknown),
      period: { ...unknown.period, id: "unknown-2" },
    },
  ])
    assert.throws(() => model.convert([unknown, other]), {
      code: "ACADEMIC_YEAR_CONVERSION_CONFLICT",
    });
  assert.equal(JSON.stringify(unknown), before);
});

test("schedule, grading policy and password conflicts stop without changing the source", () => {
  for (const mutate of [
    (p) => {
      p.data.masterSchedule = { 0: { 0: { lessonId: "lesson" } } };
    },
    (p) => {
      p.data.settings.password = "different";
    },
    (p) => {
      lesson(p).name = "دیگر";
    },
  ]) {
    const first = part(),
      second = part("second");
    first.data.settings.password = "original";
    second.data.settings.password = "original";
    mutate(second);
    const before = JSON.stringify([first, second]);
    assert.throws(() => model.convert([first, second]), {
      code: "ACADEMIC_YEAR_CONVERSION_CONFLICT",
    });
    assert.equal(JSON.stringify([first, second]), before);
  }
});
test("year closure is inherited only when every source was closed", () => {
  const first = part(),
    second = part("second");
  first.period.closed = true;
  assert.equal(model.convert([first, second]).catalog.closed, false);
  second.period.closed = true;
  assert.equal(model.convert([first, second]).catalog.closed, true);
});
test("malformed grades, orphan grade identities and unsafe keys are rejected", () => {
  for (const score of [{ theory: 21 }, { theory: "12" }, { theory: -1 }]) {
    const p = part();
    lesson(p).kardaneshScores.student = score;
    assert.throws(() => model.convert([p]), {
      code: "ACADEMIC_YEAR_CONVERSION_CONFLICT",
    });
  }
  const orphan = part();
  lesson(orphan).kardaneshScores.unknown = { theory: 12 };
  assert.throws(() => model.convert([orphan]), {
    code: "ACADEMIC_YEAR_CONVERSION_CONFLICT",
  });
  const unsafe = part();
  unsafe.data.extra = JSON.parse('{"__proto__":{"polluted":true}}');
  assert.throws(() => model.convert([unsafe]), {
    code: "ACADEMIC_YEAR_CONVERSION_CONFLICT",
  });
});

test("canonical annual JSON survives serialization with a detached calculation view per stage", () => {
  const first = part();
  lesson(first).kardaneshScores.student = { theory: 0 };
  const result = plain(model.convert([first]));
  assert.equal(model.validate(result.data, result.catalog), true);
  const course = convertedLesson(result),
    view = model.assessment(course, "assessment-2");
  assert.equal(view.kardaneshScores.student.theory, 0);
  view.kardaneshScores.student.theory = 20;
  assert.equal(course.assessmentScores["assessment-2"].student.theory, 0);
  assert.equal(Object.hasOwn(course, "kardaneshScores"), false);
  assert.throws(() => model.assessment(course, "unknown"), {
    code: "ACADEMIC_YEAR_CONVERSION_CONFLICT",
  });
});
test("annual validation checks stage banks, source identity, schema and year scope", () => {
  for (const mutate of [
    (r) => {
      delete convertedLesson(r).assessmentScores["assessment-1"];
    },
    (r) => {
      convertedLesson(r).assessmentScores.extra = {};
    },
    (r) => {
      convertedLesson(r).assessmentScores["assessment-1"].orphan = {
        theory: 10,
      };
    },
    (r) => {
      r.catalog.term = "اول";
    },
    (r) => {
      r.data.settings.academicTerm = "اول";
    },
    (r) => {
      r.data.settings.academicYear = "1406-1407";
    },
    (r) => {
      r.catalog.revision = 0;
    },
  ]) {
    const result = plain(model.convert([part()]));
    mutate(result);
    assert.throws(() => model.validate(result.data, result.catalog), {
      code: "ACADEMIC_YEAR_CONVERSION_CONFLICT",
    });
  }
});
test("annual conversion rejects invalid session dates and missing ownership", () => {
  for (const mutate of [
    (s) => {
      s.date = "2026-02-30";
    },
    (s) => {
      s.period = 12;
    },
    (s) => {
      s.schoolId = "missing";
    },
    (s) => {
      s.classId = "missing";
    },
    (s) => {
      s.lessonId = "missing";
    },
  ]) {
    const p = part(),
      row = session();
    mutate(row);
    p.data.sessions.push(row);
    assert.throws(() => model.convert([p]), {
      code: "ACADEMIC_YEAR_CONVERSION_CONFLICT",
    });
  }
});
test("conflicting private metadata is rejected rather than discarded", () => {
  const first = part(),
    second = part("second");
  first.data.customSettings = { teacherName: "first" };
  second.data.customSettings = { teacherName: "second" };
  assert.throws(() => model.convert([first, second]), {
    code: "ACADEMIC_YEAR_CONVERSION_CONFLICT",
  });
});

function installation(parts) {
  const records = parts.flatMap(({ period, data }) =>
    [...collect(data)].map(([logical, value]) => ({
      key: period.id + "|" + logical,
      workspace: period.id,
      logical,
      value,
    })),
  );
  return {
    format: "EduManager.FullBackup",
    version: 2,
    schemaVersion: 26,
    activeWorkspace: parts[0].period.id,
    stores: {
      catalog: parts.map((p) => p.period),
      records,
      events: [],
      reports: [],
      backups: [],
      undo: [],
      drafts: [],
    },
    reportDrafts: {},
    gradeDrafts: [],
  };
}
function collect(data) {
  const { schools, sessions, ...meta } = structuredClone(data);
  return new Map([
    [
      "meta",
      {
        ...meta,
        layout: schools.map((s) => ({
          id: s.id,
          name: s.name,
          classes: s.classes.map((c) => c.id),
        })),
      },
    ],
    ...schools.flatMap((s) => s.classes.map((c) => ["class:" + c.id, c])),
    ...sessions.map((s) => ["session:" + s.id, s]),
  ]);
}
function decode(rows, { workspaceId }) {
  assert.equal(
    rows.every((r) => r.workspace === workspaceId),
    true,
  );
  const byKey = new Map(rows.map((row) => [row.logical, row.value])),
    meta = structuredClone(byKey.get("meta")),
    layout = meta.layout;
  delete meta.layout;
  return {
    data: {
      ...meta,
      schools: layout.map((s) => ({
        id: s.id,
        name: s.name,
        classes: s.classes.map((cid) =>
          structuredClone(byKey.get("class:" + cid)),
        ),
      })),
      sessions: rows
        .filter((r) => r.logical.startsWith("session:"))
        .map((r) => structuredClone(r.value)),
    },
  };
}
const adapters = { collect, decode, validateLegacy: (value) => ({ value }) };

test("installation plan groups years, remaps active ownership and retains the complete original archive", () => {
  const first = part(),
    second = part("second"),
    source = installation([first, second]);
  source.stores.undo.push({
    id: "first",
    revision: 3,
    before: [{ key: "class:class", value: classroom(first) }],
  });
  source.stores.events.push({
    id: 1,
    workspace: "first",
    action: "old event",
    revision: 2,
  });
  source.stores.reports.push({
    id: "report",
    workspace: "first",
    term: "اول",
    classes: [],
  });
  source.stores.backups.push({
    id: "backup",
    workspace: "first",
    db: first.data,
  });
  const original = JSON.stringify(source),
    plan = model.planInstallation(source, adapters);
  assert.equal(JSON.stringify(source), original);
  assert.equal(plan.value.version, 3);
  assert.equal(plan.value.schemaVersion, 27);
  assert.equal(plan.value.stores.catalog.length, 1);
  assert.equal(plan.value.activeWorkspace, "second");
  assert.equal(plan.value.stores.events[0].workspace, "second");
  assert.equal(plan.value.stores.reports[0].workspace, "second");
  assert.equal(plan.value.stores.reports[0].term, "اول");
  assert.equal(plan.value.stores.backups[0].workspace, "second");
  assert.deepEqual(plain(plan.value.stores.backups[0].db), first.data);
  assert.equal(plan.value.stores.undo.length, 0);
  assert.deepEqual(plain(plan.archive), source);
  assert.equal(
    model.validate(
      decode(plan.value.stores.records, { workspaceId: "second" }).data,
      plan.value.stores.catalog[0],
    ),
    true,
  );
});
test("installation preflight validates before decoding and rejects malformed or orphan grade drafts", () => {
  const source = installation([part()]);
  assert.throws(
    () =>
      model.planInstallation(source, {
        ...adapters,
        validateLegacy() {
          throw Error("invalid source");
        },
        decode() {
          assert.fail("must not decode");
        },
      }),
    /invalid source/,
  );
  for (const where of ["gradeDrafts", "durable"]) {
    const copy = structuredClone(source),
      draft = { key: "draft", entries: [{ sid: "student", value: "19" }] };
    if (where === "durable") copy.stores.drafts.push(draft);
    else copy.gradeDrafts.push(draft);
    assert.throws(() => model.planInstallation(copy, adapters), {
      code: "ACADEMIC_YEAR_CONVERSION_CONFLICT",
      path: "draft",
    });
  }
});

test("pending grade drafts migrate into explicit annual stages and require review", () => {
  const source = installation([part(), part("second")]);
  source.gradeDrafts = [
    {
      key: "Edu24.drafts.first.tab",
      workspace: "first",
      generation: 1,
      updatedAt: "2026-10-01",
      entries: [
        {
          kind: "k",
          classId: "class",
          lid: "lesson",
          sid: "student",
          field: "midtermTheory",
          value: "0",
        },
      ],
    },
  ];
  source.stores.drafts = [
    {
      key: "Edu24.drafts.second.tab",
      workspace: "second",
      generation: 2,
      updatedAt: "2027-01-01",
      entries: [
        {
          kind: "k",
          classId: "class",
          lid: "lesson",
          sid: "student",
          field: "practical",
          value: "19.5",
        },
      ],
    },
  ];
  const before = JSON.stringify(source),
    plan = model.planInstallation(source, adapters);
  assert.equal(JSON.stringify(source), before);
  assert.equal(plan.value.gradeDrafts.length, 2);
  assert.deepEqual(
    Array.from(plan.value.gradeDrafts, (row) => row.workspace),
    ["second", "second"],
  );
  assert.deepEqual(
    Array.from(plan.value.gradeDrafts, (row) => row.entries[0].field),
    ["assessment1Theory", "assessment4Practical"],
  );
  assert.equal(
    plan.value.gradeDrafts.every((row) => row.entries[0].review === true),
    true,
  );
  assert.equal(new Set(plan.value.gradeDrafts.map((row) => row.key)).size, 2);
  assert.equal(plan.value.gradeDrafts[0].entries[0].value, "0");
});

test("partial official assessments are indivisible and a retired gate never changes a raw grade", () => {
  const first = part(),
    second = part("second");
  for (const p of [first, second])
    lesson(p).poudmans = [
      {
        id: "pod",
        units: [],
        podScores: { student: { m: 0, c: 2, gate: p === first } },
      },
    ];
  const merged = convertedLesson(model.convert([first, second]));
  assert.deepEqual(plain(merged.poudmans[0].podScores), {
    student: { m: 0, c: 2 },
  });
  lesson(first).poudmans[0].podScores.student = { m: 4 };
  lesson(second).poudmans[0].podScores.student = { c: 3 };
  assert.throws(() => model.convert([first, second]), {
    code: "ACADEMIC_YEAR_CONVERSION_CONFLICT",
  });
});

test("installation archive retains the exact input before legacy normalization", () => {
  const source = installation([part()]);
  source.exportedAt = "original";
  const plan = model.planInstallation(source, {
    ...adapters,
    validateLegacy(value) {
      value.exportedAt = "normalized";
      return { value };
    },
  });
  assert.equal(plan.value.exportedAt, "normalized");
  assert.equal(plan.archive.exportedAt, "original");
  assert.equal(source.exportedAt, "original");
});
test("installation notes are remapped independently and conflicting text is never overwritten", () => {
  const source = installation([part(), part("second")]);
  source.reportDrafts = {
    first: { "first|daily|2026-10-01": { note: "one" } },
    second: { "second|daily|2027-01-01": { note: "two" } },
  };
  const plan = model.planInstallation(source, adapters);
  assert.deepEqual(plain(plan.value.reportDrafts), {
    second: {
      "second|daily|2026-10-01": { note: "one" },
      "second|daily|2027-01-01": { note: "two" },
    },
  });
  source.reportDrafts.second["second|daily|2026-10-01"] = {
    note: "conflicting",
  };
  assert.throws(() => model.planInstallation(source, adapters), {
    code: "ACADEMIC_YEAR_CONVERSION_CONFLICT",
  });
});

function annualDraftRecovery(rows) {
  const durable = new Map(rows.map((row) => [row.key, structuredClone(row)])),
    local = Object.create(null),
    modals = [],
    notices = [];
  Object.defineProperties(local, {
    getItem: { value: (key) => local[key] ?? null },
    setItem: { value: (key, value) => (local[key] = String(value)) },
    removeItem: { value: (key) => delete local[key] },
  });
  const c = vm.createContext({
    structuredClone,
    clone: structuredClone,
    workspace: { id: "second", revision: 4 },
    state: {},
    tabId: "sameTab",
    documentToken: "newDocument",
    installationToken: "annual-fixture",
    RESET_RECORD_KEY: "@installation-reset",
    resetBusy: false,
    connectionRetired: false,
    drafts: new Map(),
    draftGeneration: 0,
    draftWritesPending: 0,
    draftRecoveryFailed: false,
    draftWriter: Promise.resolve(),
    localStorage: local,
    assertWorkspaceReadable() {},
    esc: String,
    setStatus: (...args) => notices.push(args),
    showModal: (_title, html) => modals.push(html),
    reviewDrafts() {},
    transactionDone: (tx) => tx.done,
    requestPromise: (request) =>
      new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      }),
  });
  c.connection = {
    objectStoreNames: { contains: () => true },
    transaction() {
      const writes = [];
      let finish,
        fail,
        aborted = false;
      const tx = {
        done: new Promise((resolve, reject) => {
          finish = resolve;
          fail = reject;
        }),
        abort() {
          aborted = true;
          fail(Error("aborted"));
        },
        objectStore(name) {
          const request = (read) => {
            const result = {};
            queueMicrotask(() => {
              result.result = structuredClone(read());
              result.onsuccess?.();
            });
            return result;
          };
          return {
            index: () => ({
              getAll: (workspace) =>
                request(() =>
                  [...durable.values()].filter(
                    (row) => row.workspace === workspace,
                  ),
                ),
            }),
            get: (key) =>
              request(() =>
                name === "records"
                  ? { key, value: { token: "annual-fixture" } }
                  : durable.get(key),
              ),
            put: (row) =>
              writes.push(() => durable.set(row.key, structuredClone(row))),
            delete: (key) => writes.push(() => durable.delete(key)),
          };
        },
      };
      setImmediate(() => {
        if (aborted) return;
        for (const write of writes) write();
        finish();
      });
      return tx;
    },
  };
  for (const source of [
    "domain/grade-drafts.js",
    "workspace/drafts/persistence.js",
    "workspace/core/async-target.js",
    "workspace/collaboration/session-drafts.js",
  ])
    vm.runInContext(
      fs.readFileSync(path.join(__dirname, "../src", source), "utf8"),
      c,
    );
  return { c, durable, local, modals, notices };
}

for (const legacyKeys of [false, true])
  test(
    "independent migrated drafts survive export, live-tab reload and explicit recovery: " +
      (legacyKeys ? "already-converted suffixes" : "new owner keys"),
    async () => {
      const source = installation([part(), part("second")]);
      source.gradeDrafts = ["first", "second"].map((workspace, index) => ({
        key: "Edu24.drafts." + workspace + ".sameTab.oldDocument",
        workspace,
        generation: index + 1,
        updatedAt: "2026-10-0" + (index + 1),
        entries: [
          {
            kind: "k",
            classId: "class",
            lid: "lesson",
            sid: "student",
            field: "theory",
            value: index ? "19" : "0",
            baseRevision: 3,
          },
        ],
      }));
      const before = JSON.stringify(source),
        plan = model.planInstallation(source, adapters),
        rows = plain(plan.value.gradeDrafts);
      if (legacyKeys)
        rows.forEach((row, index) => {
          row.key =
            "Edu24.drafts.second.sameTab.oldDocument.from-" +
            (index ? "second" : "first");
        });
      const f = annualDraftRecovery(rows),
        portable = () =>
          f.c.EduGradeDrafts.portableGradeDrafts(
            [...f.durable.values()],
            plan.value.stores.catalog,
          ),
        inputs = () =>
          plain(portable().flatMap((row) => row.entries)).map((entry) => [
            entry.field,
            entry.value,
          ]);
      assert.equal(JSON.stringify(source), before);
      assert.equal(portable().length, 2);
      assert.deepEqual(inputs(), [
        ["assessment2Theory", "0"],
        ["assessment4Theory", "19"],
      ]);
      assert.ok(rows.every((row) => row.entries[0].review === true));
      assert.ok(rows.every((row) => row.entries[0].baseRevision === 3));
      await f.c.loadDrafts();
      assert.equal(f.c.drafts.size, 0, "foreign sources are not auto-applied");
      for (const row of rows)
        assert.deepEqual(plain(f.durable.get(row.key)), row);
      await f.c.openOtherDrafts();
      for (const row of rows)
        assert.ok(f.modals.at(-1).includes('data-key="' + row.key + '"'));
      await f.c.adoptDrafts(rows[0].key);
      assert.equal(f.durable.get(rows[0].key).entries.length, 0);
      assert.equal(f.durable.get(rows[1].key).entries.length, 1);
      assert.equal(inputs().length, 2);
      await f.c.adoptDrafts(rows[1].key);
      assert.equal(f.c.drafts.size, 2);
      assert.equal(portable().length, 1);
      assert.deepEqual(inputs(), [
        ["assessment2Theory", "0"],
        ["assessment4Theory", "19"],
      ]);
      await f.c.loadDrafts();
      assert.equal(f.c.drafts.size, 2);
      assert.ok([...f.c.drafts.values()].every((entry) => entry.review));
      assert.ok(
        [...f.c.drafts.values()].every((entry) => entry.baseRevision === 3),
      );
      assert.equal(f.c.draftRecoveryFailed, false);
      const restored = annualDraftRecovery(plain(portable()));
      await restored.c.loadDrafts();
      assert.equal(restored.c.drafts.size, 2);
      assert.deepEqual(
        plain([...restored.c.drafts.values()]).map((entry) => entry.value),
        ["0", "19"],
      );
      const repeated = model.planInstallation(plan.value, adapters);
      assert.deepEqual(
        plain(repeated.value.gradeDrafts).map((row) => row.key),
        plain(plan.value.gradeDrafts).map((row) => row.key),
      );
    },
  );

test("migration provenance never authorizes replacing a conflicting local draft", async () => {
  const rows = ["first", "second"].map((source, index) => ({
      key: "Edu24.drafts.second.sameTab.doc.from-" + source,
      workspace: "second",
      generation: index + 1,
      updatedAt: "2026-10-01",
      entries: [
        {
          kind: "k",
          classId: "class",
          lid: "lesson",
          sid: "student",
          field: "assessment2Theory",
          value: index ? "19" : "0",
          review: true,
          baseRevision: 3,
        },
      ],
    })),
    f = annualDraftRecovery(rows);
  await f.c.loadDrafts();
  await f.c.adoptDrafts(rows[0].key);
  await assert.rejects(f.c.adoptDrafts(rows[1].key), /هیچ ورودی جایگزین نشد/);
  assert.equal([...f.c.drafts.values()][0].value, "0");
  assert.deepEqual(plain(f.durable.get(rows[1].key)), rows[1]);
});
