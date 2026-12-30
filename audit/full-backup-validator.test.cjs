"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const c = vm.createContext({ structuredClone });
for (const source of [
  "domain/calendar.js",
  "domain/academic-year.js",
  "domain/grade-drafts.js",
])
  vm.runInContext(
    fs.readFileSync(path.join(__dirname, "../src", source), "utf8"),
    c,
  );
vm.runInContext(
  fs.readFileSync(
    path.join(__dirname, "../src/validation/full-backup.js"),
    "utf8",
  ),
  c,
);
const dependencies = {
  backupStores: ["catalog", "records", "events", "backups", "undo", "reports"],
  assertSafeDataTree() {},
  isDataObject: (x) => !!x && typeof x === "object" && !Array.isArray(x),
  isSafeRecordId: (x) => typeof x === "string" && /^[a-z0-9_]+$/.test(x),
  validateReportNotes() {},
  decodeWorkspaceRecords: (rows) => ({
    data: rows.find((row) => row.logical === "meta").value,
  }),
  validateFrozenReport() {},
  normalizeDB() {},
  validatedUndoCandidate() {},
  isSupportedGradeDraft: c.EduGradeDrafts.isSupportedGradeDraft,
};
const validate = c.EduFullBackupValidator.create(dependencies);
const fixture = () => ({
  format: "EduManager.FullBackup",
  version: 2,
  schemaVersion: 26,
  activeWorkspace: "first",
  gradeDrafts: [],
  stores: {
    catalog: [
      {
        id: "first",
        revision: 1,
        closed: false,
        createdAt: "2026-10-27T00:00:00Z",
        year: "1405-1406",
        term: "اول",
      },
    ],
    records: [
      {
        key: "first|meta",
        workspace: "first",
        logical: "meta",
        value: {
          layout: [],
          settings: { academicYear: "1405-1406", academicTerm: "اول" },
        },
      },
    ],
    events: [
      {
        workspace: "first",
        at: "2026-10-27T00:00:00Z",
        action: "ویرایش",
        revision: 1,
        changes: [
          {
            path: "meta.settings.password",
            before: "بدون رمز",
            after: "رمز تنظیم‌شده",
          },
        ],
      },
    ],
    backups: [],
    undo: [],
    reports: [],
  },
});
const annualFixture = () => {
  const value = fixture();
  value.version = 3;
  value.schemaVersion = 27;
  const [period] = value.stores.catalog,
    [{ value: meta }] = value.stores.records;
  period.scope = "academic-year";
  delete period.term;
  delete meta.settings.academicTerm;
  meta.schemaVersion = 27;
  return value;
};

test("old full backups remain valid without a sender-identity module or field", () => {
  assert.equal(c.EduDeputyExportIdentity, undefined);
  assert.equal(validate(fixture()).length, 1);
});

test("supplemental lesson payloads require an exact compatibility declaration, including historical snapshots", () => {
  for (const add of [
    (value) =>
      value.stores.records.push({
        key: "first|class:class",
        workspace: "first",
        logical: "class:class",
        value: {
          id: "class",
          lessons: [{ id: "source", usage: "supplemental" }],
        },
      }),
    (value) =>
      value.stores.records.push({
        key: "first|session:meeting",
        workspace: "first",
        logical: "session:meeting",
        value: {
          id: "meeting",
          scheduledLessonId: "source",
          scheduledLessonName: "مکمل",
        },
      }),
  ]) {
    const value = annualFixture();
    add(value);
    assert.throws(() => validate(value), /زنگ‌های مکمل/);
    value.requiredFeatures = ["supplemental-lessons-v1"];
    assert.equal(validate(value).length, 1);
    assert.deepEqual(
      JSON.parse(JSON.stringify(validate.normalize(value))).requiredFeatures,
      value.requiredFeatures,
    );
  }
  const empty = annualFixture();
  empty.requiredFeatures = ["supplemental-lessons-v1"];
  assert.throws(() => validate(empty), /زنگ‌های مکمل/);
  const archived = annualFixture();
  archived.stores.backups.push({
    id: "history",
    workspace: "first",
    db: { schools: [{ classes: [{ lessons: [{ usage: "supplemental" }] }] }] },
  });
  assert.throws(() => validate(archived), /زنگ‌های مکمل/);
});

test("full backup checks declared report compatibility and still restores deliveries without a declaration", () => {
  const value = annualFixture(),
    [period] = value.stores.catalog;
  value.stores.reports.push({
    id: "fixed",
    workspace: period.id,
    gradeAggregation: "none",
    assessmentRounding: "quarter-up",
  });
  assert.equal(validate(value).length, 1);
  assert.equal(
    Object.hasOwn(validate.normalize(value), "requiredFeatures"),
    false,
  );

  value.requiredFeatures = [
    "frozen-independent-grades-v1",
    "frozen-quarter-up-v1",
  ];
  const serialized = JSON.stringify(value);
  assert.deepEqual(
    JSON.parse(JSON.stringify(validate.normalize(value))).requiredFeatures,
    value.requiredFeatures,
  );
  assert.equal(JSON.stringify(value), serialized);

  value.stores.reports[0].studentCoverage = "active-and-archived-grades";
  assert.throws(() => validate(value), /با کارنامه‌های آن هم‌خوان نیست/);
  value.requiredFeatures.push("frozen-archived-grades-v1");
  assert.equal(validate(value).length, 1);

  value.stores.reports.push({
    id: "two-decimal",
    workspace: period.id,
    gradeAggregation: "none",
    assessmentRounding: "truncate-2",
  });
  assert.throws(() => validate(value), /با کارنامه‌های آن هم‌خوان نیست/);
  value.requiredFeatures.push("frozen-two-decimal-assessments-v1");
  assert.equal(validate(value).length, 1);

  value.requiredFeatures = ["frozen-quarter-up-v2"];
  assert.throws(() => validate(value), /نسخهٔ جدیدتری از کلاس‌یار/);
  value.requiredFeatures = ["frozen-independent-grades-v1"];
  assert.throws(() => validate(value), /با کارنامه‌های آن هم‌خوان نیست/);
  value.requiredFeatures = ["frozen-quarter-up-v1", "frozen-quarter-up-v1"];
  assert.throws(() => validate(value), /فهرست قابلیت‌های موردنیاز/);
});

test("full backup ties the active closure to the exact annual report without requiring a link in older files", () => {
  const value = annualFixture(),
    [period] = value.stores.catalog,
    report = {
      id: "fixed",
      workspace: period.id,
      year: period.year,
      scope: "academic-year",
      at: "2026-10-28T00:00:00Z",
    };
  period.closed = true;
  period.closedAt = report.at;
  value.stores.reports.push(report);
  assert.equal(validate(value).length, 1);
  period.closedReportId = report.id;
  assert.equal(validate(value).length, 1);
  for (const [target, field, invalid] of [
    [period, "closedReportId", "other"],
    [period, "closedReportId", null],
    [period, "closed", false],
    [period, "closedAt", "2026-10-29T00:00:00Z"],
    [report, "year", "1406-1407"],
    [report, "scope", "term"],
  ]) {
    const original = target[field];
    target[field] = invalid;
    assert.throws(() => validate(value), /کارنامهٔ ثابت انتخاب‌شده/);
    target[field] = original;
  }
});

test("archived full backups remain readable at the last two safe revisions", () => {
  for (const revision of [
    Number.MAX_SAFE_INTEGER - 1,
    Number.MAX_SAFE_INTEGER,
  ]) {
    const value = fixture();
    value.stores.catalog[0].revision = revision;
    assert.equal(validate(value)[0].period.revision, revision);
  }
});

test("full-backup identity is optional but malformed metadata is never silently dropped", () => {
  const value = fixture();
  value.deputyExportIdentity = null;
  assert.throws(() => validate(value), /مشخصات فرستنده/);
  vm.runInContext(
    fs.readFileSync(
      path.join(__dirname, "../src/domain/deputy-export-identity.js"),
      "utf8",
    ),
    c,
  );
  const identity = {
    version: 1,
    token: "saved-token",
    sender: { code: "TEACHER_1", name: "دبیر نمونه" },
    schools: [{ year: "1405-1406", id: "school", code: "SCHOOL_1" }],
  };
  for (const invalid of [
    null,
    {},
    { ...identity, version: 2 },
    { ...identity, sender: { code: "TEACHER_1", name: "" } },
  ]) {
    value.deputyExportIdentity = invalid;
    assert.throws(() => validate(value));
  }
  value.deputyExportIdentity = identity;
  const normalized = validate.normalize(value);
  assert.deepEqual(
    JSON.parse(JSON.stringify(normalized.deputyExportIdentity)),
    identity,
  );
  assert.notEqual(normalized.deputyExportIdentity, identity);
});
test("full backups validate explicit report-source roles while accepting legacy catalogs", () => {
  for (const role of [undefined, "primary", "secondary"]) {
    const value = fixture();
    if (role) value.stores.catalog[0].reportSource = role;
    assert.equal(validate(value).length, 1);
  }
  for (const role of [true, 1, "backup", {}]) {
    const value = fixture();
    value.stores.catalog[0].reportSource = role;
    assert.throws(() => validate(value), /منبع گزارش/);
  }
});
test("full-backup history accepts valid legacy events without inventing a revision", () => {
  const value = fixture();
  delete value.stores.events[0].revision;
  assert.equal(validate(value).length, 1);
  assert.equal(Object.hasOwn(value.stores.events[0], "revision"), false);
});
test("malformed history rows and paths are rejected before restore or rendering", () => {
  const invalid = [
    (row) => (row.changes = null),
    (row) => (row.changes = [null]),
    (row) => (row.changes = [{ path: 4 }]),
    (row) => (row.at = "not a date"),
    (row) => (row.action = {}),
    (row) => (row.revision = -1),
    (row) => (row.revision = 1.5),
  ];
  for (const mutate of invalid) {
    const value = fixture();
    mutate(value.stores.events[0]);
    assert.throws(() => validate(value), /تاریخچه/);
  }
});
test("null imported grade-draft rows produce a controlled validation error", () => {
  const value = fixture();
  value.gradeDrafts = [null];
  assert.throws(() => validate(value), /پیش‌نویس/);
});

function recoveredUndoBackup() {
  const value = fixture(),
    peer = {
      ...value.stores.catalog[0],
      id: "second",
      term: "دوم",
      revision: 2,
    };
  value.stores.catalog.push(peer);
  value.stores.records.push({
    key: "second|meta",
    workspace: "second",
    logical: "meta",
    value: {
      layout: [],
      settings: { academicYear: peer.year, academicTerm: peer.term },
    },
  });
  value.stores.undo.push({
    id: "first",
    revision: 1,
    action: "اصلاح نام بازیابی‌شده",
    before: [],
    recoveredPeers: [{ id: "second", revision: 2, rosters: [] }],
  });
  return value;
}

test("full backups preserve same-year recovered-name undo guards without promoting stale revisions", () => {
  for (const revision of [1, 2]) {
    const value = recoveredUndoBackup();
    value.stores.undo[0].recoveredPeers[0].revision = revision;
    assert.equal(validate(value).length, 2);
    assert.equal(value.stores.undo[0].recoveredPeers[0].revision, revision);
  }
});

test("recovered-name undo cannot reference missing, self, future or different-year periods", () => {
  for (const variant of [
    "missing",
    "self",
    "future",
    "other-year",
    "invalid",
  ]) {
    const value = recoveredUndoBackup(),
      marker = value.stores.undo[0].recoveredPeers[0];
    if (variant === "missing") marker.id = "missing";
    if (variant === "self") marker.id = "first";
    if (variant === "future") marker.revision = 3;
    if (variant === "invalid") marker.revision = 0;
    if (variant === "other-year") {
      value.stores.catalog[1].year = "1406-1407";
      value.stores.records[1].value.settings.academicYear = "1406-1407";
    }
    assert.throws(() => validate(value), /اصلاح نام/);
  }
});
test("records are grouped once rather than rescanned for every period", () => {
  const value = fixture();
  for (let i = 0; i < 100; i++) {
    const id = "period_" + i;
    value.stores.catalog.push({ ...value.stores.catalog[0], id });
    value.stores.records.push({
      ...value.stores.records[0],
      key: id + "|meta",
      workspace: id,
    });
  }
  c.structuredClone = (input) => {
    const copy = structuredClone(input);
    copy.stores.records = new Proxy(copy.stores.records, {
      get(target, key, receiver) {
        if (key === "filter") throw Error("full-record rescan");
        return Reflect.get(target, key, receiver);
      },
    });
    return copy;
  };
  try {
    assert.equal(validate(value).length, 101);
  } finally {
    c.structuredClone = structuredClone;
  }
});

for (const name of ["events", "reports", "backups"])
  test(
    "full-backup preview rejects duplicate explicit " +
      name +
      " keys before restore",
    () => {
      const value = fixture();
      const row =
        name === "events"
          ? { ...value.stores.events[0], id: 1 }
          : name === "reports"
            ? { id: "duplicate", workspace: "first" }
            : { id: "duplicate", workspace: "first", db: {} };
      value.stores[name] = [row, structuredClone(row)];
      assert.throws(
        () => validate(value),
        (error) =>
          error.message.includes(name) && error.message.includes("تکراری"),
      );
    },
  );

test("full-backup history permits legacy missing IDs and keeps numeric and string keys distinct", () => {
  const value = fixture(),
    event = value.stores.events[0];
  value.stores.events = [
    structuredClone(event),
    structuredClone(event),
    { ...structuredClone(event), id: 1 },
    { ...structuredClone(event), id: "1" },
    { ...structuredClone(event), id: 0 },
    { ...structuredClone(event), id: ["legacy", 1] },
  ];
  assert.equal(validate(value).length, 1);
});

for (const [first, second] of [
  [-0, 0],
  [
    ["legacy", 1],
    ["legacy", 1],
  ],
])
  test(
    "full-backup history detects equivalent IndexedDB keys: " +
      JSON.stringify(first),
    () => {
      const value = fixture(),
        event = value.stores.events[0];
      value.stores.events = [
        { ...event, id: first },
        { ...event, id: second },
      ];
      assert.throws(() => validate(value), /events.*تکراری/);
    },
  );

for (const name of ["events", "backups"])
  test("full-backup preview refuses invalid " + name + " store keys", () => {
    for (const key of [
      null,
      true,
      {},
      [],
      [null],
      [undefined],
      NaN,
      Infinity,
    ]) {
      if (Array.isArray(key) && key.length === 0) continue; // Empty arrays are valid IndexedDB keys.
      const value = fixture(),
        row =
          name === "events"
            ? { ...value.stores.events[0], id: key }
            : { id: key, workspace: "first", db: {} };
      value.stores[name] = [row];
      assert.throws(
        () => validate(value),
        (error) =>
          error.message.includes(name) && error.message.includes("نامعتبر"),
      );
    }
  });

test("ordinary backups require a usable key and preserve valid numeric legacy keys", () => {
  const invalid = fixture();
  invalid.stores.backups = [{ workspace: "first", db: {} }];
  assert.throws(() => validate(invalid), /backups.*نامعتبر/);
  const value = fixture();
  value.stores.backups = [{ id: 4, workspace: "first", db: {} }];
  assert.equal(validate(value).length, 1);
});

test("prepare returns a detached normalized backup and decoded periods from one validation pass", () => {
  const input = fixture(),
    label = "۱۴۰۵–۱۴۰۶";
  input.stores.catalog[0].year = label;
  input.stores.records[0].value.settings.academicYear = label;
  let decodes = 0;
  const single = c.EduFullBackupValidator.create({
    ...dependencies,
    decodeWorkspaceRecords(rows, options) {
      decodes++;
      return dependencies.decodeWorkspaceRecords(rows, options);
    },
  });
  const prepared = single.prepare(input);
  assert.equal(decodes, 1);
  assert.notEqual(prepared.value, input);
  assert.notEqual(prepared.value.stores.catalog, input.stores.catalog);
  assert.equal(input.stores.catalog[0].year, label);
  assert.equal(prepared.value.stores.catalog[0].year, "1405-1406");
  assert.equal(prepared.periods.length, 1);
  assert.equal(prepared.periods[0].data.settings.academicYear, "1405-1406");
});

test("prepare never trusts previously validated mutable input or normalized output", () => {
  const input = fixture(),
    prepared = validate.prepare(input);
  input.stores.events[0].changes = null;
  assert.throws(() => validate.prepare(input), /تاریخچه/);
  prepared.value.stores.catalog[0].revision = -1;
  assert.throws(() => validate.prepare(prepared.value), /شناسنامه/);
});

test("a JSON backup round-trip retains long invalid raw drafts and requires supported entry kinds", () => {
  const input = fixture(),
    long = "۹".repeat(101);
  input.gradeDrafts = [
    {
      key: "Edu24.drafts.first.tab.document",
      workspace: "first",
      generation: 3,
      updatedAt: "2026-11-04T00:00:00Z",
      entries: [
        { kind: "k", value: "17", review: true },
        { kind: "k", value: long },
      ],
    },
  ];
  const parsed = JSON.parse(JSON.stringify(input)),
    prepared = validate.prepare(parsed);
  assert.deepEqual(
    prepared.value.gradeDrafts[0].entries.map((entry) => entry.value),
    ["17", long],
  );
  assert.equal(prepared.value.gradeDrafts[0].entries[0].review, true);
  parsed.gradeDrafts[0].entries[1].kind = "unsupported";
  assert.throws(() => validate.prepare(parsed), /پیش‌نویس/);
});

test("a damaged historical checkpoint reports its own identity without mutating the input", () => {
  const input = fixture();
  input.stores.backups.push({
    id: "broken_checkpoint",
    workspace: "first",
    label: "archive",
    db: {},
  });
  const before = structuredClone(input),
    cause = Error("invalid session link");
  const reject = c.EduFullBackupValidator.create({
    ...dependencies,
    normalizeDB: () => {
      throw cause;
    },
  });
  assert.throws(
    () => reject(input),
    (error) =>
      error.code === "BACKUP_CHECKPOINT_INVALID" &&
      error.checkpointId === "broken_checkpoint" &&
      /archive/.test(error.message) &&
      error.cause === cause,
  );
  assert.deepEqual(input, before);
});

test("full backup rejects malformed draft key suffixes instead of accepting content the exporter would omit", () => {
  for (const key of [
    "Edu24.drafts.first.tab..document",
    "Edu24.drafts.first.tab!",
    "Edu24.drafts.first.",
  ]) {
    const input = fixture();
    input.gradeDrafts = [
      { key, workspace: "first", generation: 1, entries: [], updatedAt: "" },
    ];
    assert.throws(() => validate.prepare(input), /پیش‌نویس/);
  }
});
