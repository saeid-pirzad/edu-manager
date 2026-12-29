async function openNames(lid) {
  const opened = await open(lid, undefined, { editNames: true });
  if (opened === false) return;
  const section = document.getElementById("courseNames");
  if (!section || section.hidden) return;
  section.open = true;
  setTimeout(() => {
    if (!section.isConnected || !document.getElementById("courseEditor"))
      return;
    section
      .querySelector("input:not(:disabled)")
      ?.focus({ preventScroll: true });
    section.scrollIntoView({ block: "start" });
  }, 0);
}
function toggleBranch() {
  const branch = document.getElementById("course_branch");
  const method = document.getElementById("course_method");
  if (editing?.locked || method.disabled) return;
  method.value = branch.value === "kardanesh" ? "dual" : "modular";
  toggleMethod();
}
function toggleMethod() {
  const supplemental = val("usage") === "supplemental";
  const policy = document.getElementById("coursePolicy");
  policy.hidden = supplemental;
  setControlDisabled(policy, supplemental || !!editing?.locked);
  document.getElementById("courseSupplementalHelp").hidden = !supplemental;
  const method = document.getElementById("course_method");
  const general = val("subjectType") === "general";
  if (general) method.value = "dual";
  method.closest("label").hidden = general;
  syncTheoryWeight();
  document.getElementById("course_branch").value =
    method.value === "dual" ? "kardanesh" : "fani";
  setControlDisabled(
    document.getElementById("course_branch"),
    !!editing?.locked || method.matches(":disabled"),
  );
  document.getElementById("courseDual").hidden =
    general || val("method") !== "dual";
  document.getElementById("courseModular").hidden = val("method") !== "modular";
  document.getElementById("course_modularScope").closest("label").hidden =
    val("method") !== "modular";
  document.getElementById("courseAdvanced").hidden =
    val("method") !== "modular";
  const names = document.getElementById("courseNames");
  if (names)
    names.hidden =
      supplemental || !["modular", "legacy-unit"].includes(method.value);
  const legacy = document.getElementById("courseLegacyUnit");
  if (legacy) legacy.hidden = method.value !== "legacy-unit";
  const minimums = document.getElementById("courseComponentMinimums");
  if (minimums) minimums.hidden = general || method.value !== "dual";
  toggleModularScope();
}
function toggleModularScope() {
  const unitBased = val("modularScope") === "unit";
  document
    .getElementById("course_moduleMin")
    .closest("label").firstChild.textContent = unitBased
    ? "حد قبولی هر واحد کار"
    : "حد قبولی هر پودمان";
}
function syncTheoryWeight() {
  const practical = courseNumberValue("practicalWeight"),
    field = document.getElementById("course_theoryWeight");
  if (practical == null || practical < 0 || practical > 100) {
    field.value = "";
    return;
  }
  const { theory } = root.EduReportGrades.weightsForPractical(practical);
  field.value = practical > 0 && theory === 100 ? "≈ 100" : String(theory);
}
function error(e) {
  if (!showRecordEditorError(e, "courseError")) api.error(e);
}
