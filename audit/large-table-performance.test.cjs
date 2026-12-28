"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const {
  run,
  summarize,
  budgets,
  repetitions,
} = require("./large-table-browser.cjs");

function samples(size, mount = 100) {
  return Array.from({ length: repetitions }, (_, index) => ({
    students: size,
    sample: index + 1,
    htmlMs: 10,
    mountAndEnhanceMs: mount,
    gradeInputs: size * 2,
    opened: true,
    visible: true,
    titleMatches: true,
    markerMatches: true,
    studentIdentitiesMatch: true,
    settledBefore: true,
    settledMount: true,
    settledAfter: true,
    closedAfter: true,
    dataUnchanged: true,
  }));
}

test("the rendering gate covers ordinary classrooms and large stress cases", () => {
  assert.deepEqual(Object.keys(budgets).map(Number), [25, 40, 100, 500, 1000]);
  for (const size of Object.keys(budgets).map(Number)) {
    const result = summarize(size, samples(size));
    assert.equal(result.pass, true);
    assert.equal(result.observed.medianMountAndEnhanceMs, 100);
  }
});

test("correct input counts alone cannot pass a timing regression", () => {
  const result = summarize(1000, samples(1000, 9568));
  assert.equal(result.observed.correct, true);
  assert.equal(result.observed.withinBudget, false);
  assert.equal(result.pass, false);
});

test("median tolerates one moderate fluctuation, but a severe stall still fails", () => {
  const rows = samples(40, 300);
  rows[0].mountAndEnhanceMs = 800;
  assert.equal(summarize(40, rows).pass, true);
  rows[0].mountAndEnhanceMs = budgets[40].maxMountMs + 1;
  assert.equal(summarize(40, rows).pass, false);
});

test("HTML generation has its own budget", () => {
  const rows = samples(100);
  for (const row of rows) row.htmlMs = budgets[100].medianHtmlMs + 1;
  assert.equal(summarize(100, rows).pass, false);
});

for (const value of [NaN, Infinity, -1, null, undefined]) {
  test("invalid or missing timings fail closed: " + String(value), () => {
    for (const key of ["htmlMs", "mountAndEnhanceMs"]) {
      const rows = samples(100);
      rows[0][key] = value;
      assert.equal(summarize(100, rows).pass, false);
    }
  });
}

for (const key of [
  "opened",
  "visible",
  "titleMatches",
  "markerMatches",
  "studentIdentitiesMatch",
  "settledBefore",
  "settledMount",
  "settledAfter",
  "closedAfter",
  "dataUnchanged",
]) {
  test("a stale, unstable, or destructive sample fails: " + key, () => {
    const rows = samples(100);
    rows[1][key] = false;
    assert.equal(summarize(100, rows).pass, false);
  });
}

test("missing, repeated, wrong-size and incorrect-count samples cannot pass", () => {
  assert.equal(summarize(100, []).pass, false);
  assert.equal(summarize(100, samples(100).slice(1)).pass, false);
  for (const update of [{ sample: 1 }, { students: 40 }, { gradeInputs: 2 }]) {
    const rows = samples(100);
    Object.assign(rows[1], update);
    assert.equal(summarize(100, rows).pass, false);
  }
});

test("each repetition has its own browser evaluation deadline", async () => {
  const evaluations = [],
    cases = [],
    protocol = [];
  await run({
    cdp: async (method, options) => protocol.push({ method, options }),
    evaluate: async (expression) => {
      const match = expression.match(/\)\((\d+),(\d+)\)$/);
      assert.ok(match, "one explicit size and repetition per evaluation");
      const size = Number(match[1]),
        sample = Number(match[2]);
      evaluations.push({ size, sample });
      return samples(size)[sample - 1];
    },
    cases,
  });
  assert.equal(evaluations.length, 15);
  assert.equal(cases.length, 5);
  assert.equal(
    cases.every((item) => item.pass),
    true,
  );
  assert.deepEqual(protocol, [
    {
      method: "Emulation.setDeviceMetricsOverride",
      options: {
        width: 1280,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      },
    },
  ]);
});
