// Private teaching evidence never enters student grades or deputy reports.
const teachingReportViews = new WeakMap();
let teachingReportGeneration = 0;
let teachingReportFilterContext = null;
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
    scopedSessions = source.sessions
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
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          a.period - b.period ||
          a.id.localeCompare(b.id),
      ),
    sessions = scopedSessions.filter(
      (session) => session.topics.length || session.note.trim(),
    ),
    coverageGroups = new Map(),
    coverage = {
      total: scopedSessions.length,
      recorded: sessions.length,
      missing: scopedSessions.length - sessions.length,
      lessons: [],
    },
    summarize = (rows) => {
      const topics = rows.reduce((sum, row) => sum + row.topics.length, 0),
        done = rows.reduce(
          (sum, row) => sum + row.topics.filter((topic) => topic.done).length,
          0,
        );
      return { sessions: rows.length, topics, done, remaining: topics - done };
    },
    grouped = new Map();
  for (const session of scopedSessions) {
    const key = identity(session);
    if (!coverageGroups.has(key))
      coverageGroups.set(key, {
        schoolId: session.schoolId,
        schoolName: session.schoolName,
        classId: session.classId,
        className: session.className,
        lessonId: session.lessonId,
        lessonName: session.lessonName,
        teacher: session.teacher,
        total: 0,
        recorded: 0,
        missing: 0,
      });
    const group = coverageGroups.get(key);
    group.total++;
    if (session.topics.length || session.note.trim()) group.recorded++;
    else group.missing++;
  }
  coverage.lessons = [...coverageGroups.values()];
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
    coverage,
    overview: {
      lessons: grouped.size,
      classes: new Set(
        sessions.map((session) =>
          [session.schoolId, session.classId].join("|"),
        ),
      ).size,
      sessions: sessions.length,
    },
    sessions,
    lessons: [...grouped.values()].map((rows) => {
      const days = new Map();
      for (const session of rows) {
        if (!days.has(session.date)) days.set(session.date, []);
        days.get(session.date).push(session);
      }
      return {
        schoolId: rows[0].schoolId,
        schoolName: rows[0].schoolName,
        classId: rows[0].classId,
        className: rows[0].className,
        lessonId: rows[0].lessonId,
        lessonName: rows[0].lessonName,
        teacher: rows[0].teacher,
        coverage: coverageGroups.get(identity(rows[0])),
        ...summarize(rows),
        days: [...days].map(([date, entries]) => ({ date, entries })),
      };
    }),
  };
}

function teachingReportNumber(value) {
  return Number(value).toLocaleString("fa-IR");
}

function teachingReportHtml(model) {
  const n = teachingReportNumber,
    periodNames = [
      "اول",
      "دوم",
      "سوم",
      "چهارم",
      "پنجم",
      "ششم",
      "هفتم",
      "هشتم",
      "نهم",
      "دهم",
      "یازدهم",
      "دوازدهم",
    ],
    periodLabel = (period) => "زنگ " + (periodNames[period] || n(period + 1));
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
    "<span>دریافت اکسل</span></button></div>";
  html +=
    '<dl class="teaching-report-coverage" aria-label="پوشش ثبت گزارش تدریس">' +
    [
      ["recorded", "با گزارش تدریس"],
      ["missing", "بدون گزارش تدریس"],
    ]
      .map(
        ([key, title]) =>
          '<div data-teaching-coverage="' +
          key +
          '"><dt>' +
          title +
          "</dt><dd>" +
          n(model.coverage[key]) +
          "</dd></div>",
      )
      .join("") +
    '</dl><p class="teaching-report-coverage-note">از ' +
    n(model.coverage.total) +
    " جلسهٔ ثبت‌شده؛ بدون گزارش تدریس به معنی تشکیل‌نشدن جلسه نیست.</p>";
  const missingLessons = model.coverage.lessons.filter(
    (lesson) => lesson.missing,
  );
  if (missingLessons.length)
    html +=
      '<div class="teaching-report-missing">' +
      missingLessons
        .map(
          (lesson) =>
            "<p><bdi>" +
            esc(lesson.lessonName) +
            "</bdi> · <bdi>" +
            esc(lesson.schoolName) +
            " / " +
            esc(lesson.className) +
            "</bdi><strong>" +
            n(lesson.missing) +
            " جلسه بدون گزارش تدریس</strong></p>",
        )
        .join("") +
      "</div>";
  if (!model.sessions.length)
    html +=
      '<p class="teaching-report-empty" role="status">در این محدوده هنوز سرفصل یا یادداشت جلسه ثبت نشده است.</p>';
  for (const lesson of model.lessons) {
    html +=
      '<details class="teaching-report-lesson-group"><summary><span class="teaching-report-lesson-title"><strong dir="auto">' +
      esc(lesson.lessonName) +
      "</strong><small>" +
      esc(lesson.schoolName) +
      " · " +
      esc(lesson.className) +
      '</small></span><span class="teaching-report-lesson-count">' +
      n(lesson.sessions) +
      ' زنگ</span><span class="teaching-report-lesson-chevron" aria-hidden="true">' +
      EduIcons.html("chevron-left") +
      '</span></summary><div class="teaching-report-lesson-body">' +
      '<p class="teaching-report-teacher">دبیر: <bdi>' +
      esc(lesson.teacher || "ثبت نشده") +
      "</bdi></p>" +
      '<dl class="teaching-report-lesson-summary">' +
      [
        [lesson.coverage.recorded, "با گزارش"],
        [lesson.coverage.missing, "بدون گزارش"],
        [lesson.done, "تدریس‌شده"],
        [lesson.remaining, "ناتمام"],
      ]
        .map(
          ([value, label]) =>
            "<div><dt>" + label + "</dt><dd>" + n(value) + "</dd></div>",
        )
        .join("") +
      "</dl>";
    const pending = lesson.days.flatMap((day) =>
      day.entries.flatMap((session) =>
        session.topics
          .filter((topic) => !topic.done)
          .map((topic) => ({
            title: topic.title,
            date: session.date,
            period: session.period,
          })),
      ),
    );
    if (pending.length)
      html +=
        '<details class="teaching-report-pending"><summary>سرفصل‌های ناتمام <span>' +
        n(pending.length) +
        '</span></summary><div class="teaching-report-pending-body"><ol>' +
        pending
          .map(
            (topic) =>
              '<li><span dir="auto">' +
              esc(topic.title) +
              "</span><small>" +
              esc(faDate(topic.date)) +
              " · " +
              periodLabel(topic.period) +
              "</small></li>",
          )
          .join("") +
        "</ol></div></details>";
    for (const [dayIndex, day] of lesson.days.entries()) {
      html +=
        '<details class="teaching-report-day" data-date="' +
        esc(day.date) +
        '"' +
        (dayIndex === 0 ? " open" : "") +
        '><summary class="teaching-report-day-heading"><h4><time datetime="' +
        esc(day.date) +
        '"><span>' +
        esc(
          new Date(day.date + "T00:00:00Z").toLocaleDateString("fa-IR", {
            weekday: "long",
            timeZone: "UTC",
          }),
        ) +
        "</span><bdi>" +
        esc(faDate(day.date)) +
        '</bdi></time></h4><span class="teaching-report-day-count">' +
        n(day.entries.length) +
        ' زنگ</span><span class="teaching-report-day-chevron" aria-hidden="true">' +
        EduIcons.html("chevron-left") +
        '</span></summary><div class="teaching-report-day-body"><table class="teaching-report-table" data-mobile-layout="compact"><caption class="sr-only">سرفصل‌های روز ' +
        esc(faDate(day.date)) +
        '</caption><colgroup><col class="teaching-report-index-col"><col class="teaching-report-period-col"><col><col class="teaching-report-status-col"></colgroup><thead><tr><th scope="col">ردیف</th><th scope="col">زنگ</th><th scope="col">سرفصل</th><th scope="col">وضعیت</th></tr></thead><tbody>';
      let rowNumber = 0;
      for (const session of day.entries) {
        const topics = session.topics.length ? session.topics : [null];
        topics.forEach((topic, index) => {
          html +=
            '<tr data-period="' +
            esc(session.period) +
            '" class="' +
            (index === 0 ? "teaching-report-bell-start " : "") +
            (topic ? "teaching-report-topic-row" : "teaching-report-no-topic") +
            '"><td class="teaching-report-index"><bdi>' +
            n(++rowNumber) +
            '</bdi></td><td class="teaching-report-period" data-tone="' +
            esc(session.period) +
            '">' +
            periodLabel(session.period) +
            '</td><th scope="row" dir="auto">' +
            (topic ? esc(topic.title) : "سرفصل ثبت نشده است.") +
            "</th><td>" +
            (topic
              ? '<span class="teaching-report-topic-state" data-taught="' +
                String(topic.done) +
                '">' +
                (topic.done ? "تدریس‌شده" : "باقی‌مانده") +
                "</span>"
              : '<span class="teaching-report-topic-state">—</span>') +
            "</td></tr>";
        });
      }
      html += "</tbody></table>";
      const notes = day.entries.filter((session) => session.note.trim());
      if (notes.length) {
        html +=
          '<div class="teaching-report-notes"><h5>' +
          EduIcons.html("edit") +
          "<span>یادداشت‌های روز</span></h5>";
        for (const session of notes)
          html +=
            '<section class="teaching-report-note" data-period="' +
            esc(session.period) +
            '"><h6>' +
            periodLabel(session.period) +
            '</h6><p dir="auto">' +
            esc(session.note) +
            "</p></section>";
        html += "</div>";
      }
      html += "</div></details>";
    }
    html += "</div></details>";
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
        ["تعداد درس", model.overview.lessons],
        ["تعداد کلاس", model.overview.classes],
        ["جلسهٔ دارای ثبت", model.summary.sessions],
        ["سرفصل ثبت‌شده", model.summary.topics],
        ["تدریس‌شده", model.summary.done],
        ["باقی‌مانده", model.summary.remaining],
        ["کل جلسات ثبت‌شده", model.coverage.total],
        ["جلسات بدون گزارش تدریس", model.coverage.missing],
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
    {
      name: "پوشش ثبت تدریس",
      widths: [26, 26, 32, 24, 16, 18, 18],
      rows: [
        [
          "مدرسه",
          "کلاس",
          "درس",
          "دبیر",
          "جلسهٔ ثبت‌شده",
          "با گزارش تدریس",
          "بدون گزارش تدریس",
        ],
        ...model.coverage.lessons.map((lesson) => [
          lesson.schoolName,
          lesson.className,
          lesson.lessonName,
          lesson.teacher,
          lesson.total,
          lesson.recorded,
          lesson.missing,
        ]),
      ],
    },
    {
      name: "سرفصل‌های ناتمام",
      widths: [18, 10, 26, 26, 32, 24, 90],
      rows: [
        ["تاریخ", "زنگ", "مدرسه", "کلاس", "درس", "دبیر", "سرفصل ناتمام"],
        ...model.sessions.flatMap((session) =>
          session.topics
            .filter((topic) => !topic.done)
            .map((topic) => [...context(session), topic.title]),
        ),
      ],
    },
  ];
}

function renderTeachingReportTabHtml() {
  // Every mount invalidates old DOM leases, even when navigating away and back.
  ++teachingReportGeneration;
  const range = EduAcademicYear.range(db.settings.academicYear),
    filterContext = {
      workspaceId: workspace.id,
      connection,
      installation: installationToken,
      yearStart: range.start,
    };
  // Copied terms can retain the same lesson IDs. Their previous dates and scope
  // still belong to the old workspace, even when the hierarchy remains valid.
  if (
    teachingReportFilterContext &&
    Object.keys(filterContext).some(
      (key) => filterContext[key] !== teachingReportFilterContext[key],
    )
  )
    teachingReportFilters = {
      schoolId: "",
      classId: "",
      lessonId: "",
      from: "",
      to: "",
    };
  teachingReportFilterContext = filterContext;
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
      "</select></label>";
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
      directory.lessons.map(({ school, classroom, lesson }) => [
        lesson.id,
        (f.schoolId || f.classId ? "" : school.name + " · ") +
          (f.classId ? "" : classroom.name + " · ") +
          lesson.name,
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
