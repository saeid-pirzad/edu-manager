let modalReturnFocus = null;
function setModalBackground(inert) {
  document.body.classList.toggle("modal-open", inert);
  for (const id of ["app", "uiBottomNav", "pwaUpdateFeedback"]) {
    const element = document.getElementById(id);
    if (element) element.inert = inert;
  }
}
function modalFocusableElements(boundary = false) {
  const scope = boundary === true ? "#modalBody" : "#modal",
    result = [],
    candidates = [
      ...document.querySelectorAll(
        ["button", "input", "select", "textarea", "a[href]", "[tabindex]"]
          .map((selector) => scope + " " + selector)
          .join(","),
      ),
    ];
  if (boundary === "last") candidates.reverse();
  for (const element of candidates) {
    if (
      element.tabIndex >= 0 &&
      !element.matches(":disabled") &&
      element.getClientRects().length &&
      getComputedStyle(element).visibility !== "hidden" &&
      !element.closest("[inert]")
    ) {
      result.push(element);
      if (boundary) break;
    }
  }
  return result;
}
function legacy_showModal(title, html, { preserveEditor } = {}) {
  if (
    document.querySelector(
      '#modal:not(.hidden) :is(.record-editor,.session-teaching-draft)[aria-busy="true"], #modal:not(.hidden) [data-session-activity-saving="true"]',
    )
  )
    return false;
  if (
    hasRecordEditorChanges(preserveEditor) &&
    !confirm(
      "تغییرات فرم فعلی ذخیره نشده‌اند؛ کنار گذاشته شوند و پنجره جدید باز شود؟",
    )
  )
    return false;
  const modal = document.getElementById("modal");
  if (modal.classList.contains("hidden")) {
    const opener = document.activeElement;
    modalReturnFocus =
      opener && opener !== document.body
        ? {
            element: opener,
            id: opener.id,
            action: opener.getAttribute("onclick"),
            headerAction: opener.getAttribute("data-header-action"),
            legacyAction: opener.getAttribute("data-legacy-click"),
            legacyArgs: [...opener.attributes]
              .filter((attribute) =>
                attribute.name.startsWith("data-legacy-click-arg"),
              )
              .map((attribute) => [attribute.name, attribute.value]),
          }
        : null;
  }
  document.getElementById("modalTitle").textContent = title;
  document.getElementById("modalBody").innerHTML = html;
  modal.classList.remove("hidden");
  modal.setAttribute("aria-hidden", "false");
  setModalBackground(true);
  modal.querySelector(".modal-dialog").focus({ preventScroll: true });
  setTimeout(initShamsiPickers, 0);
  return true;
}
function recordFieldError(message, fieldId) {
  return Object.assign(Error(message), { fieldId });
}
function recordFieldLabel(fieldId) {
  const field = document.getElementById(fieldId);
  const label = field?.closest("label") || field?.labels?.[0];
  if (!label) return "این فیلد";
  return (
    [...label.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent)
      .join(" ")
      .trim() ||
    label.querySelector("span")?.textContent.trim() ||
    "این فیلد"
  );
}
function showRecordEditorError(error, errorId) {
  const message = document.getElementById(errorId);
  if (!message) return false;
  message.textContent = error.message || String(error);
  const field = document.getElementById(
    error.fieldId || (error.message?.includes("کد درس") ? "course_code" : ""),
  );
  if (field?.closest(".record-editor")) {
    field.setAttribute("aria-invalid", "true");
    const descriptions = new Set(
      (field.getAttribute("aria-describedby") || "")
        .split(/\s+/)
        .filter(Boolean),
    );
    descriptions.add(errorId);
    field.setAttribute("aria-describedby", [...descriptions].join(" "));
    for (
      let parent = field.parentElement;
      parent;
      parent = parent.parentElement
    )
      if (parent.tagName === "DETAILS") parent.open = true;
    requestAnimationFrame(() => {
      if (!field.isConnected || field.disabled) return;
      field.focus({ preventScroll: true });
      field.scrollIntoView({ block: "nearest" });
    });
  } else message.scrollIntoView({ block: "nearest" });
  return true;
}
function resetRecordEditor(form) {
  if (!form?.dataset.savedState || form.getAttribute("aria-busy") === "true")
    return;
  const controls = new Map(
    [...form.elements].map((el) => [el.id || el.name, el]),
  );
  for (const [key, value] of JSON.parse(form.dataset.savedState)) {
    const field = controls.get(key);
    if (!field) continue;
    if (/^(checkbox|radio)$/.test(field.type)) field.checked = value;
    else field.value = field.type === "password" ? "" : value;
  }
  if (form.querySelector("#course_method")) window.EduV24.course.toggleMethod();
  form
    .querySelectorAll('[aria-invalid="true"]')
    .forEach((el) => el.removeAttribute("aria-invalid"));
  form.querySelectorAll('[role="alert"]').forEach((el) => {
    el.textContent = "";
  });
  syncShamsiDisabledInputs();
  updateRecordEditorReview(form);
}
function updateRecordEditorReview(form) {
  if (!form?.matches(".record-editor") || !form.dataset.savedState) return;
  if (form.dataset.reviewMode === "none") return;
  const state = recordEditorState(form),
    busy = form.getAttribute("aria-busy") === "true";
  if (form._reviewSignature === state + busy) return;
  form._reviewSignature = state + busy;
  if (form.id === "courseEditor") {
    const context = form.querySelector(".course-editor-status");
    if (!context) return;
    let status = context.querySelector(".record-editor-state");
    if (!status) {
      status = document.createElement("p");
      status.className = "record-editor-state";
      status.setAttribute("role", "status");
      status.setAttribute("aria-live", "polite");
      context.append(status);
    }
    status.textContent = busy ? "در حال ذخیره تغییرات…" : "";
    status.hidden = !busy;
    context.hidden = !busy && !context.querySelector(".course-readonly-note");
    return;
  }
  if (!form._reviewUI) {
    const status = document.createElement("p");
    status.className = "record-editor-state";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    form.querySelector(".record-editor-context")?.append(status);
    const panel = document.createElement("details");
    panel.className = "record-editor-review";
    const summary = document.createElement("summary"),
      list = document.createElement("div"),
      reset = document.createElement("button");
    list.className = "record-change-list";
    reset.type = "button";
    reset.className = "ghost";
    reset.textContent = "بازگردانی مقادیر فرم";
    reset.addEventListener("click", () => resetRecordEditor(form));
    panel.append(summary, list, reset);
    form.querySelector(".record-editor-actions")?.before(panel);
    form._reviewUI = { status, panel, summary, list, reset };
  }
  const before = new Map(JSON.parse(form.dataset.savedState));
  const controls = new Map(
    [...form.elements].map((el) => [el.id || el.name, el]),
  );
  const changes = JSON.parse(state).filter(
    ([key, value]) => before.has(key) && before.get(key) !== value,
  );
  const ui = form._reviewUI;
  ui.panel.hidden = changes.length === 0;
  setControlLock(ui.reset, "review-saving", busy);
  ui.status.textContent = busy
    ? "در حال ذخیره تغییرات…"
    : changes.length
      ? changes.length.toLocaleString("fa-IR") + " مورد تغییر؛ هنوز ذخیره نشده"
      : "بدون تغییر ذخیره‌نشده";
  ui.status.dataset.state = busy
    ? "pending"
    : changes.length
      ? "changed"
      : "clean";
  ui.summary.textContent =
    "بازبینی " + changes.length.toLocaleString("fa-IR") + " تغییر پیش از ذخیره";
  const display = (field, value) =>
    typeof value === "boolean"
      ? value
        ? "فعال"
        : "غیرفعال"
      : value === ""
        ? "خالی"
        : field?.tagName === "SELECT"
          ? [...field.options].find((o) => o.value === value)?.textContent ||
            value
          : value;
  ui.list.replaceChildren(
    ...changes.map(([key, value]) => {
      const field = controls.get(key),
        row = document.createElement("div"),
        title = document.createElement("strong");
      const oldValue = document.createElement("span"),
        newValue = document.createElement("span");
      row.className = "record-change-row";
      title.textContent = recordFieldLabel(key);
      oldValue.textContent = "قبلی: " + display(field, before.get(key));
      newValue.textContent = "جدید: " + display(field, value);
      row.append(title, oldValue, newValue);
      return row;
    }),
  );
}
let recordReviewScheduled = false;
function scheduleRecordEditorReview(event) {
  const form = event.target.closest?.(".record-editor");
  if (!form || recordReviewScheduled) return;
  recordReviewScheduled = true;
  requestAnimationFrame(() => {
    recordReviewScheduled = false;
    if (form.isConnected) updateRecordEditorReview(form);
  });
}
document.addEventListener("input", scheduleRecordEditorReview);
document.addEventListener("change", scheduleRecordEditorReview);

const controlDisabledStates = new WeakMap(),
  recordSaveStates = new WeakMap();
function setControlDisabled(control, disabled) {
  if (!control || !("disabled" in control)) return;
  const state = controlDisabledStates.get(control);
  if (state) {
    state.intrinsic = !!disabled;
    control.disabled = state.intrinsic || state.locks.size > 0;
  } else control.disabled = !!disabled;
}
function setControlLock(control, reason, locked) {
  if (!control || !("disabled" in control)) return;
  let state = controlDisabledStates.get(control);
  if (!state) {
    if (!locked) return;
    state = { intrinsic: control.disabled, locks: new Set() };
    controlDisabledStates.set(control, state);
    control.dataset.controlLock = "1";
  }
  if (locked) state.locks.add(reason);
  else state.locks.delete(reason);
  const disabled = state.intrinsic || state.locks.size > 0;
  if (control.disabled !== disabled) control.disabled = disabled;
}
function beginRecordEditorSave(form) {
  if (!form) return () => {};
  form
    .querySelectorAll('[aria-invalid="true"]')
    .forEach((el) => el.removeAttribute("aria-invalid"));
  form.querySelectorAll('[role="alert"]').forEach((el) => {
    el.textContent = "";
  });
  const token = Symbol("record-save");
  let pending = recordSaveStates.get(form);
  if (!pending) {
    pending = new Set();
    recordSaveStates.set(form, pending);
  }
  pending.add(token);
  form.setAttribute("aria-busy", "true");
  updateRecordEditorReview(form);
  const controls = [...form.elements];
  controls.forEach((control) => setControlLock(control, token, true));
  syncShamsiDisabledInputs();
  let finished = false;
  return () => {
    if (finished) return;
    finished = true;
    pending.delete(token);
    if (!pending.size) form.removeAttribute("aria-busy");
    controls.forEach((control) => setControlLock(control, token, false));
    updateRecordEditorReview(form);
    window.EduV24?.refreshControlLocks?.();
    syncShamsiDisabledInputs();
  };
}

function recordEditorState(form) {
  return JSON.stringify(
    [
      ...form.querySelectorAll(
        "input:not([data-gregorian-target]),select,textarea",
      ),
    ].map((x) => [
      x.id || x.name,
      /^(checkbox|radio)$/.test(x.type)
        ? x.checked
        : x.type === "password"
          ? x.value
            ? "رمز جدید وارد شده"
            : ""
          : x.value,
    ]),
  );
}
function rememberRecordEditor(
  form = document.querySelector("#modal .record-editor"),
) {
  if (form) {
    form.dataset.savedState = recordEditorState(form);
    form._reviewSignature = null;
    updateRecordEditorReview(form);
  }
}
function hasRecordEditorChanges(preserveEditor) {
  return [
    ...document.querySelectorAll(
      "#modal:not(.hidden) .record-editor, #modal:not(.hidden) .session-teaching-draft, #modal:not(.hidden) .session-entry-form, #app #courseEditor",
    ),
  ].some(
    (form) =>
      ((!!form.dataset.savedState &&
        form.dataset.savedState !== recordEditorState(form)) ||
        globalThis.EduV24?.hasSuspendedSessionActivityDraft?.(form)) &&
      !(typeof preserveEditor === "function" && preserveEditor(form)),
  );
}
function closeModal() {
  if (
    document.querySelector(
      '#modal:not(.hidden) :is(.record-editor,.session-teaching-draft)[aria-busy="true"], #modal:not(.hidden) [data-session-activity-saving="true"]',
    )
  )
    return;
  if (
    hasRecordEditorChanges() &&
    !confirm("تغییرات این فرم ذخیره نشده‌اند؛ بدون ذخیره بسته شود؟")
  )
    return;
  const modal = document.getElementById("modal");
  closeShamsiCalendar();
  globalThis.EduV24?.releaseSessionEditAccess?.();
  modal.classList.add("hidden");
  modal.setAttribute("aria-hidden", "true");
  setModalBackground(false);
  const previous = modalReturnFocus;
  modalReturnFocus = null;
  render();
  // Wait for the shell's scheduled DOM enhancement before focusing;
  // moving the focused control into its new menu otherwise drops focus.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if (!modal.classList.contains("hidden")) return;
      let target = previous?.element?.isConnected
        ? previous.element
        : (previous?.id && document.getElementById(previous.id)) ||
          (previous?.headerAction &&
            [
              ...document.querySelectorAll("#app button[data-header-action]"),
            ].find(
              (element) =>
                element.dataset.headerAction === previous.headerAction,
            )) ||
          (previous?.legacyAction &&
            [...document.querySelectorAll("#app [data-legacy-click]")].find(
              (element) =>
                element.getAttribute("data-legacy-click") ===
                  previous.legacyAction &&
                previous.legacyArgs.every(
                  ([name, value]) => element.getAttribute(name) === value,
                ),
            )) ||
          (previous?.action &&
            [
              ...document.querySelectorAll(
                "#app button[onclick],#app a[onclick]",
              ),
            ].find(
              (element) => element.getAttribute("onclick") === previous.action,
            )) ||
          document.getElementById("app");
      let closedMenu = target?.closest("details:not([open])");
      while (closedMenu) {
        target = closedMenu.querySelector(":scope > summary");
        closedMenu = closedMenu.parentElement?.closest("details:not([open])");
      }
      if (target && !target.matches(":disabled") && !target.closest("[inert]"))
        target.focus({ preventScroll: true });
    }),
  );
}

const recordEditAccess = new WeakMap();

function initializeRecordEditAccess(
  form,
  {
    enabled = false,
    validate = () => {},
    title = "",
    onEnable = () => {},
  } = {},
) {
  if (!form) throw Error("فرم اطلاعات در دسترس نیست.");
  const access = { enabled, validate, title, onEnable };
  recordEditAccess.set(form, access);
  form.dataset.recordMode = enabled ? "edit" : "view";
  if (!enabled) {
    const notice = document.createElement("div");
    notice.className = "record-access";
    notice.innerHTML =
      '<span class="record-access-status" role="status">فقط مشاهده؛ برای تغییر، ویرایش را فعال کنید.</span><button type="button" class="ghost" data-mutating="1" data-record-enable-edit data-workspace-action="record-enable-edit">' +
      EduIcons.html("edit") +
      "<span>ویرایش</span></button>";
    const context =
      form.id === "courseEditor"
        ? null
        : form.querySelector(".record-editor-context");
    if (context) context.append(notice);
    else form.prepend(notice);
  }
  form.querySelectorAll("input,select,textarea,button").forEach((control) => {
    if (
      control.matches(
        '[data-record-enable-edit],[data-workspace-action="close"],[data-course-cancel]',
      )
    )
      return;
    setControlLock(control, "record-view", !enabled);
  });
}

function assertRecordEditAccess(form) {
  const access = form && recordEditAccess.get(form);
  if (
    !access?.enabled ||
    !form.isConnected ||
    form.closest("#modal.hidden,[hidden],[inert]")
  )
    throw Error("ابتدا ویرایش این اطلاعات را فعال کنید.");
  access.validate();
}

function enableRecordEditAccess(button) {
  const form = button.closest(".record-editor"),
    access = form && recordEditAccess.get(form);
  if (
    !access ||
    !form.isConnected ||
    button.disabled ||
    form.getAttribute("aria-busy") === "true" ||
    form.closest("#modal.hidden,[hidden],[inert]")
  )
    return;
  access.validate();
  access.enabled = true;
  form.dataset.recordMode = "edit";
  access.onEnable();
  form
    .querySelectorAll("input,select,textarea,button")
    .forEach((control) => setControlLock(control, "record-view", false));
  const status = form.querySelector(".record-access-status");
  if (status) status.textContent = "ویرایش فعال است؛ تغییرات را ذخیره کنید.";
  if (access.title && form.closest("#modal"))
    document.getElementById("modalTitle").textContent = access.title;
  form
    .querySelector(
      'input:not([type="hidden"]):not(:disabled),select:not(:disabled),textarea:not(:disabled)',
    )
    ?.focus({ preventScroll: true });
}
