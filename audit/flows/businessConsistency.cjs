"use strict";
module.exports = async function businessConsistency() {
  const cases = [];
  const check = (id, name, pass) => cases.push({ id, name, pass: !!pass });
  const origin = EduV24.getReportContext().id;
  try {
    closeModal();
    const sourceSchool = structuredClone(db.schools[0]);
    await EduV24.openAcademicYear();
    document.getElementById("academicYearValue").value = "1415-1416";
    document.getElementById("academicYearCopy").checked = false;
    document.getElementById("academicYearCreate").requestSubmit();
    for (let i = 0; i < 200; i++) {
      if (
        EduV24.getReportContext().year === "1415-1416" &&
        EduV24.getReportContext().ready
      )
        break;
      await new Promise((r) => setTimeout(r, 25));
    }
    db.schools = [sourceSchool];
    const isolated = EduV24.getReportContext().id;
    const school = db.schools[0],
      classroom = school.classes[0];
    db.schools = [school];
    school.classes = [classroom];
    classroom.lessons = [];
    classroom.students = classroom.students.slice(0, 1);
    classroom.archivedStudents = [];
    db.sessions = [];
    db.masterSchedule = {};
    await saveDB({ action: "isolated business consistency fixture" });
    goSchool(school.id);
    goClass(classroom.id);
    await EduV24.course.open("", {
      id: uid(),
      name: "آزمون یکپارچگی ضرایب",
      teacher: "",
      periodsPerWeek: 2,
      gradeMode: "kardanesh",
      poudmans: [],
      kardaneshScores: {},
      gradingPolicy: {
        ...EduPolicy.defaults("dual", "1415-1416"),
        dualConfigurable: true,
        practicalWeight: 60,
        passMin: 12,
      },
    });
    await EduV24.course.save();
    const lesson = classroom.lessons[0],
      student = classroom.students[0];
    const belowTheoryMinimum = EduPolicy.dual(lesson.gradingPolicy, 20, 0);
    check(
      "BIZ00-THEORY-MINIMUM",
      "custom 60/40 weights and pass threshold never bypass the written minimum of 10",
      belowTheoryMinimum.final === 12 && belowTheoryMinimum.passed === false,
    );
    goLesson(lesson.id);
    setTab("grades");
    document.querySelector("#app [data-grade-edit-action]").click();
    for (const stage of [1, 2, 3, 4]) {
      document
        .querySelector(
          '#app [data-workspace-action="assessment-stage"][data-stage="assessment-' +
            stage +
            '"]',
        )
        .click();
      const field = "assessment" + stage + "Practical";
      for (
        let attempt = 0;
        attempt < 100 &&
        !document.querySelector('#app [data-field="' + field + '"]');
        attempt++
      )
        await new Promise((resolve) => setTimeout(resolve, 10));
      for (const [component, value] of [
        [field, "10"],
        ["assessment" + stage + "Theory", "15"],
      ]) {
        const input = document.querySelector(
          '#app [data-grade][data-student="' +
            student.id +
            '"][data-field="' +
            component +
            '"]',
        );
        input.value = value;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        await EduV24.flushDrafts({ strict: true });
      }
    }
    check(
      "BIZ01",
      "configured 60/40 grades of practical 10 and theory 15 produce exact 12 and pass at 12",
      EduV24.assessmentResult(lesson, student.id, "assessment-4").final ===
        12 &&
        EduV24.assessmentResult(lesson, student.id, "assessment-4").passed ===
          true &&
        document.querySelector("[data-assessment-final]").textContent ===
          "12.00",
    );
    await EduV24.finalizePeriod();
    check(
      "BIZ02",
      "complete new course finalizes without a removed confirmation checkbox",
      EduV24.getReportContext().closed &&
        lesson.gradingPolicy.confirmed === false,
    );
    const backup = await EduV24.snapshotInstallation();
    EduV24.validateFullBackup(backup);
    check(
      "BIZ03",
      "custom-policy frozen report survives full-backup validation",
      backup.stores.reports.some(
        (row) =>
          row.workspace === isolated &&
          row.gradeAggregation === "none" &&
          row.classes[0].students[0].lessons[0].final === null &&
          row.classes[0].students[0].lessons[0].assessments.stages.every(
            (stage) => stage.final === 12 && stage.passed === true,
          ),
      ),
    );
    EduV24.previewFullBackup(backup);
    document.getElementById("fullRestoreConfirmed").checked = true;
    await EduV24.restoreFullBackup();
    const exported = await EduV24.snapshotInstallation();
    const report = exported.stores.reports.find(
      (row) => row.workspace === exported.activeWorkspace,
    );
    await EduV24.showFrozenReport(report.id);
    const frozenRows = [
      ...document.querySelectorAll("#modalBody .frozen-report tbody tr"),
    ];
    check(
      "BIZ04",
      "restore and historical report preserve custom grades, thresholds and closed state",
      EduV24.getReportContext().closed &&
        report.classes[0].students[0].lessons[0].assessments.stages.every(
          (stage) => stage.threshold === 12,
        ) &&
        frozenRows.length === 4 &&
        frozenRows.every(
          (row) =>
            Number(row.cells[4].textContent.trim()) === 12 &&
            row.cells[5].textContent.trim() === "قبول",
        ),
    );
  } catch (error) {
    cases.push({
      id: "BIZ99",
      name: "custom grading lifecycle completes",
      pass: false,
      error: error.stack || String(error),
    });
  } finally {
    closeModal();
    await EduV24.test.switchLegacyPeriod(origin);
    closeModal();
  }
  return cases;
};
