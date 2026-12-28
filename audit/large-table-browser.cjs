"use strict";

// Desktop rendering regression budget, not an INP or real-device benchmark.
// Run alone for comparable timings: node audit/large-table-browser.cjs
// main() supplies an isolated temporary browser; no user database is opened.
const largeTable = require("./flows/largeTable.cjs");
const repetitions = 3;
const budgets = Object.freeze({
  25: { medianMountMs: 500, maxMountMs: 1000, medianHtmlMs: 75 },
  40: { medianMountMs: 500, maxMountMs: 1000, medianHtmlMs: 75 },
  100: { medianMountMs: 1000, maxMountMs: 2000, medianHtmlMs: 100 },
  500: { medianMountMs: 3000, maxMountMs: 6000, medianHtmlMs: 250 },
  1000: { medianMountMs: 5000, maxMountMs: 10000, medianHtmlMs: 500 },
});

function summarize(size, samples) {
  const budget = budgets[size];
  if (!budget) throw Error("Unknown performance sample size: " + size);
  const validDuration = (value) => Number.isFinite(value) && value >= 0;
  const durationsValid = samples.every(
    (item) =>
      validDuration(item.htmlMs) && validDuration(item.mountAndEnhanceMs),
  );
  const median = (values) => {
    if (!values.length || values.some((value) => !validDuration(value)))
      return null;
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };
  const htmlMs = median(samples.map((item) => item.htmlMs)),
    mountMs = median(samples.map((item) => item.mountAndEnhanceMs)),
    maxMountMs =
      durationsValid && samples.length
        ? Math.max(...samples.map((item) => item.mountAndEnhanceMs))
        : null;
  const complete =
    samples.length === repetitions &&
    new Set(samples.map((item) => item.sample)).size === repetitions &&
    samples.every(
      (item) =>
        item.students === size &&
        Number.isInteger(item.sample) &&
        item.sample >= 1 &&
        item.sample <= repetitions,
    );
  const correct =
    complete &&
    samples.every(
      (item) =>
        item.gradeInputs === size * 2 &&
        [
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
        ].every((key) => item[key] === true),
    );
  const withinBudget =
    durationsValid &&
    htmlMs !== null &&
    mountMs !== null &&
    htmlMs <= budget.medianHtmlMs &&
    mountMs <= budget.medianMountMs &&
    maxMountMs <= budget.maxMountMs;
  return {
    id: "PERF-" + size,
    name:
      "modular grade rendering for " +
      size +
      " students preserves data and stays within the desktop rendering budget",
    pass: correct && withinBudget,
    observed: {
      students: size,
      repetitions,
      correct,
      withinBudget,
      metric:
        "showModal through its timers and at least four frames, ending after two quiet DOM frames; excludes setup, HTML construction and cleanup",
      medianHtmlMs: htmlMs,
      medianMountAndEnhanceMs: mountMs,
      maxMountAndEnhanceMs: maxMountMs,
      budget,
      samples,
    },
  };
}

async function run({ cdp, evaluate, cases }) {
  await cdp("Emulation.setDeviceMetricsOverride", {
    width: 1280,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  for (const size of Object.keys(budgets).map(Number)) {
    const samples = [];
    for (let sample = 1; sample <= repetitions; sample++) {
      console.log(
        "Grade render sample: " +
          size +
          " students, " +
          sample +
          "/" +
          repetitions,
      );
      samples.push(await evaluate(`(${largeTable})(${size},${sample})`));
    }
    cases.push(summarize(size, samples));
  }
}

if (require.main === module)
  require("./data-integrity.cjs")
    .main({
      runBaseline: false,
      stage: "isolated-modular-grade-rendering-performance",
      async runExtra(env) {
        await require("./browser-ready.cjs")(env);
        await env.evaluate(`(${require("./flows/matrix.cjs")})()`);
        await env.evaluate(`(async () => {
        db = EduV24.normalizeDB(auditFixture);
        await saveDB({ action: "Synthetic grade-rendering fixture" });
        localStorage.setItem("edu-manager:pwa-notice:v1", "seen");
        document.getElementById("pwaWelcomeLater")?.click();
      })()`);
        await run(env);
      },
    })
    .catch((error) => {
      console.error(error.stack || String(error));
      process.exitCode = 2;
    });

module.exports = { run, summarize, budgets, repetitions };
