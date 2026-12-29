function supplementalSessionPlanInfo(session) {
  return EduSupplementalMigration.inspect(
    new Map([
      ["meta", db],
      [
        "class:" + session.classId,
        getClassObj(session.schoolId, session.classId),
      ],
      ...db.sessions.map((item) => ["session:" + item.id, item]),
    ]),
    session.classId,
    session.lessonId,
  );
}

function mountSupplementalSessionPlan(
  root,
  session,
  { open = false, saved = false, transferred = false } = {},
) {
  root.querySelector(".session-supplemental-plan")?.remove();
  const heading = (title, status, icon = "book") =>
    `<summary><span class="session-transfer-icon">${EduIcons.html(icon)}</span><span class="session-transfer-heading"><strong>${title}</strong><small>${status}</small></span><span class="session-transfer-chevron" aria-hidden="true"></span></summary>`;
  if (session.scheduledLessonId) {
    if (!transferred && !db.supplementalPlans?.[session.scheduledLessonId])
      return;
    const remaining = db.sessions.filter(
      (s) =>
        s.classId === session.classId &&
        s.lessonId === session.scheduledLessonId &&
        !s.scheduledLessonId,
    );
    const destination = getClassObj(
      session.schoolId,
      session.classId,
    )?.lessons.find((l) => l.id === session.lessonId);
    root.querySelector(".session-context").insertAdjacentHTML(
      "afterend",
      `
      <details class="session-supplemental-plan" data-transfer-state="complete" open>
        ${heading("درس اصلی جلسه", "انتقال انجام شد", "check")}
        <div class="session-supplemental-plan-body"><p class="session-transfer-destination" role="status"><span>حضور، نمره و تدریس این جلسه در گزارشِ</span><strong>${esc(destination?.name || "درس مقصد")}</strong></p>
        ${remaining.length ? `<div class="session-supplemental-plan-actions is-single"><button type="button" class="ghost" data-workspace-action="supplemental-plan-next" data-key="${esc(session.id)}">${EduIcons.html("arrow")}<span>جلسهٔ بعدی برای انتقال</span></button></div><p class="session-supplemental-plan-progress"><span class="session-transfer-count">${remaining.length.toLocaleString("fa-IR")} جلسه باقی‌مانده</span></p>` : '<p class="session-supplemental-plan-progress">همهٔ جلسات این درس منتقل شدند.</p>'}</div>
      </details>`,
    );
    return;
  }
  const unavailable = (message) => {
    root.querySelector(".session-context").insertAdjacentHTML(
      "afterend",
      `<details class="session-supplemental-plan" data-transfer-state="review"${open ? " open" : ""}>
        ${heading("تعیین درس اصلی", "نیازمند بررسی", "shield")}
        <div class="session-supplemental-plan-body"><p role="status">${esc(message)}</p>${db.supplementalPlans?.[session.lessonId] ? "<p>انتخاب‌های قبلی محفوظ‌اند؛ انتقال انجام نشده است.</p>" : ""}</div>
      </details>`,
    );
  };
  let info;
  try {
    info = supplementalSessionPlanInfo(session);
  } catch (error) {
    unavailable(error.message);
    return;
  }
  if (!info.destinations.length) {
    unavailable(
      "درس اصلی دیگری در این کلاس وجود ندارد. ابتدا درس مقصد را در همین کلاس اضافه کنید و سپس این جلسه را دوباره باز کنید.",
    );
    return;
  }
  const selected = info.selected[session.id];
  const summary = `${info.sessions.length.toLocaleString("fa-IR")} جلسه باقی‌مانده`;
  root.querySelector(".session-context").insertAdjacentHTML(
    "afterend",
    `
    <details class="session-supplemental-plan"${open ? " open" : ""}>
      ${heading("تعیین درس اصلی", selected ? "در انتظار انتقال" : "جلسهٔ قدیمی")}
      <div class="session-supplemental-plan-body">
        <label class="session-field"><span>درس مقصد این زنگ</span><select data-supplemental-destination data-mutating="1"><option value="">درس مقصد را انتخاب کنید</option>${info.destinations.map((l) => `<option value="${esc(l.id)}"${l.id === selected ? " selected" : ""}>${esc(l.name)}</option>`).join("")}</select></label>
        <p class="session-transfer-hint">حضور، نمره و تدریس همراه همین جلسه منتقل می‌شوند.</p>
        <div class="session-supplemental-plan-actions"><button type="button" class="ghost" data-mutating="1" data-workspace-action="supplemental-plan-save" data-key="${esc(session.id)}">${EduIcons.html("save")}<span>ذخیره انتخاب</span></button><button type="button" class="success ghost" data-mutating="1" data-workspace-action="supplemental-plan-apply" data-key="${esc(session.id)}">${EduIcons.html("arrow")}<span>انتقال جلسه</span></button></div>
        <p class="session-supplemental-plan-progress" role="status"><span>${saved ? "ذخیره شد؛ آمادهٔ انتقال." : selected ? "انتخاب ذخیره شده؛ منتقل نشده." : "ابتدا انتخاب را ذخیره کنید."}</span><span class="session-transfer-count">${summary}</span></p>
        ${selected && !info.destinations.some((l) => l.id === selected) ? '<p role="alert">درس انتخاب‌شده دیگر معتبر نیست؛ دوباره انتخاب کنید.</p>' : ""}
      </div>
    </details>`,
  );
}

let supplementalPlanBusy = false;
async function saveSupplementalSessionPlan(button) {
  if (supplementalPlanBusy) return false;
  const id = button.dataset.key,
    isCurrent = preserveSessionAction(id);
  const access = currentSessionEditAccess(id);
  const panel = button.closest(".session-supplemental-plan");
  const select = panel?.querySelector("[data-supplemental-destination]");
  if (!button.isConnected || !access?.root.contains(button) || !select)
    throw Error("فرم جلسه تغییر کرده است؛ دوباره باز کنید.");
  const destination = select.value;
  supplementalPlanBusy = true;
  try {
    await flushDrafts({ strict: true });
    await writer.catch(() => {});
    assertEntityWritable();
    if (!isCurrent() || !button.isConnected || select.value !== destination)
      throw Error("انتخاب یا جلسه تغییر کرده است؛ دوباره ذخیره کنید.");
    const session = getSessionById(id),
      info = supplementalSessionPlanInfo(session);
    if (destination && !info.destinations.some((l) => l.id === destination))
      throw Error("درس مقصد همین کلاس را انتخاب کنید.");
    const plans = clone(db.supplementalPlans || {});
    const plan = plans[session.lessonId] || {
      classId: session.classId,
      destinations: {},
    };
    if (destination) plan.destinations[id] = destination;
    else delete plan.destinations[id];
    if (
      Object.keys(plan.destinations).length ||
      db.sessions.some(
        (s) =>
          s.classId === session.classId &&
          s.scheduledLessonId === session.lessonId,
      )
    )
      plans[session.lessonId] = plan;
    else delete plans[session.lessonId];
    if (Object.keys(plans).length) db.supplementalPlans = plans;
    else delete db.supplementalPlans;
    await saveDBV24({ sessionId: id, action: "تعیین درس اصلی جلسهٔ قدیمی" });
    if (isCurrent()) {
      mountSupplementalSessionPlan(access.root, session, {
        open: true,
        saved: true,
      });
      syncControlLocks();
    }
    return true;
  } finally {
    supplementalPlanBusy = false;
  }
}

function nextSupplementalSessionPlan(button) {
  if (supplementalPlanBusy) return false;
  const id = button.dataset.key,
    session = getSessionById(id);
  if (
    !button.isConnected ||
    currentSessionId !== id ||
    !currentSessionEditAccess(id)?.root.contains(button)
  )
    throw Error("پنجرهٔ جلسه تغییر کرده است.");
  const sourceId = session.scheduledLessonId || session.lessonId;
  const select = button
    .closest(".session-supplemental-plan")
    .querySelector("[data-supplemental-destination]");
  if (
    select &&
    select.value !== (db.supplementalPlans?.[sourceId]?.destinations[id] || "")
  )
    throw Error("ابتدا انتخاب این زنگ را ذخیره کنید.");
  const pending = db.sessions
    .filter(
      (s) =>
        s.classId === session.classId &&
        s.lessonId === sourceId &&
        !s.scheduledLessonId,
    )
    .sort((a, b) => a.date.localeCompare(b.date) || a.period - b.period);
  const next =
    pending.find(
      (s) =>
        s.id !== id &&
        (s.date > session.date ||
          (s.date === session.date && s.period > session.period)),
    ) ||
    pending.find((s) => s.id !== id) ||
    pending[0];
  if (next && openSessionModal(next) !== false) {
    const root = document.querySelector("#modalBody .session-workspace");
    mountSupplementalSessionPlan(root, next, { open: true });
    syncControlLocks();
  }
}

async function applySupplementalSessionPlan(button) {
  if (supplementalPlanBusy) return false;
  const id = button.dataset.key,
    isCurrent = preserveSessionAction(id),
    access = currentSessionEditAccess(id);
  if (!button.isConnected || !access?.root.contains(button))
    throw Error("پنجرهٔ جلسه تغییر کرده است.");
  supplementalPlanBusy = true;
  try {
    await flushDrafts({ strict: true });
    await writer.catch(() => {});
    assertEntityWritable();
    if (!isCurrent() || !button.isConnected)
      throw Error("جلسه یا بانک تغییر کرده است؛ انتقال انجام نشد.");
    const session = getSessionById(id),
      source = db,
      revision = workspace.revision;
    const info = supplementalSessionPlanInfo(session);
    const select = button
      .closest(".session-supplemental-plan")
      .querySelector("[data-supplemental-destination]");
    if (!select.value || select.value !== info.selected[id])
      throw Error("ابتدا تغییر انتخاب این زنگ را ذخیره کنید.");
    const records = EduSupplementalMigration.build(
      collectRecords(source),
      session.classId,
      session.lessonId,
      id,
    );
    if (
      !confirm(
        `فقط همین جلسه به «${info.destinations.find((l) => l.id === select.value).name}» منتقل شود؟ حضور، نمره، تدریس، تاریخ و زنگ حفظ می‌شوند. سایر جلسات تغییر نمی‌کنند.${info.sessions.length === 1 ? " این آخرین جلسه است و درس مبدأ به زنگ مکمل تبدیل می‌شود." : ""} پیش از انتقال پشتیبان محلی ساخته می‌شود؛ بازگشت از طریق بازیابی پشتیبان است.`,
      )
    )
      return false;
    const signature = JSON.stringify(source);
    await putBackup(source, SUPPLEMENTAL_SESSION_BACKUP_LABEL);
    if (
      !isCurrent() ||
      workspace.revision !== revision ||
      JSON.stringify(db) !== signature
    )
      throw Error(
        "سوابق حین تهیهٔ پشتیبان تغییر کردند؛ انتقال انجام نشد، دوباره بررسی کنید.",
      );
    const converted = records
      .get("class:" + session.classId)
      .lessons.find((l) => l.id === session.lessonId);
    Object.keys(info.lesson).forEach((key) => delete info.lesson[key]);
    Object.assign(info.lesson, converted);
    Object.assign(session, records.get("session:" + id));
    if (records.get("meta").supplementalPlans)
      db.supplementalPlans = records.get("meta").supplementalPlans;
    else delete db.supplementalPlans;
    await saveDBV24({
      action: "انتقال یک جلسهٔ قدیمی به درس اصلی",
      keepUndo: false,
    });
    if (isCurrent()) {
      render();
      openSessionModal(getSessionById(id));
      const root = document.querySelector("#modalBody .session-workspace");
      mountSupplementalSessionPlan(root, getSessionById(id), {
        transferred: true,
      });
      syncControlLocks();
    }
    return true;
  } finally {
    supplementalPlanBusy = false;
  }
}
