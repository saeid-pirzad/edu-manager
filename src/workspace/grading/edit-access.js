const gradeSurfaceSelector = "[data-grade-edit-surface]";
const gradeInputSelector = 'input[data-grade="1"]';
const gradeEditAccess = { page: null, modal: null };

function gradeSurfaceScope(root) {
  if (!root?.isConnected) return null;
  if (root.closest("#modal:not(.hidden) #modalBody")) return "modal";
  if (
    root.closest("#lessonGradesArea") &&
    state.view === "lesson" &&
    state.tab === "grades" &&
    state.classId === root.dataset.gradeEditClass &&
    state.lessonId === root.dataset.gradeEditSurface
  )
    return "page";
  return null;
}

function currentGradeEditAccess(root, scope) {
  const access = gradeEditAccess[scope];
  return access &&
    access.workspaceId === workspace?.id &&
    access.connection === connection &&
    access.installation === installationToken &&
    access.data === db &&
    access.classId === root.dataset.gradeEditClass &&
    access.lessonId === root.dataset.gradeEditSurface &&
    (scope !== "modal" || access.root === root)
    ? access
    : null;
}

function gradeFieldReadOnly(input) {
  return assessmentContext.handles(input)
    ? assessmentContext.readOnly(input)
    : !!workspace?.closed;
}

function canEditGradeInput(input) {
  if (
    !input?.matches?.(gradeInputSelector) ||
    input.readOnly ||
    input.matches(":disabled") ||
    input.closest("[inert],[hidden]")
  )
    return false;
  const root = input.closest(gradeSurfaceSelector),
    scope = gradeSurfaceScope(root),
    access = scope && currentGradeEditAccess(root, scope);
  return (
    !!access &&
    !access.finishing &&
    access.classId === input.dataset.class &&
    access.lessonId === input.dataset.lesson &&
    !workspaceControlsReadOnly() &&
    !gradeFieldReadOnly(input)
  );
}

function syncGradeEditAccess(baseReadonly) {
  for (const [scope, root] of [
    [
      "page",
      document.querySelector("#lessonGradesArea " + gradeSurfaceSelector),
    ],
    [
      "modal",
      document.querySelector(
        "#modal:not(.hidden) #modalBody " + gradeSurfaceSelector,
      ),
    ],
  ]) {
    const active = !baseReadonly && gradeSurfaceScope(root) === scope;
    const access = active ? currentGradeEditAccess(root, scope) : null;
    if (!access) gradeEditAccess[scope] = null;
    if (!root) continue;
    const mode = access ? "edit" : "view";
    if (root.dataset.gradeMode !== mode) root.dataset.gradeMode = mode;
    let hasWritableField = false;
    for (const input of root.querySelectorAll(gradeInputSelector)) {
      const fieldWritable = active && !gradeFieldReadOnly(input);
      hasWritableField ||= fieldWritable;
      const readOnly = !access || access.finishing || !fieldWritable;
      if (input.readOnly !== readOnly) input.readOnly = readOnly;
      if (input.getAttribute("aria-readonly") !== String(readOnly))
        input.setAttribute("aria-readonly", String(readOnly));
      setControlLock(input.nextElementSibling, "grade-view-only", readOnly);
    }
    const button = root.querySelector("[data-grade-edit-action]"),
      label = button?.querySelector("[data-grade-edit-label]"),
      status = root.querySelector("[data-grade-edit-status]");
    const labelText = access ? "پایان ویرایش" : "فعال‌کردن ویرایش";
    const statusText = access ? "ویرایش فعال است" : "فقط مشاهده";
    if (label && label.textContent !== labelText) label.textContent = labelText;
    if (status && status.textContent !== statusText)
      status.textContent = statusText;
    const pressed = String(!!access);
    if (button && button.getAttribute("aria-pressed") !== pressed)
      button.setAttribute("aria-pressed", pressed);
    setControlLock(
      button,
      "grade-edit-unavailable",
      !!access?.finishing || (!access && !hasWritableField),
    );
  }
}

async function toggleGradeEditing(button) {
  const root = button.closest(gradeSurfaceSelector),
    scope = gradeSurfaceScope(root);
  if (
    !scope ||
    workspaceControlsReadOnly() ||
    root.querySelector("[data-grade-edit-action]") !== button ||
    button.matches(":disabled") ||
    button.closest("[inert]")
  )
    return;
  const access = currentGradeEditAccess(root, scope);
  if (!access) {
    gradeEditAccess[scope] = {
      workspaceId: workspace.id,
      connection,
      installation: installationToken,
      data: db,
      classId: root.dataset.gradeEditClass,
      lessonId: root.dataset.gradeEditSurface,
      root: scope === "modal" ? root : null,
      finishing: false,
    };
    syncControlLocks();
    return;
  }
  access.finishing = true;
  syncControlLocks();
  try {
    await flushDrafts({
      strict: true,
      lessonScope: { classId: access.classId, lessonId: access.lessonId },
    });
    if (gradeEditAccess[scope] === access) gradeEditAccess[scope] = null;
  } finally {
    access.finishing = false;
    syncControlLocks();
  }
}
