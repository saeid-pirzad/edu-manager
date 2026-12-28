"use strict";

// Interaction regression for deferred grade rows. Real Tab events, ordinary
// search/edit/print paths, and an isolated synthetic class beyond the eager 50.
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");

async function setupVisibility() {
  closeModal();
  await EduV24.test.settle();
  if (EduV24.getReportContext().pendingDrafts)
    throw Error("The visibility audit requires a settled fixture");
  const saved = structuredClone(db),
    savedState = structuredClone(state),
    savedPrintTest = globalThis.__EDU_PRINT_TEST__,
    classId = "visibility-class",
    lessonId = "visibility-unit-lesson",
    students = Array.from({ length: 120 }, (_, index) => ({
      id: "visibility-student-" + String(index + 1).padStart(3, "0"),
      name: "هنرجوی آزمایشی " + String(index + 1).padStart(3, "0"),
      code: String(index + 1).padStart(3, "0"),
    }));
  globalThis.__gradeVisibilityCleanup = async () => {
    if (EduV24.getReportContext().pendingDrafts) await EduV24.discardDrafts();
    closeModal();
    document.getElementById("printRoot")?.remove();
    document.getElementById("printPageStyle")?.remove();
    if (globalThis.__gradeVisibilityOnBeforePrint)
      window.removeEventListener(
        "beforeprint",
        globalThis.__gradeVisibilityOnBeforePrint,
      );
    delete globalThis.__gradeVisibilityOnBeforePrint;
    delete globalThis.__gradeVisibilityBeforePrint;
    if (savedPrintTest === undefined) delete globalThis.__EDU_PRINT_TEST__;
    else globalThis.__EDU_PRINT_TEST__ = savedPrintTest;
    db = structuredClone(saved);
    await saveDB({ action: "Restore isolated visibility fixture" });
    state = structuredClone(savedState);
    render();
    await EduV24.test.settle();
    const restored = JSON.stringify(db) === JSON.stringify(saved);
    delete globalThis.__gradeVisibility;
    delete globalThis.__gradeVisibilityCleanup;
    return { restored, pendingDrafts: EduV24.getReportContext().pendingDrafts };
  };
  const school = db.schools[0];
  if (!school)
    throw Error("The visibility audit needs the synthetic school fixture");
  school.classes.push({
    id: classId,
    name: "کلاس آزمایشی ردیف‌های بلند",
    students,
    archivedStudents: [],
    lessons: [
      {
        id: lessonId,
        name: "درس آزمایشی دو پودمان و چهار واحد کار",
        gradeMode: "standard",
        gradingPolicy: {
          ...EduPolicy.defaults("modular", EduV24.getReportContext().year),
          version: 2,
          modularScope: "unit",
          unitCount: 2,
          confirmed: true,
          code: "VISIBILITY-UNIT",
        },
        kardaneshScores: {},
        poudmans: [0, 1].map((pod) => ({
          id: "visibility-pod-" + pod,
          name: "پودمان " + (pod + 1),
          podScores: {},
          units: [0, 1].map((unit) => ({
            id: "visibility-unit-" + pod + "-" + unit,
            name: "واحد کار " + (unit + 1),
            unitScores: {},
            competencyScores: {},
          })),
        })),
      },
    ],
  });
  await saveDB({ action: "Synthetic deferred grade-row interaction fixture" });
  goSchools();
  const classroom = () =>
      db.schools[0].classes.find((item) => item.id === classId),
    lesson = () => classroom().lessons.find((item) => item.id === lessonId),
    root = () => document.querySelector("#modalBody .unit-gradebook"),
    field = (number, component = "m") =>
      root().querySelector(
        '[data-student="visibility-student-' +
          String(number).padStart(3, "0") +
          '"][data-field="' +
          component +
          '"]',
      ),
    tick = async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      for (let frame = 0; frame < 4; frame++)
        await new Promise(requestAnimationFrame);
    },
    select = (selector, index) => {
      const picker = root().querySelector(selector);
      picker.selectedIndex = index;
      picker.dispatchEvent(new Event("change", { bubbles: true }));
    };
  globalThis.__gradeVisibility = {
    classroom,
    lesson,
    root,
    field,
    tick,
    select,
    open: async () => {
      closeModal();
      const opened = showModal(
        "آزمون ردیف‌های بزرگ نمره",
        EduV24.course.table(classroom(), lesson(), null, true),
      );
      await tick();
      if (!opened || !root())
        throw Error("The synthetic grade modal did not open");
    },
    search: async (value) => {
      const search = root().querySelector("[data-assessment-search]");
      search.focus();
      search.value = value;
      search.dispatchEvent(new Event("input", { bubbles: true }));
      await tick();
    },
  };
  await globalThis.__gradeVisibility.open();
  return { students: students.length };
}

async function run(env) {
  const { cdp, evaluate, cases } = env,
    check = (id, name, pass, observed) =>
      cases.push({
        id: "GRADE_VISIBILITY_" + id,
        name,
        pass: !!pass,
        observed,
      }),
    page = (fn, ...args) =>
      evaluate(`(${fn})(${args.map((arg) => JSON.stringify(arg)).join(",")})`),
    tab = async (backward = false) => {
      for (const type of ["keyDown", "keyUp"])
        await cdp("Input.dispatchKeyEvent", {
          type,
          key: "Tab",
          code: "Tab",
          windowsVirtualKeyCode: 9,
          nativeVirtualKeyCode: 9,
          modifiers: backward ? 8 : 0,
        });
      await evaluate("globalThis.__gradeVisibility.tick()");
    };
  try {
    await evaluate(`(${setupVisibility})()`);
    for (const width of [390, 1280]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: width < 700,
      });
      await page(async () => {
        await globalThis.__gradeVisibility.search("");
        globalThis.__gradeVisibility
          .field(1)
          .scrollIntoView({ block: "center" });
        await globalThis.__gradeVisibility.tick();
      });
      const initial = await page(() => {
        const rows = [
          ...globalThis.__gradeVisibility
            .root()
            .querySelectorAll(".assessment-student"),
        ];
        return {
          rows: rows.length,
          eager: getComputedStyle(rows[49]).contentVisibility,
          deferred: getComputedStyle(rows[50]).contentVisibility,
          firstHeight: rows[0].getBoundingClientRect().height,
          intrinsic: getComputedStyle(rows[50]).containIntrinsicBlockSize,
          fields: globalThis.__gradeVisibility
            .root()
            .querySelectorAll("input[data-grade]").length,
        };
      });
      check(
        "SCREEN_POLICY_" + width,
        "All 120 grade rows stay in DOM; layout deferral starts after row 50",
        initial.rows === 120 &&
          initial.fields === 240 &&
          initial.eager === "visible" &&
          initial.deferred === "auto",
        initial,
      );
      const search = await page(async () => {
        await globalThis.__gradeVisibility.search("هنرجوی آزمایشی 120");
        const visible = [
            ...globalThis.__gradeVisibility
              .root()
              .querySelectorAll(".assessment-student"),
          ].filter((row) => !row.hidden),
          target = globalThis.__gradeVisibility.field(120);
        target.focus();
        target.scrollIntoView({ block: "nearest" });
        await globalThis.__gradeVisibility.tick();
        const bounds = target.getBoundingClientRect(),
          body = document.getElementById("modalBody").getBoundingClientRect();
        return {
          count: visible.length,
          name: visible[0]?.dataset.assessmentName,
          focused: document.activeElement === target,
          visibleField:
            bounds.width > 0 &&
            bounds.height > 0 &&
            bounds.bottom > body.top &&
            bounds.top < body.bottom,
          lastHeight: visible[0]?.getBoundingClientRect().height,
          noResults: !globalThis.__gradeVisibility
            .root()
            .querySelector(".gradebook-no-results").hidden,
        };
      });
      check(
        "SEARCH_LAST_" + width,
        "Search reveals and focuses a previously off-screen last student",
        search.count === 1 &&
          search.name === "هنرجوی آزمایشی 120" &&
          search.focused &&
          search.visibleField &&
          !search.noResults,
        search,
      );
      await page(async () => {
        await globalThis.__gradeVisibility.search("");
        const middle = globalThis.__gradeVisibility.field(70);
        middle.focus();
        middle.scrollIntoView({ block: "center" });
        await globalThis.__gradeVisibility.tick();
      });
      await tab();
      const forward = await page(() => ({
        student: document.activeElement.dataset.student,
        field: document.activeElement.dataset.field,
        inModal: !!document.activeElement.closest("#modalBody"),
      }));
      await tab();
      const nextRow = await page(() => ({
        student: document.activeElement.dataset.student,
        field: document.activeElement.dataset.field,
      }));
      await tab(true);
      await tab(true);
      const backward = await page(() => ({
        student: document.activeElement.dataset.student,
        field: document.activeElement.dataset.field,
        inModal: !!document.activeElement.closest("#modalBody"),
      }));
      check(
        "MIDDLE_TAB_" + width,
        "Native Tab and Shift+Tab traverse middle fields and the next row without jumping to dialog edges",
        forward.student === "visibility-student-070" &&
          backward.student === "visibility-student-070" &&
          forward.field === "c" &&
          backward.field === "m" &&
          nextRow.student === "visibility-student-071" &&
          nextRow.field === "m" &&
          forward.inModal &&
          backward.inModal,
        { forward, nextRow, backward },
      );
      await page(async () => {
        globalThis.__gradeVisibility.field(120, "c").focus();
        await globalThis.__gradeVisibility.tick();
      });
      await tab();
      const wrappedFirst = await page(
        () => document.activeElement.id === "modalClose",
      );
      await tab(true);
      const wrappedLast = await page(
        () =>
          document.activeElement ===
          globalThis.__gradeVisibility.field(120, "c"),
      );
      check(
        "EDGE_WRAP_" + width,
        "The last and first controls wrap within the modal using real keyboard events",
        wrappedFirst && wrappedLast,
        { wrappedFirst, wrappedLast },
      );
    }
    await page(async () => {
      await globalThis.__gradeVisibility.search("");
      globalThis.__EDU_PRINT_TEST__ = true;
      if (!(await EduV24.printReport()))
        throw Error("Grade print preparation failed");
    });
    await cdp("Emulation.setEmulatedMedia", { media: "print" });
    const printed = await page(() => {
      const root = document.getElementById("printRoot"),
        rows = [...root.querySelectorAll(".assessment-student")];
      return {
        rows: rows.length,
        names: new Set(rows.map((row) => row.querySelector("h4")?.textContent))
          .size,
        allLaidOut: rows.every((row) => row.getBoundingClientRect().height > 0),
        allEager: rows.every(
          (row) => getComputedStyle(row).contentVisibility === "visible",
        ),
        last: rows.at(-1)?.querySelector("h4")?.textContent,
        noFormFields: !root.querySelector("input,select"),
      };
    });
    check(
      "PRINT_ALL_ROWS",
      "Print preparation lays out every grade row, including the deferred tail",
      printed.rows === 120 &&
        printed.names === 120 &&
        printed.allLaidOut &&
        printed.allEager &&
        printed.last === "هنرجوی آزمایشی 120" &&
        printed.noFormFields,
      printed,
    );
    await page(() => {
      globalThis.__gradeVisibilityBeforePrint = null;
      globalThis.__gradeVisibilityOnBeforePrint = () => {
        const rows = [
          ...document.querySelectorAll("#printRoot .assessment-student"),
        ];
        globalThis.__gradeVisibilityBeforePrint = {
          rows: rows.length,
          eager: rows.every(
            (row) => getComputedStyle(row).contentVisibility === "visible",
          ),
          last: rows.at(-1)?.querySelector("h4")?.textContent,
        };
      };
      window.addEventListener(
        "beforeprint",
        globalThis.__gradeVisibilityOnBeforePrint,
        { once: true },
      );
    });
    const pdf = await cdp("Page.printToPDF", {
        preferCSSPageSize: true,
        printBackground: true,
      }),
      bytes = Buffer.from(pdf.data, "base64"),
      pages = (bytes.toString("latin1").match(/\/Type\s*\/Page\b/g) || [])
        .length,
      output = path.join(
        fs.mkdtempSync(path.join(os.tmpdir(), "edu-grade-visibility-")),
        "grades-120.pdf",
      );
    fs.writeFileSync(output, bytes);
    const printLifecycle = await page(() => {
      const observed = {
        before: globalThis.__gradeVisibilityBeforePrint,
        cleanedAfter: !document.getElementById("printRoot"),
      };
      delete globalThis.__gradeVisibilityBeforePrint;
      return observed;
    });
    check(
      "PRINT_PDF",
      "The real PDF receives every grade row after beforeprint validation and cleans its print copy afterward",
      bytes.subarray(0, 5).toString() === "%PDF-" &&
        pages >= 2 &&
        printLifecycle.before?.rows === 120 &&
        printLifecycle.before?.eager &&
        printLifecycle.before?.last === "هنرجوی آزمایشی 120" &&
        printLifecycle.cleanedAfter,
      { pages, bytes: bytes.length, output, printLifecycle },
    );
    await cdp("Emulation.setEmulatedMedia", { media: "" });
    const draft = await page(async () => {
      const v = globalThis.__gradeVisibility;
      v.root().querySelector("[data-grade-edit-action]").click();
      const target = v.field(120);
      target.value = "99";
      target.dispatchEvent(new Event("input", { bubbles: true }));
      await EduV24.test.settle();
      const before = EduV24.test
          .getState()
          .drafts.filter((item) => item.sid === "visibility-student-120"),
        originalText = v.field(120).value;
      v.select("[data-unit-picker]:not([hidden])", 1);
      await v.tick();
      const secondUnitEmpty = v.field(120).value === "";
      v.select("[data-module-picker]", 1);
      await v.tick();
      const secondModuleEmpty = v.field(120).value === "";
      v.select("[data-module-picker]", 0);
      v.select("[data-unit-picker]:not([hidden])", 0);
      await v.tick();
      const after = EduV24.test
        .getState()
        .drafts.filter((item) => item.sid === "visibility-student-120");
      return {
        draftBefore: before.length,
        draftAfter: after.length,
        sameDraft: JSON.stringify(before) === JSON.stringify(after),
        secondUnitEmpty,
        secondModuleEmpty,
        recoveredText:
          v.field(120).value === originalText && originalText === "99",
        stillInvalid: v.field(120).getAttribute("aria-invalid") === "true",
        editing:
          v.root().dataset.gradeMode === "edit" && !v.field(120).readOnly,
        allRows: v.root().querySelectorAll(".assessment-student").length,
        savedEmpty: v
          .lesson()
          .poudmans.every((pod) =>
            pod.units.every(
              (unit) => !unit.competencyScores?.["visibility-student-120"],
            ),
          ),
      };
    });
    check(
      "UNIT_MODULE_DRAFT",
      "Switching unit and module preserves the off-screen student's invalid draft and its exact scope",
      draft.draftBefore === 1 &&
        draft.draftAfter === 1 &&
        draft.sameDraft &&
        draft.secondUnitEmpty &&
        draft.secondModuleEmpty &&
        draft.recoveredText &&
        draft.stillInvalid &&
        draft.editing &&
        draft.allRows === 120 &&
        draft.savedEmpty,
      draft,
    );
    await page(() => {
      const v = globalThis.__gradeVisibility;
      v.snapshot = () => ({
        value: v.field(120).value,
        drafts: EduV24.test
          .getState()
          .drafts.map(({ sid, pid, uid, value, error }) => ({
            sid,
            pid,
            uid,
            value,
            error,
          })),
        grades: JSON.stringify(v.lesson().poudmans),
      });
      v.beforeKeyboard = v.snapshot();
      v.field(120).focus();
    });
    await tab();
    await tab();
    await page(() => {
      const modal = document.getElementById("modal");
      const controls = [
        ...modal.querySelectorAll(
          "button,input,select,textarea,a[href],[tabindex]",
        ),
      ].filter(
        (element) =>
          element.tabIndex >= 0 &&
          !element.matches(":disabled") &&
          !element.closest("[hidden],[inert]") &&
          element.getClientRects().length &&
          getComputedStyle(element).visibility !== "hidden",
      );
      globalThis.__gradeVisibility.lastEditableControl = controls.at(-1);
      globalThis.__gradeVisibility.lastEditableControl.focus();
    });
    await tab();
    const editWrappedFirst = await page(
      () => document.activeElement.id === "modalClose",
    );
    await tab(true);
    const editKeyboard = await page(async () => {
      await EduV24.test.settle();
      const v = globalThis.__gradeVisibility;
      return {
        wrappedLast: document.activeElement === v.lastEditableControl,
        unchanged:
          JSON.stringify(v.snapshot()) === JSON.stringify(v.beforeKeyboard),
        value: v.field(120).value,
        pending: EduV24.getReportContext().pendingDrafts,
      };
    });
    check(
      "EDIT_TAB_PRESERVES_GRADES",
      "Tab navigation and both dialog boundary wraps preserve the edited grade draft and saved scores",
      editWrappedFirst &&
        editKeyboard.wrappedLast &&
        editKeyboard.unchanged &&
        editKeyboard.value === "99" &&
        editKeyboard.pending === 1,
      { editWrappedFirst, ...editKeyboard },
    );
  } finally {
    await cdp("Emulation.setEmulatedMedia", { media: "" });
    const restored = await evaluate("globalThis.__gradeVisibilityCleanup?.()");
    if (restored)
      check(
        "CLEANUP",
        "The interaction audit restores its original database and leaves no pending drafts",
        restored.restored && restored.pendingDrafts === 0,
        restored,
      );
  }
}

module.exports = { run };
if (require.main === module)
  require("./data-integrity.cjs")
    .main({
      runBaseline: false,
      stage: "deferred-grade-row-search-keyboard-draft-and-print",
      async runExtra(env) {
        await require("./browser-ready.cjs")(env);
        await env.evaluate(`(${require("./flows/matrix.cjs")})()`);
        await env.evaluate(`(async () => {
        db = EduV24.normalizeDB(auditFixture);
        await saveDB({ action: "Synthetic grade visibility fixture" });
        localStorage.setItem("edu-manager:pwa-notice:v1", "seen");
        document.getElementById("pwaWelcomeLater")?.click();
      })()`);
        await run(env);
      },
    })
    .catch((error) => {
      console.error(error.stack || String(error));
      process.exitCode = 2;
    });
