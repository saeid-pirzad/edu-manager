function studentReportDisclosureHtml(key, title, body, { open = false } = {}) {
  const iconPath =
    key === "performance"
      ? "M4 20h16M7 16v-5M12 16V4M17 16V8"
      : "M8 3h8v4H8zM8 5H5v16h14V5h-3M8 12l2 2 5-5M8 17h8";
  return (
    '<details class="student-report-disclosure" data-student-section="' +
    key +
    '"' +
    (open ? " open" : "") +
    '><summary class="student-report-toggle"><span class="student-report-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="' +
    iconPath +
    '"/></svg></span><strong class="student-report-title">' +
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
  const statuses = {
    present: ["حاضر", "✓"],
    absent: ["غایب", "×"],
    late: ["تأخیر", "◷"],
    leave: ["مرخصی", "م"],
    unknown: ["تعیین‌نشده", "؟"],
  };
  const sessions = [...m.sessions]
    .filter((session) => session.classId === m.class.id)
    .sort((a, b) => a.date.localeCompare(b.date) || a.period - b.period);
  const days = new Map();
  let periodCount = Number.isInteger(m.attendancePeriodCount)
    ? m.attendancePeriodCount
    : 1;
  for (const session of sessions) {
    const person = session.participants.find(
      (participant) => participant.studentId === m.student.id,
    );
    if (!person) continue;
    periodCount = Math.max(periodCount, session.period + 1);
    if (!days.has(session.date)) days.set(session.date, new Map());
    const lessons = days.get(session.date);
    const key = session.lessonId;
    if (!lessons.has(key))
      lessons.set(key, { name: session.lessonName, bells: new Map() });
    const bells = lessons.get(key).bells;
    if (!bells.has(session.period)) bells.set(session.period, []);
    bells.get(session.period).push({ session, person });
  }
  periodCount = Math.max(1, Math.min(12, periodCount));
  const weekday = new Intl.DateTimeFormat("fa-IR", {
    weekday: "long",
    timeZone: "UTC",
  });
  const bells = Array.from({ length: periodCount }, (_, index) => index);
  const monthFormat = new Intl.DateTimeFormat("fa-IR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const monthForDate = (date) =>
    monthFormat.format(new Date(date + "T12:00:00Z"));
  const months = [...new Set([...days.keys()].map(monthForDate))];
  const activeMonth = months.at(-1);
  const cellHtml = (items) => {
    if (!items)
      return '<td class="student-attendance-empty" aria-label="جلسه‌ای ثبت نشده" title="جلسه‌ای ثبت نشده">—</td>';
    return (
      "<td>" +
      items
        .map(({ session, person }) => {
          const status = Object.hasOwn(statuses, person.attendance.status)
            ? person.attendance.status
            : "unknown";
          const [label, symbol] = statuses[status];
          const minutes = status === "late" ? person.attendance.minutes : null;
          const description =
            label + (minutes == null ? "" : "؛ " + num(minutes) + " دقیقه");
          return (
            '<span class="student-attendance-entry" data-attendance-record="' +
            esc(session.id) +
            '">' +
            '<span class="report-metric report-metric-' +
            status +
            '" role="img" aria-label="' +
            esc(description) +
            '" title="' +
            esc(description) +
            '">' +
            '<span class="student-attendance-symbol" aria-hidden="true">' +
            symbol +
            "</span>" +
            '<span class="student-attendance-label">' +
            label +
            "</span></span>" +
            (minutes == null
              ? ""
              : "<small>" + num(minutes) + " دقیقه</small>") +
            "</span>"
          );
        })
        .join("") +
      "</td>"
    );
  };
  const rows = [...days].map(
    ([date, lessons]) =>
      '<tbody data-attendance-date="' +
      esc(date) +
      '" data-attendance-month="' +
      esc(monthForDate(date)) +
      '" data-month-visible="' +
      (monthForDate(date) === activeMonth ? "true" : "false") +
      '">' +
      [...lessons.values()]
        .map(
          (lesson, index) =>
            "<tr>" +
            (index === 0
              ? '<th scope="rowgroup" class="student-attendance-weekday" rowspan="' +
                lessons.size +
                '"><span class="student-attendance-day">' +
                esc(weekday.format(new Date(date + "T12:00:00Z"))) +
                "</span></th>"
              : "") +
            '<th scope="row"><time datetime="' +
            esc(date) +
            '">' +
            esc(faDate(date)) +
            '</time></th><td class="student-attendance-lesson"><bdi>' +
            esc(lesson.name) +
            "</bdi></td>" +
            bells.map((period) => cellHtml(lesson.bells.get(period))).join("") +
            "</tr>",
        )
        .join("") +
      "</tbody>",
  );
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
    '</dl><div class="student-attendance-months no-print"' +
    (months.length ? "" : " hidden") +
    '><button type="button" data-attendance-month-step="-1" aria-label="ماه قبل"' +
    (months.length > 1 ? "" : " disabled") +
    '>›</button><select data-attendance-month-picker aria-label="ماه حضور‌وغیاب">' +
    months
      .map(
        (month) =>
          "<option" +
          (month === activeMonth ? " selected" : "") +
          ">" +
          esc(month) +
          "</option>",
      )
      .join("") +
    '</select><button type="button" data-attendance-month-step="1" aria-label="ماه بعد" disabled>‹</button></div><div class="student-attendance-table-wrap"><table class="student-attendance-table' +
    (periodCount > 6 ? " student-attendance-wide" : "") +
    '" data-mobile-layout="compact" aria-label="سوابق حضور‌وغیاب دانش‌آموز">' +
    '<colgroup><col class="student-attendance-day-col"><col class="student-attendance-date-col"><col style="width:22%">' +
    bells.map(() => "<col>").join("") +
    '</colgroup><thead><tr><th scope="col">روز</th><th scope="col">تاریخ</th><th scope="col">درس</th>' +
    bells
      .map(
        (period) =>
          '<th scope="col" aria-label="زنگ ' +
          num(period + 1) +
          '"><span>زنگ</span> ' +
          num(period + 1) +
          "</th>",
      )
      .join("") +
    "</tr></thead>" +
    (rows.join("") ||
      '<tbody><tr><td colspan="' +
        (periodCount + 3) +
        '" class="empty">در این بازه حضور‌وغیابی ثبت نشده است.</td></tr></tbody>') +
    "</table></div>"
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
  );
  html += studentReportDisclosureHtml(
    "performance",
    "عملکرد درسی و فعالیت‌ها",
    parentPerformanceHtml(m),
  );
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
