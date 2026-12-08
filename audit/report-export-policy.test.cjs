"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  read = (file) =>
    fs.readFileSync(
      path.join(__dirname, "../src/reports/periodic", file),
      "utf8",
    );

test("removed report formats and unknown output kinds return before preparation, revision reads or downloads", async () => {
  const c = vm.createContext({});
  for (const name of [
    "generate",
    "busy",
    "last",
    "root",
    "document",
    "downloadLocalFile",
    "syncReportActions",
    "error",
    "invalidate",
  ])
    Object.defineProperty(c, name, {
      get() {
        throw Error("Unsupported export touched " + name);
      },
    });
  vm.runInContext(read("output.js").split("root.EduPeriodicReports =")[0], c);
  for (const kind of [
    "txt",
    "json",
    "csv",
    "pdf",
    "",
    "TXT",
    null,
    undefined,
    {},
    0,
  ])
    assert.equal(await c.output(kind), false);
});

test("report export events contain only print, Excel sharing/download and prepared deputy clipboard actions", async () => {
  const handlers = new Map(),
    calls = [],
    c = vm.createContext({
      EduLegacyEvents: {
        register: (name, handler) => {
          assert.ok(!handlers.has(name));
          handlers.set(name, handler);
        },
      },
      EduPeriodicReports: {
        output: (kind) => calls.push(kind),
        sharePreparedExcel: () => calls.push("prepared-share"),
        downloadPreparedExcel: () => calls.push("prepared-download"),
      },
    });
  vm.runInContext(read("events-document.js"), c);
  assert.deepEqual(
    [...handlers.keys()],
    [
      "reports-periodic-document:0",
      "reports-periodic-document:deputy",
      "reports-periodic-document:xlsx",
      "reports-periodic-document:xlsx-share",
      "reports-periodic-document:share-file",
      "reports-periodic-document:download-file",
    ],
  );
  for (const handler of handlers.values()) await handler.call({});
  assert.deepEqual(calls, [
    "print",
    "deputy",
    "xlsx",
    "xlsx-share",
    "prepared-share",
    "prepared-download",
  ]);
});

for (const student of [false, true])
  test(`${student ? "student" : "management"} report toolbar renders exactly the three retained file/print actions through its actual HTML component`, () => {
    const c = vm.createContext({});
    vm.runInContext(read("document.js"), c);
    const markup = c.periodicReportActionsHtml(student),
      attribute = student ? "data-student-report-output" : "data-legacy-click",
      actions = [
        ...markup.matchAll(new RegExp(attribute + '="([^"]+)"', "g")),
      ].map((match) => match[1]);
    assert.equal((markup.match(/<button\b/g) || []).length, 3);
    assert.deepEqual(
      actions,
      student
        ? ["print", "xlsx", "xlsx-share"]
        : [
            "reports-periodic-document:0",
            "reports-periodic-document:xlsx",
            "reports-periodic-document:xlsx-share",
          ],
    );
    assert.doesNotMatch(markup, /فایل متن|فایل JSON|:1"|:2"/);
    assert.match(markup, /چاپ \/ PDF/);
    assert.match(markup, /دریافت اکسل/);
    assert.match(markup, /ارسال اکسل/);
    assert.match(
      markup,
      new RegExp(
        'id="' +
          (student ? "studentReportExportStatus" : "periodicExportStatus") +
          '"[^>]*role="status" aria-live="polite"',
      ),
    );
    if (student) assert.doesNotMatch(markup, /data-legacy-click=/);
    else assert.doesNotMatch(markup, /data-student-report-output=/);
  });
