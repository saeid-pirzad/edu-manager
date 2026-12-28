// Teaching plans belong to a session, never to student scores or attendance.
// Rendering an old session must not create even an empty stored teaching log.
function sessionTeachingTopicHtml(topic) {
  return (
    '<li class="session-teaching-topic" data-done="' +
    topic.done +
    '" data-teaching-topic-id="' +
    esc(topic.id) +
    '"><label><input type="checkbox" data-mutating="1" data-teaching-topic-toggle="' +
    esc(topic.id) +
    '"' +
    (topic.done ? " checked" : "") +
    '><span dir="auto">' +
    esc(topic.title) +
    '</span></label><div class="session-teaching-topic-actions"><button type="button" class="ghost" data-mutating="1" data-teaching-topic-edit="' +
    esc(topic.id) +
    '" data-workspace-action="teaching-topic-edit" aria-label="ویرایش سرفصل: ' +
    esc(topic.title) +
    '">' +
    EduIcons.html("edit") +
    '</button><button type="button" class="danger" data-mutating="1" data-teaching-topic-delete="' +
    esc(topic.id) +
    '" data-workspace-action="teaching-topic-delete" aria-label="حذف سرفصل: ' +
    esc(topic.title) +
    '">' +
    EduIcons.html("trash") +
    "</button></div></li>"
  );
}
function sessionTeachingTopicsHtml(session) {
  const log = EduTeachingLog.read(session);
  if (!log.topics.length)
    return '<li class="session-teaching-empty">هنوز سرفصلی ثبت نشده است.</li>';
  return log.topics.map(sessionTeachingTopicHtml).join("");
}

function refreshSessionTeachingTopics(root, session) {
  const list = root.querySelector(".session-teaching-topics"),
    topics = EduTeachingLog.read(session).topics,
    rows = new Map(
      [...list.querySelectorAll("[data-teaching-topic-id]")].map((row) => [
        row.dataset.teachingTopicId,
        row,
      ]),
    ),
    desired = new Set(topics.map((topic) => topic.id));
  for (const [id, row] of rows) if (!desired.has(id)) row.remove();
  const empty = list.querySelector(".session-teaching-empty");
  if (!topics.length) {
    if (!empty) {
      const notice = document.createElement("li");
      notice.className = "session-teaching-empty";
      notice.textContent = "هنوز سرفصلی ثبت نشده است.";
      list.append(notice);
    }
    return;
  }
  empty?.remove();
  for (const [index, topic] of topics.entries()) {
    let row = rows.get(topic.id);
    if (!row) {
      const template = document.createElement("template");
      template.innerHTML = sessionTeachingTopicHtml(topic);
      row = template.content.firstElementChild;
    } else {
      const checkbox = row.querySelector("[data-teaching-topic-toggle]"),
        title = row.querySelector("label span");
      if (checkbox.checked !== topic.done) checkbox.checked = topic.done;
      if (row.dataset.done !== String(topic.done))
        row.dataset.done = String(topic.done);
      if (title.textContent !== topic.title) title.textContent = topic.title;
      for (const [selector, prefix] of [
        ["[data-teaching-topic-edit]", "ویرایش سرفصل: "],
        ["[data-teaching-topic-delete]", "حذف سرفصل: "],
      ]) {
        const button = row.querySelector(selector),
          label = prefix + topic.title;
        if (button.getAttribute("aria-label") !== label)
          button.setAttribute("aria-label", label);
      }
    }
    if (list.children[index] !== row)
      list.insertBefore(row, list.children[index] || null);
  }
}

// Metadata changes can rebuild this same open session. Keep its explicit
// teaching drafts in memory, including their original dirty-state baseline.
function captureSessionTeachingDrafts(root) {
  return [
    [".session-teaching-topic-form", "title"],
    [".session-teaching-note-form", "note"],
  ].flatMap(([selector, field]) => {
    const form = root.querySelector(selector);
    return form
      ? [
          {
            form,
            selector,
            field,
            value: form.elements[field].value,
            savedState: form.dataset.savedState,
            topicId: form.dataset.topicId || "",
          },
        ]
      : [];
  });
}

function restoreSessionTeachingDrafts(root, drafts) {
  for (const draft of drafts) {
    const form = root.querySelector(draft.selector);
    if (!form) continue;
    form.elements[draft.field].value = draft.value;
    if (draft.field === "title" && draft.topicId)
      setTeachingTopicMode(form, draft.topicId);
    form.dataset.savedState = draft.savedState;
  }
}

function mountSessionTeachingPanel(root, session, selectedPanel) {
  const log = EduTeachingLog.read(session);
  root
    .querySelector(".session-mode-picker")
    .insertAdjacentHTML(
      "beforeend",
      '<button type="button" aria-pressed="false" aria-label="تدریس و یادداشت جلسه" data-session-tab="teaching" data-workspace-action="session-teaching-tab">' +
        EduIcons.html("book") +
        "<span>تدریس</span></button>",
    );
  root.insertAdjacentHTML(
    "beforeend",
    '<section data-session-panel="teaching" class="session-teaching" aria-label="تدریس و یادداشت جلسه" hidden><p data-teaching-feedback role="alert" hidden></p><form class="session-teaching-topic-form session-teaching-draft" data-workspace-submit="teaching-topic-save" data-mutating="1"><label class="session-field"><span data-teaching-topic-label>سرفصل جدید</span><input name="title" type="text" dir="rtl" maxlength="1000" required placeholder="عنوان سرفصل تدریس را بنویسید"></label><div class="session-teaching-form-actions"><button type="submit" class="session-teaching-topic-submit ui-button ui-button-flat ui-button-icon-only" data-ui-tone="create" data-ui-variant="soft" aria-label="افزودن سرفصل" title="افزودن سرفصل">' +
      EduIcons.html("add") +
      '</button><button type="button" class="ghost" data-mutating="1" data-workspace-action="teaching-topic-cancel" hidden>انصراف</button></div></form><ul class="session-teaching-topics" aria-label="سرفصل‌های جلسه">' +
      sessionTeachingTopicsHtml(session) +
      '</ul><form class="session-teaching-note-form session-teaching-draft" data-workspace-submit="teaching-note-save" data-mutating="1"><label class="session-field"><span>یادداشت جلسه</span><textarea name="note" dir="rtl" rows="2" maxlength="20000" placeholder="نکته‌ها و تمرین‌های این جلسه را بنویسید">' +
      esc(log.note) +
      '</textarea></label><div class="session-teaching-form-actions"><button type="submit" class="session-teaching-note-submit ui-button ui-button-flat" data-ui-tone="save" data-ui-variant="solid">' +
      EduIcons.html("save") +
      '<span class="ui-button-label">ذخیره یادداشت</span></button></div></form></section>',
  );
  for (const form of root.querySelectorAll(".session-teaching-draft"))
    rememberRecordEditor(form);
  if (selectedPanel === "teaching") showSessionPanel("teaching");
}

async function runSessionTeachingAction(control, action) {
  const root = control.closest(".session-workspace"),
    id = currentSessionId,
    feedback = root?.querySelector("[data-teaching-feedback]");
  if (feedback) {
    feedback.textContent = "";
    feedback.hidden = true;
  }
  try {
    return await action();
  } catch (error) {
    if (
      feedback &&
      root.isConnected &&
      root.dataset.sessionId === id &&
      currentSessionId === id
    ) {
      feedback.textContent = error.message || String(error);
      feedback.hidden = false;
    }
    return false;
  }
}

function currentTeachingEditor(control) {
  const id = currentSessionId,
    root = control?.closest(".session-workspace"),
    session = getSessionById(id);
  if (
    !root?.isConnected ||
    root !== currentSessionEditAccess(id)?.root ||
    root.dataset.sessionId !== id ||
    !session
  )
    throw Error("پنجرهٔ جلسه تغییر کرده است؛ جلسه را دوباره باز کنید.");
  const isCurrent = preserveSessionAction(id);
  if (busy) throw Error("ثبت قبلی هنوز تمام نشده است؛ کمی صبر کنید.");
  return { id, root, session, isCurrent };
}

function setTeachingTopicMode(form, topicId) {
  const editing = !!topicId,
    submit = form.querySelector(".session-teaching-topic-submit"),
    label = editing ? "ذخیره سرفصل" : "افزودن سرفصل";
  if (editing) form.dataset.topicId = topicId;
  else delete form.dataset.topicId;
  form.querySelector("[data-teaching-topic-label]").textContent = editing
    ? "ویرایش سرفصل"
    : "سرفصل جدید";
  submit.setAttribute("aria-label", label);
  submit.title = label;
  submit.classList.toggle("ui-button-icon-only", !editing);
  submit.dataset.uiTone = editing ? "save" : "create";
  submit.dataset.uiVariant = editing ? "solid" : "soft";
  submit.innerHTML =
    EduIcons.html(editing ? "save" : "add") +
    (editing ? '<span class="ui-button-label">ذخیره</span>' : "");
  form.querySelector('[data-workspace-action="teaching-topic-cancel"]').hidden =
    !editing;
}

function resetTeachingTopicForm(form) {
  form.elements.title.value = "";
  setTeachingTopicMode(form);
  rememberRecordEditor(form);
}

function editTeachingTopic(control) {
  const { root, session } = currentTeachingEditor(control),
    topic = EduTeachingLog.read(session).topics.find(
      (item) => item.id === control.dataset.teachingTopicEdit,
    ),
    form = root.querySelector(".session-teaching-topic-form");
  if (!topic) throw Error("سرفصل دیگر وجود ندارد؛ جلسه را دوباره باز کنید.");
  if (
    form.dataset.savedState !== recordEditorState(form) &&
    !confirm("متن سرفصل هنوز ذخیره نشده است؛ کنار گذاشته شود؟")
  )
    return false;
  setTeachingTopicMode(form, topic.id);
  form.elements.title.value = topic.title;
  rememberRecordEditor(form);
  form.elements.title.focus();
  return true;
}

function cancelTeachingTopic(control) {
  const { root } = currentTeachingEditor(control),
    form = root.querySelector(".session-teaching-topic-form");
  if (
    form.dataset.savedState !== recordEditorState(form) &&
    !confirm("تغییر متن سرفصل کنار گذاشته شود؟")
  )
    return false;
  resetTeachingTopicForm(form);
  return true;
}

async function commitSessionTeaching(editor, action, form = null) {
  const { id, root, session, isCurrent } = editor;
  if (!isCurrent() || getSessionById(id) !== session)
    throw Error("جلسه تغییر کرده است؛ اطلاعات ثبت نشد.");
  const next = EduTeachingLog.reduce(session.teachingLog, action),
    submittedState = form ? recordEditorState(form) : null,
    focused = document.activeElement,
    focusWasTopic = root
      .querySelector(".session-teaching-topics")
      .contains(focused),
    unlock = form ? beginRecordEditorSave(form) : () => {};
  try {
    if (EduTeachingLog.hasContent(next)) session.teachingLog = next;
    else delete session.teachingLog;
    await saveDBV24({ sessionId: id, action: "ثبت برنامه و روند تدریس" });
    if (isCurrent()) {
      const saved = getSessionById(id);
      if (action.type !== "note") refreshSessionTeachingTopics(root, saved);
      if (
        form?.classList.contains("session-teaching-topic-form") &&
        recordEditorState(form) === submittedState
      )
        resetTeachingTopicForm(form);
      else if (form) form.dataset.savedState = submittedState;
      // Deleting an item currently being edited also clears its stale editor.
      const topicForm = root.querySelector(".session-teaching-topic-form");
      if (action.type === "remove" && topicForm.dataset.topicId === action.id)
        resetTeachingTopicForm(topicForm);
      syncControlLocks();
      if (focusWasTopic && document.activeElement === document.body) {
        const key =
            focused?.dataset?.teachingTopicToggle ||
            focused?.dataset?.teachingTopicEdit ||
            focused?.dataset?.teachingTopicDelete,
          selector = focused?.matches("[data-teaching-topic-toggle]")
            ? "data-teaching-topic-toggle"
            : focused?.matches("[data-teaching-topic-edit]")
              ? "data-teaching-topic-edit"
              : "data-teaching-topic-delete";
        (
          root.querySelector("[" + selector + '="' + key + '"]') ||
          topicForm.elements.title
        ).focus({ preventScroll: true });
      }
    }
    return true;
  } finally {
    unlock();
  }
}

async function saveTeachingTopic(form) {
  const editor = currentTeachingEditor(form),
    title = form.elements.title.value.trim(),
    id = form.dataset.topicId;
  if (!title) throw Error("عنوان سرفصل را بنویسید.");
  if ([...title].length > EduTeachingLog.limits.title)
    throw Error("عنوان سرفصل حداکثر ۵۰۰ نویسه باشد.");
  if (
    !id &&
    EduTeachingLog.read(editor.session).topics.length >=
      EduTeachingLog.limits.topics
  )
    throw Error("در هر جلسه حداکثر ۱۰۰ سرفصل می‌توانید ثبت کنید.");
  return commitSessionTeaching(
    editor,
    id ? { type: "rename", id, title } : { type: "add", id: uid(), title },
    form,
  );
}

async function saveTeachingNote(form) {
  const editor = currentTeachingEditor(form);
  if ([...form.elements.note.value].length > EduTeachingLog.limits.note)
    throw Error("یادداشت هر جلسه حداکثر ۱۰۰۰۰ نویسه باشد.");
  return commitSessionTeaching(
    editor,
    { type: "note", value: form.elements.note.value },
    form,
  );
}

async function toggleTeachingTopic(control) {
  // Show the durable value until a successful commit; a rejected write must not
  // leave a misleading completed checkbox in the still-open dialog.
  const desired = control.checked,
    rendered = control.closest(".session-teaching-topic")?.dataset.done;
  if (rendered !== undefined) control.checked = rendered === "true";
  const id = control.dataset.teachingTopicToggle,
    editor = currentTeachingEditor(control),
    topic = EduTeachingLog.read(editor.session).topics.find(
      (item) => item.id === id,
    );
  if (!topic) throw Error("سرفصل دیگر وجود ندارد.");
  control.checked = topic.done;
  return commitSessionTeaching(editor, { type: "done", id, done: desired });
}

async function deleteTeachingTopic(control) {
  const editor = currentTeachingEditor(control),
    id = control.dataset.teachingTopicDelete,
    topic = EduTeachingLog.read(editor.session).topics.find(
      (item) => item.id === id,
    );
  if (!topic) throw Error("سرفصل دیگر وجود ندارد.");
  if (!confirm("سرفصل «" + topic.title + "» از همین جلسه حذف شود؟"))
    return false;
  return commitSessionTeaching(editor, { type: "remove", id });
}
