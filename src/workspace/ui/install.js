function dismissWorkspaceModal({ checkPending = false } = {}) {
  const overlay = document.getElementById("modal");
  if (overlay.classList.contains("hidden")) return;
  const body = document.getElementById("modalBody"),
    gradeEditor = body.querySelector?.("[data-grade-edit-surface]"),
    content = body.firstChild;
  if (
    !(gradeEditor || checkPending) ||
    !(drafts.size || assessmentContext.hasDrafts())
  )
    return closeModal();
  const lessonScope = gradeEditor
    ? {
        classId: gradeEditor.dataset.gradeEditClass,
        lessonId: gradeEditor.dataset.gradeEditSurface,
      }
    : null;
  const stillOpen = () =>
    document.getElementById("modal") === overlay &&
    !overlay.classList.contains("hidden") &&
    document.getElementById("modalBody") === body &&
    (gradeEditor
      ? body.querySelector("[data-grade-edit-surface]") === gradeEditor
      : body.firstChild === content);
  return flushDrafts({ strict: true, lessonScope })
    .then(() => {
      if (stillOpen()) closeModal();
    })
    .catch((error) => {
      if (stillOpen()) handleError(error);
    });
}

function installUI() {
  document.addEventListener("click", guardSessionSavingAction, true);
  document.addEventListener("submit", guardSessionSavingAction, true);
  installWorkspaceActions();
  installGradeEvents();
  installAttendanceReminderClock();
  window.addEventListener("storage", (event) => {
    if (
      event.key === RESET_EPOCH_KEY &&
      event.newValue &&
      event.newValue !== installationToken &&
      !resetBusy
    )
      invalidateInstallation();
  });
  window.addEventListener("beforeunload", (event) => {
    if (
      busy ||
      drafts.size ||
      assessmentContext.hasDrafts() ||
      draftRecoveryFailed ||
      draftWritesPending ||
      window.EduQuestionBankUI?.hasPendingChanges?.() ||
      hasRecordEditorChanges() ||
      document.querySelector(
        '.record-editor[aria-busy="true"],[data-entity-create][aria-busy="true"]',
      )
    ) {
      event.preventDefault();
      event.returnValue = "";
    }
  });
  window.addEventListener("pagehide", () => {
    if (ready) {
      storeDrafts();
      assessmentContext.persist().catch(() => {});
    }
    tabClaimed = false;
    channel?.close();
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) location.reload();
  });
  window.addEventListener("unhandledrejection", (event) => {
    event.preventDefault();
    handleError(
      event.reason instanceof Error
        ? event.reason
        : Error(String(event.reason)),
    );
  });
  window.addEventListener("beforeprint", beforeReportPrint);
  window.addEventListener("afterprint", () => {
    printAuthorization = null;
    document.getElementById("printRoot")?.remove();
    document.getElementById("printPageStyle")?.remove();
  });
  document.addEventListener("keydown", (event) => {
    if (document.getElementById("fileAccessDialog")?.open) return;
    const overlay = document.getElementById("modal");
    if (overlay.classList.contains("hidden")) return;
    if (event.key === "Escape") {
      event.preventDefault();
      dismissWorkspaceModal({ checkPending: true });
      return;
    }
    if (event.key === "Tab") {
      const nodes = modalFocusableElements();
      if (nodes.length) {
        const first = nodes[0],
          last = nodes[nodes.length - 1];
        if (
          event.shiftKey &&
          (document.activeElement === first ||
            !nodes.includes(document.activeElement))
        ) {
          event.preventDefault();
          last.focus();
        } else if (
          !event.shiftKey &&
          (document.activeElement === last ||
            !nodes.includes(document.activeElement))
        ) {
          event.preventDefault();
          first.focus();
        }
      }
    }
  });
  if (channel)
    channel.onmessage = (event) => {
      const message = event.data;
      if (singleFileChanged(message)) return;
      if (
        message.type === "period-deleted" ||
        (message.type === "installation-restored" && !fullRestoreBusy)
      ) {
        invalidateInstallation();
        return;
      }
      if (message.type === "installation-reset" && !resetBusy) {
        invalidateInstallation();
        return;
      }
      if (tabMessage(message)) return;
      if (typeof invalidateKarnamehExcelShare === "function")
        invalidateKarnamehExcelShare(message);
      window.EduPeriodicReports?.workspaceChanged?.(message);
      window.EduStudentReports?.workspaceChanged?.(message);
      assessmentContext.workspaceChanged(message);
      invalidateYearNotesScope(message);
      void synchronizeYearNotesScope().catch(() => {});
      if (message.workspace) void refreshAttendanceReminders();
      if (
        workspace &&
        message.workspace === workspace.id &&
        message.revision > workspace.revision
      ) {
        markWorkspaceConflict();
      }
    };
}

function showModalV24(title, html, options) {
  if (old.showModal(title, html, options) === false) return false;
  if (document.getElementById("modalBody").querySelector(gradeSurfaceSelector))
    syncControlLocks();
  setTimeout(() => {
    applyDrafts();
    lockControls();
    paintStatus();
    if (!document.getElementById("modal").classList.contains("hidden"))
      (
        modalFocusableElements().find((element) =>
          element.closest("#modalBody"),
        ) || document.querySelector("#modal .modal-dialog")
      )?.focus({ preventScroll: true });
  }, 0);
  return true;
}

async function loginV24(e) {
  if (fileMode) {
    e.preventDefault();
    const input = document.getElementById("loginPass");
    if (await verifyPassword(input.value, db.settings.password)) {
      isAuthenticated = true;
      render();
    } else {
      input.value = "";
      alert("رمز عبور اشتباه است.");
    }
    return;
  }
  await old.checkPassword(e);
  if (isAuthenticated) await recoverDrafts();
}
