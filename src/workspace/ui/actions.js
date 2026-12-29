// Explicit command dispatch: tokens are data, never code or global function names.
function installWorkspaceActions() {
  document.addEventListener(
    "toggle",
    (event) => {
      const root = event.target;
      if (
        root.matches?.("#app .week-settings") &&
        !root.open &&
        root.isConnected
      )
        closeWeekSettingsEditing(root);
    },
    true,
  );
  const commands = new Map([
    [
      "supplemental-session-start",
      (button) =>
        runSessionFormAction(button, () => startSupplementalSessionV24(button)),
    ],
    [
      "session-activity-edit",
      (button) =>
        runSessionEditorAction(button, () => editSessionScoreV24(button)),
    ],
    [
      "session-activity-cancel",
      (button) =>
        runSessionEditorAction(button, () =>
          cancelSessionScoreEditV24(button.closest("form")),
        ),
    ],
    [
      "week-settings-toggle-edit",
      (button) => toggleWeekSettingsEditing(button),
    ],
    ["record-enable-edit", (button) => enableRecordEditAccess(button)],
    ["session-toggle-edit", (button) => toggleSessionEditing(button)],
    ["grade-toggle-edit", (button) => toggleGradeEditing(button)],
    ["session-teaching-tab", () => showSessionPanel("teaching")],
    [
      "teaching-topic-edit",
      (button) =>
        runSessionTeachingAction(button, () => editTeachingTopic(button)),
    ],
    [
      "teaching-topic-delete",
      (button) =>
        runSessionTeachingAction(button, () => deleteTeachingTopic(button)),
    ],
    [
      "teaching-topic-cancel",
      (button) =>
        runSessionTeachingAction(button, () => cancelTeachingTopic(button)),
    ],
    ["teaching-report-generate", (button) => generateTeachingReport(button)],
    ["teaching-report-excel", (button) => exportTeachingReportExcel(button)],
    [
      "session-restore-roster",
      (button) => restoreEmptySessionRosterV24(button),
    ],
    ["attendance-reminder-open", (button) => openAttendanceReminder(button)],
    ["attendance-reminders-open", () => openAttendanceFollowup()],
    ["attendance-reminders-home", () => closeAttendanceFollowup()],
    ["attendance-reminders-tab", (button) => setAttendanceFollowupTab(button)],
    ["attendance-reminders-all", () => openAttendanceRemindersList()],
    ["attendance-reminders-page", (button) => pageAttendanceReminders(button)],
    [
      "attendance-reminders-not-held",
      () => openAttendanceRemindersList({ notHeld: true }),
    ],
    [
      "attendance-reminders-refresh",
      () => refreshAttendanceReminders({ interactive: true }),
    ],
    ["attendance-reminder-not-held", () => markAttendanceReminderNotHeld()],
    [
      "attendance-reminder-reason-edit",
      (button) => editAttendanceReminderReason(button),
    ],
    ["attendance-reminder-reason-save", () => saveAttendanceReminderReason()],
    [
      "attendance-reminder-record",
      (button) => recordAttendanceReminder(button),
    ],
    [
      "attendance-reminder-restore",
      (button) => restoreAttendanceReminder(button),
    ],
    ["year-sessions", () => refreshYearLessonSessions({ interactive: true })],
    ["lesson-sessions-page", (button) => pageLessonSessions(button)],
    [
      "year-session",
      (button) => openYearSession(button.dataset.workspace, button.dataset.key),
    ],
    ["assessment-stage", (button) => openAssessmentStage(button)],
    ["karnameh-stage", (button) => selectKarnamehStage(button)],
    ["karnameh-excel", (button) => openKarnamehExcel(button)],
    ["karnameh-excel-download", (button) => downloadKarnamehExcel(button)],
    ["karnameh-excel-mode", (button) => setKarnamehExcelDelivery(button)],
    ["karnameh-excel-send", (button) => shareKarnamehExcel(button)],
    ["karnameh-excel-save", (button) => downloadPreparedKarnamehExcel(button)],
    [
      "karnameh-student",
      (button) => openKarnamehStudent(button.dataset.class, button.dataset.key),
    ],
    ["switch-period", (button) => switchPeriod(button.dataset.key)],
    ["frozen-report", (button) => showFrozenReport(button.dataset.key)],
    ["adopt-drafts", (button) => adoptDrafts(button.dataset.key)],
    ["approve-drafts", () => approveDrafts()],
    ["archived-report", (button) => showArchivedKarnameh(button.dataset.key)],
    ["edit-student", (button) => openEditStudentModal(button.dataset.key)],
    ["restore-student", (button) => restoreStudent(button.dataset.key)],
    ["copy-membership", () => saveMembership("copy")],
    [
      "unfiltered-session",
      (button) => {
        const day = integer(button.dataset.day),
          period = integer(button.dataset.period);
        state.masterFilter = null;
        closeModal();
        return clickMasterCell(day, period);
      },
    ],
    ["periods", () => openAcademicYear()],
    ["term-records", () => openPeriods()],
    ["backups", (button) => openBackups({ tab: button?.dataset?.backupScope })],
    ["open-wipe", () => wipeAllV24()],
    ["discard-drafts", () => discardDrafts()],
    ["review-drafts", () => reviewDrafts()],
    ["locate-grade-drafts", () => locateGradeDrafts()],
    ["open-grade-draft", (button) => locateGradeDrafts(button.dataset.key)],
    ["other-drafts", () => openOtherDrafts()],
    ["create-period", () => createNewPeriod({ fromDialog: true })],
    ["delete-period", (button) => openDeletePeriod(button.dataset.key)],
    ["confirm-delete-period", () => confirmDeletePeriod()],
    ["reopen-period", () => reopenPeriod()],
    ["finalize-period", () => finalizePeriod()],
    ["new-second-period", (button) => openNewPeriod(button.dataset.key)],
    ["export-period", () => exportFullBackup()],
    ["export-full", () => exportFullBackup()],
    ["prepare-share-backup", () => openBackupShare()],
    ["share-backup-file", (button) => sharePreparedBackup(button)],
    ["download-share-backup", () => downloadPreparedBackup()],
    ["close-backup-share", () => closeBackupShare()],
    ["single-file-choose", () => chooseSingleFile()],
    ["single-file-save", () => resumeSingleFile()],
    ["question-bank-file-permission", () => renewQuestionBankFilePermission()],
    ["single-file-stop", () => disableSingleFile()],
    ["restore-full", () => restoreFullBackup()],
    ["confirm-import", () => confirmImport()],
    ["undo", () => openUndoModal()],
    ["confirm-undo", () => confirmUndo()],
    ["raw-recovery", () => rawRecoveryV24()],
    ["choose-import", () => chooseBackupImport()],
    [
      "print",
      (button) =>
        button.closest(".teaching-report")
          ? printTeachingReport(button)
          : printCurrentKarnameh(button),
    ],
    ["close", () => closeModal()],
    ["reload", () => location.reload()],
  ]);
  function integer(value) {
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)))
      throw Error("پارامتر عملیات نامعتبر است.");
    return Number(value);
  }
  const submissions = new Map([
    [
      "teaching-topic-save",
      (form) => runSessionTeachingAction(form, () => saveTeachingTopic(form)),
    ],
    [
      "teaching-note-save",
      (form) => runSessionTeachingAction(form, () => saveTeachingNote(form)),
    ],
    ["save-membership", () => saveMembership()],
    ["save-student", () => saveStudent()],
    ["save-entity", () => saveEntityEditor()],
    ["commit-csv", () => commitCSV()],
    ["confirm-deletion", () => confirmDeletion()],
    ["confirm-wipe", () => confirmWipe()],
  ]);
  const allowed = (element) =>
    element &&
    !element.matches(":disabled") &&
    !element.closest("[inert]") &&
    element.closest("#app,#modalBody");
  const canSelectActivityValue = (element) =>
    element.matches?.(
      '#modalBody .session-entry-form input[name="value"]:not(:disabled):not([readonly])',
    ) && !element.closest("[hidden],[inert]");
  const run = (handler, element) => {
    try {
      void Promise.resolve(handler(element)).catch(handleError);
    } catch (error) {
      handleError(error);
    }
  };
  document.addEventListener("focusin", (event) => {
    if (canSelectActivityValue(event.target)) event.target.select();
  });
  document.addEventListener("click", (event) => {
    const target = event.target;
    if (canSelectActivityValue(target) && document.activeElement === target) {
      const value = target.value;
      // The browser may collapse the focus selection on a click or tap.
      requestAnimationFrame(() => {
        if (
          document.activeElement === target &&
          target.value === value &&
          canSelectActivityValue(target) &&
          target.selectionStart === target.selectionEnd
        )
          target.select();
      });
      return;
    }
    const button = target.closest?.("button[data-workspace-action]");
    if (!allowed(button)) return;
    const handler = commands.get(button.dataset.workspaceAction);
    if (handler) run(handler, button);
  });
  document.addEventListener("submit", (event) => {
    const form = event.target;
    if (!form.matches?.("form[data-workspace-submit]")) return;
    event.preventDefault();
    if (!allowed(form)) return;
    const handler = submissions.get(form.dataset.workspaceSubmit);
    if (handler) run(handler, form);
  });
  document.addEventListener("change", (event) => {
    const control = event.target;
    if (control.id === "attendanceCancellationReason") {
      const detail = document.getElementById("attendanceCancellationDetail");
      if (detail) {
        detail.required = control.value === "other";
        detail.setAttribute("aria-required", String(detail.required));
      }
      return;
    }
    if (control.matches?.("[data-teaching-report-filter]")) {
      if (allowed(control))
        run(
          (input) =>
            setTeachingReportFilter(
              input.dataset.teachingReportFilter,
              input.value,
            ),
          control,
        );
      return;
    }
    if (!control.matches?.("input[data-teaching-topic-toggle]")) return;
    if (!allowed(control)) return;
    run(
      (input) =>
        runSessionTeachingAction(input, () => toggleTeachingTopic(input)),
      control,
    );
  });
  globalThis.addEventListener?.("edu-question-bank-file-status", () => {
    paintQuestionBankFileNotice();
    globalThis.EduQuestionBankUI?.updateLayout?.();
  });
}
