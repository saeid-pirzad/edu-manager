"use strict";

const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { settleThemePaint } = require("./theme-browser.cjs");

async function preparePupils() {
  const file = await EduV24.snapshotInstallation(),
    ids = globalThis.__reportSurfaceIds,
    selected = ids.a + "_student_1",
    archived = ids.a + "_archived",
    names = new Map();
  for (const record of file.stores.records) {
    if (!record.logical.startsWith("class:")) continue;
    for (const pupil of record.value.students) {
      pupil.name =
        pupil.id === selected ? "هنرجوی منتخب آزمایشی" : "PRIVATE_" + pupil.id;
      names.set(pupil.id, pupil.name);
    }
    if (record.workspace === ids.first && record.value.id === ids.a)
      record.value.archivedStudents.push({
        id: archived,
        name: "PRIVATE_ARCHIVED_PUPIL",
        code: "099",
      });
  }
  for (const record of file.stores.records) {
    if (!record.logical.startsWith("session:")) continue;
    for (const pupil of record.value.roster) pupil.name = names.get(pupil.id);
  }
  closeModal();
  EduV24.previewFullBackup(file);
  document.getElementById("fullRestoreConfirmed").checked = true;
  await EduV24.restoreFullBackup();
  await EduV24.test.settle();
  globalThis.__annualPupilAudit = {
    selected,
    archived,
    expected: [
      ...[1, 2, 3].map((n) => ids.a + "_student_" + n),
      archived,
      ...[1, 2, 3].map((n) => ids.b + "_student_" + n),
    ],
    expectedByClass: {
      [ids.a]: [...[1, 2, 3].map((n) => ids.a + "_student_" + n), archived],
      [ids.b]: [1, 2, 3].map((n) => ids.b + "_student_" + n),
    },
  };
}

async function showAnnual(audience) {
  if (audience === "parent") {
    const model = await globalThis.__showStudentReport({
      schoolId: globalThis.__reportSurfaceIds.school,
      classId: globalThis.__reportSurfaceIds.a,
      studentId: globalThis.__annualPupilAudit.selected,
    });
    scrollTo(0, 0);
    return {
      audience: model.audience,
      annual: model.mode === "annual",
      sessions: model.sessions.length,
    };
  }
  closeModal();
  goReports();
  const ids = globalThis.__reportSurfaceIds;
  EduPeriodicReports.selectScope(ids.school, "");
  setReportTab("annual");
  const model = await EduPeriodicReports.generate();
  if (!model || model.mode !== "annual" || model.audience !== audience)
    throw Error("The actual annual report did not generate for " + audience);
  scrollTo(0, 0);
  return {
    audience: model.audience,
    annual: model.mode === "annual",
    sessions: model.sessions.length,
  };
}

function inspectPupilView() {
  const section = document.querySelector("details.periodic-karnameh"),
    body = section?.querySelector(".periodic-karnameh-body"),
    sheet = section?.querySelector(".periodic-karnameh-sheet") || body,
    pupil = sheet?.querySelector(".karnameh-student-sheet"),
    gradeNav = section?.querySelector(".periodic-karnameh-pagination"),
    nav = gradeNav || document.querySelector(".student-report-pagination"),
    buttons = [...(nav?.querySelectorAll("button") || [])],
    box = section?.getBoundingClientRect();
  return {
    exists: !!section && !!nav && !!sheet,
    noGradePager: !gradeNav,
    open: !!section?.open,
    sheets: sheet?.querySelectorAll(".karnameh-student-sheet").length,
    pupil: pupil?.dataset.studentId,
    position: nav?.querySelector(
      ".periodic-karnameh-position,.student-report-position",
    ).textContent,
    previousDisabled: buttons[0]?.disabled,
    nextDisabled: buttons[1]?.disabled,
    focusedNavigation: document.activeElement?.dataset.periodicKarnamehNav,
    polite: nav?.querySelector('[role="status"][aria-live="polite"]') !== null,
    closedBody: !!body && getComputedStyle(body).display === "none",
    fits:
      !!box &&
      box.left >= -1 &&
      box.right <= innerWidth + 1 &&
      document.documentElement.scrollWidth <= innerWidth + 1 &&
      (!section.open ||
        (nav.scrollWidth <= nav.clientWidth + 1 &&
          buttons.every(
            (button) =>
              button.getBoundingClientRect().height >= 44 &&
              button.scrollWidth <= button.clientWidth + 1,
          ))),
    privateText: /PRIVATE_/.test(section?.textContent || ""),
    stageButtons: pupil?.querySelectorAll("[data-karnameh-stage]").length,
  };
}

async function run(env) {
  const { cdp, evaluate, cases } = env,
    directory = fs.mkdtempSync(path.join(os.tmpdir(), "edu-annual-pupil-")),
    page = (fn, value = null) =>
      evaluate("(" + fn.toString() + ")(" + JSON.stringify(value) + ")"),
    paint = () => evaluate("(" + settleThemePaint.toString() + ")()"),
    check = (id, name, pass, observed) => {
      cases.push({ id: "ANNUAL_PUPIL_" + id, name, pass: !!pass, observed });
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
  await require("./browser-ready.cjs")(env);
  try {
    await evaluate(
      "(" + require("./report-surface-layout.cjs").setup.toString() + ")()",
    );
    await page(preparePupils);
    await evaluate(
      "globalThis.__showStudentReport=" +
        require("./student-report-browser.cjs").showStudentReport.toString(),
    );
    const before = await evaluate(
      "EduV24.snapshotInstallation().then(file=>JSON.stringify([file.activeWorkspace,file.stores]))",
    );
    for (const width of [320, 390, 768, 1280]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height: 1100,
        deviceScaleFactor: 1,
        mobile: false,
      });
      for (const audience of ["management", "parent"]) {
        const generated = await page(showAnnual, audience);
        await paint();
        const initial = await page(inspectPupilView),
          expected = await evaluate(
            audience === "parent"
              ? "[__annualPupilAudit.selected]"
              : "__annualPupilAudit.expectedByClass[document.querySelector('details.report-class-report').dataset.reportClassId]",
          );
        check(
          "COLLAPSED_" + audience + "_" + width,
          "Annual grades start collapsed with one pupil in the DOM for " +
            audience +
            " at " +
            width,
          generated.annual &&
            initial.exists &&
            !initial.open &&
            initial.closedBody &&
            initial.sheets === 1 &&
            initial.pupil === expected[0] &&
            initial.previousDisabled &&
            (audience === "parent"
              ? initial.noGradePager
              : initial.nextDisabled === (expected.length === 1)) &&
            initial.polite &&
            initial.fits &&
            (audience !== "parent" || !initial.privateText),
          { generated, initial, expected },
        );
        await evaluate(
          "document.querySelector('.periodic-karnameh-toggle').scrollIntoView({block:'center'});document.querySelector('.periodic-karnameh-toggle').focus()",
        );
        await enter();
        const opened = await page(inspectPupilView);
        check(
          "KEYBOARD_OPEN_" + audience + "_" + width,
          "Enter opens the annual grade disclosure with readable compact controls",
          opened.open && opened.sheets === 1 && opened.fits,
          opened,
        );
        if (audience === "management") {
          const grouping = await page(() => {
            const groups = [
              ...document.querySelectorAll("details.report-class-report"),
            ];
            return {
              ids: groups.map((group) => group.dataset.reportClassId),
              opened: groups.map((group) => group.open),
              pupils: groups.map(
                (group) =>
                  group.querySelector(".karnameh-student-sheet")?.dataset
                    .studentId,
              ),
              onePerClass: groups.every(
                (group) =>
                  group.querySelectorAll(".karnameh-student-sheet").length ===
                  1,
              ),
            };
          });
          check(
            "CLASS_GROUPS_" + width,
            "Annual class reports start with only the first class open and one pupil per class",
            grouping.ids.length === 2 &&
              grouping.opened[0] &&
              !grouping.opened[1] &&
              grouping.onePerClass,
            grouping,
          );
          await evaluate(
            "__annualPupilAudit.document=document.querySelector('.periodic-document');__annualPupilAudit.oldSheet=document.querySelector('.periodic-karnameh-sheet .karnameh-student-sheet');document.querySelector('[data-periodic-karnameh-nav=next]').focus()",
          );
          await enter();
          const second = await page(inspectPupilView),
            replacedOnlySheet = await evaluate(
              "document.querySelector('.periodic-document')===__annualPupilAudit.document&&!__annualPupilAudit.oldSheet.isConnected",
            );
          check(
            "KEYBOARD_NEXT_" + width,
            "Keyboard next replaces the pupil sheet while retaining the report",
            second.pupil === expected[1] &&
              second.sheets === 1 &&
              replacedOnlySheet,
            { second, replacedOnlySheet },
          );
          const visited = [expected[0], second.pupil];
          for (let index = 2; index < expected.length; index++) {
            await evaluate(
              "document.querySelector('[data-periodic-karnameh-nav=next]').click()",
            );
            await paint();
            const current = await page(inspectPupilView);
            check(
              "PAGE_" + index + "_" + width,
              "Exactly one current or archived pupil is rendered on page " +
                index,
              current.sheets === 1 &&
                current.pupil === expected[index] &&
                current.fits &&
                current.stageButtons > 0,
              current,
            );
            visited.push(current.pupil);
          }
          const endpoint = await page(inspectPupilView);
          check(
            "ENDPOINT_" + width,
            "The last pupil disables next and retains the complete scoped order",
            endpoint.nextDisabled &&
              !endpoint.previousDisabled &&
              endpoint.focusedNavigation === "previous" &&
              JSON.stringify(visited) === JSON.stringify(expected),
            { endpoint, visited },
          );
          await evaluate(
            "document.querySelector('[data-periodic-karnameh-nav=previous]').focus()",
          );
          await enter();
          const previous = await page(inspectPupilView);
          check(
            "PREVIOUS_" + width,
            "Keyboard previous returns to the preceding pupil",
            previous.pupil === expected.at(-2) && previous.sheets === 1,
            previous,
          );
          const independent = await page(() => {
            const groups = [
                ...document.querySelectorAll("details.report-class-report"),
              ],
              first = groups[0],
              peer = groups[1],
              before = first.querySelector(".karnameh-student-sheet").dataset
                .studentId,
              oldPeer = peer.querySelector(".karnameh-student-sheet");
            peer.open = true;
            peer.querySelector("details.periodic-karnameh").open = true;
            peer.querySelector('[data-periodic-karnameh-nav="next"]').click();
            return {
              firstUnchanged:
                first.querySelector(".karnameh-student-sheet").dataset
                  .studentId === before,
              peerMoved:
                peer.querySelector(".karnameh-student-sheet").dataset
                  .studentId ===
                globalThis.__annualPupilAudit.expectedByClass[
                  peer.dataset.reportClassId
                ][1],
              peerReplaced: !oldPeer.isConnected,
              onePerClass: groups.every(
                (group) =>
                  group.querySelectorAll(".karnameh-student-sheet").length ===
                  1,
              ),
            };
          });
          check(
            "INDEPENDENT_PAGERS_" + width,
            "Each class pager changes only its own pupil sheet",
            Object.values(independent).every(Boolean),
            independent,
          );
        }
        const stage = await page(async () => {
          const sheet =
              document.querySelector(".periodic-karnameh-sheet") ||
              document.querySelector(".periodic-karnameh-body"),
            buttons = [...sheet.querySelectorAll("[data-karnameh-stage]")],
            button = buttons.find(
              (item) => item.getAttribute("aria-pressed") === "false",
            );
          if (!button) return { available: false, selected: false };
          button.click();
          for (let attempt = 0; attempt < 200; attempt++) {
            if (button.getAttribute("aria-pressed") === "true")
              return {
                available: true,
                selected: true,
                stage: button.dataset.karnamehStage,
              };
            await new Promise((resolve) => setTimeout(resolve, 15));
          }
          return {
            available: true,
            selected: false,
            stage: button.dataset.karnamehStage,
          };
        });
        check(
          "STAGE_BINDING_" + audience + "_" + width,
          "The current pupil retains working grade-stage controls",
          stage.selected,
          stage,
        );
        await evaluate(
          "document.querySelector('details.periodic-karnameh').scrollIntoView({block:'start'})",
        );
        await paint();
        const openShot = await cdp("Page.captureScreenshot", { format: "png" });
        fs.writeFileSync(
          path.join(directory, audience + "-" + width + "-open.png"),
          Buffer.from(openShot.data, "base64"),
        );
        await evaluate(
          "document.querySelector('.periodic-karnameh-toggle').click()",
        );
        const classStateBefore =
          audience === "management"
            ? await page(() =>
                [
                  ...document.querySelectorAll(
                    ".periodic-document details.report-class-report",
                  ),
                ].map((group) => ({
                  classId: group.dataset.reportClassId,
                  open: group.open,
                  gradeOpen: group.querySelector("details.periodic-karnameh")
                    .open,
                  pupil: group.querySelector(".karnameh-student-sheet").dataset
                    .studentId,
                })),
              )
            : null;
        const liveBefore = await page(inspectPupilView),
          printed = await evaluate(`(async()=>{
            globalThis.__EDU_PRINT_TEST__=true;
            try{return await ${audience === "parent" ? "EduStudentReports" : "EduPeriodicReports"}.output('print');}
            finally{delete globalThis.__EDU_PRINT_TEST__;}
          })()`),
          print = await page(() => {
            const root = document.getElementById("printRoot");
            const pupils = [
              ...root.querySelectorAll(
                ".periodic-karnameh .karnameh-student-sheet",
              ),
            ];
            return {
              pupils: pupils.map((node) => node.dataset.studentId),
              expanded: !!root.querySelector(
                ".periodic-karnameh[data-print-expanded=true]",
              ),
              noPager: !root.querySelector(".periodic-karnameh-pagination"),
              classIds: [...root.querySelectorAll(".report-class-report")].map(
                (node) => node.dataset.reportClassId,
              ),
              privateText: /PRIVATE_/.test(root.textContent),
            };
          }),
          liveAfter = await page(inspectPupilView);
        const classStateAfter =
          audience === "management"
            ? await page(() =>
                [
                  ...document.querySelectorAll(
                    ".periodic-document details.report-class-report",
                  ),
                ].map((group) => ({
                  classId: group.dataset.reportClassId,
                  open: group.open,
                  gradeOpen: group.querySelector("details.periodic-karnameh")
                    .open,
                  pupil: group.querySelector(".karnameh-student-sheet").dataset
                    .studentId,
                })),
              )
            : null;
        const printedExpected =
          audience === "parent"
            ? expected
            : await evaluate(
                "[...document.querySelectorAll('.periodic-document details.report-class-report')].flatMap(group=>__annualPupilAudit.expectedByClass[group.dataset.reportClassId])",
              );
        check(
          "PRINT_SCOPE_" + audience + "_" + width,
          "Printing closed annual grades restores every scoped pupil without changing the live page",
          printed &&
            JSON.stringify(print.pupils) === JSON.stringify(printedExpected) &&
            (audience === "parent" || print.classIds.length === 2) &&
            print.expanded &&
            print.noPager &&
            liveAfter.pupil === liveBefore.pupil &&
            liveAfter.position === liveBefore.position &&
            !liveAfter.open &&
            liveAfter.sheets === 1 &&
            JSON.stringify(classStateAfter) ===
              JSON.stringify(classStateBefore) &&
            (audience !== "parent" || !print.privateText),
          { printed, print, liveBefore, liveAfter },
        );
        await cdp("Emulation.setEmulatedMedia", { media: "print" });
        const pdf = await cdp("Page.printToPDF", {
          printBackground: true,
          preferCSSPageSize: true,
          displayHeaderFooter: false,
        });
        const bytes = Buffer.from(pdf.data, "base64");
        fs.writeFileSync(
          path.join(directory, audience + "-" + width + ".pdf"),
          bytes,
        );
        check(
          "PDF_" + audience + "_" + width,
          "The full scoped grade report produces a native PDF",
          bytes.subarray(0, 5).toString() === "%PDF-" && bytes.length > 5000,
          { bytes: bytes.length },
        );
        await cdp("Emulation.setEmulatedMedia", { media: "" });
        await evaluate(
          "document.getElementById('printRoot')?.remove();document.getElementById('printPageStyle')?.remove();document.querySelector('details.periodic-karnameh').scrollIntoView({block:'start'})",
        );
        await paint();
        const shot = await cdp("Page.captureScreenshot", { format: "png" });
        fs.writeFileSync(
          path.join(directory, audience + "-" + width + ".png"),
          Buffer.from(shot.data, "base64"),
        );
      }
    }
    await page(showAnnual, "management");
    const stale = await page(() => {
      const old = document.querySelector(".periodic-karnameh-sheet"),
        next = document.querySelector('[data-periodic-karnameh-nav="next"]'),
        before = old.innerHTML;
      EduPeriodicReports.set("classId", globalThis.__reportSurfaceIds.b);
      next.click();
      return (
        !old.isConnected &&
        old.innerHTML === before &&
        EduPeriodicReports.getLast() === null &&
        !document.querySelector(".periodic-karnameh-sheet")
      );
    });
    check(
      "STALE_SCOPE",
      "A detached pupil pager cannot update a changed report scope",
      stale,
    );
    const after = await evaluate(
      "EduV24.snapshotInstallation().then(file=>JSON.stringify([file.activeWorkspace,file.stores]))",
    );
    check(
      "NO_DATA_MUTATION",
      "Pagination, disclosure, printing and scope changes preserve all stores",
      before === after,
    );
  } finally {
    console.log("Annual pupil artifacts: " + directory);
    await cdp("Emulation.setEmulatedMedia", { media: "" });
    await cdp("Emulation.clearDeviceMetricsOverride");
    await evaluate(
      "document.getElementById('printRoot')?.remove();document.getElementById('printPageStyle')?.remove();delete globalThis.__EDU_PRINT_TEST__;delete globalThis.__annualPupilAudit;delete globalThis.__showStudentReport;globalThis.__reportSurfaceCleanup?.()",
    );
  }
}

module.exports = run;
if (require.main === module)
  require("./data-integrity.cjs")
    .main({ stage: "annual-karnameh-pagination", runExtra: run })
    .catch((error) => {
      console.error(error.stack || String(error));
      process.exitCode = 2;
    });
