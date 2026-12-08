function studentReportDisclosureHtml(key, title, body, { open = false } = {}) {
  return (
    '<details class="student-report-disclosure" data-student-section="' +
    key +
    '"' +
    (open ? " open" : "") +
    '><summary class="student-report-toggle"><strong class="student-report-title">' +
    esc(title) +
    '</strong><svg class="student-report-chevron no-print" aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m7 10 5 5 5-5"/></svg></summary><div class="student-report-body">' +
    body +
    "</div></details>"
  );
}

function studentReportAttendanceHtml(m) {
  const metrics = [
    ["sessions", "جلسه"],
    ["present", "حاضر"],
    ["absent", "غایب"],
    ["late", "تأخیر"],
    ["leave", "مرخصی"],
    ["unknown", "تعیین‌نشده"],
  ];
  return (
    '<dl class="report-student-metrics student-report-attendance">' +
    metrics
      .map(
        ([key, title]) =>
          '<div class="report-metric report-metric-' +
          key +
          '"><dt>' +
          esc(title) +
          "</dt><dd>" +
          num(
            key === "present"
              ? m.summary.present + m.summary.late
              : m.summary[key],
          ) +
          "</dd></div>",
      )
      .join("") +
    '</dl><p class="periodic-method">حاضر شامل تأخیر است؛ مرخصی و حضور تعیین‌نشده جدا گزارش می‌شوند. فقط جلسات ثبت‌شدهٔ همین دانش‌آموز در بازهٔ گزارش محاسبه شده‌اند.</p>'
  );
}

function studentReportDocumentHtml(m, gradeHtml) {
  if (m.audience !== "parent" || !m.student || !m.class)
    throw Error(
      "برای گزارش دانش‌آموز، مدرسه، کلاس و یک دانش‌آموز را انتخاب کنید.",
    );
  let html =
    '<article class="card report-document periodic-document student-report-document">' +
    periodicReportHeadingHtml({ ...m, studentReport: true }) +
    periodicReportActionsHtml(true);
  html +=
    '<p class="periodic-method student-report-scope">حضور و فعالیت‌ها: ' +
    esc(faDate(m.start) + " تا " + faDate(m.end)) +
    " · نمرات رسمی: کل سال تحصیلی</p>";
  html += studentReportDisclosureHtml(
    "attendance",
    "حضور‌وغیاب",
    studentReportAttendanceHtml(m),
    { open: true },
  );
  html += studentReportDisclosureHtml(
    "performance",
    "عملکرد درسی و فعالیت‌ها",
    parentPerformanceHtml(m),
  );
  html += sessionDisclosureHtml(m, m.sessions);
  html += periodicKarnamehSectionHtml(gradeHtml);
  if (!m.sessions.length)
    html +=
      '<p class="empty">در این بازه جلسه‌ای برای این دانش‌آموز ثبت نشده است؛ نمرات رسمی مستقل از این بازه نمایش داده می‌شوند.</p>';
  if (m.warnings.length)
    html +=
      '<aside class="periodic-warnings"><strong>موارد نیازمند بررسی</strong><ul>' +
      m.warnings.map((value) => "<li>" + esc(value) + "</li>").join("") +
      "</ul></aside>";
  return html + "</article>";
}
