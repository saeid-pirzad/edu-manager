"use strict";
async function run({ evaluate, cases }) {
  const result = await evaluate(`(async () => {
    closeModal();
    const school = db.schools[0];
    const classroom = school.classes[0];
    const lesson = classroom.lessons.find(item => item.gradeMode === 'kardanesh' && item.gradingPolicy?.subjectType !== 'general');
    if (!lesson?.assessmentScores) throw Error('Annual vocational fixture is required');
    state = {...state, view: 'lesson', schoolId: school.id, classId: classroom.id, lessonId: lesson.id, tab: 'grades'};
    render();
    const first = document.querySelector('#lessonGradesArea button[data-stage="assessment-1"]');
    first.click();
    for (let attempt = 0; attempt < 200; attempt++) {
      if (document.querySelector('#lessonGradesArea button[data-stage="assessment-1"][aria-pressed="true"]') && document.querySelector('#lessonGradesArea input[data-field="assessment1Practical"]')) break;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    const root = document.querySelector('#lessonGradesArea .gradebook');
    root.querySelector('[data-grade-edit-action]').click();
    const practical = root.querySelector('input[data-field="assessment1Practical"]');
    const theory = root.querySelector('input[data-field="assessment1Theory"]');
    const student = practical.dataset.student;
    practical.focus();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const controls = [...root.querySelectorAll('input,button')];
    const mutations = {disabled: 0, unrelatedRows: 0, unrelatedTargets: []};
    const observer = new MutationObserver(records => {
      for (const record of records) {
        if (record.type === 'attributes' && record.attributeName === 'disabled') mutations.disabled++;
        const row = record.target.closest?.('.assessment-student');
        if (record.type === 'childList' && row && row.querySelector('[data-grade]')?.dataset.student !== student) { mutations.unrelatedRows++; if(mutations.unrelatedTargets.length < 8) mutations.unrelatedTargets.push(record.target.outerHTML?.slice(0, 250)); }
      }
    });
    observer.observe(root, {subtree: true, childList: true, attributes: true, attributeFilter: ['disabled']});
    const enter = (input, value) => {input.value = value; input.dispatchEvent(new Event('input', {bubbles: true}));};
    const typed = [];
    enter(practical, '');
    for (const digit of '0950') { enter(practical, practical.value + digit); typed.push(practical.value); }
    const typedMask = JSON.stringify(typed) === JSON.stringify(['0', '09', '09.5', '09.50']);
    enter(practical, '2050');
    const invalidRange = practical.value === '20.50' && practical.getAttribute('aria-invalid') === 'true';
    enter(practical, '16679999999');
    enter(theory, '10009');
    const normalized = practical.value === '16.67' && theory.value === '10.00';
    practical.setSelectionRange(2, 2);
    await new Promise(resolve => setTimeout(resolve, 250));
    await EduV24.flushDrafts({strict: true});
    await EduV24.test.settle();
    const current = () => db.schools.find(s => s.id === school.id).classes.find(c => c.id === classroom.id).lessons.find(l => l.id === lesson.id);
    const grade = EduV24.assessmentResult(current(), student, 'assessment-1');
    const saved = current().assessmentScores['assessment-1'][student];
    const shown = document.querySelector('#lessonGradesArea [data-assessment-final="' + student + '"]').textContent;
    const snapshot = await EduV24.snapshotInstallation();
    const stored = snapshot.stores.records.find(r => r.workspace === EduV24.getReportContext().id && r.logical === 'class:' + classroom.id).value.lessons.find(l => l.id === lesson.id).assessmentScores['assessment-1'][student];
    enter(theory, '9.999999');
    await EduV24.flushDrafts({strict: true});
    const failed = EduV24.assessmentResult(current(), student, 'assessment-1');
    await new Promise(resolve => requestAnimationFrame(resolve));
    observer.disconnect();
    const stableControls = root === document.querySelector('#lessonGradesArea .gradebook') && controls.every(node => node.isConnected && root.contains(node));
    const stableFocus = document.activeElement === practical && practical.selectionStart === 2 && practical.selectionEnd === 2;
    return {stableControls, stableFocus, mutations, noRoundingNote: !root.querySelector('[data-assessment-rounding]'), typedMask, invalidRange, normalized, saved: saved.practical === 16.67 && saved.theory === 10, stored: stored.practical === 16.67 && stored.theory === 10, calculated: grade.final === 14.66 && grade.practical === 16.67 && grade.adjustedPractical === undefined && grade.exactFinal === undefined, shown, rejectedPass: theory.value === '9.99' && failed.passed === false};
  })()`);
  cases.push({
    id: "VOCATIONAL_INPUT_PRECISION",
    name: "Actual grade editor stores at most two decimals, shows the calculated grade and keeps a failing written grade",
    pass:
      result.stableControls &&
      result.stableFocus &&
      result.mutations.disabled === 0 &&
      result.mutations.unrelatedRows === 0 &&
      result.noRoundingNote &&
      result.typedMask &&
      result.invalidRange &&
      result.normalized &&
      result.saved &&
      result.stored &&
      result.calculated &&
      result.shown === "14.66" &&
      result.rejectedPass,
    observed: result,
  });
}
module.exports = run;
if (require.main === module)
  require("./data-integrity.cjs")
    .main({ stage: "vocational-input-precision", runExtra: run })
    .catch((error) => {
      console.error(error);
      process.exitCode = 2;
    });
