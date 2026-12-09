"use strict";

const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  test = require("node:test"),
  vm = require("node:vm");
const read = (file) =>
    fs.readFileSync(path.join(__dirname, "../src", file), "utf8"),
  plain = (value) => JSON.parse(JSON.stringify(value)),
  esc = (value) =>
    String(value ?? "").replace(
      /[&<>"']/g,
      (character) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[character],
    );

function data() {
  const session = (id, date, period, teachingLog) => ({
    id,
    schoolId: "school",
    classId: "class",
    lessonId: "lesson",
    date,
    period,
    roster: [{ id: "student", name: "PRIVATE_STUDENT", code: "PRIVATE_CODE" }],
    attendance: { student: "absent" },
    scores: [
      {
        studentId: "student",
        value: 19,
        type: "classGrade",
        note: "PRIVATE_SCORE",
      },
    ],
    ...(teachingLog === undefined ? {} : { teachingLog }),
  });
  return {
    settings: { academicYear: "1405-1406", academicTerm: "اول" },
    schools: [
      {
        id: "school",
        name: "مدرسه",
        classes: [
          {
            id: "class",
            name: "یازدهم شبکه",
            students: [],
            lessons: [
              { id: "lesson", name: "توسعهٔ نرم‌افزار", teacher: "دبیر" },
              { id: "other", name: "نصب شبکه", teacher: "دبیر شبکه" },
            ],
          },
          {
            id: "other",
            name: "دوازدهم شبکه",
            students: [],
            lessons: [{ id: "other_class_lesson", name: "امنیت شبکه" }],
          },
        ],
      },
      {
        id: "other",
        name: "مدرسهٔ دوم",
        classes: [
          {
            id: "other_school_class",
            name: "کلاس مدرسهٔ دوم",
            students: [],
            lessons: [{ id: "other_school_lesson", name: "دانش فنی" }],
          },
        ],
      },
    ],
    sessions: [
      session("later", "2026-11-02", 1, {
        topics: [
          { id: "topic1", title: "تدریس متغیر", done: true },
          { id: "topic2", title: "تمرین انگلیسی English", done: false },
        ],
        note: "  یادداشت خصوصی دبیر\nکامل و بدون خلاصه‌سازی  ",
      }),
      session("earlier", "2026-11-01", 0, {
        topics: [{ id: "topic3", title: "مقدمه", done: true }],
        note: "",
      }),
      session("note_only", "2026-11-02", 0, {
        topics: [],
        note: "یادداشت بدون سرفصل",
      }),
      session("none", "2026-11-03", 0),
      session("empty", "2026-11-03", 1, { topics: [], note: "" }),
      session("blank", "2026-11-03", 2, { topics: [], note: " \n " }),
      {
        ...session("other_lesson", "2026-11-01", 0, {
          topics: [],
          note: "PRIVATE_OTHER_LESSON",
        }),
        lessonId: "other",
      },
      {
        ...session("other_class", "2026-11-01", 0, {
          topics: [],
          note: "PRIVATE_OTHER_CLASS",
        }),
        classId: "other",
        lessonId: "other_class_lesson",
      },
      {
        ...session("other_school", "2026-11-01", 0, {
          topics: [],
          note: "PRIVATE_OTHER_SCHOOL",
        }),
        schoolId: "other",
        classId: "other_school_class",
        lessonId: "other_school_lesson",
      },
    ],
  };
}

function load() {
  const c = vm.createContext({
    Intl,
    Date,
    Blob,
    TextEncoder,
    structuredClone,
    esc,
    faDate: (date) => "شمسی:" + date,
    EduIcons: { html: () => '<svg viewBox="0 0 24 24"></svg>' },
  });
  for (const file of [
    "domain/calendar.js",
    "domain/academic-year.js",
    "domain/data-boundary.js",
    "domain/teaching-log.js",
    "reports/periodic/xlsx-workbook.js",
    "workspace/reports/teaching.js",
  ])
    vm.runInContext(read(file), c, { filename: file });
  return c;
}

function gate() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function live() {
  const c = load(),
    calls = {
      mounts: [],
      snapshots: [],
      checked: [],
      downloads: [],
      prints: [],
    };
  let panel = null,
    output,
    controls,
    launch,
    error;
  const mount = () => {
    if (controls) controls.isConnected = false;
    if (output) output.isConnected = false;
    if (panel) panel.isConnected = false;
    panel = null;
    controls = {
      isConnected: true,
      contains: (button) => button.owner === controls,
    };
    launch = {
      isConnected: true,
      owner: controls,
      disabled: false,
      closest: () => controls,
    };
    output = {
      isConnected: true,
      querySelector: (selector) =>
        selector === ".teaching-report" ? panel : null,
      contains: (button) => button.owner === panel,
    };
    let markup = "";
    Object.defineProperty(output, "innerHTML", {
      get: () => markup,
      set(html) {
        markup = html;
        if (panel) panel.isConnected = false;
        const owner = html.includes('class="teaching-report report-document"')
          ? {
              isConnected: true,
              contains: (button) => button.owner === owner,
              closest: () => output,
            }
          : null;
        panel = owner;
      },
    });
    error = { isConnected: true, textContent: "", hidden: true };
    const html = c.renderTeachingReportTabHtml();
    calls.mounts.push(html);
    return html;
  };
  Object.assign(c, {
    db: data(),
    workspace: { id: "first", revision: 7 },
    connection: {},
    installationToken: "installation",
    state: {
      view: "reports",
      reportTab: "teaching",
      schoolId: "school",
      classId: "class",
      lessonId: "lesson",
    },
    ready: true,
    blocked: false,
    periodLoading: false,
    resetBusy: false,
    connectionRetired: false,
    snapshotGate: null,
    snapshotError: null,
    snapshotData: null,
    assertionGate: null,
    printGate: null,
    document: {
      querySelector(selector) {
        return selector === ".teaching-report-controls"
          ? controls
          : selector === "[data-teaching-report-error]"
            ? error
            : selector === "#teachingReportOutput .teaching-report"
              ? panel
              : selector === "#teachingReportOutput"
                ? output
                : null;
      },
      getElementById: (id) =>
        id === "teachingReportOutput"
          ? output
          : id === "teachingReportError"
            ? error
            : null,
      querySelectorAll: () => [],
    },
    assertWorkspaceReadable() {
      if (
        !c.ready ||
        c.blocked ||
        c.periodLoading ||
        c.resetBusy ||
        c.connectionRetired
      )
        throw Error("workspace not readable");
    },
    assertWorkspaceContext(context) {
      if (
        context.id !== c.workspace.id ||
        context.revision !== c.workspace.revision
      )
        throw Error("stale workspace");
    },
    async prepareReportSnapshot() {
      const snapshot = {
        context: { ...c.workspace },
        data: structuredClone(c.snapshotData || c.db),
      };
      calls.snapshots.push(snapshot);
      if (c.snapshotGate) await c.snapshotGate.promise;
      if (c.snapshotError) throw c.snapshotError;
      return snapshot;
    },
    async assertReportSnapshot(context) {
      calls.checked.push(context);
      if (c.assertionGate) await c.assertionGate.promise;
      c.assertWorkspaceContext(context);
    },
    render: mount,
    setControlLock(button, reason, locked) {
      button.disabled = locked;
    },
    downloadLocalFile(blob, name) {
      calls.downloads.push({ blob, name });
    },
    EduPeriodicReports: { createWorkbook: (sheets) => c.xlsxWorkbook(sheets) },
    async printReport(button, options) {
      if (c.printGate) await c.printGate.promise;
      c.assertWorkspaceContext(options.context);
      if (!options.validate()) return false;
      calls.prints.push(options);
      return true;
    },
  });
  mount();
  return {
    c,
    calls,
    mount,
    get launch() {
      return launch;
    },
    get controls() {
      return controls;
    },
    get output() {
      return output;
    },
    get error() {
      return error;
    },
    get panel() {
      return panel;
    },
    button() {
      const owner = panel;
      return { owner, isConnected: true, closest: () => owner };
    },
  };
}

test("teaching report projects only one lesson's meaningful saved content in date/period order", () => {
  const c = load(),
    source = data(),
    before = plain(source),
    model = c.buildTeachingReportModel(
      source,
      source.sessions[0],
      "2026-12-05T10:00:00Z",
    );
  assert.deepEqual(plain(model.sessions.map((session) => session.id)), [
    "earlier",
    "note_only",
    "later",
  ]);
  assert.deepEqual(plain(model.summary), {
    sessions: 3,
    topics: 3,
    done: 2,
    remaining: 1,
  });
  assert.equal(model.academicTerm, undefined);
  assert.equal(model.sessions[2].note, source.sessions[0].teachingLog.note);
  assert.doesNotMatch(
    JSON.stringify(model),
    /PRIVATE_|roster|attendance|scores|studentId|kardanesh|finalGrade/,
  );
  assert.deepEqual(source, before);
  model.sessions[2].topics[0].title = "changed projection";
  assert.equal(source.sessions[0].teachingLog.topics[0].title, "تدریس متغیر");
});

test("teaching coverage counts blank sessions without inventing non-held decisions and preserves pending identities", () => {
  const c = load(),
    source = data(),
    before = plain(source);
  const model = c.buildTeachingReportModel(source, {
    schoolId: "school",
    classId: "class",
    lessonId: "lesson",
  });
  assert.equal(model.coverage.total, 6);
  assert.equal(model.coverage.recorded, 3);
  assert.equal(model.coverage.missing, 3);
  assert.equal(model.coverage.lessons[0].teacher, "دبیر");
  assert.equal(model.lessons[0].coverage.missing, 3);
  const html = c.teachingReportHtml(model);
  assert.match(html, /سرفصل‌های ناتمام/);
  assert.match(html, /بدون گزارش تدریس به معنی تشکیل‌نشدن جلسه نیست/);
  const sheets = c.teachingReportSheets(model);
  assert.equal(sheets[3].rows[1][6], 3);
  assert.equal(sheets[4].rows.length, 2);
  assert.equal(sheets[4].rows[1][0], "شمسی:2026-11-02");
  assert.equal(sheets[4].rows[1][1], 2);
  source.sessions[1].teachingLog.topics.push({
    id: "repeated",
    title: "تمرین انگلیسی English",
    done: false,
  });
  const repeated = c.buildTeachingReportModel(source, {
    schoolId: "school",
    classId: "class",
    lessonId: "lesson",
  });
  assert.equal(c.teachingReportSheets(repeated)[4].rows.length, 3);
  source.sessions = before.sessions;
  assert.deepEqual(source, before);
});

test("coverage includes lessons with only blank sessions and respects range and scope", () => {
  const c = load(),
    source = data();
  const model = c.buildTeachingReportModel(source, {
    schoolId: "school",
    classId: "class",
    lessonId: "lesson",
    from: "2026-11-03",
    to: "2026-11-03",
  });
  assert.equal(model.sessions.length, 0);
  assert.equal(model.coverage.total, 3);
  assert.equal(model.coverage.missing, 3);
  assert.equal(model.coverage.lessons.length, 1);
  assert.match(c.teachingReportHtml(model), /۳ جلسه بدون گزارش تدریس/);
  assert.doesNotMatch(c.teachingReportHtml(model), /PRIVATE_|سرفصل‌های ناتمام/);
  source.sessions = [];
  const empty = c.buildTeachingReportModel(source);
  assert.deepEqual(plain(empty.coverage), {
    total: 0,
    recorded: 0,
    missing: 0,
    lessons: [],
  });
});

test("non-held markers never become missing teaching reports or suppress an actual session's evidence", () => {
  const c = load(),
    source = data(),
    scope = { schoolId: "school", classId: "class", lessonId: "lesson" };
  source.notHeldSessions = [
    {
      ...scope,
      id: "cancelled_bell",
      date: "2026-11-04",
      period: 0,
      recordedAt: "2026-11-04T10:00:00Z",
      reason: "official_holiday",
      reasonDetail: "PRIVATE_CANCELLATION_NOTE",
    },
    {
      ...scope,
      id: "legacy_conflicting_marker",
      date: "2026-11-02",
      period: 1,
      recordedAt: "2026-11-02T10:00:00Z",
    },
  ];
  const before = plain(source),
    model = c.buildTeachingReportModel(source, scope),
    emptyDay = c.buildTeachingReportModel(source, {
      ...scope,
      from: "2026-11-04",
      to: "2026-11-04",
    });
  assert.equal(model.coverage.total, 6);
  assert.equal(model.coverage.recorded, 3);
  assert.equal(model.coverage.missing, 3);
  assert.ok(model.sessions.some((session) => session.id === "later"));
  assert.equal(emptyDay.coverage.total, 0);
  assert.equal(emptyDay.coverage.missing, 0);
  assert.equal(emptyDay.lessons.length, 0);
  assert.doesNotMatch(
    JSON.stringify({
      model,
      html: c.teachingReportHtml(model),
      sheets: c.teachingReportSheets(model),
    }),
    /PRIVATE_CANCELLATION_NOTE|cancelled_bell|legacy_conflicting_marker/,
  );
  assert.deepEqual(source, before);
});

test("coverage and pending exports retain lesson identities, exact states and escaped metadata", () => {
  const c = load(),
    source = data(),
    lesson = source.schools[0].classes[0].lessons[0],
    otherLesson = source.schools[0].classes[1].lessons[0];
  otherLesson.name = lesson.name;
  lesson.teacher = '<img src=x onerror="bad()">';
  source.sessions[0].teachingLog.topics[1].title =
    '<svg onload="bad()"> & unfinished';
  const before = plain(source),
    model = c.buildTeachingReportModel(source),
    html = c.teachingReportHtml(model),
    sheets = c.teachingReportSheets(model),
    coverage = sheets[3].rows.slice(1),
    pending = sheets[4].rows.slice(1);
  assert.equal(coverage.length, model.coverage.lessons.length);
  for (const [index, group] of model.coverage.lessons.entries()) {
    assert.equal(group.total, group.recorded + group.missing);
    assert.deepEqual(plain(coverage[index]), [
      group.schoolName,
      group.className,
      group.lessonName,
      group.teacher,
      group.total,
      group.recorded,
      group.missing,
    ]);
  }
  assert.equal(pending.length, model.summary.remaining);
  assert.deepEqual(plain(pending[0]), [
    "شمسی:2026-11-02",
    2,
    "مدرسه",
    "یازدهم شبکه",
    lesson.name,
    lesson.teacher,
    source.sessions[0].teachingLog.topics[1].title,
  ]);
  assert.match(html, /&lt;img src=x onerror=&quot;bad\(\)&quot;&gt;/);
  assert.match(html, /&lt;svg onload=&quot;bad\(\)&quot;&gt; &amp; unfinished/);
  assert.doesNotMatch(html, /<img|<svg onload/);
  assert.deepEqual(source, before);
  source.sessions[0].teachingLog.topics[1].done = true;
  const complete = c.buildTeachingReportModel(source);
  assert.equal(complete.summary.remaining, 0);
  assert.equal(c.teachingReportSheets(complete)[4].rows.length, 1);
  assert.doesNotMatch(
    c.teachingReportHtml(complete),
    /teaching-report-pending/,
  );
});

test("teaching reports include exact academic-year boundaries and exclude old, future and invalid dates without changing saved history", () => {
  const c = load(),
    source = data(),
    template = source.sessions[0],
    range = c.EduAcademicYear.range(source.settings.academicYear);
  assert.deepEqual(plain(range), { start: "2026-09-23", end: "2027-09-22" });
  for (const [id, date, title, done] of [
    ["year_start", range.start, "سرفصل اولین روز سال", true],
    ["year_end", range.end, "سرفصل آخرین روز سال", false],
    ["previous_year", "2026-09-22", "PRIVATE_PRE_YEAR_NOTE", true],
    ["next_year", "2027-09-23", "PRIVATE_AFTER_YEAR_NOTE", true],
    ["invalid_date", "2026-11-31", "PRIVATE_INVALID_DATE", true],
  ])
    source.sessions.push({
      ...structuredClone(template),
      id,
      date,
      teachingLog: {
        topics: [{ id: id + "_topic", title, done }],
        note: title,
      },
    });
  const before = plain(source),
    model = c.buildTeachingReportModel(source, template),
    html = c.teachingReportHtml(model),
    sheets = c.teachingReportSheets(model);
  assert.deepEqual(plain(model.sessions.map((session) => session.id)), [
    "year_start",
    "earlier",
    "note_only",
    "later",
    "year_end",
  ]);
  assert.deepEqual(plain(model.summary), {
    sessions: 5,
    topics: 5,
    done: 3,
    remaining: 2,
  });
  assert.doesNotMatch(
    JSON.stringify({ model, html, sheets }),
    /PRIVATE_PRE_YEAR_NOTE|PRIVATE_AFTER_YEAR_NOTE|PRIVATE_INVALID_DATE/,
  );
  assert.match(html, /سرفصل اولین روز سال/);
  assert.match(html, /سرفصل آخرین روز سال/);
  assert.equal(sheets[1].rows.length, 6);
  assert.equal(sheets[2].rows.length, 6);
  assert.deepEqual(
    source,
    before,
    "legacy records and their private notes must remain available to backups",
  );
});

test("a lesson with teaching evidence only outside the active academic year has an empty current-year report", () => {
  const c = load(),
    source = data();
  source.sessions = [source.sessions[0]];
  source.sessions[0].date = "2025-11-01";
  const original = plain(source),
    model = c.buildTeachingReportModel(source, source.sessions[0]);
  assert.deepEqual(plain(model.summary), {
    sessions: 0,
    topics: 0,
    done: 0,
    remaining: 0,
  });
  assert.match(
    c.teachingReportHtml(model),
    /هنوز سرفصل یا یادداشت جلسه ثبت نشده/,
  );
  assert.equal(c.teachingReportSheets(model)[1].rows.length, 1);
  assert.equal(c.teachingReportSheets(model)[2].rows.length, 1);
  assert.deepEqual(source, original);
});

test("teaching report uses the shared strict boundary rather than coercing malformed topic completion", () => {
  const c = load(),
    source = data();
  source.sessions[0].teachingLog.topics[0].done = "false";
  assert.throws(
    () => c.buildTeachingReportModel(source, source.sessions[0]),
    (error) => error.code === "TEACHING_LOG_INVALID",
  );
});

test("empty teaching reports remain useful and never invent taught topics", () => {
  const c = load(),
    source = data();
  source.sessions = source.sessions.filter((session) =>
    ["none", "empty", "blank"].includes(session.id),
  );
  const model = c.buildTeachingReportModel(source, {
      schoolId: "school",
      classId: "class",
      lessonId: "lesson",
    }),
    html = c.teachingReportHtml(model);
  assert.deepEqual(plain(model.summary), {
    sessions: 0,
    topics: 0,
    done: 0,
    remaining: 0,
  });
  assert.match(html, /هنوز سرفصل یا یادداشت جلسه ثبت نشده/);
  assert.equal(c.teachingReportSheets(model)[1].rows.length, 1);
  assert.equal(c.teachingReportSheets(model)[2].rows.length, 1);
});

test("HTML preserves all private teaching evidence safely without inputs or student information", () => {
  const c = load(),
    source = data();
  source.sessions[0].teachingLog.note =
    "<img src=x onerror=alert(1)>\n=SUM(A1:A5)";
  source.sessions[0].teachingLog.topics[0].title = "<script>alert(1)</script>";
  const model = c.buildTeachingReportModel(source, source.sessions[0]),
    html = c.teachingReportHtml(model);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(
    html,
    /<input|<textarea|<form|<script|<img|PRIVATE_|JSON|فایل متنی/,
  );
  for (const action of ["print", "teaching-report-excel"])
    assert.ok(html.includes('data-workspace-action="' + action + '"'));
  assert.doesNotMatch(html, /teaching-report-back|بازگشت به جلسه/);
  assert.match(html, /teaching-report-teacher/);
  assert.equal(model.lessons[0].teacher, "دبیر");
  assert.equal((html.match(/data-taught="true"/g) || []).length, 2);
  assert.equal((html.match(/data-taught="false"/g) || []).length, 1);
});

test("Excel contains every topic and complete note once, with strings never becoming formulas", async () => {
  const c = load(),
    source = data();
  source.sessions[0].teachingLog.note =
    '=HYPERLINK("https://example.invalid","full note")\nخط دوم';
  const model = c.buildTeachingReportModel(
      source,
      source.sessions[0],
      "2026-12-05T10:00:00Z",
    ),
    sheets = c.teachingReportSheets(model),
    blob = c.xlsxWorkbook(sheets),
    bytes = Buffer.from(await blob.arrayBuffer());
  assert.equal(sheets.length, 5);
  assert.equal(sheets[1].rows.length, 4);
  assert.equal(sheets[2].rows.length, 4);
  assert.equal(
    sheets[1].rows[3][sheets[1].rows[0].indexOf("یادداشت دبیر")],
    source.sessions[0].teachingLog.note,
  );
  assert.doesNotMatch(
    JSON.stringify(sheets),
    /PRIVATE_|student|attendance|score/,
  );
  assert.ok(bytes.includes(Buffer.from("inlineStr")));
  assert.ok(
    bytes.includes(
      Buffer.from("=HYPERLINK(&quot;https://example.invalid&quot;"),
    ),
  );
  assert.ok(!bytes.includes(Buffer.from("<f>")));
  assert.match(
    c.teachingReportFilename(model),
    /^Classyar-Teaching-.*1405-09-14\.xlsx$/,
  );
});

test("the default report covers all schools, classes and lessons without mixing student evidence", () => {
  const c = load(),
    source = data(),
    before = plain(source),
    model = c.buildTeachingReportModel(source);
  assert.equal(model.school, null);
  assert.equal(model.classroom, null);
  assert.equal(model.lesson, null);
  assert.deepEqual(plain(model.scope), {
    schoolId: "",
    classId: "",
    lessonId: "",
    from: "2026-09-23",
    to: "2027-09-22",
  });
  assert.deepEqual(plain(model.summary), {
    sessions: 6,
    topics: 3,
    done: 2,
    remaining: 1,
  });
  for (const [id, schoolName, className, lessonName] of [
    ["later", "مدرسه", "یازدهم شبکه", "توسعهٔ نرم‌افزار"],
    ["other_class", "مدرسه", "دوازدهم شبکه", "امنیت شبکه"],
    ["other_school", "مدرسهٔ دوم", "کلاس مدرسهٔ دوم", "دانش فنی"],
  ]) {
    const row = model.sessions.find((session) => session.id === id);
    assert.equal(row.schoolName, schoolName);
    assert.equal(row.className, className);
    assert.equal(row.lessonName, lessonName);
  }
  const order = model.sessions.map((session) =>
    [session.date, String(session.period).padStart(2, "0"), session.id].join(
      "|",
    ),
  );
  assert.deepEqual(plain(order), plain([...order].sort()));
  assert.doesNotMatch(
    JSON.stringify({
      model,
      html: c.teachingReportHtml(model),
      sheets: c.teachingReportSheets(model),
    }),
    /PRIVATE_STUDENT|PRIVATE_CODE|PRIVATE_SCORE|studentId|attendance|scores|roster/,
  );
  assert.deepEqual(source, before);
});

test("lesson summaries use stable identities even when different classes share a lesson name", () => {
  const c = load(),
    source = data();
  source.schools[0].classes[1].lessons[0].name =
    source.schools[0].classes[0].lessons[0].name;
  const before = plain(source),
    model = c.buildTeachingReportModel(source),
    groups = model.lessons;
  assert.equal(groups.length, 4);
  assert.equal(
    new Set(
      groups.map((row) => [row.schoolId, row.classId, row.lessonId].join("|")),
    ).size,
    4,
  );
  for (const key of ["sessions", "topics", "done", "remaining"])
    assert.equal(
      groups.reduce((sum, group) => sum + group[key], 0),
      model.summary[key],
    );
  const lesson = groups.find((row) => row.lessonId === "lesson"),
    other = groups.find((row) => row.lessonId === "other_class_lesson");
  assert.equal(lesson.lessonName, other.lessonName);
  assert.equal(lesson.sessions, 3);
  assert.equal(lesson.done, 2);
  assert.equal(other.sessions, 1);
  assert.equal(other.done, 0);
  assert.deepEqual(source, before);
});

test("lesson disclosures keep each school's class and ordered bells together exactly once", () => {
  const c = load(),
    source = data();
  source.schools[0].classes[1].lessons[0].name =
    source.schools[0].classes[0].lessons[0].name;
  const model = c.buildTeachingReportModel(source),
    html = c.teachingReportHtml(model),
    disclosures = html
      .split('<details class="teaching-report-lesson-group">')
      .slice(1),
    primary = model.lessons.find((lesson) => lesson.lessonId === "lesson");
  assert.deepEqual(plain(model.overview), {
    lessons: 4,
    classes: 3,
    sessions: 6,
  });
  assert.equal(disclosures.length, 4);
  assert.doesNotMatch(
    html,
    /teaching-report-summary|teaching-report-overview|جمع‌بندی درس‌ها|زنگ دارای گزارش/,
  );
  assert.deepEqual(
    plain(
      primary.days.flatMap((day) => day.entries.map((session) => session.id)),
    ),
    ["earlier", "note_only", "later"],
  );
  assert.deepEqual(
    plain(
      model.lessons
        .flatMap((lesson) =>
          lesson.days.flatMap((day) =>
            day.entries.map((session) => session.id),
          ),
        )
        .sort(),
    ),
    plain(model.sessions.map((session) => session.id).sort()),
  );
  for (const [index, content] of disclosures.entries()) {
    const group = model.lessons[index];
    assert.match(
      content,
      /^<summary>[\s\S]*?<\/summary><div class="teaching-report-lesson-body">/,
    );
    assert.ok(content.includes(esc(group.className)));
    assert.ok(content.includes(esc(group.schoolName)));
    assert.equal(
      (content.match(/class="teaching-report-table"/g) || []).length,
      group.days.length,
    );
    assert.equal(
      (content.match(/<tr data-period=/g) || []).length,
      group.days
        .flatMap((day) => day.entries)
        .reduce((sum, session) => sum + Math.max(session.topics.length, 1), 0),
    );
    for (const session of group.days.flatMap((day) => day.entries))
      if (session.note.trim())
        assert.equal(content.split(esc(session.note)).length - 1, 1);
    const days = [
      ...content.matchAll(
        /<details class="teaching-report-day" data-date="([^"]+)"( open)?>/g,
      ),
    ];
    assert.equal(days.length, group.days.length);
    assert.deepEqual(
      days.map((day) => ({ date: day[1], open: !!day[2] })),
      plain(
        group.days.map((day, dayIndex) => ({
          date: day.date,
          open: dayIndex === 0,
        })),
      ),
    );
  }
  assert.doesNotMatch(
    html,
    /<details class="teaching-report-lesson-group"[^>]*\sopen(?:[\s=>])/,
  );
});

test("each lesson groups its bells by calendar date in chronological order without moving notes or changing totals", () => {
  const c = load(),
    source = data(),
    before = plain(source),
    model = c.buildTeachingReportModel(source, source.sessions[0]),
    lesson = model.lessons[0],
    html = c.teachingReportHtml(model);
  assert.deepEqual(
    plain(
      lesson.days.map((day) => ({
        date: day.date,
        ids: day.entries.map((session) => session.id),
        periods: day.entries.map((session) => session.period),
      })),
    ),
    [
      { date: "2026-11-01", ids: ["earlier"], periods: [0] },
      { date: "2026-11-02", ids: ["note_only", "later"], periods: [0, 1] },
    ],
  );
  assert.equal(lesson.days[1].entries[0].note, "یادداشت بدون سرفصل");
  assert.equal(
    lesson.days[1].entries[1].note,
    source.sessions[0].teachingLog.note,
  );
  assert.equal(
    lesson.days.flatMap((day) => day.entries).length,
    model.summary.sessions,
  );
  assert.equal((html.match(/class="teaching-report-day"/g) || []).length, 2);
  assert.equal(
    (html.match(/class="teaching-report-day-body"/g) || []).length,
    2,
  );
  assert.match(
    html,
    /<details class="teaching-report-day" data-date="2026-11-01" open><summary class="teaching-report-day-heading">/,
  );
  assert.match(
    html,
    /<details class="teaching-report-day" data-date="2026-11-02"><summary class="teaching-report-day-heading">/,
  );
  assert.equal((html.match(/class="teaching-report-table"/g) || []).length, 2);
  assert.match(html, /<time datetime="2026-11-01"><span>یکشنبه<\/span>/);
  assert.match(html, /<time datetime="2026-11-02"><span>دوشنبه<\/span>/);
  assert.match(html, /<th scope="col">زنگ<\/th>/);
  assert.match(html, /<h6>زنگ دوم<\/h6>/);
  assert.deepEqual(
    [
      ...html.matchAll(
        /<table class="teaching-report-table"[\s\S]*?<\/table>/g,
      ),
    ].map((table) =>
      [
        ...table[0].matchAll(
          /<td class="teaching-report-index"><bdi>([^<]+)<\/bdi><\/td>/g,
        ),
      ].map((row) => row[1]),
    ),
    [["۱"], ["۱", "۲", "۳"]],
  );
  assert.deepEqual(plain(model.summary), {
    sessions: 3,
    topics: 3,
    done: 2,
    remaining: 1,
  });
  assert.equal(c.teachingReportSheets(model)[1].rows.length, 4);
  assert.deepEqual(source, before);
});

test("one daily table keeps all bells and topic states ordered, with complete labelled notes underneath", () => {
  const c = load(),
    source = data(),
    earlier = source.sessions.find((session) => session.id === "earlier");
  earlier.date = "2026-11-02";
  earlier.period = 11;
  earlier.teachingLog.note = "یادداشت زنگ دوازدهم\nخط دوم";
  const before = plain(source),
    model = c.buildTeachingReportModel(source, source.sessions[0]),
    html = c.teachingReportHtml(model),
    tables = [
      ...html.matchAll(
        /<table class="teaching-report-table"[\s\S]*?<\/table>/g,
      ),
    ],
    notes = [
      ...html.matchAll(
        /<section class="teaching-report-note" data-period="(\d+)">([\s\S]*?)<\/section>/g,
      ),
    ];
  assert.equal(model.lessons[0].days.length, 1);
  assert.doesNotMatch(
    html,
    /teaching-report-summary|teaching-report-overview|جمع‌بندی درس‌ها|زنگ دارای گزارش/,
  );
  assert.equal(tables.length, 1);
  assert.equal((html.match(/class="teaching-report-notes"/g) || []).length, 1);
  assert.match(
    html,
    /<span>یادداشت‌های روز<\/span><\/h5><section class="teaching-report-note"/,
  );
  assert.deepEqual(
    [...tables[0][0].matchAll(/<tr data-period="(\d+)"/g)].map((match) =>
      Number(match[1]),
    ),
    [0, 1, 1, 11],
  );
  assert.deepEqual(
    [...tables[0][0].matchAll(/<th scope="col">([^<]+)<\/th>/g)].map(
      (heading) => heading[1],
    ),
    ["ردیف", "زنگ", "سرفصل", "وضعیت"],
  );
  assert.deepEqual(
    [
      ...tables[0][0].matchAll(
        /<td class="teaching-report-index"><bdi>([^<]+)<\/bdi><\/td>/g,
      ),
    ].map((row) => row[1]),
    ["۱", "۲", "۳", "۴"],
  );
  assert.deepEqual(
    [
      ...tables[0][0].matchAll(
        /<td class="teaching-report-period" data-tone="(\d+)">([^<]+)<\/td>/g,
      ),
    ].map((row) => [Number(row[1]), row[2]]),
    [
      [0, "زنگ اول"],
      [1, "زنگ دوم"],
      [1, "زنگ دوم"],
      [11, "زنگ دوازدهم"],
    ],
  );
  assert.equal(
    (tables[0][0].match(/class="teaching-report-period"/g) || []).length,
    4,
  );
  assert.match(tables[0][0], /teaching-report-no-topic/);
  assert.equal((tables[0][0].match(/data-taught="true"/g) || []).length, 2);
  assert.equal((tables[0][0].match(/data-taught="false"/g) || []).length, 1);
  assert.doesNotMatch(
    tables[0][0],
    /rowspan|یادداشت بدون سرفصل|یادداشت زنگ دوازدهم/,
  );
  assert.deepEqual(
    notes.map((note) => Number(note[1])),
    [0, 1, 11],
  );
  assert.ok(html.indexOf("</table>", tables[0].index) < notes[0].index);
  notes.forEach((note, index) => {
    const session = model.lessons[0].days[0].entries[index];
    assert.ok(
      note[2].includes(
        "<h6>" + ["زنگ اول", "زنگ دوم", "زنگ دوازدهم"][index] + "</h6>",
      ),
    );
    assert.equal(note[2].split(esc(session.note)).length - 1, 1);
  });
  assert.deepEqual(plain(model.summary), {
    sessions: 3,
    topics: 3,
    done: 2,
    remaining: 1,
  });
  assert.deepEqual(source, before);
});

test("overview counts follow the selected evidence range without counting an unopened or blank log", () => {
  const c = load(),
    source = data(),
    scope = { schoolId: "school", classId: "class", lessonId: "lesson" },
    selected = c.buildTeachingReportModel(source, {
      ...scope,
      from: "2026-11-02",
      to: "2026-11-02",
    }),
    empty = c.buildTeachingReportModel(source, {
      ...scope,
      from: "2026-11-03",
      to: "2026-11-03",
    });
  assert.deepEqual(plain(selected.overview), {
    lessons: 1,
    classes: 1,
    sessions: 2,
  });
  assert.deepEqual(plain(empty.overview), {
    lessons: 0,
    classes: 0,
    sessions: 0,
  });
  assert.equal(empty.lessons.length, 0);
  assert.doesNotMatch(c.teachingReportHtml(empty), /<details/);
  const sheets = c.teachingReportSheets(selected);
  assert.deepEqual(
    plain(sheets[0].rows.find((row) => row[0] === "تعداد کلاس")),
    ["تعداد کلاس", 1],
  );
  assert.deepEqual(
    plain(sheets[0].rows.find((row) => row[0] === "تعداد درس")),
    ["تعداد درس", 1],
  );
});

for (const [scope, expected] of [
  [
    { schoolId: "school" },
    ["earlier", "other_class", "other_lesson", "note_only", "later"],
  ],
  [
    { schoolId: "school", classId: "class" },
    ["earlier", "other_lesson", "note_only", "later"],
  ],
  [{ schoolId: "other" }, ["other_school"]],
  [{ from: "2026-11-02", to: "2026-11-02" }, ["note_only", "later"]],
])
  test(`teaching scope ${JSON.stringify(scope)} returns only exact matching saved sessions`, () => {
    const c = load(),
      source = data(),
      before = plain(source),
      model = c.buildTeachingReportModel(source, scope);
    assert.deepEqual(
      plain(model.sessions.map((session) => session.id)),
      expected,
    );
    assert.deepEqual(source, before);
  });

for (const scope of [
  { schoolId: "missing" },
  { schoolId: "school", classId: "other_school_class" },
  { schoolId: "school", classId: "class", lessonId: "other_class_lesson" },
  { from: "not-a-date" },
  { from: "2026-11-31" },
  { from: "2026-11-03", to: "2026-11-01" },
  { from: "2026-09-22" },
  { to: "2027-09-23" },
])
  test(`invalid or forged teaching scope ${JSON.stringify(scope)} fails without mutating history`, () => {
    const c = load(),
      source = data(),
      before = plain(source);
    assert.throws(() => c.buildTeachingReportModel(source, scope));
    assert.deepEqual(source, before);
  });

test("an empty installation can render, print and export an honest empty teacher report", () => {
  const c = load(),
    source = data();
  source.schools = [];
  source.sessions = [];
  const model = c.buildTeachingReportModel(source);
  assert.equal(model.summary.sessions, 0);
  assert.equal(model.sessions.length, 0);
  assert.match(
    c.teachingReportHtml(model),
    /هنوز سرفصل یا یادداشت جلسه ثبت نشده/,
  );
  assert.equal(c.teachingReportSheets(model)[1].rows.length, 1);
  assert.equal(c.teachingReportSheets(model)[2].rows.length, 1);
  assert.doesNotMatch(c.teachingReportFilename(model), /undefined|null/);
});

test("the teacher Reports tab mounts all five filters without generating or changing stored data", () => {
  const f = live();
  const before = plain(f.c.db),
    html = f.c.renderTeachingReportTabHtml();
  for (const key of ["schoolId", "classId", "lessonId", "from", "to"])
    assert.ok(html.includes('data-teaching-report-filter="' + key + '"'));
  assert.match(html, /teaching-report-generate/);
  assert.match(html, /teachingReportOutput/);
  assert.doesNotMatch(html, /teaching-report-back|بازگشت به جلسه/);
  assert.equal(f.calls.snapshots.length, 0);
  assert.equal(f.panel, null);
  assert.deepEqual(f.c.db, before);
});

for (const [label, change] of [
  ["another term", (f) => (f.c.workspace.id = "another-term")],
  [
    "another academic year with copied lesson identities",
    (f) => (f.c.db.settings.academicYear = "1406-1407"),
  ],
  ["a replacement connection", (f) => (f.c.connection = {})],
  ["a restored installation", (f) => (f.c.installationToken = "restored")],
])
  test(`teaching filters reset after ${label} rather than carrying a stale scope into new data`, async () => {
    const f = live();
    for (const [key, value] of [
      ["schoolId", "school"],
      ["classId", "class"],
      ["lessonId", "lesson"],
      ["from", "2026-11-01"],
      ["to", "2026-11-02"],
    ])
      f.c.setTeachingReportFilter(key, value);
    change(f);
    const before = plain(f.c.db),
      html = f.mount();
    assert.doesNotMatch(
      html,
      /option value="(?:school|class|lesson)" selected|value="2026-11-0[12]"/,
    );
    assert.equal(await f.c.generateTeachingReport(f.launch), true);
    assert.deepEqual(f.c.db, before);
    assert.equal(f.calls.downloads.length, 0);
  });

test("teaching filters survive ordinary remounts and same-period revisions, including correctable date errors", () => {
  const f = live();
  f.c.setTeachingReportFilter("schoolId", "school");
  f.c.setTeachingReportFilter("from", "2026-11-03");
  f.c.setTeachingReportFilter("to", "2026-11-01");
  f.c.workspace.revision++;
  const html = f.mount();
  assert.match(html, /option value="school" selected/);
  assert.match(html, /value="2026-11-03"/);
  assert.match(html, /value="2026-11-01"/);
});

test("global lesson options identify the school when classes and lessons share the same names", () => {
  const f = live(),
    first = f.c.db.schools[0].classes[0],
    second = f.c.db.schools[1].classes[0];
  second.name = first.name;
  second.lessons[0].name = first.lessons[0].name;
  const before = plain(f.c.db),
    html = f.mount();
  assert.ok(html.includes("مدرسه · یازدهم شبکه · توسعهٔ نرم‌افزار"));
  assert.ok(html.includes("مدرسهٔ دوم · یازدهم شبکه · توسعهٔ نرم‌افزار"));
  f.c.setTeachingReportFilter("schoolId", "school");
  const scoped = f.c.renderTeachingReportTabHtml();
  assert.ok(scoped.includes("یازدهم شبکه · توسعهٔ نرم‌افزار"));
  assert.ok(!scoped.includes("مدرسه · یازدهم شبکه · توسعهٔ نرم‌افزار"));
  assert.deepEqual(f.c.db, before);
});

test("generation mounts a private durable snapshot on the Reports page with protected print and Excel", async () => {
  const f = live(),
    before = plain(f.c.db);
  assert.equal(await f.c.generateTeachingReport(f.launch), true);
  assert.equal(f.calls.snapshots.length, 1);
  assert.ok(f.panel?.isConnected);
  assert.match(f.output.innerHTML, /تدریس متغیر/);
  assert.doesNotMatch(
    f.output.innerHTML,
    /PRIVATE_STUDENT|PRIVATE_CODE|PRIVATE_SCORE|studentId|روستر/,
  );
  const print = f.button();
  assert.equal(await f.c.printTeachingReport(print), true);
  assert.equal(Object.isFrozen(f.calls.prints[0].context), true);
  assert.equal(await f.c.exportTeachingReportExcel(f.button()), true);
  assert.equal(f.calls.downloads.length, 1);
  assert.deepEqual(f.c.db, before);
});

test("generation uses durable teaching evidence instead of uncommitted in-memory edits", async () => {
  const f = live();
  f.c.snapshotData = data();
  f.c.db.sessions[0].teachingLog.note = "UNCOMMITTED_PRIVATE_NOTE";
  const before = plain(f.c.db);
  assert.equal(await f.c.generateTeachingReport(f.launch), true);
  assert.match(f.output.innerHTML, /کامل و بدون خلاصه‌سازی/);
  assert.doesNotMatch(f.output.innerHTML, /UNCOMMITTED_PRIVATE_NOTE/);
  assert.deepEqual(f.c.db, before);
});

test("changing parent filters clears child selection and stale exports without changing saved evidence", async () => {
  const f = live(),
    before = plain(f.c.db);
  f.c.setTeachingReportFilter("schoolId", "school");
  f.c.setTeachingReportFilter("classId", "class");
  f.c.setTeachingReportFilter("lessonId", "lesson");
  assert.equal(await f.c.generateTeachingReport(f.launch), true);
  assert.match(f.output.innerHTML, /تدریس متغیر/);
  assert.doesNotMatch(f.output.innerHTML, /PRIVATE_OTHER_/);
  const oldExport = f.button();
  f.c.setTeachingReportFilter("classId", "other");
  assert.equal(f.panel, null);
  await assert.rejects(f.c.exportTeachingReportExcel(oldExport));
  assert.equal(await f.c.generateTeachingReport(f.launch), true);
  assert.match(f.output.innerHTML, /PRIVATE_OTHER_CLASS/);
  assert.doesNotMatch(f.output.innerHTML, /تدریس متغیر|PRIVATE_OTHER_SCHOOL/);
  f.c.setTeachingReportFilter("schoolId", "other");
  assert.equal(await f.c.generateTeachingReport(f.launch), true);
  assert.match(f.output.innerHTML, /PRIVATE_OTHER_SCHOOL/);
  assert.doesNotMatch(f.output.innerHTML, /PRIVATE_OTHER_CLASS|تدریس متغیر/);
  assert.deepEqual(f.c.db, before);
  assert.equal(f.calls.downloads.length, 0);
});

test("a forged child filter leaves the current report and filters untouched", async () => {
  const f = live();
  f.c.setTeachingReportFilter("schoolId", "school");
  f.c.setTeachingReportFilter("classId", "class");
  assert.equal(await f.c.generateTeachingReport(f.launch), true);
  const panel = f.panel,
    html = f.output.innerHTML,
    mounts = f.calls.mounts.length;
  assert.throws(() =>
    f.c.setTeachingReportFilter("lessonId", "other_class_lesson"),
  );
  assert.equal(f.panel, panel);
  assert.equal(f.output.innerHTML, html);
  assert.equal(f.calls.mounts.length, mounts);
  assert.equal(await f.c.exportTeachingReportExcel(f.button()), true);
});

test("invalid date filters retain correctable input and show an inline error, never a partial report", async () => {
  const f = live();
  f.c.setTeachingReportFilter("from", "2026-11-03");
  f.c.setTeachingReportFilter("to", "2026-11-01");
  assert.equal(await f.c.generateTeachingReport(f.launch), false);
  assert.equal(f.panel, null);
  assert.equal(f.error.hidden, false);
  assert.ok(f.error.textContent);
  f.c.setTeachingReportFilter("to", "2026-11-03");
  assert.equal(await f.c.generateTeachingReport(f.launch), true);
  assert.ok(f.panel);
  assert.doesNotMatch(f.output.innerHTML, /تدریس متغیر|PRIVATE_OTHER_/);
});

test("a failed durable snapshot displays a retryable inline error without producing a report", async () => {
  const f = live();
  f.c.snapshotError = Error("Injected snapshot failure");
  assert.equal(await f.c.generateTeachingReport(f.launch), false);
  assert.equal(f.panel, null);
  assert.match(f.error.textContent, /Injected snapshot failure/);
  assert.equal(f.error.hidden, false);
  assert.equal(f.launch.disabled, false);
  f.c.snapshotError = null;
  assert.equal(await f.c.generateTeachingReport(f.launch), true);
  assert.ok(f.panel);
});

for (const [label, change] of [
  [
    "filter change",
    (f) => {
      f.c.setTeachingReportFilter("schoolId", "school");
    },
  ],
  [
    "page navigation",
    (f) => {
      f.c.state.view = "schools";
    },
  ],
  [
    "another Reports tab",
    (f) => {
      f.c.state.reportTab = "karnameh";
    },
  ],
  [
    "connection replacement",
    (f) => {
      f.c.connection = {};
    },
  ],
  [
    "installation replacement",
    (f) => {
      f.c.installationToken = "new";
    },
  ],
  [
    "controls replacement",
    (f) => {
      f.controls.isConnected = false;
    },
  ],
  [
    "revision change",
    (f) => {
      f.c.workspace.revision++;
    },
  ],
  [
    "output replacement",
    (f) => {
      f.mount();
    },
  ],
  [
    "readability loss",
    (f) => {
      f.c.blocked = true;
    },
  ],
])
  test(
    "a pending teaching report cannot replace another screen after " + label,
    async () => {
      const f = live(),
        pending = gate();
      f.c.snapshotGate = pending;
      const button = f.launch,
        launch = f.c.generateTeachingReport(button);
      change(f);
      pending.resolve();
      assert.equal(await launch, false);
      assert.equal(f.panel, null);
      assert.equal(f.calls.downloads.length, 0);
      assert.equal(button.disabled, false);
    },
  );

for (const action of ["exportTeachingReportExcel", "printTeachingReport"])
  for (const [label, change] of [
    [
      "revision",
      (f) => {
        f.c.workspace.revision++;
      },
    ],
    [
      "workspace",
      (f) => {
        f.c.workspace.id = "second";
      },
    ],
    [
      "connection",
      (f) => {
        f.c.connection = {};
      },
    ],
    [
      "installation",
      (f) => {
        f.c.installationToken = "new";
      },
    ],
    [
      "page navigation",
      (f) => {
        f.c.state.view = "schools";
      },
    ],
    [
      "Reports tab navigation",
      (f) => {
        f.c.state.reportTab = "karnameh";
      },
    ],
    [
      "changed report filters",
      (f) => {
        f.c.setTeachingReportFilter("schoolId", "school");
      },
    ],
    [
      "replaced report output",
      (f) => {
        f.mount();
      },
    ],
    [
      "detached report",
      (f) => {
        f.panel.isConnected = false;
      },
    ],
  ])
    test(
      action + " rejects stale " + label + " before producing output",
      async () => {
        const f = live();
        await f.c.generateTeachingReport(f.launch);
        const button = f.button();
        change(f);
        await assert.rejects(f.c[action](button));
        assert.equal(f.calls.downloads.length, 0);
        assert.equal(f.calls.prints.length, 0);
      },
    );

test("an async export cannot download after its snapshot becomes stale and always releases its lock", async () => {
  const f = live();
  await f.c.generateTeachingReport(f.launch);
  const pending = gate(),
    button = f.button();
  f.c.assertionGate = pending;
  const first = f.c.exportTeachingReportExcel(button);
  assert.equal(button.disabled, true);
  assert.equal(await f.c.exportTeachingReportExcel(f.button()), false);
  f.c.workspace.revision++;
  pending.resolve();
  await assert.rejects(first, /stale workspace/);
  assert.equal(button.disabled, false);
  assert.equal(f.calls.downloads.length, 0);
});

for (const [label, change] of [
  ["filter change", (f) => f.c.setTeachingReportFilter("schoolId", "school")],
  ["connection replacement", (f) => (f.c.connection = {})],
  ["installation replacement", (f) => (f.c.installationToken = "new")],
  ["report replacement", (f) => f.mount()],
])
  test(`an async export rejects ${label} after durable validation without downloading`, async () => {
    const f = live();
    await f.c.generateTeachingReport(f.launch);
    const pending = gate(),
      button = f.button();
    f.c.assertionGate = pending;
    const result = f.c.exportTeachingReportExcel(button);
    change(f);
    pending.resolve();
    await assert.rejects(result);
    assert.equal(button.disabled, false);
    assert.equal(f.calls.downloads.length, 0);
  });

test("the print callback revalidates the page after asynchronous print preparation", async () => {
  const f = live();
  await f.c.generateTeachingReport(f.launch);
  const pending = gate(),
    button = f.button();
  f.c.printGate = pending;
  const result = f.c.printTeachingReport(button);
  f.c.setTeachingReportFilter("schoolId", "school");
  pending.resolve();
  await assert.rejects(result);
  assert.equal(f.calls.prints.length, 0);
});
