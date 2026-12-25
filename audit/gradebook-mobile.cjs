"use strict";
const { main } = require("./data-integrity.cjs");
async function gradebookSetup() {
  closeModal();
  const school = db.schools[0];
  const classroom = school.classes[0];
  const lesson = classroom.lessons.find(
    (item) =>
      item.gradeMode === "kardanesh" &&
      item.gradingPolicy?.subjectType !== "general",
  );
  if (!lesson) throw Error("Mobile fixture requires a vocational lesson");
  state = {
    ...state,
    view: "lesson",
    schoolId: school.id,
    classId: classroom.id,
    lessonId: lesson.id,
    tab: "grades",
  };
  render();
  return lesson.id;
}
async function measure() {
  await new Promise((resolve) => setTimeout(resolve, 100));
  const root =
    document.querySelector("#modal:not(.hidden) .assessment-editor") ||
    document.querySelector("#lessonGradesArea .assessment-editor");
  if (!root) throw Error("Gradebook is not visible");
  const labels = [...root.querySelectorAll(".assessment-inputs label")];
  const headingsFit = labels.every((label) => {
    const heading = label.querySelector(".assessment-field-heading");
    const name = heading?.querySelector("span");
    const weight = heading?.querySelector(".assessment-field-weight");
    if (!heading || !name || !weight) return false;
    const a = name.getBoundingClientRect(),
      b = weight.getBoundingClientRect();
    return (
      heading.scrollWidth <= heading.clientWidth + 1 &&
      (a.right <= b.left + 1 || b.right <= a.left + 1)
    );
  });
  const touchTargets = [...root.querySelectorAll(".grade-clear")].every(
    (button) => {
      const box = button.getBoundingClientRect();
      return box.width >= 44 && box.height >= 44;
    },
  );
  const fieldsFit = labels.every(
    (label) => label.scrollWidth <= label.clientWidth + 1,
  );
  const compactMobile =
    window.innerWidth > 700 ||
    [...root.querySelectorAll(".assessment-student")].every(
      (row) => row.getBoundingClientRect().height <= 195,
    );
  const usableInputs = [...root.querySelectorAll("[data-grade]")].every(
    (input) => input.getBoundingClientRect().width >= 96,
  );
  const resultSeparated = [
    ...root.querySelectorAll(".assessment-student"),
  ].every((row) => {
    const inputs = row
      .querySelector(".assessment-inputs")
      .getBoundingClientRect();
    const result = row
      .querySelector(".gradebook-result")
      .getBoundingClientRect();
    return (
      (result.top >= inputs.bottom ||
        result.right <= inputs.left ||
        result.left >= inputs.right) &&
      result.bottom <= row.getBoundingClientRect().bottom
    );
  });
  const passMark = root.querySelector(".gradebook-title .gradebook-pass-mark");
  const markBox = passMark?.getBoundingClientRect();
  const titleBox = root
    .querySelector(".gradebook-title h3")
    .getBoundingClientRect();
  return {
    headingsFit,
    touchTargets,
    fieldsFit,
    compactMobile,
    usableInputs,
    resultSeparated,
    passMarkFits:
      !!passMark &&
      !!passMark.querySelector("bdi").textContent &&
      passMark.scrollWidth <= passMark.clientWidth + 1 &&
      markBox.height <= 20 &&
      (markBox.right <= titleBox.left + 1 ||
        titleBox.right <= markBox.left + 1) &&
      markBox.top < titleBox.bottom &&
      titleBox.top < markBox.bottom,
    geometry: Object.fromEntries(
      [
        ".assessment-student",
        ".gradebook-student",
        ".assessment-inputs",
        ".gradebook-result",
      ].map((selector) => [
        selector,
        root.querySelector(selector).getBoundingClientRect().height,
      ]),
    ),
    rootFits: root.scrollWidth <= root.clientWidth + 1,
  };
}
async function prepareGradeTyping(selector) {
  const nextFrame = () =>
    new Promise((resolve) => requestAnimationFrame(resolve));
  let editor, input;
  for (let frame = 0; frame < 80 && !input; frame++) {
    await nextFrame();
    editor = document.querySelector(selector);
    input = [...(editor?.querySelectorAll('input[data-grade="1"]') || [])].find(
      (field) =>
        field.isConnected &&
        !field.disabled &&
        !field.readOnly &&
        field.getClientRects().length,
    );
  }
  if (!input) throw Error("No editable grade field for " + selector);
  const {
    field,
    class: classId,
    lesson: lessonId,
    student,
    pod,
  } = input.dataset;
  const periodId = EduV24.getReportContext().id,
    annualField = EduAcademicYearModel.gradeField(field),
    note = input.parentElement.querySelector(".grade-note");
  const stored = async () => {
    const classroom = await new Promise((resolve, reject) => {
      const request = EduV24.test
        .getConnection()
        .transaction("records")
        .objectStore("records")
        .get(periodId + "|class:" + classId);
      request.onsuccess = () => resolve(request.result?.value);
      request.onerror = () => reject(request.error);
    });
    const record = classroom.lessons.find((item) => item.id === lessonId);
    if (pod)
      return record.poudmans.find((item) => item.id === pod).podScores?.[
        student
      ]?.[field];
    if (annualField)
      return record.assessmentScores[annualField.slot]?.[student]?.[
        annualField.field
      ];
    return record.kardaneshScores?.[student]?.[field];
  };
  const original = await stored(),
    expected = pod
      ? original === 2.5
        ? "3.5"
        : "2.5"
      : original === 17
        ? "18"
        : "17",
    header = document.getElementById("saveStatus"),
    modalBody = editor.closest("#modalBody");
  input.scrollIntoView({ block: "center", behavior: "instant" });
  input.focus({ preventScroll: true });
  const read = () => ({
    focused: document.activeElement === input && input.isConnected,
    top: input.getBoundingClientRect().top,
    pageScroll: window.scrollY,
    modalScroll: modalBody?.scrollTop ?? 0,
    value: input.value,
    invalid: input.getAttribute("aria-invalid"),
    note: note.textContent,
    noteGap:
      note.getBoundingClientRect().top - input.getBoundingClientRect().bottom,
    noteBackground: getComputedStyle(note).backgroundColor,
    state: note.dataset.state,
    header: !header.hidden ? header.textContent : "",
    modal:
      modalBody?.querySelector("[data-modal-save-feedback]:not([hidden])")
        ?.textContent || "",
  });
  let before,
    previous,
    stableFrames = 0;
  for (let frame = 0; frame < 80; frame++) {
    if (!input.isConnected)
      throw Error("Grade field was replaced: " + selector);
    if (document.activeElement !== input) {
      input.focus({ preventScroll: true });
    }
    await nextFrame();
    const current = read();
    if (
      current.focused &&
      previous?.focused &&
      Math.abs(current.top - previous.top) <= 1 &&
      Math.abs(current.pageScroll - previous.pageScroll) <= 1 &&
      Math.abs(current.modalScroll - previous.modalScroll) <= 1
    )
      stableFrames++;
    else stableFrames = 0;
    if (stableFrames === 2) {
      before = current;
      break;
    }
    previous = current;
  }
  if (!before) throw Error("Grade field focus did not settle: " + selector);
  const notices = new Set([before.header, before.modal].filter(Boolean));
  const observer = new MutationObserver(() => {
    const { header, modal } = read();
    if (header) notices.add(header);
    if (modal) notices.add(modal);
  });
  const observed = {
    attributes: true,
    attributeFilter: ["hidden"],
    childList: true,
    subtree: true,
  };
  observer.observe(header, observed);
  if (modalBody) observer.observe(modalBody, observed);
  window.__gradeTypingProbe = {
    input,
    read,
    async finish() {
      observer.disconnect();
      return {
        before,
        after: read(),
        stored: await stored(),
        notices: [...notices],
      };
    },
  };
  return { expected, contextual: !!input.dataset.assessmentContext };
}
async function checkGradeTyping(
  { cdp, evaluate, cases, delay },
  selector,
  mode,
) {
  await cdp("Emulation.setDeviceMetricsOverride", {
    width: 390,
    height: 900,
    deviceScaleFactor: 1,
    mobile: true,
  });
  const { expected, contextual } = await evaluate(
    "(" + prepareGradeTyping.toString() + ")(" + JSON.stringify(selector) + ")",
  );
  const states = [];
  await cdp("Input.insertText", { text: "99" });
  const invalid = await evaluate("__gradeTypingProbe.read()");
  states.push(invalid);
  if (mode !== "module") {
    await evaluate("__gradeTypingProbe.input.select()");
    await cdp("Input.insertText", { text: "۱۹٫۱۲۳۴۵۶۷" });
    const format = await evaluate(`(() => {
      const { input, read } = __gradeTypingProbe;
      const range = document.createRange();
      range.selectNodeContents(input.parentElement.querySelector(".grade-note"));
      return {
        ...read(),
        lines: new Set([...range.getClientRects()].map((rect) => rect.top)).size,
      };
    })()`);
    cases.push({
      id: "GRADE_VALIDATION_COPY_390_" + mode,
      name: "Grade errors are short and the precision hint fits on one line",
      pass:
        invalid.note === "خارج از بازهٔ ۰ تا ۲۰" &&
        format.invalid === "true" &&
        format.state === "error" &&
        format.note === "۰ تا ۲۰ · حداکثر ۶ اعشار" &&
        format.lines === 1,
      observed: { invalid, format },
    });
  }
  await evaluate("__gradeTypingProbe.input.select()");
  for (const text of expected) {
    await cdp("Input.insertText", { text });
    states.push(await evaluate("__gradeTypingProbe.read()"));
  }
  for (let attempt = 0; attempt < 160; attempt++) {
    if (await evaluate("__gradeTypingProbe.read().state === 'saved'")) break;
    await delay(25);
  }
  const { before, after, stored, notices } = await evaluate(
    "__gradeTypingProbe.finish()",
  );
  const stable = [before, ...states, after].every(
    (state) =>
      state.focused &&
      Math.abs(state.top - before.top) <= 1 &&
      Math.abs(state.pageScroll - before.pageScroll) <= 1 &&
      Math.abs(state.modalScroll - before.modalScroll) <= 1 &&
      !state.header &&
      !state.modal,
  );
  cases.push({
    id: "GRADE_TYPING_390_" + mode,
    name: "Typing and autosave keep the grade field steady and show feedback beside it",
    pass:
      stable &&
      notices.length === 0 &&
      (mode !== "modal" || contextual) &&
      invalid.value === "99" &&
      invalid.invalid === "true" &&
      invalid.state === "error" &&
      !!invalid.note &&
      invalid.noteGap >= 6 &&
      invalid.noteBackground !== after.noteBackground &&
      states
        .slice(1)
        .some((state) => state.state === "pending" && state.note) &&
      after.value === expected &&
      after.invalid === "false" &&
      after.state === "saved" &&
      !!after.note &&
      stored === Number(expected),
    observed: { contextual, before, states, after, stored, notices },
  });
  const selection = () =>
    evaluate(`(() => {
      const { input } = __gradeTypingProbe;
      return {
        focused: document.activeElement === input,
        start: input.selectionStart,
        end: input.selectionEnd,
        value: input.value,
      };
    })()`);
  const point = await evaluate(`(() => {
    const { input } = __gradeTypingProbe;
    input.blur();
    input.scrollIntoView({ block: "center", behavior: "instant" });
    const box = input.getBoundingClientRect();
    return {
      x: Math.round(box.x + box.width / 2),
      y: Math.round(box.y + box.height / 2),
    };
  })()`);
  await cdp("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [point],
  });
  await cdp("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await delay(350);
  const touch = await selection();
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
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
  await evaluate("new Promise((resolve) => requestAnimationFrame(resolve))");
  const mouse = await selection();
  await evaluate(`(() => {
    const { input } = __gradeTypingProbe;
    input.blur();
    input.focus({ preventScroll: true });
  })()`);
  const focus = await selection();
  await cdp("Emulation.setTouchEmulationEnabled", {
    enabled: true,
    maxTouchPoints: 5,
  });
  cases.push({
    id: "GRADE_SELECTION_" + mode,
    name: "Touch, click and focus keep the current grade selected for replacement",
    pass: [touch, mouse, focus].every(
      (state) =>
        state.focused &&
        state.value === expected &&
        state.start === 0 &&
        state.end === expected.length,
    ),
    observed: { expected, touch, mouse, focus },
  });
}
async function preparePrecisionRounding() {
  const { classId } = state,
    lessonId = uid();
  goClass(classId);
  await EduV24.course.open("", {
    id: lessonId,
    name: "Precision rounding layout fixture",
    teacher: "",
    periodsPerWeek: 2,
    gradeMode: "kardanesh",
    kardaneshScores: {},
    poudmans: [],
    gradingPolicy: {
      ...EduPolicy.defaults("dual", db.settings.academicYear),
      subjectType: "vocational",
      dualConfigurable: true,
      practicalWeight: 0.000001,
    },
  });
  await EduV24.course.save();
  goLesson(lessonId);
  setTab("grades");
}
async function checkPrecisionRounding({ cdp, evaluate, cases, delay }) {
  await cdp("Emulation.setDeviceMetricsOverride", {
    width: 320,
    height: 900,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await evaluate("(" + preparePrecisionRounding.toString() + ")()");
  const field = (kind) =>
    `document.querySelector('#lessonGradesArea .assessment-student input[data-field$="${kind}"]')`;
  await evaluate(`window.scrollTo({ top: 0, behavior: 'instant' });
    ${field("Practical")}.focus({ preventScroll: true });`);
  await cdp("Input.insertText", { text: "20" });
  const before = await evaluate(`(async () => {
    const active = ${field("Theory")};
    window.scrollTo({ top: 0, behavior: 'instant' });
    active.focus({ preventScroll: true });
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const box = active.getBoundingClientRect();
    return { top: box.top, scroll: window.scrollY, visible: box.top >= 0 && box.bottom <= innerHeight };
  })()`);
  await cdp("Input.insertText", { text: "13.999999" });
  await delay(700);
  const observed = await evaluate(`(() => {
    const active = ${field("Theory")};
    const row = active.closest('.assessment-student');
    const final = row.querySelector('[data-assessment-final]');
    const status = row.querySelector('[data-assessment-status]');
    const note = row.querySelector('[data-assessment-rounding]');
    const passMark = row.closest('.gradebook').querySelector('.gradebook-pass-mark bdi');
    const statusText = document.createRange();
    statusText.selectNodeContents(status);
    return {
      focused: active === document.activeElement,
      top: active.getBoundingClientRect().top,
      scroll: window.scrollY,
      saved: active.parentElement.querySelector('.grade-note').dataset.state,
      visibleRaw: [${field("Practical")}.value, active.value],
      weights: [...row.querySelectorAll('.assessment-field-weight bdi')].map((badge) => badge.textContent),
      final: final.textContent,
      status: status.textContent,
      fullReason: status.title,
      statusOnOneLine: statusText.getClientRects().length === 1,
      passMark: passMark.textContent,
      note: note.textContent,
      height: row.getBoundingClientRect().height,
      fits: [row, final, status, note, document.documentElement].every((item) => item.scrollWidth <= item.clientWidth + 1),
    };
  })()`);
  cases.push({
    id: "GRADE_MOBILE_320_PRECISE_FALLBACK",
    name: "Fractional weights and a long unrounded score remain visible at 320 pixels",
    pass:
      before.visible &&
      observed.focused &&
      Math.abs(observed.top - before.top) <= 1 &&
      Math.abs(observed.scroll - before.scroll) <= 1 &&
      observed.saved === "saved" &&
      observed.visibleRaw.join() === "20,13.999999" &&
      observed.weights.join() === "۰٫۰۰۰۰۰۱٪,۹۹٫۹۹۹۹۹۹٪" &&
      Number(observed.final) === 13.99999906000001 &&
      observed.status === "نیازمند جبران" &&
      observed.statusOnOneLine &&
      observed.fullReason.includes("کمتر از 14") &&
      observed.passMark === "۱۴" &&
      observed.note === "بدون گردکردن" &&
      observed.height < 230 &&
      observed.fits,
    observed: { ...observed, before },
  });
}
if (require.main === module)
  main({
    stage: "gradebook-mobile-layout",
    runExtra: async ({ cdp, evaluate, cases, delay }) => {
      await require("./browser-ready.cjs")({ cdp, evaluate, delay });
      const lessonId = await evaluate("(" + gradebookSetup.toString() + ")()");
      for (const modal of [false, true]) {
        await cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
        if (modal)
          await evaluate(
            "openBulkScoreModal(" + JSON.stringify(lessonId) + ")",
          );
        for (const width of [
          320, 360, 390, 430, 600, 700, 701, 768, 820, 900, 1024, 1280, 1440,
          1920,
        ]) {
          await cdp("Emulation.setDeviceMetricsOverride", {
            width,
            height: 900,
            deviceScaleFactor: 1,
            mobile: width < 700,
          });
          const observed = await evaluate("(" + measure.toString() + ")()");
          if (width >= 701 && width <= 1100)
            observed.singleColumn = await evaluate(
              "getComputedStyle((document.querySelector('#modal:not(.hidden) .assessment-editor') || document.querySelector('#lessonGradesArea .assessment-editor')).querySelector('.assessment-students')).gridTemplateColumns.split(' ').length === 1",
            );
          cases.push({
            id: "GRADE_MOBILE_" + width + "_" + (modal ? "modal" : "page"),
            name: "Grade headers and touch targets fit " + width,
            pass: Object.values(observed).every(Boolean),
            observed,
          });
        }
        await cdp("Emulation.setTouchEmulationEnabled", {
          enabled: true,
          maxTouchPoints: 5,
        });
        for (const [width, height] of [
          [768, 1024],
          [820, 1180],
          [1024, 768],
          [1180, 820],
          [1280, 800],
          [1366, 1024],
        ]) {
          await cdp("Emulation.setDeviceMetricsOverride", {
            width,
            height,
            deviceScaleFactor: 1,
            mobile: true,
          });
          const observed = await evaluate("(" + measure.toString() + ")()");
          const tablet = await evaluate(`(() => {
            const root = document.querySelector('#modal:not(.hidden) .assessment-editor') || document.querySelector('#lessonGradesArea .assessment-editor');
            const columns = getComputedStyle(root.querySelector('.assessment-students')).gridTemplateColumns.split(' ').length;
            return { touch: matchMedia('(pointer: coarse)').matches, columnsFit: columns === 1 };
          })()`);
          cases.push({
            id:
              "GRADE_TABLET_" +
              width +
              "x" +
              height +
              "_" +
              (modal ? "modal" : "page"),
            name: "Touch tablet grade layout in portrait and landscape",
            pass:
              Object.values(observed).every(Boolean) &&
              tablet.touch &&
              tablet.columnsFit,
            observed: { ...observed, ...tablet },
          });
        }
        const editor = modal
          ? "#modalBody .assessment-editor"
          : "#lessonGradesArea .assessment-editor";
        if (modal) {
          await evaluate(
            `document.querySelector('#modalBody .assessment-navigation [aria-pressed="true"]').click()`,
          );
          for (let attempt = 0; attempt < 160; attempt++) {
            if (
              await evaluate(
                "!!document.querySelector('#modalBody [data-assessment-context]')",
              )
            )
              break;
            await delay(25);
          }
        }
        await checkGradeTyping(
          { cdp, evaluate, cases, delay },
          editor,
          modal ? "modal" : "page",
        );
      }
      await evaluate(`(() => {
        closeModal();
        const classroom = getClassObj(state.schoolId, state.classId);
        const lesson = classroom.lessons.find((item) => item.gradingPolicy?.method === 'modular' && !EduPolicy.unitBased(item.gradingPolicy));
        if (!lesson) throw Error('Grade fixture needs a modular subject');
        goLesson(lesson.id);
        setTab('grades');
      })()`);
      await checkGradeTyping(
        { cdp, evaluate, cases, delay },
        "#lessonGradesArea .module-simple",
        "module",
      );
      await checkPrecisionRounding({ cdp, evaluate, cases, delay });
      await evaluate("delete window.__gradeTypingProbe");
    },
  }).catch((error) => {
    console.error(error);
    process.exitCode = 2;
  });
