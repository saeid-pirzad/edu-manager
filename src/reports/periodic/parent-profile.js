// All presentations share the same factual projection; no grade is assigned here.
let performanceNumberFormatter, performanceScientificFormatter;
function performanceNumber(value) {
  // Session points can have six decimals; inherited two-decimal formatting can
  // misrepresent a real nonzero observation as zero. Keep raw numeric precision.
  const magnitude = Math.abs(value),
    scientific = magnitude !== 0 && (magnitude < 0.000001 || magnitude >= 1e9);
  const formatter = scientific
    ? (performanceScientificFormatter ??= new Intl.NumberFormat("fa-IR", {
        maximumSignificantDigits: 17,
        notation: "scientific",
      }))
    : (performanceNumberFormatter ??= new Intl.NumberFormat("fa-IR", {
        maximumSignificantDigits: 17,
      }));
  return formatter.format(value);
}
function performanceValue(value, overflow = false) {
  if (overflow) return "خارج از ظرفیت محاسبه";
  return value === null || value === undefined
    ? "ثبت عددی ندارد"
    : performanceNumber(value);
}
function performanceCoverage(group) {
  return num(group.numericCount) + " ثبت عددی از " + num(group.count) + " ثبت";
}
function performanceAttendance(row) {
  const a = row.attendance;
  return (
    "حاضر با احتساب تأخیر: " +
    num(a.present + a.late) +
    " · غایب: " +
    num(a.absent) +
    " · مرخصی: " +
    num(a.leave) +
    " · تأخیر: " +
    num(a.late) +
    " · تعیین‌نشده: " +
    num(a.unknown)
  );
}
function performanceRecordValue(record) {
  if (
    record.valueStatus === "missing" ||
    record.value === null ||
    record.value === undefined
  )
    return "بدون مقدار عددی";
  return typeof record.value === "number" && Number.isFinite(record.value)
    ? performanceNumber(record.value)
    : String(record.value);
}
function performanceRecordStatus(record) {
  return record.valueStatus === "invalid"
    ? "نیازمند بررسی؛ از محاسبه کنار گذاشته شد"
    : record.valueStatus === "missing"
      ? "بدون مقدار؛ در جمع و میانگین نیست"
      : record.valueStatus === "unclassified"
        ? "نوع دیگر؛ در جمع و میانگین نیست"
        : "";
}
function performanceRecordContext(record) {
  return [
    record.academicTerm ? "ترم " + record.academicTerm : "",
    record.moduleName,
    record.unitName,
  ]
    .filter(Boolean)
    .join(" · ");
}
function performanceObservations(row, date = faDate) {
  const lines = [performanceAttendance(row)];
  if (row.attendance.rate !== null)
    lines.push(
      "نرخ حضور (بدون مرخصی و تعیین‌نشده): " + num(row.attendance.rate) + "٪.",
    );
  if (row.attendance.lateMinutesRecorded)
    lines.push(
      "مجموع تأخیر ثبت‌شده: " +
        num(row.attendance.lateMinutes) +
        " دقیقه در " +
        num(row.attendance.lateMinutesRecorded) +
        " ثبت.",
    );
  if (row.grades.numericCount)
    lines.push(
      "نمره‌های جلسه: کمترین " +
        performanceNumber(row.grades.min) +
        "، بیشترین " +
        performanceNumber(row.grades.max) +
        (row.grades.latest
          ? "؛ آخرین نمره " +
            performanceNumber(row.grades.latest.value) +
            " در " +
            date(row.grades.latest.date)
          : "") +
        ".",
    );
  else lines.push("نمرهٔ جلسه: ثبت نشده.");
  for (const [label, group] of [
    ["تکلیف", row.homework],
    ["فعالیت کلاسی", row.activity],
  ])
    lines.push(
      label +
        ": " +
        num(group.count) +
        " ثبت · امتیاز: " +
        performanceValue(group.sum, group.overflow) +
        ".",
    );
  if (row.noteCount)
    lines.push("توضیح و تذکر: " + num(row.noteCount) + " ثبت.");
  const groups = [
      row.grades,
      row.positive,
      row.negative,
      row.homework,
      row.activity,
    ],
    missing = groups.reduce((n, group) => n + group.missingCount, 0),
    invalid = groups.reduce((n, group) => n + group.invalidCount, 0);
  if (missing) lines.push(num(missing) + " ثبت بدون مقدار؛ خارج از محاسبات.");
  if (invalid) lines.push(num(invalid) + " مقدار نامعتبر؛ خارج از محاسبات.");
  if (groups.some((group) => group.overflow))
    lines.push("جمع امتیاز خارج از ظرفیت محاسبه؛ نیازمند بررسی.");
  if (row.otherCount)
    lines.push(
      num(row.otherCount) + " ثبت از انواع دیگر در ریز شواهد حفظ شده است.",
    );
  return lines;
}
function performanceOverviewHtml(row) {
  const classGrades = row.grades.byType.find(
    (grade) => grade.type === "classGrade",
  );
  let html =
    '<dl class="report-performance-overview" aria-label="جمع ثبت‌ها به تفکیک نوع">';
  for (const [kind, field, label, shortLabel, group] of [
    ["activity", "activity", "فعالیت‌ها", "فعالیت", row.activity],
    ["homework", "homework", "تکلیف‌ها", "تکلیف", row.homework],
    ["positive", "positive", "مثبت‌ها", "مثبت", row.positive],
    ["negative", "negative", "منفی‌ها", "منفی", row.negative],
    ["grades", "grade-total", "نمرهٔ کلاسی", "نمره", classGrades],
  ]) {
    const recorded = !!group?.numericCount && !group.overflow,
      state = group?.overflow
        ? "overflow"
        : recorded
          ? "recorded"
          : group?.invalidCount
            ? "invalid"
            : "empty";
    html +=
      '<div class="report-performance-metric" data-performance-metric="' +
      kind +
      '" data-performance-state="' +
      state +
      '"><dt aria-label="' +
      (kind === "grades" ? "جمع نمره‌های کلاسی" : "جمع امتیاز " + label) +
      '"><span class="report-performance-label-full">' +
      label +
      '</span><span class="report-performance-label-short" aria-hidden="true">' +
      shortLabel +
      "</span></dt><dd>" +
      (recorded
        ? '<bdi data-performance-field="' +
          field +
          '">' +
          esc(performanceNumber(group.sum)) +
          "</bdi>"
        : '<span class="report-performance-metric-empty">' +
          (group?.overflow
            ? "خارج از ظرفیت"
            : group?.invalidCount
              ? "مقدار نامعتبر"
              : group?.count
                ? "بدون امتیاز"
                : "ثبت نشده") +
          "</span>") +
      "</dd><small>" +
      (kind === "grades" ? "جمع نمره‌ها" : "جمع امتیاز") +
      "</small></div>";
  }
  return html + "</dl>";
}
function performancePresenceHtml(row) {
  const a = row.attendance,
    present = a.present + a.late,
    segments = [
      ["present", present],
      ["absent", a.absent],
      ["leave", a.leave],
      ["unknown", a.unknown],
    ],
    exceptions = [
      ["absent", "غیبت", a.absent],
      ["leave", "مرخصی", a.leave],
      ["late", "تأخیر", a.late],
      ["unknown", "تعیین‌نشده", a.unknown],
    ];
  let html =
    '<section class="report-performance-presence" aria-label="حضور در کلاس؛ شامل حضور با تأخیر"><div class="report-performance-presence-heading"><strong><bdi data-performance-field="present">' +
    num(present) +
    "</bdi> جلسه حضور</strong><span>از " +
    num(row.sessions) +
    " جلسهٔ ثبت‌شده</span></div>";
  if (row.sessions)
    html +=
      '<div class="report-performance-presence-bar" role="img" aria-label="' +
      esc(performanceAttendance(row)) +
      '">' +
      segments
        .filter(([, count]) => count > 0)
        .map(
          ([status, count]) =>
            '<span data-presence-segment="' +
            status +
            '" style="flex-grow:' +
            count +
            '"></span>',
        )
        .join("") +
      "</div>";
  html += '<div class="report-performance-exceptions">';
  for (const [status, label, count] of exceptions)
    if (count > 0)
      html +=
        '<span data-performance-attendance="' +
        status +
        '"><bdi>' +
        num(count) +
        "</bdi> " +
        label +
        "</span>";
  if (!exceptions.some(([, , count]) => count > 0))
    html +=
      '<span class="report-performance-clear">' +
      (row.sessions ? "بدون غیبت ثبت‌شده" : "جلسه‌ای ثبت نشده") +
      "</span>";
  return html + "</div></section>";
}
function performanceWarningsHtml(row) {
  const groups = [
      row.grades,
      row.positive,
      row.negative,
      row.homework,
      row.activity,
    ],
    missing = groups.reduce((n, group) => n + group.missingCount, 0),
    invalid = groups.reduce((n, group) => n + group.invalidCount, 0),
    issues = [];
  if (missing) issues.push(num(missing) + " ثبت بدون مقدار");
  if (invalid) issues.push(num(invalid) + " مقدار نامعتبر");
  if (groups.some((group) => group.overflow))
    issues.push("جمع خارج از ظرفیت محاسبه");
  return issues.length
    ? '<p class="report-performance-alert" role="note">' +
        esc(issues.join(" · ")) +
        "؛ در محاسبه وارد نشده‌اند.</p>"
    : "";
}
function parentPerformanceHtml(m) {
  const profile = m.parentPerformance;
  if (!profile) return "";
  let html = '<section class="report-parent-performance">';
  if (!m.studentReport)
    html +=
      '<header class="report-performance-heading"><h3>پروندهٔ عملکرد هنرجو</h3><p>' +
      esc(m.student.name) +
      " · " +
      num(profile.lessons.length) +
      " درس · " +
      num(m.summary.sessions) +
      " جلسه" +
      "</p></header>";
  if (!profile.lessons.length)
    html += '<p class="empty">در این بازه جلسه‌ای ثبت نشده است.</p>';
  for (const row of profile.lessons) {
    html +=
      '<section class="report-performance-lesson"><header><h4>' +
      esc(row.lessonName) +
      "</h4><p>" +
      esc(row.className) +
      " · " +
      num(row.sessions) +
      " جلسه</p></header>";
    html +=
      performanceOverviewHtml(row) +
      performancePresenceHtml(row) +
      performanceWarningsHtml(row);
    html +=
      "<h5>ریز شواهد عملکرد <span>" +
      num(row.records.length) +
      " ثبت</span></h5>";
    if (!row.records.length)
      html +=
        '<p class="report-performance-method">نمره یا فعالیتی ثبت نشده است.</p>';
    else {
      html +=
        '<table class="report-session-table report-performance-evidence" data-mobile-layout="compact"><caption>ریز نمره، امتیاز و توضیحات ' +
        esc(row.lessonName) +
        '</caption><colgroup><col class="report-performance-date-col"><col class="report-performance-value-col"><col></colgroup><thead><tr><th scope="col">تاریخ / زنگ</th><th scope="col">نوع / مقدار</th><th scope="col">شرح و شواهد</th></tr></thead><tbody>';
      for (const record of row.records) {
        html +=
          '<tr class="report-performance-record"><th scope="row"><time datetime="' +
          esc(record.date) +
          '">' +
          esc(faDate(record.date)) +
          "</time><small>زنگ " +
          num(record.period + 1) +
          '</small></th><td><span class="report-performance-type" data-performance-type="' +
          esc(record.type) +
          '">' +
          esc(record.label) +
          "</span><strong><bdi>" +
          esc(performanceRecordValue(record)) +
          "</bdi></strong></td><td>";
        const context = performanceRecordContext(record);
        if (context)
          html +=
            '<small class="report-performance-context">' +
            esc(context) +
            "</small>";
        const status = performanceRecordStatus(record);
        if (status)
          html +=
            '<small class="report-performance-value-status">' +
            esc(status) +
            "</small>";
        html += record.note
          ? '<span class="report-performance-note" dir="auto">' +
            esc(record.note) +
            "</span>"
          : '<span class="report-performance-no-note">—</span>';
        html += "</td></tr>";
      }
      html += "</tbody></table>";
    }
    html += "</section>";
  }
  html +=
    '<p class="report-performance-method">نمره‌های کلاسی و امتیازها، مستقل از نمرهٔ رسمی کارنامه‌اند.</p></section>';
  return html;
}
function parentPerformanceTextLines(m) {
  const profile = m.parentPerformance;
  if (!profile) return [];
  const lines = [
    "",
    "پروندهٔ عملکرد هنرجو — شواهد نمره‌دهی، بدون نمرهٔ پیشنهادی",
  ];
  for (const row of profile.lessons) {
    lines.push(
      "",
      row.lessonName +
        " | " +
        row.className +
        " | " +
        num(row.sessions) +
        " جلسه",
      "میانگین نمره‌های جلسه از ۲۰: " +
        performanceValue(row.grades.average) +
        "؛ " +
        performanceCoverage(row.grades),
      "جمع امتیاز مثبت: " +
        performanceValue(row.positive.sum, row.positive.overflow) +
        "؛ " +
        performanceCoverage(row.positive),
      "جمع امتیاز منفی: " +
        performanceValue(row.negative.sum, row.negative.overflow) +
        "؛ " +
        performanceCoverage(row.negative),
      "تراز مثبت − منفی (نه نمرهٔ درس): " +
        performanceValue(row.netPoints, row.netPointsOverflow),
      ...performanceObservations(row),
    );
    for (const grade of row.grades.byType)
      lines.push(
        grade.label +
          ": " +
          performanceCoverage(grade) +
          "؛ میانگین از ۲۰: " +
          performanceValue(grade.average),
      );
    lines.push("ریز شواهد عملکرد:");
    for (const record of row.records)
      lines.push(
        faDate(record.date) +
          " | زنگ " +
          num(record.period + 1) +
          " | " +
          record.label +
          ": " +
          performanceRecordValue(record) +
          (performanceRecordContext(record)
            ? " | " + performanceRecordContext(record)
            : "") +
          (record.note ? " | " + record.note : " | توضیح ثبت نشده"),
        ...(performanceRecordStatus(record)
          ? ["وضعیت مقدار: " + performanceRecordStatus(record)]
          : []),
      );
  }
  lines.push("میانگین جلسات و تراز امتیازها، نمرهٔ رسمی کارنامه نیستند.");
  return lines;
}
function parentPerformanceExcelSheets(m, date) {
  const profile = m.parentPerformance;
  if (!profile) return [];
  return [
    {
      name: "پرونده عملکرد",
      rows: [
        [
          "کلاس",
          "درس",
          "جلسه",
          "نمره عددی",
          "میانگین نمره جلسه از ۲۰",
          "کمترین",
          "بیشترین",
          "آخرین نمره",
          "تاریخ آخرین نمره",
          "ثبت مثبت",
          "جمع مثبت",
          "ثبت منفی",
          "جمع منفی",
          "تراز امتیازها؛ نه نمره",
          "ثبت تکلیف",
          "جمع امتیاز تکلیف",
          "ثبت فعالیت",
          "جمع امتیاز فعالیت",
          "توضیح و تذکر",
          "نکات بررسی",
          "جمع نمره‌های کلاسی",
        ],
        ...profile.lessons.map((row) => [
          row.className,
          row.lessonName,
          row.sessions,
          row.grades.numericCount,
          row.grades.average,
          row.grades.min,
          row.grades.max,
          row.grades.latest?.value ?? null,
          row.grades.latest ? date(row.grades.latest.date) : "",
          row.positive.count,
          row.positive.sum,
          row.negative.count,
          row.negative.sum,
          row.netPoints,
          row.homework.count,
          row.homework.sum,
          row.activity.count,
          row.activity.sum,
          row.noteCount,
          performanceObservations(row, date).join("\n"),
          row.grades.byType.find((grade) => grade.type === "classGrade")?.sum ??
            null,
        ]),
      ],
      widths: [
        24, 32, 12, 14, 24, 12, 12, 14, 20, 14, 14, 14, 14, 26, 14, 22, 14, 22,
        18, 90, 22,
      ],
    },
    {
      name: "شواهد عملکرد",
      rows: [
        [
          "کلاس",
          "درس",
          "تاریخ شمسی",
          "زنگ",
          "سال تحصیلی",
          "پودمان",
          "واحد کار",
          "نوع ثبت",
          "مقدار ثبت‌شده",
          "وضعیت مقدار",
          "توضیح / تذکر",
        ],
        ...profile.lessons.flatMap((row) =>
          row.records.map((record) => [
            row.className,
            row.lessonName,
            date(record.date),
            record.period + 1,
            record.academicTerm || "",
            record.moduleName,
            record.unitName,
            record.label,
            record.value,
            performanceRecordStatus(record) || "عدد معتبر",
            record.note,
          ]),
        ),
      ],
      widths: [24, 32, 20, 10, 14, 24, 24, 22, 20, 44, 80],
    },
  ];
}
