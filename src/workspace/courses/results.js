function policyStatus(r, { compact = false } = {}) {
  if (compact && r.passed === false) return "نیازمند جبران";
  if (r.unitBased)
    return r.complete
      ? "واحدهای کار تکمیل شده‌اند"
      : "واحد کار تکمیل‌نشده دارد";
  if (r.complete === false && r.final == null && r.passed !== false)
    return r.reason || "در انتظار ثبت نمره";
  let label =
    r.passed === false
      ? "نیازمند جبران"
      : r.final == null
        ? "ناقص"
        : r.passed === true
          ? "قبول"
          : "تکمیل";
  if (r.reason) label += " — " + r.reason;
  if (r.policyConfirmed === false) label += " (قواعد پیش‌نویس)";
  return label;
}

function refreshPolicyResults(shouldRefresh = () => true) {
  for (const gradebook of document.querySelectorAll(
    "[data-module-class][data-module-lesson]",
  )) {
    const { moduleClass, moduleLesson } = gradebook.dataset,
      lesson = findClass(moduleClass)?.lessons.find(
        (item) => item.id === moduleLesson,
      ),
      policy = lesson?.gradingPolicy;
    if (policy?.method !== "modular") continue;
    const modules = new Map(lesson.poudmans.map((pod) => [pod.id, pod])),
      unitBased = EduPolicy.unitBased(policy),
      compact = gradebook.classList.contains("modular-gradebook");
    const selector = unitBased ? "[data-unit-final]" : "[data-pod-final]";
    for (const el of gradebook.querySelectorAll(selector)) {
      const source = el
        .closest(".assessment-student,tr")
        ?.querySelector("[data-grade]")?.dataset;
      if (!shouldRefresh(source)) continue;
      const [podId, selectedId, studentId] = (
          unitBased ? el.dataset.unitFinal : el.dataset.podFinal
        ).split("|"),
        pod = modules.get(podId);
      if (!pod) continue;
      const unit = unitBased
        ? pod.units.find((item) => item.id === selectedId)
        : null;
      if (unitBased && !unit) continue;
      const scores = unit ? unit.competencyScores : pod.podScores,
        result = EduPolicy.moduleResult(
          policy,
          ownScoreRecord(scores, studentId ?? selectedId),
        );
      const finalDisplay = finalText(result);
      if (el.textContent !== finalDisplay) el.textContent = finalDisplay;
      const row = el.closest(".assessment-student"),
        status = (row || el.closest("tr"))?.querySelector(
          "[data-pod-status],[data-unit-status]",
        );
      if (status) {
        const statusText = policyStatus(result, { compact });
        if (status.textContent !== statusText) status.textContent = statusText;
        if (compact)
          status.title = result.passed === false ? result.reason || "" : "";
      }
      if (row)
        row.dataset.resultState = !result.complete
          ? "incomplete"
          : result.passed
            ? "passed"
            : "review";
    }
  }
}
