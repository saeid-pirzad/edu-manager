function filterAssessmentRows(root) {
  const normalize = (value) =>
    String(value)
      .replace(/ي/g, "ی")
      .replace(/ك/g, "ک")
      .replace(/‌/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  const query = normalize(root.querySelector("[data-assessment-search]").value);
  const incompleteOnly = !!root.querySelector("[data-assessment-incomplete]")
    ?.checked;
  let visible = 0;
  const activePanel =
    root.querySelector(
      "[data-module-panel]:not([hidden]) [data-unit-panel]:not([hidden])",
    ) ||
    root.querySelector("[data-module-panel]:not([hidden])") ||
    root;
  for (const row of activePanel.querySelectorAll("[data-assessment-name]")) {
    row.hidden =
      !normalize(row.dataset.assessmentName).includes(query) ||
      (incompleteOnly && row.dataset.assessmentComplete === "true");
    if (!row.hidden) visible++;
  }
  const message = root.querySelector(".gradebook-no-results");
  message.hidden = (!query && !incompleteOnly) || visible > 0;
  message.textContent =
    incompleteOnly && !query
      ? "همه نمره‌های این مرحله تکمیل شده‌اند."
      : "دانش‌آموزی با این مشخصات پیدا نشد.";
}
function maskVocationalGradeInput(input) {
  if (input.dataset?.kind !== "k") return;
  const lesson = getLessonObj(
    findClass(input.dataset.class),
    input.dataset.lesson,
  );
  if (!lesson || lesson.gradingPolicy?.subjectType === "general") return;
  const text = asciiDigits(input.value);
  // Two integer digits, then decimals. Explicit decimal pastes remain supported.
  // Keep invalid text visible for validation; never clamp it to a different grade.
  if (!/^\d{3,}$/.test(text)) return;
  const start = input.selectionStart,
    end = input.selectionEnd;
  input.value = text.slice(0, 2) + "." + text.slice(2);
  if (start != null && end != null)
    input.setSelectionRange(
      start + (start > 2 ? 1 : 0),
      end + (end > 2 ? 1 : 0),
    );
}
function installGradeEvents() {
  document.addEventListener("focusin", (event) => {
    const input = event.target;
    if (canEditGradeInput(input)) input.select();
  });
  document.addEventListener("input", (event) => {
    if (event.target.dataset?.assessmentSearch !== undefined) {
      const root = event.target.closest(".gradebook");
      if (!root || event.target.closest("[inert]")) return;
      filterAssessmentRows(root);
      return;
    }
    if (canEditGradeInput(event.target) && !event.isComposing) {
      maskVocationalGradeInput(event.target);
      gradeInput(event.target);
    }
  });
  document.addEventListener("compositionend", (event) => {
    if (!canEditGradeInput(event.target)) return;
    maskVocationalGradeInput(event.target);
    gradeInput(event.target);
  });
  document.addEventListener("change", (event) => {
    if (event.target.dataset?.assessmentIncomplete === undefined) return;
    const root = event.target.closest(".gradebook");
    if (root && !event.target.closest("[inert]")) filterAssessmentRows(root);
  });
  document.addEventListener("keydown", (event) => {
    if (event.isComposing || event.ctrlKey || event.altKey || event.metaKey)
      return;
    if (event.key !== "Enter") return;
    const input = event.target;
    if (!canEditGradeInput(input)) return;
    if (input.getAttribute?.("aria-invalid") === "true") {
      event.preventDefault();
      return;
    }
    const root = input.closest(".gradebook");
    if (!root) return;
    const fields = [...root.querySelectorAll("input[data-grade]")].filter(
      (field) =>
        !field.disabled &&
        !field.readOnly &&
        !field.closest("[hidden]") &&
        field.getClientRects().length,
    );
    const index = fields.indexOf(input);
    if (index < 0) return;
    const next = fields[index + (event.shiftKey ? -1 : 1)];
    event.preventDefault();
    if (next) {
      next.focus({ preventScroll: true });
      next.select();
      next.scrollIntoView({ block: "nearest", behavior: "auto" });
    } else finishGradeInput(input);
  });
  // focusout bubbles, unlike the former inline blur handler.
  document.addEventListener("focusout", (event) => {
    const input = event.target;
    if (!canEditGradeInput(input)) return;
    if (
      event.relatedTarget === input.nextElementSibling &&
      event.relatedTarget?.matches("[data-clear-grade]")
    )
      return;
    finishGradeInput(input);
  });
  document.addEventListener("click", (event) => {
    const target = event.target;
    if (canEditGradeInput(target) && target === document.activeElement) {
      const value = target.value;
      // The browser may collapse the selection after delivering click.
      requestAnimationFrame(() => {
        if (
          target === document.activeElement &&
          target.value === value &&
          canEditGradeInput(target) &&
          target.selectionStart === target.selectionEnd
        )
          target.select();
      });
      return;
    }
    const button = event.target.closest?.("button[data-clear-grade]");
    if (!button || button.matches(":disabled") || button.closest("[inert]"))
      return;
    const input = button.previousElementSibling;
    if (canEditGradeInput(input)) clearGrade(input);
  });
}
