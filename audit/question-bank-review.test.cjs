"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { createReviewServer } = require("../scripts/question-bank-review.cjs");
const {
  createReviewBank,
} = require("../scripts/fixtures/question-bank-review.cjs");
const D = globalThis.EduQuestionBank;

function reviewInitialization() {
  const server = createReviewServer();
  let script;
  server.emit(
    "request",
    { method: "GET", url: "/review-init.js" },
    {
      setHeader() {},
      writeHead: (status) => assert.fail("Unexpected HTTP status: " + status),
      end: (body) => {
        script = body;
      },
    },
  );
  assert.equal(typeof script, "string");
  return script;
}

const initialization = reviewInitialization();
const flush = () => new Promise((resolve) => setImmediate(resolve));

function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function fixture({
  bank = D.empty(),
  search = "",
  readyAt = 0,
  readError,
  saveError,
  opening,
  missingPage = false,
  missingArchive = false,
} = {}) {
  let stored = structuredClone(bank),
    elapsed = 0,
    load,
    page = null,
    sampleClicks = 0;
  const timers = [],
    delays = [],
    writes = [],
    events = [],
    messages = [];
  const archive = {
    textContent: "آزمون‌های من",
    click() {
      assert.ok(page, "The archive tab belongs to a mounted page");
      events.push("sample-tab");
      sampleClicks++;
    },
  };
  const context = vm.createContext({
    URLSearchParams,
    Date: { now: () => elapsed },
    location: { search },
    setTimeout: (callback, milliseconds) => {
      timers.push({ callback, milliseconds });
      delays.push(milliseconds);
    },
    addEventListener: (name, callback) => {
      assert.equal(name, "load");
      load = callback;
    },
    document: {
      createElement: (tag) => ({ tag, textContent: "", style: {} }),
      body: { prepend: (node) => messages.unshift(node) },
      querySelector: (selector) => {
        assert.equal(selector, ".qb-page");
        return page;
      },
      querySelectorAll: (selector) => {
        assert.equal(selector, ".qb-page button");
        return page && !missingArchive ? [archive] : [];
      },
    },
    EduV24: { getReportContext: () => ({ ready: elapsed >= readyAt }) },
    EduQuestionBankRepository: {
      read: async () => {
        if (readError) throw readError;
        return structuredClone(stored);
      },
      save: async (value, expected) => {
        if (saveError) throw saveError;
        assert.equal(expected, stored.revision);
        writes.push({ bank: structuredClone(value), expected });
        stored = structuredClone(value);
        stored.revision = expected + 1;
        return structuredClone(stored);
      },
    },
    EduQuestionBankUI: {
      open: async () => {
        events.push("open");
        if (opening) await opening;
        if (!missingPage) page = {};
        events.push("mounted");
      },
    },
  });
  context.window = context;
  vm.runInContext(initialization, context);
  assert.equal(context.__eduQuestionBankReview.phase, "loading");
  assert.equal(context.__eduQuestionBankReview.error, "");
  assert.equal(typeof load, "function");
  return {
    context,
    timers,
    delays,
    writes,
    events,
    messages,
    stored: () => structuredClone(stored),
    elapsed: () => elapsed,
    sampleClicks: () => sampleClicks,
    start: () => load(),
    tick: async () => {
      assert.ok(timers.length, "Review initialization requested a timer");
      const { callback, milliseconds } = timers.shift();
      elapsed += milliseconds;
      callback();
      await flush();
    },
  };
}

async function finish(f) {
  const loading = f.start();
  await flush();
  for (let attempt = 0; f.timers.length; attempt++) {
    assert.ok(attempt < 151, "Review startup must stop at its deadline");
    await f.tick();
  }
  await loading;
}

test("review waits through school bootstrap beyond three seconds before opening its seeded bank", async () => {
  const f = fixture({ readyAt: 3400 });
  const loading = f.start();
  await flush();
  for (let attempt = 0; attempt < 30; attempt++) await f.tick();
  assert.equal(f.elapsed(), 3000);
  assert.equal(f.context.__eduQuestionBankReview.phase, "loading");
  assert.deepEqual(f.events, []);
  for (let attempt = 0; attempt < 4; attempt++) await f.tick();
  await loading;
  assert.equal(f.context.__eduQuestionBankReview.phase, "ready");
  assert.deepEqual(f.events, ["open", "mounted"]);
  assert.deepEqual(f.delays, Array(34).fill(100));
  const bank = f.stored();
  assert.deepEqual(
    [
      bank.courses.length,
      bank.units.length,
      bank.questions.length,
      bank.exams.length,
      bank.revision,
    ],
    [3, 5, 24, 3, 1],
  );
});

test("review remains loading until opening and mounting its page has settled", async () => {
  const opening = deferred();
  const f = fixture({ opening: opening.promise });
  const loading = f.start();
  await flush();
  assert.deepEqual(f.events, ["open"]);
  assert.equal(f.context.__eduQuestionBankReview.phase, "loading");
  opening.resolve();
  await loading;
  assert.equal(f.context.__eduQuestionBankReview.phase, "ready");
  assert.deepEqual(f.events, ["open", "mounted"]);
});

for (const failure of ["readError", "saveError"])
  test(
    "review exposes a seed repository failure and keeps its visible message: " +
      failure,
    async () => {
      const f = fixture({ [failure]: Error("Seed repository unavailable") });
      await finish(f);
      assert.equal(f.context.__eduQuestionBankReview.phase, "error");
      assert.equal(
        f.context.__eduQuestionBankReview.error,
        "Seed repository unavailable",
      );
      assert.equal(f.messages[0].textContent, "Seed repository unavailable");
      assert.deepEqual(f.events, []);
      assert.deepEqual(f.stored(), D.empty());
    },
  );

test("review reports a bounded school bootstrap timeout without opening the bank", async () => {
  const f = fixture({ readyAt: Infinity });
  await finish(f);
  assert.equal(f.elapsed(), 15000);
  assert.equal(f.delays.length, 150);
  assert.equal(f.context.__eduQuestionBankReview.phase, "error");
  assert.match(
    f.context.__eduQuestionBankReview.error,
    /timed out.*school workspace/,
  );
  assert.equal(
    f.messages[0].textContent,
    f.context.__eduQuestionBankReview.error,
  );
  assert.deepEqual(f.events, []);
  assert.equal(
    f.messages[1].style.cssText,
    "padding:12px;margin:0;background:#fff3cd;color:#422006;text-align:center",
  );
});

test("requested sample archive opens only after school bootstrap and bank mounting", async () => {
  const opening = deferred();
  const f = fixture({
    search: "?sample-exam=1",
    readyAt: 100,
    opening: opening.promise,
  });
  const loading = f.start();
  await flush();
  assert.deepEqual(f.events, []);
  await f.tick();
  assert.deepEqual(f.events, ["open"]);
  assert.equal(f.sampleClicks(), 0);
  assert.equal(f.context.__eduQuestionBankReview.phase, "loading");
  opening.resolve();
  await loading;
  assert.deepEqual(f.events, ["open", "mounted", "sample-tab"]);
  assert.equal(f.sampleClicks(), 1);
  assert.equal(f.context.__eduQuestionBankReview.phase, "ready");
});

test("reopening review preserves existing edits and the exact bank revision", async () => {
  const bank = createReviewBank(D);
  bank.revision = 7;
  bank.questions[0].text = "REVIEW-USER-EDIT";
  const f = fixture({ bank });
  await finish(f);
  assert.equal(f.context.__eduQuestionBankReview.phase, "ready");
  assert.equal(f.writes.length, 0);
  assert.deepEqual(f.stored(), bank);
});

test("an intentionally emptied bank with a saved revision is never reseeded", async () => {
  const bank = { ...D.empty(), revision: 9 };
  const f = fixture({ bank });
  await finish(f);
  assert.equal(f.context.__eduQuestionBankReview.phase, "ready");
  assert.equal(f.writes.length, 0);
  assert.deepEqual(f.stored(), bank);
});

test("sample registration adds one archived exam without replacing user edits and is idempotent on reopening", async () => {
  const bank = createReviewBank(D);
  bank.revision = 7;
  bank.questions[0].text = "REVIEW-USER-EDIT";
  const first = fixture({ bank, search: "?sample-exam=1" });
  await finish(first);
  const saved = first.stored();
  assert.equal(first.context.__eduQuestionBankReview.phase, "ready");
  assert.equal(first.writes.length, 1);
  assert.equal(first.writes[0].expected, 7);
  assert.equal(saved.revision, 8);
  assert.deepEqual(saved.questions, bank.questions);
  assert.deepEqual(saved.exams.slice(1), bank.exams);
  const sample = saved.exams[0];
  assert.equal(sample.id, "review-user-sample-exam");
  assert.equal(sample.questions.length, 8);
  assert.equal(
    sample.questions.reduce((sum, question) => sum + question.score, 0),
    2000,
  );
  const reopened = fixture({ bank: saved, search: "?sample-exam=1" });
  await finish(reopened);
  assert.equal(reopened.context.__eduQuestionBankReview.phase, "ready");
  assert.equal(reopened.writes.length, 0);
  assert.deepEqual(reopened.stored(), saved);
  assert.equal(reopened.sampleClicks(), 1);
});

for (const [option, search, expected] of [
  ["missingPage", "", /did not mount its page/],
  ["missingArchive", "?sample-exam=1", /could not find.*archive tab/],
])
  test(
    "review cannot report readiness when its expected UI is absent: " + option,
    async () => {
      const f = fixture({ [option]: true, search });
      await finish(f);
      assert.equal(f.context.__eduQuestionBankReview.phase, "error");
      assert.match(f.context.__eduQuestionBankReview.error, expected);
      assert.equal(
        f.messages[0].textContent,
        f.context.__eduQuestionBankReview.error,
      );
      assert.equal(f.sampleClicks(), 0);
    },
  );
