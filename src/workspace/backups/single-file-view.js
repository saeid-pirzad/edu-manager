// Presentation adapter: renders school and bank state without performing file operations.
function paintSingleFileBanner() {
  paintWelcomeStorageStatus();
  const element = document.getElementById("singleFileSummary");
  const content = EduBackupAutomaticView.summaryHtml(singleFileViewState());
  if (element && element.innerHTML !== content) element.innerHTML = content;
  const panel = document
    .getElementById("singleFileSummary")
    ?.closest?.(".backup-automatic");
  if (panel)
    for (const action of ["choose", "save", "stop"]) {
      const button = panel.querySelector(
        '[data-backup-file-action="' + action + '"]',
      );
      if (button)
        button.disabled =
          !window.showSaveFilePicker ||
          !!singleFileChoosing ||
          !!singleFileWriting ||
          (action !== "choose" && !singleFile);
    }
}
function paintWelcomeFileSummary(element, html) {
  if (!element || element.innerHTML === html) return;
  const focused = element.querySelector?.("button:focus");
  const scope = focused?.dataset.scope;
  const control = focused?.dataset.storageControl;
  element.innerHTML = html;
  if (scope === "school" || scope === "bank") {
    const target = element.querySelector?.(
      '[data-storage-control="' + control + '"][data-scope="' + scope + '"]',
    );
    const fallback = element.querySelector?.(
      '[data-storage-control="open"][data-scope="' + scope + '"]',
    );
    (target && !target.disabled
      ? target
      : fallback || element.querySelector?.("button:enabled")
    )?.focus({
      preventScroll: true,
    });
  }
}
function storageFileViews() {
  const service = globalThis.EduQuestionBankFileBackup?.service;
  const bank = service?.state() || {};
  return [
    {
      ...singleFileViewState(),
      scope: "school",
      message: singleFileMessage,
      needsAttention:
        singleFilePermissionNeeded ||
        singleFileFailure ||
        !!singleFile?.suspension,
      canRequest:
        !!singleFilePermissionNeeded &&
        !!window.showSaveFilePicker &&
        typeof singleFile?.handle?.requestPermission === "function" &&
        !singleFileChoosing &&
        !singleFileWriting,
    },
    {
      scope: "bank",
      purpose: "بانک سؤال و آزمون‌ها",
      name: bank.connected ? bank.name : "",
      savedAt: bank.savedAt,
      size: bank.size,
      state: bank.state,
      message: bank.message,
      canRequest: !!bank.connected && !!service?.supported?.(),
      supported: service?.supported?.() ?? !!window.showSaveFilePicker,
    },
  ];
}
function welcomeFileSummariesHtml(files = storageFileViews()) {
  return files.map((file) => EduBackupAutomaticView.compactHtml(file)).join("");
}
function paintWelcomeStorageStatus() {
  const app = document.getElementById("app");
  // The workspace bar exists only in the authenticated application shell.
  if (!app || !document.querySelector?.("#app .workspace-bar")) {
    paintFileAccessGate();
    return;
  }
  const files = storageFileViews();
  const context = app.querySelector(".schools-welcome .schools-period-context");
  let element = document.getElementById("welcomeFileSummary");
  if (context) {
    if (!element) {
      element = document.createElement("div");
      element.id = "welcomeFileSummary";
      element.className = "welcome-storage-region no-print";
      element.setAttribute("aria-label", "وضعیت پشتیبان خودکار");
    }
    if (element.parentElement !== context) context.append(element);
    paintWelcomeFileSummary(element, welcomeFileSummariesHtml(files));
  } else {
    element?.remove();
  }
  paintFileAccessGate(files);
}
function singleFileNoticeHtml(message = singleFileMessage) {
  return EduBackupAutomaticView.noticeHtml({
    purpose: "اطلاعات مدرسه",
    name: singleFile?.handle?.name,
    message,
  });
}
// Only presentation is shared; each file keeps its own permissions and safeguards.
function paintQuestionBankFileNotice() {
  paintWelcomeStorageStatus();
}
function singleFileStatus(message, { permission = false, saved = false } = {}) {
  singleFileMessage = message;
  singleFilePermissionNeeded = permission;
  singleFileNoticeSaved = saved;
  paintSingleFileBanner();
  const element = document.getElementById("singleFileStatus");
  if (element) {
    element.innerHTML = singleFileNoticeHtml(singleFileMessage);
    element.hidden = saved;
    const panel = element.closest?.("details.backup-automatic");
    if (permission && panel) panel.open = true;
  }
}
function singleFileViewState() {
  return {
    supported: !!window.showSaveFilePicker,
    purpose: "اطلاعات مدرسه",
    name: singleFile?.handle?.name,
    savedAt: singleFile?.savedAt,
    size: singleFile?.size,
    needsReview:
      singleFileFailure ||
      singleFilePermissionNeeded ||
      !!singleFile?.suspension,
    state: singleFilePermissionNeeded
      ? "permission"
      : singleFile?.suspension
        ? "paused"
        : singleFileFailure
          ? "error"
          : !singleFile
            ? "inactive"
            : singleFileWriting
              ? "busy"
              : singleFileNoticeSaved
                ? "active"
                : "paused",
  };
}
function singleFilePanel() {
  return EduBackupAutomaticView.html({
    ...singleFileViewState(),
    open: true,
    message: singleFileMessage,
    noticeHidden: singleFileNoticeSaved,
    fallback: singleFileFailure,
    disabled: { save: !singleFile, stop: !singleFile },
    ids: {
      summary: "singleFileSummary",
      status: "singleFileStatus",
      fallback: "singleFileFallback",
    },
    actions: {
      choose: { "data-workspace-action": "single-file-choose" },
      save: { "data-workspace-action": "single-file-save" },
      stop: { "data-workspace-action": "single-file-stop" },
    },
  });
}
function showSingleFileFallback(visible) {
  singleFileFailure = visible;
  const element = document.getElementById("singleFileFallback");
  if (element) {
    element.hidden = !visible;
    const panel = element.closest?.("details.backup-automatic");
    if (visible && panel) panel.open = true;
  }
}
