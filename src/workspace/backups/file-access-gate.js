// Connected external files need attention, not another database. Painting a
// status never requests a permission, writes a file or approves replacement.
let fileAccessBusy = false,
  fileAccessNavigating = false,
  fileAccessError = "",
  fileAccessGeneration = 0,
  fileAccessDeferredObserver = null;

function fileAccessWorkspaceReady() {
  return (
    ready &&
    !fileMode &&
    !blocked &&
    !resetBusy &&
    !connectionRetired &&
    !periodLoading &&
    !fullRestoreBusy &&
    (!db.settings.password || isAuthenticated) &&
    !!document.querySelector("#app .workspace-bar")
  );
}
function fileNeedsAccess(file) {
  return (
    !!file.name &&
    file.supported !== false &&
    ["permission", "paused", "error"].includes(file.state) &&
    (file.scope !== "school" || !!file.needsAttention)
  );
}
function resetFileAccessGate() {
  fileAccessDeferredObserver?.disconnect();
  fileAccessDeferredObserver = null;
  fileAccessGeneration++;
  fileAccessBusy = false;
  fileAccessNavigating = false;
  fileAccessError = "";
  const dialog = document.getElementById("fileAccessDialog");
  if (dialog?.open) dialog.close();
  dialog?.remove();
}
function paintFileAccessGate(files = storageFileViews()) {
  if (!fileAccessWorkspaceReady()) {
    resetFileAccessGate();
    return;
  }
  let dialog = document.getElementById("fileAccessDialog");
  const needed = files.some(fileNeedsAccess);
  // Repair, manual export and explicit disconnection must remain reachable.
  if (
    state.view === "backups" ||
    (!needed && !fileAccessBusy && !fileAccessNavigating)
  ) {
    fileAccessDeferredObserver?.disconnect();
    fileAccessDeferredObserver = null;
    if (dialog?.open) dialog.close();
    fileAccessError = "";
    return;
  }
  // Let an already-open question-bank confirmation finish first. Its content
  // is deliberately inert, so obscuring its only active controls would trap
  // the user. Recheck once it is removed, without polling or losing its draft.
  if (
    !dialog?.open &&
    document.querySelector(".qb-confirm,.qb-backup-confirm")
  ) {
    if (!fileAccessDeferredObserver) {
      const observer = new MutationObserver(() => {
        if (fileAccessDeferredObserver !== observer) return;
        if (document.querySelector(".qb-confirm,.qb-backup-confirm")) return;
        observer.disconnect();
        fileAccessDeferredObserver = null;
        paintFileAccessGate();
      });
      fileAccessDeferredObserver = observer;
      observer.observe(document.getElementById("app"), {
        childList: true,
        subtree: true,
      });
    }
    return;
  }
  if (!dialog) {
    dialog = document.createElement("dialog");
    dialog.id = "fileAccessDialog";
    dialog.className = "file-access-dialog no-print";
    dialog.dir = "rtl";
    dialog.setAttribute("aria-labelledby", "fileAccessTitle");
    dialog.setAttribute("aria-describedby", "fileAccessDescription");
    dialog.setAttribute("aria-modal", "true");
    dialog.tabIndex = -1;
    // The top layer keeps an existing editor and its unsaved fields intact
    // underneath. Native modal inertness prevents accidental background edits.
    dialog.addEventListener("cancel", (event) => event.preventDefault());
    dialog.addEventListener("keydown", (event) => {
      // Some browsers' automatic CloseWatcher cancellation is not cancelable
      // when a dialog opened without user activation. Stop Escape's default
      // action as well as preventing it from reaching the underlying editor.
      if (event.key === "Escape") event.preventDefault();
      event.stopPropagation();
    });
    dialog.addEventListener("close", () => {
      // Recheck browser/back-button dismissal too. Intentional closure after
      // success, navigation to settings or reset is exempt in the painter.
      if (dialog.isConnected && !dialog.open) paintFileAccessGate();
    });
    dialog.addEventListener("click", handleFileAccessAction);
    document.body.append(dialog);
  }
  paintWelcomeFileSummary(
    dialog,
    EduBackupAutomaticView.accessHtml({
      files: files.filter((file) => file.name),
      busy: fileAccessBusy,
      navigating: fileAccessNavigating,
      error: fileAccessError,
    }),
  );
  if (!dialog.open) {
    dialog.showModal();
    (
      dialog.querySelector(".file-access-permission:enabled") ||
      dialog.querySelector("button:enabled")
    )?.focus({ preventScroll: true });
  }
}
function handleFileAccessAction(event) {
  const button = event.target.closest?.("button[data-file-access-action]");
  if (!button || button.disabled || fileAccessNavigating) return;
  event.preventDefault();
  event.stopPropagation();
  if (!fileAccessWorkspaceReady()) {
    resetFileAccessGate();
    return;
  }
  if (button.dataset.fileAccessAction === "settings") {
    void openFileAccessSettings(button.dataset.scope);
    return;
  }
  if (button.dataset.fileAccessAction !== "permission" || fileAccessBusy)
    return;
  const file = storageFileViews().find(
    (item) => item.scope === button.dataset.scope,
  );
  if (
    !fileNeedsAccess(file || {}) ||
    file?.state !== "permission" ||
    !file.canRequest
  )
    return;
  const generation = fileAccessGeneration;
  fileAccessBusy = true;
  fileAccessError = "";
  try {
    // Each request starts in its own real click, never after awaiting another
    // file's permission. Existing replacement safeguards remain independent.
    const operation =
      file.scope === "bank"
        ? renewQuestionBankFilePermission({
            isCurrent: () => generation === fileAccessGeneration,
          })
        : resumeSingleFile({
            isCurrent: () => generation === fileAccessGeneration,
          });
    paintFileAccessGate();
    void Promise.resolve(operation)
      .catch((error) => {
        if (generation === fileAccessGeneration)
          fileAccessError = error.message || String(error);
      })
      .finally(() => {
        if (generation !== fileAccessGeneration) return;
        fileAccessBusy = false;
        paintWelcomeStorageStatus();
      });
  } catch (error) {
    fileAccessBusy = false;
    fileAccessError = error.message || String(error);
    paintFileAccessGate();
  }
}
async function openFileAccessSettings(scope) {
  if (fileAccessNavigating || !fileAccessWorkspaceReady()) return;
  if (fileAccessBusy) {
    if (
      !confirm(
        "درخواست در حال انتظار کنار گذاشته شود و پشتیبان و بازیابی باز شود؟ اگر نوشتن فایل آغاز شده باشد، ممکن است تکمیل شود؛ وضعیت فایل را در پشتیبان بررسی کنید.",
      )
    )
      return;
    // Cancel permission/lock waiters immediately, before navigation waits for
    // local writes. An already-started external close retains its warning.
    fileAccessGeneration++;
    fileAccessBusy = false;
  }
  const generation = fileAccessGeneration;
  const previousView = state.view;
  fileAccessNavigating = true;
  fileAccessError = "";
  try {
    const modal = document.getElementById("modal");
    if (modal && !modal.classList.contains("hidden")) {
      // Respect the editor's existing confirmation instead of discarding it.
      closeModal();
      if (!modal.classList.contains("hidden")) return;
    }
    const bank = globalThis.EduQuestionBankUI;
    if (bank?.isMounted?.()) {
      let left = false;
      bank.requestLeave(
        () => {
          left = true;
        },
        {
          confirmDiscard: () =>
            confirm(
              "تغییرات فرم بانک سؤال ذخیره نشده‌اند؛ برای رفتن به پشتیبان کنار گذاشته شوند؟",
            ),
        },
      );
      if (!left) return;
    }
    paintFileAccessGate();
    await openBackups({ tab: scope === "bank" ? "bank" : "school" });
    if (generation !== fileAccessGeneration) return;
    if (state.view === "backups" && document.getElementById("backupHub")) {
      document.getElementById("fileAccessDialog")?.close();
      document
        .querySelector('#backupHub [aria-selected="true"]')
        ?.focus({ preventScroll: true });
    } else if (state.view === "backups") {
      // A question-bank editor may have declined leaving its draft.
      state.view = previousView;
    }
  } catch (error) {
    if (generation === fileAccessGeneration)
      fileAccessError = error.message || String(error);
  } finally {
    if (generation === fileAccessGeneration) {
      fileAccessNavigating = false;
      paintFileAccessGate();
    }
  }
}
