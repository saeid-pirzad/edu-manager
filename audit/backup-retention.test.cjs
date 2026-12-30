"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm");
const context = vm.createContext({});
vm.runInContext(
  fs.readFileSync("src/domain/backup-retention.js", "utf8"),
  context,
);
const policy = context.EduBackupRetention;
const fixture = require("./backup-retention-fixture.cjs");
const ids = (rows) => Array.from(rows, (row) => row.id);
test("completed transfer checkpoints are omitted from delivery without changing any input", () => {
  for (const tagged of [false, true]) {
    const stores = fixture();
    if (tagged) {
      stores.backups[0].kind = policy.transferKind;
      stores.backups[0].label = "renamed";
    }
    stores.backups.push(
      { id: "ordinary", db: {} },
      { id: "archive", migrationArchive: {} },
      { id: "full", full: {} },
    );
    const before = structuredClone(stores),
      validated = [];
    assert.deepEqual(
      ids(policy.portable(stores, (row) => validated.push(row.id))),
      ["ordinary", "archive", "full"],
    );
    assert.deepEqual(validated, ["checkpoint"]);
    assert.deepEqual(stores, before);
  }
});
test("unknown kinds, schema archives and similar labels are never mistaken for transfer checkpoints", () => {
  for (const patch of [
    { kind: "future-kind" },
    { label: policy.transferLabel + " دیگر" },
    { migrationArchive: { keep: true } },
    { full: { keep: true } },
  ]) {
    const stores = fixture();
    Object.assign(stores.backups[0], patch);
    assert.equal(
      policy.portable(stores, () =>
        assert.fail("unrelated backup validated as transfer"),
      ).length,
      1,
    );
  }
});
test("incomplete, missing, reassigned, cross-year and ambiguous historical data is retained", () => {
  const changes = [
    (s) => {
      s.records[0].value.supplementalPlans = { support: {} };
    },
    (s) => {
      s.backups[0].db.supplementalPlans = {};
    },
    (s) => {
      s.backups[0].db.supplementalPlans.other = { classId: "other" };
    },
    (s) => {
      s.records[1].value.lessons[0].usage = "ordinary";
    },
    (s) => {
      s.records[1].value.lessons[1].usage = "supplemental";
    },
    (s) => {
      s.records.pop();
    },
    (s) => {
      delete s.records[2].value.scheduledLessonId;
    },
    (s) => {
      s.records[2].value.scheduledLessonId = "other";
    },
    (s) => {
      s.records[2].value.lessonId = "other";
    },
    (s) => {
      s.records[2].value.classId = "other";
    },
    (s) => {
      s.records[2].value.date = "2026-11-03";
    },
    (s) => {
      s.records[2].value.period = 1;
    },
    (s) => {
      s.backups[0].db.sessions.push({ id: "deleted" });
    },
    (s) => {
      s.backups[0].db.sessions = [];
    },
    (s) => {
      s.catalog[0].year = "1404-1405";
    },
    (s) => {
      s.backups[0].workspace = "different-year";
    },
    (s) => {
      s.backups[0].db.supplementalPlans.support.destinations.unknown = "target";
    },
  ];
  for (const change of changes) {
    const stores = fixture();
    change(stores);
    assert.deepEqual(ids(policy.portable(stores, () => {})), ["checkpoint"]);
  }
});
test("invalid historical checkpoint fails validation before delivery can omit it", () => {
  const stores = fixture(),
    before = structuredClone(stores);
  assert.throws(
    () =>
      policy.portable(stores, () => {
        throw Error("invalid checkpoint");
      }),
    /invalid checkpoint/,
  );
  assert.deepEqual(stores, before);
});
test("restore keeps eight latest completed transfer checkpoints per workspace, preserving other backups and input order", () => {
  const a = fixture("a"),
    b = fixture("b"),
    stores = {
      catalog: [...a.catalog, ...b.catalog],
      records: [...a.records, ...b.records],
      backups: [],
    };
  for (const base of [a, b])
    for (let i = 0; i < 24; i++)
      stores.backups.push({
        ...structuredClone(base.backups[0]),
        id: base.catalog[0].id + String(i).padStart(2, "0"),
        at: new Date(Date.UTC(2026, 10, i + 1)).toISOString(),
      });
  const other = [
    {
      ...structuredClone(a.backups[0]),
      id: "protected",
      migrationArchive: { keep: true },
    },
    { ...structuredClone(a.backups[0]), id: "ordinary", label: "manual" },
    {
      ...structuredClone(a.backups[0]),
      id: "incomplete",
      workspace: "missing",
    },
  ];
  stores.backups.push(...other);
  const before = structuredClone(stores),
    kept = policy.retained(stores);
  assert.deepEqual(ids(kept), [
    ...Array.from({ length: 8 }, (_, i) => "a" + (16 + i)),
    ...Array.from({ length: 8 }, (_, i) => "b" + (16 + i)),
    ...ids(other),
  ]);
  assert.deepEqual(stores, before);
  assert.deepEqual(
    ids(policy.retained({ ...stores, backups: kept })),
    ids(kept),
  );
});
test("retention does not prune incomplete checkpoints and breaks timestamp ties deterministically", () => {
  const stores = fixture();
  stores.backups = Array.from({ length: 12 }, (_, i) => ({
    ...structuredClone(stores.backups[0]),
    id: "id" + String(i).padStart(2, "0"),
  }));
  assert.deepEqual(
    ids(policy.retained(stores)),
    Array.from({ length: 8 }, (_, i) => "id" + String(i + 4).padStart(2, "0")),
  );
  stores.records[0].value.supplementalPlans = { support: {} };
  assert.equal(policy.retained(stores).length, 12);
});
