"use strict";

// Pure workbook projection. The application supplies report calculations and
// scoped selectors; this service has no access to live workspace or DOM state.
globalThis.EduKarnamehExcel = function ({
  grades: EduReportGrades,
  annualGradeRows,
  annualModularLesson,
  annualTechnicalRows,
  assertAnnualLessonCompatibility,
  assessmentWeights,
  finalText,
  lessons: karnamehLessons,
  students: karnamehReportStudents,
  ownScoreRecord,
}) {
  function sheets({
    parts = [],
    schoolId,
    classroom,
    studentId = "",
    lessonId = "",
    year,
    generatedAt,
  } = {}) {
    if (!year || !schoolId || !classroom?.id)
      throw Error("برای دریافت اکسل، سال تحصیلی، مدرسه و کلاس را انتخاب کنید.");
    const scoped = parts.filter(
      (part) =>
        part.period?.year === year &&
        (part.period.scope === "academic-year" ||
          ["اول", "دوم"].includes(part.period.term)),
    );
    const annual = scoped.some((part) => part.period.scope === "academic-year");
    if (
      (annual && scoped.length !== 1) ||
      new Set(scoped.map((part) => part.period.term)).size !== scoped.length
    )
      throw Error(
        "اطلاعات نوبت‌های سال تکراری است؛ کارنامه را دوباره باز کنید.",
      );
    const locate = (part) =>
        part.data.schools.find((school) => school.id === schoolId),
      school = scoped
        .map(locate)
        .find((item) => item?.classes.some((c) => c.id === classroom.id));
    if (!school)
      throw Error("کلاس در مدرسه و سال تحصیلی انتخاب‌شده موجود نیست.");
    const prepared = new Date(generatedAt);
    if (!Number.isFinite(prepared.getTime()))
      throw Error("زمان تهیهٔ اکسل معتبر نیست.");
    const students = karnamehReportStudents(classroom).filter(
      (student) => !studentId || student.id === studentId,
    );
    if (studentId && !students.length)
      throw Error("هنرجو در کلاس انتخاب‌شده موجود نیست.");
    assertAnnualLessonCompatibility(scoped, schoolId, classroom.id);
    const annualLessons = karnamehLessons(scoped, schoolId, classroom);
    if (lessonId && !annualLessons.some((lesson) => lesson.id === lessonId))
      throw Error("درس انتخاب‌شده در اطلاعات سال تحصیلی این کلاس موجود نیست.");
    const lessons = lessonId
        ? annualLessons.filter((lesson) => lesson.id === lessonId)
        : annualLessons,
      teachers = [
        ...new Set(
          lessons
            .map((lesson) => String(lesson.teacher || "").trim())
            .filter(Boolean),
        ),
      ],
      active = new Set(classroom.students.map((student) => student.id)),
      member = (student) => (active.has(student.id) ? "فعال" : "بایگانی"),
      finite = (value) =>
        typeof value === "number" && Number.isFinite(value) ? value : null,
      result = (value) => EduReportGrades.finalForWorkbook(value, finalText),
      status = (value) =>
        value?.complete !== true
          ? "ناقص"
          : value.passed === false
            ? "نیازمند جبران"
            : value.passed === true
              ? "قبول"
              : "تکمیل",
      identity = (student, lesson) => [
        String(student.code ?? ""),
        student.name,
        member(student),
        lesson.name,
        String(lesson.teacher || ""),
      ],
      preparedAt = new Intl.DateTimeFormat("fa-IR", {
        calendar: "persian",
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Asia/Tehran",
      }).format(prepared),
      scope =
        (studentId
          ? "هنرجو: " +
            students[0].name +
            " · کد " +
            String(students[0].code ?? "")
          : "تمام هنرجویان کلاس؛ فعال و بایگانی") +
        (lessonId ? " · درس: " + lessons[0].name : ""),
      banner = [
        "کارنامهٔ نمرات · " + classroom.name,
        "مدرسه: " + school.name + " | سال تحصیلی: " + year,
        "محدوده: " + scope,
        "تهیه‌شده در " +
          preparedAt +
          " | دبیر: " +
          (teachers.join("، ") || "ثبت‌نشده"),
      ],
      sheets = [],
      sheet = (name, headers, rows, widths, generalColumns = []) => {
        sheets.push({
          name,
          rows: [headers, ...rows],
          widths,
          banner: [...banner],
          ...(generalColumns.length
            ? {
                columnStyles: headers.map((header) =>
                  generalColumns.includes(header)
                    ? { format: "general" }
                    : null,
                ),
              }
            : {}),
        });
      };
    sheet(
      "مشخصات و راهنما",
      ["عنوان", "مقدار"],
      [
        [
          "نوع گزارش",
          "کارنامهٔ نمرات سال تحصیلی؛ مراحل امتحان، نمرات پودمان و واحدهای کار مستقل",
        ],
        ["مدرسه", school.name],
        ["کلاس", classroom.name],
        ["سال تحصیلی", String(year)],
        ["محدوده", scope],
        ["تعداد هنرجویان انتخاب‌شده", students.length],
        [
          annual ? "محدودهٔ زمانی" : "نوبت اول",
          annual
            ? "تمام سال تحصیلی"
            : scoped.some((part) => part.period.term === "اول")
              ? "موجود"
              : "موجود نیست؛ نمرات این نوبت خالی‌اند",
        ],
        [
          annual ? "ارزشیابی‌ها" : "نوبت دوم",
          annual
            ? "چهار مرحلهٔ مستقل در یک سال"
            : scoped.some((part) => part.period.term === "دوم")
              ? "موجود"
              : "موجود نیست؛ نمرات این نوبت خالی‌اند",
        ],
        ["دبیر", teachers.join("، ") || "ثبت‌نشده"],
        ["زمان تهیه (شمسی)", preparedAt],
        [
          "ترتیب هنرجویان",
          "ترتیب ثبت در کلاس؛ پس از هنرجویان فعال، سوابق بایگانی با وضعیت مشخص آمده‌اند.",
        ],
        [
          "نمرات کاردانش",
          "نتیجهٔ هر ارزشیابی بر اساس ضرایب درس محاسبه می‌شود.",
        ],
        ["نمرات عمومی", "هر مرحله یک نمرهٔ مستقیم از ۲۰ دارد."],
        [
          "نمرات پودمانی",
          "نمرهٔ هر پودمان از مستمر و شایستگی همان پودمان در سال تحصیلی محاسبه می‌شود.",
        ],
        [
          "نمره‌دهی واحد کار پودمانی",
          "هر واحد کار مستمر، شایستگی و نتیجهٔ مستقل خود را دارد و زیر پودمان مربوط می‌آید.",
        ],
        [
          "جزئیات واحد کار",
          "برگهٔ «جزئیات واحد کار» مربوط به ورودی‌های واحدی روش قبلی در هر نوبت است؛ نمرات مستقل روش جدید در برگهٔ «واحدهای کار پودمانی» می‌آیند. سوابق واحدی قدیمی از همان محاسبهٔ کارنامه، شامل اولویت ثبت گروهی بر جلسه، خوانده می‌شوند.",
        ],
        [
          "راهنما",
          "سلول خالی یعنی ثبت‌نشده، ناقص یا نامرتبط؛ صفر نمرهٔ واقعی است. این فایل گزارش است و برای بازیابی سیستم نیست.",
        ],
      ],
      [34, 100],
    );
    sheets[0].filter = false;
    const headers = ["کد هنرجو", "هنرجو", "وضعیت عضویت", "درس", "دبیر"],
      widths = [17, 27, 17, 35, 24],
      stages = EduReportGrades.stages(
        scoped.some((part) => part.period.scope === "academic-year"),
      ),
      academic = new Map(
        annualGradeRows(scoped, schoolId, classroom.id, studentId).map(
          (row) => [JSON.stringify([row.studentId, row.lessonId]), row],
        ),
      ),
      vocational = [],
      general = [],
      modular = [],
      competencyUnits = [],
      units = [],
      legacy = [];
    const legacyIds = new Set(
        lessons
          .filter(
            (lesson) =>
              lesson.gradeMode !== "kardanesh" &&
              lesson.gradingPolicy?.method !== "modular",
          )
          .map((lesson) => lesson.id),
      ),
      legacyRows = legacyIds.size
        ? annualTechnicalRows(scoped, schoolId, classroom.id, studentId).filter(
            (row) => legacyIds.has(row.lessonId),
          )
        : [],
      legacyIndex = new Map();
    for (const row of legacyRows) {
      const key = JSON.stringify([row.studentId, row.lessonId, row.term]);
      // Match Array.find's first-row priority if historical input repeats a row.
      if (!legacyIndex.has(key)) legacyIndex.set(key, row);
    }
    for (const student of students) {
      for (const lesson of lessons) {
        const prefix = identity(student, lesson);
        if (lesson.gradeMode === "kardanesh") {
          const row = academic.get(JSON.stringify([student.id, lesson.id])),
            isGeneral = lesson.gradingPolicy?.subjectType === "general",
            assessments = stages.map((stage) =>
              row?.components.find((item) =>
                item.assessmentId
                  ? item.assessmentId === stage.assessmentId
                  : item.term === stage.term && item.stage === stage.stage,
              ),
            ),
            components = assessments.flatMap((value) => {
              const theory = EduReportGrades.directForWorkbook(value?.theory);
              return isGeneral
                ? [theory]
                : [
                    EduReportGrades.practicalForResult(value, {
                      workbook: true,
                      ...row?.practicalPresentation,
                    }),
                    theory,
                    EduReportGrades.assessmentFinalForReport(
                      value,
                      result,
                      row?.practicalPresentation,
                      { workbook: true },
                    ),
                  ];
            });
          if (isGeneral) general.push([...prefix, ...components]);
          else {
            const weights = assessmentWeights(lesson);
            vocational.push([
              ...prefix,
              weights.practical,
              weights.theory,
              ...components,
              ...assessments.map((value) =>
                value?.passed === false && value.reason
                  ? status(value) + " — " + value.reason
                  : status(value),
              ),
            ]);
          }
        } else if (lesson.gradingPolicy?.method === "modular") {
          const merged = annualModularLesson(
              scoped,
              schoolId,
              classroom.id,
              lesson,
              student.id,
            ),
            grade = EduReportGrades.modular(merged, student.id);
          for (const pod of lesson.poudmans) {
            const raw = ownScoreRecord(
                merged.poudmans.find((item) => item.id === pod.id)?.podScores,
                student.id,
              ),
              value = grade.modules.find((item) => item.id === pod.id);
            if (grade.unitBased) {
              for (const unit of value.units)
                competencyUnits.push([
                  ...prefix,
                  pod.name,
                  unit.name,
                  finite(unit.inputs.m),
                  finite(unit.inputs.c),
                  result(unit),
                  status(unit),
                ]);
              continue;
            }
            modular.push([
              ...prefix,
              pod.name,
              finite(raw.m),
              finite(raw.c),
              result(value),
              status(value),
            ]);
          }
          for (const term of grade.unitBased
            ? []
            : annual
              ? ["سالانه"]
              : ["اول", "دوم"]) {
            const part = annual
                ? scoped[0]
                : scoped.find((item) => item.period.term === term),
              course =
                part &&
                locate(part)
                  ?.classes.find((item) => item.id === classroom.id)
                  ?.lessons.find((item) => item.id === lesson.id);
            for (const pod of course?.poudmans || [])
              for (const unit of pod.units || []) {
                const raw = ownScoreRecord(unit.unitScores, student.id),
                  m = finite(raw.m),
                  p = finite(raw.p);
                if (m !== null || p !== null)
                  units.push([...prefix, term, pod.name, unit.name, m, p]);
              }
          }
        } else {
          for (const term of annual ? ["سالانه"] : ["اول", "دوم"]) {
            const row = legacyIndex.get(
              JSON.stringify([student.id, lesson.id, term]),
            );
            if (row)
              for (const unit of row.legacyUnits?.length
                ? row.legacyUnits
                : [null])
                legacy.push([
                  ...prefix,
                  term,
                  unit?.moduleName || "",
                  unit?.unitName || "",
                  finite(unit?.mostamar),
                  finite(unit?.payani),
                  finite(unit?.final),
                  result(row),
                  status(row),
                ]);
          }
        }
      }
    }
    if (vocational.length) {
      const gradeColumns = stages.flatMap((stage) => [
        stage.label + " · عملی (نمایشی)",
        stage.label + " · نظری",
        stage.label + " · نتیجه",
      ]);
      sheet(
        "کاردانش",
        [
          ...headers,
          "سهم عملی (%)",
          "سهم نظری (%)",
          ...gradeColumns,
          ...stages.map((stage) => "وضعیت · " + stage.label),
        ],
        vocational,
        [
          ...widths,
          17,
          17,
          ...stages.flatMap(() => [22, 22, 22]),
          ...stages.map(() => 35),
        ],
        gradeColumns,
      );
    }
    if (general.length) {
      const gradeColumns = stages.map((stage) => stage.label + " · نمره");
      sheet(
        "عمومی",
        [...headers, ...gradeColumns],
        general,
        [...widths, ...Array(4).fill(24)],
        gradeColumns,
      );
    }
    if (modular.length)
      sheet(
        "پودمانی",
        [
          ...headers,
          "پودمان",
          "مستمر پودمان",
          "شایستگی",
          "نتیجه پودمان",
          "وضعیت پودمان",
        ],
        modular,
        [...widths, 32, 19, 16, 19, 23],
        ["مستمر پودمان", "شایستگی", "نتیجه پودمان"],
      );
    if (units.length)
      sheet(
        "جزئیات واحد کار",
        [...headers, "نوبت", "پودمان", "واحد کار", "مستمر واحد", "پایانی واحد"],
        units,
        [...widths, 14, 28, 30, 19, 19],
        ["مستمر واحد", "پایانی واحد"],
      );
    if (competencyUnits.length)
      sheet(
        "واحدهای کار پودمانی",
        [
          ...headers,
          "پودمان",
          "واحد کار",
          "مستمر واحد",
          "شایستگی واحد",
          "نتیجه واحد",
          "وضعیت واحد",
        ],
        competencyUnits,
        [...widths, 28, 30, 19, 19, 19, 23],
        ["مستمر واحد", "شایستگی واحد", "نتیجه واحد"],
      );
    if (legacy.length)
      sheet(
        "سوابق واحدی",
        [
          ...headers,
          "نوبت",
          "پودمان",
          "واحد کار",
          "مستمر",
          "پایانی",
          "نتیجه واحد",
          "نتیجه درس در نوبت",
          "وضعیت درس در نوبت",
        ],
        legacy,
        [...widths, 14, 28, 30, 18, 18, 20, 23, 23],
        ["مستمر", "پایانی", "نتیجه واحد", "نتیجه درس در نوبت"],
      );
    return [...sheets.slice(1), sheets[0]];
  }
  return Object.freeze({ sheets });
};
