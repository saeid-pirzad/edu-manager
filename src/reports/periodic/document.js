function studentFollowupHtml(m, { classScoped = false } = {}) {
  const groups = new Map();
  for (const student of m.students) {
    const key = student.classId || student.className;
    if (!groups.has(key))
      groups.set(key, { name: student.className, students: [] });
    groups.get(key).students.push(student);
  }
  const metrics = [
    ["sessions", "جلسه"],
    ["present", "حاضر"],
    ["absent", "غایب"],
    ["leave", "مرخصی"],
    ["late", "تأخیر"],
    ["unknown", "تعیین‌نشده"],
  ];
  let h = classScoped
    ? '<details class="report-class-attendance"><summary class="report-session-toggle"><span class="report-session-toggle-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M22 21v-2a4 4 0 0 0-3-3.87"/><circle cx="9" cy="7" r="4"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg></span><span class="report-session-toggle-label"><strong>حضور‌وغیاب هنرجویان</strong><small>' +
      num(m.students.length) +
      ' هنرجوی دارای ثبت</small></span><svg class="report-session-chevron no-print" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m6 9 6 6 6-6"/></svg></summary>'
    : '<section class="report-followup"><header class="report-followup-heading"><h3>پیگیری وضعیت هنرجویان</h3><p>' +
      num(m.students.length) +
      " هنرجو · " +
      num(groups.size) +
      " کلاس · برای نمایش فهرست، نام کلاس را بزنید.</p></header>";
  for (const group of groups.values()) {
    h += classScoped
      ? '<div class="report-class-attendance-body"><ol class="report-student-list">'
      : '<details class="report-class-group"><summary class="report-class-heading report-class-toggle"><span class="report-class-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4h18v13H3zM8 21h8M12 17v4M7 8h10M7 12h6"/></svg></span><div><h4>' +
        esc(group.name) +
        "</h4><p>" +
        num(group.students.length) +
        ' هنرجو با سابقهٔ جلسه در این بازه</p></div><svg class="report-class-chevron no-print" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg></summary><div class="report-class-body"><ol class="report-student-list">';
    for (const student of group.students) {
      h +=
        '<li class="report-student-row"><div class="report-student-identity"><strong><bdi>' +
        esc(student.name) +
        "</bdi></strong>" +
        (student.code
          ? "<small>کد دانش‌آموزی: <bdi>" + esc(student.code) + "</bdi></small>"
          : "") +
        '</div><dl class="report-student-metrics">';
      for (const [key, label] of metrics)
        h +=
          '<div class="report-metric report-metric-' +
          key +
          '"><dt>' +
          (key === "unknown"
            ? '<span class="report-metric-long">تعیین‌نشده</span><span class="report-metric-short" title="تعیین‌نشده">نامشخص</span>'
            : label) +
          "</dt><dd>" +
          num(
            key === "present"
              ? (student.present || 0) + (student.late || 0)
              : (student[key] ?? 0),
          ) +
          "</dd></div>";
      h += "</dl></li>";
    }
    h += classScoped ? "</ol></div>" : "</ol></div></details>";
  }
  return h + (classScoped ? "</details>" : "</section>");
}

function sessionDisclosureHtml(m, sessions) {
  if (!sessions.length) return "";
  const ordered = [...sessions].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.period - b.period ||
      String(a.id || "").localeCompare(String(b.id || "")),
  );
  const days = new Map();
  for (const session of ordered) {
    if (!days.has(session.date)) days.set(session.date, []);
    days.get(session.date).push(session);
  }
  let body = "";
  for (const [date, items] of days) {
    body +=
      '<section class="report-session-day"><header class="report-session-day-heading"><h4><time datetime="' +
      esc(date) +
      '">' +
      esc(faDate(date)) +
      "</time></h4><span>" +
      num(items.length) +
      " جلسه</span></header>" +
      items.map((s) => sessionDetailsHtml(m, s, { grouped: true })).join("") +
      "</section>";
  }
  return (
    '<details class="report-session-disclosure"><summary class="report-session-toggle"><span class="report-session-toggle-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="16" rx="3"/><path d="M8 3v4M16 3v4M4 11h16M8 15h3M8 18h6"/></svg></span><span class="report-session-toggle-label"><strong>جزئیات جلسات و ثبت‌ها</strong><small>' +
    num(sessions.length) +
    ' جلسه</small></span><svg class="report-session-chevron no-print" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg></summary><div class="report-session-body">' +
    body +
    "</div></details>"
  );
}

function sessionDetailsHtml(m, s, { grouped = false } = {}) {
  const statuses = [
    ["present", "حاضر"],
    ["absent", "غایب"],
    ["leave", "مرخصی"],
    ["late", "تأخیر"],
    ["unknown", "تعیین‌نشده"],
  ];
  let html = grouped
    ? '<details class="periodic-session report-session-compact"><summary class="report-session-heading report-session-item-toggle"><span class="report-session-period">زنگ ' +
      num(s.period + 1) +
      '</span><span class="report-session-item-title"><strong>' +
      esc(s.className) +
      "</strong><small>" +
      esc(s.lessonName) +
      '</small></span><span class="report-session-item-date">' +
      esc(faDate(s.date)) +
      (s.academicTerm ? " · نوبت " + esc(s.academicTerm) : "") +
      '</span><svg class="report-session-item-chevron no-print" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m6 9 6 6 6-6"/></svg></summary><div class="report-session-content"><div class="report-session-identity">'
    : '<section class="periodic-session' +
      (grouped ? " report-session-compact" : "") +
      '"><header class="report-session-heading">' +
      (grouped
        ? '<span class="report-session-class">' + esc(s.className) + "</span>"
        : '<span class="report-session-date"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="4" y="5" width="16" height="16" rx="3"/><path d="M8 3v4M16 3v4M4 11h16"/></svg>' +
          esc(faDate(s.date)) +
          (s.academicTerm ? " · نوبت " + esc(s.academicTerm) : "") +
          "</span>") +
      '<span class="report-session-period">زنگ ' +
      num(s.period + 1) +
      '</span></header><div class="report-session-identity"><h4>' +
      esc(s.className) +
      "</h4>";
  html +=
    '<div class="report-session-lesson">' +
    (grouped ? "" : "<strong>" + esc(s.lessonName) + "</strong>") +
    (s.moduleName
      ? "<small>" +
        esc(s.moduleName) +
        (s.unitName ? " / " + esc(s.unitName) : "") +
        "</small>"
      : s.unitName
        ? "<small>" + esc(s.unitName) + "</small>"
        : "") +
    "</div>" +
    (s.teacher
      ? '<p class="report-session-teacher">دبیر: <b>' +
        esc(s.teacher) +
        "</b></p>"
      : "") +
    "</div>";
  if (m.audience === "management" && m.detailLevel === "summary") {
    html += '<dl class="report-session-counts">';
    for (const [key, label] of statuses)
      html +=
        '<div class="report-metric report-metric-' +
        key +
        '"><dt>' +
        label +
        "</dt><dd>" +
        num(
          key === "present"
            ? (s.counts.present || 0) + (s.counts.late || 0)
            : s.counts[key],
        ) +
        "</dd></div>";
    html += "</dl>";
  }
  const participants = reportParticipants(m, s);
  if (participants.length) {
    html +=
      '<div class="report-session-table-wrap"><table class="report-session-table" data-mobile-layout="compact"><caption>حضور و فعالیت‌های ثبت‌شدهٔ هنرجویان</caption><colgroup><col class="report-session-name-col"><col class="report-session-status-col"><col></colgroup><thead><tr><th scope="col">هنرجو</th><th scope="col">حضور</th><th scope="col">نمره، امتیاز و تکلیف</th></tr></thead><tbody>';
    for (const p of participants) {
      const status = statuses.some(([key]) => key === p.attendance.status)
        ? p.attendance.status
        : "unknown";
      html +=
        '<tr><th scope="row" class="report-session-student-heading"><bdi>' +
        esc(p.name) +
        '</bdi></th><td><span class="report-session-attendance report-metric report-metric-' +
        status +
        '">' +
        esc(p.attendance.label) +
        (p.attendance.minutes == null
          ? ""
          : " · " + num(p.attendance.minutes) + " دقیقه") +
        "</span></td><td>";
      if (p.scores.length) {
        html += '<ul class="report-session-scores">';
        for (const score of p.scores)
          html +=
            '<li data-score-kind="' +
            (["positive", "negative", "homework"].includes(score.type)
              ? score.type
              : "grade") +
            '"><span>' +
            esc(score.label) +
            "</span><strong>" +
            esc(score.value ?? "—") +
            "</strong>" +
            (score.note
              ? '<span class="report-session-score-note">' +
                (m.audience === "parent" ? "توضیح / تذکر: " : "") +
                esc(score.note) +
                "</span>"
              : "") +
            "</li>";
        html += "</ul>";
      } else html += '<span class="report-session-no-score">—</span>';
      html += "</td></tr>";
    }
    html += "</tbody></table></div>";
  }
  return html + (grouped ? "</div></details>" : "</section>");
}

function periodicReportHeadingHtml(m) {
  const persianDigits = (value) =>
    String(value).replace(/[0-9]/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]);
  const audience = m.audience === "parent" ? "ویژه اولیا" : "مدیریت مدرسه";
  const detail =
    m.audience === "parent"
      ? "گزارش کامل عملکرد هنرجو"
      : m.detailLevel === "summary"
        ? "خلاصه مدیریتی"
        : "جزئیات کامل";
  const rangeText =
    m.start === m.end
      ? faDate(m.start)
      : faDate(m.start) + " تا " + faDate(m.end);
  const preparedDate = new Intl.DateTimeFormat("fa-IR", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "Asia/Tehran",
  }).format(new Date(m.generatedAt));
  const preparedTime = new Intl.DateTimeFormat("fa-IR", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "Asia/Tehran",
  }).format(new Date(m.generatedAt));
  if (m.studentReport && m.student) {
    return (
      '<header class="periodic-document-heading student-report-heading-compact" data-report-audience="parent"><div class="student-report-person"><small>گزارش عملکرد هنرجو</small><h2><bdi>' +
      esc(m.student.name) +
      "</bdi></h2><p><bdi>" +
      esc(m.school.name) +
      "</bdi> · <bdi>" +
      esc(m.class?.name || "") +
      '</bdi></p></div><div class="student-report-heading-meta"><span><bdi>' +
      esc(rangeText) +
      "</bdi></span><span>سال تحصیلی <bdi>" +
      esc(persianDigits(m.academicYear)) +
      "</bdi></span>" +
      (m.student.code
        ? "<span>کد هنرجو: <bdi>" + esc(m.student.code) + "</bdi></span>"
        : "") +
      '</div><p class="report-heading-prepared">تهیه: <time datetime="' +
      esc(m.generatedAt) +
      '">' +
      esc(preparedDate) +
      " · " +
      esc(preparedTime) +
      "</time></p></header>"
    );
  }
  return (
    '<header class="periodic-document-heading" data-report-audience="' +
    esc(m.audience) +
    '"><div class="report-heading-tags"><span class="report-audience-tag">' +
    audience +
    '</span><span class="report-detail-tag">' +
    detail +
    '</span></div><div class="report-heading-identity"><span class="report-heading-symbol" aria-hidden="true"><svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h5"/></svg></span><div><h2>' +
    esc(m.studentReport ? "دانش‌آموز" : "گزارش " + modeLabel(m.mode)) +
    "</h2><h3>" +
    esc(m.school.name) +
    '</h3></div></div><div class="report-heading-date"><svg width="20" height="20" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="16" rx="3"/><path d="M8 3v4M16 3v4M4 11h16"/></svg><span><small>' +
    (m.start === m.end ? "تاریخ گزارش" : "بازه گزارش") +
    "</small><strong><bdi>" +
    esc(rangeText) +
    '</bdi></strong></span></div><div class="report-heading-context"><span aria-label="سال تحصیلی"><bdi>' +
    esc(persianDigits(m.academicYear)) +
    "</bdi></span>" +
    (m.academicTerm
      ? "<span>" + esc("ترم " + m.academicTerm) + "</span>"
      : "") +
    "</div>" +
    (m.class
      ? '<p class="report-heading-scope">کلاس: <bdi>' +
        esc(m.class.name) +
        "</bdi></p>"
      : "") +
    (m.student
      ? '<p class="report-heading-scope">هنرجو: <strong><bdi>' +
        esc(m.student.name) +
        "</bdi></strong> · کد: <bdi>" +
        esc(m.student.code || "ثبت نشده") +
        "</bdi></p>"
      : "") +
    '<p class="report-heading-prepared">تهیه: <time datetime="' +
    esc(m.generatedAt) +
    '">' +
    esc(preparedDate) +
    " · " +
    esc(preparedTime) +
    "</time></p></header>"
  );
}

function periodicReportActionsHtml(studentReport = false) {
  const action = (kind, id) =>
    studentReport
      ? 'data-student-report-output="' + kind + '"'
      : 'data-legacy-click="reports-periodic-document:' + id + '"';
  return `<div class="periodic-export-actions no-print" aria-label="دریافت گزارش"><button type="button" data-periodic-print ${action("print", "0")}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V3h12v6M6 17H4V9h16v8h-2"/><path d="M6 14h12v7H6zM17 12h.01"/></svg><span>چاپ / PDF</span></button><button type="button" class="ghost" data-periodic-excel ${action("xlsx", "xlsx")} title="فایل اکسل با برگه‌های جدا؛ مطابق محدوده همین گزارش"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 12l5 6m0-6-5 6M16 12h1m-1 3h1m-1 3h1"/></svg><span>دریافت اکسل</span></button><button type="button" class="ghost" data-periodic-excel-share ${action("xlsx-share", "xlsx-share")} title="ارسال فایل اکسل با پیام‌رسان‌های دستگاه"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 10.5 6.8-4M8.6 13.5l6.8 4"/></svg><span>ارسال اکسل</span></button></div><p id="${studentReport ? "studentReportExportStatus" : "periodicExportStatus"}" class="muted no-print" role="status" aria-live="polite"></p>`;
}

function periodicKarnamehSectionHtml(gradeHtml) {
  if (!gradeHtml) return "";
  return (
    '<details class="periodic-karnameh"><summary class="periodic-karnameh-toggle"><span class="periodic-karnameh-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5v18h14V3h-3M8 2h8v4H8zM8 11h8M8 15h5"/></svg></span><strong>کارنامهٔ نمرات</strong><svg class="periodic-karnameh-chevron no-print" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m7 10 5 5 5-5"/></svg></summary><div class="periodic-karnameh-body">' +
    gradeHtml +
    "</div></details>"
  );
}

function periodicReportBodyHtml(
  m,
  gradeHtml = "",
  { classScoped = false } = {},
) {
  let h = "";
  if (!m.sessions.length)
    h +=
      '<div class="empty">در این بازه و محدوده، جلسه مرتبطی ثبت نشده است.</div>';
  if (m.audience === "management" && m.sessions.length) {
    h += studentFollowupHtml(m, { classScoped });
  }
  if (m.audience === "parent") {
    h += parentPerformanceHtml(m);
    if (
      m.mode !== "annual" &&
      (m.annualGrades?.length || m.technicalGrades?.length)
    )
      h +=
        '<p class="periodic-method">جلسات: بازهٔ انتخابی از سال تحصیلی · کارنامه: کل سال تحصیلی</p>';
  }
  h += sessionDisclosureHtml(m, m.sessions);
  h += periodicKarnamehSectionHtml(gradeHtml);
  if (!gradeHtml && m.technicalGrades?.length) {
    h += "<section><h3>نمرات فنی و پودمانی</h3>";
    for (const grade of m.technicalGrades) {
      h +=
        "<h4>" +
        esc(
          grade.studentName +
            " · " +
            grade.className +
            " · " +
            grade.lessonName +
            (grade.method === "modular"
              ? " · سالانه"
              : " · نوبت " + grade.term),
        ) +
        "</h4>" +
        (grade.unitBased
          ? "<p>ارزشیابی مستقل واحدهای کار؛ پودمان فقط دسته‌بندی است.</p>"
          : grade.method === "legacy-unit"
            ? "<p>نتیجه روش قدیمی: " +
              esc(root.EduV24.finalText(grade)) +
              (grade.complete ? "" : " — ناقص") +
              "</p>"
            : "");
      if (grade.unitBased)
        h += table(
          ["پودمان", "واحد کار", "مستمر", "شایستگی", "نتیجه واحد", "وضعیت"],
          grade.modules.flatMap((module) =>
            module.units.map((unit) => [
              module.name,
              unit.name,
              unit.inputs.m ?? "—",
              unit.inputs.c ?? "—",
              root.EduV24.finalText(unit),
              unit.complete ? (unit.passed ? "قبول" : "نیازمند جبران") : "ناقص",
            ]),
          ),
        );
      else if (grade.method === "legacy-unit")
        h += table(
          ["پودمان / واحد", "مستمر", "پایانی", "نمره ترکیبی"],
          (grade.legacyUnits || []).map((unit) => [
            unit.moduleName + " / " + unit.unitName,
            unit.mostamar ?? "—",
            unit.payani ?? "—",
            root.EduV24.finalText(unit),
          ]),
        );
      else
        h += table(
          ["پودمان", "نمره", "وضعیت"],
          grade.modules.map((module) => [
            module.name,
            root.EduV24.finalText(module),
            module.complete
              ? module.passed
                ? "قبول"
                : "نیازمند جبران"
              : "ناقص",
          ]),
        );
    }
    h += "</section>";
  }
  if (!gradeHtml && m.annualGrades?.length) {
    const { stageLabel, resultLabel } = globalThis.EduReportAcademicSummary;
    h +=
      '<section class="annual-grades"><h3>نمرات چهار مرحلهٔ ارزشیابی</h3><div class="assessment-students">';
    for (const grade of m.annualGrades) {
      h +=
        '<article class="assessment-student"><h4>' +
        esc(grade.studentName) +
        "</h4><p>" +
        esc(grade.className + " · " + grade.lessonName) +
        '</p><div class="annual-grade-components">';
      for (const item of grade.components)
        h +=
          "<span>" +
          esc(stageLabel(item)) +
          ": <strong>" +
          esc(
            (grade.general
              ? item.theory
              : globalThis.EduReportGrades.assessmentFinalForReport(
                  item,
                  root.EduV24.finalText,
                  grade.practicalPresentation,
                )) ?? "—",
          ) +
          "</strong> · " +
          esc(resultLabel(item)) +
          (grade.general
            ? ""
            : "<br>عملی " +
              esc(
                globalThis.EduReportGrades.practicalForResult(item, {
                  display: true,
                  ...grade.practicalPresentation,
                }) ?? "—",
              ) +
              " · تئوری " +
              esc(item.theory ?? "—")) +
          "</span>";
      h += "</div></article>";
    }
    h += "</div></section>";
  }
  const legacyCurrentGrades = m.currentGrades.filter(
    (grade) =>
      grade.method !== "modular" &&
      !grade.unitBased &&
      !grade.modules?.length &&
      !grade.components?.length,
  );
  if (legacyCurrentGrades.length)
    h +=
      '<h3>آخرین وضعیت تجمعی نمرات درس‌ها</h3><p class="periodic-method">این بخش وضعیت فعلی درس است، محدود به بازه گزارش نیست و ممکن است نمرات خارج از این بازه را شامل شود.</p>' +
      table(
        ["درس", "عملی فعلی", "نظری فعلی", "نهایی فعلی", "وضعیت", "قواعد"],
        legacyCurrentGrades.map((g) => [
          g.lessonName,
          g.method === "dual" ? num(g.practical) : "—",
          g.method === "dual" ? num(g.theory) : "—",
          g.final,
          g.status,
          g.policy,
        ]),
      );
  if (m.currentGrades.some((g) => !g.unitBased && g.modules?.length))
    h +=
      "<h3>نمرات پودمان‌ها</h3>" +
      table(
        ["درس / پودمان", "مستمر", "شایستگی", "نمره پودمان", "وضعیت و دلیل"],
        m.currentGrades
          .filter((g) => !g.unitBased)
          .flatMap((g) =>
            (g.modules || []).map((p) => [
              g.lessonName + " / " + p.name,
              modularInputNumber(p.continuous),
              num(p.competency),
              p.exactFinal != null ? root.EduV24.finalText(p) : num(p.final),
              p.reason || (p.passed ? "احراز شده" : "نیازمند بررسی"),
            ]),
          ),
      );
  if (m.currentGrades.some((grade) => grade.unitBased))
    h +=
      "<h3>نمرات مستقل واحدهای کار</h3>" +
      table(
        ["درس / پودمان", "واحد کار", "مستمر", "شایستگی", "نتیجه واحد", "وضعیت"],
        m.currentGrades
          .filter((grade) => grade.unitBased)
          .flatMap((grade) =>
            grade.modules.flatMap((module) =>
              module.units.map((unit) => [
                grade.lessonName + " / " + module.name,
                unit.name,
                modularInputNumber(unit.inputs.m),
                num(unit.inputs.c),
                root.EduV24.finalText(unit),
                unit.complete
                  ? unit.passed
                    ? "قبول"
                    : "نیازمند جبران"
                  : "ناقص",
              ]),
            ),
          ),
      );
  return h;
}

function documentHtml(
  m,
  gradeHtml = "",
  { studentReport = false, classReports = null } = {},
) {
  if (studentReport || m.studentReport)
    return studentReportDocumentHtml(m, gradeHtml);
  let h =
    '<article class="card report-document periodic-document">' +
    periodicReportHeadingHtml(m) +
    periodicReportActionsHtml();
  if (m.audience === "management" && classReports?.length)
    h += managementClassDocumentsHtml(classReports);
  else h += periodicReportBodyHtml(m, gradeHtml);
  if (m.note)
    h +=
      '<h3>توضیحات تنظیم‌کننده</h3><p class="periodic-note">' +
      esc(m.note) +
      "</p>";
  if (m.warnings.length)
    h +=
      '<aside class="periodic-warnings"><strong>موارد نیازمند بررسی</strong><ul>' +
      m.warnings.map((w) => "<li>" + esc(w) + "</li>").join("") +
      "</ul></aside>";
  h += "</article>";
  return h;
}
