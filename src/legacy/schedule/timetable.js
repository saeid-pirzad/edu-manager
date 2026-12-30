function selectScheduleDay(day) {
  state.scheduleDay = Number(day);
  render();
}
function renderMaster() {
  const today = todayIdx(),
    date = todayISO(),
    parity = getWeekParity(date);
  const days = [...(db.activeDays || [0, 1, 2, 3, 4, 5])].sort((a, b) => a - b),
    periods = db.periods || 6;
  const selected = days.includes(state.scheduleDay)
    ? state.scheduleDay
    : days.includes(today)
      ? today
      : days[0];
  const number = (n) => n.toLocaleString("fa-IR");
  let weekly = 0;
  for (const day of days)
    for (let p = 0; p < periods; p++) {
      const e = getMasterEntry(day, p, date);
      if (e && (!state.masterFilter || e.classId === state.masterFilter))
        weekly++;
    }
  const slot = (day, p, compact = false) => {
    const entry = getMasterEntry(day, p, date),
      other =
        entry && state.masterFilter && entry.classId !== state.masterFilter;
    const cls = entry ? findClassById(entry.classId) : null,
      lesson = cls ? getLessonObj(cls.classObj, entry.lessonId) : null;
    const filled = entry && !other && lesson;
    let s =
      '<article class="week-slot ' +
      (filled ? "is-filled" : other ? "is-other" : "is-empty") +
      '">';
    if (!compact)
      s +=
        '<div class="week-period"><span>زنگ</span><strong>' +
        number(p + 1) +
        "</strong></div>";
    s += '<div class="week-slot-content">';
    if (filled) {
      s +=
        `<div class="week-class-label"><span class="week-class-name"><span class="week-color" style="background:${getClassColor(entry.classId)}"></span>${esc(cls.classObj.name)}</span><span class="week-school">${esc(cls.school.name)}</span></div><h4>${esc(lesson.name)}${lesson.usage === "supplemental" ? ' <span class="week-source-label">مکمل</span>' : ""}</h4><p>${esc(lesson.teacher || "دبیر تعیین نشده")}</p><div class="week-slot-actions no-print"><button data-legacy-click="schedule-timetable:0" data-legacy-click-arg5="${esc(day)}" data-legacy-click-arg6="${esc(p)}">بازکردن جلسه</button><button class="ghost" data-legacy-click="schedule-timetable:17" data-legacy-click-arg7="${esc(day)}" data-legacy-click-arg8="${esc(p)}" aria-label="تنظیم ` +
        esc(DAYS[day]) +
        " زنگ " +
        (p + 1) +
        '">تنظیم زنگ</button></div>';
    } else if (other) {
      s += `<h4>برنامه کلاس دیگر</h4><p>کلاس انتخاب‌شده در این زنگ برنامه ندارد.</p><button class="ghost no-print" data-legacy-click="schedule-timetable:1" data-legacy-click-arg0="${esc(day)}" data-legacy-click-arg1="${esc(p)}">بررسی برنامه</button>`;
    } else {
      s +=
        "<h4>" +
        (entry ? "درس نیازمند بررسی است" : "زنگ آزاد") +
        "</h4><p>" +
        (entry
          ? "تعریف درس این زنگ در دسترس نیست."
          : "برای این زنگ کلاس و درس انتخاب کنید.") +
        '</p><button class="week-add ghost no-print" data-legacy-click="week-configure" data-configure="' +
        (entry ? "yes" : "no") +
        '" data-day="' +
        day +
        '" data-period="' +
        p +
        '">' +
        EduIcons.html("add") +
        "<span>تنظیم برنامه</span></button>";
    }
    return s + "</div></article>";
  };
  let h = headerHtml();
  h +=
    '<section class="card week-overview" aria-labelledby="weekOverviewTitle"><div class="week-overview-info"><header class="week-overview-title"><span class="week-overview-symbol no-print" aria-hidden="true">' +
    EduIcons.html("calendar-week") +
    '</span><h2 id="weekOverviewTitle">برنامه هفتگی</h2><span class="week-parity ' +
    parity +
    '">هفته ' +
    (parity === "odd" ? "فرد" : "زوج") +
    '</span></header><div class="week-overview-details"><span class="week-overview-date">' +
    EduIcons.html("calendar") +
    '<span>از <time datetime="' +
    esc(getSaturdayOf(date)) +
    '">' +
    esc(faDate(getSaturdayOf(date))) +
    '</time></span></span><span class="week-overview-count"><strong>' +
    number(weekly) +
    '</strong><span>زنگ برنامه‌ریزی‌شده</span></span></div></div><label class="week-filter no-print">نمایش برنامه کلاس<select data-legacy-change="schedule-timetable:3"><option value="">همه کلاس‌ها</option>';
  for (const school of db.schools)
    for (const c of school.classes)
      h +=
        '<option value="' +
        esc(c.id) +
        '" ' +
        (state.masterFilter === c.id ? "selected" : "") +
        ">" +
        esc(school.name) +
        " — " +
        esc(c.name) +
        "</option>";
  h += "</select></label></section>";
  if (!days.length)
    h +=
      '<div class="card empty"><strong>روز کاری انتخاب نشده است</strong><p>از تنظیمات برنامه، روزهای تدریس خود را فعال کنید.</p></div>';
  else {
    h +=
      '<section class="week-agenda"><nav class="week-day-picker no-print" aria-label="انتخاب روز برنامه">';
    for (const d of days)
      h +=
        `<button type="button" aria-pressed="${d === selected}" data-legacy-click="schedule-timetable:4" data-legacy-click-arg1="${esc(d)}"><span>` +
        esc(DAYS[d]) +
        "</span>" +
        (d === today ? "<small>امروز</small>" : "") +
        "</button>";
    const count = Array.from({ length: periods }, (_, p) =>
      getMasterEntry(selected, p, date),
    ).filter(
      (e) => e && (!state.masterFilter || e.classId === state.masterFilter),
    ).length;
    h +=
      '</nav><header class="week-day-heading"><div class="week-day-identity"><span class="week-day-symbol no-print" aria-hidden="true">' +
      EduIcons.html("calendar-week") +
      "</span><h3>" +
      esc(DAYS[selected]) +
      '</h3></div><dl class="week-day-stats" aria-label="خلاصهٔ زنگ‌های روز"><div class="week-day-stat is-scheduled"><dt>دارای برنامه</dt><dd>' +
      number(count) +
      '</dd></div><div class="week-day-stat"><dt>کل زنگ‌ها</dt><dd>' +
      number(periods) +
      '</dd></div></dl></header><div class="week-slot-list">';
    for (let p = 0; p < periods; p++) h += slot(selected, p);
    h += "</div></section>";
  }
  h +=
    '<details class="card week-settings no-print" ' +
    (state.masterSettingsOpen ? "open" : "") +
    ' data-legacy-toggle="week-settings-toggle"><summary><span class="week-settings-heading"><span class="week-settings-symbol" aria-hidden="true">' +
    EduIcons.html("settings") +
    '</span><span class="week-settings-title"><strong>تنظیمات روزها و زنگ‌ها</strong><small>روزهای تدریس، تعداد زنگ‌ها و مبنای هفته</small></span></span></summary><div class="week-settings-body"><section class="week-settings-days"><h4><span class="week-setting-icon" aria-hidden="true">' +
    EduIcons.html("calendar-week") +
    '</span>روزهای کاری</h4><p>روزهای تدریس خود را مشخص کنید.</p><div class="week-working-days">';
  for (const [i, day] of DAYS.entries())
    h +=
      `<label><input type="checkbox" ${days.includes(i) ? "checked" : ""} data-legacy-change="schedule-timetable:5" data-legacy-change-arg1="${esc(i)}"><span>` +
      esc(day) +
      "</span></label>";
  h +=
    `</div></section><section class="week-settings-periods"><h4><span class="week-setting-icon" aria-hidden="true">${EduIcons.html("clock")}</span>تعداد زنگ‌های روزانه</h4><p>تعداد زنگ‌های هر روز را مشخص کنید.</p><div class="week-period-controls"><button class="ghost" data-legacy-click="schedule-timetable:6" aria-label="کاهش تعداد زنگ"><svg class="week-step-icon" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M4 10h12"/></svg></button><strong>` +
    number(periods) +
    ` زنگ</strong><button class="ghost" data-legacy-click="schedule-timetable:7" aria-label="افزایش تعداد زنگ"><svg class="week-step-icon" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M4 10h12"/><path d="M10 4v12"/></svg></button></div><p class="week-save-hint">تغییر روزها و تعداد زنگ‌ها خودکار ذخیره می‌شود.</p></section><section class="week-settings-origin"><h4><span class="week-setting-icon" aria-hidden="true">${EduIcons.html("calendar")}</span>مبنای هفته‌های فرد و زوج</h4><p>تاریخ شنبه‌ای را انتخاب کنید که مبنای محاسبه هفته‌ها باشد.</p><div class="week-start-date"><label>تاریخ شروع<input type="date" id="weekStartInput" data-mutating="1" value="` +
    esc(db.settings.weekStartDate || date) +
    `" data-legacy-change="schedule-timetable:8"></label><span class="shamsi-display" id="shamsiWeekStart">` +
    esc(toShamsi(db.settings.weekStartDate || date)) +
    `</span><button data-legacy-click="schedule-timetable:9">ذخیره تاریخ مبنا</button></div></section></div></details>`;
  return h;
}

async function legacy_toggleActiveDay(dayIdx) {
  if (!db.activeDays) db.activeDays = [0, 1, 2, 3, 4, 5];
  const idx = db.activeDays.indexOf(dayIdx);
  if (idx === -1) db.activeDays.push(dayIdx);
  else db.activeDays.splice(idx, 1);
  db.activeDays.sort((a, b) => a - b);
  await saveDB();
  render();
}
async function legacy_saveWeekStartDate() {
  const v = document.getElementById("weekStartInput").value;
  if (!v) return alert("تاریخ را وارد کنید");
  db.settings.weekStartDate = v;
  await saveDB();
  render();
  alert("✅ تاریخ شروع محاسبه ذخیره شد");
}
async function legacy_changePeriods(d) {
  const next = clamp((db.periods || 6) + d, 1, 12);
  const occupied = Object.entries(db.masterSchedule || {}).filter(
    ([key, value]) => value && Number(key.split("-")[1]) >= next,
  );
  if (next < (db.periods || 6) && occupied.length) {
    alert(
      "کاهش تعداد زنگ‌ها انجام نشد؛ ابتدا برنامه زنگ‌های " +
        [...new Set(occupied.map(([key]) => Number(key.split("-")[1]) + 1))]
          .sort((a, b) => a - b)
          .join("، ") +
        " را جابه‌جا یا پاک کنید.",
    );
    return;
  }
  db.periods = next;
  await saveDB();
  render();
}

let masterConfigEditAccess = null;

function assertMasterConfigEditable(day, period) {
  const access = masterConfigEditAccess;
  if (
    !access ||
    !access.editable ||
    access.day !== day ||
    access.period !== period ||
    access.data !== db ||
    !access.root.isConnected ||
    document.querySelector("#modalBody .week-config-editor") !== access.root ||
    document.getElementById("modal").classList.contains("hidden")
  )
    throw Error("ابتدا ویرایش برنامهٔ این زنگ را فعال کنید.");
}

function enableMasterConfigEditing(button) {
  const access = masterConfigEditAccess;
  if (
    !access ||
    access.data !== db ||
    !access.root.isConnected ||
    document.querySelector("#modalBody .week-config-editor") !== access.root ||
    !access.root.contains(button) ||
    button.disabled ||
    document.getElementById("modal").classList.contains("hidden")
  )
    return;
  access.editable = true;
  access.root.dataset.configMode = "edit";
  access.root
    .querySelectorAll("select")
    .forEach((control) => setControlLock(control, "schedule-view", false));
  document.getElementById("modalTitle").textContent =
    "ویرایش " + DAYS[access.day] + " — زنگ " + (access.period + 1);
  access.root.querySelector("select")?.focus();
}

function openMasterConfig(day, period) {
  const cur = getBothEntries(day, period);
  const existing = !!(cur.all || cur.odd || cur.even);
  const allClasses = [];
  db.schools.forEach((s) =>
    s.classes.forEach((c) => allClasses.push({ school: s, class: c })),
  );
  if (!allClasses.length) {
    showModal(
      "تنظیم زنگ",
      `<p class="empty">ابتدا مدرسه و کلاس بسازید</p><button data-legacy-click="schedule-timetable:10">بستن</button>`,
    );
    return;
  }
  function classSelect(id, val) {
    return `<select id="${id}" style="flex:1" data-legacy-change="schedule-timetable:11" data-legacy-change-arg1="${esc(id)}">
      <option value="">— هیچ —</option>
      ${allClasses.map((x) => `<option value="${x.class.id}" ${x.class.id === val ? "selected" : ""}>${esc(x.school.name)} / ${esc(x.class.name)}</option>`).join("")}
    </select>`;
  }
  function lessonSelect(id, classId, lessonId) {
    if (!classId)
      return `<select id="${id}" style="flex:1"><option value="">— اول کلاس —</option></select>`;
    const cls = findClassById(classId);
    if (!cls)
      return `<select id="${id}" style="flex:1"><option value="">— خطا —</option></select>`;
    return `<select id="${id}" style="flex:1">
      <option value="">— درس —</option>
      ${(cls.classObj.lessons || []).map((l) => `<option value="${l.id}" ${l.id === lessonId ? "selected" : ""}>${esc(l.name)}${l.usage === "supplemental" ? " · مکمل" : ""}</option>`).join("")}
    </select>`;
  }

  let h =
    '<div class="week-config-intro"><strong>' +
    esc(DAYS[day]) +
    " · زنگ " +
    (period + 1).toLocaleString("fa-IR") +
    '</strong><p>برنامه ثابت را انتخاب کنید؛ اگر درس هفته‌های فرد و زوج متفاوت است، استثناها را هم مشخص کنید.</p></div><section class="week-config-section"><h4>برنامه ثابت همه هفته‌ها</h4><label for="cfgAllClass">کلاس</label>' +
    classSelect("cfgAllClass", cur.all?.classId) +
    '<label for="cfgAllLesson">درس</label>' +
    lessonSelect("cfgAllLesson", cur.all?.classId, cur.all?.lessonId) +
    "</section>";
  h += `<details class="week-config-exceptions" ${cur.odd || cur.even ? "open" : ""}><summary>برنامه متفاوت برای هفته فرد یا زوج</summary><section class="week-config-section"><h4>هفته‌های فرد</h4><label for="cfgOddClass">کلاس</label>${classSelect("cfgOddClass", cur.odd?.classId)}<label for="cfgOddLesson">درس</label>${lessonSelect("cfgOddLesson", cur.odd?.classId, cur.odd?.lessonId)}</section><section class="week-config-section"><h4>هفته‌های زوج</h4><label for="cfgEvenClass">کلاس</label>${classSelect("cfgEvenClass", cur.even?.classId)}<label for="cfgEvenLesson">درس</label>${lessonSelect("cfgEvenLesson", cur.even?.classId, cur.even?.lessonId)}</section></details><p class="week-config-note">برنامه فرد یا زوج، در همان هفته جایگزین برنامه ثابت می‌شود. نام دبیر از مشخصات درس خوانده می‌شود.</p><div class="week-config-actions"><button data-legacy-click="schedule-timetable:18" data-legacy-click-arg5="${esc(day)}" data-legacy-click-arg6="${esc(period)}">ذخیره برنامه</button><button class="ghost" data-legacy-click="schedule-timetable:12">انصراف</button><button class="danger" data-legacy-click="schedule-timetable:19" data-legacy-click-arg7="${esc(day)}" data-legacy-click-arg8="${esc(period)}">پاک‌کردن این زنگ</button></div>`;

  h =
    '<div class="week-config-editor" data-config-mode="' +
    (existing ? "view" : "edit") +
    '">' +
    (existing
      ? '<div class="week-config-access"><span>مشاهدهٔ برنامه؛ برای تغییر، ویرایش را فعال کنید.</span><button type="button" class="ghost" data-mutating="1" data-legacy-click="week-config-enable-edit">' +
        EduIcons.html("edit") +
        "ویرایش</button></div>"
      : "") +
    h +
    "</div>";
  if (
    showModal(
      (existing ? "مشاهدهٔ " : "تنظیم ") + DAYS[day] + " — زنگ " + (period + 1),
      h,
    ) === false
  )
    return;
  const root = document.querySelector("#modalBody .week-config-editor");
  masterConfigEditAccess = { root, data: db, day, period, editable: !existing };
  root
    .querySelectorAll("select")
    .forEach((control) => setControlLock(control, "schedule-view", existing));
}

function updateLessonOptions(classSelectId) {
  const classId = document.getElementById(classSelectId).value;
  const lessonSelectId = classSelectId.replace("Class", "Lesson");
  const sel = document.getElementById(lessonSelectId);
  if (!sel) return;
  if (!classId) {
    sel.innerHTML = '<option value="">— اول کلاس —</option>';
    return;
  }
  const cls = findClassById(classId);
  if (!cls) {
    sel.innerHTML = '<option value="">— خطا —</option>';
    return;
  }
  sel.innerHTML =
    '<option value="">— درس —</option>' +
    (cls.classObj.lessons || [])
      .map(
        (l) =>
          `<option value="${l.id}">${esc(l.name)}${l.usage === "supplemental" ? " · مکمل" : ""}</option>`,
      )
      .join("");
}

async function legacy_saveMasterConfig(day, period) {
  db.masterSchedule = db.masterSchedule || {};
  const map = {
    all: { c: "cfgAllClass", l: "cfgAllLesson" },
    odd: { c: "cfgOddClass", l: "cfgOddLesson" },
    even: { c: "cfgEvenClass", l: "cfgEvenLesson" },
  };
  Object.keys(map).forEach((k) => {
    const classId = document.getElementById(map[k].c).value;
    const lessonId = document.getElementById(map[k].l).value;
    const key = `${day}-${period}-${k}`;
    if (classId && lessonId) {
      const cls = findClassById(classId);
      if (cls)
        db.masterSchedule[key] = {
          schoolId: cls.school.id,
          classId,
          lessonId,
        };
    } else {
      delete db.masterSchedule[key];
    }
  });
  await saveDB();
  closeModal();
  render();
}

async function legacy_clearMasterConfig(day, period) {
  if (!confirm("کل تنظیمات این زنگ پاک شوند؟")) return;
  delete db.masterSchedule[`${day}-${period}-all`];
  delete db.masterSchedule[`${day}-${period}-odd`];
  delete db.masterSchedule[`${day}-${period}-even`];
  await saveDB();
  closeModal();
  render();
}

function legacy_clickMasterCell(day, period) {
  const entry = getMasterEntry(day, period, todayISO());
  if (!entry || !entry.lessonId) {
    openMasterConfig(day, period);
    return;
  }
  const cls = findClassById(entry.classId);
  if (!cls) {
    alert("کلاس/درس حذف شده. لطفاً مجدد تنظیم کنید");
    openMasterConfig(day, period);
    return;
  }
  const sourceLesson = cls.classObj.lessons.find(
    (item) => item.id === entry.lessonId,
  );
  if (!sourceLesson) {
    openMasterConfig(day, period);
    return;
  }
  const supplemental = sourceLesson.usage === "supplemental",
    destinations = cls.classObj.lessons.filter(
      (item) => item.usage !== "supplemental",
    );

  const allClasses = [];
  db.schools.forEach((s) =>
    s.classes.forEach((c) => allClasses.push({ school: s, class: c })),
  );

  const existing = db.sessions
    .filter((s) => {
      const sd = getDayIdxFromDate(s.date);
      return s.classId === entry.classId && s.period === period && sd === day;
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  let h = `<header class="session-setup-heading">
    <span class="session-setup-symbol" aria-hidden="true">${EduIcons.html("calendar")}</span>
    <div><span class="session-setup-eyebrow">برنامه هفتگی</span><h4>${esc(DAYS[day])} · زنگ ${(period + 1).toLocaleString("fa-IR")}</h4><p>${supplemental ? "مکمل: " + esc(sourceLesson.name) : "کلاس، درس و تاریخ جلسه را بررسی کنید."}</p></div>
  </header>
  <div class="session-setup-grid">
    <label class="session-field session-field-wide" for="sessNewClass"><span>کلاس</span>
      <select id="sessNewClass" data-legacy-change="schedule-timetable:13"${supplemental ? " disabled" : ""}>
        ${allClasses.map((x) => `<option value="${x.class.id}" ${x.class.id === entry.classId ? "selected" : ""}>${esc(x.school.name)} / ${esc(x.class.name)}</option>`).join("")}
      </select>
    </label>
    <label class="session-field session-field-wide${supplemental ? " session-destination-field" : ""}" for="sessNewLesson"><span>${supplemental ? "این جلسه برای کدام درس است؟" : "درس"}</span>
      <select id="sessNewLesson" data-legacy-change="session-destination-change" required>
        ${supplemental ? '<option value="">درس همین کلاس را انتخاب کنید</option>' : ""}
        ${destinations.map((l) => `<option value="${esc(l.id)}" ${l.id === entry.lessonId ? "selected" : ""}>${esc(l.name)}</option>`).join("")}
      </select>
    </label>
    <label class="session-field" for="sessNewDate"><span>تاریخ جلسه</span>
      <input type="date" id="sessNewDate" data-session-calendar="master" value="${todayISO()}" data-legacy-change="schedule-timetable:14">
      <span class="shamsi-display" id="shamsiSessNew">${toShamsi(todayISO())}</span>
    </label>
  </div>
  <p class="session-setup-help">برای زنگ ثبت‌شده، همان جلسه را باز کنید.</p>
  <div class="session-setup-actions">
    <button type="button" class="ui-button ui-button-flat" data-ui-tone="session-start" data-ui-variant="solid" data-session-start data-legacy-click="schedule-timetable:15" data-legacy-click-arg6="${esc(day)}" data-legacy-click-arg7="${esc(period)}"${supplemental && !destinations.length ? " disabled" : ""}><span class="ui-button-label">شروع / ادامه جلسه</span>${EduIcons.html("arrow")}</button>
  </div><div data-session-slot-preview hidden></div>`;

  if (existing.length) {
    h += `<section class="session-setup-history" data-history-class="${esc(entry.classId)}"><header><h4>جلسات قبلی این زنگ</h4><span>${existing.length.toLocaleString("fa-IR")} جلسه</span></header><div class="session-setup-recent"></div></section>`;
  }
  if (
    showModal(
      "ثبت جلسه",
      `<div class="session-start-panel" data-session-day="${esc(day)}" data-session-period="${esc(period)}"${supplemental ? ` data-session-scheduled-lesson="${esc(sourceLesson.id)}" data-session-source-class="${esc(entry.classId)}" data-session-source-school="${esc(cls.school.id)}"` : ""}>` +
        h +
        (supplemental && !destinations.length
          ? '<p class="session-schedule-hint">ابتدا یک درس عادی در همین کلاس تعریف کنید.</p>'
          : "") +
        "</div>",
    ) === false
  )
    return;
  refreshMasterSessionDate();
  renderSessionSetupHistory();
}

function refreshMasterSessionDate() {
  const input = document.getElementById("sessNewDate");
  if (!input) return;
  if (input.value && !sessionCalendarDateAllowed(input, input.value)) {
    input.value = "";
    if (typeof syncShamsiInput === "function") syncShamsiInput(input);
  }
  const display = document.getElementById("shamsiSessNew");
  if (display) display.textContent = input.value ? toShamsi(input.value) : "";
  const panel = input.closest(".session-start-panel");
  refreshSessionSlotPreview(
    panel,
    input.value,
    Number(panel?.dataset.sessionPeriod),
  );
}

function renderSessionSetupHistory(requestedPage = 0, focusPager = false) {
  const history = document.querySelector("#modalBody .session-setup-history");
  const panel = history?.closest(".session-start-panel");
  if (!panel) return;
  const classId = history.dataset.historyClass;
  const cls = findClassById(classId);
  if (!cls) return;
  const day = Number(panel.dataset.sessionDay);
  const period = Number(panel.dataset.sessionPeriod);
  const existing = db.sessions
    .filter(
      (s) =>
        s.classId === classId &&
        s.period === period &&
        getDayIdxFromDate(s.date) === day,
    )
    .sort((a, b) => b.date.localeCompare(a.date));
  const pageSize = 5;
  const pageCount = Math.max(1, Math.ceil(existing.length / pageSize));
  const page = Math.max(
    0,
    Math.min(
      Number.isInteger(Number(requestedPage)) ? Number(requestedPage) : 0,
      pageCount - 1,
    ),
  );
  history.dataset.historyPage = String(page);
  history.querySelector("header > span").textContent =
    `${existing.length.toLocaleString("fa-IR")} جلسه`;
  let rows = "";
  existing.slice(page * pageSize, (page + 1) * pageSize).forEach((s) => {
    const present = Object.values(s.attendance || {}).filter(
      (x) => x === "present" || (typeof x === "string" && x.startsWith("late")),
    ).length;
    const total = sessionStudents(cls.classObj, s).length;
    const lessonName = cls.classObj.lessons.find(
      (l) => l.id === s.lessonId,
    )?.name;
    rows += `<button type="button" class="session-setup-recent-item" data-legacy-click="schedule-timetable:16" data-legacy-click-arg0="${esc(s.id)}">
        <span class="session-setup-recent-copy"><strong>${esc(faDate(s.date))}</strong>${lessonName ? `<span>${esc(lessonName)}</span>` : ""}<small>${present}/${total} حاضر · ${(s.scores || []).length} امتیاز</small></span>
        <span class="session-setup-recent-arrow" aria-hidden="true">${EduIcons.html("arrow")}</span>
      </button>`;
  });
  history.querySelector(".session-setup-recent").innerHTML = rows;
  history.querySelector(".session-history-pager")?.remove();
  if (pageCount <= 1) return;
  const number = (value) => value.toLocaleString("fa-IR");
  const control = (target, label, disabled = false, current = false) =>
    `<button type="button" class="ghost ui-button ui-button-flat" data-ui-tone="navigate" data-legacy-click="session-history-page" data-history-page="${target}"${disabled ? " disabled" : ""}${current ? ' aria-current="page" data-ui-variant="solid"' : ""} aria-label="${esc(label === "قبلی" || label === "بعدی" ? label : "صفحه " + label)}">${esc(label)}</button>`;
  let nav =
    control(page - 1, "قبلی", page === 0) +
    '<div class="session-history-pages">';
  const start = Math.max(0, Math.min(page - 1, pageCount - 3));
  for (let target = start; target < Math.min(pageCount, start + 3); target++)
    nav += control(target, number(target + 1), false, target === page);
  nav += "</div>" + control(page + 1, "بعدی", page === pageCount - 1);
  nav += `<span class="session-history-page-status" role="status">صفحه ${number(page + 1)} از ${number(pageCount)}</span>`;
  history.insertAdjacentHTML(
    "beforeend",
    `<nav class="session-history-pager" aria-label="صفحه‌بندی جلسات قبلی">${nav}</nav>`,
  );
  if (focusPager)
    history
      .querySelector('[aria-current="page"]')
      ?.focus({ preventScroll: true });
}

function updateSessionLessonOptions() {
  const classId = document.getElementById("sessNewClass").value;
  const sel = document.getElementById("sessNewLesson");
  if (!sel) return;
  const cls = findClassById(classId);
  if (!cls) {
    sel.innerHTML = '<option value="">ابتدا کلاس را انتخاب کنید</option>';
    return;
  }
  sel.innerHTML = (cls.classObj.lessons || [])
    .filter((lesson) => lesson.usage !== "supplemental")
    .map((l) => `<option value="${l.id}">${esc(l.name)}</option>`)
    .join("");
  refreshMasterSessionDate();
}

async function legacy_startSessionFromMaster(day, period) {
  const date = document.getElementById("sessNewDate").value;
  const classId = document.getElementById("sessNewClass").value;
  const lessonId = document.getElementById("sessNewLesson").value;

  if (!date) return alert("تاریخ را انتخاب کنید");
  if (!classId || !lessonId) return alert("کلاس و درس را انتخاب کنید");

  const dIdx = getDayIdxFromDate(date);
  if (dIdx !== day) {
    if (
      !confirm(
        `تاریخ ${faDate(date)} روز ${DAYS[dIdx]} است، نه ${DAYS[day]}. ادامه می‌دهید؟`,
      )
    )
      return;
  }

  let session = db.sessions.find(
    (s) => s.classId === classId && s.date === date && s.period === period,
  );
  if (!session) {
    const cls = findClassById(classId);
    session = {
      id: uid(),
      schoolId: cls.school.id,
      classId: classId,
      date,
      period,
      lessonId: lessonId,
      poudmanId: null,
      unitId: null,
      attendance: {},
      scores: [],
      roster: snapshotRoster(cls.classObj),
    };
    db.sessions.push(session);
    await saveDB({ sessionId: session.id });
  } else if (session.lessonId !== lessonId) {
    alert(
      "این زنگ برای درس دیگری ثبت شده است؛ برای حفظ سابقه جلسه قبلی باز می‌شود.",
    );
  }
  openSessionModal(session);
}
function openExistingSession(id) {
  const sess = db.sessions.find((s) => s.id === id);
  if (sess) openSessionModal(sess);
}
