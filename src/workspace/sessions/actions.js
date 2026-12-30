function sessionRoster(c, x) {
  return x.roster || c.students.map((st) => ({ id: st.id, name: st.name }));
}

function emptySessionRosterClass(session) {
  if (!Array.isArray(session?.roster) || session.roster.length !== 0)
    return null;
  let candidate = session;
  if (Object.hasOwn(session, "teachingLog")) {
    const descriptors = Object.getOwnPropertyDescriptors(session),
      log = descriptors.teachingLog;
    if (
      !Object.hasOwn(log, "value") ||
      !log.enumerable ||
      typeof globalThis.EduTeachingLog?.validate !== "function"
    )
      return null;
    try {
      EduTeachingLog.validate(log.value);
    } catch {
      return null;
    }
    // A validated private plan is independent of student membership. Ignore it
    // only for roster repair, preserving every other descriptor and the actual
    // stored plan. The stricter not-held/deletion predicate remains unchanged.
    delete descriptors.teachingLog;
    candidate = Object.create(Object.getPrototypeOf(session), descriptors);
  }
  if (!EduAttendanceReminders.isEmptySession(candidate)) return null;
  const cls = getClassObj(session.schoolId, session.classId);
  return Array.isArray(cls?.students) && cls.students.length ? cls : null;
}

const sessionRosterRestores = new Set();
async function restoreEmptySessionRosterV24(button) {
  const id = button?.dataset?.key;
  if (sessionRosterRestores.has(id)) return false;
  const isCurrent = preserveSessionAction(id),
    access = currentSessionEditAccess(id),
    session = getSessionById(id),
    cls = emptySessionRosterClass(session);
  if (!button?.isConnected || !access?.root.contains(button))
    throw Error(
      "کنترل فهرست مربوط به پنجرهٔ فعلی نیست؛ جلسه را دوباره باز کنید.",
    );
  if (!cls)
    throw Error(
      "دریافت فهرست فقط برای جلسهٔ بدون فهرست و بدون ثبت حضور، نمره یا فعالیت و کلاس دارای هنرجوی فعال امکان‌پذیر است.",
    );
  const roster = snapshotRoster(cls),
    signature = JSON.stringify(roster);
  sessionRosterRestores.add(id);
  try {
    if (
      !confirm(
        "فهرست " +
          roster.length.toLocaleString("fa-IR") +
          " هنرجوی فعال کلاس «" +
          cls.name +
          "» برای این جلسه ثبت شود؟ این جلسه هنوز حضور، نمره یا فعالیت ثبت‌شده ندارد.",
      )
    )
      return false;
    await flushDrafts({ strict: true });
    await writer.catch(() => {});
    assertEntityWritable();
    if (
      !isCurrent() ||
      getSessionById(id) !== session ||
      emptySessionRosterClass(session) !== cls ||
      JSON.stringify(snapshotRoster(cls)) !== signature
    )
      throw Error("جلسه یا فهرست کلاس تغییر کرده است؛ دریافت فهرست انجام نشد.");
    session.roster = roster;
    await saveDBV24({
      sessionId: id,
      action: "تکمیل فهرست هنرجویان جلسهٔ خالی",
    });
    if (isCurrent()) openSessionModal(getSessionById(id));
    return true;
  } finally {
    sessionRosterRestores.delete(id);
  }
}

function preserveSessionAction(id) {
  const editToken = assertSessionEditable(id);
  const origin = workspace.id,
    sourceData = db,
    sourceInstallation =
      typeof installationToken === "undefined" ? "" : installationToken,
    sourceConnection = connection;
  return () =>
    db === sourceData &&
    workspace.id === origin &&
    (typeof installationToken === "undefined" ? "" : installationToken) ===
      sourceInstallation &&
    connection === sourceConnection &&
    isSessionEditable(id, editToken) &&
    currentSessionId === id &&
    !periodLoading &&
    !resetBusy &&
    !connectionRetired;
}

async function toggleAttendanceV24(button, status) {
  if (button.isConnected === false)
    throw Error("کنترل حضور مربوط به صفحهٔ قبلی است؛ جلسه را دوباره باز کنید.");
  const id = currentSessionId,
    isCurrent = preserveSessionAction(id),
    session = getSessionById(id),
    wrap = button.parentElement,
    studentId = wrap?.dataset.sid;
  if (!session) throw Error("جلسه دیگر وجود ندارد.");
  const cls = findClass(session.classId);
  if (
    !cls ||
    !sessionRoster(cls, session).some((student) => student.id === studentId)
  )
    throw Error("هنرجو در فهرست این جلسه وجود ندارد.");
  if (!["present", "absent", "late", "leave"].includes(status))
    throw Error("وضعیت حضور نامعتبر است.");
  const previous = session.attendance[studentId],
    selected =
      status === "late" ? previous?.startsWith("late") : previous === status;
  let value = status;
  if (!selected && status === "late") {
    const answer = prompt("دقیقه تأخیر: عدد صحیح صفر تا ۹۹۹", "10");
    if (answer === null) return false;
    const minutes = asciiDigits(answer);
    if (!/^\d{1,3}$/.test(minutes)) throw Error("دقیقه نامعتبر است.");
    value = "late:" + Number(minutes);
  }
  assertEntityWritable();
  if (!isCurrent() || getSessionById(id) !== session)
    throw Error("جلسه یا اتصال بانک تغییر کرده است؛ حضور ثبت نشد.");
  if (selected) delete session.attendance[studentId];
  else session.attendance[studentId] = value;
  await saveDBV24({ sessionId: id, action: "ثبت حضور و غیاب هنرجو" });
  if (isCurrent() && button.isConnected !== false)
    refreshSessionAttendanceRows(getSessionById(id), studentId);
  return true;
}

const sessionScoreDeletions = new Set();
async function removeSessionScoreV24(id, index, control = null) {
  const isCurrent = preserveSessionAction(id);
  if (sessionScoreDeletions.has(id)) return false;
  const session = getSessionById(id);
  if (!session) throw Error("جلسه دیگر وجود ندارد.");
  if (!Number.isInteger(index) || index < 0 || index >= session.scores.length)
    throw Error("امتیاز انتخاب‌شده دیگر وجود ندارد.");
  const editingForm = document.querySelector("#modalBody .session-entry-form");
  const editing = editingForm && sessionScoreEdits.get(editingForm);
  if (
    editing &&
    editing.id === id &&
    Number(editing.control.dataset.index) === index
  )
    throw Error("ابتدا ویرایش این فعالیت را ذخیره یا لغو کنید.");
  if (control && !sessionActivityControlMatches(control, session, index))
    throw Error(
      "ردیف فعالیت تغییر کرده است؛ فعالیت موردنظر را دوباره انتخاب کنید.",
    );
  prepareSessionActivityRecords(session);
  const restoreFocus = captureSessionControlFocus(session);
  sessionScoreDeletions.add(id);
  try {
    session.scores.splice(index, 1);
    await saveDBV24({ sessionId: id, action: "حذف امتیاز جلسه" });
    if (isCurrent()) {
      refreshSessionActivityRecords(getSessionById(id));
      syncControlLocks();
    }
    return true;
  } finally {
    sessionScoreDeletions.delete(id);
    restoreFocus();
  }
}

function validateSessionDate(date) {
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? new Date(date + "T00:00:00.000Z")
    : null;
  if (
    !parsed ||
    !Number.isFinite(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== date
  )
    throw Error("تاریخ معتبر نیست.");
  return date;
}

function validateSessionSchedule(session) {
  EduSessionSlots.assertNotCancelled(db, session);
  EduSessionSlots.assertScheduled({ guarded: [{ value: session }] }, db);
}

function validateAcademicSessionDate(date) {
  return EduAcademicYear.assertDate(workspace.year, validateSessionDate(date));
}

let sessionDeletionBusy = false;
async function deleteSessionsV24({ id, classId, lessonId }) {
  if (sessionDeletionBusy) return false;
  sessionDeletionBusy = true;
  try {
    assertEntityWritable();
    const origin = workspace.id,
      sourceConnection = connection,
      schoolId = state.schoolId,
      selectedClass = state.classId,
      selectedLesson = state.lessonId,
      selectedSession = currentSessionId;
    const isCurrent = () =>
      workspace.id === origin &&
      connection === sourceConnection &&
      state.schoolId === schoolId &&
      state.classId === selectedClass &&
      state.lessonId === selectedLesson &&
      currentSessionId === selectedSession &&
      !periodLoading &&
      !resetBusy &&
      !connectionRetired;
    await flushDrafts({ strict: true });
    await writer.catch(() => {});
    assertEntityWritable();
    if (!isCurrent())
      throw Error("صفحه یا سال تحصیلی تغییر کرده است؛ حذف انجام نشد.");
    const sourceLesson =
      !id &&
      findClass(classId)?.lessons.find(
        (lesson) => lesson.id === lessonId && lesson.usage === "supplemental",
      );
    const matches = id
      ? (session) => session.id === id
      : (session) =>
          session.classId === classId &&
          (sourceLesson ? session.scheduledLessonId : session.lessonId) ===
            lessonId;
    const targets = db.sessions.filter(matches);
    if (!targets.length) return false;
    if (
      !confirm(
        id
          ? "آیا از حذف این جلسه مطمئن هستید؟ اطلاعات حضور، فعالیت، نمرات و یادداشت‌های تدریس آن پاک خواهد شد."
          : "⚠️ هشدار: آیا از حذف تمام جلسات این درس مطمئن هستید؟ تمام حضور و غیاب‌ها، فعالیت‌ها، نمرات و یادداشت‌های تدریس این جلسات برای همیشه پاک می‌شوند.",
      )
    )
      return false;
    db.sessions = db.sessions.filter((session) => !matches(session));
    await saveDBV24({ action: id ? "حذف جلسه" : "حذف گروهی جلسات درس" });
    if (isCurrent()) {
      if (targets.some((session) => session.id === selectedSession)) {
        closeModal();
        currentSessionId = null;
      }
      render();
    }
    return true;
  } finally {
    sessionDeletionBusy = false;
  }
}
function deleteSessionV24(id) {
  return deleteSessionsV24({ id });
}
function deleteAllSessionsV24(classId, lessonId) {
  return deleteSessionsV24({ classId, lessonId });
}

let manualSessionBusy = false;
function sessionSlotConflictError(session) {
  const school = db.schools.find((item) => item.id === session.schoolId),
    classroom = school?.classes.find((item) => item.id === session.classId),
    lesson = classroom?.lessons.find((item) => item.id === session.lessonId),
    error = Error(
      "تداخل جلسه: این زنگ قبلاً ثبت شده: " +
        (lesson?.name || "درس ثبت‌شده") +
        " · " +
        (classroom?.name || "کلاس ثبت‌شده") +
        ". ثبت قبلی را باز کنید.",
    );
  error.sessionConflictId = session.id;
  return error;
}

async function addManualSessionV24(event, lessonId) {
  event.preventDefault();
  if (manualSessionBusy) return false;
  manualSessionBusy = true;
  try {
    assertEntityWritable();
    const form = event.target,
      sourceId = form.dataset?.sessionScheduledLesson || "",
      destinationInput = form.elements?.destinationLessonId,
      destinationId = sourceId ? destinationInput?.value || "" : lessonId,
      sourceSignature = form.dataset ? JSON.stringify(form.dataset) : "",
      date = validateAcademicSessionDate(form.date.value),
      text = asciiDigits(form.period.value);
    if (sourceId && (sourceId !== lessonId || !destinationId))
      throw Error("درس مقصد همین جلسهٔ مکمل را انتخاب کنید.");
    if (!/^\d{1,2}$/.test(text) || Number(text) < 1 || Number(text) > 12)
      throw Error("شماره زنگ باید عدد صحیح یک تا دوازده باشد.");
    const period = Number(text) - 1,
      origin = workspace.id,
      sourceData = db,
      sourceInstallation =
        typeof installationToken === "undefined" ? "" : installationToken,
      sourceConnection = connection,
      selectedView = state.view,
      schoolId = state.schoolId,
      classId = state.classId,
      selectedLesson = state.lessonId,
      selectedSession = currentSessionId;
    const isCurrent = () =>
      workspace.id === origin &&
      db === sourceData &&
      (typeof installationToken === "undefined" ? "" : installationToken) ===
        sourceInstallation &&
      connection === sourceConnection &&
      state.view === selectedView &&
      state.schoolId === schoolId &&
      state.classId === classId &&
      state.lessonId === selectedLesson &&
      currentSessionId === selectedSession &&
      !periodLoading &&
      !resetBusy &&
      !connectionRetired;
    await flushDrafts({ strict: true });
    await writer.catch(() => {});
    assertEntityWritable();
    if (!isCurrent())
      throw Error("صفحه یا سال تحصیلی تغییر کرده است؛ جلسه ثبت نشد.");
    if (
      event.target.isConnected === false ||
      event.target.date.value !== date ||
      asciiDigits(event.target.period.value) !== text ||
      (sourceId &&
        (form.elements?.destinationLessonId !== destinationInput ||
          destinationInput.value !== destinationId ||
          JSON.stringify(form.dataset) !== sourceSignature))
    )
      throw Error(
        "انتخاب تاریخ یا زنگ هنگام ثبت تغییر کرده است؛ انتخاب جدید را بررسی و دوباره تلاش کنید.",
      );
    const cls = getClassObj(schoolId, classId);
    const destination = cls && getLessonObj(cls, destinationId),
      sourceLesson = sourceId && cls && getLessonObj(cls, sourceId);
    if (!destination || destination.usage === "supplemental")
      throw Error("کلاس یا درس مقصد دیگر وجود ندارد.");
    if (
      sourceId &&
      (sourceLesson?.usage !== "supplemental" ||
        selectedLesson !== sourceId ||
        form.dataset.sessionSchool !== schoolId ||
        form.dataset.sessionClass !== classId)
    )
      throw Error("زنگ مکملِ همین کلاس معتبر نیست؛ دوباره وارد درس شوید.");
    const source = sourceLesson
      ? {
          scheduledLessonId: sourceLesson.id,
          scheduledLessonName: sourceLesson.name,
        }
      : {};
    const existing = db.sessions.find(
      (session) => session.date === date && session.period === period,
    );
    if (existing) {
      if (existing.classId !== classId)
        throw sessionSlotConflictError(existing);
      if (
        existing.lessonId !== destinationId ||
        (sourceId && existing.scheduledLessonId !== sourceId)
      )
        throw sessionSlotConflictError(existing);
      // Start / continue is already an explicit request to reopen this lesson.
      if (isCurrent()) openSessionModal(existing);
      return false;
    }
    validateSessionSchedule({
      schoolId,
      classId,
      lessonId: destinationId,
      date,
      period,
      ...source,
    });
    if (!cls.students.length)
      throw Error("برای ایجاد جلسه، ابتدا هنرجویان این کلاس را ثبت کنید.");
    const session = {
      id: uid(),
      schoolId,
      classId,
      date,
      period,
      lessonId: destinationId,
      ...source,
      poudmanId: null,
      unitId: null,
      attendance: {},
      scores: [],
      roster: snapshotRoster(cls),
    };
    db.sessions.push(session);
    await saveDBV24({ sessionId: session.id, action: "ایجاد جلسه دستی" });
    if (isCurrent()) openNewSessionDialogV24(getSessionById(session.id));
    return true;
  } finally {
    manualSessionBusy = false;
  }
}

async function changeSessionDateV24(id) {
  const isCurrent = preserveSessionAction(id);
  const session = getSessionById(id);
  if (!session) throw Error("جلسه دیگر وجود ندارد.");
  const date = validateSessionDate(document.getElementById("sessDate").value);
  const periodInput = document.getElementById("sessPeriod");
  const periodText = ["number", "select-one"].includes(periodInput?.type)
    ? asciiDigits(periodInput.value)
    : String(session.period + 1);
  if (
    !/^\d{1,2}$/.test(periodText) ||
    Number(periodText) < 1 ||
    Number(periodText) > 12
  )
    throw Error("شماره زنگ باید عدد صحیح یک تا دوازده باشد.");
  const period = Number(periodText) - 1;
  if (date === session.date && period === session.period) return;
  if (date !== session.date) validateAcademicSessionDate(date);
  const conflict = db.sessions.find(
    (other) =>
      other.id !== id && other.date === date && other.period === period,
  );
  if (conflict) {
    if (conflict.classId !== session.classId)
      throw Error(
        "تداخل جلسه: این تاریخ و زنگ برای کلاس دیگری ثبت شده است؛ تغییر اعمال نشد.",
      );
    throw Error(
      "تداخل جلسه: این تاریخ و زنگ قبلاً ثبت شده است. تاریخ یا شمارهٔ زنگ دیگری انتخاب کنید؛ اطلاعات جلسه تغییر نکرد.",
    );
  }
  validateSessionSchedule({ ...session, date, period });
  session.date = date;
  session.period = period;
  await saveDBV24({ sessionId: id, action: "تغییر تاریخ یا زنگ جلسه" });
  if (isCurrent()) openSessionModal(getSessionById(id));
}

function previousSessionAttendanceV24(session) {
  const classroom = session && findClass(session.classId);
  if (!classroom) return null;
  const targetIds = new Set(
    sessionRoster(classroom, session).map((student) => student.id),
  );
  return (
    db.sessions
      .filter(
        (candidate) =>
          candidate.id !== session.id &&
          candidate.schoolId === session.schoolId &&
          candidate.classId === session.classId &&
          candidate.date === session.date &&
          candidate.period < session.period &&
          sessionRoster(classroom, candidate).some(
            (student) =>
              targetIds.has(student.id) &&
              /^(present|absent|leave|late(?::\d{1,3})?)$/.test(
                candidate.attendance?.[student.id] || "",
              ),
          ),
      )
      .sort((a, b) => b.period - a.period)[0] || null
  );
}

async function copyPreviousAttendanceV24(targetId) {
  const id = currentSessionId,
    isCurrent = preserveSessionAction(id);
  if (targetId !== id)
    throw Error("این دکمه مربوط به جلسهٔ قبلی است؛ جلسه را دوباره باز کنید.");
  const session = getSessionById(id),
    source = previousSessionAttendanceV24(session);
  if (!source)
    throw Error(
      "حضور ثبت‌شده‌ای از زنگ قبلی همین کلاس در همین روز وجود ندارد.",
    );
  const classroom = findClass(session.classId),
    sourceIds = new Set(
      sessionRoster(classroom, source).map((student) => student.id),
    );
  const updates = [];
  for (const student of sessionRoster(classroom, session)) {
    const value = source.attendance[student.id];
    if (
      session.attendance[student.id] ||
      !sourceIds.has(student.id) ||
      !/^(present|absent|leave|late(?::\d{1,3})?)$/.test(value || "")
    )
      continue;
    updates.push([student.id, value.startsWith("late") ? "present" : value]);
  }
  if (!updates.length) return false;
  assertEntityWritable();
  if (!isCurrent() || getSessionById(id) !== session)
    throw Error("جلسه یا اتصال بانک تغییر کرده است؛ حضور منتقل نشد.");
  for (const [studentId, value] of updates)
    session.attendance[studentId] = value;
  const restoreFocus = captureSessionControlFocus(session);
  try {
    await saveDBV24({
      sessionId: id,
      action: "تکمیل حضور از زنگ قبلی همین کلاس و روز",
    });
    if (isCurrent()) refreshSessionAttendanceRows(getSessionById(id));
  } finally {
    restoreFocus();
  }
  return true;
}

async function setAllAttendanceV24(statusValue, { onlyUnset = false } = {}) {
  const isCurrent = preserveSessionAction(currentSessionId);
  if (
    typeof statusValue !== "string" ||
    !/^(present|absent|leave|late(?::\d{1,3})?)$/.test(statusValue)
  )
    throw Error("وضعیت حضور نامعتبر است.");
  const x = getSessionById(currentSessionId),
    c = findClass(x?.classId);
  if (!x || !c) return;
  let changed = false;
  for (const st of sessionRoster(c, x)) {
    if (
      (onlyUnset && x.attendance[st.id]) ||
      x.attendance[st.id] === statusValue
    )
      continue;
    x.attendance[st.id] = statusValue;
    changed = true;
  }
  if (!changed) return false;
  const restoreFocus = captureSessionControlFocus(x);
  try {
    await saveDBV24({ sessionId: x.id, action: "حضور و غیاب گروهی" });
    if (isCurrent()) refreshSessionAttendanceRows(getSessionById(x.id));
  } finally {
    restoreFocus();
  }
}

async function saveSessionUnitV24() {
  const isCurrent = preserveSessionAction(currentSessionId);
  const x = getSessionById(currentSessionId);
  if (!x) return;
  const pid = document.getElementById("sessPoudman").value || null,
    unitId = document.getElementById("sessUnit").value || null;
  if (pid === x.poudmanId && unitId === x.unitId) return;
  if (x.scores.length && (!pid || !unitId)) {
    alert("جلسه دارای نمره باید پودمان و واحد معتبر داشته باشد.");
    openSessionModal(x);
    return;
  }
  const c = findClass(x.classId);
  if (!c) throw Error("کلاس جلسه دیگر وجود ندارد.");
  const l = getLessonObj(c, x.lessonId);
  if (!l) throw Error("درس جلسه دیگر وجود ندارد.");
  const p = l.poudmans.find((p) => p.id === pid),
    u = p?.units.find((u) => u.id === unitId);
  if ((pid && !p) || (unitId && !u)) throw Error("واحد نامعتبر");
  if (
    (x.scores.length || Object.keys(x.attendance).length) &&
    !confirm(
      "تغییر واحد، " +
        x.scores.length +
        " نمره/امتیاز و " +
        Object.keys(x.attendance).length +
        " وضعیت حضور این جلسه را به " +
        (u ? p.name + " / " + u.name : "بدون واحد") +
        " نسبت می‌دهد. ادامه؟ این تغییر در تاریخچه و بازگردانی ثبت می‌شود.",
    )
  ) {
    openSessionModal(x);
    return;
  }
  assertSessionEditable(x.id);
  if (!isCurrent())
    throw Error(
      "اجازهٔ ویرایش یا پنجرهٔ جلسه تغییر کرده است؛ تغییر اعمال نشد.",
    );
  x.poudmanId = pid;
  x.unitId = unitId;
  await saveDBV24({
    sessionId: x.id,
    action: "تغییر واحد جلسه با تأیید اثر بر سوابق",
  });
  if (isCurrent()) openSessionModal(getSessionById(x.id));
}

function updateSessionUnitsV24() {
  assertSessionEditable(currentSessionId);
  const x = getSessionById(currentSessionId);
  if (!x) throw Error("جلسه دیگر وجود ندارد.");
  const c = findClass(x.classId);
  if (!c) throw Error("کلاس جلسه دیگر وجود ندارد.");
  const l = getLessonObj(c, x.lessonId);
  if (!l) throw Error("درس جلسه دیگر وجود ندارد.");
  const pid = document.getElementById("sessPoudman").value,
    p = l.poudmans.find((p) => p.id === pid);
  document.getElementById("sessUnit").innerHTML =
    '<option value="">— انتخاب واحد برای اعمال تغییر —</option>' +
    (p
      ? p.units
          .map(
            (u) => '<option value="' + u.id + '">' + esc(u.name) + "</option>",
          )
          .join("")
      : "");
  return !pid ? saveSessionUnitV24() : undefined;
}

const sessionScoreForms = new WeakSet();
const sessionScoreEdits = new WeakMap();
function hasSuspendedSessionActivityDraft(form) {
  const editing = sessionScoreEdits.get(form);
  return (
    !!editing?.draftSavedState && editing.draftState !== editing.draftSavedState
  );
}
function paintSessionScoreEditing(form, editing) {
  form.dataset.activityMode = editing ? "edit" : "add";
  const label = form.querySelector("[data-session-submit-label]");
  if (label) label.textContent = editing ? "ذخیرهٔ تغییرات" : "ثبت فعالیت";
  const notice = form.querySelector("[data-session-activity-edit-notice]");
  if (notice) notice.hidden = !editing;
  const next = form.querySelector("[data-session-next]");
  if (next) next.hidden = !!editing;
  const cancel = form.querySelector(
    '[data-workspace-action="session-activity-cancel"]',
  );
  if (cancel) cancel.hidden = !editing;
}
function cancelSessionScoreEditV24(form) {
  const editing = sessionScoreEdits.get(form);
  if (!editing || sessionScoreForms.has(form)) return false;
  for (const [name, value] of Object.entries(editing.draft))
    form.elements[name].value = value;
  sessionScoreEdits.delete(form);
  if (editing.draftSavedState)
    form.dataset.savedState = editing.draftSavedState;
  else delete form.dataset.savedState;
  paintSessionScoreEditing(form, false);
  refreshSessionActivityInput(form, null, { preserveValue: true });
  return true;
}
function editSessionScoreV24(control) {
  const id = control.dataset.session;
  assertSessionEditable(id);
  const session = getSessionById(id),
    index = Number(control.dataset.index);
  if (
    !session ||
    !/^\d+$/.test(control.dataset.index) ||
    !Number.isSafeInteger(index) ||
    !sessionActivityControlMatches(control, session, index)
  )
    throw Error("فعالیت تغییر کرده است؛ موردنظر را دوباره انتخاب کنید.");
  const root = control.closest(".session-workspace"),
    form = root.querySelector(".session-entry-form");
  if (sessionScoreForms.has(form)) return false;
  const active = sessionScoreEdits.get(form);
  if (active) {
    if (active.control !== control)
      throw Error("ابتدا ویرایش فعلی را ذخیره یا لغو کنید.");
    form.elements.value.focus({ preventScroll: true });
    return false;
  }
  const score = session.scores[index];
  const editing = {
    id,
    root,
    control,
    signature: JSON.stringify(score),
    workspaceId: workspace.id,
    connection,
    installation: installationToken,
    draftSavedState: form.dataset.savedState,
    draftState: recordEditorState(form),
    draft: Object.fromEntries(
      ["studentId", "type", "value", "note"].map((name) => [
        name,
        form.elements[name].value,
      ]),
    ),
  };
  for (const name of ["studentId", "type", "value", "note"])
    form.elements[name].value = String(score[name] ?? "");
  sessionScoreEdits.set(form, editing);
  form.dataset.savedState = recordEditorState(form);
  editing.savedState = form.dataset.savedState;
  paintSessionScoreEditing(form, true);
  refreshSessionActivityInput(form);
  form.scrollIntoView({ block: "nearest", behavior: "auto" });
  form.elements.value.focus({ preventScroll: true });
  form.elements.value.select();
  return true;
}
function resolveSessionScoreEdit(form, session) {
  const editing = sessionScoreEdits.get(form);
  if (!editing) return null;
  const index = Number(editing.control.dataset.index);
  if (
    editing.id !== session.id ||
    editing.workspaceId !== workspace.id ||
    editing.connection !== connection ||
    editing.installation !== installationToken ||
    form.closest(".session-workspace") !== editing.root ||
    !Number.isSafeInteger(index) ||
    !sessionActivityControlMatches(editing.control, session, index) ||
    JSON.stringify(session.scores[index]) !== editing.signature
  )
    throw Error(
      "فعالیت یا دسترسی تغییر کرده است؛ ویرایش را لغو و دوباره انتخاب کنید.",
    );
  return { editing, index };
}
function captureSessionScoreEditing(root) {
  const form = root?.querySelector(".session-entry-form");
  const editing = form && sessionScoreEdits.get(form);
  return editing ? { ...editing, pending: sessionScoreForms.has(form) } : null;
}
function restoreSessionScoreEditing(editing, root, session) {
  if (
    !editing ||
    editing.id !== session.id ||
    editing.workspaceId !== workspace.id ||
    editing.connection !== connection ||
    editing.installation !== installationToken
  )
    return;
  const index = Number(editing.control.dataset.index);
  if (JSON.stringify(session.scores[index]) !== editing.signature) return;
  const form = root.querySelector(".session-entry-form");
  const control = root.querySelector(
    '[data-workspace-action="session-activity-edit"][data-index="' +
      index +
      '"]',
  );
  if (!form || !control) return;
  sessionScoreEdits.set(form, { ...editing, root, control });
  form.dataset.savedState = editing.savedState;
  paintSessionScoreEditing(form, true);
}
async function addSessionScoreV24(e, id) {
  e.preventDefault();
  const f = e.target;
  if (sessionScoreForms.has(f)) return false;
  sessionScoreForms.add(f);
  f.dataset.sessionActivitySaving = "true";
  const focusOrigin = document.activeElement;
  let restoreFocus = () => {},
    activityFinished = false;
  try {
    const isCurrent = preserveSessionAction(id);
    const x = getSessionById(id);
    if (!x) throw Error("جلسه دیگر وجود ندارد.");
    const c = findClass(x.classId);
    if (!c) throw Error("کلاس جلسه دیگر وجود ندارد.");
    const l = getLessonObj(c, x.lessonId);
    if (!l) throw Error("درس جلسه دیگر وجود ندارد.");
    if (f.isConnected === false || currentSessionId !== id)
      throw Error(
        "فرم فعالیت مربوط به جلسهٔ فعلی نیست؛ جلسه را دوباره باز کنید.",
      );
    const edit = resolveSessionScoreEdit(f, x);
    const submittedState = edit ? recordEditorState(f) : null;
    const submitted = Object.fromEntries(
      ["studentId", "type", "value", "note"].map((name) => [
        name,
        f[name].value,
      ]),
    );
    const type = f.type.value,
      sid = f.studentId.value;
    const note = f.note.value.trim();
    if (note.length > 10000)
      throw Error("توضیح امتیاز باید حداکثر ۱۰۰۰۰ نویسه باشد.");
    if (
      !Object.hasOwn(TYPE_LABELS, type) ||
      !sessionRoster(c, x).some((st) => st.id === sid)
    )
      throw Error("دانش‌آموز یا نوع امتیاز نامعتبر است.");
    prepareSessionActivityRecords(x);
    restoreFocus = captureSessionControlFocus(x);
    let value;
    if (type === "classGrade") {
      const parsed = parseGrade(f.value.value);
      if (!parsed.ok) throw Error(parsed.message);
      value = parsed.value;
    } else if (["mostamar", "payani"].includes(type)) {
      if (l.gradingPolicy || l.gradeMode === "kardanesh")
        throw Error("نمرات رسمی را در بخش نمرات درس ثبت کنید.");
      if (!x.poudmanId || !x.unitId)
        throw Error("ابتدا پودمان و واحد را مشخص کنید.");
      const parsed = parseGrade(f.value.value);
      if (!parsed.ok) throw Error(parsed.message);
      value = parsed.value;
      if (
        edit &&
        x.scores.some(
          (score, index) =>
            index !== edit.index &&
            score.studentId === sid &&
            score.type === type,
        )
      )
        throw Error(
          "این هنرجو از همین نوع نمره دارد؛ ابتدا همان مورد را ویرایش کنید.",
        );
      if (!edit)
        x.scores = x.scores.filter(
          (sc) => sc.studentId !== sid || sc.type !== type,
        );
    } else {
      const text = asciiDigits(f.value.value);
      if (!/^\d+(?:\.\d{1,6})?$/.test(text))
        throw Error("مقدار امتیاز عددی و نامنفی باشد.");
      value = Number(text);
      if (!Number.isFinite(value) || value > 1000)
        throw Error("امتیاز باید صفر تا هزار باشد.");
    }
    const saved = {
      studentId: sid,
      type,
      value,
      note,
    };
    if (edit) Object.assign(x.scores[edit.index], saved);
    else x.scores.push({ ...saved, recordedAt: new Date().toISOString() });
    await saveDBV24({
      sessionId: id,
      action: "ثبت یا اصلاح " + TYPE_LABELS[type],
    });
    if (isCurrent()) {
      refreshSessionActivityRecords(getSessionById(id));
      syncControlLocks();
      if (edit) {
        edit.editing.signature = JSON.stringify(x.scores[edit.index]);
        edit.editing.savedState = submittedState;
        f.dataset.savedState = submittedState;
        if (
          Object.entries(submitted).every(
            ([name, value]) => f.elements[name].value === value,
          )
        ) {
          // The operation remains protected by sessionScoreForms until finally.
          sessionScoreForms.delete(f);
          cancelSessionScoreEditV24(f);
        }
        activityFinished = true;
      } else
        activityFinished = finishSessionActivitySave(
          f,
          {
            submitted,
            advance: !!e.submitter?.hasAttribute("data-session-next"),
          },
          focusOrigin,
        );
    }
    return true;
  } finally {
    sessionScoreForms.delete(f);
    delete f.dataset.sessionActivitySaving;
    if (!activityFinished) restoreFocus();
  }
}

function clickMasterV24(day, period) {
  const entry = getMasterEntry(day, period, todayISO());
  if (state.masterFilter && entry && entry.classId !== state.masterFilter) {
    const other = findClass(entry.classId);
    showModal(
      "این زنگ متعلق به کلاس دیگری است",
      "<p>کلاس فیلترشده در این زنگ برنامه‌ای ندارد. زنگ متعلق به " +
        esc(other?.name || "کلاس دیگر") +
        ' است.</p><button data-workspace-action="close">بازگشت</button><button class="ghost" data-workspace-action="unfiltered-session" data-day="' +
        day +
        '" data-period="' +
        period +
        '">نمایش آگاهانه کلاس دیگر</button>',
    );
    return;
  }
  old.clickMasterCell(day, period);
  if (!entry && state.masterFilter) {
    const select = document.getElementById("cfgAllClass");
    if (select) {
      select.value = state.masterFilter;
      updateLessonOptions("cfgAllClass");
    }
  }
}
