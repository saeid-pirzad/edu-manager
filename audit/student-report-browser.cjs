"use strict";

const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const {
  settleThemePaint,
  isVisibleThemeElement,
  inspectTheme,
} = require("./theme-browser.cjs");

// Shared by the parent-performance and annual-pagination audits. This drives
// the actual student route; domain-only parent compatibility is tested elsewhere.
async function showStudentReport({
  schoolId,
  classId,
  studentId,
  from = "",
  to = "",
}) {
  closeModal();
  goReports();
  setReportTab("karnameh");
  karnamehFilter = { schoolId, classId, studentId };
  render();
  await renderKarnamehTabReports();
  const wait = async (ready) => {
    for (let attempt = 0; attempt < 240; attempt++) {
      const model = EduStudentReports.getLast();
      if (
        model?.student?.id === studentId &&
        model.class?.id === classId &&
        (!schoolId || model.school?.id === schoolId) &&
        ready(model)
      )
        return model;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw Error(
      document.getElementById("studentReportError")?.textContent ||
        "Student report did not settle for " + studentId,
    );
  };
  await wait(() => true);
  if (from || to) {
    await EduStudentReports.setRange("from", from);
    await EduStudentReports.setRange("to", to);
    await EduStudentReports.setRange("mode", "custom");
  } else await EduStudentReports.setRange("mode", "year");
  return wait(
    (model) => (!from && !to) || (model.start === from && model.end === to),
  );
}

async function prepareStudentFixture() {
  const file = await EduV24.snapshotInstallation(),
    ids = globalThis.__reportSurfaceIds,
    selected = ids.a + "_student_1",
    archived = ids.a + "_archived",
    names = {};
  const writeGrade = (lesson, id, raw) => {
    for (const [index, slot] of [
      "assessment-1",
      "assessment-2",
      "assessment-3",
      "assessment-4",
    ].entries()) {
      lesson.assessmentScores[slot][id] = {
        practical: index % 2 ? raw.practical : raw.midtermPractical,
        theory: index % 2 ? raw.theory : raw.midtermTheory,
      };
    }
  };
  for (const record of file.stores.records) {
    if (!record.logical.startsWith("class:")) continue;
    const classroom = record.value;
    for (const pupil of classroom.students) {
      pupil.name =
        pupil.id === selected ? "SELECTED_STUDENT" : "PRIVATE_" + pupil.id;
      names[pupil.id] = pupil.name;
    }
    if (classroom.id === ids.b) {
      classroom.students.push({
        id: selected,
        name: "PRIVATE_DUPLICATE_ID_OTHER_CLASS",
        code: "099",
      });
      writeGrade(classroom.lessons[0], selected, {
        practical: 1,
        theory: 2,
        midtermPractical: 3,
        midtermTheory: 4,
      });
    }
    if (classroom.id === ids.a) {
      classroom.archivedStudents.push({
        id: archived,
        name: "ARCHIVED_SELECTED",
        code: "088",
      });
      writeGrade(classroom.lessons[0], archived, {
        practical: 18,
        theory: 14,
        midtermPractical: 16,
        midtermTheory: 13,
      });
    }
    if (classroom.id === ids.a) {
      const pupils = [...classroom.students, ...classroom.archivedStudents],
        scores = Object.fromEntries(
          pupils.map((pupil) => [pupil.id, { m: 4, c: 3 }]),
        ),
        common = {
          teacher: "دبیر مصنوعی آزمون",
          gradeMode: "standard",
        };
      classroom.lessons.push(
        {
          ...common,
          id: ids.a + "_general",
          name: "ریاضی عمومی آزمایشی",
          gradeMode: "kardanesh",
          gradingPolicy: {
            ...EduPolicy.defaults("dual", "1405-1406"),
            subjectType: "general",
            confirmed: true,
            code: "SURFACE-GENERAL",
          },
          poudmans: [],
          assessmentScores: Object.fromEntries(
            [
              "assessment-1",
              "assessment-2",
              "assessment-3",
              "assessment-4",
            ].map((slot, index) => [
              slot,
              Object.fromEntries(
                pupils.map((pupil) => [
                  pupil.id,
                  { theory: index === 1 ? 0 : index === 3 ? 18 : 14 },
                ]),
              ),
            ]),
          ),
        },
        {
          ...common,
          id: ids.a + "_modular",
          name: "توسعهٔ نرم‌افزار پودمانی آزمایشی",
          kardaneshScores: {},
          gradingPolicy: {
            ...EduPolicy.defaults("modular", "1405-1406"),
            confirmed: true,
            code: "SURFACE-MODULE",
          },
          poudmans: [0, 1].map((moduleIndex) => ({
            id: ids.a + "_modular_pod_" + moduleIndex,
            name: "پودمان " + (moduleIndex + 1),
            podScores: structuredClone(scores),
            units: [
              {
                id: ids.a + "_modular_unit_" + moduleIndex,
                name: "واحد آموزشی",
                unitScores: {},
              },
            ],
          })),
        },
        {
          ...common,
          id: ids.a + "_workunits",
          name: "ارزشیابی مستقل واحدهای کار شبکه آزمایشی",
          kardaneshScores: {},
          gradingPolicy: {
            ...EduPolicy.defaults("modular", "1405-1406"),
            version: 2,
            modularScope: "unit",
            unitCount: 2,
            confirmed: true,
            code: "SURFACE-WORKUNIT",
          },
          poudmans: [0, 1, 2].map((moduleIndex) => ({
            id: ids.a + "_work_pod_" + moduleIndex,
            name: "پودمان کار " + (moduleIndex + 1),
            podScores: {},
            units: [0, 1].map((unitIndex) => ({
              id: ids.a + "_work_unit_" + moduleIndex + "_" + unitIndex,
              name: "واحد کار " + (unitIndex + 1),
              unitScores: {},
              competencyScores: structuredClone(scores),
            })),
          })),
        },
      );
    }
  }
  for (const record of file.stores.records) {
    if (!record.logical.startsWith("session:")) continue;
    const session = record.value;
    for (const pupil of session.roster) pupil.name = names[pupil.id];
    for (const score of session.scores)
      if (score.studentId !== selected) score.note = "PRIVATE_SCORE_NOTE";
    if (session.classId === ids.b) {
      session.roster.push({
        id: selected,
        name: "PRIVATE_DUPLICATE_ID_OTHER_CLASS",
        code: "099",
      });
      session.attendance[selected] = "absent";
      session.scores.push({
        studentId: selected,
        type: "classGrade",
        value: 1,
        note: "PRIVATE_OTHER_CLASS_SCORE",
      });
    }
    if (session.date === "2026-11-01" && session.classId === ids.a) {
      session.roster.push({
        id: archived,
        name: "ARCHIVED_SELECTED",
        code: "088",
      });
      session.attendance[archived] = "absent";
      session.scores.push({
        studentId: archived,
        type: "activity",
        value: 5,
        note: "ARCHIVED_ONLY_FIRST_TERM",
      });
    }
  }
  closeModal();
  EduV24.previewFullBackup(file);
  document.getElementById("fullRestoreConfirmed").checked = true;
  await EduV24.restoreFullBackup();
  await EduV24.test.settle();
  globalThis.__studentReportAudit = {
    selected,
    archived,
    lessonIds: [
      ids.a + "_lesson",
      ids.a + "_general",
      ids.a + "_modular",
      ids.a + "_workunits",
    ],
    pupilIds: [selected, ids.a + "_student_2", ids.a + "_student_3", archived],
  };
}

function inspectStudent() {
  const doc = document.querySelector(
      "#karnamehTabOutput .student-report-document",
    ),
    model = EduStudentReports.getLast(),
    sheets = [...(doc?.querySelectorAll(".karnameh-student-sheet") || [])],
    pager = document.querySelector(".student-report-pagination"),
    buttons = [...(pager?.querySelectorAll("button") || [])],
    box = doc?.getBoundingClientRect();
  return {
    route: EduV24.getStudentReportSelection(),
    student: model?.student?.id,
    parent:
      model?.audience === "parent" &&
      model?.mode === "annual" &&
      model?.detailLevel === "full",
    terms: model?.gradePeriods?.map((row) => row.id),
    sessions: model?.sessions?.length,
    onlySelected:
      !!model &&
      model.school.id === globalThis.__reportSurfaceIds.school &&
      model.class.id === globalThis.__reportSurfaceIds.a &&
      model.sessions.every(
        (session) =>
          session.classId === model.class.id &&
          session.participants.every(
            (pupil) => pupil.studentId === model.student.id,
          ) &&
          session.marks.every((mark) => mark.studentId === model.student.id),
      ),
    privateText:
      /PRIVATE_SCORE_NOTE|PRIVATE_OTHER_CLASS_SCORE|PRIVATE_DUPLICATE_ID_OTHER_CLASS/.test(
        doc?.textContent || "",
      ),
    sheetIds: sheets.map((sheet) => sheet.dataset.studentId),
    profile: !!doc?.querySelector(".report-parent-performance"),
    nativeSections:
      !!doc?.querySelector(
        'details[data-student-section="attendance"]:not([open]) > summary',
      ) &&
      !!doc?.querySelector(
        'details[data-student-section="performance"]:not([open]) > summary',
      ),
    closed:
      !!doc?.querySelector("details.periodic-karnameh:not([open])") &&
      !!doc?.querySelector(
        'details[data-student-section="attendance"]:not([open])',
      ) &&
      !doc?.querySelector(".report-session-disclosure,.periodic-session"),
    exportKinds: [
      ...(doc?.querySelectorAll("[data-student-report-output]") || []),
    ].map((button) => button.dataset.studentReportOutput),
    next:
      buttons.find((button) => button.dataset.studentReportNav === "next")
        ?.disabled === false,
    pagerStatus: !!pager?.querySelector('[role="status"][aria-live="polite"]'),
    fits:
      !!box &&
      box.left >= -1 &&
      box.right <= innerWidth + 1 &&
      document.documentElement.scrollWidth <= innerWidth + 1 &&
      [
        pager,
        ...buttons,
        ...document.querySelectorAll(
          "#karnamehSchool,#karnamehClass,#karnamehStudent",
        ),
      ].every(
        (node) =>
          !!node &&
          node.getBoundingClientRect().height >= 44 &&
          node.scrollWidth <= node.clientWidth + 1,
      ),
  };
}

async function freshPrint() {
  try {
    globalThis.__EDU_PRINT_TEST__ = true;
    const printed = await EduStudentReports.output("print"),
      root = document.getElementById("printRoot");
    return {
      printed,
      freshEvidence: !!root?.textContent.includes("SELECTED_STUDENT"),
      private: !/PRIVATE_/.test(root?.textContent || ""),
      onePupil:
        root?.querySelectorAll(".karnameh-student-sheet").length === 1 &&
        root.querySelector(".karnameh-student-sheet").dataset.studentId ===
          globalThis.__studentReportAudit.selected,
      expanded:
        !!root?.querySelector(
          '.periodic-karnameh[data-print-expanded="true"]',
        ) && !root.querySelector("details.periodic-karnameh"),
    };
  } finally {
    delete globalThis.__EDU_PRINT_TEST__;
  }
}
async function run(env) {
  const { cdp, evaluate, cases, delay } = env,
    directory = fs.mkdtempSync(path.join(os.tmpdir(), "edu-student-report-")),
    page = (fn, value = null) =>
      evaluate("(" + fn.toString() + ")(" + JSON.stringify(value) + ")"),
    paint = () => evaluate("(" + settleThemePaint.toString() + ")()"),
    check = (id, name, pass, observed) => {
      cases.push({ id: "STUDENT_REPORT_" + id, name, pass: !!pass, observed });
      if (!pass) throw Error(name + ": " + JSON.stringify(observed));
    },
    enter = async () => {
      for (const type of ["keyDown", "keyUp"])
        await cdp("Input.dispatchKeyEvent", {
          type,
          key: "Enter",
          code: "Enter",
          windowsVirtualKeyCode: 13,
          nativeVirtualKeyCode: 13,
          ...(type === "keyDown" ? { text: "\r", unmodifiedText: "\r" } : {}),
        });
      await paint();
    };
  const click = async (selector) => {
    const point = await evaluate(
      `(()=>{const node=document.querySelector(${JSON.stringify(selector)});if(!node||node.disabled)throw Error('Missing enabled control');const box=node.getBoundingClientRect();return {x:box.left+box.width/2,y:box.top+box.height/2}})()`,
    );
    await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
    await cdp("Input.dispatchMouseEvent", {
      type: "mousePressed",
      button: "left",
      clickCount: 1,
      ...point,
    });
    await cdp("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button: "left",
      clickCount: 1,
      ...point,
    });
    await paint();
  };
  await require("./browser-ready.cjs")(env);
  await cdp("Browser.setDownloadBehavior", {
    behavior: "allow",
    downloadPath: directory,
  });
  try {
    await evaluate(
      "(" + require("./report-surface-layout.cjs").setup.toString() + ")()",
    );
    await page(prepareStudentFixture);
    const selection = await evaluate(
        "({schoolId:__reportSurfaceIds.school,classId:__reportSurfaceIds.a,studentId:__studentReportAudit.selected})",
      ),
      before = await evaluate(
        "EduV24.snapshotInstallation().then(file=>JSON.stringify([file.activeWorkspace,file.stores]))",
      );
    for (const width of [320, 390, 768, 1280]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height: 1100,
        deviceScaleFactor: 1,
        mobile: false,
      });
      const model = await page(showStudentReport, selection);
      await paint();
      const yearGrades = JSON.stringify([
        model.annualGrades,
        model.technicalGrades,
      ]);
      const initial = await page(inspectStudent);
      check(
        "WHOLE_YEAR_" + width,
        "The student route defaults to a private whole-year report at " + width,
        initial.parent &&
          initial.student === selection.studentId &&
          initial.route.reportTab === "karnameh" &&
          initial.terms.length === 1 &&
          initial.sessions === 2 &&
          initial.onlySelected &&
          !initial.privateText &&
          initial.sheetIds.length === 1 &&
          initial.sheetIds[0] === selection.studentId &&
          initial.profile &&
          initial.nativeSections &&
          initial.closed &&
          initial.next &&
          initial.pagerStatus &&
          initial.fits &&
          ["print", "xlsx", "xlsx-share"].every((kind) =>
            initial.exportKinds.includes(kind),
          ),
        initial,
      );
      check(
        "YEAR_RANGE_" + width,
        "Whole-year bounds cover both terms",
        model.start < "2026-11-01" && model.end > "2026-11-02",
        { start: model.start, end: model.end },
      );
      await evaluate(
        "document.querySelector('[data-student-report-nav=next]').focus()",
      );
      await enter();
      const next = await page(async () => {
        for (let attempt = 0; attempt < 200; attempt++) {
          const current = EduStudentReports.getLast();
          if (
            current?.student?.id ===
            globalThis.__reportSurfaceIds.a + "_student_2"
          )
            return current.student.id;
          await new Promise((resolve) => setTimeout(resolve, 25));
        }
        return null;
      });
      check(
        "KEYBOARD_NEXT_" + width,
        "Keyboard next changes the selected pupil and its report",
        next === selection.classId + "_student_2",
        next,
      );
      await evaluate(
        "document.querySelector('[data-student-report-nav=previous]').focus()",
      );
      await enter();
      const returned = await page(async () => {
        for (let attempt = 0; attempt < 200; attempt++) {
          const current = EduStudentReports.getLast();
          if (current?.student?.id === globalThis.__studentReportAudit.selected)
            return current.student.id;
          await new Promise((resolve) => setTimeout(resolve, 25));
        }
        return null;
      });
      check(
        "PREVIOUS_" + width,
        "Previous selection returns to the original pupil",
        returned === selection.studentId,
        returned,
      );
      await evaluate(
        "document.querySelector('details.periodic-karnameh > summary').scrollIntoView({block:'center'});document.querySelector('details.periodic-karnameh > summary').focus()",
      );
      await enter();
      const opened = await evaluate(
        "document.querySelector('details.periodic-karnameh').open",
      );
      check(
        "KEYBOARD_DISCLOSURE_" + width,
        "Native Enter opens the selected pupil grade disclosure",
        opened,
      );
      const shot = await cdp("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(
        path.join(directory, "student-" + width + ".png"),
        Buffer.from(shot.data, "base64"),
      );
      const monthNavigation = await page(() => {
        const section = document.querySelector(
          '[data-student-section="attendance"]',
        );
        section.open = true;
        const buttons = [
          ...section.querySelectorAll("[data-attendance-range-choice]"),
        ];
        const previous = buttons.find(
          (button) => button.getAttribute("aria-pressed") === "true",
        );
        const switches = buttons.every((button) => {
          button.click();
          return (
            button.getAttribute("aria-pressed") === "true" &&
            buttons.filter(
              (item) => item.getAttribute("aria-pressed") === "true",
            ).length === 1 &&
            [...section.querySelectorAll("[data-attendance-range]")].every(
              (body) =>
                body.dataset.rangeVisible ===
                String(
                  body.dataset.attendanceRange ===
                    button.dataset.attendanceRangeChoice,
                ),
            )
          );
        });
        previous?.click();
        const fits = buttons.every((button) => {
          const rect = button.getBoundingClientRect();
          const title = button.querySelector("strong").getBoundingClientRect();
          const subtitle = button
            .querySelector("small")
            .getBoundingClientRect();
          return (
            rect.left >= 0 &&
            rect.right <= innerWidth &&
            button.scrollWidth <= button.clientWidth + 1 &&
            rect.height >= 40 &&
            subtitle.top >= title.bottom
          );
        });
        section
          .querySelector(".student-attendance-ranges")
          .scrollIntoView({ block: "center" });
        return { switches, fits, count: buttons.length };
      });
      check(
        "ATTENDANCE_RANGE_CHOICES_" + width,
        "Attendance range choices fit and filter only the selected range at " +
          width,
        monthNavigation.count >= 2 &&
          monthNavigation.switches &&
          monthNavigation.fits,
        monthNavigation,
      );
      const monthShot = await cdp("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(
        path.join(directory, "attendance-months-" + width + ".png"),
        Buffer.from(monthShot.data, "base64"),
      );
      const custom = await page(async () => {
        for (const [key, value] of [
          ["mode", "custom"],
          ["from", "2026-11-02"],
          ["to", "2026-11-02"],
        ]) {
          const input = document.querySelector(
            '[data-student-report-range="' + key + '"]',
          );
          if (!input || input.disabled)
            throw Error("Student date-range control is not available: " + key);
          input.value = value;
          input.dispatchEvent(new Event("change", { bubbles: true }));
          let settled = false;
          for (let attempt = 0; attempt < 200; attempt++) {
            if (
              EduStudentReports.getLast()?.studentReportRange[key] === value
            ) {
              settled = true;
              break;
            }
            await new Promise((resolve) => setTimeout(resolve, 25));
          }
          if (!settled)
            throw Error("Student date-range control did not settle: " + key);
        }
        document
          .querySelector(".student-report-range")
          .scrollIntoView({ block: "center" });
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        );
        const inputs = [
          ...document.querySelectorAll("[data-student-report-range]"),
        ].map((source) => ({
          source,
          input: source.type === "date" ? source.nextElementSibling : source,
        }));
        const pickerWiring = inputs.every(
          ({ source, input }) =>
            source.type !== "date" ||
            (source.dataset.shamsiApplied === "1" &&
              input?.dataset.gregorianTarget === "true" &&
              input.readOnly &&
              !input.disabled &&
              input.getAttribute("aria-haspopup") === "dialog" &&
              input.getAttribute("aria-controls") === "calPopup" &&
              input.getAttribute("aria-label")?.trim() &&
              input.value.replace(/[۰-۹]/g, (digit) =>
                "۰۱۲۳۴۵۶۷۸۹".indexOf(digit),
              ) === "1405/08/11" &&
              source.labels.length === 0 &&
              input.labels.length > 0),
        );
        const fits =
          pickerWiring &&
          document.documentElement.scrollWidth <= innerWidth + 1 &&
          inputs.every(({ input }) => {
            const box = input.getBoundingClientRect();
            return (
              box.height >= 44 &&
              box.left >= -1 &&
              box.right <= innerWidth + 1 &&
              input.scrollWidth <= input.clientWidth + 1
            );
          });
        return {
          model: EduStudentReports.getLast(),
          fits,
          pickerWiring,
          inputs: inputs.map(({ source, input }) => {
            const box = input.getBoundingClientRect();
            return {
              id: input.id,
              source: source.id,
              width: box.width,
              height: box.height,
              left: box.left,
              right: box.right,
              scroll: input.scrollWidth,
              client: input.clientWidth,
              font: getComputedStyle(input).fontSize,
            };
          }),
        };
      });
      await evaluate(
        "document.querySelector('.student-report-range').scrollIntoView({block:'center'})",
      );
      const rangeShot = await cdp("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(
        path.join(directory, "range-" + width + ".png"),
        Buffer.from(rangeShot.data, "base64"),
      );
      check(
        "CUSTOM_RANGE_" + width,
        "An optional date range filters evidence without changing pupil or annual grades",
        custom.fits &&
          custom.model.sessions.length === 1 &&
          custom.model.sessions[0].date === "2026-11-02" &&
          custom.model.student.id === selection.studentId &&
          custom.model.gradePeriods.length === 1 &&
          custom.model.annualGrades.length > 0 &&
          JSON.stringify([
            custom.model.annualGrades,
            custom.model.technicalGrades,
          ]) === yearGrades,
        {
          sessions: custom.model.sessions.length,
          student: custom.model.student,
          terms: custom.model.gradePeriods,
          fits: custom.fits,
          inputs: custom.inputs,
          pickerWiring: custom.pickerWiring,
        },
      );
      if (width === 320) {
        await click("#studentReportFrom-shamsi");
        await click(
          '#calPopup [data-calendar-action="select"][data-calendar-day="10"]',
        );
        const calendarRange = await page(async () => {
          for (let attempt = 0; attempt < 200; attempt++) {
            const model = EduStudentReports.getLast();
            if (model?.start === "2026-11-01") return model;
            await new Promise((resolve) => setTimeout(resolve, 25));
          }
          return null;
        });
        check(
          "NATIVE_CALENDAR_RANGE",
          "A native date-picker click updates the selected pupil evidence range",
          calendarRange?.sessions.length === 2 &&
            calendarRange.student.id === selection.studentId &&
            JSON.stringify([
              calendarRange.annualGrades,
              calendarRange.technicalGrades,
            ]) === yearGrades,
          {
            start: calendarRange?.start,
            sessions: calendarRange?.sessions.length,
          },
        );
      }
    }
    await page(showStudentReport, selection);
    const printed = await page(freshPrint);
    check(
      "FRESH_PRINT",
      "The actual print action rebuilds fresh other-term evidence and expands only the selected pupil",
      Object.values(printed).every(Boolean),
      printed,
    );
    const pdf = await cdp("Page.printToPDF", {
        printBackground: true,
        preferCSSPageSize: true,
        displayHeaderFooter: false,
      }),
      bytes = Buffer.from(pdf.data, "base64");
    fs.writeFileSync(path.join(directory, "student-whole-year.pdf"), bytes);
    check(
      "PDF",
      "The comprehensive pupil report produces a native PDF",
      bytes.subarray(0, 5).toString() === "%PDF-" && bytes.length > 5000,
      { bytes: bytes.length },
    );
    await evaluate(
      "document.getElementById('printRoot')?.remove();document.getElementById('printPageStyle')?.remove()",
    );
    await page(showStudentReport, selection);
    await evaluate(
      "document.querySelector('[data-student-report-output=xlsx]').click()",
    );
    let filename;
    for (let attempt = 0; attempt < 100; attempt++) {
      filename = fs
        .readdirSync(directory)
        .find((name) => name.endsWith(".xlsx"));
      if (filename) break;
      await delay(100);
    }
    const workbook =
        filename &&
        require("./xlsx-reader.cjs")(path.join(directory, filename)),
      workbookText = JSON.stringify(workbook);
    check(
      "XLSX_PRIVACY",
      "The actual Excel download contains the selected pupil across both terms without peer data",
      !!workbook &&
        workbookText.includes("SELECTED_STUDENT") &&
        !/PRIVATE_/.test(workbookText) &&
        workbook.sheets.length >= 3,
      { filename, sheets: workbook?.sheets.map((sheet) => sheet.name) },
    );
    const archived = await page(showStudentReport, {
      ...selection,
      studentId: selection.classId + "_archived",
    });
    check(
      "ARCHIVED_FIRST_TERM",
      "A pupil archived only in the first term remains selectable with isolated historical evidence",
      archived.student.id === selection.classId + "_archived" &&
        archived.sessions.length === 1 &&
        archived.sessions[0].sourcePeriodId ===
          (await evaluate("EduV24.getReportContext().id")) &&
        archived.parentPerformance.lessons.some((lesson) =>
          lesson.records.some(
            (record) => record.note === "ARCHIVED_ONLY_FIRST_TERM",
          ),
        ) &&
        (await evaluate(
          "!!document.querySelector('#karnamehStudent option[value=\"'+__studentReportAudit.archived+'\"]')",
        )),
      { student: archived.student, sessions: archived.sessions.length },
    );
    await page(showStudentReport, selection);
    const crossed = await page(async () => {
      const old = document.querySelector(".student-report-document"),
        selected = EduStudentReports.getLast().student.id;
      document.querySelector('[data-legacy-click-arg2="daily"]').click();
      const cleared = EduStudentReports.getLast() === null && !old.isConnected;
      EduPeriodicReports.selectScope(
        globalThis.__reportSurfaceIds.school,
        globalThis.__reportSurfaceIds.a,
      );
      EduPeriodicReports.set("date", "2026-11-02");
      EduPeriodicReports.set("audience", "parent");
      const daily = await EduPeriodicReports.generate();
      return {
        cleared,
        management: daily?.audience === "management" && !daily.student,
        noParentSelector: !document.querySelector(
          "#periodicAudience,#periodicStudent",
        ),
        selected,
      };
    });
    check(
      "MANAGEMENT_BOUNDARY",
      "Crossing to management reports clears student output and cannot enable the old parent audience UI",
      crossed.cleared && crossed.management && crossed.noParentSelector,
      crossed,
    );
    const classReport = await page(async () => {
      setReportTab("class-karnameh");
      for (let attempt = 0; attempt < 160; attempt++) {
        if (document.querySelector("#karnamehTabOutput .karnameh-class-lesson"))
          break;
        await new Promise((resolve) => setTimeout(resolve, 30));
      }
      const report = document.querySelector(
        "#karnamehTabOutput .karnameh-year-document",
      );
      const lessons = [
          ...(report?.querySelectorAll(".karnameh-class-lesson") || []),
        ],
        lessonFilter = document.getElementById("karnamehLesson"),
        expectedNames = [
          "SELECTED_STUDENT",
          "PRIVATE_" + globalThis.__reportSurfaceIds.a + "_student_2",
          "PRIVATE_" + globalThis.__reportSurfaceIds.a + "_student_3",
          "ARCHIVED_SELECTED",
        ];
      return {
        ready:
          lessons.length > 0 &&
          lessons.every((lesson) =>
            expectedNames.every((name) => lesson.textContent.includes(name)),
          ),
        rows: report?.querySelectorAll("tbody > tr").length,
        registrationOrder:
          JSON.stringify(
            lessons.map((lesson) => lesson.dataset.classLessonId),
          ) === JSON.stringify(globalThis.__studentReportAudit.lessonIds),
        archived: lessons.every((lesson) =>
          lesson.textContent.includes("ARCHIVED_SELECTED"),
        ),
        lessonFilter:
          lessonFilter?.value === "" &&
          [...lessonFilter.options].some(
            (option) =>
              option.value === "" && option.textContent.includes("همه"),
          ) &&
          lessons.every((lesson) =>
            [...lessonFilter.options].some(
              (option) => option.value === lesson.dataset.classLessonId,
            ),
          ),
        noForeignClass: !report?.textContent.includes(
          "PRIVATE_DUPLICATE_ID_OTHER_CLASS",
        ),
        noIndividualControls: !document.querySelector(
          "#karnamehStudent,.student-report-range-controls,.student-report-pagination,.karnameh-class-sheets .periodic-karnameh-pagination,.karnameh-class-sheets .karnameh-student-sheet,.karnameh-class-sheets [data-workspace-action=karnameh-student]",
        ),
        onlyClassPrint:
          report?.querySelectorAll('[data-workspace-action="print"]').length ===
          1,
        export: !!document.querySelector(
          '[data-workspace-action="karnameh-excel"]:not(:disabled)',
        ),
        order: [
          ...document.querySelectorAll(".report-navigation > button"),
        ].map((button) => button.dataset.legacyClickArg2),
      };
    });
    check(
      "CLASS_REPORT_ROUTE",
      "Class report groups every annual pupil by lesson with an all-lessons filter and no individual pagination or exports",
      classReport.ready &&
        classReport.rows > 0 &&
        classReport.registrationOrder &&
        classReport.archived &&
        classReport.lessonFilter &&
        classReport.noForeignClass &&
        classReport.noIndividualControls &&
        classReport.onlyClassPrint &&
        classReport.export &&
        classReport.order.join(",") ===
          "teaching,karnameh,class-karnameh,daily,weekly,monthly",
      classReport,
    );
    for (const width of [320, 390, 700, 768, 1280]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await paint();
      const layout = await page(() => ({
        exportsTogether: (() => {
          const buttons = [
            ...document.querySelectorAll(".karnameh-class-exports > button"),
          ];
          const boxes = buttons.map((button) => button.getBoundingClientRect());
          return (
            buttons.length === 2 &&
            Math.abs(boxes[0].top - boxes[1].top) < 1 &&
            Math.abs(boxes[0].height - boxes[1].height) < 1 &&
            buttons.every(
              (button) => button.scrollWidth <= button.clientWidth + 1,
            )
          );
        })(),
        fits: document.documentElement.scrollWidth <= innerWidth + 1,
        compactMatrixFits:
          innerWidth > 1024 ||
          [
            ...document.querySelectorAll(
              ".karnameh-class-lesson .karnameh-sheet-scroll",
            ),
          ].every((scroll) => {
            const frame = scroll.getBoundingClientRect();
            return (
              scroll.scrollWidth <= scroll.clientWidth + 1 &&
              [...scroll.querySelectorAll("th,td")]
                .filter((cell) => getComputedStyle(cell).display !== "none")
                .every((cell) => {
                  const box = cell.getBoundingClientRect();
                  return (
                    box.width > 0 &&
                    box.left >= frame.left - 1 &&
                    box.right <= frame.right + 1 &&
                    cell.scrollWidth <= cell.clientWidth + 1
                  );
                })
            );
          }),
        desktopScrollOnlyWhenNecessary:
          innerWidth <= 1024 ||
          [
            ...document.querySelectorAll(
              ".karnameh-class-lesson .karnameh-sheet-scroll",
            ),
          ].every((scroll) => {
            const table = scroll.querySelector("table"),
              scoreColumns = [...table.tHead.rows[0].cells]
                .slice(1)
                .reduce((sum, cell) => sum + cell.colSpan, 0),
              minimumReadableWidth = 145 + scoreColumns * 58;
            return (
              minimumReadableWidth > scroll.clientWidth + 1 ||
              scroll.scrollWidth <= scroll.clientWidth + 1
            );
          }),
        controls: [
          ...document.querySelectorAll(".class-karnameh-controls select"),
        ].every(
          (node) =>
            node.clientWidth > 0 && node.scrollWidth <= node.clientWidth + 1,
        ),
        tabs: [
          ...document.querySelectorAll(".report-navigation > button"),
        ].every((node) => node.scrollWidth <= node.clientWidth + 1),
      }));
      check(
        "CLASS_REPORT_LAYOUT_" + width,
        "Class report and main navigation fit at " + width,
        Object.values(layout).every(Boolean),
        layout,
      );
      const headerContrast = await evaluate(
        "(" +
          inspectTheme.toString() +
          ")((element)=>!!element.closest('.karnameh-class-lesson thead')&&(" +
          isVisibleThemeElement.toString() +
          ")(element))",
      );
      check(
        "CLASS_REPORT_HEADER_CONTRAST_" + width,
        "Every visible class grade header remains readable at " + width,
        headerContrast.sampled > 0 &&
          !headerContrast.failed.length &&
          !headerContrast.unsupported.length,
        {
          sampled: headerContrast.sampled,
          failed: headerContrast.failed,
          unsupported: headerContrast.unsupported,
        },
      );
      await evaluate("scrollTo(0,0)");
      const image = await cdp("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(
        path.join(directory, "class-report-" + width + ".png"),
        Buffer.from(image.data, "base64"),
      );
      await evaluate(
        "document.querySelector('.karnameh-class-sheets .karnameh-class-lesson').scrollIntoView({block:'start'});window.scrollBy(0,-90)",
      );
      const gradesImage = await cdp("Page.captureScreenshot", {
        format: "png",
      });
      fs.writeFileSync(
        path.join(directory, "class-grades-" + width + ".png"),
        Buffer.from(gradesImage.data, "base64"),
      );
    }
    await cdp("Emulation.setDeviceMetricsOverride", {
      width: 320,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await paint();
    const allClassPrint = await page(async () => {
      globalThis.__EDU_PRINT_TEST__ = true;
      try {
        const source = document.querySelector(".karnameh-class-sheets"),
          evidence = (root) =>
            [...root.querySelectorAll(".karnameh-class-lesson")].flatMap(
              (lesson) =>
                [...lesson.querySelectorAll("tbody tr")].flatMap((row) =>
                  [...row.querySelectorAll("td")].map((cell) => [
                    JSON.stringify([
                      lesson.dataset.classLessonId,
                      row.dataset.classStudentId,
                      cell.dataset.karnamehGroup,
                      cell.dataset.karnamehField,
                    ]),
                    cell.textContent.replace(/\s+/g, " ").trim(),
                  ]),
                ),
            ),
          expected = new Map(evidence(source)),
          expectedLessons = globalThis.__studentReportAudit.lessonIds,
          expectedPupils = globalThis.__studentReportAudit.pupilIds;
        const allSelected =
          document.getElementById("karnamehLesson").value === "";
        source.querySelector('[data-workspace-action="print"]').click();
        for (let attempt = 0; attempt < 160; attempt++) {
          const printed = document.querySelector(
            "#printRoot .karnameh-class-sheets",
          );
          if (printed) {
            const lessons = [
                ...printed.querySelectorAll(".karnameh-class-lesson"),
              ],
              ids = lessons.map((lesson) => lesson.dataset.classLessonId),
              actual = evidence(printed),
              stages = [
                "first-midterm",
                "first-final",
                "second-midterm",
                "second-final",
              ],
              workTables = [
                ...printed.querySelectorAll(".karnameh-unit-competency-table"),
              ];
            return {
              ready: true,
              fromPhone: innerWidth === 320,
              allSelected,
              registrationOrder:
                JSON.stringify(
                  ids.filter((id, index) => !index || id !== ids[index - 1]),
                ) === JSON.stringify(expectedLessons),
              allPupils: lessons.every((lesson) => {
                const pupils = [...lesson.querySelectorAll("tbody tr")].map(
                  (row) => row.dataset.classStudentId,
                );
                return (
                  pupils.length === expectedPupils.length &&
                  expectedPupils.every((id) => pupils.includes(id))
                );
              }),
              allGrades:
                actual.length === expected.size &&
                new Map(actual).size === expected.size &&
                actual.every(([key, value]) => expected.get(key) === value),
              allFourStages: [
                ...printed.querySelectorAll(
                  ".karnameh-assessment-table,.karnameh-general-table",
                ),
              ].every(
                (table) =>
                  JSON.stringify(
                    [...table.tHead.rows[0].cells]
                      .slice(1)
                      .map((cell) => cell.dataset.karnamehGroup),
                  ) === JSON.stringify(stages),
              ),
              modernModular:
                printed.querySelectorAll(
                  ".karnameh-modular-table thead .karnameh-stage-group",
                ).length === 2,
              workUnitSplits:
                workTables.length === 2 &&
                JSON.stringify(
                  workTables.map((table) => [
                    Number(table.dataset.karnamehUnitStart),
                    Number(table.dataset.karnamehUnitEnd),
                    Number(table.dataset.karnamehUnitCount),
                  ]),
                ) ===
                  JSON.stringify([
                    [1, 4, 4],
                    [5, 6, 2],
                  ]),
              noIndividual: !printed.querySelector(
                ".karnameh-student-sheet,.periodic-karnameh-pagination,.student-report-pagination,button,select,[data-workspace-action]",
              ),
            };
          }
          await new Promise((resolve) => setTimeout(resolve, 30));
        }
        return { ready: false };
      } finally {
        delete globalThis.__EDU_PRINT_TEST__;
      }
    });
    check(
      "CLASS_ALL_LESSONS_PRINT",
      "The actual all-lessons print action from a 320px viewport preserves registration order, complete annual rosters and grades while splitting six work units without individual outputs",
      Object.values(allClassPrint).every(Boolean),
      allClassPrint,
    );
    await cdp("Emulation.setDeviceMetricsOverride", {
      width: 1032,
      height: 703,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp("Emulation.setEmulatedMedia", { media: "print" });
    await paint();
    function inspectClassPrint() {
      const root = document.getElementById("printRoot"),
        page = root.getBoundingClientRect(),
        cells = [
          ...root.querySelectorAll(
            ".karnameh-sheet-table th,.karnameh-sheet-table td",
          ),
        ],
        bad = cells
          .filter((cell) => {
            const box = cell.getBoundingClientRect();
            return (
              getComputedStyle(cell).display !== "table-cell" ||
              box.width <= 0 ||
              box.left < page.left - 1 ||
              box.right > page.right + 1 ||
              cell.scrollWidth > cell.clientWidth + 1
            );
          })
          .map((cell) => ({
            text: cell.textContent.slice(0, 40),
            rect: [
              cell.getBoundingClientRect().left,
              cell.getBoundingClientRect().right,
            ],
            width: [cell.clientWidth, cell.scrollWidth],
          }));
      const bodyBackground = getComputedStyle(document.body).backgroundColor,
        htmlBackground = getComputedStyle(
          document.documentElement,
        ).backgroundColor,
        rootBackground = getComputedStyle(root).backgroundColor;
      return {
        whiteBody: bodyBackground === "rgb(255, 255, 255)",
        whiteHtml: htmlBackground === "rgb(255, 255, 255)",
        bodyBackground,
        htmlBackground,
        rootBackground,
        printMedia: matchMedia("print").matches,
        forcedColors: matchMedia("(forced-colors: active)").matches,
        pupilCodesVisible: [
          ...root.querySelectorAll(".karnameh-class-lesson tbody tr"),
        ].every((row) => {
          const code = row.querySelector("th small");
          return (
            !!code &&
            getComputedStyle(code).display !== "none" &&
            code.getBoundingClientRect().width > 0
          );
        }),
        allCellsVisibleAndFit: cells.length > 100 && !bad.length,
        printWidth: page.width,
        cells: cells.length,
        bad,
      };
    }
    const classPaperFits = (geometry) =>
      geometry.printMedia &&
      geometry.whiteBody &&
      geometry.whiteHtml &&
      geometry.rootBackground === "rgb(255, 255, 255)" &&
      geometry.pupilCodesVisible &&
      geometry.allCellsVisibleAndFit;
    const allPrintGeometry = await page(inspectClassPrint);
    check(
      "CLASS_ALL_LESSONS_PRINT_GEOMETRY",
      "Actual print media uses a white page and keeps every assessment, module and work-unit cell inside the landscape page width",
      classPaperFits(allPrintGeometry),
      allPrintGeometry,
    );
    await cdp("Emulation.setEmulatedMedia", {
      media: "print",
      features: [
        { name: "forced-colors", value: "active" },
        { name: "prefers-color-scheme", value: "dark" },
      ],
    });
    await paint();
    const forcedPrintGeometry = await page(inspectClassPrint);
    check(
      "CLASS_ALL_LESSONS_PRINT_HIGH_CONTRAST",
      "The class print canvas stays white with dark high-contrast system colors",
      forcedPrintGeometry.forcedColors && classPaperFits(forcedPrintGeometry),
      forcedPrintGeometry,
    );
    await cdp("Emulation.setEmulatedMedia", { media: "print", features: [] });
    await paint();
    const allClassPdf = await cdp("Page.printToPDF", {
        printBackground: true,
        preferCSSPageSize: true,
        displayHeaderFooter: false,
      }),
      allClassBytes = Buffer.from(allClassPdf.data, "base64"),
      allClassFile = path.join(directory, "class-all-lessons.pdf");
    fs.writeFileSync(allClassFile, allClassBytes);
    const raster = require("./pdf-raster.cjs").rasterizePdf(
      allClassFile,
      path.join(directory, "class-all-lessons-raster"),
    );
    check(
      "CLASS_ALL_LESSONS_NATIVE_PDF",
      "The native all-lessons PDF spans readable A4 landscape pages with every page's ink inside the physical margins",
      allClassBytes.subarray(0, 5).toString() === "%PDF-" &&
        raster.pageCount >= 2 &&
        raster.pages.every(
          (page) =>
            page.widthPoints > page.heightPoints &&
            Math.abs(page.widthPoints - 841.92) < 2 &&
            page.ink.inkPixels > 0 &&
            [
              page.ink.leftMargin,
              page.ink.rightMargin,
              page.ink.topMargin,
              page.ink.bottomMargin,
            ].every((margin) => margin >= 35),
        ),
      {
        bytes: allClassBytes.length,
        pageCount: raster.pageCount,
        pages: raster.pages.map((page) => ({
          file: page.file,
          size: [page.widthPoints, page.heightPoints],
          margins: [
            page.ink.leftMargin,
            page.ink.rightMargin,
            page.ink.topMargin,
            page.ink.bottomMargin,
          ],
        })),
      },
    );
    await cdp("Emulation.setEmulatedMedia", { media: "" });
    await evaluate(
      "document.getElementById('printRoot')?.remove();document.getElementById('printPageStyle')?.remove()",
    );
    await cdp("Emulation.setDeviceMetricsOverride", {
      width: 1280,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    const lessonSelection = await page(async () => {
      const previous = document.querySelector(".karnameh-class-sheets"),
        select = document.getElementById("karnamehLesson"),
        lessonId = [...select.options].find((option) => option.value)?.value;
      if (!lessonId) return { ready: false };
      select.value = lessonId;
      select.dispatchEvent(new Event("change", { bubbles: true }));
      for (let attempt = 0; attempt < 160; attempt++) {
        const report = document.querySelector(".karnameh-class-sheets"),
          lessons = [
            ...(report?.querySelectorAll(".karnameh-class-lesson") || []),
          ];
        if (
          report !== previous &&
          lessons.length === 1 &&
          lessons[0].dataset.classLessonId === lessonId
        )
          return {
            ready: true,
            lessonId,
            scope: karnamehFilter.lessonId === lessonId,
            archived: report.textContent.includes("ARCHIVED_SELECTED"),
            noIndividual: !report.querySelector(
              ".karnameh-student-sheet,.periodic-karnameh-pagination",
            ),
          };
        await new Promise((resolve) => setTimeout(resolve, 30));
      }
      return { ready: false, lessonId };
    });
    check(
      "CLASS_LESSON_FILTER",
      "Choosing one lesson rebuilds its complete annual class table without changing the pupil scope",
      lessonSelection.ready &&
        lessonSelection.scope &&
        lessonSelection.archived &&
        lessonSelection.noIndividual,
      lessonSelection,
    );
    await cdp("Emulation.setDeviceMetricsOverride", {
      width: 320,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await paint();
    const classPrint = await page(async () => {
      globalThis.__EDU_PRINT_TEST__ = true;
      try {
        const source = document.querySelector(".karnameh-class-sheets"),
          expected = [...source.querySelectorAll(".karnameh-class-lesson")].map(
            (lesson) => lesson.dataset.classLessonId,
          ),
          rows = source.querySelectorAll("tbody > tr").length;
        source.querySelector('[data-workspace-action="print"]').click();
        for (let attempt = 0; attempt < 160; attempt++) {
          const printed = document.querySelector(
            "#printRoot .karnameh-class-sheets",
          );
          if (printed)
            return {
              ready: true,
              sameLessonOrder:
                JSON.stringify(
                  [...printed.querySelectorAll(".karnameh-class-lesson")].map(
                    (lesson) => lesson.dataset.classLessonId,
                  ),
                ) === JSON.stringify(expected),
              sameRows: printed.querySelectorAll("tbody > tr").length === rows,
              archived: printed.textContent.includes("ARCHIVED_SELECTED"),
              noIndividual: !printed.querySelector(
                ".karnameh-student-sheet,.periodic-karnameh-pagination,[data-workspace-action]",
              ),
            };
          await new Promise((resolve) => setTimeout(resolve, 30));
        }
        return { ready: false };
      } finally {
        delete globalThis.__EDU_PRINT_TEST__;
      }
    });
    check(
      "CLASS_LESSON_PRINT",
      "The actual class PDF action from a phone viewport preserves the selected lesson and every annual pupil without individual controls",
      Object.values(classPrint).every(Boolean),
      classPrint,
    );
    const classPdf = await cdp("Page.printToPDF", {
        printBackground: true,
        preferCSSPageSize: true,
        displayHeaderFooter: false,
      }),
      classBytes = Buffer.from(classPdf.data, "base64");
    fs.writeFileSync(
      path.join(directory, "class-selected-lesson.pdf"),
      classBytes,
    );
    check(
      "CLASS_LESSON_PDF",
      "The selected class lesson produces a native PDF",
      classBytes.subarray(0, 5).toString() === "%PDF-" &&
        classBytes.length > 5000,
      { bytes: classBytes.length },
    );
    await evaluate(
      "document.getElementById('printRoot')?.remove();document.getElementById('printPageStyle')?.remove()",
    );
    await cdp("Emulation.setDeviceMetricsOverride", {
      width: 1280,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    const classChange = await page(async () => {
      const previous = document.querySelector(".karnameh-class-sheets"),
        select = document.getElementById("karnamehClass");
      select.value = globalThis.__reportSurfaceIds.b;
      select.dispatchEvent(new Event("change", { bubbles: true }));
      for (let attempt = 0; attempt < 160; attempt++) {
        const report = document.querySelector(".karnameh-class-sheets"),
          lessons = [
            ...(report?.querySelectorAll(".karnameh-class-lesson") || []),
          ];
        if (report !== previous && lessons.length)
          return {
            ready: true,
            cleared:
              karnamehFilter.lessonId === "" &&
              document.getElementById("karnamehLesson")?.value === "",
            scope: lessons.every(
              (lesson) =>
                lesson.dataset.classLessonId ===
                globalThis.__reportSurfaceIds.b + "_lesson",
            ),
            noOldClass: !report.textContent.includes("ARCHIVED_SELECTED"),
          };
        await new Promise((resolve) => setTimeout(resolve, 30));
      }
      return { ready: false };
    });
    check(
      "CLASS_LESSON_RESET",
      "Changing class resets the lesson filter and cannot retain another class's tables",
      Object.values(classChange).every(Boolean),
      classChange,
    );
    const grouped = await page(() => {
      document
        .querySelector('.report-navigation [data-legacy-click-arg2="monthly"]')
        .click();
      const monthly =
        state.reportTab === "monthly" &&
        document.querySelectorAll(".report-subnavigation > button").length ===
          2;
      document
        .querySelector(
          '.report-subnavigation [data-legacy-click-arg2="annual"]',
        )
        .click();
      const annual =
        state.reportTab === "annual" &&
        document.querySelector('.report-navigation [aria-current="page"]')
          ?.dataset.legacyClickArg2 === "monthly";
      document
        .querySelector('.report-navigation [data-legacy-click-arg2="weekly"]')
        .click();
      return {
        monthly,
        annual,
        weekly:
          state.reportTab === "weekly" &&
          !document.querySelector(".report-subnavigation"),
      };
    });
    check(
      "GROUPED_REPORT_NAVIGATION",
      "Other contains monthly and annual while weekly remains a main report",
      Object.values(grouped).every(Boolean),
      grouped,
    );
    const after = await evaluate(
      "EduV24.snapshotInstallation().then(file=>JSON.stringify([file.activeWorkspace,file.stores]))",
    );
    check(
      "NO_DATA_MUTATION",
      "Student navigation, ranges and exports preserve installation stores",
      before === after,
    );
  } finally {
    console.log("Student report artifacts: " + directory);
    await cdp("Browser.setDownloadBehavior", { behavior: "default" });
    await cdp("Emulation.setEmulatedMedia", { media: "", features: [] });
    await cdp("Emulation.clearDeviceMetricsOverride");
    await evaluate(
      "document.getElementById('printRoot')?.remove();document.getElementById('printPageStyle')?.remove();delete globalThis.__studentReportAudit;globalThis.__reportSurfaceCleanup?.()",
    );
  }
}

module.exports = run;
module.exports.showStudentReport = showStudentReport;
if (require.main === module)
  require("./data-integrity.cjs")
    .main({ stage: "student-report", runExtra: run })
    .catch((error) => {
      console.error(error.stack || String(error));
      process.exitCode = 2;
    });
