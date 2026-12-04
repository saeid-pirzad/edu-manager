// Evidence from one learner's recorded sessions; never an official grade.
(function (root) {
  "use strict";
  const gradeTypes = ["mostamar", "payani", "classGrade"],
    pointTypes = ["positive", "negative", "homework", "activity"],
    labels = {
      mostamar: "مستمر",
      payani: "پایانی",
      classGrade: "نمره کلاسی",
      positive: "امتیاز مثبت",
      negative: "امتیاز منفی",
      homework: "تکلیف",
      activity: "امتیاز فعالیت",
    };

  // Decimal accumulation avoids turning 0.1 + 0.2 into a displayed or exported
  // 0.30000000000000004. Inputs stay strict numbers; strings are not coerced.
  function decimal(value) {
    const [mantissa, exponent = "0"] = String(value).toLowerCase().split("e"),
      [whole, fraction = ""] = mantissa.split(".");
    return {
      n: BigInt(whole + fraction),
      scale: fraction.length - Number(exponent),
    };
  }
  function add(target, value) {
    const item = decimal(value),
      scale = Math.max(target.scale, item.scale);
    target.n =
      target.n * 10n ** BigInt(scale - target.scale) +
      item.n * 10n ** BigInt(scale - item.scale);
    target.scale = scale;
  }
  function numeric(total) {
    const result = Number(String(total.n) + "e" + String(-total.scale));
    return Number.isFinite(result) ? result : null;
  }
  function coverage() {
    return { count: 0, numericCount: 0, missingCount: 0, invalidCount: 0 };
  }
  function bucket() {
    return {
      ...coverage(),
      sum: null,
      overflow: false,
      average: null,
      min: null,
      max: null,
      latest: null,
      decimal: { n: 0n, scale: 0 },
    };
  }
  function valueStatus(value, grade) {
    if (value == null || (typeof value === "string" && !value.trim()))
      return "missing";
    return typeof value === "number" &&
      Number.isFinite(value) &&
      value >= 0 &&
      (!grade || value <= 20)
      ? "numeric"
      : "invalid";
  }
  function accumulate(target, value, record, grade = false) {
    target.count++;
    const status = valueStatus(value, grade);
    if (status === "missing") {
      target.missingCount++;
      return;
    }
    if (status === "invalid") {
      target.invalidCount++;
      return;
    }
    target.numericCount++;
    add(target.decimal, value);
    target.min = target.min === null ? value : Math.min(target.min, value);
    target.max = target.max === null ? value : Math.max(target.max, value);
    target.latest = {
      value,
      date: record.date,
      period: record.period,
      academicTerm: record.academicTerm,
    };
  }
  function finish(target, grade = false, aggregate = false) {
    const sum = target.numericCount ? numeric(target.decimal) : null;
    if (grade)
      return {
        count: target.count,
        numericCount: target.numericCount,
        missingCount: target.missingCount,
        invalidCount: target.invalidCount,
        sum: aggregate ? null : sum,
        overflow: !aggregate && target.numericCount > 0 && sum === null,
        average:
          !aggregate && target.numericCount ? sum / target.numericCount : null,
        min: aggregate ? null : target.min,
        max: aggregate ? null : target.max,
        latest: aggregate ? null : target.latest,
      };
    return {
      count: target.count,
      numericCount: target.numericCount,
      missingCount: target.missingCount,
      invalidCount: target.invalidCount,
      sum,
      overflow: target.numericCount > 0 && sum === null,
    };
  }
  function group(identity = {}) {
    return {
      ...identity,
      sessions: 0,
      attendance: root.EduReportAttendance.emptyCounts(),
      grades: bucket(),
      byType: new Map(gradeTypes.map((type) => [type, bucket()])),
      points: Object.fromEntries(pointTypes.map((type) => [type, bucket()])),
      otherCount: 0,
      noteCount: 0,
      recordCount: 0,
      records: [],
    };
  }
  function complete(target, aggregate = false) {
    const positive = target.points.positive,
      negative = target.points.negative,
      hasPoints = positive.numericCount + negative.numericCount > 0,
      pointOverflow =
        (positive.numericCount > 0 && numeric(positive.decimal) === null) ||
        (negative.numericCount > 0 && numeric(negative.decimal) === null),
      scale = Math.max(positive.decimal.scale, negative.decimal.scale),
      net =
        hasPoints && !pointOverflow
          ? numeric({
              n:
                positive.decimal.n *
                  10n ** BigInt(scale - positive.decimal.scale) -
                negative.decimal.n *
                  10n ** BigInt(scale - negative.decimal.scale),
              scale,
            })
          : null;
    const result = {
      ...target,
      attendance: {
        ...target.attendance,
        rate: root.EduReportAttendance.attendanceRate(target.attendance),
      },
      grades: {
        ...finish(target.grades, true, aggregate),
        byType: [...target.byType]
          .filter(([, value]) => value.count > 0)
          .map(([type, value]) => ({
            type,
            label: labels[type],
            ...finish(value, true, aggregate),
          })),
      },
      ...Object.fromEntries(
        pointTypes.map((type) => [type, finish(target.points[type])]),
      ),
      netPoints: net,
      netPointsOverflow: pointOverflow || (hasPoints && net === null),
    };
    delete result.byType;
    delete result.points;
    return result;
  }
  function build(model) {
    const groups = new Map(),
      totals = group(),
      studentId = model.audience === "parent" ? model.student?.id : null,
      classId = model.class?.id;
    if (studentId && classId) {
      const sessions = (model.sessions || [])
        .map((session, index) => ({ session, index }))
        .sort(
          (a, b) =>
            String(a.session.date).localeCompare(String(b.session.date)) ||
            a.session.period - b.session.period ||
            String(a.session.id).localeCompare(String(b.session.id)) ||
            a.index - b.index,
        );
      for (const { session } of sessions) {
        if (session.classId !== classId) continue;
        const participant = (session.participants || []).find(
          (item) => item.studentId === studentId,
        );
        if (!participant) continue;
        // IDs, never lesson labels, determine which observations can be joined.
        const lessonId = session.lessonId || "",
          key = JSON.stringify([classId, lessonId || session.id]);
        if (!groups.has(key))
          groups.set(
            key,
            group({
              classId,
              className: session.className || model.class.name || "",
              lessonId,
              lessonName: session.lessonName || "درس فاقد تعریف",
            }),
          );
        const lesson = groups.get(key),
          status = participant.attendance?.status,
          observation = root.EduReportAttendance.normalize(
            status === "late" && participant.attendance.minutes != null
              ? "late:" + participant.attendance.minutes
              : status,
          );
        for (const target of [lesson, totals]) {
          target.sessions++;
          root.EduReportAttendance.tally(target.attendance, observation);
        }
        for (const score of participant.scores || []) {
          const record = {
            sessionId: session.id,
            date: session.date,
            period: session.period,
            academicTerm: session.academicTerm || model.academicTerm || "",
            moduleName: session.moduleName || "",
            unitName: session.unitName || "",
            type: score.type,
            label: labels[score.type] || score.label || "ثبت دیگر",
            value: score.value ?? null,
            valueStatus: gradeTypes.includes(score.type)
              ? valueStatus(score.value, true)
              : pointTypes.includes(score.type)
                ? valueStatus(score.value, false)
                : "unclassified",
            note: String(score.note || ""),
          };
          lesson.records.push(record);
          for (const target of [lesson, totals]) {
            target.recordCount++;
            if (record.note.trim()) target.noteCount++;
            if (gradeTypes.includes(score.type)) {
              accumulate(target.grades, score.value, record, true);
              accumulate(
                target.byType.get(score.type),
                score.value,
                record,
                true,
              );
            } else if (pointTypes.includes(score.type))
              accumulate(target.points[score.type], score.value, record);
            else target.otherCount++;
          }
        }
      }
    }
    return {
      lessons: [...groups.values()].map((item) => complete(item)),
      totals: complete(totals, true),
      definitions: [
        "این پرونده فقط شواهد ثبت‌شدهٔ همین هنرجو را در بازهٔ گزارش نشان می‌دهد؛ نبود ثبت، نمرهٔ صفر یا ضعف عملکرد نیست.",
        "نمره‌های کلاسی، مستمر و پایانیِ جلسات از ۲۰ هستند؛ میانگین فقط از مقدارهای عددی معتبر همان درس محاسبه می‌شود و نمرهٔ رسمی کارنامه نیست.",
        "خالص امتیاز، مجموع مثبت‌ها منهای مجموع منفی‌های عددی است؛ بدون ضریب‌گذاری، نمرهٔ پیشنهادی یا اثر خودکار بر کارنامه. امتیاز تکلیف و فعالیت جداست.",
        "حاضر شامل تأخیر است؛ تأخیر زیرمجموعهٔ حاضر است. مرخصی و حضور تعیین‌نشده در نرخ حضور محاسبه نمی‌شوند.",
        "ثبت بدون مقدار و مقدار نامعتبر در تعداد ثبت‌ها حفظ می‌شوند ولی در جمع و میانگین وارد نمی‌شوند؛ صفر عدد معتبر است.",
      ],
    };
  }
  root.EduReportParentPerformance = Object.freeze({ build });
})(globalThis);
