// Private teaching evidence never enters student grades or deputy reports.
const teachingReportViews = new WeakMap();
let teachingReportGeneration = 0;
let teachingReportFilters = {
  schoolId: "",
  classId: "",
  lessonId: "",
  from: "",
  to: "",
};

function teachingReportDirectory(source, scope = {}) {
  const schools = source.schools.filter(
      (s) => !scope.schoolId || s.id === scope.schoolId,
    ),
    classes = schools.flatMap((school) =>
      school.classes.map((classroom) => ({ school, classroom })),
    ),
    selected = classes.filter(
      ({ classroom }) => !scope.classId || classroom.id === scope.classId,
    ),
    lessons = selected.flatMap(({ school, classroom }) =>
      (classroom.lessons || []).map((lesson) => ({
        school,
        classroom,
        lesson,
      })),
    ),
    matched = lessons.filter(
      ({ lesson }) => !scope.lessonId || lesson.id === scope.lessonId,
    );
  if (
    (scope.schoolId && !schools.length) ||
    (scope.classId && !selected.length) ||
    (scope.lessonId && !matched.length)
  )
    throw Error("مدرسه، کلاس یا درس انتخاب‌شده دیگر در این محدوده نیست.");
  return { schools, classes, selected, lessons, matched };
}

function buildTeachingReportModel(
  source,
  selection = {},
  generatedAt = new Date().toISOString(),
) {
  const range = EduAcademicYear.range(source.settings.academicYear),
    scope = {
      schoolId: selection.schoolId || "",
      classId: selection.classId || "",
      lessonId: selection.lessonId || "",
      from: selection.from || range.start,
      to: selection.to || range.end,
    };
  if (
    !EduAcademicYear.validDate(scope.from) ||
    !EduAcademicYear.validDate(scope.to) ||
    scope.from > scope.to ||
    scope.from < range.start ||
    scope.to > range.end
  )
    throw Error(
      "بازهٔ تاریخ باید معتبر و در محدودهٔ سال تحصیلی باشد؛ تاریخ شروع بعد از پایان نباشد.",
    );
  const directory = teachingReportDirectory(source, scope),
    identity = (row) => [row.schoolId, row.classId, row.lessonId].join("|"),
    lookup = new Map(
      directory.matched.map(({ school, classroom, lesson }) => [
        [school.id, classroom.id, lesson.id].join("|"),
        { school, classroom, lesson },
      ]),
    ),
    sessions = source.sessions
      .filter(
        (session) =>
          lookup.has(identity(session)) &&
          EduAcademicYear.validDate(session.date) &&
          session.date >= scope.from &&
          session.date <= scope.to,
      )
      .map((session) => {
        const { school, classroom, lesson } = lookup.get(identity(session));
        return {
          id: session.id,
          date: session.date,
          period: session.period,
          schoolId: school.id,
          schoolName: school.name,
          classId: classroom.id,
          className: classroom.name,
          lessonId: lesson.id,
          lessonName: lesson.name,
          teacher: lesson.teacher || "",
          ...EduTeachingLog.read(session),
        };
      })
      .filter((session) => session.topics.length || session.note.trim())
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          a.period - b.period ||
          a.id.localeCompare(b.id),
      ),
    summarize = (rows) => {
      const topics = rows.reduce((sum, row) => sum + row.topics.length, 0),
        done = rows.reduce(
          (sum, row) => sum + row.topics.filter((topic) => topic.done).length,
          0,
        );
      return { sessions: rows.length, topics, done, remaining: topics - done };
    },
    grouped = new Map();
  for (const session of sessions) {
    const key = identity(session);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(session);
  }
  return {
    generatedAt,
    academicYear: source.settings.academicYear,
    academicTerm: source.settings.academicTerm,
    scope,
    school: scope.schoolId
      ? { id: directory.schools[0].id, name: directory.schools[0].name }
      : null,
    classroom: scope.classId
      ? {
          id: directory.selected[0].classroom.id,
          name: directory.selected[0].classroom.name,
        }
      : null,
    lesson: scope.lessonId
      ? {
          id: directory.matched[0].lesson.id,
          name: directory.matched[0].lesson.name,
          teacher: directory.matched[0].lesson.teacher || "",
        }
      : null,
    summary: summarize(sessions),
    sessions,
    lessons: [...grouped.values()].map((rows) => ({
      schoolId: rows[0].schoolId,
      schoolName: rows[0].schoolName,
      classId: rows[0].classId,
      className: rows[0].className,
      lessonId: rows[0].lessonId,
      lessonName: rows[0].lessonName,
      teacher: rows[0].teacher,
      ...summarize(rows),
    })),
  };
}

function teachingReportNumber(value) {
  return Number(value).toLocaleString("fa-IR");
}

function teachingReportHtml(model) {
  const n = teachingReportNumber;
  let html =
    '<article class="teaching-report report-document" aria-label="عملکرد دبیر"><header class="teaching-report-heading"><h3>عملکرد دبیر</h3><p><span>' +
    esc(model.school?.name || "همهٔ مدارس") +
    "</span><span>" +
    esc(model.classroom?.name || "همهٔ کلاس‌ها") +
    "</span><span>" +
    esc(model.lesson?.name || "همهٔ درس‌ها") +
    "</span></p><p><span>سال تحصیلی <bdi>" +
    esc(model.academicYear) +
    "</bdi></span><strong>ترم " +
    esc(model.academicTerm) +
    "</strong><span>از " +
    esc(faDate(model.scope.from)) +
    " تا " +
    esc(faDate(model.scope.to)) +
    '</span></p></header><div class="teaching-report-actions no-print"><button type="button" data-workspace-action="print">' +
    EduIcons.html("print") +
    '<span>چاپ / PDF</span></button><button type="button" class="ghost" data-workspace-action="teaching-report-excel">' +
    EduIcons.html("download") +
    '<span>دریافت اکسل</span></button></div><dl class="teaching-report-summary">';
  for (const [label, value] of [
    ["جلسه", model.summary.sessions],
    ["سرفصل", model.summary.topics],
    ["تدریس‌شده", model.summary.done],
    ["باقی‌مانده", model.summary.remaining],
  ])
    html += "<div><dt>" + label + "</dt><dd>" + n(value) + "</dd></div>";
  html += "</dl>";
  if (!model.sessions.length)
    html +=
      '<p class="teaching-report-empty" role="status">در این محدوده هنوز سرفصل یا یادداشت جلسه ثبت نشده است.</p>';
  if (model.lessons.length) {
    html +=
      '<section class="teaching-report-overview"><h4>جمع‌بندی درس‌ها</h4><table class="teaching-report-lessons" data-mobile-layout="compact"><colgroup><col class="teaching-report-lesson-col"><col><col><col></colgroup><thead><tr><th scope="col">درس و کلاس</th><th scope="col">جلسه</th><th scope="col">تدریس‌شده</th><th scope="col">باقی‌مانده</th></tr></thead><tbody>';
    for (const lesson of model.lessons)
      html +=
        '<tr><th scope="row"><strong dir="auto">' +
        esc(lesson.lessonName) +
        "</strong><small>" +
        esc(lesson.schoolName) +
        " · " +
        esc(lesson.className) +
        "</small></th><td>" +
        n(lesson.sessions) +
        "</td><td>" +
        n(lesson.done) +
        "</td><td>" +
        n(lesson.remaining) +
        "</td></tr>";
    html += "</tbody></table></section>";
  }
  for (const session of model.sessions) {
    html +=
      '<section class="teaching-report-session"><header><h4><time datetime="' +
      esc(session.date) +
      '">' +
      esc(faDate(session.date)) +
      "</time><span>زنگ " +
      n(session.period + 1) +
      "</span></h4><p>" +
      esc(session.className) +
      " · " +
      esc(session.lessonName) +
      (session.teacher ? " · دبیر: " + esc(session.teacher) : "") +
      "</p><small>" +
      esc(session.schoolName) +
      "</small></header>";
    if (session.topics.length) {
      html +=
        '<table class="teaching-report-table" data-mobile-layout="compact"><caption class="sr-only">سرفصل‌های جلسهٔ ' +
        esc(faDate(session.date)) +
        "، زنگ " +
        n(session.period + 1) +
        '</caption><colgroup><col class="teaching-report-index-col"><col><col class="teaching-report-status-col"></colgroup><thead><tr><th scope="col">ردیف</th><th scope="col">سرفصل</th><th scope="col">وضعیت</th></tr></thead><tbody>';
      session.topics.forEach((topic, index) => {
        html +=
          "<tr><td>" +
          n(index + 1) +
          '</td><th scope="row" dir="auto">' +
          esc(topic.title) +
          '</th><td><span class="teaching-report-topic-state" data-taught="' +
          String(topic.done) +
          '">' +
          (topic.done ? "تدریس‌شده" : "باقی‌مانده") +
          "</span></td></tr>";
      });
      html += "</tbody></table>";
    }
    if (session.note.trim())
      html +=
        '<div class="teaching-report-note"><h5>یادداشت دبیر</h5><p dir="auto">' +
        esc(session.note) +
        "</p></div>";
    html += "</section>";
  }
  return html + "</article>";
}

function teachingReportSheets(model) {
  const context = (row) => [
    faDate(row.date),
    row.period + 1,
    row.schoolName,
    row.className,
    row.lessonName,
    row.teacher,
  ];
  return [
    {
      name: "مشخصات",
      widths: [26, 70],
      rows: [
        ["موضوع", "مقدار"],
        ["گزارش", "عملکرد دبیر"],
        ["مدرسه", model.school?.name || "همهٔ مدارس"],
        ["کلاس", model.classroom?.name || "همهٔ کلاس‌ها"],
        ["درس", model.lesson?.name || "همهٔ درس‌ها"],
        ["سال تحصیلی", model.academicYear],
        ["ترم", model.academicTerm],
        ["از تاریخ", faDate(model.scope.from)],
        ["تا تاریخ", faDate(model.scope.to)],
        ["جلسهٔ دارای ثبت", model.summary.sessions],
        ["سرفصل ثبت‌شده", model.summary.topics],
        ["تدریس‌شده", model.summary.done],
        ["باقی‌مانده", model.summary.remaining],
      ],
    },
    {
      name: "جلسات",
      widths: [18, 10, 26, 26, 32, 24, 14, 16, 16, 90],
      rows: [
        [
          "تاریخ",
          "زنگ",
          "مدرسه",
          "کلاس",
          "درس",
          "دبیر",
          "سرفصل",
          "تدریس‌شده",
          "باقی‌مانده",
          "یادداشت دبیر",
        ],
        ...model.sessions.map((session) => {
          const done = session.topics.filter((topic) => topic.done).length;
          return [
            ...context(session),
            session.topics.length,
            done,
            session.topics.length - done,
            session.note,
          ];
        }),
      ],
    },
    {
      name: "سرفصل‌ها",
      widths: [18, 10, 26, 26, 32, 24, 10, 90, 18],
      rows: [
        [
          "تاریخ",
          "زنگ",
          "مدرسه",
          "کلاس",
          "درس",
          "دبیر",
          "ردیف",
          "سرفصل",
          "وضعیت",
        ],
        ...model.sessions.flatMap((session) =>
          session.topics.map((topic, index) => [
            ...context(session),
            index + 1,
            topic.title,
            topic.done ? "تدریس‌شده" : "باقی‌مانده",
          ]),
        ),
      ],
    },
  ];
}

function renderTeachingReportTabHtml() {
  // Every mount invalidates old DOM leases, even when navigating away and back.
  ++teachingReportGeneration;
  let directory;
  try {
    directory = teachingReportDirectory(db, teachingReportFilters);
  } catch {
    teachingReportFilters = {
      schoolId: "",
      classId: "",
      lessonId: "",
      from: "",
      to: "",
    };
    directory = teachingReportDirectory(db, teachingReportFilters);
  }
  const f = teachingReportFilters,
    options = (rows, selected) =>
      rows
        .map(
          ([value, name]) =>
            '<option value="' +
            esc(value) +
            '"' +
            (value === selected ? " selected" : "") +
            ">" +
            esc(name) +
            "</option>",
        )
        .join(""),
    select = (key, label, all, rows) =>
      "<label><span>" +
      label +
      '</span><select data-teaching-report-filter="' +
      key +
      '"><option value="">' +
      all +
      "</option>" +
      options(rows, f[key]) +
      "</select></label>",
    range = EduAcademicYear.range(db.settings.academicYear);
  return (
    '<section class="teaching-report-page"><section class="teaching-report-controls no-print"><h3>عملکرد دبیر</h3><div class="teaching-report-filter-grid">' +
    select(
      "schoolId",
      "مدرسه",
      "همهٔ مدارس",
      db.schools.map((school) => [school.id, school.name]),
    ) +
    select(
      "classId",
      "کلاس",
      "همهٔ کلاس‌ها",
      directory.classes.map(({ school, classroom }) => [
        classroom.id,
        (f.schoolId ? "" : school.name + " · ") + classroom.name,
      ]),
    ) +
    select(
      "lessonId",
      "درس",
      "همهٔ درس‌ها",
      directory.lessons.map(({ classroom, lesson }) => [
        lesson.id,
        (f.classId ? "" : classroom.name + " · ") + lesson.name,
      ]),
    ) +
    [
      ["from", "از تاریخ"],
      ["to", "تا تاریخ"],
    ]
      .map(
        ([key, label]) =>
          "<label><span>" +
          label +
          '</span><input type="date" aria-label="' +
          label +
          '" data-teaching-report-filter="' +
          key +
          '" value="' +
          esc(f[key]) +
          '" min="' +
          range.start +
          '" max="' +
          range.end +
          '"></label>',
      )
      .join("") +
    '</div><div class="teaching-report-filter-actions"><span>سال تحصیلی <bdi>' +
    esc(db.settings.academicYear) +
    "</bdi> · ترم " +
    esc(db.settings.academicTerm) +
    '</span><button type="button" data-workspace-action="teaching-report-generate">' +
    EduIcons.html("report") +
    '<span>نمایش گزارش</span></button></div><p id="teachingReportError" data-teaching-report-error role="alert" hidden></p></section>' +
    '<div id="teachingReportOutput" aria-live="polite"><p class="teaching-report-empty">محدوده را انتخاب کنید و «نمایش گزارش» را بزنید.</p></div></section>'
  );
}

function setTeachingReportFilter(key, value) {
  assertWorkspaceReadable();
  if (
    state.view !== "reports" ||
    state.reportTab !== "teaching" ||
    !Object.hasOwn(teachingReportFilters, key) ||
    typeof value !== "string"
  )
    throw Error("صفحه یا فیلتر گزارش تغییر کرده است.");
  const next = { ...teachingReportFilters, [key]: value };
  if (key === "schoolId") {
    next.classId = "";
    next.lessonId = "";
  }
  if (key === "classId") next.lessonId = "";
  // Validate hierarchy before replacing filters or an already valid report.
  teachingReportDirectory(db, next);
  teachingReportFilters = next;
  ++teachingReportGeneration;
  render();
}

function teachingReportNavigation() {
  return JSON.stringify({
    view: state.view,
    reportTab: state.reportTab,
    schoolId: state.schoolId,
    classId: state.classId,
    lessonId: state.lessonId,
    filters: teachingReportFilters,
  });
}

async function generateTeachingReport(button) {
  const controls = button?.closest(".teaching-report-controls"),
    output = document.getElementById("teachingReportOutput"),
    errorBox = document.getElementById("teachingReportError"),
    generation = ++teachingReportGeneration,
    sourceConnection = connection,
    installation = installationToken,
    origin = workspace?.id,
    navigation = teachingReportNavigation(),
    selection = { ...teachingReportFilters };
  const ensureCurrent = () => {
    assertWorkspaceReadable();
    if (
      state.view !== "reports" ||
      state.reportTab !== "teaching" ||
      generation !== teachingReportGeneration ||
      !button?.isConnected ||
      !controls?.isConnected ||
      !controls.contains(button) ||
      !output?.isConnected ||
      document.querySelector(".teaching-report-controls") !== controls ||
      document.getElementById("teachingReportOutput") !== output ||
      connection !== sourceConnection ||
      installationToken !== installation ||
      workspace.id !== origin ||
      teachingReportNavigation() !== navigation
    )
      throw Error(
        "صفحه یا محدودهٔ گزارش تغییر کرده است؛ گزارش را دوباره تهیه کنید.",
      );
  };
  let locked = false;
  try {
    ensureCurrent();
    if (errorBox) {
      errorBox.textContent = "";
      errorBox.hidden = true;
    }
    output.innerHTML = "";
    setControlLock(button, "teaching-report-generate", true);
    locked = true;
    const snapshot = await prepareReportSnapshot();
    ensureCurrent();
    const model = buildTeachingReportModel(snapshot.data, selection);
    await assertReportSnapshot(snapshot.context);
    ensureCurrent();
    output.innerHTML = teachingReportHtml(model);
    const panel = output.querySelector(".teaching-report");
    if (!panel) throw Error("نمایش گزارش انجام نشد.");
    teachingReportViews.set(panel, {
      panel,
      context: Object.freeze({ ...snapshot.context }),
      connection: sourceConnection,
      installation,
      navigation,
      generation,
      model,
      exporting: false,
    });
    return true;
  } catch (error) {
    if (
      generation === teachingReportGeneration &&
      output?.isConnected &&
      document.getElementById("teachingReportOutput") === output
    ) {
      output.innerHTML = "";
      if (errorBox) {
        errorBox.textContent = error.message || String(error);
        errorBox.hidden = false;
      }
    }
    return false;
  } finally {
    if (locked) setControlLock(button, "teaching-report-generate", false);
  }
}

function currentTeachingReport(button) {
  assertWorkspaceReadable();
  const panel = button?.closest(".teaching-report"),
    report = panel && teachingReportViews.get(panel);
  if (
    !report ||
    state.view !== "reports" ||
    state.reportTab !== "teaching" ||
    !panel.isConnected ||
    !button.isConnected ||
    !panel.contains(button) ||
    document.querySelector("#teachingReportOutput .teaching-report") !==
      panel ||
    report.generation !== teachingReportGeneration ||
    connection !== report.connection ||
    installationToken !== report.installation ||
    teachingReportNavigation() !== report.navigation
  )
    throw Error(
      "صفحه یا محدودهٔ گزارش تغییر کرده است؛ گزارش را دوباره تهیه کنید.",
    );
  assertWorkspaceContext(report.context);
  return report;
}

function teachingReportFilename(model) {
  const safe = (value) =>
      Array.from(String(value), (c) =>
        c.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(c) ? "-" : c,
      )
        .join("")
        .slice(0, 60)
        .replace(/[. ]+$/g, ""),
    stamp = new Intl.DateTimeFormat("fa-IR-u-nu-latn", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      timeZone: "Asia/Tehran",
    })
      .format(new Date(model.generatedAt))
      .replace(/\//g, "-");
  return (
    "Classyar-Teaching-" +
    safe(model.classroom?.name || "All") +
    "-" +
    safe(model.lesson?.name || "Lessons") +
    "-" +
    stamp +
    ".xlsx"
  );
}

async function exportTeachingReportExcel(button) {
  const report = currentTeachingReport(button);
  if (report.exporting) return false;
  report.exporting = true;
  setControlLock(button, "teaching-report-export", true);
  try {
    await assertReportSnapshot(report.context);
    if (currentTeachingReport(button) !== report)
      throw Error("گزارش تغییر کرده است؛ فایل را دوباره آماده کنید.");
    const blob = EduPeriodicReports.createWorkbook(
      teachingReportSheets(report.model),
    );
    currentTeachingReport(button);
    downloadLocalFile(blob, teachingReportFilename(report.model));
    return true;
  } finally {
    report.exporting = false;
    setControlLock(button, "teaching-report-export", false);
  }
}

async function printTeachingReport(button) {
  const report = currentTeachingReport(button);
  return printReport(button, {
    context: report.context,
    validate: () => currentTeachingReport(button) === report,
  });
}
