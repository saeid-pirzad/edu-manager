(function (root) {
  "use strict";

  const DAY_MS = 24 * 60 * 60 * 1000,
    MAX_MARKERS = 5000,
    reasons = Object.freeze({
      exam: "امتحانات",
      official_holiday: "تعطیلی رسمی",
      other: "علت خاص",
    }),
    fields = new Set([
      "id",
      "date",
      "period",
      "schoolId",
      "classId",
      "lessonId",
      "recordedAt",
      "reason",
      "reasonDetail",
    ]),
    sessionFields = new Set([
      "id",
      "date",
      "period",
      "schoolId",
      "classId",
      "lessonId",
      "scheduledLessonId",
      "scheduledLessonName",
      "poudmanId",
      "unitId",
      "attendance",
      "scores",
      "roster",
    ]);
  const identityKey = (value) =>
    [
      value.date,
      value.period,
      value.schoolId,
      value.classId,
      value.lessonId,
    ].join("|");
  const slotKey = (value) => value.date + "|" + value.period;
  // Opening a session freezes its roster but does not record attendance or
  // activity. Be deliberately conservative before offering to replace that
  // placeholder: even an orphan/invalid attendance key or unknown field must
  // protect the record from being treated as empty.
  function isEmptySession(session) {
    if (!isDataObject(session)) return false;
    const descriptors = Object.getOwnPropertyDescriptors(session);
    if (
      Reflect.ownKeys(descriptors).some(
        (key) =>
          !sessionFields.has(key) || !Object.hasOwn(descriptors[key], "value"),
      ) ||
      ![session.id, session.schoolId, session.classId, session.lessonId].every(
        isSafeRecordId,
      ) ||
      ((Object.hasOwn(session, "scheduledLessonId") ||
        Object.hasOwn(session, "scheduledLessonName")) &&
        (!isSafeRecordId(session.scheduledLessonId) ||
          session.scheduledLessonId === session.lessonId ||
          typeof session.scheduledLessonName !== "string" ||
          !session.scheduledLessonName.trim() ||
          session.scheduledLessonName.length > 10000)) ||
      !root.EduAcademicYear.validDate(session.date) ||
      !Number.isInteger(session.period) ||
      session.period < 0 ||
      session.period > 11 ||
      ![session.poudmanId, session.unitId].every(
        (value) => value === undefined || value === null || value === "",
      ) ||
      !isDataObject(session.attendance) ||
      Object.prototype.toString.call(session.attendance) !==
        "[object Object]" ||
      Reflect.ownKeys(session.attendance).length !== 0 ||
      !Array.isArray(session.scores) ||
      session.scores.length !== 0 ||
      Reflect.ownKeys(session.scores).length !== 1 ||
      (Object.hasOwn(session, "roster") && !Array.isArray(session.roster))
    )
      return false;
    return true;
  }
  function invalidMarkers(message = "فهرست جلسات برگزارنشده معتبر نیست.") {
    const error = Error(message);
    error.code = "ATTENDANCE_REMINDER_MARKERS_INVALID";
    throw error;
  }
  function normalizeReason(reason, reasonDetail = "") {
    if (typeof reason !== "string" || !Object.hasOwn(reasons, reason))
      invalidMarkers("علت برگزارنشدن جلسه را انتخاب کنید.");
    if (typeof reasonDetail !== "string")
      invalidMarkers("توضیح علت برگزارنشدن جلسه معتبر نیست.");
    reasonDetail = reasonDetail.trim();
    if (Array.from(reasonDetail).length > 500)
      invalidMarkers("توضیح علت نباید بیش از ۵۰۰ نویسه باشد.");
    if (reason === "other" && !reasonDetail)
      invalidMarkers("توضیح علت خاص را وارد کنید.");
    return { reason, reasonDetail };
  }
  function validateMarkers(markers) {
    if (markers === undefined) return true;
    if (!Array.isArray(markers) || markers.length > MAX_MARKERS)
      invalidMarkers();
    const ids = new Set(),
      identities = new Set();
    for (const marker of markers) {
      if (!isDataObject(marker)) invalidMarkers();
      const descriptors = Object.getOwnPropertyDescriptors(marker);
      if (
        Reflect.ownKeys(descriptors).some(
          (key) =>
            !fields.has(key) || !Object.hasOwn(descriptors[key], "value"),
        ) ||
        ![marker.id, marker.schoolId, marker.classId, marker.lessonId].every(
          isSafeRecordId,
        ) ||
        !root.EduAcademicYear.validDate(marker.date) ||
        !Number.isInteger(marker.period) ||
        marker.period < 0 ||
        marker.period > 11 ||
        typeof marker.recordedAt !== "string" ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(
          marker.recordedAt,
        ) ||
        !Number.isFinite(Date.parse(marker.recordedAt)) ||
        new Date(marker.recordedAt).toISOString().slice(0, 19) !==
          marker.recordedAt.slice(0, 19)
      )
        invalidMarkers();
      const hasReason = Object.hasOwn(descriptors, "reason"),
        hasDetail = Object.hasOwn(descriptors, "reasonDetail");
      if (hasDetail && !hasReason) invalidMarkers();
      if (hasReason) {
        if (hasDetail && typeof descriptors.reasonDetail.value !== "string")
          invalidMarkers();
        normalizeReason(
          descriptors.reason.value,
          hasDetail ? descriptors.reasonDetail.value : "",
        );
      }
      const key = identityKey(marker);
      if (ids.has(marker.id) || identities.has(key)) invalidMarkers();
      ids.add(marker.id);
      identities.add(key);
    }
    return true;
  }
  function classIndex(data) {
    return new Map(
      (data.schools || []).flatMap((school) =>
        school.classes.map((classroom) => [
          classroom.id,
          {
            school,
            classroom,
            lessons: new Map(
              classroom.lessons.map((lesson) => [lesson.id, lesson]),
            ),
          },
        ]),
      ),
    );
  }
  function attendanceProgress(session, classroom) {
    const roster = Array.isArray(session.roster)
        ? session.roster
        : [
            ...(classroom?.students || []),
            ...(classroom?.archivedStudents || []),
          ],
      members = new Set(roster.map((student) => student.id));
    let unknown = 0;
    for (const id of members) {
      const value = Object.hasOwn(session.attendance || {}, id)
        ? session.attendance[id]
        : "";
      if (!/^(present|absent|leave|late(?::\d{1,3})?)$/.test(value)) unknown++;
    }
    return { unknown, total: members.size };
  }
  function build(
    source,
    {
      year = source.settings.academicYear,
      today,
      workspaceId,
      parts = [],
    } = {},
  ) {
    if (!root.EduAcademicYear.validDate(today) || !isSafeRecordId(workspaceId))
      throw Error("تاریخ یا سال تحصیلی مبنای یادآوری حضور معتبر نیست.");
    year = root.EduAcademicYear.normalize(year);
    const bounds = root.EduAcademicYear.range(year),
      yesterday = new Date(Date.parse(today + "T00:00:00.000Z") - DAY_MS)
        .toISOString()
        .slice(0, 10),
      start = bounds.start,
      end = yesterday < bounds.end ? yesterday : bounds.end,
      items = [];
    if (end < start) return { start, end, items, scannedDays: 0 };
    const sources = new Map([[workspaceId, source]]);
    for (const part of parts) {
      const partYear = part.period?.year || part.data?.settings?.academicYear;
      if (partYear !== year || sources.has(part.period.id)) continue;
      if (!isSafeRecordId(part.period.id))
        throw Error("شناسهٔ سال تحصیلی سوابق حضور معتبر نیست.");
      sources.set(part.period.id, part.data);
    }
    const actual = new Map(),
      dismissed = new Set();
    for (const [sourcePeriodId, data] of sources) {
      validateMarkers(data.notHeldSessions);
      for (const marker of data.notHeldSessions || [])
        dismissed.add(identityKey(marker));
      const classes = classIndex(data);
      for (const session of data.sessions || []) {
        if (session.date < start || session.date > end) continue;
        const found = classes.get(session.classId),
          lesson = found?.lessons.get(session.lessonId),
          item = {
            date: session.date,
            day:
              (new Date(session.date + "T00:00:00.000Z").getUTCDay() + 1) % 7,
            period: session.period,
            schoolId: session.schoolId,
            classId: session.classId,
            lessonId: session.lessonId,
            ...(session.scheduledLessonId
              ? {
                  scheduledLessonId: session.scheduledLessonId,
                  scheduledLessonName: session.scheduledLessonName,
                }
              : {}),
            schoolName: found?.school.name || "مدرسه نامشخص",
            className: found?.classroom.name || "کلاس نامشخص",
            lessonName: lesson?.name || "درس نامشخص",
            sourcePeriodId,
            sessionId: session.id,
            empty: isEmptySession(session),
            ...attendanceProgress(session, found?.classroom),
          },
          key = slotKey(item);
        if (!actual.has(key)) actual.set(key, []);
        actual.get(key).push(item);
      }
    }
    // Any real session claims its physical date/bell, even if the current
    // timetable changed. A dismissal can never hide incomplete real attendance.
    for (const sessions of actual.values()) {
      sessions.sort(
        (a, b) =>
          a.sourcePeriodId.localeCompare(b.sourcePeriodId) ||
          a.sessionId.localeCompare(b.sessionId),
      );
      const first = sessions[0];
      if (sessions.length > 1)
        items.push({
          ...first,
          key: slotKey(first),
          kind: "conflict",
          unknown: sessions.reduce((sum, session) => sum + session.unknown, 0),
          total: sessions.reduce((sum, session) => sum + session.total, 0),
          sessions,
        });
      else if (first.empty || first.unknown)
        items.push({
          ...first,
          key: identityKey(first),
          kind: first.empty ? "empty" : "incomplete",
        });
    }
    const classes = classIndex(source),
      activeDays = new Set(source.activeDays ?? [0, 1, 2, 3, 4, 5]),
      periods = source.periods ?? 6;
    if (!Number.isInteger(periods) || periods < 1 || periods > 12)
      throw Error("تعداد زنگ‌های مبنای یادآوری حضور معتبر نیست.");
    let scannedDays = 0;
    for (
      let stamp = Date.parse(start + "T00:00:00.000Z");
      stamp <= Date.parse(end + "T00:00:00.000Z") && scannedDays < 366;
      stamp += DAY_MS
    ) {
      scannedDays++;
      const date = new Date(stamp).toISOString().slice(0, 10),
        day = (new Date(stamp).getUTCDay() + 1) % 7;
      if (!activeDays.has(day)) continue;
      for (let period = 0; period < periods; period++) {
        if (actual.has(slotKey({ date, period }))) continue;
        const scheduled = root.EduSessionSlots.entry(
            source,
            day,
            period,
            date,
            today,
          ),
          found = scheduled && classes.get(scheduled.classId),
          lesson = found?.lessons.get(scheduled.lessonId);
        if (!lesson || found.school.id !== scheduled.schoolId) continue;
        const item = {
          date,
          day,
          period,
          schoolId: found.school.id,
          classId: found.classroom.id,
          lessonId: lesson.id,
          schoolName: found.school.name,
          className: found.classroom.name,
          lessonName: lesson.name,
          supplemental: lesson.usage === "supplemental",
          sourcePeriodId: workspaceId,
          sessionId: "",
          unknown: found.classroom.students.length,
          total: found.classroom.students.length,
          kind: "missing",
        };
        item.key = identityKey(item);
        if (!dismissed.has(item.key)) items.push(item);
      }
    }
    items.sort((a, b) => b.date.localeCompare(a.date) || a.period - b.period);
    return { start, end, items, scannedDays };
  }
  root.EduAttendanceReminders = Object.freeze({
    reasons,
    normalizeReason,
    validateMarkers,
    isEmptySession,
    build,
  });
})(globalThis);
