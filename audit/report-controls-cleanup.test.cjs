"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");

function fixture(audience, { prepared = false } = {}) {
  const filters = {
      schoolId: "school",
      classId: "class",
      studentId: "student",
      date: "2026-11-03",
      startDate: "2026-11-01",
      endDate: "2026-11-07",
      audience,
      detailLevel: "summary",
      author: "EXISTING AUTHOR",
    },
    model = {
      author: "EXISTING AUTHOR",
      note: "EXISTING REPORT NOTE",
      sessions: [{ teacher: "LESSON TEACHER", note: "SESSION NOTE" }],
    },
    context = vm.createContext({
      filters,
      db: {
        settings: { academicYear: "1405-1406" },
        sessions: [],
        schools: [
          {
            id: "school",
            name: "SCHOOL",
            classes: [
              {
                id: "class",
                name: "CLASS",
                students: [{ id: "student", name: "STUDENT", code: "001" }],
              },
            ],
          },
        ],
      },
      initialize() {},
      setTimeout() {},
      loadAnnualPeriodChoices() {},
      annualSourceSummary: () => ({ text: "ترم اول و دوم", tone: "info" }),
      modeLabel: (mode) => mode,
      reportSignature: () => "unchanged",
      last: prepared ? { signature: "unchanged", model } : null,
      busy: false,
      esc: String,
      noteWarning: () => '<p role="alert">PRESERVED NOTE RECOVERY</p>',
      // Simplifying the controls must not load, overwrite, or clear old notes.
      readNote() {
        throw Error("Report controls must not read old report notes.");
      },
      documentHtml: (report) =>
        report.author +
        report.note +
        report.sessions[0].teacher +
        report.sessions[0].note,
    });
  vm.runInContext(
    fs.readFileSync(
      path.join(__dirname, "../src/reports/periodic/render.js"),
      "utf8",
    ),
    context,
  );
  return { context, filters, model };
}

for (const mode of ["daily", "weekly", "monthly", "annual"])
  for (const audience of ["management", "parent"])
    test(`${mode} ${audience} controls omit redundant manual author and note fields`, () => {
      const { context, filters } = fixture(audience),
        before = JSON.stringify(filters),
        html = context.render(mode);
      assert.doesNotMatch(
        html,
        /نام دبیر \/ تنظیم‌کننده|توضیحات این گزارش|reports-periodic-render:[78]|<textarea/,
      );
      assert.match(html, /reports-periodic-render:9/);
      assert.match(html, /periodicNoteStatus/);
      assert.match(html, /PRESERVED NOTE RECOVERY/);
      assert.equal(JSON.stringify(filters), before);
    });

test("simpler controls preserve already prepared report metadata and genuine notes", () => {
  const { context, filters, model } = fixture("management", { prepared: true }),
    before = JSON.stringify({ filters, model }),
    html = context.render("daily");
  for (const value of [
    model.author,
    model.note,
    model.sessions[0].teacher,
    model.sessions[0].note,
  ])
    assert.ok(html.includes(value));
  assert.equal(JSON.stringify({ filters, model }), before);
});

for (const audience of ["management", "parent"])
  test(`annual ${audience} status occupies its own row after the complete filter grid`, () => {
    const { context } = fixture(audience),
      html = context.render("annual"),
      beforeStatus = html.split('<div class="periodic-annual-status">')[0];
    assert.match(html, /periodic-control-grid periodic-annual-grid/);
    assert.match(
      html,
      /id="annualSourceStatus" role="status" aria-live="polite" aria-atomic="true" data-tone="info">ترم اول و دوم/,
    );
    assert.doesNotMatch(
      beforeStatus,
      /annualSourceStatus|periodic-year-manage/,
    );
    assert.match(beforeStatus, /<\/label><\/div>$/);
    assert.match(
      html,
      /class="ghost periodic-year-manage" data-workspace-action="periods">سال تحصیلی و دو ترم/,
    );
    assert.equal((html.match(/class="periodic-year-field"/g) || []).length, 1);
    assert.match(
      beforeStatus,
      audience === "parent"
        ? /reports-periodic-render:5/
        : /reports-periodic-render:6/,
    );
  });

function annualStatusFixture(rows, fail = null) {
  let scope = "year-1405";
  const status = { textContent: "", dataset: {} },
    errors = [],
    context = vm.createContext({
      noteYearScopeId: () => scope,
      filters: { mode: "annual" },
      document: { getElementById: () => status },
      error: (e) => errors.push(e),
      root: {
        EduV24: {
          listAnnualReportPeriods: () =>
            fail ? Promise.reject(fail) : Promise.resolve(rows),
        },
      },
    });
  vm.runInContext(
    fs.readFileSync(
      path.join(__dirname, "../src/reports/periodic/filters.js"),
      "utf8",
    ),
    context,
  );
  return {
    context,
    status,
    errors,
    changeScope: (next) => {
      scope = next;
    },
  };
}
for (const [kinds, message, tone] of [
  [["first"], "ترم دوم هنوز شروع نشده", "info"],
  [["first", "second"], "ترم اول و دوم", "info"],
  [["first", "first", "second"], "ثبت تکراری ترم؛ نیازمند بررسی", "warning"],
  [["second"], "ترم اول در دسترس نیست", "warning"],
  [[], "ترم اول در دسترس نیست", "warning"],
])
  test(`annual availability status is brief and reflects only catalog terms: ${kinds.join(",") || "empty"}`, async () => {
    const f = annualStatusFixture(
      kinds.map((termKind, i) => ({ id: "term" + i, termKind })),
    );
    assert.equal(
      f.context.annualSourceSummary().text,
      "در حال بررسی ترم‌های سال",
    );
    await f.context.loadAnnualPeriodChoices();
    assert.equal(f.status.textContent, message);
    assert.equal(f.status.dataset.tone, tone);
    assert.doesNotMatch(f.status.textContent, /نمره|گزارش سال تحصیلی با داده/);
    assert.equal(f.context.annualSourceSummary().text, message);
    f.changeScope("year-1406");
    assert.equal(
      f.context.annualSourceSummary().text,
      "در حال بررسی ترم‌های سال",
    );
  });

test("an obsolete annual availability request cannot overwrite another year's status", async () => {
  const f = annualStatusFixture([{ id: "first", termKind: "first" }]),
    pending = f.context.loadAnnualPeriodChoices();
  f.changeScope("year-1406");
  await pending;
  assert.equal(f.status.textContent, "");
  assert.equal(
    f.context.annualSourceSummary().text,
    "در حال بررسی ترم‌های سال",
  );
});

test("annual availability errors remain explicit without claiming either term has no grades", async () => {
  const failure = Error("read failed"),
    f = annualStatusFixture([], failure);
  await f.context.loadAnnualPeriodChoices();
  assert.equal(f.status.textContent, "وضعیت ترم‌ها خوانده نشد");
  assert.equal(f.status.dataset.tone, "warning");
  assert.equal(f.errors[0], failure);
});
