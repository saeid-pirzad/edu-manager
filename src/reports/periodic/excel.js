function excelReportSheets(m) {
  const {
      build: buildAcademicSummary,
      stageLabel,
      resultLabel,
    } = globalThis.EduReportAcademicSummary,
    sheets = [],
    attendanceReview = globalThis.EduReportCompleteness.build(m),
    academicReview = buildAcademicSummary(m);
  const sheet = (name, headers, rows, widths, hiddenColumns) =>
    sheets.push({
      name,
      rows: [headers, ...rows],
      widths,
      ...(hiddenColumns ? { hiddenColumns } : {}),
    });
  const counts = (row) => [
    row.sessions,
    (row.present || 0) + (row.late || 0),
    row.absent,
    row.leave,
    row.late,
    row.unknown,
  ];
  const countHeaders = [
    "جلسه",
    "حاضر با احتساب تأخیر",
    "غایب",
    "مرخصی",
    "تأخیر (زیرمجموعه حاضر)",
    "تعیین‌نشده",
  ];
  const safe = (grade) =>
    globalThis.EduReportGrades.finalForWorkbook(grade, root.EduV24.finalText);
  let dateFormatter, weekdayFormatter;
  const date = (value) =>
    (dateFormatter ??= new Intl.DateTimeFormat("fa-IR", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      timeZone: "UTC",
    })).format(new Date(value + "T12:00:00Z"));
  const weekday = (value) =>
    (weekdayFormatter ??= new Intl.DateTimeFormat("fa-IR", {
      weekday: "long",
      timeZone: "UTC",
    })).format(new Date(value + "T12:00:00Z"));
  const preparedAt = new Intl.DateTimeFormat("fa-IR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Asia/Tehran",
  }).format(new Date(m.generatedAt));
  const metadata = [
    [
      "نوع گزارش",
      m.studentReport
        ? "گزارش دانش‌آموز"
        : {
            daily: "روزانه",
            weekly: "هفتگی",
            monthly: "ماهانه",
            annual: "سال تحصیلی",
          }[m.mode],
    ],
    [
      "مخاطب",
      m.audience === "parent"
        ? "اولیا — فقط هنرجوی انتخاب‌شده"
        : "مدیریت مدرسه",
    ],
    [
      "وضعیت داده",
      m.summary.sessions
        ? "جلسات و ثبت‌های همین محدوده در شیت‌های داده آمده‌اند."
        : m.annualGrades?.length || m.technicalGrades?.length
          ? "جلسه‌ای در این محدوده ثبت نشده است؛ نمرات موجود در شیت‌های امتحان آمده‌اند."
          : "هیچ جلسه یا نمره‌ای برای این محدوده در گزارش موجود نیست؛ تاریخ، مدرسه و کلاس انتخاب‌شده را بررسی کنید.",
    ],
    ["مدرسه", m.school.name],
    ["کلاس", m.class?.name || "همه کلاس‌ها"],
    ["هنرجو", m.student?.name || "همه هنرجویان محدوده"],
    ["کد هنرجو", m.student?.code == null ? "" : String(m.student.code)],
    ["سال تحصیلی", m.academicYear],
    ["دامنهٔ ثبت", "سال تحصیلی"],
    ["از تاریخ", date(m.start)],
    ["تا تاریخ", date(m.end)],
    ...(m.studentReport
      ? [
          ["بازهٔ حضور و فعالیت", date(m.start) + " تا " + date(m.end)],
          ["بازهٔ نمرات رسمی", "کل سال تحصیلی"],
        ]
      : []),
    ["زمان تهیه (شمسی)", preparedAt],
    ["تنظیم‌کننده", m.author],
    ["توضیحات", m.note],
    ...(m.annualGrades?.some((grade) => !grade.general)
      ? [
          [
            "نمایش کاردانش",
            "عملی و نهایی برای خواندن در گزارش نمایش داده می‌شوند. مقدار محاسباتی در ستون پنهان «نهایی دقیق» قابل دسترسی است.",
          ],
        ]
      : []),
    ...countHeaders.map((header, i) => [header, counts(m.summary)[i]]),
    ["تعداد هنرجویان با سابقه جلسه", m.summary.students],
    ["نرخ حضور (درصد)", m.summary.attendanceRate],
    ["ثبت حضور · کل نفرـجلسه", attendanceReview.expected],
    ["ثبت حضور · ثبت‌شده", attendanceReview.recorded],
    ["ثبت حضور · تعیین‌نشده", attendanceReview.unknown],
    [
      "تکمیل ثبت حضور (درصد؛ متفاوت از نرخ حضور)",
      attendanceReview.completionRate,
    ],
    [
      "جلسات با حضور ناتمام",
      attendanceReview.partialSessions + attendanceReview.unrecordedSessions,
    ],
    ["جلسات فاقد مشاهدهٔ حضور", attendanceReview.emptyRosterSessions],
    [
      "مبنای تکمیل حضور",
      "فقط جلسات ثبت‌شده؛ حاضر، تأخیر، غایب و مرخصی ثبت‌شده‌اند. جلسهٔ فاقد مشاهده در درصد محاسبه نمی‌شود.",
    ],
    ...(academicReview.rows.length
      ? [
          ["ارزشیابی رسمی · کامل", academicReview.totals.complete],
          ["ارزشیابی رسمی · ناقص", academicReview.totals.incomplete],
          ["ارزشیابی رسمی · قبول", academicReview.totals.passed],
          [
            "ارزشیابی رسمی · نیازمند جبران",
            academicReview.totals.needsCompensation,
          ],
          [
            "ارزشیابی رسمی · بدون معیار قبولی",
            academicReview.totals.unclassified,
          ],
          [
            "مبنای خلاصهٔ ارزشیابی",
            "وضعیت فعلی نمرات رسمی سال در زمان تهیهٔ گزارش؛ ناقص به معنی مردودی نیست. درصد قبولی فقط از نتایج کامل و دارای معیار قبولی است. واحدهای کار مستقل‌اند؛ نمرهٔ تجمیعی پودمان یا درس برای آن‌ها ساخته نمی‌شود.",
          ],
        ]
      : []),
    ...(academicReview.totals.unconfiguredRecords
      ? [
          [
            "ساختار ارزشیابی نیازمند بررسی",
            academicReview.totals.unconfiguredRecords +
              " پرونده فاقد ساختار پودمان یا واحد کار است؛ کامل فرض نشده است.",
          ],
        ]
      : []),
    ...(academicReview.totals.excludedLegacyRecords
      ? [
          [
            "روش قدیمی واحدی",
            "سوابق روش قدیمی واحدی، نمرهٔ رسمی پودمان نیستند و در خلاصهٔ رسمی شمارش نمی‌شوند.",
          ],
        ]
      : []),
    ["ثبت‌های فعالیت", m.summary.recordedMarks],
    ...((m.technicalGrades || []).some(
      (grade) => grade.method === "modular" && !grade.unitBased,
    )
      ? [
          [
            "واحد کار در روش نمره‌دهی پودمان",
            "در روش ثبت نمره برای پودمان، واحدهای کار جزئیات آموزشی‌اند؛ نتیجهٔ رسمی از مستمر و شایستگی پودمان محاسبه می‌شود و نمرهٔ ترکیبی واحد کار خالی است.",
          ],
        ]
      : []),
    ...((m.technicalGrades || []).some((grade) => grade.unitBased)
      ? [
          [
            "ارزشیابی مستقل واحدهای کار",
            "در روش ثبت نمره برای واحد کار، نمرهٔ هر واحد از مستمر و شایستگی خودش محاسبه می‌شود؛ پودمان و درس نمرهٔ تجمیعی ندارند. این نمرات در تمام سال تحصیلی مشترک‌اند.",
          ],
        ]
      : []),
    ...(m.definitions || []).map((text) => ["مبنای گزارش", text]),
    ...(m.warnings || []).map((text) => ["نیازمند بررسی", text]),
    [
      "راهنما",
      "سلول خالی یعنی ثبت‌نشده یا نامرتبط؛ صفر عدد واقعی است. این فایل گزارش است و برای بازیابی سیستم نیست.",
    ],
  ];
  sheet("خلاصه", ["عنوان", "مقدار"], metadata, [38, 95]);
  sheets[0].filter = false;
  if (m.audience === "parent")
    sheets.push(...parentPerformanceExcelSheets(m, date));
  if (attendanceReview.followup.length)
    sheet(
      "پیگیری حضور",
      [
        "کلاس",
        "کد دانش‌آموزی",
        "هنرجو",
        "جلسات",
        "غایب",
        "تأخیر",
        "تعیین‌نشده",
      ],
      attendanceReview.followup.map((student) => [
        student.className,
        String(student.code ?? ""),
        student.name,
        student.sessions,
        student.absent,
        student.late,
        student.unknown,
      ]),
    );
  if (academicReview.rows.length)
    sheet(
      "خلاصه ارزشیابی",
      [
        "کلاس",
        "درس",
        "مرحله",
        "پودمان",
        "واحد کار",
        "نوع ارزشیابی",
        "تعداد ارزشیابی",
        "کامل",
        "ناقص",
        "قبول",
        "نیازمند جبران",
        "بدون معیار قبولی",
        "تکمیل ثبت (درصد)",
        "قبولی (درصد نتایج دارای معیار)",
      ],
      academicReview.rows.map((row) => [
        row.className,
        row.lessonName,
        row.assessmentName,
        row.moduleName,
        row.unitName,
        {
          assessment: "مرحلهٔ ارزشیابی",
          module: "پودمان",
          unit: "واحد کار مستقل",
        }[row.kind],
        row.assessments,
        row.complete,
        row.incomplete,
        row.passed,
        row.needsCompensation,
        row.unclassified,
        row.completionRate,
        row.passRate,
      ]),
    );
  if (academicReview.followup.length)
    sheet(
      "پیگیری ارزشیابی",
      [
        "کلاس",
        "کد دانش‌آموزی",
        "هنرجو",
        "درس",
        "مرحله",
        "پودمان",
        "واحد کار",
        "وضعیت",
      ],
      academicReview.followup.map((row) => [
        row.className,
        String(row.studentCode ?? ""),
        row.studentName,
        row.lessonName,
        row.assessmentName,
        row.moduleName,
        row.unitName,
        row.status === "incomplete" ? "نمره ناقص" : "نیازمند جبران",
      ]),
    );
  sheet(
    "آمار روزها",
    ["تاریخ شمسی", "روز هفته", ...countHeaders, "ثبت فعالیت"],
    m.days
      .filter((d) => d.sessions > 0)
      .map((d) => [date(d.date), weekday(d.date), ...counts(d), d.markCount]),
  );
  sheet(
    "آمار هنرجویان",
    ["کلاس", "کد دانش‌آموزی", "هنرجو", ...countHeaders, "ثبت فعالیت"],
    m.students.map((s) => [
      s.className,
      String(s.code ?? ""),
      s.name,
      ...counts(s),
      s.markCount,
    ]),
  );
  sheet(
    "آمار درس‌ها",
    ["کلاس", "درس", ...countHeaders, "ثبت فعالیت"],
    m.lessons.map((l) => [
      l.className,
      l.lessonName,
      ...counts(l),
      l.markCount,
    ]),
  );
  const attendance = [],
    activities = [],
    sessions = [];
  for (const s of m.sessions) {
    const prefix = [
      date(s.date),
      weekday(s.date),
      m.academicYear,
      s.period + 1,
      s.className,
      s.lessonName,
      s.teacher,
      s.moduleName || "",
      s.unitName || "",
    ];
    sessions.push([
      ...prefix,
      ...counts({ ...s.counts, sessions: 1 }).slice(1),
      s.marks.length,
    ]);
    for (const p of s.participants) {
      // Defense in depth: never include another pupil in a parent workbook.
      if (m.audience === "parent" && p.studentId !== m.student?.id) continue;
      attendance.push([
        ...prefix,
        String(p.code ?? ""),
        p.name,
        p.attendance.label,
        p.attendance.minutes,
      ]);
      for (const score of p.scores)
        activities.push([
          ...prefix,
          String(p.code ?? ""),
          p.name,
          score.label,
          score.value,
          score.note,
        ]);
    }
  }
  const contextHeaders = [
    "تاریخ شمسی",
    "روز هفته",
    "سال تحصیلی",
    "زنگ",
    "کلاس",
    "درس",
    "دبیر",
    "پودمان",
    "واحد کار",
  ];
  sheet(
    "جلسات",
    [...contextHeaders, ...countHeaders.slice(1), "ثبت فعالیت"],
    sessions,
  );
  sheet(
    "حضور و غیاب",
    [...contextHeaders, "کد دانش‌آموزی", "هنرجو", "وضعیت", "دقیقه تأخیر"],
    attendance,
  );
  sheet(
    "فعالیت‌ها",
    [
      ...contextHeaders,
      "کد دانش‌آموزی",
      "هنرجو",
      "نوع فعالیت",
      "نمره یا امتیاز",
      "یادداشت",
    ],
    activities,
  );
  const eligible = (rows) =>
    (rows || []).filter(
      (g) => m.audience !== "parent" || g.studentId === m.student?.id,
    );
  if (m.annualGrades?.length) {
    const grades = eligible(m.annualGrades),
      hasVocational = grades.some((grade) => !grade.general);
    const rows = [];
    for (const g of grades) {
      const identity = [
        g.className,
        String(g.studentCode ?? ""),
        g.studentName,
        g.lessonName,
        g.general ? "عمومی" : "کاردانش",
      ];
      for (const c of g.components) {
        const theory = globalThis.EduReportGrades.directForWorkbook(c.theory);
        const weight = g.general
          ? { practical: null, theory: null }
          : globalThis.EduReportGrades.weightsForPractical(c.practicalWeight);
        rows.push([
          ...identity,
          m.academicYear,
          stageLabel(c),
          globalThis.EduReportGrades.practicalForResult(c, {
            workbook: true,
            ...g.practicalPresentation,
          }),
          theory,
          weight.practical,
          weight.theory,
          g.general
            ? theory
            : globalThis.EduReportGrades.assessmentFinalForReport(
                c,
                safe,
                g.practicalPresentation,
                { workbook: true },
              ),
          resultLabel(c),
          ...(hasVocational
            ? [
                g.general
                  ? null
                  : globalThis.EduReportGrades.exactAssessmentForWorkbook(c),
              ]
            : []),
        ]);
      }
    }
    const identityHeaders = [
      "کلاس",
      "کد دانش‌آموزی",
      "هنرجو",
      "درس",
      "نوع درس",
    ];
    const gradeHeaders = [
      ...identityHeaders,
      "سال تحصیلی",
      "مرحله",
      "عملی (نمایشی)",
      "نظری",
      "وزن عملی (%)",
      "وزن نظری (%)",
      "نمره مرحله",
      "وضعیت",
      ...(hasVocational ? ["نهایی دقیق"] : []),
    ];
    sheet(
      "امتحانات چهار مرحله",
      gradeHeaders,
      rows,
      undefined,
      hasVocational ? [gradeHeaders.length - 1] : undefined,
    );
  }
  if (m.technicalGrades?.length) {
    const totals = [],
      modules = [],
      competencyUnits = [],
      units = [];
    for (const g of eligible(m.technicalGrades)) {
      const identity = [
        g.className,
        String(g.studentCode ?? ""),
        g.studentName,
        g.lessonName,
        g.term,
        g.method === "legacy-unit"
          ? "روش قدیمی واحد کار؛ غیررسمی"
          : g.unitBased
            ? "واحد کار پودمانی سالانه"
            : "پودمانی سالانه",
      ];
      if (g.unitBased) {
        for (const module of g.modules)
          for (const unit of module.units)
            competencyUnits.push([
              ...identity,
              module.name,
              unit.name,
              unit.inputs.m,
              unit.inputs.c,
              safe(unit),
              resultLabel(unit),
            ]);
        continue;
      }
      if (g.method === "legacy-unit")
        totals.push([
          ...identity,
          safe(g),
          resultLabel(g),
          g.provisionalAverage,
        ]);
      for (const p of g.modules || [])
        modules.push([
          ...identity,
          p.name,
          safe(p),
          resultLabel(p),
          p.reason,
          p.continuous,
          p.competency,
        ]);
      for (const u of g.units || []) {
        const unitIdentity = [...identity];
        unitIdentity[4] = u.term || g.term;
        units.push([
          ...unitIdentity,
          u.moduleName,
          u.unitName,
          u.mostamar,
          u.payani,
          null,
        ]);
      }
      for (const u of g.legacyUnits || [])
        units.push([
          ...identity,
          u.moduleName,
          u.unitName,
          u.mostamar,
          u.payani,
          u.final,
        ]);
    }
    const headers = [
      "کلاس",
      "کد دانش‌آموزی",
      "هنرجو",
      "درس",
      "دامنهٔ ثبت",
      "روش",
    ];
    if (totals.length)
      sheet(
        "نتیجه فنی",
        [...headers, "نمره درس", "وضعیت", "میانگین موقت روش قدیمی"],
        totals,
      );
    if (modules.length)
      sheet(
        "پودمان‌ها",
        [
          ...headers,
          "پودمان",
          "نمره",
          "وضعیت",
          "توضیح",
          "مستمر پودمان",
          "شایستگی",
        ],
        modules,
      );
    if (units.length)
      sheet(
        "واحدهای کار",
        [...headers, "پودمان", "واحد کار", "مستمر", "پایانی", "نمره ترکیبی"],
        units,
      );
    if (competencyUnits.length)
      sheet(
        "واحدهای کار پودمانی",
        [
          ...headers,
          "پودمان",
          "واحد کار",
          "مستمر",
          "شایستگی",
          "نتیجه واحد",
          "وضعیت واحد",
        ],
        competencyUnits,
      );
  }
  const reportTitle = m.studentReport
    ? "دانش‌آموز"
    : {
        daily: "روزانه",
        weekly: "هفتگی",
        monthly: "ماهانه",
        annual: "سال تحصیلی",
      }[m.mode];
  const schoolScope =
    "فیلتر محدوده — مدرسه: " +
    m.school.name +
    "  |  کلاس: " +
    (m.class?.name || "همه کلاس‌ها") +
    (m.student
      ? "  |  هنرجو: " +
        m.student.name +
        " · کد " +
        (m.student.code || "ثبت‌نشده")
      : "");
  const dateScope =
    "فیلتر زمانی — بازه: " +
    date(m.start) +
    " تا " +
    date(m.end) +
    "  |  سال تحصیلی: " +
    m.academicYear;
  const audience =
    m.audience === "parent" ? "ویژه اولیا؛ یک هنرجو" : "مدیریت مدرسه";
  for (const item of sheets)
    item.banner = [
      "گزارش " + reportTitle + "  |  " + item.name,
      schoolScope + "  |  " + audience,
      dateScope +
        (m.studentReport ? "  |  نمرات رسمی: کل سال تحصیلی" : "") +
        "  |  دبیر: " +
        excelTeacherName(m),
    ];
  const priority = [
    "پرونده عملکرد",
    "شواهد عملکرد",
    "حضور و غیاب",
    "پیگیری حضور",
    "فعالیت‌ها",
    "خلاصه ارزشیابی",
    "پیگیری ارزشیابی",
    "امتحانات چهار مرحله",
    "نتیجه فنی",
    "پودمان‌ها",
    "واحدهای کار",
    "واحدهای کار پودمانی",
    "آمار هنرجویان",
    "آمار درس‌ها",
    "جلسات",
    "آمار روزها",
    "خلاصه",
  ];
  return sheets
    .filter((s) => s.name === "خلاصه" || s.rows.length > 1)
    .sort((a, b) => priority.indexOf(a.name) - priority.indexOf(b.name));
}

function excelTeacherName(m) {
  const specified = String(m.author || "").trim();
  if (specified) return specified;
  const teachers = [
    ...new Set(
      (m.sessions || [])
        .map((s) => String(s.teacher || "").trim())
        .filter(Boolean),
    ),
  ];
  return teachers.length === 1
    ? teachers[0]
    : teachers.length
      ? "چند دبیر"
      : "نام دبیر ثبت نشده";
}

function excelReportFilename(m) {
  const teacher = Array.from(excelTeacherName(m), (c) =>
    c.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(c) ? "-" : c,
  )
    .join("")
    .slice(0, 70)
    .replace(/[. ]+$/g, "");
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("fa-IR-u-nu-latn", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
      timeZone: "Asia/Tehran",
    })
      .formatToParts(new Date(m.generatedAt))
      .map((p) => [p.type, p.value]),
  );
  const stamp =
    parts.year +
    "-" +
    parts.month +
    "-" +
    parts.day +
    "_" +
    parts.hour +
    "-" +
    parts.minute +
    "-" +
    parts.second;
  const type = m.studentReport
    ? "دانش‌آموز"
    : {
        daily: "روزانه",
        weekly: "هفتگی",
        monthly: "ماهانه",
        annual: "سالانه",
      }[m.mode];
  return teacher + "_" + stamp + "_گزارش-" + type + ".xlsx";
}
