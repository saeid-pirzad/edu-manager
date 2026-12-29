let weekSettingsEditAccess = null;
function weekSettingsAccessMatches() {
  const access = weekSettingsEditAccess;
  return (
    !!access &&
    state.view === "master" &&
    access.workspace === workspace.id &&
    access.connection === connection &&
    access.data === db &&
    access.installation === installationToken
  );
}
function assertWeekSettingsEditable() {
  assertEntityWritable();
  if (
    !weekSettingsAccessMatches() ||
    !weekSettingsEditAccess.root.isConnected ||
    document.querySelector("#app .week-settings") !==
      weekSettingsEditAccess.root
  )
    throw Error("ابتدا ویرایش تنظیمات روزها و زنگ‌ها را فعال کنید.");
}
function closeWeekSettingsEditing(root) {
  if (weekSettingsEditAccess?.root !== root) return;
  weekSettingsEditAccess = null;
  paintWeekSettingsAccess();
}
function paintWeekSettingsAccess() {
  const root = document.querySelector("#app .week-settings");
  const editable = !!root && weekSettingsAccessMatches();
  if (!editable) weekSettingsEditAccess = null;
  if (!root) return;
  if (editable) weekSettingsEditAccess.root = root;
  root.dataset.editMode = editable ? "edit" : "view";
  let fields = root.querySelector(".week-settings-fields");
  if (!fields) {
    fields = document.createElement("fieldset");
    fields.className = "week-settings-fields";
    const body = root.querySelector(".week-settings-body");
    body.before(fields);
    fields.append(body);
  }
  fields.disabled = !editable;
  syncShamsiDisabledInputs();
  let bar = root.querySelector(".week-settings-access");
  if (!bar) {
    bar = document.createElement("div");
    bar.className = "week-settings-access";
    fields.before(bar);
  }
  bar.innerHTML =
    "<span>" +
    (editable ? "ویرایش فعال · ذخیرهٔ خودکار" : "حالت مشاهده") +
    '</span><button type="button" class="ghost" data-mutating="1" data-workspace-action="week-settings-toggle-edit" aria-pressed="' +
    editable +
    '">' +
    EduIcons.html(editable ? "check" : "edit") +
    "<span>" +
    (editable ? "پایان ویرایش" : "فعال‌کردن ویرایش") +
    "</span></button>";
}
function toggleWeekSettingsEditing(button) {
  assertEntityWritable();
  const root = document.querySelector("#app .week-settings");
  if (
    state.view !== "master" ||
    !root ||
    !root.contains(button) ||
    button.disabled
  )
    return;
  if (weekSettingsAccessMatches()) {
    const value = root.querySelector("#weekStartInput").value;
    if (
      value &&
      value !== (db.settings.weekStartDate || todayISO()) &&
      !confirm("تاریخ مبنا ذخیره نشده است؛ تغییر این تاریخ کنار گذاشته شود؟")
    )
      return;
    weekSettingsEditAccess = null;
    if (typeof closeShamsiCalendar === "function") closeShamsiCalendar();
    render();
  } else {
    weekSettingsEditAccess = {
      workspace: workspace.id,
      connection,
      data: db,
      installation: installationToken,
      root,
    };
    paintWeekSettingsAccess();
  }
}
function preserveScheduleAction() {
  assertEntityWritable();
  const origin = workspace.id,
    sourceData = db,
    sourceConnection = connection,
    sourceInstallation =
      typeof installationToken === "undefined" ? "" : installationToken,
    view = state.view;
  return () =>
    workspace.id === origin &&
    db === sourceData &&
    connection === sourceConnection &&
    (typeof installationToken === "undefined" ? "" : installationToken) ===
      sourceInstallation &&
    state.view === view &&
    !periodLoading &&
    !resetBusy &&
    !connectionRetired;
}

function validateScheduleSlot(day, period) {
  if (
    !Number.isInteger(day) ||
    day < 0 ||
    day > 6 ||
    !Number.isInteger(period) ||
    period < 0 ||
    period > 11
  )
    throw Error("روز یا زنگ برنامه معتبر نیست.");
}

let scheduleSessionBusy = false;
async function openScheduledSessionV24(selection, isCurrent) {
  const { day, period, classId, lessonId, schoolId, scheduledLessonId } =
    selection;
  validateScheduleSlot(day, period);
  const date = validateAcademicSessionDate(selection.date);
  await flushDrafts({ strict: true });
  await writer.catch(() => {});
  assertEntityWritable();
  if (!isCurrent())
    throw Error("صفحه یا انتخاب جلسه تغییر کرده است؛ دوباره تلاش کنید.");
  if (!classId) throw Error("کلاس جلسه را انتخاب کنید.");
  const target = findClassById(classId);
  if (!target)
    throw Error(
      "کلاس انتخاب‌شده دیگر وجود ندارد؛ فرم جلسه را دوباره باز کنید.",
    );
  if (schoolId && target.school.id !== schoolId)
    throw Error(
      "کلاس انتخاب‌شده متعلق به این مدرسه نیست؛ فرم جلسه را دوباره باز کنید.",
    );
  if (!lessonId)
    throw Error(
      scheduledLessonId
        ? "درس مقصد همین جلسهٔ مکمل را انتخاب کنید."
        : "درس جلسه را انتخاب کنید.",
    );
  const destination = target.classObj.lessons.find(
    (lesson) => lesson.id === lessonId,
  );
  if (!destination)
    throw Error(
      "درس انتخاب‌شده دیگر در این کلاس وجود ندارد؛ فرم جلسه را دوباره باز کنید و درس را انتخاب کنید.",
    );
  if (destination.usage === "supplemental")
    throw Error(
      "زنگ مکمل نمی‌تواند درس مقصد باشد؛ یک درس مستقل از همین کلاس انتخاب کنید.",
    );
  const scheduledLesson = scheduledLessonId
    ? target.classObj.lessons.find(
        (lesson) =>
          lesson.id === scheduledLessonId && lesson.usage === "supplemental",
      )
    : null;
  if (scheduledLessonId && !scheduledLesson)
    throw Error(
      "زنگ مکملِ همین کلاس دیگر معتبر نیست؛ برنامه را دوباره بررسی کنید.",
    );
  const source = scheduledLesson
    ? {
        scheduledLessonId: scheduledLesson.id,
        scheduledLessonName: scheduledLesson.name,
      }
    : {};
  const actualDay = getDayIdxFromDate(date);
  if (actualDay !== day)
    throw Error(
      `تاریخ انتخاب‌شده متعلق به ${DAYS[actualDay]} است، اما زنگ را از ${DAYS[day]} انتخاب کرده‌اید؛ تاریخ یا روز برنامه را اصلاح کنید.`,
    );
  let session = db.sessions.find(
    (row) => row.date === date && row.period === period,
  );
  if (session && session.classId !== classId)
    throw sessionSlotConflictError(session);
  const created = !session;
  if (!session) {
    validateSessionSchedule({
      schoolId: target.school.id,
      classId,
      lessonId,
      date,
      period,
      ...source,
    });
    if (!target.classObj.students?.length)
      throw Error(
        "برای شروع جلسه، ابتدا هنرجویان این کلاس را ثبت کنید. کلاس بدون هنرجوی فعال نمی‌تواند جلسهٔ جدید داشته باشد.",
      );
    session = {
      id: uid(),
      schoolId: target.school.id,
      classId,
      lessonId,
      ...source,
      date,
      period,
      poudmanId: null,
      unitId: null,
      attendance: {},
      scores: [],
      roster: snapshotRoster(target.classObj),
    };
    db.sessions.push(session);
    await saveDBV24({ sessionId: session.id, action: "ایجاد جلسه از برنامه" });
  } else if (
    session.lessonId !== lessonId ||
    (scheduledLessonId && session.scheduledLessonId !== scheduledLessonId)
  )
    throw sessionSlotConflictError(session);
  if (isCurrent()) {
    if (created) openNewSessionDialogV24(getSessionById(session.id));
    else openSessionModal(getSessionById(session.id));
  }
  return true;
}
async function startSessionFromMasterV24(day, period) {
  if (scheduleSessionBusy) return false;
  scheduleSessionBusy = true;
  try {
    const isCurrent = preserveScheduleAction(),
      dateInput = document.getElementById("sessNewDate"),
      classInput = document.getElementById("sessNewClass"),
      lessonInput = document.getElementById("sessNewLesson"),
      panel = dateInput?.closest?.(".session-start-panel"),
      sourceId = panel?.dataset.sessionScheduledLesson || "",
      selection = {
        day: panel ? Number(panel.dataset.sessionDay) : day,
        period: panel ? Number(panel.dataset.sessionPeriod) : period,
        date: dateInput?.value || "",
        classId: classInput?.value || "",
        lessonId: lessonInput?.value || "",
        ...(sourceId
          ? {
              scheduledLessonId: sourceId,
              schoolId: panel.dataset.sessionSourceSchool,
            }
          : {}),
      };
    if (!dateInput || !classInput || !lessonInput)
      throw Error("فرم شروع جلسه دیگر باز نیست؛ آن را دوباره باز کنید.");
    if (
      sourceId &&
      (!selection.schoolId ||
        selection.classId !== panel.dataset.sessionSourceClass)
    )
      throw Error("کلاس زنگ مکمل تغییر کرده است؛ برنامه را دوباره باز کنید.");
    const sourceSignature = panel ? JSON.stringify(panel.dataset) : "";
    return await openScheduledSessionV24(
      selection,
      () =>
        isCurrent() &&
        document.getElementById("sessNewDate") === dateInput &&
        document.getElementById("sessNewClass") === classInput &&
        document.getElementById("sessNewLesson") === lessonInput &&
        dateInput.value === selection.date &&
        classInput.value === selection.classId &&
        lessonInput.value === selection.lessonId &&
        (!panel ||
          (panel.isConnected &&
            !document.getElementById("modal")?.classList.contains("hidden") &&
            panel.parentElement === document.getElementById("modalBody") &&
            document
              .getElementById("modalBody")
              ?.querySelector(".session-start-panel") === panel &&
            dateInput.closest(".session-start-panel") === panel &&
            JSON.stringify(panel.dataset) === sourceSignature)),
    );
  } finally {
    scheduleSessionBusy = false;
  }
}
async function startTodaySessionV24(selection) {
  if (scheduleSessionBusy) return false;
  scheduleSessionBusy = true;
  try {
    const isCurrent = preserveScheduleAction(),
      request = { ...selection };
    if (
      ![request.schoolId, request.classId, request.lessonId].every(
        (id) => typeof id === "string" && id.length > 0,
      )
    )
      throw Error(
        "اطلاعات کلاس یا درس این زنگ ناقص است؛ برنامهٔ امروز را دوباره باز کنید.",
      );
    if (request.date !== todayISO())
      throw Error("تاریخ روز تغییر کرده است؛ برنامه امروز را دوباره باز کنید.");
    const lesson = findClassById(request.classId)?.classObj.lessons.find(
      (item) => item.id === request.lessonId,
    );
    if (lesson?.usage === "supplemental")
      return await openSupplementalSessionV24(request, {
        isCurrent,
        todayOnly: true,
      });
    return await openScheduledSessionV24(
      request,
      () => isCurrent() && request.date === todayISO(),
    );
  } finally {
    scheduleSessionBusy = false;
  }
}

let supplementalSessionPicker = null;
async function openSupplementalSessionV24(
  selection,
  { isCurrent = () => true, todayOnly = false, beforeCreate = null } = {},
) {
  const originCurrent = preserveScheduleAction(),
    request = { ...selection },
    sourceId = request.scheduledLessonId || request.lessonId;
  validateScheduleSlot(request.day, request.period);
  validateAcademicSessionDate(request.date);
  await flushDrafts({ strict: true });
  await writer.catch(() => {});
  assertEntityWritable();
  if (!originCurrent() || !isCurrent())
    throw Error("صفحه یا انتخاب زنگ تغییر کرده است؛ دوباره تلاش کنید.");
  const target = findClassById(request.classId),
    source = target?.classObj.lessons.find(
      (lesson) => lesson.id === sourceId && lesson.usage === "supplemental",
    );
  if (
    !source ||
    (request.schoolId && request.schoolId !== target.school.id) ||
    request.day !== getDayIdxFromDate(request.date) ||
    (todayOnly && request.date !== todayISO())
  )
    throw Error(
      "زنگ مکمل یا تاریخ انتخاب‌شده معتبر نیست؛ برنامه را دوباره باز کنید.",
    );
  const fixed = {
    day: request.day,
    period: request.period,
    date: request.date,
    schoolId: target.school.id,
    classId: target.classObj.id,
    scheduledLessonId: source.id,
  };
  const existing = db.sessions.find(
    (session) => session.date === fixed.date && session.period === fixed.period,
  );
  if (existing) {
    if (
      existing.schoolId !== fixed.schoolId ||
      existing.classId !== fixed.classId ||
      existing.scheduledLessonId !== source.id
    )
      throw sessionSlotConflictError(existing);
    openSessionModal(existing);
    return true;
  }
  if (
    !EduSessionSlots.matchingPeriods(db, {
      ...fixed,
      lessonId: source.id,
    }).includes(fixed.period)
  )
    throw Error("این زنگ مکمل در تاریخ انتخاب‌شده برنامه ندارد.");
  const lessons = target.classObj.lessons.filter(
    (lesson) => lesson.usage !== "supplemental",
  );
  if (!lessons.length)
    throw Error("ابتدا یک درس آموزشی برای همین کلاس تعریف کنید.");
  if (
    showModal(
      "انتخاب درس این جلسه",
      '<div class="session-start-panel supplemental-session-picker"><header class="session-setup-heading"><span class="session-setup-symbol" aria-hidden="true">' +
        EduIcons.html("calendar") +
        "</span><div><h4>" +
        esc(source.name) +
        "</h4><p>" +
        esc(
          faDate(fixed.date) +
            " · زنگ " +
            (fixed.period + 1).toLocaleString("fa-IR"),
        ) +
        '</p></div></header><div class="session-setup-grid"><label class="session-field session-field-wide" for="supplementalSessionLesson"><span>درس مقصد این جلسه</span><select id="supplementalSessionLesson"><option value="">درس همین کلاس را انتخاب کنید</option>' +
        lessons
          .map(
            (lesson) =>
              '<option value="' +
              esc(lesson.id) +
              '">' +
              esc(lesson.name) +
              "</option>",
          )
          .join("") +
        '</select></label></div><p class="session-setup-help">حضور، نمره و فعالیت‌های این جلسه برای درس انتخاب‌شده ثبت می‌شوند.</p><div class="session-setup-actions"><button type="button" data-mutating="1" data-workspace-action="supplemental-session-start">شروع جلسه</button></div></div>',
    ) === false
  )
    return false;
  supplementalSessionPicker = {
    root: document
      .getElementById("modalBody")
      .querySelector(".supplemental-session-picker"),
    fixed,
    originCurrent,
    todayOnly,
    beforeCreate,
  };
  return true;
}

async function startSupplementalSessionV24(button) {
  if (scheduleSessionBusy) return false;
  scheduleSessionBusy = true;
  try {
    const picker = supplementalSessionPicker,
      select = document.getElementById("supplementalSessionLesson"),
      lessonId = select?.value || "",
      current = () =>
        supplementalSessionPicker === picker &&
        picker?.root?.isConnected &&
        !document.getElementById("modal").classList.contains("hidden") &&
        picker.root.contains(button) &&
        picker.root.parentElement === document.getElementById("modalBody") &&
        document
          .getElementById("modalBody")
          .querySelector(".supplemental-session-picker") === picker.root &&
        document.getElementById("supplementalSessionLesson") === select &&
        select.value === lessonId &&
        picker.originCurrent() &&
        (!picker.todayOnly || picker.fixed.date === todayISO());
    if (!current())
      throw Error("فرم زنگ مکمل تغییر کرده است؛ دوباره آن را باز کنید.");
    if (!lessonId) throw Error("درس مقصد همین جلسهٔ مکمل را انتخاب کنید.");
    if (picker.beforeCreate) await picker.beforeCreate();
    if (!current()) throw Error("انتخاب درس تغییر کرده است؛ دوباره تلاش کنید.");
    return await openScheduledSessionV24(
      { ...picker.fixed, lessonId },
      current,
    );
  } finally {
    scheduleSessionBusy = false;
  }
}

async function saveMasterConfigV24(day, period) {
  const isCurrent = preserveScheduleAction();
  validateScheduleSlot(day, period);
  assertMasterConfigEditable(day, period);
  const marker = document.getElementById("cfgAllClass"),
    next = { ...(db.masterSchedule || {}) },
    fields = { all: "All", odd: "Odd", even: "Even" };
  for (const [kind, prefix] of Object.entries(fields)) {
    const classId = document.getElementById("cfg" + prefix + "Class").value,
      lessonId = document.getElementById("cfg" + prefix + "Lesson").value,
      key = `${day}-${period}-${kind}`;
    if (!classId && !lessonId) {
      delete next[key];
      continue;
    }
    const target = classId && findClassById(classId);
    if (
      !target ||
      !lessonId ||
      !target.classObj.lessons.some((lesson) => lesson.id === lessonId)
    )
      throw Error("کلاس و درس هر بخش برنامه را به‌درستی انتخاب کنید.");
    if (!target.classObj.students?.length)
      throw Error(
        "برای تنظیم برنامه، ابتدا هنرجویان کلاس «" +
          (target.classObj.name || "انتخاب‌شده") +
          "» را ثبت کنید. کلاس بدون هنرجوی فعال نمی‌تواند در برنامه قرار بگیرد.",
      );
    next[key] = { schoolId: target.school.id, classId, lessonId };
  }
  db.masterSchedule = next;
  await saveDBV24({ action: "ثبت برنامه زنگ" });
  if (isCurrent() && document.getElementById("cfgAllClass") === marker) {
    closeModal();
    render();
  }
}

async function clearMasterConfigV24(day, period) {
  const isCurrent = preserveScheduleAction();
  validateScheduleSlot(day, period);
  assertMasterConfigEditable(day, period);
  const marker = document.getElementById("cfgAllClass");
  if (!confirm("کل تنظیمات این زنگ پاک شوند؟")) return false;
  const next = { ...(db.masterSchedule || {}) };
  for (const kind of ["all", "odd", "even"])
    delete next[`${day}-${period}-${kind}`];
  db.masterSchedule = next;
  await saveDBV24({ action: "پاک‌کردن برنامه زنگ" });
  if (isCurrent() && document.getElementById("cfgAllClass") === marker) {
    closeModal();
    render();
  }
  return true;
}

async function saveWeekStartDateV24() {
  assertWeekSettingsEditable();
  const isCurrent = preserveScheduleAction();
  const date = validateSessionDate(
    document.getElementById("weekStartInput").value,
  );
  if (date === db.settings.weekStartDate) return false;
  db.settings.weekStartDate = date;
  await saveDBV24({ action: "تغییر تاریخ شروع محاسبه هفته" });
  if (isCurrent()) {
    render();
    alert("✅ تاریخ شروع محاسبه ذخیره شد");
  }
  return true;
}

async function toggleActiveDayV24(day) {
  assertWeekSettingsEditable();
  const isCurrent = preserveScheduleAction();
  if (!Number.isInteger(day) || day < 0 || day > 6)
    throw Error("روز برنامه باید عدد صحیح صفر تا شش باشد.");
  const days = db.activeDays || [0, 1, 2, 3, 4, 5];
  db.activeDays = days.includes(day)
    ? days.filter((value) => value !== day)
    : [...days, day].sort((a, b) => a - b);
  await saveDBV24({ action: "تغییر روزهای فعال برنامه" });
  if (isCurrent()) render();
}

async function changePeriodsV24(delta) {
  assertWeekSettingsEditable();
  const isCurrent = preserveScheduleAction();
  if (!Number.isInteger(delta))
    throw Error("تغییر تعداد زنگ‌ها باید عدد صحیح باشد.");
  const previous = db.periods || 6,
    next = Math.max(1, Math.min(12, previous + delta));
  if (next === previous) return false;
  const occupied = Object.entries(db.masterSchedule || {}).filter(
    ([key, value]) => value && Number(key.split("-")[1]) >= next,
  );
  if (next < previous && occupied.length) {
    alert(
      "کاهش تعداد زنگ‌ها انجام نشد؛ ابتدا برنامه زنگ‌های " +
        [...new Set(occupied.map(([key]) => Number(key.split("-")[1]) + 1))]
          .sort((a, b) => a - b)
          .join("، ") +
        " را جابه‌جا یا پاک کنید.",
    );
    return false;
  }
  db.periods = next;
  await saveDBV24({ action: "تغییر تعداد زنگ‌های برنامه" });
  if (isCurrent()) render();
  return true;
}
