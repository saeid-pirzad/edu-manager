"use strict";

const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8"),
  tabs = [
    "teaching",
    "karnameh",
    "class-karnameh",
    "daily",
    "weekly",
    "monthly",
    "annual",
  ],
  primaryTabs = [
    "teaching",
    "karnameh",
    "class-karnameh",
    "daily",
    "weekly",
    "monthly",
  ];

function fixture() {
  const c = vm.createContext({
    state: { view: "reports", reportTab: "daily" },
    headerHtml: () => "",
    EduIcons: { html: () => "" },
    esc: String,
    render: () => {},
    EduV24: { renderTeachingReportTabHtml: () => "TEACHING_BODY" },
    EduPeriodicReports: { render: (tab) => "PERIODIC_BODY_" + tab },
    renderKarnamehTabHtml: (options) =>
      options?.classReport ? "CLASS_KARNAMEH_BODY" : "KARNAMEH_BODY",
  });
  for (const file of [
    "src/legacy/ui/navigation.js",
    "src/legacy/reports/navigation.js",
  ])
    vm.runInContext(read(file), c, { filename: file });
  return c;
}

test("reports group monthly and annual under Other and keep weekly beside the class report", () => {
  const c = fixture();
  for (const tab of tabs) {
    c.setReportTab(tab);
    const html = c.renderReports(),
      controls = [...html.matchAll(/data-legacy-click-arg2="([^"]+)"/g)];
    assert.deepEqual(
      controls.map((match) => match[1]),
      ["monthly", "annual"].includes(tab)
        ? [...primaryTabs, "monthly", "annual"]
        : primaryTabs,
    );
    assert.equal((html.match(/aria-current="page"/g) || []).length, 1);
    assert.match(html, /<span class="report-tab-label">دبیر<\/span>/);
    assert.match(html, /<span class="report-tab-label">کارنامه<\/span>/);
    assert.match(html, /<span class="report-tab-label">سایر<\/span>/);
    if (["monthly", "annual"].includes(tab)) {
      assert.match(html, /aria-label="سایر گزارش‌ها"/);
      assert.match(
        html,
        new RegExp(
          'aria-pressed="true" data-legacy-click="reports-navigation:0" data-legacy-click-arg2="' +
            tab +
            '"',
        ),
      );
      assert.match(
        html,
        /aria-current="page" class="active" data-legacy-click="reports-navigation:0" data-legacy-click-arg2="monthly"/,
      );
    } else assert.doesNotMatch(html, /report-subnavigation/);
    assert.doesNotMatch(
      html,
      /گزارش‌های دیگر|ریز فعالیت‌ها|گزارش دروس|report-extra|reports-comprehensive|reports-lesson/,
    );
    assert.ok(
      html.includes(
        tab === "teaching"
          ? "TEACHING_BODY"
          : tab === "karnameh"
            ? "KARNAMEH_BODY"
            : tab === "class-karnameh"
              ? "CLASS_KARNAMEH_BODY"
              : "PERIODIC_BODY_" + tab,
      ),
    );
    c.goReports();
    assert.equal(c.state.reportTab, tab);
  }
});

for (const tab of [
  "comprehensive",
  "lessonReport",
  "unknown",
  "",
  undefined,
  null,
]) {
  test(`stale or invalid report tab ${String(tab)} safely becomes daily through each entry`, () => {
    const c = fixture();
    c.setReportTab(tab);
    assert.equal(c.state.reportTab, "daily");
    c.state.reportTab = tab;
    c.goReports();
    assert.equal(c.state.reportTab, "daily");
    c.state.reportTab = tab;
    const html = c.renderReports();
    assert.equal(c.state.reportTab, "daily");
    assert.match(html, /PERIODIC_BODY_daily/);
    assert.match(
      html,
      /aria-current="page" class="active" data-legacy-click="reports-navigation:0" data-legacy-click-arg2="daily"/,
    );
  });
}

test("removed report sources, handlers, state and adapters are absent from runtime inputs", () => {
  const manifest = JSON.parse(read("source-map.json")),
    sources = manifest.bundles.flatMap((bundle) => bundle.sources),
    removed = [
      "src/legacy/reports/comprehensive.js",
      "src/legacy/reports/lesson.js",
      "src/legacy/events/reports-comprehensive.js",
      "src/legacy/events/reports-lesson.js",
      "src/domain/reporting/activity-report.js",
    ];
  for (const file of removed) {
    assert.equal(sources.includes(file), false, file);
    assert.equal(fs.existsSync(path.join(__dirname, "..", file)), false, file);
  }
  assert.ok(sources.includes("src/legacy/reports/navigation.js"));
  assert.ok(sources.includes("src/legacy/events/reports-navigation.js"));
  const obsolete =
    /globalFilter|lessonReportFilter|renderComprehensiveTab|generateGlobalReport|buildGlobalReportText|buildLessonReportHtml|reports-comprehensive|reports-lesson|report-extra|globalReportOutput|lessonReportTabOutput|filter-box|detailed-report-box|report-options|reportOptionsOpen/;
  for (const file of sources) assert.doesNotMatch(read(file), obsolete, file);
  for (const file of [
    "src/legacy/core/state.js",
    "src/legacy/data/backup-import.js",
    "src/workspace/backups/full-restore.js",
    "src/workspace/backups/period-import.js",
    "src/workspace/periods/switch-create.js",
  ]) {
    assert.doesNotMatch(
      read(file),
      /reportTab:\s*"(?:comprehensive|lessonReport)"/,
      file,
    );
    assert.match(read(file), /reportTab:\s*"daily"/, file);
  }
});

test("dashboard report scope initializes the live periodic filters and rejects stale tabs", () => {
  const c = fixture(),
    scopes = [];
  c.window = c;
  c.EduPeriodicReports.selectScope = (...scope) => scopes.push(scope);
  vm.runInContext(read("src/legacy/ui/dashboard.js"), c);
  c.openReportScope("school", "class", "lessonReport");
  assert.deepEqual(scopes, [["school", "class"]]);
  assert.equal(c.state.reportTab, "daily");
  assert.equal(c.state.view, "reports");
  assert.deepEqual(JSON.parse(JSON.stringify(c.karnamehFilter)), {
    schoolId: "school",
    classId: "class",
    studentId: "",
  });
});
