// Feedback stays with the editor that started the write, including after a re-render.
let pendingModalSaveScope = null;
let inlineGradeWrites = 0;
const inlineGradeFeedback = "inline-grade";
function modalSaveFeedbackTarget() {
  const body = document.querySelector?.("#modal:not(.hidden) #modalBody");
  if (!body) return null;
  const session = body.querySelector(".session-workspace");
  const input = body.querySelector("[data-grade]");
  if (!session && !input) return null;
  const scope = [
    typeof installationToken === "undefined" ? "" : installationToken,
    typeof workspace === "undefined" ? "" : workspace?.id,
  ];
  if (session)
    scope.push(
      "session",
      session.dataset.sessionId ||
        (typeof currentSessionId === "undefined" ? "" : currentSessionId),
    );
  else
    scope.push(
      "grades",
      input.dataset.assessmentContext || "",
      input.dataset.class,
      input.dataset.lesson,
    );
  return {
    scope: JSON.stringify(scope),
    host: session || input.closest(".gradebook") || body,
    session: !!session,
  };
}
function captureSaveFeedback({ gradeInput = false } = {}) {
  return gradeInput
    ? inlineGradeFeedback
    : modalSaveFeedbackTarget()?.scope || null;
}
function paintModalSaveFeedback(showBusy) {
  const target = modalSaveFeedbackTarget();
  if (!target) return;
  let notice = target.host.querySelector("[data-modal-save-feedback]");
  const pending = showBusy && pendingModalSaveScope === target.scope;
  const matching = status.feedbackScope === target.scope;
  // Routine session writes already update the selected control and counters.
  // Only failures need space in this editor; never hide a scoped save error.
  if (target.session && !(matching && status.type === "error")) {
    if (notice) {
      notice.hidden = true;
      if (notice.textContent) notice.textContent = "";
    }
    return;
  }
  if (!notice && !pending && !matching) return;
  if (!notice) {
    notice = document.createElement("p");
    notice.dataset.modalSaveFeedback = "";
    notice.setAttribute("role", "status");
    notice.setAttribute("aria-live", "polite");
    const heading = target.host.querySelector(
      ".session-context,.gradebook-heading",
    );
    if (heading) heading.after(notice);
    else target.host.prepend(notice);
  }
  notice.classList.add("modal-save-feedback", "no-print");
  notice.setAttribute("aria-atomic", "true");
  notice.textContent = pending
    ? "در حال ذخیره…"
    : matching
      ? status.message
      : "";
  notice.dataset.state = pending ? "pending" : matching ? status.type : "idle";
  notice.hidden = !notice.textContent;
}
function setStatus(message, type = "saved", feedbackScope = null) {
  status = { message, type, feedbackScope };
  paintStatus();
}

function paintStatus(feedbackScope, { completed = false } = {}) {
  if (feedbackScope === inlineGradeFeedback)
    inlineGradeWrites += completed ? -1 : 1;
  else if (arguments.length && !completed)
    pendingModalSaveScope = feedbackScope;
  const showBusy = busy > inlineGradeWrites;
  const modalTarget = modalSaveFeedbackTarget();
  const sessionFeedback =
    modalTarget?.session &&
    (pendingModalSaveScope === modalTarget.scope ||
      status.feedbackScope === modalTarget.scope);
  const showHeaderBusy = showBusy && !sessionFeedback;
  const el = document.getElementById("saveStatus");
  if (el) {
    const showMessage =
      !sessionFeedback &&
      !!status.message &&
      status.type !== "saved" &&
      (status.type === "error" || status.feedbackScope !== inlineGradeFeedback);
    const text = showHeaderBusy
      ? "در حال ذخیره…"
      : showMessage
        ? status.message
        : "";
    if (el.textContent !== text) el.textContent = text;
    el.dataset.state = showBusy ? "pending" : status.type;
    el.hidden = !showHeaderBusy && !showMessage;
  }
  paintModalSaveFeedback(showBusy);
  if (typeof paintGradeDraftReference === "function")
    paintGradeDraftReference();
  if (!showBusy) pendingModalSaveScope = null;
  syncControlLocks();
}
