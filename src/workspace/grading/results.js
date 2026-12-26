// The workspace owns live state and legacy compatibility; the service owns
// calculations and annual report projections. No host state is captured early.
const gradingResults = EduGradingResults({
  getData: () => db,
  legacyCalc: (...args) => old.calcStudentLesson(...args),
  policy: EduPolicy,
  grades: EduReportGrades,
  weightedKardanesh: (...args) => weightedKardanesh(...args),
  knownStudents: (...args) => knownStudents(...args),
  clone: (value) => clone(value),
  ownScoreRecord: (...args) => ownScoreRecord(...args),
  mergeAnnualClass: (...args) => EduAnnualModules.mergeClass(...args),
  academicYear: {
    range: (...args) => EduAcademicYear.range(...args),
    validDate: (...args) => EduAcademicYear.validDate(...args),
  },
});

function useWorkspaceAssessmentRounding(period = workspace) {
  return period?.closed === true && period.assessmentRounding === "quarter-up";
}
function workspaceAssessmentOptions(period = workspace) {
  return {
    roundUp: useWorkspaceAssessmentRounding(period),
    minimumTheory: period?.closed ? (period.vocationalTheoryMinimum ?? 0) : 10,
  };
}
function calcV24(c, l, sid, source = db) {
  const options =
    l.gradeMode === "kardanesh" && l.assessmentScores
      ? workspaceAssessmentOptions()
      : undefined;
  return gradingResults.calcV24(c, l, sid, source, options);
}
function assessmentWeights(lesson) {
  return gradingResults.assessmentWeights(lesson);
}
function assessmentResult(lesson, sid, stage = "final", period) {
  const options = /^assessment-[1-4]$/.test(stage)
    ? workspaceAssessmentOptions(period)
    : undefined;
  return gradingResults.assessmentResult(lesson, sid, stage, options);
}
function assertCompatibleTermLessons(reference, candidate) {
  return gradingResults.assertCompatibleTermLessons(reference, candidate);
}
function assertAnnualLessonCompatibility(parts, schoolId, classId = "") {
  return gradingResults.assertAnnualLessonCompatibility(
    parts,
    schoolId,
    classId,
  );
}
function annualGradeRows(parts, schoolId, classId, studentId = "") {
  return gradingResults.annualGradeRows(parts, schoolId, classId, studentId);
}
function annualModularLesson(parts, schoolId, classId, lesson, sid) {
  return gradingResults.annualModularLesson(
    parts,
    schoolId,
    classId,
    lesson,
    sid,
  );
}
function annualModularUnitRows(parts, schoolId, classId, lessonId, sid) {
  return gradingResults.annualModularUnitRows(
    parts,
    schoolId,
    classId,
    lessonId,
    sid,
  );
}
function annualTechnicalRows(parts, schoolId, classId, studentId = "") {
  return gradingResults.annualTechnicalRows(
    parts,
    schoolId,
    classId,
    studentId,
  );
}
