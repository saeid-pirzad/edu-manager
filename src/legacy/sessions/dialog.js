// Keep session validation errors beside the originating form, including on mobile.
async function runSessionFormAction(control, action) {
  const host = control.closest(
    ".session-create,.session-date-tools,.session-start-panel,.today-agenda-row",
  );
  if (!host) return action();
  host.querySelector(".session-validation-alert")?.remove();
  try {
    return await action();
  } catch (error) {
    return showSessionFormError(host, error);
  }
}

function showSessionFormError(host, error) {
  if (!host.isConnected) return false;
  if (host.tagName === "DETAILS") host.open = true;
  host.querySelector(".session-validation-alert")?.remove();
  const notice = document.createElement("div");
  notice.className = "session-validation-alert";
  notice.setAttribute("role", "alert");
  notice.tabIndex = -1;
  notice.innerHTML =
    '<span class="session-validation-symbol" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><path d="M10.3 3.8a2 2 0 0 1 3.4 0l8 13.7a2 2 0 0 1-1.7 3H4a2 2 0 0 1-1.7-3l8-13.7Z" fill="currentColor" opacity=".16"/><path d="M12 8v5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="16.5" r="1.1" fill="currentColor"/></svg></span><div class="session-validation-body"><strong>ثبت جلسه نیاز به بررسی دارد</strong><p></p><small>اطلاعات فرم حفظ شده است؛ پس از اصلاح، دوباره ثبت کنید.</small></div>';
  notice.querySelector("p").textContent = error.message || String(error);
  if (error.sessionConflictId) {
    const selected = sessionSlotSelection(host),
      session = getSessionById(error.sessionConflictId);
    if (session?.date === selected.date && session.period === selected.period) {
      notice.classList.add("is-slot-conflict");
      notice.innerHTML = sessionSlotPreviewHtml(selected.date, selected.period);
    }
  }
  host.append(notice);
  notice.focus({ preventScroll: true });
  notice.scrollIntoView({ block: "nearest", behavior: "instant" });
  return false;
}

// A rejected write belongs to the form that started it.
async function runSessionEditorAction(control, action) {
  const root = control.closest(".session-workspace");
  const id = currentSessionId;
  try {
    return await action();
  } catch (error) {
    if (
      root?.isConnected &&
      root.dataset.sessionId === id &&
      currentSessionId === id
    )
      EduV24.course.error(error);
    return false;
  }
}

function showSessionPanel(panel) {
  if (!["attendance", "activity", "teaching"].includes(panel)) return;
  const root = document.querySelector("#modalBody .session-workspace");
  if (!root) return;
  for (const section of root.querySelectorAll("[data-session-panel]"))
    section.hidden = section.dataset.sessionPanel !== panel;
  for (const button of root.querySelectorAll("[data-session-tab]"))
    button.setAttribute(
      "aria-pressed",
      String(button.dataset.sessionTab === panel),
    );
}
function filterSessionAttendance(input) {
  const root = input.closest(".session-workspace");
  if (!root) return;
  const normalize = (value) =>
    String(value)
      .normalize("NFKC")
      .replace(/ي/g, "ی")
      .replace(/ك/g, "ک")
      .replace(/[\u200c\u200d]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .toLocaleLowerCase("fa");
  const query = normalize(input.value);
  let visible = 0;
  for (const row of root.querySelectorAll(".att-row")) {
    row.hidden = !normalize(row.dataset.search).includes(query);
    if (!row.hidden) visible++;
  }
  const empty = root.querySelector(".session-attendance-no-results");
  if (empty) empty.hidden = !query || visible > 0;
}
function sessionAttendanceProgress(session, classroom) {
  const roster = sessionStudents(classroom, session);
  const counts = EduReportAttendance.emptyCounts();
  for (const student of roster)
    EduReportAttendance.tally(
      counts,
      EduReportAttendance.normalize(session.attendance[student.id]),
    );
  return {
    total: roster.length,
    unset: counts.unknown,
    present: counts.present + counts.late,
  };
}
function refreshSessionAttendanceProgress() {
  const root = document.querySelector("#modalBody .session-workspace");
  if (!root || root.dataset.sessionId !== currentSessionId) return;
  const session = getSessionById(currentSessionId);
  const classroom = session && getClassObj(session.schoolId, session.classId);
  if (!session || !classroom) return;
  const progress = sessionAttendanceProgress(session, classroom);
  const label = root.querySelector("[data-session-attendance-progress]");
  if (label) {
    const text =
      (progress.total - progress.unset).toLocaleString("fa-IR") +
      " از " +
      progress.total.toLocaleString("fa-IR") +
      " نفر ثبت شده · تعیین‌نشده: " +
      progress.unset.toLocaleString("fa-IR");
    if (label.textContent !== text) label.textContent = text;
  }
  const presentLabel = root.querySelector("[data-session-attendance-present]");
  if (presentLabel) {
    const text = progress.present.toLocaleString("fa-IR") + " حاضر";
    if (presentLabel.textContent !== text) presentLabel.textContent = text;
  }
  const fillButtons = root.querySelectorAll(
    '[data-legacy-click="sessions-dialog:6"],[data-legacy-click="sessions-dialog:remaining-absent"]',
  );
  const meter = root.querySelector("[data-session-attendance-meter]");
  if (meter) {
    meter.max = Math.max(progress.total, 1);
    meter.value = progress.total - progress.unset;
  }
  for (const fill of fillButtons)
    setControlLock(fill, "attendance-complete", progress.unset === 0);
  const reuse = root.querySelector(
    '[data-legacy-click="sessions-dialog:reuse-previous"]',
  );
  if (reuse) setControlLock(reuse, "attendance-complete", progress.unset === 0);
}
function refreshSessionActivityInput(
  form,
  changedControl = null,
  { preserveValue = false } = {},
) {
  if (!form?.isConnected) return;
  const type = form.elements.type.value;
  const value = form.elements.value;
  const count = ["positive", "negative"].includes(type);
  if (
    !preserveValue &&
    count &&
    (value.value === "" || changedControl?.name === "type")
  )
    value.value = type === "positive" ? "0.25" : "0.5";
  value.placeholder = ["classGrade", "mostamar", "payani"].includes(type)
    ? "۰ تا ۲۰"
    : "۰ تا ۱۰۰۰";
  const students = form.elements.studentId;
  const next = form.querySelector("[data-session-next]");
  if (next)
    setControlLock(
      next,
      "student-last",
      students.selectedIndex < 1 ||
        students.selectedIndex >= students.options.length - 1,
    );
}
function captureSessionActivityForm() {
  const form = document.querySelector("#modalBody .session-entry-form");
  if (!form) return null;
  return Object.fromEntries(
    ["studentId", "type", "value", "note"].map((name) => [
      name,
      form.elements[name].value,
    ]),
  );
}
function legacy_openSessionModal(
  session,
  { activitySaved = null, preserveEditor, preserveActivity = () => true } = {},
) {
  const selectedPanel =
    !document.getElementById("modal").classList.contains("hidden") &&
    currentSessionId === session.id
      ? document.querySelector(
          "#modalBody [data-session-tab][aria-pressed=true]",
        )?.dataset.sessionTab
      : null;
  const activityForm =
      selectedPanel && preserveActivity()
        ? document.querySelector("#modalBody .session-entry-form")
        : null,
    entry = activityForm ? captureSessionActivityForm() : null,
    entrySavedState = activityForm?.dataset.savedState;
  const attendanceQuery = selectedPanel
    ? document.querySelector("#modalBody .session-attendance-search input")
        ?.value || ""
    : "";
  const scroll = selectedPanel
    ? document.getElementById("modalBody").scrollTop
    : 0;
  currentSessionId = session.id;
  const c = getClassObj(session.schoolId, session.classId);
  if (!c) {
    closeModal();
    return;
  }
  const lesson = getLessonObj(c, session.lessonId);
  if (!lesson) {
    closeModal();
    return;
  }
  const dIdx = getDayIdxFromDate(session.date);
  const previousAttendance =
    typeof previousSessionAttendance === "function"
      ? previousSessionAttendance(session)
      : null;
  const school = getSchool(session.schoolId);
  let h = `<div class="session-workspace" data-session-id="${esc(session.id)}"><header class="session-context"><span class="session-context-icon" aria-hidden="true">${EduIcons.html("book")}</span><div class="session-context-copy"><p class="session-context-path">${esc(school?.name || "")} / ${esc(c.name)}</p><h4>${esc(lesson.name)}</h4><p class="session-context-meta">${esc(DAYS[dIdx])} · ${esc(faDate(session.date))} · زنگ ${(session.period + 1).toLocaleString("fa-IR")}</p>${session.scheduledLessonId ? `<p class="session-context-source">در زنگ مکمل: ${esc(session.scheduledLessonName)}</p>` : ""}${lesson.teacher ? `<p class="session-context-teacher">دبیر: ${esc(lesson.teacher)}</p>` : ""}</div></header>`;
  const academicRange = EduAcademicYear.range(db.settings.academicYear);
  if (!EduAcademicYear.contains(db.settings.academicYear, session.date))
    h +=
      '<aside class="session-year-warning" role="status"><strong>جلسهٔ قدیمی خارج از سال تحصیلی</strong><p>سوابق این جلسه حفظ شده‌اند. این تاریخ در گزارش سالانهٔ ' +
      esc(db.settings.academicYear) +
      " قرار نمی‌گیرد؛ تاریخ را بررسی و در صورت نیاز اصلاح کنید.</p></aside>";
  const sessionSelection = sessionScheduleSelection(
    session,
    String(session.period + 1),
    [session],
  );
  h += `<details class="session-date-tools">
    <summary><span class="session-date-symbol" aria-hidden="true">${EduIcons.html("calendar")}</span><strong>اصلاح تاریخ و زنگ جلسه</strong></summary>
    <div class="session-date-content">
      <div class="session-date-grid">
        <label class="session-field session-date-field"><span>تاریخ جلسه</span>
          <input type="date" id="sessDate" data-session-calendar="edit" data-session-id="${esc(session.id)}" value="${session.date}" min="${academicRange.start}" max="${academicRange.end}" data-legacy-change="sessions-dialog:0">
          <span class="shamsi-display" id="shamsiSessDate">${toShamsi(session.date)}</span>
          <span class="session-date-calendar" aria-hidden="true">${EduIcons.html("calendar")}</span>
        </label>
        <label class="session-field"><span>زنگ طبق برنامه</span><select id="sessPeriod">${sessionSelection.options}</select></label>
      </div>
      <div class="session-date-footer">
        <p class="session-schedule-hint" id="sessScheduleStatus" role="status">${esc(sessionSelection.summary)}</p>
        <button type="button" class="ghost" data-legacy-click="sessions-dialog:1" data-legacy-click-arg3="${esc(session.id)}">ذخیره تاریخ و زنگ</button>
      </div>
    </div>
  </details>`;
  if (lesson.gradeMode !== "kardanesh")
    h += `<div class="form-row session-unit-fields">
    <label class="session-field"><span>پودمان</span>
    <select id="sessPoudman" data-legacy-change="sessions-dialog:2">
      <option value="">— انتخاب —</option>
      ${lesson.poudmans.map((p) => `<option value="${p.id}" ${p.id === session.poudmanId ? "selected" : ""}>${esc(p.name)}</option>`).join("")}
    </select></label>
    <label class="session-field"><span>واحد یادگیری</span>
    <select id="sessUnit" data-legacy-change="sessions-dialog:3">
      <option value="">— انتخاب —</option>
      ${(lesson.poudmans.find((p) => p.id === session.poudmanId)?.units || []).map((u) => `<option value="${u.id}" ${u.id === session.unitId ? "selected" : ""}>${esc(u.name)}</option>`).join("")}
    </select></label>
  </div>`;
  h += `<div class="session-mode-picker"><button type="button" aria-pressed="true" data-session-tab="attendance" data-legacy-click="sessions-dialog:4">${EduIcons.html("attendance")}<span>حضور و غیاب</span></button><button type="button" aria-pressed="false" data-session-tab="activity" data-legacy-click="sessions-dialog:5">${EduIcons.html("grades")}<span>نمره و فعالیت</span></button></div><section data-session-panel="attendance"><div class="session-attendance-heading">
    <div><h4>حضور و غیاب</h4><p data-session-attendance-progress role="status"></p><div class="session-attendance-progress-line"><progress data-session-attendance-meter aria-label="تکمیل ثبت حضور و غیاب" max="1" value="0"></progress><span data-session-attendance-present role="status" aria-live="polite"></span></div></div>
    <div class="session-attendance-bulk" role="group" aria-label="ثبت گروهی حضور و غیاب">
      <button type="button" class="success ghost" data-mutating="1" data-legacy-click="sessions-dialog:6" aria-label="ثبت حاضر برای هنرجویان تعیین‌نشده" title="فقط وضعیت‌های تعیین‌نشده حاضر می‌شوند؛ ثبت‌های قبلی حفظ می‌شوند.">باقی‌ها حاضر</button>
      <button type="button" class="danger" data-mutating="1" data-legacy-click="sessions-dialog:remaining-absent" aria-label="ثبت غایب برای هنرجویان تعیین‌نشده" title="فقط وضعیت‌های تعیین‌نشده غایب می‌شوند؛ ثبت‌های قبلی حفظ می‌شوند.">باقی‌ها غایب</button>
      <button type="button" class="ghost" data-mutating="1" data-legacy-click="sessions-dialog:all-present">همه حاضر</button>
      <button type="button" class="danger" data-mutating="1" data-legacy-click="sessions-dialog:7">همه غایب</button>
    </div>
  </div>${previousAttendance ? `<div class="session-attendance-reuse"><div class="session-reuse-copy"><strong>تکمیل حضور از جلسهٔ قبلی همین کلاس</strong><span>از زنگ ${(previousAttendance.period + 1).toLocaleString("fa-IR")} به زنگ ${(session.period + 1).toLocaleString("fa-IR")} · همین روز</span></div><button type="button" class="ghost" data-mutating="1" data-legacy-click="sessions-dialog:reuse-previous" data-session-target="${esc(session.id)}" aria-label="انتقال حضور از زنگ ${(previousAttendance.period + 1).toLocaleString("fa-IR")} همین کلاس به زنگ ${(session.period + 1).toLocaleString("fa-IR")}">${EduIcons.html("copy")}انتقال حضور</button><small>فقط تعیین‌نشده‌ها تکمیل می‌شوند؛ ثبت‌های فعلی حفظ و تأخیر قبلی «حاضر» محسوب می‌شود.</small></div>` : ""}<label class="session-attendance-search"><span>جست‌وجوی هنرجو</span><input type="search" placeholder="نام یا کد دانش‌آموزی…" value="${esc(attendanceQuery)}" data-legacy-input="sessions-dialog:attendance-search"></label><p class="session-attendance-no-results" role="status" hidden>هنرجویی پیدا نشد.</p><div class="session-attendance-list">`;
  const sortedStudents = getSortedStudents({
    students: sessionStudents(c, session),
  });
  if (!sortedStudents.length)
    h += `<div class="empty">دانش‌آموزی در این جلسه نیست</div>`;
  sortedStudents.forEach((s, i) => {
    const st = session.attendance[s.id] || "";
    const isPresent = st === "present";
    const isAbsent = st === "absent";
    const isLeave = st === "leave";
    const isLate = st.startsWith("late");
    const lateMins = isLate && st.includes(":") ? Number(st.split(":")[1]) : "";
    h += `<div class="att-row" data-search="${esc(s.name + " " + (s.code || ""))}">
      <div class="att-name" title="${esc(s.name)}"><span class="attendance-number" aria-hidden="true">${(i + 1).toLocaleString("fa-IR")}</span><span>${esc(s.name)}</span></div>
      <div class="att-btns" data-sid="${s.id}" role="group" aria-label="وضعیت حضور ${esc(s.name)}">
        <button type="button" aria-pressed="${isPresent}" class="present ${isPresent ? "active" : ""}" data-legacy-click="sessions-dialog:8">حاضر</button>
        <button type="button" aria-pressed="${isLate}" class="late ${isLate ? "active" : ""}" data-legacy-click="sessions-dialog:9">تأخیر ${isLate && st.includes(":") ? `(${lateMins}د)` : ""}</button>
        <button type="button" aria-pressed="${isLeave}" class="leave ${isLeave ? "active" : ""}" data-legacy-click="sessions-dialog:leave">مرخصی</button>
        <button type="button" aria-pressed="${isAbsent}" class="absent ${isAbsent ? "active" : ""}" data-legacy-click="sessions-dialog:10">غایب</button>
      </div>
    </div>`;
  });
  h += `</div></section><section data-session-panel="activity" hidden><h4>ثبت فعالیت کلاس</h4><p class="muted">نمرات رسمی عملی، تئوری یا پودمان در بخش نمرات درس ثبت می‌شوند.</p>
    <form data-legacy-submit="sessions-dialog:11" data-legacy-submit-arg0="${esc(session.id)}" class="row session-entry-form" data-mutating="1">
      <label class="session-field session-field-wide"><span>هنرجو</span><select name="studentId" data-legacy-change="sessions-dialog:entry-change" aria-label="دانش‌آموز" required><option value="">دانش‌آموز</option>
      ${getSortedStudents({ students: sessionStudents(c, session) })
        .map((s) => `<option value="${s.id}">${esc(s.name)}</option>`)
        .join("")}</select></label>
      <label class="session-field"><span>نوع فعالیت</span><select name="type" data-legacy-change="sessions-dialog:entry-change" aria-label="نوع فعالیت" required>
        ${!lesson.gradingPolicy && lesson.gradeMode !== "kardanesh" ? `<option value="mostamar">مستمر</option><option value="payani">پایانی</option>` : ""}
        <option value="classGrade">نمره کلاسی (۰ تا ۲۰)</option><option value="activity">امتیاز فعالیت</option><option value="positive">مثبت</option><option value="negative">منفی</option>
        <option value="homework">تکلیف</option>
      </select></label>
      <label class="session-field"><span>نمره یا مقدار</span><input name="value" aria-label="مقدار" type="text" inputmode="decimal" placeholder="مثلاً ۱۸ یا ۱" required></label>
      <label class="session-field session-field-wide"><span>توضیح <small>(اختیاری)</small></span><input name="note" aria-label="توضیح فعالیت" placeholder="موضوع تمرین یا توضیح فعالیت"></label>
      <p class="session-activity-edit-notice" data-session-activity-edit-notice hidden>ویرایش فعالیت ثبت‌شده</p>
      <div class="session-entry-actions"><button type="submit"><span data-session-submit-label>ثبت فعالیت</span></button><button type="submit" class="ghost" data-session-next>ثبت و نفر بعد</button><button type="button" class="ghost" data-mutating="1" data-workspace-action="session-activity-cancel" hidden>لغو ویرایش</button></div>
    </form><div class="session-activity-records">${sessionActivityRecordsHtml(session, c)}`;
  h += `</div></section></div>`;
  if (showModal("ثبت اطلاعات جلسه", h, { preserveEditor }) === false)
    return false;
  if (selectedPanel) showSessionPanel(selectedPanel);
  const form = document.querySelector("#modalBody .session-entry-form");
  const restoreEntry = !!entry && preserveActivity();
  if (restoreEntry) {
    for (const [name, value] of Object.entries(entry))
      form.elements[name].value = value;
  }
  bindSessionActivityRecords(session);
  const finished =
    restoreEntry &&
    activitySaved &&
    finishSessionActivitySave(form, activitySaved);
  if (!finished) {
    refreshSessionActivityInput(form, null, { preserveValue: restoreEntry });
    if (restoreEntry && entrySavedState)
      form.dataset.savedState = entrySavedState;
    else rememberRecordEditor(form);
  }
  refreshSessionAttendanceProgress();
  filterSessionAttendance(
    document.querySelector("#modalBody .session-attendance-search input"),
  );
  if (selectedPanel) document.getElementById("modalBody").scrollTop = scroll;
}

function getSessionById(id) {
  return db.sessions.find((s) => s.id === id);
}

async function legacy_setAllAttendance(status, { onlyUnset = false } = {}) {
  const sess = db.sessions.find((s) => s.id === currentSessionId);
  if (!sess) return;
  const c = getClassObj(sess.schoolId, sess.classId);
  if (!c) return;
  let changed = false;
  sessionStudents(c, sess).forEach((s) => {
    if (
      (onlyUnset && sess.attendance[s.id]) ||
      sess.attendance[s.id] === status
    )
      return;
    sess.attendance[s.id] = status;
    changed = true;
  });
  if (!changed) return false;
  await saveDB();
  refreshSessionAttendanceRows(sess);
}

async function legacy_toggleAtt(btn, status) {
  const wrap = btn.parentElement;
  const was = btn.classList.contains("active");
  const sess = db.sessions.find((s) => s.id === currentSessionId);
  if (!sess) return;
  const sid = wrap.dataset.sid;
  wrap.querySelectorAll("button").forEach((b) => {
    b.classList.remove("active");
    if (b.classList.contains("late")) b.innerHTML = "تأخیر";
    else if (b.classList.contains("present")) b.innerHTML = "حاضر";
    else if (b.classList.contains("absent")) b.innerHTML = "غایب";
  });
  if (!was) {
    btn.classList.add("active");
    if (status === "late") {
      const mins = prompt("دقیقه تأخیر: عدد صحیح صفر تا ۹۹۹", "10");
      if (mins === null) {
        openSessionModal(sess);
        return;
      }
      if (!/^\d{1,3}$/.test(mins.trim())) {
        alert("دقیقه نامعتبر است.");
        openSessionModal(sess);
        return;
      }
      if (mins !== null && mins.trim() !== "") {
        sess.attendance[sid] = "late:" + Number(mins);
        btn.textContent = `تأخیر (${Number(mins)}د)`;
      } else {
        sess.attendance[sid] = "late:0";
      }
    } else {
      sess.attendance[sid] = status;
    }
  } else {
    delete sess.attendance[sid];
  }
  await saveDB({ sessionId: sess.id });
}

async function legacy_changeSessionDate(sessionId) {
  const sess = db.sessions.find((s) => s.id === sessionId);
  if (!sess) return;
  const newDate = document.getElementById("sessDate").value;
  if (!newDate) return alert("تاریخ معتبر نیست");
  if (newDate === sess.date) return;
  const conflict = db.sessions.find(
    (s) =>
      s.id !== sessionId &&
      s.classId === sess.classId &&
      s.date === newDate &&
      s.period === sess.period,
  );
  if (conflict) {
    if (confirm("برای این تاریخ و زنگ جلسه‌ای ثبت شده. آن را باز کنیم؟"))
      openSessionModal(conflict);
    return;
  }
  sess.date = newDate;
  await saveDB({ sessionId: sess.id });
  openSessionModal(sess);
}
function legacy_updateSessionUnits() {
  const sess = db.sessions.find((s) => s.id === currentSessionId);
  if (!sess) return;
  sess.poudmanId = document.getElementById("sessPoudman").value || null;
  sess.unitId = null;
  saveDB();
  const c = getClassObj(sess.schoolId, sess.classId);
  const lesson = getLessonObj(c, sess.lessonId);
  const p = lesson.poudmans.find((x) => x.id === sess.poudmanId);
  document.getElementById("sessUnit").innerHTML =
    '<option value="">— انتخاب —</option>' +
    (p
      ? p.units
          .map((u) => `<option value="${u.id}">${esc(u.name)}</option>`)
          .join("")
      : "");
}
function legacy_saveSessionUnit() {
  const sess = db.sessions.find((s) => s.id === currentSessionId);
  if (!sess) return;
  sess.unitId = document.getElementById("sessUnit").value || null;
  saveDB();
}
function legacy_addSessionScore(e, sessionId) {
  e.preventDefault();
  const sess = db.sessions.find((s) => s.id === sessionId);
  if (!sess) return;
  const f = e.target,
    val = parseFloat(f.value.value);
  if (!Number.isFinite(val) || val < 0)
    return alert("مقدار باید عدد نامنفی باشد.");
  if (!Object.hasOwn(TYPE_LABELS, f.type.value))
    return alert("نوع نامعتبر است.");
  const c = getClassObj(sess.schoolId, sess.classId),
    l = getLessonObj(c, sess.lessonId);
  if (!c.students.some((st) => st.id === f.studentId.value))
    return alert("دانش‌آموز نامعتبر است.");
  if (["mostamar", "payani"].includes(f.type.value)) {
    if (l.gradeMode === "kardanesh")
      return alert("عملی و تئوری را در بخش نمرات کاردانش ثبت کنید.");
    if (val > 20) return alert("نمره باید بین صفر و بیست باشد.");
    if (!sess.poudmanId || !sess.unitId)
      return alert("ابتدا پودمان و واحد را انتخاب کنید.");
    const old = sess.scores.find(
      (sc) => sc.studentId === f.studentId.value && sc.type === f.type.value,
    );
    if (old) {
      old.value = val;
      old.note = f.note.value.trim();
      saveDB();
      openSessionModal(getSessionById(sessionId));
      return;
    }
  }
  sess.scores.push({
    studentId: f.studentId.value,
    type: f.type.value,
    value: val,
    note: f.note.value.trim(),
  });
  saveDB();
  openSessionModal(sess);
}
async function legacy_removeSessionScore(sessionId, idx) {
  const sess = db.sessions.find((s) => s.id === sessionId);
  if (!sess) return;
  sess.scores.splice(idx, 1);
  await saveDB({ sessionId: sess.id });
  openSessionModal(sess);
}
