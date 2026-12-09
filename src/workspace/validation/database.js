function refreshAcademicYearWarnings(d) {
  const outsideYearWarningPrefix = "جلسات خارج از سال تحصیلی:",
    warnings = [...(d.migrationWarnings || [])].filter(
      (warning) =>
        typeof warning !== "string" ||
        !warning.startsWith(outsideYearWarningPrefix),
    ),
    sessions = d.sessions || [],
    yearRange = sessions.length
      ? EduAcademicYear.range(d.settings.academicYear)
      : null,
    outsideYearSessions = sessions.filter(
      (session) =>
        !EduAcademicYear.validDate(session.date) ||
        session.date < yearRange.start ||
        session.date > yearRange.end,
    ).length;
  if (outsideYearSessions)
    warnings.push(
      outsideYearWarningPrefix +
        " " +
        outsideYearSessions.toLocaleString("fa-IR") +
        " جلسه خارج از بازهٔ «" +
        d.settings.academicYear +
        "» است؛ سوابق قبلی بدون تغییر حفظ شده‌اند.",
    );
  d.migrationWarnings = [...new Set(warnings)];
  return d.migrationWarnings;
}

function knownStudents(c) {
  return [...c.students, ...(c.archivedStudents || [])];
}

function validateV24(d) {
  if (
    d.schemaVersion !== undefined &&
    (!Number.isInteger(d.schemaVersion) ||
      d.schemaVersion > 27 ||
      d.schemaVersion < 22)
  )
    throw Error("نسخه ساختار داده پشتیبانی نمی‌شود.");
  old.validateDB(d);
  if (d.schemaVersion === 27)
    EduAcademicYearModel.validate(d, {
      id: "validation",
      scope: "academic-year",
      year: d.settings.academicYear,
      revision: 1,
      closed: false,
    });
  if (d.notHeldSessions !== undefined) {
    if (!Array.isArray(d.notHeldSessions))
      throw Error("فهرست جلسات برگزارنشده معتبر نیست.");
    const validateMarkers = globalThis.EduAttendanceReminders?.validateMarkers;
    if (typeof validateMarkers === "function")
      validateMarkers(d.notHeldSessions);
    else if (d.notHeldSessions.length)
      throw Error(
        "اعتبارسنجی جلسات برگزارنشده آماده نیست؛ اطلاعات تغییر نکرد.",
      );
  }
  if (
    d.settings?.academicYear !== undefined &&
    EduAcademicYear.normalize(d.settings.academicYear) !==
      d.settings.academicYear
  )
    throw Error("سال تحصیلی باید با قالب یکسان مانند 1405-1406 ذخیره شود.");
  if (
    d.settings?.academicTerm !== undefined &&
    (typeof d.settings.academicTerm !== "string" ||
      d.settings.academicTerm.length > 60)
  )
    throw Error("نوبت تحصیلی معتبر نیست.");
  const classStudentIds = new Map();
  for (const s of d.schools)
    for (const c of s.classes) {
      const students = knownStudents(c),
        ids = new Set(students.map((st) => st.id)),
        codes = new Set();
      classStudentIds.set(c.id, ids);
      for (const st of students) {
        if (st.code !== undefined && typeof st.code !== "string")
          throw Error("کد دانش‌آموز نامعتبر است.");
        if (st.code) {
          if (codes.has(st.code))
            throw Error("کد دانش‌آموز در کلاس تکراری است.");
          codes.add(st.code);
        }
      }
      for (const l of c.lessons || []) {
        validateCourse(l, ids, d.settings?.academicYear);
        for (const id of Object.keys(l.kardaneshScores || {}))
          if (!ids.has(id))
            throw Error("نمره متعلق به دانش‌آموز ناموجود است: " + id);
        for (const p of l.poudmans)
          for (const u of p.units)
            for (const id of Object.keys(u.unitScores || {}))
              if (!ids.has(id))
                throw Error("نمره واحد متعلق به دانش‌آموز ناموجود است: " + id);
      }
    }
  for (const x of d.sessions) {
    const known = classStudentIds.get(x.classId);
    const roster = x.roster || [];
    for (const st of roster)
      if (!known.has(st.id)) throw Error("عضو جلسه در سوابق کلاس وجود ندارد.");
    const members = new Set(roster.map((st) => st.id));
    for (const id of [
      ...Object.keys(x.attendance),
      ...x.scores.map((sc) => sc.studentId),
    ])
      if (!known.has(id) || !members.has(id))
        throw Error("حضور یا نمره خارج از فهرست تاریخی جلسه است.");
  }
  return true;
}

function normalizeDB(input, { legacy = false } = {}) {
  assertSafeDataTree(input);
  if (!isDataObject(input)) throw Error("ساختار بانک اطلاعات معتبر نیست.");
  if (input?.schemaVersion > 27)
    throw Error("این بانک متعلق به نسخه جدیدتر برنامه است.");
  const d = clone(input);
  const defaults = v24DefaultDB();
  // Missing legacy containers may receive defaults; explicitly malformed JSON
  // must not turn into an apparently successful restore with empty records.
  const container = (value, fallback, valid, label) => {
    if (value === undefined) return fallback;
    if (!valid(value)) throw Error("ساختار نامعتبر: " + label);
    return value;
  };
  const studentCode = (value) => {
    // Earlier imports could store numeric codes. Convert only exact, safe
    // integers; coercing objects or booleans would hide corrupt identifiers.
    if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0)
      return String(value);
    if (typeof value !== "string") throw Error("کد دانش‌آموز نامعتبر است.");
    return value;
  };
  d.settings = Object.assign(
    {},
    defaults.settings,
    container(d.settings, {}, isDataObject, "تنظیمات"),
  );
  d.settings.academicYear = EduAcademicYear.normalize(
    d.settings.academicYear === undefined
      ? defaults.settings.academicYear
      : d.settings.academicYear,
  );
  d.masterSchedule = container(d.masterSchedule, {}, isDataObject, "برنامه");
  d.sessions = container(d.sessions, [], Array.isArray, "جلسات");
  if (d.notHeldSessions === undefined) d.notHeldSessions = [];
  d.activeDays = container(
    d.activeDays,
    defaults.activeDays,
    Array.isArray,
    "روزها",
  );
  d.periods = d.periods === undefined ? 6 : d.periods;
  const warnings = [...(d.migrationWarnings || [])],
    sessionsByClass = new Map();
  for (const session of d.sessions) {
    if (session.roster !== undefined && !Array.isArray(session.roster))
      throw Error("ساختار نامعتبر: فهرست جلسه");
    for (const st of session.roster || [])
      if (st.code !== undefined) st.code = studentCode(st.code);
    if (!sessionsByClass.has(session.classId))
      sessionsByClass.set(session.classId, []);
    sessionsByClass.get(session.classId).push(session);
  }
  for (const school of d.schools || [])
    for (const c of school.classes || []) {
      c.archivedStudents = container(
        c.archivedStudents,
        [],
        Array.isArray,
        "بایگانی هنرجویان",
      );
      c.lessons = container(c.lessons, [], Array.isArray, "دروس");
      const all = new Map(knownStudents(c).map((st) => [st.id, st]));
      for (const st of all.values())
        if (st.code !== undefined) st.code = asciiDigits(studentCode(st.code));
      const references = new Set();
      for (const l of c.lessons) {
        if (input.schemaVersion !== 27 && l.assessmentScores !== undefined)
          throw Error(
            "بانک ارزشیابی سالانه باید با ساختار نسخهٔ ۲۷ ذخیره شود.",
          );
        for (const metadata of [l.courseInfo, l.gradingPolicy])
          if (metadata?.year !== undefined)
            metadata.year = EduAcademicYear.normalize(metadata.year);
        l.gradeMode = l.gradeMode || "standard";
        if (input.schemaVersion === 27)
          EduAcademicYearModel.initializeLesson(l);
        else
          l.kardaneshScores = container(
            l.kardaneshScores,
            {},
            isDataObject,
            "نمرات درس",
          );
        l.weightMostamar = l.weightMostamar ?? 40;
        l.weightPayani = l.weightPayani ?? 60;
        for (const bank of [
          l.kardaneshScores || {},
          ...Object.values(l.assessmentScores || {}),
        ])
          for (const id of Object.keys(bank)) references.add(id);
        for (const p of l.poudmans || [])
          for (const u of p.units || []) {
            u.unitScores = container(
              u.unitScores,
              {},
              isDataObject,
              "نمرات واحد",
            );
            u.applyOptions = Object.assign(
              {
                pos: false,
                neg: false,
                hw: false,
                present: false,
                late: false,
              },
              container(u.applyOptions, {}, isDataObject, "گزینه امتیاز"),
            );
            for (const id of Object.keys(u.unitScores)) references.add(id);
            for (const id of Object.keys(u.competencyScores || {}))
              references.add(id);
          }
        deriveDualGrades(l);
      }
      for (const x of sessionsByClass.get(c.id) || []) {
        for (const st of x.roster || []) references.add(st.id);
        for (const id of Object.keys(x.attendance || {})) references.add(id);
        for (const sc of x.scores || []) references.add(sc.studentId);
      }
      if (legacy)
        for (const id of references)
          if (!all.has(id)) {
            const st = {
              id,
              name: "دانش‌آموز بازیابی‌شده (" + id + ")",
              recovered: true,
            };
            c.archivedStudents.push(st);
            all.set(id, st);
            warnings.push(
              "نام دانش‌آموز " + id + " در " + c.name + " نیازمند بررسی است.",
            );
          }
      for (const x of sessionsByClass.get(c.id) || []) {
        if (x.roster === undefined) {
          x.roster = historicalRoster(c, x);
        } else if (legacy) {
          const members = new Set(x.roster.map((st) => st.id));
          for (const id of [
            ...Object.keys(x.attendance || {}),
            ...(x.scores || []).map((sc) => sc.studentId),
          ])
            if (!members.has(id) && all.has(id)) {
              x.roster.push(clone(all.get(id)));
              members.add(id);
            }
        }
      }
    }
  d.schemaVersion = input.schemaVersion === 27 ? 27 : 26;
  d.migrationWarnings = warnings;
  refreshAcademicYearWarnings(d);
  validateV24(d);
  return d;
}
