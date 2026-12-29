// Opt-in date policy for session fields only; reports and week origins stay free.
function masterSessionCalendarTarget(input, date) {
  const root = input.closest(".session-start-panel");
  if (!root) return null;
  const classId = root.querySelector("#sessNewClass")?.value,
    lessonId = root.querySelector("#sessNewLesson")?.value,
    scheduledLessonId = root.dataset.sessionScheduledLesson,
    school = db.schools.find((item) =>
      item.classes.some((cls) => cls.id === classId),
    );
  if (!school || (!lessonId && !scheduledLessonId)) return null;
  if (
    scheduledLessonId &&
    (root.dataset.sessionSourceClass !== classId ||
      root.dataset.sessionSourceSchool !== school.id)
  )
    return null;
  return {
    schoolId: school.id,
    classId,
    lessonId: lessonId || scheduledLessonId,
    date,
    ...(scheduledLessonId ? { scheduledLessonId } : {}),
  };
}

function sessionMatchesCalendarOrigin(session, target) {
  return (
    session.schoolId === target.schoolId &&
    session.classId === target.classId &&
    (target.scheduledLessonId
      ? session.scheduledLessonId === target.scheduledLessonId
      : !session.scheduledLessonId && session.lessonId === target.lessonId)
  );
}

function sessionCalendarDateAllowed(input, date) {
  if (!EduAcademicYear.contains(db.settings.academicYear, date)) return false;
  let target,
    period = null;
  const mode = input.dataset.sessionCalendar;
  if (mode === "lesson") {
    const form = input.closest(".session-create-form");
    if (!form) return false;
    target = {
      schoolId: form.dataset.sessionSchool,
      classId: form.dataset.sessionClass,
      lessonId: form.dataset.sessionLesson,
      date,
      ...(form.dataset.sessionScheduledLesson
        ? { scheduledLessonId: form.dataset.sessionScheduledLesson }
        : {}),
    };
  } else if (mode === "edit") {
    const session = getSessionById(input.dataset.sessionId);
    if (!session || input.dataset.sessionId !== currentSessionId) return false;
    if (date === session.date) return true;
    target = { ...session, date };
  } else if (mode === "master") {
    const root = input.closest(".session-start-panel");
    if (!root) return false;
    target = masterSessionCalendarTarget(input, date);
    if (!target) return false;
    period = Number(root.dataset.sessionPeriod);
    const day = Number(root.dataset.sessionDay);
    if (getDayIdxFromDate(date) !== day) return false;
  } else return false;
  const periods = EduSessionSlots.matchingPeriods(db, target);
  if (period === null ? periods.length > 0 : periods.includes(period))
    return true;
  // Continuing a stored session must remain possible after its schedule changes.
  return (
    mode !== "edit" &&
    db.sessions.some(
      (session) =>
        sessionMatchesCalendarOrigin(session, target) &&
        session.date === date &&
        (period === null || session.period === period),
    )
  );
}

function sessionSlotPreviewHtml(date, period) {
  if (!date || !Number.isInteger(period) || period < 0 || period > 11)
    return "";
  const session = db.sessions.find(
    (item) => item.date === date && item.period === period,
  );
  if (!session) return "";
  const school = db.schools.find((item) => item.id === session.schoolId),
    classroom = school?.classes.find((item) => item.id === session.classId),
    lesson = classroom?.lessons.find((item) => item.id === session.lessonId);
  return (
    '<div class="session-slot-existing"><div><strong>' +
    esc(lesson?.name || "درس ثبت‌شده") +
    "</strong><small>" +
    esc(
      (classroom?.name || "کلاس ثبت‌شده") +
        " · " +
        (school?.name || "مدرسهٔ ثبت‌شده"),
    ) +
    '</small></div><button type="button" class="ghost" data-legacy-click="session-slot-open" data-session="' +
    esc(session.id) +
    '" data-date="' +
    esc(date) +
    '" data-period="' +
    period +
    '" aria-label="بازکردن ثبت قبلی">بازکردن ثبت قبلی</button></div>'
  );
}

function sessionSlotSelection(host) {
  const form = host.matches?.(".session-create-form")
    ? host
    : host.querySelector(".session-create-form");
  if (form)
    return {
      date: form.elements.date.value,
      period: Number(form.elements.period.value) - 1,
    };
  const panel = host.matches?.(".session-start-panel")
    ? host
    : host.querySelector(".session-start-panel");
  if (panel)
    return {
      date: panel.querySelector("#sessNewDate")?.value || "",
      period: Number(panel.dataset.sessionPeriod),
    };
  const today = host.querySelector(".today-agenda-action");
  return {
    date: today?.dataset.date || "",
    period: Number(today?.dataset.period),
  };
}

function refreshSessionSlotPreview(root, date, period) {
  const holder = root?.querySelector("[data-session-slot-preview]");
  if (!holder) return;
  holder.innerHTML = sessionSlotPreviewHtml(date, period);
  holder.hidden = !holder.innerHTML;
  const start = root.querySelector("[data-session-start]");
  if (start) start.hidden = !!holder.innerHTML;
  const destination = root.querySelector(".session-destination-field");
  if (destination) destination.hidden = !!holder.innerHTML;
  root
    .closest(".session-create,.session-start-panel")
    ?.querySelector(".session-validation-alert")
    ?.remove();
}

function openSessionSlotRecord(button) {
  const host = button.closest(
      ".session-create,.session-start-panel,.today-agenda-row",
    ),
    selected = host && sessionSlotSelection(host),
    session = getSessionById(button.dataset.session);
  if (
    !button.isConnected ||
    !session ||
    !selected ||
    session.date !== selected.date ||
    session.period !== selected.period ||
    session.date !== button.dataset.date ||
    session.period !== Number(button.dataset.period)
  )
    throw Error("تاریخ، زنگ یا ثبت قبلی تغییر کرده است؛ دوباره انتخاب کنید.");
  return openExistingSession(session.id);
}

function sessionScheduleSelection(target, selected = "", existing = []) {
  const allowed = EduSessionSlots.matchingPeriods(db, target);
  const periods = new Set(allowed);
  for (const session of existing)
    if (
      sessionMatchesCalendarOrigin(session, target) &&
      session.date === target.date
    )
      periods.add(session.period);
  const options = [...periods]
    .sort((a, b) => a - b)
    .map(
      (period) =>
        '<option value="' +
        (period + 1) +
        '"' +
        (String(period + 1) === String(selected) ? " selected" : "") +
        ">زنگ " +
        (period + 1).toLocaleString("fa-IR") +
        (allowed.includes(period) ? "" : " · ثبت‌شده") +
        "</option>",
    )
    .join("");
  const day = getDayIdxFromDate(target.date);
  const summary = !Number.isInteger(day)
    ? "تاریخ جلسه را انتخاب کنید."
    : allowed.length
      ? DAYS[day] +
        (target.scheduledLessonId
          ? " · زنگ‌های مکمل: "
          : " · زنگ‌های این درس: ") +
        allowed.map((p) => (p + 1).toLocaleString("fa-IR")).join("، ")
      : DAYS[day] + " · این درس در این روز و هفته، زنگی در برنامه ندارد.";
  return {
    options: options || '<option value="">زنگی تعریف نشده</option>',
    summary,
    period: periods.has(Number(selected) - 1)
      ? Number(selected) - 1
      : [...periods].sort((a, b) => a - b)[0],
  };
}

function refreshLessonSessionSchedule(form) {
  if (!form?.isConnected) return;
  const target = {
    schoolId: form.dataset.sessionSchool,
    classId: form.dataset.sessionClass,
    lessonId: form.dataset.sessionLesson,
    date: form.elements.date.value,
    ...(form.dataset.sessionScheduledLesson
      ? { scheduledLessonId: form.dataset.sessionScheduledLesson }
      : {}),
  };
  const selection = sessionScheduleSelection(
    target,
    form.elements.period.value,
    db.sessions,
  );
  form.elements.period.innerHTML = selection.options;
  form
    .closest(".session-create")
    .querySelector("[data-session-schedule-status]").textContent =
    selection.summary;
  refreshSessionSlotPreview(
    form,
    target.date,
    Number(form.elements.period.value) - 1,
  );
}

function refreshSessionDateSchedule() {
  const session = getSessionById(currentSessionId);
  const date = document.getElementById("sessDate");
  const period = document.getElementById("sessPeriod");
  if (!session || !date || !period) return;
  const selection = sessionScheduleSelection(
    { ...session, date: date.value },
    period.value,
    [session],
  );
  period.innerHTML = selection.options;
  document.getElementById("sessScheduleStatus").textContent = selection.summary;
}
function renderLesson() {
  const c = getClassObj(state.schoolId, state.classId);
  if (!c) {
    state.view = "class";
    return renderClass();
  }
  const lesson = getLessonObj(c, state.lessonId);
  if (!lesson) {
    state.view = "class";
    return renderClass();
  }
  if (
    lesson.usage === "supplemental" ||
    !["sessions", "grades"].includes(state.tab)
  )
    state.tab = "sessions";
  const school = getSchool(state.schoolId);
  let h = headerHtml();
  h += breadcrumbHtml([
    { label: "مدرسه‌ها", action: "ui-lesson:0" },
    { label: school.name, action: "ui-lesson:1", schoolId: school.id },
    { label: c.name, action: "ui-lesson:2" },
    { label: lesson.name },
  ]);
  h += classroomTabsHtml(
    "بخش‌های درس",
    [
      {
        tab: "sessions",
        action: "ui-lesson:4",
        icon: "attendance",
        title: "جلسات",
        detail: "و حضور و غیاب",
      },
      ...(lesson.usage === "supplemental"
        ? []
        : [
            {
              tab: "grades",
              action: "ui-lesson:5",
              icon: "grades",
              title: "نمرات",
            },
          ]),
    ],
    true,
  );
  if (state.tab === "sessions")
    h += renderLessonSessions(c, lesson, { page: state.lessonSessionPage });
  else h += `<div id="lessonGradesArea"></div>`;
  return h;
}

function legacy_renderLessonStudents(c, lesson) {
  if (lesson.gradeMode === "kardanesh")
    return buildKardaneshSummaryHtml(c, lesson);
  let h = `<div class="card"><h3>👥 دانش‌آموزان این درس</h3>
    <p class="muted" style="font-size:.85em">آمار عملکرد دانش‌آموزان در هر درس به تفکیک پودمان و واحد.</p>
  </div><div class="card" style="overflow-x:auto">`;
  if (!c.students.length) h += `<div class="empty">دانش‌آموزی نیست</div>`;
  else {
    const sortedStudents = getSortedStudents(c);
    h += `<table class="karnameh-table"><thead><tr>
      <th rowspan="2">#</th><th rowspan="2">نام</th>`;
    lesson.poudmans.forEach((p) => {
      p.units.forEach((u) => {
        h += `<th colspan="5" style="text-align:center;border-right:2px solid var(--theme-line, #dedce5)">${esc(p.name)} / ${esc(u.name)}</th>`;
      });
    });
    h += `<th colspan="2" style="background:var(--theme-primary-soft, #fff5f3);color:var(--theme-primary-hover, #9e3038);text-align:center">کل درس</th></tr><tr>`;
    lesson.poudmans.forEach((p) => {
      p.units.forEach((u) => {
        h += `<th style="font-size:.75em;color:var(--status-success, #166534)">➕ مثبت</th><th style="font-size:.75em;color:var(--status-danger, #9f2635)">➖ منفی</th><th style="font-size:.75em">📝 تکلیف</th><th style="font-size:.75em;color:var(--status-success, #166534)">✅ حاضر</th><th style="font-size:.75em;color:var(--status-warning, #85570c)">⏰ تأخیر</th>`;
      });
    });
    h += `<th style="font-size:.75em;color:var(--status-success, #166534);background:var(--theme-primary-soft, #fff5f3)">➕ مثبت</th><th style="font-size:.75em;color:var(--status-danger, #9f2635);background:var(--theme-primary-soft, #fff5f3)">➖ منفی</th>`;
    h += `</tr></thead><tbody>`;

    sortedStudents.forEach((s, i) => {
      const stats = calcStudentLesson(c, lesson, s.id);
      h += `<tr><td>${i + 1}</td><td>${esc(s.name)}</td>`;
      lesson.poudmans.forEach((p) => {
        p.units.forEach((u) => {
          const d = stats.details[p.id][u.id];
          h += `<td style="color:var(--status-success, #166534);text-align:center">${d.pos || 0}</td><td style="color:var(--status-danger, #9f2635);text-align:center">${d.neg || 0}</td><td style="text-align:center">${d.hw || 0}</td><td style="color:var(--status-success, #166534);text-align:center">${d.att.present || 0}</td><td style="color:var(--status-warning, #85570c);text-align:center">${d.att.late || 0}</td>`;
        });
      });
      h += `<td style="color:var(--status-success, #166534);text-align:center;background:var(--theme-primary-soft, #fff5f3);font-weight:bold">${stats.posCount}</td><td style="color:var(--status-danger, #9f2635);text-align:center;background:var(--theme-primary-soft, #fff5f3);font-weight:bold">${stats.negCount}</td>`;
      h += `</tr>`;
    });
    h += `</tbody></table>`;
  }
  h += `</div>`;
  return h;
}

function lessonSessionsFor(c, lesson, sourceSessions) {
  return sourceSessions
    .filter(
      (s) =>
        s.classId === c.id &&
        (lesson.usage === "supplemental"
          ? s.scheduledLessonId === lesson.id
          : s.lessonId === lesson.id),
    )
    .sort((a, b) => b.date.localeCompare(a.date) || b.period - a.period);
}

function renderLessonSessions(c, lesson, { page = 0 } = {}) {
  const supplemental = lesson.usage === "supplemental",
    destinations = (c.lessons || [lesson]).filter(
      (item) => item.usage !== "supplemental",
    ),
    lessonId = esc(lesson.id),
    classId = esc(c.id),
    schoolId =
      db.schools.find((school) => school.classes.some((cls) => cls.id === c.id))
        ?.id || "",
    date = todayISO(),
    selection = sessionScheduleSelection(
      {
        schoolId,
        classId: c.id,
        lessonId: lesson.id,
        date,
        ...(supplemental ? { scheduledLessonId: lesson.id } : {}),
      },
      "",
      db.sessions,
    );
  const preview = sessionSlotPreviewHtml(date, selection.period);
  const form =
    `<section class="card session-create"><header class="session-setup-heading"><span class="session-setup-symbol" aria-hidden="true">${EduIcons.html("calendar")}</span><div><h3>${supplemental ? "شروع جلسهٔ مکمل" : "شروع جلسه"}</h3><p>${supplemental ? "زمان جلسه از برنامهٔ مکمل است." : "ثبت جلسه فقط در روز و زنگِ برنامهٔ این درس."}</p></div></header><form class="session-create-form" novalidate data-session-school="${esc(schoolId)}" data-session-class="${classId}" data-session-lesson="${lessonId}"${supplemental ? ` data-session-scheduled-lesson="${lessonId}"` : ""} data-legacy-submit="ui-lesson:6" data-legacy-submit-arg0="${lessonId}">` +
    (supplemental
      ? '<label class="session-destination-field"' +
        (preview ? " hidden" : "") +
        '>این جلسه برای کدام درس است؟<select name="destinationLessonId" required><option value="">درس همین کلاس را انتخاب کنید</option>' +
        destinations
          .map(
            (item) =>
              `<option value="${esc(item.id)}">${esc(item.name)}</option>`,
          )
          .join("") +
        "</select></label>"
      : "") +
    '<label>تاریخ جلسه<input type="date" name="date" required data-session-calendar="lesson" data-legacy-change="ui-lesson:session-date" value="' +
    date +
    '"></label>' +
    '<label>زنگ طبق برنامه<select name="period" required data-legacy-change="ui-lesson:session-date">' +
    selection.options +
    "</select></label>" +
    `<button type="submit" data-session-start${preview ? " hidden" : ""}${supplemental && !destinations.length ? " disabled" : ""}>شروع یا ادامه جلسه</button><div data-session-slot-preview${preview ? "" : " hidden"}>${preview}</div></form>` +
    (supplemental && !destinations.length
      ? '<p class="session-schedule-hint">ابتدا یک درس عادی در همین کلاس تعریف کنید.</p>'
      : "") +
    '<p class="session-schedule-hint" data-session-schedule-status role="status">' +
    esc(selection.summary) +
    "</p></section>";
  return (
    form +
    renderLessonSessionDirectory(
      c,
      lesson,
      lessonSessionsFor(c, lesson, db.sessions),
      { page },
    )
  );
}

function renderLessonSessionDirectory(
  c,
  lesson,
  sessions,
  { annual = false, page = 0 } = {},
) {
  let h =
    '<section class="card session-directory"><header class="session-list-heading directory-heading directory-overview-heading"><span class="session-directory-symbol directory-symbol" aria-hidden="true">' +
    EduIcons.html("calendar") +
    '</span><div class="dashboard-directory-copy"><h3>' +
    (lesson.usage === "supplemental" ? "جلسات این مکمل" : "جلسات درس") +
    "</h3><p>" +
    (annual ? "جلسات سال، از جدید به قدیم" : "حضور و فعالیت هر جلسه") +
    '</p></div><div class="directory-overview-meta"><span class="lesson-count"><strong>' +
    sessions.length.toLocaleString("fa-IR") +
    "</strong> <span>جلسه</span></span>";
  if (sessions.length && !annual && lesson.usage !== "supplemental")
    h += `<details class="session-list-actions"><summary aria-label="گزینه‌های جلسات" title="گزینه‌های جلسات"><span aria-hidden="true">${EduIcons.html("more")}</span></summary><div><button class="danger" data-legacy-click="ui-lesson:7" data-legacy-click-arg0="${esc(c.id)}" data-legacy-click-arg1="${esc(lesson.id)}">حذف همه جلسات</button></div></details>`;
  return (
    h +
    "</div></header>" +
    renderLessonSessionList(c, lesson, sessions, page) +
    "</section>"
  );
}

function renderLessonSessionList(c, lesson, sessions, requestedPage = 0) {
  const pageSize = 5,
    pageCount = Math.max(1, Math.ceil(sessions.length / pageSize)),
    page = Math.min(pageCount - 1, Math.max(0, requestedPage)),
    start = page * pageSize;
  let h = `<div class="session-list" data-session-page="${page}">`;
  if (!sessions.length)
    h +=
      '<div class="empty"><strong>اولین جلسه را شروع کنید</strong><p>تاریخ و زنگ را در فرم بالا انتخاب کنید؛ سپس حضور و فعالیت کلاس را ثبت کنید.</p></div>';
  for (const session of sessions.slice(start, start + pageSize)) {
    const counts = EduReportAttendance.emptyCounts();
    for (const student of sessionStudents(c, session))
      EduReportAttendance.tally(
        counts,
        EduReportAttendance.normalize(session.attendance[student.id]),
      );
    const actualLesson =
      c.lessons?.find((item) => item.id === session.lessonId) || lesson;
    const pod = actualLesson.poudmans.find((p) => p.id === session.poudmanId);
    const unit = pod?.units.find((u) => u.id === session.unitId);
    const foreign =
      !!session.sourcePeriodId &&
      session.sourcePeriodId !== window.EduV24?.getReportContext().id;
    const id = esc(session.sourceSessionId || session.id),
      title =
        faDate(session.date) +
        " · زنگ " +
        (session.period + 1).toLocaleString("fa-IR");
    h +=
      `<article class="session-card${session.date === todayISO() ? " is-today" : ""}"><button type="button" class="session-open" ${foreign ? `data-workspace-action="year-session" data-workspace="${esc(session.sourcePeriodId)}" data-key="${esc(id)}"` : `data-legacy-click="ui-lesson:8" data-legacy-click-arg0="${esc(id)}"`} aria-label="ورود به جلسه ` +
      esc(title) +
      '"><span class="session-identity"><span class="session-calendar" aria-hidden="true">' +
      EduIcons.html("calendar") +
      '</span><span class="session-date"><strong>' +
      esc(faDate(session.date)) +
      '</strong><span class="session-date-meta"><span class="session-period">زنگ ' +
      (session.period + 1).toLocaleString("fa-IR") +
      "</span>" +
      (session.date === todayISO()
        ? '<span class="session-today">امروز</span>'
        : "") +
      "</span>" +
      (session.scheduledLessonId
        ? '<span class="session-origin-label">' +
          esc(
            lesson.usage === "supplemental"
              ? actualLesson.name
              : "مکمل: " + session.scheduledLessonName,
          ) +
          "</span>"
        : "") +
      (!foreign && db.supplementalPlans?.[lesson.id]
        ? '<span class="session-origin-label">' +
          esc(
            c.lessons.find(
              (item) =>
                item.id ===
                db.supplementalPlans[lesson.id].destinations[session.id],
            )?.name
              ? "انتخاب مقصد: " +
                  c.lessons.find(
                    (item) =>
                      item.id ===
                      db.supplementalPlans[lesson.id].destinations[session.id],
                  ).name
              : "درس اصلی تعیین نشده",
          ) +
          "</span>"
        : "") +
      "</span></span>";
    if (pod || unit)
      h +=
        '<span class="session-unit">' +
        esc([pod?.name, unit?.name].filter(Boolean).join(" / ")) +
        "</span>";
    h += `<span class="session-counts"><span class="session-present"><b>${(counts.present + counts.late).toLocaleString("fa-IR")}</b> حاضر</span><span class="session-absent"><b>${counts.absent.toLocaleString("fa-IR")}</b> غایب</span><span class="session-late"><b>${counts.late.toLocaleString("fa-IR")}</b> تأخیر</span><span class="session-leave"><b>${counts.leave.toLocaleString("fa-IR")}</b> مرخصی</span><span class="session-activities"><b>${session.scores.length.toLocaleString("fa-IR")}</b> فعالیت</span></span><span class="session-enter-label">ورود به جلسه <span aria-hidden="true">${EduIcons.html("arrow")}</span></span></button>`;
    if (!foreign)
      h +=
        '<button type="button" class="session-delete" data-legacy-click="ui-lesson:9" data-legacy-click-arg4="' +
        esc(id) +
        '" aria-label="حذف جلسه ' +
        esc(title) +
        '"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7"/></svg></button>';
    h += "</article>";
  }
  if (pageCount > 1) {
    const pageButton = (direction, label, target) =>
      `<button type="button" class="ghost ui-button ui-button-flat" data-ui-tone="navigate" data-workspace-action="lesson-sessions-page" data-direction="${direction}" data-page="${target}"${target < 0 || target >= pageCount ? " disabled" : ""}>${label}</button>`;
    h +=
      '<nav class="session-history-pager" aria-label="صفحه‌بندی جلسات درس">' +
      pageButton("previous", "قبلی", page - 1) +
      `<span class="session-history-page-status" role="status">صفحهٔ ${(page + 1).toLocaleString("fa-IR")} از ${pageCount.toLocaleString("fa-IR")}</span>` +
      pageButton("next", "بعدی", page + 1) +
      "</nav>";
  }
  return h + "</div>";
}
