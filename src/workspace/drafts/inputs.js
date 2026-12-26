function contextFromInput(input) {
  return {
    kind: input.dataset.kind,
    baseRevision: workspace.revision,
    classId: input.dataset.class,
    lid: input.dataset.lesson,
    sid: input.dataset.student,
    pid: input.dataset.pod,
    uid: input.dataset.unit,
    field: input.dataset.field,
    value: input.value,
    at: new Date().toISOString(),
  };
}

function gradeInput(input) {
  if (resetBusy || connectionRetired || periodLoading) return;
  if (db.settings.password && !isAuthenticated) return;
  if (!canEditGradeInput(input)) return;
  if (assessmentContext.handles(input)) return assessmentContext.input(input);
  const item = contextFromInput(input),
    key = inputKey(item),
    parsed = parseDraft(item);
  if (parsed.ok && parsed.normalized !== undefined)
    item.value = input.value = parsed.normalized;
  item.error = parsed.ok ? "" : parsed.message;
  const editing = globalThis.document?.activeElement === input;
  if (editing) EduGradeDrafts.holdEdit(item, input);
  drafts.set(key, item);
  input.setAttribute("aria-invalid", parsed.ok ? "false" : "true");
  const row = input.closest(".assessment-student");
  if (row) row.dataset.editState = parsed.ok ? "pending" : "error";
  const note = input.parentElement?.querySelector(".grade-note");
  if (note) {
    const message = parsed.ok ? "در انتظار ذخیره" : parsed.message;
    if (note.textContent !== message) note.textContent = message;
    const state = parsed.ok ? "pending" : "error";
    if (note.dataset.state !== state) note.dataset.state = state;
  }
  if (row?.querySelector('.grade-note[data-state="error"]'))
    row.dataset.editState = "error";
  storeDrafts();
  if (!editing) {
    clearTimeout(draftTimer);
    if (parsed.ok)
      draftTimer = setTimeout(() => flushDrafts().catch(() => {}), 180);
  }
}

function finishGradeInput(input) {
  if (assessmentContext.handles(input)) assessmentContext.finish(input);
  else
    EduGradeDrafts.finishEdit(
      drafts.get(inputKey(contextFromInput(input))),
      input,
    );
  void flushDrafts().catch(() => {});
}

function clearGrade(input) {
  if (resetBusy || connectionRetired || periodLoading) return;
  if (db.settings.password && !isAuthenticated) return;
  if (!canEditGradeInput(input)) return;
  if (assessmentContext.handles(input)) return assessmentContext.clear(input);
  const item = contextFromInput(input);
  if (
    !confirm(
      "نمره این بخش پاک شود؟ این تغییر در تاریخچه ثبت و قابل بازگردانی است.",
    )
  )
    return;
  item.value = "";
  item.remove = true;
  item.error = "";
  drafts.set(inputKey(item), item);
  input.value = "";
  input.setAttribute("aria-invalid", "false");
  const row = input.closest(".assessment-student");
  if (row) row.dataset.editState = "pending";
  const note = input.parentElement?.querySelector(".grade-note");
  if (note) {
    note.textContent = "در انتظار ذخیره";
    note.dataset.state = "pending";
  }
  if (row?.querySelector('.grade-note[data-state="error"]'))
    row.dataset.editState = "error";
  storeDrafts();
  flushDrafts().catch(() => {});
}

function findClass(id) {
  for (const school of db.schools) {
    const c = school.classes.find((c) => c.id === id);
    if (c) return c;
  }
  return null;
}
