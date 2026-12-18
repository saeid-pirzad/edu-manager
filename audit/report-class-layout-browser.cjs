"use strict";

const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");

async function prepareClassScopes() {
  const file = await EduV24.snapshotInstallation(),
    ids = globalThis.__reportSurfaceIds;
  ids.gradeOnly = "surface_grade_only";
  for (const record of [...file.stores.records]) {
    if (!record.logical.startsWith("class:")) continue;
    const classroom = record.value;
    classroom.name = "SAME_CLASS_NAME";
    classroom.lessons[0].name =
      classroom.id === ids.a ? "LESSON_A" : "LESSON_B";
    if (classroom.id === ids.b) {
      const oldId = classroom.students[0].id,
        sharedId = ids.a + "_student_1";
      classroom.students[0].id = sharedId;
      classroom.students[0].name = "SAME_PUPIL_NAME";
      classroom.students[0].code = "CODE_B";
      for (const lesson of classroom.lessons) {
        for (const bank of Object.values(lesson.assessmentScores)) {
          bank[sharedId] = bank[oldId];
          delete bank[oldId];
        }
      }
      for (const sessionRecord of file.stores.records) {
        const session = sessionRecord.value;
        if (
          sessionRecord.workspace !== record.workspace ||
          !sessionRecord.logical.startsWith("session:") ||
          session.classId !== ids.b
        )
          continue;
        for (const pupil of session.roster)
          if (pupil.id === oldId) Object.assign(pupil, classroom.students[0]);
        session.attendance[sharedId] = session.attendance[oldId];
        delete session.attendance[oldId];
        for (const score of session.scores)
          if (score.studentId === oldId) score.studentId = sharedId;
      }
    } else {
      classroom.students[0].name = "SAME_PUPIL_NAME";
      classroom.students[0].code = "CODE_A";
      for (const sessionRecord of file.stores.records) {
        const session = sessionRecord.value;
        if (
          sessionRecord.workspace !== record.workspace ||
          !sessionRecord.logical.startsWith("session:") ||
          session.classId !== ids.a
        )
          continue;
        Object.assign(session.roster[0], classroom.students[0]);
      }
      const gradeOnly = structuredClone(classroom);
      gradeOnly.id = ids.gradeOnly;
      gradeOnly.name = "ZZZ_GRADE_ONLY_CLASS";
      gradeOnly.students = [
        { id: "grade_only_pupil", name: "GRADE_ONLY_PUPIL", code: "CODE_G" },
      ];
      gradeOnly.lessons[0].id = "grade_only_lesson";
      gradeOnly.lessons[0].name = "GRADE_ONLY_LESSON";
      gradeOnly.lessons[0].assessmentScores = Object.fromEntries(
        ["assessment-1", "assessment-2", "assessment-3", "assessment-4"].map(
          (slot, index) => [
            slot,
            {
              grade_only_pupil: {
                practical: index % 2 ? 19 : 17,
                theory: index % 2 ? 18 : 16,
              },
            },
          ],
        ),
      );
      file.stores.records.push({
        key: record.workspace + "|class:" + ids.gradeOnly,
        workspace: record.workspace,
        logical: "class:" + ids.gradeOnly,
        value: gradeOnly,
      });
    }
  }
  for (const record of file.stores.records)
    if (record.logical === "meta")
      record.value.layout
        .find((school) => school.id === ids.school)
        .classes.push(ids.gradeOnly);
  closeModal();
  EduV24.previewFullBackup(file);
  document.getElementById("fullRestoreConfirmed").checked = true;
  await EduV24.restoreFullBackup();
  await EduV24.test.settle();
}

async function showClassReports(mode) {
  closeModal();
  goReports();
  EduPeriodicReports.selectScope(globalThis.__reportSurfaceIds.school, "");
  setReportTab(mode);
  Object.assign(EduPeriodicReports.filters, {
    mode,
    date: "2026-11-02",
    startDate: "2026-10-31",
    endDate: "2026-11-06",
    detailLevel: "full",
  });
  const model = await EduPeriodicReports.generate();
  if (!model)
    throw Error(
      document.getElementById("periodicError")?.textContent ||
        "Missing class report",
    );
  globalThis.__classReportModelBefore = JSON.stringify({
    ...model,
    generatedAt: "",
  });
  return {
    participants: model.sessions.reduce(
      (sum, session) => sum + session.participants.length,
      0,
    ),
    marks: model.sessions.reduce(
      (sum, session) => sum + session.marks.length,
      0,
    ),
    sessions: model.sessions.length,
  };
}

function inspectClassReports() {
  const root = document.querySelector(".periodic-document"),
    groups = [...root.querySelectorAll("details.report-class-report")],
    data = groups.map((group) => {
      const classId = group.dataset.reportClassId,
        followup = group.querySelector(".report-class-attendance"),
        sessions = [...group.querySelectorAll(".periodic-session")],
        grades = group.querySelector("details.periodic-karnameh");
      return {
        classId,
        open: group.open,
        sessions: sessions.length,
        ownLessons: sessions.every((session) =>
          session.textContent.includes(
            classId === globalThis.__reportSurfaceIds.a
              ? "LESSON_A"
              : "LESSON_B",
          ),
        ),
        noPeerLesson: !group.textContent.includes(
          classId === globalThis.__reportSurfaceIds.a ? "LESSON_B" : "LESSON_A",
        ),
        ownCode:
          classId === globalThis.__reportSurfaceIds.gradeOnly ||
          !!followup?.textContent.includes(
            classId === globalThis.__reportSurfaceIds.a ? "CODE_A" : "CODE_B",
          ),
        noPeerCode: !followup?.textContent.includes(
          classId === globalThis.__reportSurfaceIds.a ? "CODE_B" : "CODE_A",
        ),
        noNestedClassGroups: !group.querySelector(
          "details.report-class-report",
        ),
        oneGradeSheet:
          !grades ||
          grades.querySelectorAll(".karnameh-student-sheet").length === 1,
        grades: !!grades,
        fits: group.scrollWidth <= group.clientWidth + 1,
      };
    });
  return {
    data,
    sessions: root.querySelectorAll(".periodic-session").length,
    oneActionBar:
      root.querySelectorAll(".periodic-export-actions").length === 1,
    noPageOverflow: document.documentElement.scrollWidth <= innerWidth + 1,
    noModelMutation:
      JSON.stringify({ ...EduPeriodicReports.getLast(), generatedAt: "" }) ===
      globalThis.__classReportModelBefore,
  };
}

async function run(env) {
  const { cdp, evaluate, cases, delay } = env,
    directory = fs.mkdtempSync(path.join(os.tmpdir(), "edu-class-reports-")),
    page = (fn, value = null) =>
      evaluate("(" + fn.toString() + ")(" + JSON.stringify(value) + ")"),
    check = (id, name, pass, observed) => {
      cases.push({ id: "CLASS_REPORT_" + id, name, pass: !!pass, observed });
      if (!pass) throw Error(name + ": " + JSON.stringify(observed));
    };
  await require("./browser-ready.cjs")(env);
  await evaluate(
    "(" + require("./report-surface-layout.cjs").setup.toString() + ")()",
  );
  try {
    await page(prepareClassScopes);
    const savedBefore = await evaluate(
      "EduV24.snapshotInstallation().then(file=>JSON.stringify([file.activeWorkspace,file.stores]))",
    );
    await cdp("Browser.setDownloadBehavior", {
      behavior: "allow",
      downloadPath: directory,
    });
    for (const mode of ["annual", "weekly", "monthly"]) {
      const prepared = await page(showClassReports, mode);
      if (mode === "annual") {
        const rerendered = await page(async () => {
          const before = [
            ...document.querySelectorAll(
              ".periodic-document details.report-class-report",
            ),
          ].map((group) => group.dataset.reportClassId);
          render();
          await new Promise((resolve) => setTimeout(resolve, 0));
          const groups = [
              ...document.querySelectorAll(
                ".periodic-document details.report-class-report",
              ),
            ],
            after = groups.map((group) => group.dataset.reportClassId),
            first = groups[0],
            peer = groups[1],
            firstPupil = first?.querySelector(".karnameh-student-sheet")
              ?.dataset.studentId,
            peerPupil = peer?.querySelector(".karnameh-student-sheet")?.dataset
              .studentId;
          first?.querySelector('[data-periodic-karnameh-nav="next"]')?.click();
          const pagerStillWorks =
            first?.querySelector(".karnameh-student-sheet")?.dataset
              .studentId !== firstPupil &&
            peer?.querySelector(".karnameh-student-sheet")?.dataset
              .studentId === peerPupil;
          first
            ?.querySelector('[data-periodic-karnameh-nav="previous"]')
            ?.click();
          return {
            threeGroups: groups.length === 3,
            sameClasses: JSON.stringify(before) === JSON.stringify(after),
            ownPagers: groups.every(
              (group) =>
                group.querySelectorAll(".periodic-karnameh-pagination")
                  .length === 1,
            ),
            oneSheetPerClass: groups.every(
              (group) =>
                group.querySelectorAll(".karnameh-student-sheet").length === 1,
            ),
            noGlobalGradeSection: !document.querySelector(
              ".periodic-document > details.periodic-karnameh",
            ),
            pagerStillWorks,
            restoredFirstPupil:
              first?.querySelector(".karnameh-student-sheet")?.dataset
                .studentId === firstPupil,
          };
        });
        check(
          "PREPARED_RERENDER",
          "Rendering a prepared annual report retains every class group and independent pupil pager",
          Object.values(rerendered).every(Boolean),
          rerendered,
        );
      }
      for (const width of [320, 390, 768, 1280]) {
        await cdp("Emulation.setDeviceMetricsOverride", {
          width,
          height: 1100,
          deviceScaleFactor: 1,
          mobile: false,
        });
        const observed = await page(inspectClassReports);
        check(
          mode + "_GROUPS_" + width,
          "Same-name classes retain their own attendance, sessions and grades in " +
            mode +
            " at " +
            width,
          observed.data.length >= 2 &&
            observed.data[0].open &&
            observed.data.slice(1).every((group) => !group.open) &&
            new Set(observed.data.map((group) => group.classId)).size ===
              observed.data.length &&
            observed.data.every(
              (group) =>
                group.ownLessons &&
                group.noPeerLesson &&
                group.ownCode &&
                group.noPeerCode &&
                group.noNestedClassGroups &&
                group.oneGradeSheet &&
                group.fits,
            ) &&
            observed.sessions === prepared.sessions &&
            observed.oneActionBar &&
            observed.noPageOverflow &&
            observed.noModelMutation,
          observed,
        );
        if (width <= 400) {
          const spacing = await page(() => {
            const section = document.querySelector(
              ".report-class-report[open] .report-session-disclosure",
            );
            const session = section.querySelector(".report-session-compact");
            const sectionOpen = section.open;
            const sessionOpen = session.open;
            section.open = session.open = true;
            try {
              const heading = section.querySelector(".report-session-toggle");
              const title = heading.getBoundingClientRect();
              const cards = section.querySelectorAll(
                ".report-session-day-heading,.report-session-heading,.report-session-compact[open] .report-session-table-wrap",
              );
              return {
                cards: cards.length,
                inset: title.left - section.getBoundingClientRect().left,
                aligned: [...cards].every((card) => {
                  const rect = card.getBoundingClientRect();
                  return (
                    rect.width > 0 &&
                    Math.abs(rect.left - title.left) < 1 &&
                    Math.abs(rect.right - title.right) < 1
                  );
                }),
                fits: section.scrollWidth <= section.clientWidth + 1,
              };
            } finally {
              session.open = sessionOpen;
              section.open = sectionOpen;
            }
          });
          check(
            mode + "_SESSION_INSET_" + width,
            "Session date, details and table align with the inset section title",
            spacing.cards >= 3 &&
              spacing.inset >= 6 &&
              spacing.aligned &&
              spacing.fits,
            spacing,
          );
        }
        if (mode === "annual") {
          const gradeOnly = observed.data.find(
            (group) => group.classId === "surface_grade_only",
          );
          check(
            "GRADE_ONLY_" + width,
            "A class with official grades and no sessions remains visible",
            gradeOnly?.grades && gradeOnly.sessions === 0,
            gradeOnly,
          );
          if ([320, 768, 1280].includes(width)) {
            await evaluate(
              "document.querySelector('.report-class-report').scrollIntoView({block:'start'})",
            );
            const overview = await cdp("Page.captureScreenshot", {
              format: "png",
            });
            fs.writeFileSync(
              path.join(directory, "annual-groups-" + width + ".png"),
              Buffer.from(overview.data, "base64"),
            );
            const opened = await page(() => {
              const details = [
                  ...document
                    .querySelector(".report-class-report")
                    .querySelectorAll("details"),
                ],
                previous = details.map((detail) => detail.open);
              details.forEach((detail) => {
                detail.open = true;
              });
              return previous;
            });
            const expanded = await cdp("Page.captureScreenshot", {
              format: "png",
            });
            fs.writeFileSync(
              path.join(directory, "annual-expanded-" + width + ".png"),
              Buffer.from(expanded.data, "base64"),
            );
            await page((previous) => {
              [
                ...document
                  .querySelector(".report-class-report")
                  .querySelectorAll("details"),
              ].forEach((detail, index) => {
                detail.open = previous[index];
              });
            }, opened);
          }
        }
      }
      const printed = await page(async () => {
        globalThis.__EDU_PRINT_TEST__ = true;
        let delivered;
        try {
          delivered = await EduPeriodicReports.output("print");
        } finally {
          delete globalThis.__EDU_PRINT_TEST__;
        }
        const root = document.getElementById("printRoot"),
          groups = [...root.querySelectorAll(".report-class-report")];
        return {
          delivered,
          classIds: groups.map((group) => group.dataset.reportClassId),
          allExpanded: groups.every(
            (group) => group.dataset.printExpanded === "true",
          ),
          sessions: root.querySelectorAll(".periodic-session").length,
          pupils: root.querySelectorAll(
            ".periodic-karnameh .karnameh-student-sheet",
          ).length,
          noPager: !root.querySelector(".periodic-karnameh-pagination"),
          noClosedDetails: !root.querySelector(
            "details.report-class-report,details.report-session-disclosure,details.periodic-karnameh",
          ),
          modelUnchanged:
            JSON.stringify({
              ...EduPeriodicReports.getLast(),
              generatedAt: "",
            }) === globalThis.__classReportModelBefore,
          liveOpen: [
            ...document.querySelectorAll(
              ".periodic-document details.report-class-report",
            ),
          ].map((group) => group.open),
        };
      });
      check(
        mode + "_PRINT",
        "Printing includes every class and session while preserving the live disclosures",
        printed.delivered &&
          printed.allExpanded &&
          printed.sessions === prepared.sessions &&
          printed.noPager &&
          printed.noClosedDetails &&
          printed.modelUnchanged &&
          printed.liveOpen[0] &&
          printed.liveOpen.slice(1).every((open) => !open) &&
          (mode !== "annual" || printed.pupils === 7),
        printed,
      );
      await evaluate(
        "document.getElementById('printRoot')?.remove();document.getElementById('printPageStyle')?.remove()",
      );
      const oldFiles = new Set(fs.readdirSync(directory)),
        exported = await evaluate("EduPeriodicReports.output('xlsx')");
      let filename;
      for (let attempt = 0; attempt < 100; attempt++) {
        filename = fs
          .readdirSync(directory)
          .find((name) => name.endsWith(".xlsx") && !oldFiles.has(name));
        if (filename) break;
        await delay(50);
      }
      const workbook = filename
          ? require("./xlsx-reader.cjs")(path.join(directory, filename))
          : null,
        rowCount = (name) =>
          workbook?.sheets
            .find((sheet) => sheet.name === name)
            ?.rows.filter((row) => row.number > 4).length || 0,
        excel = {
          exported,
          filename,
          attendance: rowCount("حضور و غیاب"),
          activities: rowCount("فعالیت‌ها"),
          containsA: JSON.stringify(workbook).includes("CODE_A"),
          containsB: JSON.stringify(workbook).includes("CODE_B"),
        };
      check(
        mode + "_EXCEL",
        "Class grouping preserves complete scoped attendance and activity Excel rows",
        exported &&
          filename &&
          excel.attendance === prepared.participants &&
          excel.activities === prepared.marks &&
          excel.containsA &&
          excel.containsB,
        excel,
      );
    }
    const savedAfter = await evaluate(
      "EduV24.snapshotInstallation().then(file=>JSON.stringify([file.activeWorkspace,file.stores]))",
    );
    check(
      "NO_WRITES",
      "Organizing, printing and exporting class reports does not change saved data",
      savedBefore === savedAfter,
    );
  } finally {
    console.log("Class report artifacts: " + directory);
    await cdp("Browser.setDownloadBehavior", { behavior: "default" });
    await cdp("Emulation.clearDeviceMetricsOverride");
    await evaluate(
      "document.getElementById('printRoot')?.remove();document.getElementById('printPageStyle')?.remove();delete globalThis.__classReportModelBefore;globalThis.__reportSurfaceCleanup?.()",
    );
  }
}

module.exports = run;
if (require.main === module)
  require("./data-integrity.cjs")
    .main({ stage: "report-class-layout", runExtra: run })
    .catch((error) => {
      console.error(error.stack || String(error));
      process.exitCode = 2;
    });
