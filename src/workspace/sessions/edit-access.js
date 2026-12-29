// An edit lease belongs to one continuously open session dialog, not to a
// session ID forever. It is deliberately not persisted or included in backups.
let sessionEditAccess = null;

function currentSessionEditAccess(id) {
  const access = sessionEditAccess;
  return access &&
    access.sessionId === id &&
    currentSessionId === id &&
    access.workspaceId === workspace?.id &&
    access.connection === connection &&
    access.installation === installationToken &&
    access.data === db &&
    access.session === db.sessions.find((session) => session.id === id) &&
    access.root.dataset.sessionId === id &&
    access.root.isConnected &&
    document.querySelector("#modalBody .session-workspace") === access.root &&
    !document.getElementById("modal").classList.contains("hidden")
    ? access
    : null;
}

function isSessionEditable(id, token) {
  const access = currentSessionEditAccess(id);
  return !!access?.editable && (token === undefined || access.token === token);
}

function assertSessionEditable(id) {
  assertEntityWritable();
  const access = currentSessionEditAccess(id);
  if (!access?.editable)
    throw Error(
      "این جلسه فقط برای مشاهده باز شده است؛ ابتدا «فعال‌کردن ویرایش» را بزنید.",
    );
  return access.token;
}

function releaseSessionEditAccess() {
  sessionEditAccess = null;
}

function captureSessionEditRecovery() {
  const access = currentSessionEditAccess(currentSessionId);
  return access ? { access, token: access.token } : null;
}

function invalidateSessionEditRecovery(recovery) {
  if (
    recovery &&
    sessionEditAccess === recovery.access &&
    sessionEditAccess.token === recovery.token
  )
    releaseSessionEditAccess();
}

function rebindSessionEditAfterRollback(
  recovery,
  previousData,
  loaded,
  expected,
) {
  const access = recovery?.access,
    session = loaded.data.sessions.find((row) => row.id === access?.sessionId);
  if (
    !access ||
    sessionEditAccess !== access ||
    access.token !== recovery.token ||
    access.data !== previousData ||
    access.session !==
      previousData.sessions.find((row) => row.id === access.sessionId) ||
    !session ||
    ["schoolId", "classId", "lessonId"].some(
      (key) => session[key] !== access.session[key],
    ) ||
    expected.workspaceId !== workspace?.id ||
    loaded.period.id !== workspace.id ||
    loaded.period.revision !== expected.revision ||
    loaded.installationToken !== expected.installation ||
    workspace.revision !== expected.revision ||
    access.workspaceId !== workspace.id ||
    access.connection !== expected.connection ||
    connection !== expected.connection ||
    access.installation !== expected.installation ||
    installationToken !== expected.installation ||
    db !== loaded.data ||
    previousData.settings.password !== loaded.data.settings.password ||
    currentSessionId !== access.sessionId ||
    !access.root.isConnected ||
    document.querySelector("#modalBody .session-workspace") !== access.root ||
    document.getElementById("modal").classList.contains("hidden") ||
    blocked ||
    !ready ||
    fileMode ||
    workspace.closed ||
    periodLoading ||
    resetBusy ||
    connectionRetired
  ) {
    invalidateSessionEditRecovery(recovery);
    return false;
  }
  access.data = loaded.data;
  access.session = session;
  access.token = {};
  return true;
}

function sessionEditNoticeHtml(id) {
  return (
    '<aside class="session-edit-notice" role="status"><div class="session-edit-copy"><strong data-session-edit-title></strong><p data-session-edit-description></p></div>' +
    '<button type="button" class="ghost" data-session-edit-control data-mutating="1" data-workspace-action="session-toggle-edit" data-key="' +
    esc(id) +
    '">' +
    EduIcons.html("edit") +
    "<span data-session-edit-label></span></button></aside>"
  );
}

function syncSessionEditNotice() {
  const root = document.querySelector("#modalBody .session-workspace");
  if (!root) return;
  const access = currentSessionEditAccess(root.dataset.sessionId),
    editable = !!access?.editable;
  root.dataset.sessionMode = editable ? "edit" : "view";
  const modalTitle = document.getElementById("modalTitle");
  if (modalTitle)
    modalTitle.textContent = editable ? "ثبت و ویرایش جلسه" : "مشاهدهٔ جلسه";
  const title = root.querySelector("[data-session-edit-title]"),
    description = root.querySelector("[data-session-edit-description]"),
    button = root.querySelector("[data-session-edit-control]"),
    label = root.querySelector("[data-session-edit-label]");
  if (title)
    title.textContent = editable ? "ویرایش جلسه فعال است" : "فقط مشاهدهٔ جلسه";
  if (description)
    description.textContent = !access
      ? "اطلاعات این پنجره تغییر کرده است؛ جلسه را دوباره باز کنید."
      : editable
        ? "تغییرات هر بخش با کنترل‌های همان بخش ثبت می‌شوند."
        : "ثبت‌ها تا فعال‌کردن ویرایش قفل‌اند.";
  if (label) label.textContent = editable ? "پایان ویرایش" : "فعال‌کردن ویرایش";
  if (button) {
    button.setAttribute("aria-pressed", String(editable));
    setControlLock(button, "session-access-stale", !access);
  }
}

function toggleSessionEditing(button) {
  assertEntityWritable();
  const access = currentSessionEditAccess(button.dataset.key);
  if (!access || !button.isConnected || !access.root.contains(button))
    throw Error("پنجرهٔ جلسه تغییر کرده است؛ جلسه را دوباره باز کنید.");
  if (busy) throw Error("ثبت قبلی هنوز تمام نشده است؛ کمی صبر کنید.");
  access.editable = !access.editable;
  // Relocking and unlocking may never revive a callback authorized earlier.
  access.token = {};
  syncControlLocks();
}

function renderSessionDialogV24(session, options, created) {
  if (!session || !db.sessions.includes(session))
    throw Error("جلسه دیگر موجود نیست؛ فهرست را دوباره باز کنید.");
  const previousId = currentSessionId,
    previousAccess = currentSessionEditAccess(session.id),
    previousPanel = previousAccess?.root.querySelector(
      '[data-session-tab][aria-pressed="true"]',
    )?.dataset.sessionTab,
    previousBody =
      previousAccess && !created ? document.getElementById("modalBody") : null,
    previousScroll = previousBody?.isConnected ? previousBody.scrollTop : null,
    editable = created || !!previousAccess?.editable,
    freshCreation = created || !!previousAccess?.freshCreation,
    teachingDrafts =
      previousAccess && !created
        ? captureSessionTeachingDrafts(previousAccess.root)
        : [],
    activityEdit =
      previousAccess &&
      !created &&
      typeof captureSessionScoreEditing === "function"
        ? captureSessionScoreEditing(previousAccess.root)
        : null,
    activityForm = previousAccess?.root.querySelector(".session-entry-form"),
    sameSource = () =>
      previousAccess &&
      sessionEditAccess === previousAccess &&
      previousAccess.workspaceId === workspace?.id &&
      previousAccess.connection === connection &&
      previousAccess.installation === installationToken &&
      previousAccess.data === db &&
      previousAccess.session === session &&
      currentSessionId === session.id &&
      db.sessions.includes(session);
  if (
    activityEdit?.pending ||
    activityForm?.dataset.sessionActivitySaving === "true"
  )
    return false;
  const result = old.openSessionModal(session, {
    ...options,
    preserveActivity: sameSource,
    // Exempt only the exact activity/teaching forms that will be restored. All
    // pending saves and unrelated editor/navigation guards still apply.
    preserveEditor: (form) =>
      sameSource() &&
      currentSessionEditAccess(session.id) === previousAccess &&
      (teachingDrafts.some((draft) => draft.form === form) ||
        (!!activityForm && form === activityForm)),
  });
  if (result === false) {
    currentSessionId = previousId;
    return false;
  }
  const root = document.querySelector("#modalBody .session-workspace");
  if (!root || root.dataset.sessionId !== session.id) {
    releaseSessionEditAccess();
    return result;
  }
  mountSessionTeachingPanel(root, session, previousPanel);
  if (typeof mountSupplementalSessionPlan === "function")
    mountSupplementalSessionPlan(root, session);
  if (sameSource()) restoreSessionTeachingDrafts(root, teachingDrafts);
  if (activityEdit && sameSource())
    restoreSessionScoreEditing(activityEdit, root, session);
  sessionEditAccess = {
    sessionId: session.id,
    session,
    workspaceId: workspace?.id,
    connection,
    installation: installationToken,
    data: db,
    root,
    editable,
    freshCreation,
    token: {},
  };
  // The initial creation dialog is already writable. Its edit controls are
  // only needed after the user closes it and opens the recorded session again.
  // Keep this distinction for internal rerenders, never in stored session data.
  if (!freshCreation)
    root
      .querySelector(".session-context")
      .insertAdjacentHTML("beforeend", sessionEditNoticeHtml(session.id));
  if (
    Array.isArray(session.roster) &&
    !session.roster.length &&
    emptySessionRosterClass(session)
  ) {
    const empty = root.querySelector(".session-attendance-list .empty");
    if (empty)
      empty.innerHTML =
        '<p>این جلسه بدون هنرجو ساخته شده است. می‌توانید فهرست هنرجویان فعال فعلی کلاس را برای همین جلسه ثبت کنید.</p><button type="button" class="ghost" data-mutating="1" data-workspace-action="session-restore-roster" data-key="' +
        esc(session.id) +
        '">دریافت هنرجویان فعلی کلاس</button>';
  }
  // Mark non-autosaving date/period fields as writes too. Calendar clones
  // inherit the original field's lock through syncShamsiDisabledInputs.
  root
    .querySelectorAll("#sessDate,#sessPeriod,#sessPoudman,#sessUnit")
    .forEach((control) => {
      control.dataset.mutating = "1";
    });
  lockControls();
  // The legacy renderer restores scroll before the edit notice and locks can
  // change the layout. Restore it once more only for the same live context.
  if (
    previousScroll !== null &&
    Number.isFinite(previousScroll) &&
    previousBody.isConnected &&
    document.getElementById("modalBody") === previousBody &&
    previousAccess.workspaceId === workspace?.id &&
    previousAccess.connection === connection &&
    previousAccess.installation === installationToken &&
    previousAccess.data === db &&
    previousAccess.session === session &&
    currentSessionEditAccess(session.id)?.root === root
  )
    previousBody.scrollTop = previousScroll;
  return result;
}

function openSessionModalV24(session, options = {}) {
  return renderSessionDialogV24(session, options, false);
}

function openNewSessionDialogV24(session) {
  // Only called immediately after a successful session creation commit.
  return renderSessionDialogV24(session, {}, true);
}
