const sessionSaveButtonLocks = new WeakMap();
function setSessionSaveButtonLock(control, locked) {
  if (locked) {
    if (!sessionSaveButtonLocks.has(control))
      sessionSaveButtonLocks.set(
        control,
        control.getAttribute("aria-disabled"),
      );
    control.dataset.sessionSaveLock = "1";
    if (control.getAttribute("aria-disabled") !== "true")
      control.setAttribute("aria-disabled", "true");
  } else if (sessionSaveButtonLocks.has(control)) {
    const previous = sessionSaveButtonLocks.get(control);
    if (previous === null) control.removeAttribute("aria-disabled");
    else control.setAttribute("aria-disabled", previous);
    delete control.dataset.sessionSaveLock;
    sessionSaveButtonLocks.delete(control);
  }
}
function guardSessionSavingAction(event) {
  const control =
    event.type === "submit"
      ? event.submitter ||
        event.target.querySelector?.("button[data-session-save-lock]")
      : event.target.closest?.("button[data-session-save-lock]");
  if (
    !control?.matches?.("[data-session-save-lock]") ||
    !control.closest(".session-workspace")
  )
    return;
  event.preventDefault();
  event.stopImmediatePropagation();
}
function workspaceControlsReadOnly() {
  return (
    fileMode ||
    blocked ||
    connectionRetired ||
    resetBusy ||
    !ready ||
    periodLoading ||
    (db.settings.password && !isAuthenticated)
  );
}

function syncControlLocks() {
  // A conflict or authentication transition has its own recovery UI. Never
  // leave a native permission dialog masking it with unusable actions.
  if (
    typeof fileAccessWorkspaceReady === "function" &&
    !fileAccessWorkspaceReady()
  )
    resetFileAccessGate();
  const baseReadonly = workspaceControlsReadOnly();
  const readonly = baseReadonly || !!workspace?.closed;
  const modalBody = document.getElementById("modalBody");
  const sessionModalOpen = !!document.querySelector(
    "#modal:not(.hidden) #modalBody .session-workspace",
  );
  const modalWrite =
    modalBody &&
    !modalBody.querySelector("form") &&
    [...modalBody.querySelectorAll("[data-mutating]")].some(
      (el) => el.tagName !== "FORM",
    );
  const candidates = new Set(
    document.querySelectorAll(
      '[data-control-lock],[data-mutating]:is(input,select,textarea,button),form[data-mutating] :is(input,select,textarea,button),form[aria-busy="true"] :is(input,select,textarea,button)',
    ),
  );
  const modalGradebook = !!modalBody?.querySelector(
    "[data-grade-edit-surface]",
  );
  if (modalWrite && !modalGradebook)
    modalBody
      .querySelectorAll("input,select,textarea")
      .forEach((control) => candidates.add(control));
  candidates.forEach((control) => {
    // The question bank has its own repository, operation locks and backup file.
    if (control.closest(".qb-page")) return;
    const form = control.form;
    const formWrite = form?.dataset.mutating === "1";
    const field = control.matches("input,select,textarea");
    const mutation =
      control.dataset.mutating === "1" ||
      (formWrite && (field || control.type === "submit")) ||
      (modalWrite && !modalGradebook && field && modalBody.contains(control));
    if (mutation && control.dataset.gregorianTarget === undefined)
      control.dataset.mutating = "1";
    const assessmentInput = assessmentContext.handles(control)
      ? control
      : control.matches(".grade-clear")
        ? control.parentElement?.querySelector("[data-assessment-context]")
        : null;
    const controlReadonly = assessmentInput
      ? baseReadonly || assessmentContext.readOnly(assessmentInput)
      : readonly;
    setControlLock(control, "workspace-readonly", mutation && controlReadonly);
    setControlLock(
      control,
      "session-view-only",
      mutation &&
        !!control.closest(".session-workspace") &&
        !control.matches("[data-session-edit-control]") &&
        !isSessionEditable(currentSessionId),
    );
    const saving =
      mutation &&
      busy >
        (typeof inlineGradeWrites === "undefined" ? 0 : inlineGradeWrites) &&
      (!sessionModalOpen || modalBody?.contains(control)) &&
      !control.matches("[data-grade]");
    const stableButton =
      control.matches("button") && !!control.closest(".session-workspace");
    setSessionSaveButtonLock(control, saving && stableButton);
    setControlLock(control, "workspace-saving", saving && !stableButton);
    setControlLock(
      control,
      "form-saving",
      !!form?.matches('[aria-busy="true"]'),
    );
  });
  for (const form of document.querySelectorAll('form[data-mutating="1"]')) {
    if (form.closest(".qb-page")) continue;
    const existing = form.querySelector(".course-readonly-note");
    let note = form.querySelector(".control-lock-note");
    if (readonly && !existing && !note) {
      note = document.createElement("p");
      note.className = "control-lock-note";
      note.setAttribute("role", "status");
      (form.querySelector(".record-editor-context") || form).prepend(note);
    }
    if (note) {
      note.hidden = !readonly || !!existing;
      note.textContent = workspace?.closed
        ? "سال تحصیلی بسته است؛ این فرم فقط خواندنی است. گزارش و پشتیبان همچنان در دسترس‌اند."
        : "ویرایش فعلاً متوقف است؛ پیام وضعیت ذخیره‌سازی را بررسی کنید.";
    }
  }
  const assessmentOnly =
    !!modalBody?.querySelector("[data-assessment-context]") &&
    ![...modalBody.querySelectorAll("[data-mutating]")].some(
      (element) =>
        !element.matches("[data-grade],.grade-clear") &&
        element.tagName !== "FORM",
    );
  const modalReadonly = assessmentOnly
    ? [...modalBody.querySelectorAll("[data-assessment-context]")].every(
        (input) => assessmentContext.readOnly(input),
      )
    : readonly;
  let modalNote = modalBody?.querySelector(".standalone-lock-note");
  if (modalReadonly && modalWrite && !modalNote) {
    modalNote = document.createElement("p");
    modalNote.className = "control-lock-note standalone-lock-note";
    modalNote.setAttribute("role", "status");
    modalBody.prepend(modalNote);
  }
  if (modalNote) {
    modalNote.hidden = !modalReadonly || !modalWrite;
    modalNote.textContent = workspace?.closed
      ? "سال تحصیلی بسته است؛ این تنظیمات فقط نمایش داده می‌شوند."
      : "ویرایش فعلاً متوقف است؛ پیام وضعیت ذخیره‌سازی را بررسی کنید.";
  }
  syncSessionEditNotice();
  syncGradeEditAccess(baseReadonly);
  syncShamsiDisabledInputs();
}
const mutatingNames = [
  "confirmDeletion",
  "saveMembership",
  "saveEntityEditor",
  "savePeriodLabel",
  "saveSettings",
  "save",
  "copy",
  "gate",
  "addSchool",
  "deleteSchool",
  "addClass",
  "deleteClass",
  "addStudent",
  "deleteStudent",
  "addLesson",
  "deleteLesson",
  "saveEditStudent",
  "doTransfer",
  "saveLessonConfig",
  "saveMasterConfig",
  "clearMasterConfig",
  "toggleActiveDay",
  "changePeriods",
  "saveWeekStartDate",
  "setAllAttendance",
  "copyPreviousAttendance",
  "toggleAtt",
  "changeSessionDate",
  "updateSessionUnits",
  "saveSessionUnit",
  "addSessionScore",
  "removeSessionScore",
  "deleteSession",
  "deleteAllSessions",
  "addManualSession",
  "startSessionFromMaster",
  "restoreStudent",
  "commitCSV",
  "saveStudent",
  "confirmImport",
  "undoLast",
  "toggleUnitApply",
  "toggleAllApplyForLesson",
  "toggleUnitApplyDirect",
  "toggleAllApplyForLessonInLesson",
];
const mutationCall = new RegExp(
  "\\b(?:" + mutatingNames.join("|") + ")\\s*\\(",
);
function lockControls() {
  for (const element of document.querySelectorAll(
    "button,input,select,textarea,form",
  )) {
    if (element.closest(".qb-page")) continue;
    if (element.matches("[data-grade],.grade-clear,[data-mutating]"))
      element.dataset.mutating = "1";
    else {
      const handlers = ["onclick", "onchange", "oninput", "onsubmit"]
        .map((key) => element.getAttribute(key) || "")
        .join(" ");
      if (
        mutationCall.test(handlers) ||
        EduLegacyEvents.mutates(element, mutationCall)
      )
        element.dataset.mutating = "1";
    }
  }
  syncControlLocks();
}

function workspaceToolsHtml() {
  const button = (action, icon, title, extra = "", description = "") =>
    '<button type="button" class="ghost workspace-tool-button ' +
    extra +
    '" data-workspace-action="' +
    action +
    '"><span class="workspace-tool-icon" aria-hidden="true">' +
    EduIcons.html(icon) +
    '</span><span class="workspace-tool-copy"><span>' +
    esc(title) +
    "</span>" +
    (description
      ? '<span class="workspace-tool-description">' +
        esc(description) +
        "</span>"
      : "") +
    "</span></button>";
  return (
    '<details class="workspace-tools"><summary id="workspaceToolsToggle"><span class="workspace-tools-symbol" aria-hidden="true">' +
    EduIcons.html("settings") +
    '</span><span>ابزارها</span><span class="workspace-tools-chevron" aria-hidden="true"></span></summary><div class="workspace-tool-actions"><div class="workspace-tool-group">' +
    button(
      "periods",
      "calendar",
      "سال تحصیلی",
      "",
      "سال فعال، چهار مرحلهٔ ارزشیابی و کارنامه‌های نهایی",
    ) +
    button(
      "undo",
      "undo",
      "برگرداندن آخرین تغییر",
      "",
      "فقط آخرین تغییر ثبت‌شده در همین سال تحصیلی",
    ) +
    '<button type="button" class="ghost workspace-tool-button" data-header-action="settings"><span class="workspace-tool-icon" aria-hidden="true">' +
    EduIcons.html("settings") +
    '</span><span class="workspace-tool-copy"><span>تنظیمات برنامه</span><span class="workspace-tool-description">ظاهر و رمز ورود</span></span></button>' +
    "</div></div></details>"
  );
}
function draftReviewActionHtml() {
  if (
    !ready ||
    fileMode ||
    blocked ||
    resetBusy ||
    connectionRetired ||
    periodLoading ||
    (db.settings.password && !isAuthenticated) ||
    ![...drafts.values()].some((item) => item.review)
  )
    return "";
  return '<button type="button" class="ghost" data-workspace-action="review-drafts">بررسی نمرات ثبت‌نشده</button>';
}
function renderV24() {
  if (!ready) return;
  const coursePanel = courseUI.preserveEditor();
  const backupPage =
    state.view === "backups" ? document.getElementById("backupHub") : null;
  if (old.render() === false) return;
  const backupHost = document.getElementById("backupPageHost");
  if (backupPage && backupHost) backupHost.replaceChildren(backupPage);
  if (!backupPage || !backupHost || !backupHubSession?.isCurrent())
    mountBackupHubPage();
  courseUI.restoreEditor(coursePanel);
  paintWeekSettingsAccess();
  const app = document.getElementById("app");
  if (db.settings.password && !isAuthenticated) {
    const banner = document.createElement("div");
    banner.id = "saveStatus";
    banner.setAttribute("role", "status");
    app.prepend(banner);
    paintStatus();
    paintFileAccessGate();
    return;
  }
  const panel = document.createElement("div");
  panel.className = "workspace-bar workspace-bar-compact no-print";
  panel.innerHTML =
    (workspace.closed
      ? '<span class="workspace-closed-note">سال تحصیلی بسته است؛ فقط مشاهده</span>'
      : "") +
    '<span id="saveStatus" role="status" aria-live="polite"></span>' +
    workspaceToolsHtml() +
    draftReviewActionHtml();
  const topbar = app.querySelector(":scope > .topbar");
  if (topbar) app.prepend(topbar, panel);
  else app.prepend(panel);
  const tools = panel.querySelector(".workspace-tools");
  const settings = app.querySelector('.topbar [data-header-action="settings"]');
  if (settings) settings.replaceWith(tools);
  const welcome = app.querySelector(".schools-welcome");
  if (welcome) {
    welcome.insertAdjacentHTML("beforeend", attendanceReminderBellHtml());
    const footer = document.createElement("div");
    footer.className = "schools-welcome-footer";
    footer.innerHTML =
      '<div class="schools-period-context"><span>سال تحصیلی: <bdi>' +
      esc(
        String(workspace.year).replace(/\d/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[digit]),
      ) +
      "</bdi></span></div>";
    const about = welcome.querySelector(".schools-about");
    if (about) footer.append(about);
    welcome.append(footer);
  }
  paintQuestionBankFileNotice();
  if (db.migrationWarnings?.length) {
    const info = document.createElement("div");
    info.className = "card";
    info.textContent =
      "سوابق منتقل‌شده نیازمند بررسی: " + db.migrationWarnings.join(" | ");
    app.append(info);
  }
  if (fileMode) fileModeBanner(app);
  courseUI.activateCreate();
  applyDrafts();
  lockControls();
  paintStatus();
  void refreshYearLessonSessions();
  void refreshAttendanceReminders();
  globalThis.EduQuestionBankUI?.updateLayout?.();
}
