const { esc } = api;
const P = root.EduPolicy;
let editing = null,
  saving = false;
const input = (id, label, value, type = "text", extra = "") =>
  `<label class="course-field">${label}<input id="course_${id}" type="${type}" value="${esc(value ?? "")}" ${extra}></label>`;
const select = (id, label, values, value, extra = "") =>
  `<label class="course-field">${label}<select id="course_${id}" ${extra}>${values.map(([v, t]) => `<option value="${v}" ${String(v) === String(value) ? "selected" : ""}>${t}</option>`).join("")}</select></label>`;
const val = (id) => document.getElementById("course_" + id)?.value;
const checked = (id) => !!document.getElementById("course_" + id)?.checked;
function currentClass() {
  return api.findClass(api.state().classId);
}
function courseUsageLocked(lesson, classroom, history) {
  if (!lesson) return false;
  const owns = (record) =>
    record.classId === classroom.id &&
    (record.lessonId === lesson.id || record.scheduledLessonId === lesson.id);
  return !!(
    history?.hasSessions ||
    history?.hasCancellations ||
    history?.hasGrades ||
    P.hasGrades(lesson) ||
    P.inactiveAssessments(lesson).length ||
    lesson.excludedAssessmentScores?.length ||
    api.getDB().sessions.some(owns) ||
    (api.getDB().notHeldSessions || []).some(owns)
  );
}
function writable() {
  api.assertWritable();
}
function courseNumberValue(id) {
  const t = api.asciiDigits(val(id));
  const policy = editing?.seed.gradingPolicy;
  if (policy && Number.isFinite(policy[id]) && t === String(policy[id]))
    return policy[id];
  return /^\d+(?:\.\d{1,6})?$/.test(t) ? Number(t) : null;
}
function usesVariedUnitCounts(lesson) {
  return (
    lesson?.gradingPolicy?.method === "modular" &&
    lesson.poudmans.some(
      (pod) => pod.units.length !== lesson.gradingPolicy.unitCount,
    )
  );
}
function number(id) {
  const value = courseNumberValue(id);
  if (value === null)
    throw recordFieldError(
      "برای «" + recordFieldLabel("course_" + id) + "» عدد معتبر وارد کنید.",
      "course_" + id,
    );
  return value;
}
function makePods(count, unitCount) {
  return Array.from({ length: count }, (_, i) => ({
    id: api.uid(),
    name: "پودمان " + (i + 1),
    podScores: {},
    units: Array.from({ length: unitCount }, (_, j) => ({
      id: api.uid(),
      name: "واحد یادگیری " + (j + 1),
      unitScores: {},
      competencyScores: {},
      applyOptions: {},
    })),
  }));
}
