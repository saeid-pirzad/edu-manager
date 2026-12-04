"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  vm = require("node:vm");

function fixture(scores) {
  const c = vm.createContext({ Blob, TextEncoder, Intl });
  for (const file of [
    "workspace/domain/defaults-numbers.js",
    "domain/calendar.js",
    "domain/academic-year.js",
    "domain/reporting/attendance.js",
    "domain/reporting/date-ranges.js",
    "domain/reporting/parent-performance.js",
    "domain/reporting/periodic-model.js",
    "domain/reporting/completeness.js",
    "domain/reporting/academic-summary.js",
    "reports/periodic/xlsx-workbook.js",
    "reports/periodic/text.js",
    "reports/periodic/parent-profile.js",
    "reports/periodic/excel.js",
  ])
    vm.runInContext(
      fs.readFileSync(path.join(__dirname, "../src", file), "utf8"),
      c,
    );
  c.root = { EduV24: { finalText: c.finalText } };
  const selected = { id: "one", name: "SELECTED", code: "001" },
    peer = { id: "two", name: "PRIVATE_PERSON", code: "002" },
    model = c.EduReportModel.build(
      {
        settings: { academicYear: "1405-1406", academicTerm: "اول" },
        schools: [
          {
            id: "s",
            name: "SYNTHETIC",
            classes: [
              {
                id: "c",
                name: "SYNTHETIC_CLASS",
                students: [selected, peer],
                lessons: [{ id: "l", name: "LESSON" }],
              },
            ],
          },
        ],
        sessions: [
          {
            id: "session",
            schoolId: "s",
            classId: "c",
            lessonId: "l",
            date: "2026-11-02",
            period: 0,
            roster: [selected, peer],
            attendance: { one: "late:5", two: "absent" },
            scores: scores
              .map(([type, value]) => ({ studentId: "one", type, value }))
              .concat({
                studentId: "two",
                type: "classGrade",
                value: 19,
                note: "PRIVATE_NOTE",
              }),
          },
        ],
      },
      {
        mode: "annual",
        date: "2026-11-02",
        schoolId: "s",
        classId: "c",
        audience: "parent",
        studentId: "one",
      },
      { generatedAt: "2026-12-05T00:00:00Z" },
    );
  return { c, model };
}

test("the appended Excel class-grade sum preserves the existing twenty columns, missing, zero and legacy exclusion", () => {
  for (const [scores, expected] of [
    [
      [
        ["mostamar", 18],
        ["payani", 20],
      ],
      null,
    ],
    [[["classGrade", 0]], 0],
    [
      [
        ["classGrade", 17],
        ["classGrade", 18],
        ["mostamar", 20],
        ["payani", 19],
      ],
      35,
    ],
    [
      [
        ["classGrade", 0.1],
        ["classGrade", 0.2],
        ["classGrade", 0.000001],
      ],
      0.300001,
    ],
  ]) {
    const { c, model } = fixture(scores),
      before = JSON.stringify(model),
      sheets = c.excelReportSheets(model),
      profile = sheets.find((sheet) => sheet.name === "پرونده عملکرد");
    assert.equal(profile.rows[0].length, 21);
    assert.equal(profile.rows[0][19], "نکات بررسی");
    assert.equal(profile.rows[0][20], "جمع نمره‌های کلاسی");
    assert.equal(profile.rows[1][20], expected);
    assert.equal(profile.widths[20], 22);
    assert.equal(
      profile.rows[1][4],
      model.parentPerformance.lessons[0].grades.average,
    );
    assert.equal(
      profile.rows[1][10],
      model.parentPerformance.lessons[0].positive.sum,
    );
    assert.equal(
      profile.rows[1][12],
      model.parentPerformance.lessons[0].negative.sum,
    );
    assert.doesNotMatch(JSON.stringify(sheets), /PRIVATE_PERSON|PRIVATE_NOTE/);
    assert.equal(JSON.stringify(model), before);
  }
});

test("the actual parent XLSX package retains appended numeric sum and every mixed evidence type without peers", async () => {
  const types = [
      ["classGrade", 17],
      ["classGrade", 18],
      ["mostamar", 0],
      ["payani", 13.25],
      ["positive", 0.25],
      ["negative", 0.5],
      ["activity", 3],
      ["homework", 0],
    ],
    { c, model } = fixture(types),
    directory = fs.mkdtempSync(
      path.join(os.tmpdir(), "edu-final-output-workbook-"),
    ),
    file = path.join(directory, "parent.xlsx"),
    bytes = Buffer.from(
      await c.xlsxWorkbook(c.excelReportSheets(model)).arrayBuffer(),
    );
  fs.writeFileSync(file, bytes);
  const workbook = require("./xlsx-reader.cjs")(file),
    profile = workbook.sheets.find((sheet) => sheet.name === "پرونده عملکرد"),
    evidence = workbook.sheets.find((sheet) => sheet.name === "شواهد عملکرد");
  assert.equal(
    profile.rows.find((row) => row.number === 4).cells.U4,
    "جمع نمره‌های کلاسی",
  );
  assert.equal(profile.rows.find((row) => row.number === 5).cells.U5, "35");
  assert.equal(
    evidence.rows.filter((row) => row.number > 4).length,
    types.length,
  );
  assert.deepEqual(
    evidence.rows
      .filter((row) => row.number > 4)
      .map((row) => [
        row.cells["H" + row.number],
        Number(row.cells["I" + row.number]),
      ]),
    Array.from(model.parentPerformance.lessons[0].records, (record) => [
      record.label,
      record.value,
    ]),
  );
  assert.ok(
    evidence.rows.some((row) => row.cells["I" + row.number] === "13.25"),
  );
  assert.ok(evidence.rows.some((row) => row.cells["I" + row.number] === "0"));
  assert.doesNotMatch(JSON.stringify(workbook), /PRIVATE_PERSON|PRIVATE_NOTE/);
});
