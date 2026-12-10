"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
function fixture(mode) {
  const c = vm.createContext({
    esc: (value) =>
      String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;"),
    faDate: String,
    modeLabel: String,
  });
  c.root = c;
  for (const file of [
    "domain/calendar.js",
    "domain/academic-year.js",
    "domain/reporting/attendance.js",
    "domain/reporting/date-ranges.js",
    "domain/reporting/parent-performance.js",
    "domain/reporting/periodic-model.js",
    "domain/reporting/completeness.js",
    "domain/reporting/academic-summary.js",
    "reports/periodic/text.js",
    "reports/periodic/parent-profile.js",
    "reports/periodic/document.js",
    "reports/periodic/student-document.js",
    "reports/periodic/excel.js",
  ])
    vm.runInContext(
      fs.readFileSync(path.join(__dirname, "../src", file), "utf8"),
      c,
    );
  const student = { id: "selected", name: "SELECTED", code: "001" },
    other = { id: "other", name: "PRIVATE_PERSON" };
  const types = [
    "mostamar",
    "payani",
    "classGrade",
    "positive",
    "negative",
    "homework",
    "activity",
    "legacy",
  ];
  const data = {
    settings: { academicYear: "1405-1406", academicTerm: "اول" },
    schools: [
      {
        id: "school",
        name: "SCHOOL",
        classes: [
          {
            id: "class",
            name: "CLASS",
            students: [student, other],
            lessons: [{ id: "lesson", name: "LESSON" }],
          },
        ],
      },
    ],
    sessions: [0, 1].map((period) => ({
      id: "session" + period,
      schoolId: "school",
      classId: "class",
      lessonId: "lesson",
      date: "2026-11-02",
      period,
      roster: [student, other],
      attendance: { selected: period ? "absent" : "late:10", other: "present" },
      scores: period
        ? []
        : [
            ...types.map((type, index) => ({
              studentId: "selected",
              type,
              value: index === 3 ? 0.5 : 0,
              note: "NOTE_" + type + "<script>",
            })),
            { studentId: "selected", type: "negative", note: "NOTE_ONLY" },
            {
              studentId: "other",
              type: "positive",
              value: 20,
              note: "PRIVATE_NOTE",
            },
          ],
    })),
  };
  const m = c.EduReportModel.build(
    data,
    {
      mode,
      date: "2026-11-02",
      schoolId: "school",
      classId: "class",
      audience: "parent",
      studentId: "selected",
      detailLevel: "summary",
    },
    { generatedAt: "2026-11-06T08:00:00Z" },
  );
  return { c, m, data, types };
}
test("student attendance is a single closed disclosure with a chronological attendance-only table", () => {
  const { c, m } = fixture("annual");
  m.sessions.reverse();
  const before = JSON.stringify(m);
  const html = c.studentReportAttendanceHtml(m);
  assert.equal((html.match(/<th scope="row">/g) || []).length, 1);
  assert.equal((html.match(/data-attendance-record=/g) || []).length, 2);
  assert.match(html, /student-attendance-table/);
  assert.match(html, /تأخیر/);
  assert.match(html, /۱۰ دقیقه/);
  assert.match(html, /غایب/);
  assert.doesNotMatch(html, /NOTE_|PRIVATE_|report-session-scores|تکلیف/);
  const body = html.split("<tbody data-attendance-date=")[1];
  assert.ok(body.indexOf("تأخیر") < body.indexOf("غایب"));
  assert.equal(JSON.stringify(m), before);
  const doc = c.studentReportDocumentHtml(m, "");
  assert.match(doc, /data-student-section="attendance"><summary/);
  assert.doesNotMatch(doc, /report-session-disclosure|periodic-session/);
});

test("student performance stays inside its disclosure without a duplicate pupil heading", () => {
  const { c, m } = fixture("annual");
  m.studentReport = true;
  const doc = c.studentReportDocumentHtml(m, "");
  assert.doesNotMatch(doc, /پروندهٔ عملکرد هنرجو|report-performance-heading/);
  assert.match(doc, /student-report-heading-compact/);
  const heading = c.periodicReportHeadingHtml(m);
  assert.doesNotMatch(
    heading,
    /report-heading-tags|report-detail-tag|<h3>|ویژه اولیا/,
  );
  assert.match(heading, /گزارش عملکرد هنرجو/);
  assert.ok(heading.includes(m.student.name));
  assert.ok(heading.includes(m.school.name));
  assert.ok(heading.includes(m.generatedAt));
  assert.match(
    doc,
    /data-student-section="performance"[\s\S]*class="student-report-body"><section class="report-parent-performance">/,
  );
  assert.match(doc, /report-performance-record/);
});

test("attendance pivots four bells into one date-and-lesson row with one status per bell", () => {
  const { c, m } = fixture("annual");
  const original = m.sessions[0];
  m.sessions = [3, 1, 2, 0].map((period) => ({
    ...original,
    id: "saturday-" + period,
    date: "2026-10-03",
    period,
  }));
  m.sessions.unshift({
    ...original,
    id: "sunday",
    date: "2026-10-04",
    period: 0,
  });
  const before = JSON.stringify(m);
  const html = c.studentReportAttendanceHtml(m);
  assert.equal((html.match(/<tbody data-attendance-date=/g) || []).length, 2);
  assert.equal((html.match(/rowspan="1"/g) || []).length, 2);
  assert.equal((html.match(/data-attendance-record=/g) || []).length, 5);
  assert.equal((html.match(/datetime="2026-10-03"/g) || []).length, 1);
  assert.match(html, /student-attendance-day">شنبه<\/span>/);
  assert.match(html, /student-attendance-day">یکشنبه<\/span>/);
  assert.equal((html.match(/<th scope="row">/g) || []).length, 2);
  assert.match(html, /aria-label="زنگ ۴"/);
  assert.ok(
    html.indexOf('data-attendance-date="2026-10-03"') <
      html.indexOf('data-attendance-date="2026-10-04"'),
  );
  assert.equal(JSON.stringify(m), before);
  m.sessions[1] = { ...m.sessions[1], participants: [] };
  const filtered = c.studentReportAttendanceHtml(m);
  assert.equal((filtered.match(/data-attendance-record=/g) || []).length, 4);
  assert.match(filtered, /class="student-attendance-empty"/);
});

test("weekday is the first column and spans only lessons on the same calendar date", () => {
  const { c, m } = fixture("annual"),
    original = m.sessions[0];
  m.sessions = [
    { ...original, id: "a", date: "2026-10-03", lessonId: "a" },
    { ...original, id: "b", date: "2026-10-03", lessonId: "b", period: 1 },
    { ...original, id: "c", date: "2026-10-10", lessonId: "a" },
  ];
  const before = JSON.stringify(m),
    html = c.studentReportAttendanceHtml(m);
  assert.match(
    html,
    /<thead><tr><th scope="col">روز<\/th><th scope="col">تاریخ<\/th><th scope="col">درس<\/th>/,
  );
  assert.equal(
    (html.match(/class="student-attendance-weekday"/g) || []).length,
    2,
  );
  assert.equal(
    (html.match(/student-attendance-day">شنبه<\/span>/g) || []).length,
    2,
  );
  assert.match(html, /class="student-attendance-weekday" rowspan="2"/);
  assert.match(html, /class="student-attendance-weekday" rowspan="1"/);
  assert.equal((html.match(/data-attendance-record=/g) || []).length, 3);
  assert.equal(JSON.stringify(m), before);
});

test("attendance groups Persian months into display ranges without changing source records", () => {
  const { c, m } = fixture("annual");
  m.sessions[0].date = "2026-10-20";
  m.sessions[1].date = "2026-10-24";
  const before = JSON.stringify(m);
  const html = c.studentReportAttendanceHtml(m);
  assert.match(html, /data-attendance-range-choice="first"/);
  assert.match(html, /data-attendance-range-choice="second"/);
  assert.match(html, /مهر/);
  assert.match(html, /خرداد/);
  assert.equal((html.match(/data-attendance-range-choice=/g) || []).length, 2);
  assert.equal((html.match(/data-range-visible="true"/g) || []).length, 2);
  assert.equal((html.match(/data-range-visible="false"/g) || []).length, 0);
  assert.equal((html.match(/data-attendance-record=/g) || []).length, 2);
  assert.doesNotMatch(html, /<caption/);
  assert.equal(JSON.stringify(m), before);
});

test("attendance display ranges respect Dey/Bahman, Nowruz and Khordad/Tir boundaries", () => {
  const { c, m } = fixture("annual");
  const dates = [
    ["2026-09-23", "first"],
    ["2027-01-20", "first"],
    ["2027-01-21", "second"],
    ["2027-03-20", "second"],
    ["2027-03-21", "second"],
    ["2027-06-21", "second"],
    ["2027-06-22", "summer"],
  ];
  m.sessions = dates.map(([date], index) => ({
    ...m.sessions[0],
    id: "range-" + index,
    date,
  }));
  const html = c.studentReportAttendanceHtml(m);
  for (const [date, range] of dates) {
    assert.ok(
      html.includes(
        'data-attendance-date="' +
          date +
          '" data-attendance-range="' +
          range +
          '"',
      ),
      date,
    );
  }
  assert.match(html, /data-attendance-range-choice="summer"/);
  assert.equal(
    (html.match(/data-attendance-record=/g) || []).length,
    dates.length,
  );
});

test("attendance keeps same-name lesson identities separate and respects configured and historical bells", () => {
  const { c, m } = fixture("annual");
  m.attendancePeriodCount = 4;
  m.sessions[1].lessonId = "other-lesson";
  let html = c.studentReportAttendanceHtml(m);
  assert.equal((html.match(/<th scope="row">/g) || []).length, 2);
  assert.match(html, /aria-label="زنگ ۴"/);
  assert.doesNotMatch(html, /aria-label="زنگ ۵"/);
  m.sessions[0].period = 7;
  html = c.studentReportAttendanceHtml(m);
  assert.match(html, /aria-label="زنگ ۸"/);
  assert.equal((html.match(/data-attendance-record=/g) || []).length, 2);
});

test("two records in the same lesson bell remain visible instead of silently overwriting one", () => {
  const { c, m } = fixture("annual");
  m.sessions[1].period = 0;
  const html = c.studentReportAttendanceHtml(m);
  assert.equal((html.match(/<th scope="row">/g) || []).length, 1);
  assert.equal((html.match(/data-attendance-record=/g) || []).length, 2);
  const body = html.split("<tbody data-attendance-date=")[1];
  assert.match(body, /report-metric-late/);
  assert.match(body, /report-metric-absent/);
});

test("student attendance rejects peer and foreign-class rows without inventing an absence", () => {
  const { c, m } = fixture("annual");
  m.sessions.push({
    ...m.sessions[0],
    classId: "foreign",
    lessonName: "PRIVATE_FOREIGN_LESSON",
  });
  m.sessions[0].participants = [];
  const html = c.studentReportAttendanceHtml(m);
  assert.doesNotMatch(html, /PRIVATE_|۱۰ دقیقه/);
  assert.equal((html.match(/<th scope="row">/g) || []).length, 1);
});

test("unknown and excused attendance stay separate and late zero minutes remain visible", () => {
  const { c, m } = fixture("annual");
  m.sessions[0].participants[0].attendance = { status: "late", minutes: 0 };
  m.sessions[1].participants[0].attendance = { status: "leave", minutes: null };
  let html = c.studentReportAttendanceHtml(m);
  assert.match(html, /۰ دقیقه/);
  assert.match(html, /report-metric-leave/);
  m.sessions[1].participants[0].attendance.status = "invalid";
  html = c.studentReportAttendanceHtml(m);
  assert.match(html, /report-metric-unknown/);
  assert.doesNotMatch(
    html.split("<tbody data-attendance-date=")[1],
    /report-metric-absent/,
  );
});

test("performance values retain small recorded points and grade precision in every view", () => {
  const { c, m } = fixture("annual"),
    profile = m.parentPerformance,
    lesson = profile.lessons[0];
  for (const [value, expected] of [
    [0, "۰"],
    [0.001, "۰٫۰۰۱"],
    [0.000001, "۰٫۰۰۰۰۰۱"],
    [19.123456, "۱۹٫۱۲۳۴۵۶"],
  ]) {
    assert.equal(c.performanceValue(value), expected);
    assert.equal(
      c.performanceRecordValue({ value, valueStatus: "numeric" }),
      expected,
    );
  }
  assert.notEqual(c.performanceValue(1e-100), "۰");
  lesson.positive.sum = 0.001;
  lesson.grades.sum = 19.123456;
  lesson.grades.average = 19.123456;
  lesson.grades.min = 0.004;
  lesson.grades.max = 19.123456;
  lesson.grades.latest.value = 19.123456;
  const classGrades = lesson.grades.byType.find(
    (type) => type.type === "classGrade",
  );
  classGrades.sum = 19.123456;
  classGrades.average = 19.123456;
  lesson.records[0].value = 0.004;
  const before = JSON.stringify(m),
    html = c.parentPerformanceHtml(m),
    text = c.parentPerformanceTextLines(m).join("\n"),
    sheets = c.excelReportSheets(m),
    summary = sheets.find((sheet) => sheet.name === "پرونده عملکرد");
  for (const output of [html, text]) {
    assert.match(output, /۰٫۰۰۱/);
    assert.match(output, /۰٫۰۰۴/);
    assert.match(output, /۱۹٫۱۲۳۴۵۶/);
  }
  assert.equal(summary.rows[1][summary.rows[0].indexOf("جمع مثبت")], 0.001);
  assert.equal(
    summary.rows[1][summary.rows[0].indexOf("میانگین نمره جلسه از ۲۰")],
    19.123456,
  );
  assert.equal(JSON.stringify(m), before);
});
for (const mode of ["daily", "weekly", "monthly", "annual"])
  test(
    "complete parent performance in " +
      mode +
      " retains every activity and isolates the pupil across outputs",
    () => {
      const { c, m, data, types } = fixture(mode);
      const before = JSON.stringify({ m, data });
      assert.equal(m.detailLevel, "full");
      assert.equal(m.sessions.length, 2);
      assert.equal(m.summary.present, 0);
      assert.equal(m.summary.late, 1);
      assert.equal(m.summary.absent, 1);
      assert.equal(m.sessions[0].participants[0].scores.length, 9);
      const html = c.documentHtml(m),
        text = c.textReport(m),
        excel = JSON.stringify(c.excelReportSheets(m));
      for (const output of [html, text, excel, JSON.stringify(m)]) {
        for (const type of types) assert.ok(output.includes("NOTE_" + type));
        assert.ok(output.includes("NOTE_ONLY"));
        assert.doesNotMatch(output, /PRIVATE_PERSON|PRIVATE_NOTE/);
      }
      assert.match(html, /<details class="report-session-disclosure">/);
      assert.doesNotMatch(html, /report-session-disclosure"[^>]*\bopen\b/);
      assert.match(html, /گزارش کامل عملکرد هنرجو/);
      assert.match(html, /توضیح \/ تذکر: NOTE_ONLY/);
      assert.match(html, /&lt;script&gt;/);
      assert.doesNotMatch(html, /<script>/);
      assert.equal(
        (
          html.match(/scope="row" class="report-session-student-heading"/g) ||
          []
        ).length,
        2,
      );
      assert.equal(m.parentPerformance.totals.negative.count, 2);
      assert.equal(m.parentPerformance.totals.grades.count, 3);
      assert.equal(m.parentPerformance.totals.noteCount, 9);
      assert.equal(m.parentPerformance.totals.positive.sum, 0.5);
      assert.equal(m.parentPerformance.totals.negative.sum, 0);
      assert.equal(m.parentPerformance.totals.netPoints, 0.5);
      assert.equal(
        (html.match(/class="report-performance-record"/g) || []).length,
        9,
      );
      assert.doesNotMatch(html, /report-performance-grade-types/);
      const evidenceTables =
        html.match(
          /<table class="[^"]*\breport-performance-evidence\b[^"]*"[^>]*>[\s\S]*?<\/table>/g,
        ) || [];
      assert.equal(evidenceTables.length, 1);
      const evidence = evidenceTables[0];
      for (const type of types) {
        assert.match(
          evidence,
          new RegExp(
            'data-performance-type="' +
              type +
              '"[^>]*>[\\s\\S]*?<strong><bdi>' +
              (type === "positive" ? "۰٫۵" : "۰") +
              "<\\/bdi>",
          ),
        );
        assert.ok(evidence.includes("NOTE_" + type));
      }
      assert.match(evidence, /NOTE_ONLY/);
      assert.doesNotMatch(html, /report-performance-observations/);
      assert.doesNotMatch(html, /report-performance-metrics/);
      assert.match(html, /class="report-performance-overview"/);
      assert.match(html, /class="report-performance-presence"/);
      assert.equal((html.match(/data-performance-metric="/g) || []).length, 5);
      for (const key of [
        "activity",
        "homework",
        "positive",
        "negative",
        "grades",
      ])
        assert.match(html, new RegExp('data-performance-metric="' + key + '"'));
      for (const [field, expected] of [
        ["activity", "۰"],
        ["homework", "۰"],
        ["positive", "۰٫۵"],
        ["negative", "۰"],
        ["grade-total", "۰"],
      ])
        assert.match(
          html,
          new RegExp(
            'data-performance-field="' + field + '">' + expected + "<\\/bdi>",
          ),
        );
      assert.doesNotMatch(html, /data-performance-field="(?:average|net)"/);
      assert.match(html, /data-performance-field="present">۱<\/bdi>/);
      for (const status of ["absent", "late"])
        assert.match(
          html,
          new RegExp('data-performance-attendance="' + status + '"'),
        );
      assert.doesNotMatch(
        html,
        /data-performance-attendance="(?:leave|unknown)"/,
      );
      assert.doesNotMatch(html, /class="report-performance-facts"/);
      assert.equal(
        (html.match(/class="report-performance-method"/g) || []).length,
        1,
      );
      assert.equal(
        (html.match(/data-mobile-layout="compact"/g) || []).length >= 3,
        true,
      );
      assert.match(html, /data-performance-field="positive">\+?۰٫۵<\/bdi>/);
      assert.doesNotMatch(
        html,
        /data-legacy-click="reports-periodic-document:[12]"/,
      );
      assert.doesNotMatch(html, /<button[^>]*>[^<]*(?:فایل متن|فایل JSON)/);
      assert.match(html, /بدون مقدار؛ در جمع و میانگین نیست/);
      assert.match(text, /جمع امتیاز مثبت: ۰٫۵؛ ۱ ثبت عددی از ۱ ثبت/);
      assert.match(text, /تراز مثبت − منفی \(نه نمرهٔ درس\): ۰٫۵/);
      const sheets = c.excelReportSheets(m),
        profileSheet = sheets.find((sheet) => sheet.name === "پرونده عملکرد"),
        evidenceSheet = sheets.find((sheet) => sheet.name === "شواهد عملکرد");
      assert.equal(profileSheet.rows.length, 2);
      for (const [label, expected] of [
        ["جمع مثبت", 0.5],
        ["جمع منفی", 0],
        ["تراز امتیازها؛ نه نمره", 0.5],
        ["میانگین نمره جلسه از ۲۰", 0],
      ])
        assert.equal(
          profileSheet.rows[1][profileSheet.rows[0].indexOf(label)],
          expected,
        );
      assert.equal(evidenceSheet.rows.length, 10);
      assert.equal(
        evidenceSheet.rows.at(-1).at(-2),
        "بدون مقدار؛ در جمع و میانگین نیست",
      );
      assert.equal(evidenceSheet.rows.at(-1).at(-1), "NOTE_ONLY");
      assert.equal(JSON.stringify({ m, data }), before);
    },
  );

test("session details default closed for parents and management without omitting records", () => {
  const { c, m } = fixture("annual");
  for (const audience of ["parent", "management"]) {
    const html = c.sessionDisclosureHtml({ ...m, audience }, m.sessions);
    assert.match(html, /^<details class="report-session-disclosure">/);
    assert.doesNotMatch(html, /<details[^>]*\bopen\b/);
    assert.equal((html.match(/class="periodic-session /g) || []).length, 2);
    assert.match(html, /NOTE_mostamar/);
    assert.match(html, /NOTE_ONLY/);
  }
});

test("five summary cards distinguish an absent grade from a genuinely recorded zero", () => {
  const { c, data } = fixture("annual");
  const build = () =>
    c.EduReportModel.build(
      data,
      {
        mode: "annual",
        date: "2026-11-02",
        schoolId: "school",
        classId: "class",
        audience: "parent",
        studentId: "selected",
      },
      { generatedAt: "2026-11-06T08:00:00Z" },
    );
  for (const session of data.sessions)
    session.scores = session.scores.filter(
      (score) =>
        score.studentId !== "selected" ||
        !["mostamar", "payani", "classGrade"].includes(score.type),
    );
  const noGrade = build(),
    noGradeHtml = c.parentPerformanceHtml(noGrade);
  assert.equal(noGrade.parentPerformance.lessons[0].grades.average, null);
  assert.equal(noGrade.parentPerformance.lessons[0].grades.sum, null);
  assert.doesNotMatch(noGradeHtml, /data-performance-field="grade-total"/);
  assert.doesNotMatch(noGradeHtml, /report-performance-grade-types/);
  assert.doesNotMatch(noGradeHtml, /۰ ثبت|صفر ثبت/);
  assert.match(noGradeHtml, /data-performance-metric="grades"[\s\S]*?ثبت نشده/);
  assert.match(noGradeHtml, /NOTE_positive/);
  assert.match(noGradeHtml, /NOTE_ONLY/);
  data.sessions[0].scores.push({
    studentId: "selected",
    type: "classGrade",
    value: 0,
    note: "RECORDED_ZERO",
  });
  const zero = build(),
    zeroHtml = c.parentPerformanceHtml(zero);
  assert.equal(zero.parentPerformance.lessons[0].grades.average, 0);
  assert.equal(zero.parentPerformance.lessons[0].grades.sum, 0);
  assert.match(zeroHtml, /data-performance-field="grade-total">۰<\/bdi>/);
  assert.match(zeroHtml, /RECORDED_ZERO/);
  assert.doesNotMatch(zeroHtml, /report-performance-grade-types/);
  assert.match(
    zeroHtml,
    /data-performance-type="classGrade"[\s\S]*?<strong><bdi>۰<\/bdi>/,
  );
});

test("responsive summary cards retain full accessible labels and exact values beside short phone labels", () => {
  const { c, m } = fixture("annual"),
    row = m.parentPerformance.lessons[0];
  row.activity.sum = 19.123456;
  row.positive.sum = 0.000001;
  const before = JSON.stringify(m),
    overview = c.performanceOverviewHtml(row);
  for (const [kind, full, short] of [
    ["activity", "فعالیت‌ها", "فعالیت"],
    ["homework", "تکلیف‌ها", "تکلیف"],
    ["positive", "مثبت‌ها", "مثبت"],
    ["negative", "منفی‌ها", "منفی"],
    ["grades", "نمرهٔ کلاسی", "نمره"],
  ]) {
    const card = overview.match(
      new RegExp(
        '<div[^>]*data-performance-metric="' + kind + '"[\\s\\S]*?<\\/div>',
      ),
    )?.[0];
    assert.ok(card);
    assert.ok(
      card.includes(
        'aria-label="' +
          (kind === "grades" ? "جمع نمره‌های کلاسی" : "جمع امتیاز " + full),
      ),
    );
    assert.ok(card.includes(">" + full + "<"));
    assert.ok(card.includes(">" + short + "<"));
  }
  assert.match(overview, /data-performance-field="activity">۱۹٫۱۲۳۴۵۶<\/bdi>/);
  assert.match(overview, /data-performance-field="positive">۰٫۰۰۰۰۰۱<\/bdi>/);
  assert.match(overview, /data-performance-field="homework">۰<\/bdi>/);
  assert.equal(JSON.stringify(m), before);
});

test("five summary cards retain recorded zero and show no invented values for absent categories", () => {
  const { c, m } = fixture("annual"),
    row = m.parentPerformance.lessons[0];
  let html = c.parentPerformanceHtml(m);
  assert.match(html, /data-performance-field="positive"/);
  assert.match(html, /data-performance-field="negative"/);
  assert.doesNotMatch(html, /data-performance-field="net"/);
  assert.match(html, /data-performance-field="negative">۰<\/bdi>/);
  for (const key of ["activity", "homework", "positive", "negative", "grades"])
    row[key] = {
      ...row[key],
      count: 0,
      numericCount: 0,
      missingCount: 0,
      invalidCount: 0,
      sum: null,
    };
  row.netPoints = null;
  row.grades.byType = [];
  html = c.parentPerformanceHtml(m);
  assert.doesNotMatch(
    html,
    /data-performance-field="(?:activity|homework|positive|negative|grade-total|average|net)"/,
  );
  assert.equal((html.match(/data-performance-metric="/g) || []).length, 5);
  assert.equal(
    (c.performanceOverviewHtml(row).match(/ثبت نشده/g) || []).length,
    5,
  );
  Object.assign(row.positive, { count: 1, missingCount: 1 });
  Object.assign(row.negative, { count: 1, invalidCount: 1 });
  Object.assign(row.activity, { count: 2, numericCount: 2, overflow: true });
  const unavailable = c.performanceOverviewHtml(row);
  assert.match(unavailable, /بدون امتیاز/);
  assert.match(unavailable, /مقدار نامعتبر/);
  assert.match(unavailable, /خارج از ظرفیت/);
  assert.doesNotMatch(
    unavailable,
    /data-performance-field="(?:positive|negative|activity)"|NaN|Infinity/,
  );
});

test("the five lesson cards sum only their own valid evidence without inventing a grade out of twenty", () => {
  const { c, m, data } = fixture("annual");
  data.sessions[0].scores = [
    ["classGrade", 17],
    ["classGrade", 18],
    ["classGrade", 21],
    ["mostamar", 20],
    ["payani", 19],
    ["positive", 0.1],
    ["positive", 0.2],
    ["positive", "10"],
    ["negative", 0.5],
    ["activity", 0.25],
    ["activity", 0.75],
    ["homework", 4],
    ["homework", 6],
    ["homework", null],
  ].map(([type, value]) => ({ studentId: "selected", type, value }));
  const model = c.EduReportModel.build(
      data,
      {
        mode: "annual",
        date: "2026-11-02",
        schoolId: "school",
        classId: "class",
        audience: "parent",
        studentId: "selected",
      },
      { generatedAt: "2026-11-06T08:00:00Z" },
    ),
    lesson = model.parentPerformance.lessons[0],
    before = JSON.stringify(model),
    overview = c.performanceOverviewHtml(lesson);
  assert.equal(lesson.grades.average, 18.5);
  assert.equal(
    lesson.grades.byType.find((type) => type.type === "classGrade").sum,
    35,
  );
  for (const [field, expected] of [
    ["activity", "۱"],
    ["homework", "۱۰"],
    ["positive", "۰٫۳"],
    ["negative", "۰٫۵"],
    ["grade-total", "۳۵"],
  ])
    assert.match(
      overview,
      new RegExp(
        'data-performance-field="' + field + '">' + expected + "<\\/bdi>",
      ),
    );
  assert.equal((overview.match(/data-performance-metric="/g) || []).length, 5);
  for (const label of [
    "فعالیت‌ها",
    "تکلیف‌ها",
    "مثبت‌ها",
    "منفی‌ها",
    "نمرهٔ کلاسی",
  ])
    assert.ok(overview.includes(label));
  assert.doesNotMatch(
    overview,
    /از ۲۰|میانگین|کمترین|بیشترین|آخرین|data-performance-field="(?:average|net)"/,
  );
  assert.equal(JSON.stringify(model), before);

  // Distinct containers remain one-per-lesson even if the second lesson is empty.
  m.parentPerformance.lessons.push({
    ...m.parentPerformance.lessons[0],
    lessonId: "another-lesson",
    lessonName: "SECOND_LESSON",
    records: [],
  });
  const multiple = c.parentPerformanceHtml(m);
  assert.equal(
    (multiple.match(/class="report-performance-lesson"/g) || []).length,
    2,
  );
  assert.equal((multiple.match(/data-performance-metric="/g) || []).length, 10);
  assert.equal(
    (
      multiple.match(
        /class="report-session-table report-performance-evidence"/g,
      ) || []
    ).length,
    1,
  );
  assert.doesNotMatch(multiple, /report-performance-grade-types/);
  assert.match(multiple, /SECOND_LESSON/);
});

test("presence segments partition recorded sessions while lateness remains a present subset", () => {
  const { c, m } = fixture("annual"),
    row = m.parentPerformance.lessons[0];
  const segments = (html) =>
    Object.fromEntries(
      [
        ...html.matchAll(
          /data-presence-segment="([^"]+)" style="flex-grow:(\d+)"/g,
        ),
      ].map(([, status, count]) => [status, Number(count)]),
    );
  let html = c.performancePresenceHtml(row),
    parts = segments(html);
  assert.deepEqual(parts, { present: 1, absent: 1 });
  assert.equal(
    Object.values(parts).reduce((sum, count) => sum + count, 0),
    2,
  );
  assert.match(html, /data-performance-attendance="late"/);
  assert.doesNotMatch(html, /data-presence-segment="late"/);
  assert.doesNotMatch(html, /[%٪]/);
  Object.assign(row.attendance, {
    present: 0,
    late: 0,
    absent: 0,
    leave: 1,
    unknown: 1,
    rate: null,
  });
  html = c.performancePresenceHtml(row);
  parts = segments(html);
  assert.deepEqual(parts, { leave: 1, unknown: 1 });
  assert.doesNotMatch(html, /data-performance-attendance="(?:absent|late)"/);
  assert.match(html, /data-performance-attendance="leave"/);
  assert.match(html, /data-performance-attendance="unknown"/);
  assert.doesNotMatch(html, /NaN|Infinity|[%٪]/);
});
