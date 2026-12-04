"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const plain = (value) => JSON.parse(JSON.stringify(value));
function fixture() {
  const c = vm.createContext({
    faDate: String,
    modeLabel: String,
    esc: (value) =>
      String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;"),
  });
  c.root = c;
  for (const file of [
    "domain/calendar.js",
    "domain/academic-year.js",
    "domain/reporting/attendance.js",
    "domain/reporting/date-ranges.js",
    "domain/reporting/parent-performance.js",
    "domain/reporting/periodic-model.js",
    "reports/periodic/text.js",
    "reports/periodic/parent-profile.js",
  ])
    vm.runInContext(
      fs.readFileSync(path.join(__dirname, "../src", file), "utf8"),
      c,
      { filename: file },
    );
  const selected = { id: "selected|id", name: "Selected", code: "0001" },
    peer = { id: "peer|id", name: "PRIVATE_PEER", code: "0999" },
    source = {
      settings: { academicYear: "1405-1406", academicTerm: "اول و دوم" },
      schools: [
        {
          id: "school",
          name: "School",
          classes: [
            {
              id: "class|id",
              name: "Class",
              students: [selected, peer],
              archivedStudents: [],
              lessons: [
                { id: "lesson|a", name: "Same lesson name" },
                { id: "lesson|b", name: "Same lesson name" },
              ],
            },
          ],
        },
      ],
      sessions: [],
    },
    year = c.EduReportDates.range(
      "annual",
      "2026-11-02",
      source.settings.academicYear,
    ),
    session = (id, date, scores = [], extra = {}) => ({
      id,
      schoolId: "school",
      classId: "class|id",
      lessonId: "lesson|a",
      date,
      period: 0,
      roster: [selected, peer],
      attendance: { [selected.id]: "present", [peer.id]: "absent" },
      scores: [
        ...scores,
        {
          studentId: peer.id,
          type: "positive",
          value: 999,
          note: "PRIVATE_NOTE",
        },
      ],
      ...extra,
    }),
    build = (options = {}) =>
      c.EduReportModel.build(
        source,
        {
          mode: "annual",
          date: "2026-11-02",
          schoolId: "school",
          classId: "class|id",
          audience: "parent",
          studentId: selected.id,
          ...options,
        },
        { generatedAt: "2026-12-05T06:00:00Z" },
      );
  return { c, source, selected, peer, year, session, build };
}
function freeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const item of Object.values(value)) freeze(item);
  }
  return value;
}

test("independent integer-micro-point oracle matches every category and exact lesson identity without source mutation", () => {
  const f = fixture(),
    types = ["activity", "homework", "positive", "negative", "classGrade"],
    oracle = new Map(),
    makeOracle = () => ({
      sessions: 0,
      counts: Object.fromEntries(types.map((type) => [type, 0])),
      units: Object.fromEntries(types.map((type) => [type, 0])),
    });
  let state = 0x12345678;
  const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0);
  for (let i = 0; i < 128; i++) {
    const lessonId = i % 2 ? "lesson|a" : "lesson|b",
      included = i % 7 !== 0,
      scores = types.map((type) => {
        const units = random() % (type === "classGrade" ? 20000001 : 200000001);
        if (included) {
          if (!oracle.has(lessonId)) oracle.set(lessonId, makeOracle());
          oracle.get(lessonId).units[type] += units;
          oracle.get(lessonId).counts[type]++;
        }
        return {
          studentId: f.selected.id,
          type,
          value: units / 1000000,
          note: "OWN_" + i + "_" + type,
        };
      });
    if (included) oracle.get(lessonId).sessions++;
    f.source.sessions.unshift(
      f.session(
        "session" + i,
        f.c.EduReportDates.addDays(f.year.start, i),
        included ? scores : [],
        {
          lessonId,
          academicTerm: i < 64 ? "اول" : "دوم",
          ...(!included
            ? { roster: [f.peer], attendance: { [f.peer.id]: "present" } }
            : {}),
        },
      ),
    );
  }
  freeze(f.source);
  const before = JSON.stringify(f.source),
    m = f.build(),
    profile = plain(m.parentPerformance);
  assert.equal(profile.lessons.length, 2);
  assert.equal(profile.lessons[0].lessonName, profile.lessons[1].lessonName);
  for (const row of profile.lessons) {
    const expected = oracle.get(row.lessonId);
    assert.equal(row.sessions, expected.sessions);
    for (const type of types) {
      const actual =
        type === "classGrade"
          ? row.grades.byType.find((group) => group.type === type)
          : row[type];
      assert.equal(actual.sum, expected.units[type] / 1000000, type + " sum");
      assert.equal(
        actual.numericCount,
        expected.counts[type],
        type + " coverage",
      );
    }
    assert.equal(
      row.netPoints,
      (expected.units.positive - expected.units.negative) / 1000000,
    );
    assert.equal(
      row.records.length,
      types.reduce((sum, type) => sum + expected.counts[type], 0),
    );
    assert.equal(row.attendance.present, expected.sessions);
    assert.equal(row.attendance.late, 0);
  }
  assert.equal(profile.totals.grades.sum, null);
  assert.equal(profile.totals.grades.average, null);
  assert.equal(JSON.stringify(f.source), before);
  assert.doesNotMatch(
    JSON.stringify(m) + f.c.parentPerformanceHtml(m),
    /PRIVATE_NOTE|PRIVATE_PEER|0999/,
  );
});

test("academic-year endpoints and historical roster scope exclude unrelated sessions before profile aggregation", () => {
  const f = fixture(),
    own = (value, note) => [
      { studentId: f.selected.id, type: "positive", value, note },
    ];
  f.source.sessions = [
    f.session(
      "before",
      f.c.EduReportDates.addDays(f.year.start, -1),
      own(100, "OUTSIDE_YEAR_START"),
    ),
    f.session("first", f.year.start, own(0.1, "START_INCLUDED"), {
      academicTerm: "اول",
    }),
    f.session("last", f.year.end, own(0.2, "END_INCLUDED"), {
      academicTerm: "دوم",
    }),
    f.session(
      "after",
      f.c.EduReportDates.addDays(f.year.end, 1),
      own(200, "OUTSIDE_YEAR_END"),
    ),
    f.session("other-school", f.year.start, own(300, "OTHER_SCHOOL"), {
      schoolId: "different-school",
    }),
    f.session("other-class", f.year.start, own(400, "OTHER_CLASS"), {
      classId: "different-class",
    }),
    f.session("before-joining", f.year.start, [], {
      roster: [f.peer],
      attendance: { [f.peer.id]: "present" },
      period: 1,
    }),
  ];
  const m = f.build(),
    p = m.parentPerformance;
  assert.equal(m.summary.sessions, 2);
  assert.equal(p.lessons[0].positive.sum, 0.3);
  assert.equal(p.lessons[0].attendance.unknown, 0);
  assert.deepEqual(
    Array.from(p.lessons[0].records, (record) => record.academicTerm),
    ["اول", "دوم"],
  );
  assert.doesNotMatch(
    JSON.stringify(m),
    /OUTSIDE_YEAR|OTHER_SCHOOL|OTHER_CLASS|before-joining/,
  );
});

test("five cards use matching raw categories, preserve zero, and do not fold legacy assessments into class-grade sum", () => {
  const f = fixture(),
    items = [
      ["activity", 0.1],
      ["activity", 0.2],
      ["homework", 0],
      ["positive", 0.000001],
      ["negative", 0.001],
      ["classGrade", 17],
      ["classGrade", 18],
      ["mostamar", 20],
      ["payani", 19],
    ];
  f.source.sessions = [
    f.session(
      "x",
      f.year.start,
      items.map(([type, value]) => ({
        studentId: f.selected.id,
        type,
        value,
        note: type + "_EVIDENCE",
      })),
    ),
  ];
  const m = f.build(),
    row = m.parentPerformance.lessons[0],
    html = f.c.performanceOverviewHtml(row);
  assert.equal(row.grades.sum, 74);
  assert.equal(
    row.grades.byType.find((group) => group.type === "classGrade").sum,
    35,
  );
  assert.equal((html.match(/data-performance-metric="/g) || []).length, 5);
  for (const [field, expected] of [
    ["activity", "۰٫۳"],
    ["homework", "۰"],
    ["positive", "۰٫۰۰۰۰۰۱"],
    ["negative", "۰٫۰۰۱"],
    ["grade-total", "۳۵"],
  ])
    assert.ok(
      html.includes(
        'data-performance-field="' + field + '">' + expected + "</bdi>",
      ),
      field,
    );
  assert.doesNotMatch(
    html,
    /از ۲۰|میانگین|کمترین|بیشترین|آخرین|data-performance-field="net"/,
  );
  assert.match(f.c.parentPerformanceHtml(m), /مستقل از نمرهٔ رسمی کارنامه/);
});

test("note-only and invalid records stay in evidence without masquerading as numeric zero or contaminating the sum", () => {
  const f = fixture(),
    items = [
      { type: "classGrade", value: 0 },
      { type: "classGrade", value: 21 },
      { type: "classGrade", value: "18" },
      { type: "classGrade", value: null },
      { type: "homework", value: null },
      { type: "activity", value: -1 },
      { type: "positive", value: "0.5" },
      { type: "negative", value: undefined },
    ];
  f.source.sessions = [
    f.session(
      "x",
      f.year.start,
      items.map((item, index) => ({
        ...item,
        studentId: f.selected.id,
        note: "RECORD_" + index + "<script>",
      })),
    ),
  ];
  const m = f.build(),
    row = m.parentPerformance.lessons[0],
    cg = row.grades.byType.find((group) => group.type === "classGrade"),
    html = f.c.parentPerformanceHtml(m);
  assert.deepEqual(
    [cg.sum, cg.numericCount, cg.invalidCount, cg.missingCount],
    [0, 1, 2, 1],
  );
  assert.equal(row.homework.sum, null);
  assert.equal(row.activity.sum, null);
  assert.equal(row.positive.sum, null);
  assert.equal(row.negative.sum, null);
  assert.equal(row.netPoints, null);
  assert.equal(row.records.length, items.length);
  assert.equal(row.noteCount, items.length);
  assert.deepEqual(
    Array.from(row.records, (item) => item.valueStatus),
    [
      "numeric",
      "invalid",
      "invalid",
      "missing",
      "missing",
      "invalid",
      "invalid",
      "missing",
    ],
  );
  assert.match(html, /data-performance-field="grade-total">۰<\/bdi>/);
  assert.doesNotMatch(
    html,
    /<script>|data-performance-field="(?:activity|homework|positive|negative)"/,
  );
  assert.match(html, /&lt;script&gt;/);
});

test("same-day attendance remains per-session, late includes known zero minutes, and leave/unset do not distort the rate", () => {
  const f = fixture(),
    statuses = ["late:0", "late", "present", "absent", "leave", undefined];
  f.source.sessions = statuses.map((status, i) =>
    f.session("x" + i, f.year.start, [], {
      period: i,
      attendance: status === undefined ? {} : { [f.selected.id]: status },
    }),
  );
  const m = f.build(),
    a = m.parentPerformance.lessons[0].attendance,
    html = f.c.performancePresenceHtml(m.parentPerformance.lessons[0]);
  assert.deepEqual(
    [a.present, a.late, a.absent, a.leave, a.unknown],
    [1, 2, 1, 1, 1],
  );
  assert.deepEqual([a.lateMinutes, a.lateMinutesRecorded, a.rate], [0, 1, 75]);
  assert.equal(m.summary.sessions, 6);
  assert.match(html, /data-performance-field="present">۳<\/bdi>/);
  assert.equal(a.present + a.late + a.absent + a.leave + a.unknown, 6);
});

test("the actual persistent-data validator blocks inherited type keys and missing/colliding lesson identities before projection", () => {
  const c = vm.createContext({
    TYPE_LABELS: Object.fromEntries(
      [
        "classGrade",
        "mostamar",
        "payani",
        "positive",
        "negative",
        "activity",
        "homework",
      ].map((type) => [type, type]),
    ),
  });
  for (const file of [
    "domain/data-boundary.js",
    "legacy/validation/database.js",
  ])
    vm.runInContext(
      fs.readFileSync(path.join(__dirname, "../src", file), "utf8"),
      c,
      { filename: file },
    );
  const bank = {
    schools: [
      {
        id: "school",
        name: "School",
        classes: [
          {
            id: "class",
            name: "Class",
            students: [{ id: "selected", name: "Selected" }],
            lessons: [{ id: "lesson", name: "Lesson", poudmans: [] }],
          },
        ],
      },
    ],
    sessions: [
      {
        id: "session",
        schoolId: "school",
        classId: "class",
        lessonId: "lesson",
        date: "2026-11-02",
        period: 0,
        attendance: { selected: "present" },
        roster: [{ id: "selected", name: "Selected" }],
        scores: [{ studentId: "selected", type: "classGrade", value: 0 }],
      },
    ],
  };
  assert.doesNotThrow(() => c.legacy_validateDB(bank));
  for (const type of [
    "constructor",
    "__proto__",
    "toString",
    "hasOwnProperty",
    "legacy-unknown",
  ]) {
    const candidate = structuredClone(bank);
    candidate.sessions[0].scores[0].type = type;
    assert.throws(
      () => c.legacy_validateDB(candidate),
      /ساختار نامعتبر: امتیاز/,
    );
  }
  const missing = structuredClone(bank);
  delete missing.sessions[0].lessonId;
  assert.throws(
    () => c.legacy_validateDB(missing),
    /ساختار نامعتبر: ارتباط جلسه/,
  );
  const collision = structuredClone(bank);
  collision.sessions[0].id = "lesson";
  assert.throws(
    () => c.legacy_validateDB(collision),
    /ساختار نامعتبر: شناسه تکراری/,
  );
});
