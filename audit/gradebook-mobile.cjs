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
async function enableGradeEditing(evaluate, modal = false) {
  const selector = modal ? "#modalBody" : "#lessonGradesArea";
  await evaluate(`(() => {
    const root = document.querySelector(${JSON.stringify(selector)} + ' [data-grade-mode]');
    if (root?.dataset.gradeMode === 'edit') return;
    root?.querySelector('[data-grade-edit-action]')?.click();
    if (root?.dataset.gradeMode !== 'edit') throw Error('Grade editing could not be enabled: ' + ${JSON.stringify(selector)});
  })()`);
}
async function measure(variant = "vocational") {
  await new Promise((resolve) => setTimeout(resolve, 100));
  const root =
    document.querySelector("#modal:not(.hidden) .gradebook") ||
    document.querySelector("#lessonGradesArea .gradebook");
  if (!root) throw Error("Gradebook is not visible");
  const gradebookWidth = root.getBoundingClientRect().width;
  const gradebookStyle = getComputedStyle(root);
  const gradebookContent =
    root.clientWidth -
    parseFloat(gradebookStyle.paddingLeft) -
    parseFloat(gradebookStyle.paddingRight);
  const expectedInputs = variant === "general" ? 1 : 2;
  const rows = [...root.querySelectorAll(".assessment-student")].filter(
    (row) => row.getClientRects().length,
  );
  const labels = [...root.querySelectorAll(".assessment-inputs label")];
  const headingsFit = labels.every((label) => {
    const heading = label.querySelector(":scope > span");
    if (!heading || heading.scrollWidth > heading.clientWidth + 1) return false;
    if (variant !== "vocational") return true;
    const name = heading?.querySelector("span");
    const weight = heading?.querySelector(".assessment-field-weight");
    if (!name || !weight) return false;
    const a = name.getBoundingClientRect(),
      b = weight.getBoundingClientRect();
    return a.right <= b.left + 1 || b.right <= a.left + 1;
  });
  const fieldsFit = labels.every(
    (label) => label.scrollWidth <= label.clientWidth + 1,
  );
  const rowSizes = rows.map((row) => {
    const inputs = row.querySelector(".assessment-inputs");
    const fields = [...inputs.querySelectorAll("input[data-grade]")];
    const clearButtons = [...inputs.querySelectorAll(".grade-clear")];
    const widths = fields.map((field) => field.getBoundingClientRect().width);
    const heights = fields.map((field) => field.getBoundingClientRect().height);
    const fontSizes = fields.map((field) =>
      Number.parseFloat(getComputedStyle(field).fontSize),
    );
    const clears = clearButtons.map((button) => {
      const { width, height } = button.getBoundingClientRect();
      return { width, height };
    });
    const card = row.getBoundingClientRect();
    const cardStyle = getComputedStyle(row);
    const group = inputs.getBoundingClientRect();
    const result = row
      .querySelector(".gradebook-result")
      .getBoundingClientRect();
    const contentLeft =
      card.left +
      parseFloat(cardStyle.borderLeftWidth) +
      parseFloat(cardStyle.paddingLeft);
    const contentRight =
      card.right -
      parseFloat(cardStyle.borderRightWidth) -
      parseFloat(cardStyle.paddingRight);
    const spansCard = ({ left, right }) =>
      Math.abs(left - contentLeft) <= 1 && Math.abs(right - contentRight) <= 1;
    const resultBelow = result.top >= group.bottom - 1;
    const resultAbove = result.bottom <= group.top + 1;
    return {
      widths,
      heights,
      fontSizes,
      clears,
      card: { width: card.width, height: card.height },
      group: group.width,
      contentWidth: contentRight - contentLeft,
      resultBelow,
      resultAbove,
      resultBeside:
        !resultBelow &&
        !resultAbove &&
        (result.right <= group.left + 1 || result.left >= group.right - 1),
      groupSpansCard: spansCard(group),
      resultSpansCard: spansCard(result),
      fit: [...fields, ...clearButtons].every((field) => {
        const box = field.getBoundingClientRect();
        return (
          box.left >= group.left - 1 &&
          box.right <= group.right + 1 &&
          box.top >= group.top - 1 &&
          box.bottom <= group.bottom + 1
        );
      }),
    };
  });
  const touchTargets = rowSizes.every(
    ({ clears }) =>
      clears.length === expectedInputs &&
      clears.every(({ width, height }) => width >= 44 && height >= 44),
  );
  const compactMobile =
    window.innerWidth > 700 || rowSizes.every(({ card }) => card.height <= 210);
  const minimumWidth =
    expectedInputs === 1
      ? gradebookWidth >= 520
        ? 250
        : 185
      : gradebookWidth < 350
        ? 105
        : gradebookWidth < 610
          ? 144
          : gradebookWidth < 800
            ? 200
            : 245;
  const usableInputs = rowSizes.every(
    ({ widths, heights, fontSizes, group, fit }) =>
      fit &&
      widths.length === expectedInputs &&
      widths.every((width) => width >= minimumWidth && width <= group + 1) &&
      heights.every((height) =>
        window.innerWidth <= 700
          ? Math.abs(height - 44) <= 1
          : height >= 52 && height <= 63,
      ) &&
      fontSizes.every((size) => size >= 19 && size <= 24.5),
  );
  const uniformInputs =
    rowSizes.length > 0 &&
    rowSizes.every(
      ({ widths, heights, card }) =>
        widths.every((width) => Math.abs(width - widths[0]) <= 1) &&
        heights.every(
          (height) => Math.abs(height - rowSizes[0].heights[0]) <= 1,
        ) &&
        Math.abs(card.width - rowSizes[0].card.width) <= 1,
    );
  const stackedUsesSpace = rowSizes.every(
    ({
      widths,
      group,
      resultAbove,
      resultBelow,
      groupSpansCard,
      resultSpansCard,
    }) =>
      widths.reduce((total, width) => total + width, 0) >= group - 16 &&
      (!(resultAbove || resultBelow) || groupSpansCard) &&
      (!resultBelow || resultSpansCard),
  );
  const generalUsesSideLayout =
    window.innerWidth <= 700 ||
    variant !== "general" ||
    gradebookContent < 440 ||
    gradebookContent >= 620 ||
    rowSizes.every(({ resultBeside }) => resultBeside);
  const resultSeparated = rows.every((row) => {
    const inputs = row
      .querySelector(".assessment-inputs")
      .getBoundingClientRect();
    const result = row
      .querySelector(".gradebook-result")
      .getBoundingClientRect();
    return (
      (result.top >= inputs.bottom - 1 ||
        result.bottom <= inputs.top + 1 ||
        result.right <= inputs.left + 1 ||
        result.left >= inputs.right - 1) &&
      result.bottom <= row.getBoundingClientRect().bottom + 1
    );
  });
  const passMark = root.querySelector(".gradebook-title .gradebook-pass-mark");
  const markBox = passMark?.getBoundingClientRect();
  const titleBox = root
    .querySelector(".gradebook-title h3")
    .getBoundingClientRect();
  return {
    headingsFit,
    studentIdentityFits: rows.every((row) => {
      const identity = row.querySelector(".gradebook-student");
      const box = identity.getBoundingClientRect();
      const inputs = row
        .querySelector(".assessment-inputs")
        .getBoundingClientRect();
      return (
        [...identity.children].every((child) => {
          const item = child.getBoundingClientRect();
          return (
            item.left >= box.left - 1 &&
            item.right <= box.right + 1 &&
            item.top >= box.top - 1 &&
            item.bottom <= box.bottom + 1
          );
        }) &&
        (window.innerWidth > 700 || box.bottom <= inputs.top - 6)
      );
    }),
    touchTargets,
    fieldsFit,
    compactMobile,
    usableInputs,
    uniformInputs,
    stackedUsesSpace,
    generalUsesSideLayout,
    resultSeparated,
    passMarkFits:
      variant === "general"
        ? !passMark
        : !!passMark &&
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
    rowSizes,
    rootFits:
      root.scrollWidth <= root.clientWidth + 1 &&
      document.documentElement.scrollWidth <=
        document.documentElement.clientWidth + 1,
  };
}
function checkGradeGrowth(cases, variant, mode, profiles) {
  const phone = profiles.get(320);
  const widePhone = profiles.get(390);
  const tablet = profiles.get(768);
  const desktop = profiles.get(1440);
  const isPaired = variant !== "general";
  const desktopGrowth = isPaired && mode === "page" ? 12 : -1;
  const sameArrangement = tablet?.resultBeside === desktop?.resultBeside;
  cases.push({
    id: "GRADE_SIZE_GROWTH_" + variant + "_" + mode,
    name: "Grade fields visibly grow as the editor gains space",
    pass:
      !!phone &&
      !!widePhone &&
      !!tablet &&
      !!desktop &&
      widePhone.widths[0] - phone.widths[0] >= (isPaired ? 24 : 8) &&
      widePhone.widths[0] >= (isPaired ? 150 : 195) &&
      tablet.widths[0] - phone.widths[0] >= (isPaired ? 56 : 42) &&
      (sameArrangement
        ? desktop.widths[0] - tablet.widths[0] >= desktopGrowth
        : desktop.widths[0] >= tablet.widths[0] * 0.95) &&
      tablet.heights[0] - phone.heights[0] >= 2 &&
      desktop.heights[0] >= tablet.heights[0] &&
      tablet.fontSizes[0] - phone.fontSizes[0] >= 1 &&
      desktop.fontSizes[0] >= tablet.fontSizes[0],
    observed: { phone, widePhone, tablet, desktop },
  });
}
async function prepareGradeLayouts() {
  closeModal();
  const { schoolId, classId } = state;
  const classroom = () => getClassObj(schoolId, classId);
  const create = async (name, changeId, value) => {
    goClass(classId);
    await EduV24.course.open();
    document.getElementById("course_name").value = name;
    const control = document.getElementById(changeId);
    control.value = value;
    control.dispatchEvent(new Event("change", { bubbles: true }));
    await EduV24.course.save();
    return classroom().lessons.find((item) => item.name === name).id;
  };
  const module = classroom().lessons.find(
    (item) =>
      item.gradingPolicy?.method === "modular" &&
      !EduPolicy.unitBased(item.gradingPolicy),
  );
  const general = await create(
    "آزمون چینش درس عمومی",
    "course_subjectType",
    "general",
  );
  const unit = await create("آزمون چینش واحد کار", "course_method", "modular");
  return { general, module: module.id, unit };
}
async function checkGradeLayouts(
  { cdp, evaluate, cases, delay },
  vocationalProfiles,
) {
  const lessons = await evaluate("(" + prepareGradeLayouts.toString() + ")()");
  const widths = [320, 390, 500, 600, 650, 680, 768, 1024, 1440];
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
  for (const [variant, lessonId] of Object.entries(lessons)) {
    await evaluate(`(() => {
      closeModal();
      goLesson(${JSON.stringify(lessonId)});
      setTab('grades');
    })()`);
    for (const modal of [false, true]) {
      const profiles = new Map();
      const mode = modal ? "modal" : "page";
      if (modal)
        await evaluate("openBulkScoreModal(" + JSON.stringify(lessonId) + ")");
      await enableGradeEditing(evaluate, modal);
      for (const width of widths) {
        await cdp("Emulation.setDeviceMetricsOverride", {
          width,
          height: 900,
          deviceScaleFactor: 1,
          mobile: width < 700,
        });
        const observed = await evaluate(
          "(" + measure.toString() + ")(" + JSON.stringify(variant) + ")",
        );
        const field = observed.rowSizes[0];
        const reference = vocationalProfiles.get(mode + width);
        const matchesVocational =
          variant === "general" ||
          (!!field &&
            !!reference &&
            Math.abs(field.heights[0] - reference.heights[0]) <= 1 &&
            Math.abs(field.widths[0] - reference.widths[0]) <= 12);
        const generalUsesSpace =
          variant !== "general" ||
          [500, 600, 650, 680].includes(width) ||
          (!!field &&
            !!reference &&
            field.widths[0] > reference.widths[0] + 30);
        profiles.set(width, field);
        cases.push({
          id: "GRADE_SIZE_" + variant + "_" + width + "_" + mode,
          name: "Grade fields fit this course type and surface",
          pass:
            Object.values(observed).every(Boolean) &&
            matchesVocational &&
            generalUsesSpace,
          observed: {
            ...observed,
            matchesVocational,
            generalUsesSpace,
            reference,
          },
        });
      }
      checkGradeGrowth(cases, variant, mode, profiles);
    }
    if (variant !== "module") {
      await evaluate("closeModal()");
      await enableGradeEditing(evaluate);
      const { expected } = await evaluate(
        "(" +
          prepareGradeTyping.toString() +
          ")('#lessonGradesArea .gradebook', " +
          (variant === "general") +
          ")",
      );
      await checkSlowGradeInput({ cdp, evaluate, cases, delay }, variant);
      await completeGradeInput({ cdp, evaluate, delay }, variant === "general");
      const { after, stored } = await evaluate("__gradeTypingProbe.finish()");
      cases.push({
        id: "GRADE_COMPLETION_" + variant,
        name:
          variant === "general"
            ? "Enter on the last direct grade saves it"
            : "Leaving the work-unit field saves its completed grade",
        pass:
          after.value === expected &&
          after.state === "saved" &&
          stored === Number(expected) &&
          (variant !== "general" || after.focused),
        observed: { after, stored, expected },
      });
    }
  }
  await evaluate("closeModal()");
}
async function prepareGradeTyping(selector, last = false) {
  const nextFrame = () =>
    new Promise((resolve) => requestAnimationFrame(resolve));
  let editor, input;
  for (let frame = 0; frame < 80 && !input; frame++) {
    await nextFrame();
    editor = document.querySelector(selector);
    const fields = [
      ...(editor?.querySelectorAll('input[data-grade="1"]') || []),
    ].filter(
      (field) =>
        field.isConnected &&
        !field.disabled &&
        !field.readOnly &&
        field.getClientRects().length,
    );
    input = last ? fields.at(-1) : fields[0];
  }
  if (!input) throw Error("No editable grade field for " + selector);
  const {
    field,
    class: classId,
    lesson: lessonId,
    student,
    pod,
    unit,
    kind,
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
    if (pod) {
      const module = record.poudmans.find((item) => item.id === pod);
      const scores = unit
        ? module.units.find((item) => item.id === unit)?.competencyScores
        : module.podScores;
      return scores?.[student]?.[field];
    }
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
    stored,
    expected,
    async backupKeepsDraft(value) {
      const snapshot = await EduV24.snapshotInstallation();
      return snapshot.gradeDrafts.some(
        ({ workspace, entries }) =>
          workspace === periodId &&
          entries.some(
            (item) =>
              item.classId === classId &&
              item.lid === lessonId &&
              item.sid === student &&
              item.kind === kind &&
              item.field === field &&
              (item.pid || "") === (pod || "") &&
              (item.uid || "") === (unit || "") &&
              item.value === value &&
              item.review === true,
          ),
      );
    },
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
async function checkSlowGradeInput({ cdp, evaluate, cases, delay }, mode) {
  const original = await evaluate(
    "__gradeTypingProbe.stored().then(value => value ?? null)",
  );
  const modular = mode === "module" || mode === "unit";
  const prefix = String(
    modular ? (original === 4 ? 3 : 4) : original === 2 ? 3 : 2,
  );
  await evaluate("__gradeTypingProbe.input.select()");
  await cdp("Input.insertText", { text: prefix });
  await delay(400);
  const afterPause = await evaluate(
    "__gradeTypingProbe.stored().then(value => value ?? null)",
  );
  const held = await evaluate("__gradeTypingProbe.read()");
  const backupKeptDraft = await evaluate(
    "__gradeTypingProbe.backupKeepsDraft(" + JSON.stringify(prefix) + ")",
  );
  const afterBackup = await evaluate(
    "__gradeTypingProbe.stored().then(value => value ?? null)",
  );
  await cdp("Input.insertText", { text: "1" });
  await delay(400);
  const afterInvalid = await evaluate(
    "__gradeTypingProbe.stored().then(value => value ?? null)",
  );
  const invalid = await evaluate("__gradeTypingProbe.read()");
  cases.push({
    id: "GRADE_SLOW_PREFIX_" + mode,
    name: "A valid focused prefix stays a reviewable draft even through backup and a rejected final value",
    pass:
      held.focused &&
      held.value === prefix &&
      held.invalid === "false" &&
      afterPause === original &&
      backupKeptDraft &&
      afterBackup === original &&
      invalid.focused &&
      invalid.value === prefix + "1" &&
      invalid.invalid === "true" &&
      afterInvalid === original,
    observed: {
      original,
      prefix,
      afterPause,
      held,
      backupKeptDraft,
      afterBackup,
      invalid,
      afterInvalid,
    },
  });
}
async function completeGradeInput(
  { cdp, evaluate, delay },
  enter = false,
  typed = false,
) {
  if (!typed) {
    await evaluate("__gradeTypingProbe.input.select()");
    await cdp("Input.insertText", {
      text: await evaluate("__gradeTypingProbe.expected"),
    });
  }
  if (enter) {
    await cdp("Input.dispatchKeyEvent", {
      type: "rawKeyDown",
      key: "Enter",
      code: "Enter",
      windowsVirtualKeyCode: 13,
    });
    await cdp("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "Enter",
      code: "Enter",
      windowsVirtualKeyCode: 13,
    });
  } else {
    await evaluate("__gradeTypingProbe.input.blur()");
  }
  for (let attempt = 0; attempt < 160; attempt++) {
    if (await evaluate("__gradeTypingProbe.read().state === 'saved'")) break;
    await delay(25);
  }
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
  await checkSlowGradeInput({ cdp, evaluate, cases, delay }, mode);
  await evaluate("__gradeTypingProbe.input.select()");
  const states = [];
  await cdp("Input.insertText", { text: "99" });
  const invalid = await evaluate("__gradeTypingProbe.read()");
  states.push(invalid);
  if (mode !== "module") {
    await evaluate("__gradeTypingProbe.input.select()");
    await cdp("Input.insertText", { text: "۱۹٫۱۲٫۳" });
    const format = await evaluate(`(() => {
      const { input, read } = __gradeTypingProbe;
      const range = document.createRange();
      range.selectNodeContents(input.parentElement.querySelector(".grade-note"));
      return {
        ...read(),
        lines: new Set([...range.getClientRects()].map((rect) => rect.top)).size,
      };
    })()`);
    await evaluate("__gradeTypingProbe.input.select()");
    await cdp("Input.insertText", { text: "۱۹٫۱۲۳۴۵۶۷" });
    const decimal = await evaluate("__gradeTypingProbe.read()");
    cases.push({
      id: "GRADE_VALIDATION_COPY_390_" + mode,
      name: "Vocational grade errors fit on one line and valid decimals truncate",
      pass:
        invalid.note === "خارج از بازهٔ ۰ تا ۲۰" &&
        format.invalid === "true" &&
        format.state === "error" &&
        format.note === "عدد معتبر از ۰ تا ۲۰ وارد کنید." &&
        format.lines === 1 &&
        decimal.value === "19.12" &&
        decimal.invalid !== "true",
      observed: { invalid, format, decimal },
    });
  }
  await evaluate("__gradeTypingProbe.input.select()");
  for (const text of expected) {
    await cdp("Input.insertText", { text });
    states.push(await evaluate("__gradeTypingProbe.read()"));
  }
  await completeGradeInput({ cdp, evaluate, delay }, false, true);
  const { before, after, stored, notices } = await evaluate(
    "__gradeTypingProbe.finish()",
  );
  const stable = [before, ...states].every(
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
    name: "Typing keeps the grade field steady and saves the completed value on blur",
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
async function preparePrecisionThreshold() {
  const { schoolId, classId } = state,
    lessonId = uid();
  goClass(classId);
  await EduV24.course.open("", {
    id: lessonId,
    name: "Precision threshold layout fixture",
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
  const classroom = getClassObj(schoolId, classId),
    lesson = classroom.lessons.find((item) => item.id === lessonId),
    student = getSortedStudents(classroom)[0];
  lesson.assessmentScores["assessment-1"][student.id] = { theory: 13.999999 };
  await saveDB();
  goLesson(lessonId);
  setTab("grades");
}
async function checkPrecisionThreshold({ cdp, evaluate, cases, delay }) {
  await cdp("Emulation.setDeviceMetricsOverride", {
    width: 320,
    height: 900,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await evaluate("(" + preparePrecisionThreshold.toString() + ")()");
  const stageSelector = '#lessonGradesArea button[data-stage="assessment-1"]';
  await evaluate(`(() => {
    const stage = document.querySelector(${JSON.stringify(stageSelector)});
    if (stage?.getAttribute('aria-pressed') !== 'true') stage?.click();
  })()`);
  for (let attempt = 0; attempt < 160; attempt++) {
    if (
      await evaluate(
        "!!document.querySelector('#lessonGradesArea [data-field=assessment1Theory]')",
      )
    )
      break;
    await delay(25);
  }
  await enableGradeEditing(evaluate);
  const field = (kind) =>
    `document.querySelector('#lessonGradesArea .assessment-student input[data-field$="${kind}"]')`;
  await evaluate(`window.scrollTo({ top: 0, behavior: 'instant' });
    ${field("Practical")}.focus({ preventScroll: true });`);
  await cdp("Input.insertText", { text: "20" });
  const readResult = `() => {
    const active = ${field("Theory")};
    const row = active.closest('.assessment-student');
    const final = row.querySelector('[data-assessment-final]');
    const status = row.querySelector('[data-assessment-status]');
    const classroom = getClassObj(state.schoolId, active.dataset.class);
    const lesson = classroom.lessons.find((item) => item.id === active.dataset.lesson);
    const result = EduV24.assessmentResult(lesson, active.dataset.student, final.dataset.stage);
    return { active, row, final, status, result };
  }`;
  const legacy = await evaluate(`(async () => {
    await EduV24.flushDrafts({ strict: true });
    const { final, status, result } = (${readResult})();
    return { theory: result.theory, final: result.final, shown: final.textContent, status: status.textContent };
  })()`);
  const before = await evaluate(`(async () => {
    const active = ${field("Theory")};
    window.scrollTo({ top: 0, behavior: 'instant' });
    active.focus({ preventScroll: true });
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const box = active.getBoundingClientRect();
    return { top: box.top, scroll: window.scrollY, visible: box.top >= 0 && box.bottom <= innerHeight };
  })()`);
  await cdp("Input.insertText", { text: "13.999999" });
  const observed = await evaluate(`(async () => {
    await EduV24.flushDrafts({ strict: true });
    const { active, row, final, status, result } = (${readResult})();
    const passMark = row.closest('.gradebook').querySelector('.gradebook-pass-mark bdi');
    const statusText = document.createRange();
    statusText.selectNodeContents(status);
    return {
      focused: active === document.activeElement,
      top: active.getBoundingClientRect().top,
      scroll: window.scrollY,
      saved: active.parentElement.querySelector('.grade-note').dataset.state,
      visibleRaw: [${field("Practical")}.value, active.value],
      stored: [result.practical, result.theory],
      weights: [...row.querySelectorAll('.assessment-field-weight bdi')].map((badge) => badge.textContent),
      final: final.textContent,
      status: status.textContent,
      fullReason: status.title,
      statusOnOneLine: statusText.getClientRects().length === 1,
      passMark: passMark.textContent,
      hasRoundingNote: !!row.querySelector('[data-assessment-rounding]'),
      height: row.getBoundingClientRect().height,
      fits: [row, final, status, document.documentElement].every((item) => item.scrollWidth <= item.clientWidth + 1),
    };
  })()`);
  cases.push({
    id: "GRADE_MOBILE_320_PRECISE_FALLBACK",
    name: "Fractional weights and two-decimal failing scores stay legible at 320 pixels",
    pass:
      legacy.theory === 13.999999 &&
      legacy.final === 13.99 &&
      legacy.shown === "13.99" &&
      legacy.status === "نیازمند جبران" &&
      before.visible &&
      observed.focused &&
      Math.abs(observed.top - before.top) <= 1 &&
      Math.abs(observed.scroll - before.scroll) <= 1 &&
      observed.saved === "saved" &&
      observed.visibleRaw.join() === "20,13.99" &&
      observed.stored.join() === "20,13.99" &&
      observed.weights.join() === "۰٫۰۰۰۰۰۱٪,۹۹٫۹۹۹۹۹۹٪" &&
      observed.final === "13.99" &&
      observed.status === "نیازمند جبران" &&
      observed.statusOnOneLine &&
      observed.fullReason.includes("کمتر از 14") &&
      observed.passMark === "۱۴" &&
      !observed.hasRoundingNote &&
      observed.height < 230 &&
      observed.fits,
    observed: { ...observed, before, legacy },
  });
}
async function prepareGradeDraftReference(lessonId) {
  const school = db.schools.find((item) =>
    item.classes.some((classroom) =>
      classroom.lessons.some((lesson) => lesson.id === lessonId),
    ),
  );
  const classroom = school.classes.find((item) =>
    item.lessons.some((lesson) => lesson.id === lessonId),
  );
  const lesson = classroom.lessons.find((item) => item.id === lessonId);
  goSchool(school.id);
  goClass(classroom.id);
  goLesson(lesson.id);
  setTab("grades");
  document.querySelector("#lessonGradesArea [data-grade-edit-action]").click();
  const input = document.querySelector(
    '#lessonGradesArea input[data-field="assessment1Theory"]',
  );
  if (!input || input.dataset.assessmentContext)
    throw Error("Grade recovery fixture needs a fresh gradebook");
  const student = classroom.students.find(
    (item) => item.id === input.dataset.student,
  );
  const { id: workspaceId, revision } = EduV24.getReportContext();
  const before =
    lesson.assessmentScores["assessment-1"]?.[student.id]?.theory ?? null;
  input.value = "21";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await EduV24.test.settle();
  return {
    workspaceId,
    revision,
    before,
    schoolId: school.id,
    classId: classroom.id,
    className: classroom.name,
    lessonId: lesson.id,
    lessonName: lesson.name,
    studentId: student.id,
    studentName: student.name,
  };
}
async function gradeDraftReferenceFlow(fixture) {
  const {
    workspaceId,
    revision,
    before,
    schoolId,
    classId,
    className,
    lessonId,
    lessonName,
    studentId,
    studentName,
  } = fixture;
  const cases = [];
  const check = (id, name, pass, observed) =>
    cases.push({ id, name, pass: !!pass, observed });
  const wait = async (predicate) => {
    for (let attempt = 0; attempt < 160; attempt++) {
      if (await predicate()) return true;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    return false;
  };
  const pending = () => EduV24.getReportContext().pendingDrafts;
  const field = (slot, component = "Theory") =>
    [...document.querySelectorAll("#lessonGradesArea input[data-grade]")].find(
      (input) =>
        input.dataset.student === studentId &&
        input.dataset.lesson === lessonId &&
        input.dataset.field === "assessment" + slot + component,
    );
  const enter = (input, value) => {
    if (!input) throw Error("Grade draft fixture field is absent");
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const notice = () => document.getElementById("saveStatus")?.textContent || "";
  const locator = () =>
    [
      ...document.querySelectorAll(
        '[data-workspace-action="locate-grade-drafts"]',
      ),
    ].find((button) => !button.disabled && button.getClientRects().length);
  const selectStage = (slot) =>
    document
      .querySelector(
        '#lessonGradesArea [data-workspace-action="assessment-stage"][data-stage="assessment-' +
          slot +
          '"]',
      )
      ?.click();
  const enableEditing = () =>
    document
      .querySelector(
        '#lessonGradesArea [data-grade-mode="view"] [data-grade-edit-action]',
      )
      ?.click();
  const hasReference = (text, slot) =>
    [className, lessonName, studentName].every((part) => text.includes(part)) &&
    /نظری|تئوری/.test(text) &&
    new RegExp("ارزشیابی\\s+" + slot).test(EduV24.asciiDigits(text));
  const readGrade = (slot, component = "theory") =>
    new Promise((resolve, reject) => {
      const request = EduV24.test
        .getConnection()
        .transaction("records")
        .objectStore("records")
        .get(workspaceId + "|class:" + classId);
      request.onsuccess = () => {
        const saved = request.result?.value.lessons.find(
          (item) => item.id === lessonId,
        );
        resolve(
          saved?.assessmentScores["assessment-" + slot]?.[studentId]?.[
            component
          ] ?? null,
        );
      };
      request.onerror = () => reject(request.error);
    });

  const recoveredNotice = notice();
  const recoveryAction = locator();
  const statusElement = document.getElementById("saveStatus");
  const noticeTitle = statusElement?.querySelector(
    ".grade-draft-reference-title",
  );
  const noticeDetails = statusElement?.querySelector(
    ".grade-draft-reference-details",
  );
  const workspaceBar = recoveryAction?.closest(".workspace-bar");
  const chrome = [workspaceBar, statusElement]
    .filter(Boolean)
    .map((element) => {
      const paint = getComputedStyle(element);
      return {
        background: paint.backgroundColor,
        borders: [
          paint.borderTopWidth,
          paint.borderRightWidth,
          paint.borderBottomWidth,
          paint.borderLeftWidth,
        ],
      };
    });
  const lineGap =
    noticeDetails?.getBoundingClientRect().top -
    noticeTitle?.getBoundingClientRect().bottom;
  check(
    "GRADE_DRAFT_FLAT_REFERENCE",
    "Recovered grade title and location are separate inside borderless page feedback",
    chrome.length === 2 &&
      chrome.every(
        ({ background, borders }) =>
          background === "rgba(0, 0, 0, 0)" &&
          borders.every((width) => width === "0px"),
      ) &&
      !!noticeTitle?.textContent &&
      !noticeTitle.textContent.includes(studentName) &&
      hasReference(noticeDetails?.textContent || "", 1) &&
      lineGap >= 4,
    {
      chrome,
      title: noticeTitle?.textContent,
      details: noticeDetails?.textContent,
      lineGap,
    },
  );
  check(
    "GRADE_DRAFT_RECOVERED_REFERENCE",
    "A recovered unsaved grade identifies its class, lesson, student, stage and field",
    hasReference(recoveredNotice, 1) && recoveryAction && pending() === 1,
    { notice: recoveredNotice, action: !!recoveryAction, pending: pending() },
  );
  recoveryAction?.click();
  const restoredFocus = await wait(
    () => !!field(1) && document.activeElement === field(1),
  );
  const afterJump = await readGrade(1);
  check(
    "GRADE_DRAFT_JUMP_FROM_HOME",
    "The recovered grade action opens its exact field from the dashboard without modifying the grade",
    restoredFocus &&
      field(1)?.readOnly &&
      field(1)?.value === "21" &&
      field(1)?.getAttribute("aria-invalid") === "true" &&
      afterJump === before &&
      pending() === 1 &&
      EduV24.getReportContext().revision === revision,
    {
      focused: restoredFocus,
      locked: field(1)?.readOnly,
      attempted: field(1)?.value,
      saved: afterJump,
      prior: before,
      pending: pending(),
      revision: EduV24.getReportContext().revision,
    },
  );
  if (!field(1)) {
    goSchool(schoolId);
    goClass(classId);
    goLesson(lessonId);
    setTab("grades");
  }
  enableEditing();
  enter(field(1), before === 16 ? "17" : "16");
  await EduV24.flushDrafts({ strict: true });

  selectStage(3);
  const contextual = await wait(() => !!field(3)?.dataset.assessmentContext);
  if (!contextual)
    throw Error("Grade draft fixture did not open an assessment context");
  check(
    "GRADE_DRAFT_EDIT_ACCESS_PRESERVED_ON_STAGE_CHANGE",
    "Changing assessment stages preserves editing within the open gradebook",
    !field(3).readOnly &&
      field(3).closest("[data-grade-mode]").dataset.gradeMode === "edit",
    { readOnly: field(3).readOnly },
  );
  const beforeContext = await readGrade(3);
  enter(field(3), "");
  selectStage(2);
  await wait(() => hasReference(notice(), 3) && !!locator());
  const invalidNotice = notice();
  const invalidAction = locator();
  invalidAction?.click();
  const sameFocus = await wait(
    () => !!field(3) && document.activeElement === field(3),
  );
  check(
    "GRADE_DRAFT_STRICT_REFERENCE",
    "An invalid contextual draft identifies and focuses the exact assessment grade",
    hasReference(invalidNotice, 3) &&
      sameFocus &&
      field(3)?.value === "" &&
      field(3)?.getAttribute("aria-invalid") === "true" &&
      (await readGrade(3)) === beforeContext &&
      pending() === 1,
    { notice: invalidNotice, focused: sameFocus, pending: pending() },
  );
  const corrected = beforeContext === 18 ? 17 : 18;
  enableEditing();
  enter(field(3), String(corrected));
  await EduV24.flushDrafts({ strict: true });
  check(
    "GRADE_DRAFT_REFERENCE_AFTER_CORRECTION",
    "Correcting the referenced input saves the intended grade and clears the reference action",
    (await readGrade(3)) === corrected && pending() === 0 && !locator(),
    {
      pending: pending(),
      action: !!locator(),
      corrected,
      saved: await readGrade(3),
    },
  );
  const beforePractical = await readGrade(3, "practical");
  enter(field(3), "21");
  enter(field(3, "Practical"), "22");
  selectStage(2);
  await wait(() => !!locator());
  locator()?.click();
  const choices = () => [
    ...document.querySelectorAll(
      '#modalBody [data-workspace-action="open-grade-draft"]',
    ),
  ];
  await wait(() => choices().length === 2);
  const locations = choices().map((button) => ({
    button,
    text: button.closest("tr").firstElementChild.textContent.trim(),
  }));
  locations.find(({ text }) => text.endsWith("عملی"))?.button.click();
  const selectedPractical = await wait(
    () =>
      !!field(3, "Practical") &&
      document.activeElement === field(3, "Practical"),
  );
  check(
    "GRADE_DRAFT_MULTIPLE_REFERENCES",
    "Multiple invalid entries are distinguished and selecting practical focuses only that field",
    locations.length === 2 &&
      locations.some(({ text }) => hasReference(text, 3)) &&
      selectedPractical &&
      field(3, "Practical")?.value === "22" &&
      field(3)?.value === "21" &&
      (await readGrade(3)) === corrected &&
      (await readGrade(3, "practical")) === beforePractical &&
      pending() === 2,
    {
      locations: locations.map(({ text }) => text),
      selectedPractical,
      pending: pending(),
    },
  );
  closeModal();
  enableEditing();
  enter(field(3), String(corrected));
  enter(field(3, "Practical"), String(beforePractical ?? 18));
  await EduV24.flushDrafts({ strict: true });
  return cases;
}

async function gradeEditAccessFlow(modal) {
  const cases = [];
  const check = (id, name, pass, observed) =>
    cases.push({
      id: "GRADE_EDIT_ACCESS_" + id + "_" + (modal ? "modal" : "page"),
      name,
      pass: !!pass,
      observed,
    });
  const selector = modal ? "#modal:not(.hidden)" : "#lessonGradesArea";
  const root = () => document.querySelector(selector + " [data-grade-mode]");
  const action = () => root()?.querySelector("[data-grade-edit-action]");
  const field = () => root()?.querySelector("input[data-grade]");
  const clear = () => field()?.nextElementSibling;
  const mode = () => root()?.dataset.gradeMode;
  const pending = () => EduV24.getReportContext().pendingDrafts;
  const enter = (value) => {
    const input = field();
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const wait = async (predicate) => {
    for (let attempt = 0; attempt < 160; attempt++) {
      if (predicate()) return true;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    return false;
  };
  closeModal();
  setTab("sessions");
  setTab("grades");
  const lessonId = state.lessonId;
  if (modal) await openBulkScoreModal(lessonId);
  const input = field();
  const { slot, field: component } = EduAcademicYearModel.gradeField(
    input.dataset.field,
  );
  const { class: classId, student } = input.dataset;
  const workspaceId = EduV24.getReportContext().id;
  const saved = () =>
    new Promise((resolve, reject) => {
      const request = EduV24.test
        .getConnection()
        .transaction("records")
        .objectStore("records")
        .get(workspaceId + "|class:" + classId);
      request.onsuccess = () => {
        const lesson = request.result?.value.lessons.find(
          (item) => item.id === lessonId,
        );
        resolve(lesson?.assessmentScores[slot]?.[student]?.[component] ?? null);
      };
      request.onerror = () => reject(request.error);
    });
  const initial = {
    mode: mode(),
    readOnly: input.readOnly,
    clearDisabled: clear().disabled,
    actionVisible: !!action()?.getClientRects().length,
    searchEnabled: !root().querySelector("[data-assessment-search]").disabled,
    saved: await saved(),
  };
  const original = input.value;
  const replacement = initial.saved === 17 ? 18 : 17;
  enter(String(replacement));
  input.value = original;
  const confirmClear = window.confirm;
  let confirms = 0;
  window.confirm = () => {
    confirms++;
    return true;
  };
  try {
    clear().click();
    await EduV24.test.settle();
    const afterLockedAttempt = {
      saved: await saved(),
      pending: pending(),
      confirms,
    };
    check(
      "LOCKED",
      "An opened gradebook protects its grades and keeps search and the edit button available",
      initial.mode === "view" &&
        initial.readOnly &&
        initial.clearDisabled &&
        initial.actionVisible &&
        initial.searchEnabled &&
        initial.saved === afterLockedAttempt.saved &&
        afterLockedAttempt.pending === 0 &&
        confirms === 0,
      { initial, afterLockedAttempt },
    );
    action().click();
    const enabled = await wait(
      () => mode() === "edit" && !field()?.readOnly && !clear()?.disabled,
    );
    const backgroundMode = document.querySelector(
      "#lessonGradesArea [data-grade-mode]",
    )?.dataset.gradeMode;
    enter(String(replacement));
    await EduV24.test.settle();
    enter("21");
    action().click();
    await EduV24.test.settle();
    await wait(() => mode() !== "edit" || !action()?.disabled);
    const invalid = {
      mode: mode(),
      attempted: field()?.value,
      marked: field()?.getAttribute("aria-invalid"),
      pending: pending(),
      saved: await saved(),
    };
    check(
      "INVALID",
      "Only explicit editing saves a grade and an invalid entry keeps the editor open",
      enabled &&
        (!modal || backgroundMode === "view") &&
        invalid.mode === "edit" &&
        invalid.attempted === "21" &&
        invalid.marked === "true" &&
        invalid.pending === 1 &&
        invalid.saved === replacement,
      { enabled, backgroundMode, invalid },
    );
    clear().click();
    await EduV24.test.settle();
    action().click();
    const finished = await wait(() => mode() === "view" && !!field()?.readOnly);
    const afterClear = {
      finished,
      clearDisabled: clear()?.disabled,
      saved: await saved(),
      pending: pending(),
      confirms,
    };
    check(
      "FINISH",
      "An intentional erase resolves the invalid entry and finishing protects the saved result",
      finished &&
        afterClear.clearDisabled &&
        afterClear.saved === null &&
        afterClear.pending === 0 &&
        confirms === 1,
      afterClear,
    );
    action().click();
    const editingBeforeExit = await wait(() => mode() === "edit");
    if (modal) {
      closeModal();
      await openBulkScoreModal(lessonId);
    } else {
      setTab("sessions");
      setTab("grades");
    }
    const reopened = {
      mode: mode(),
      readOnly: field()?.readOnly,
      clearDisabled: clear()?.disabled,
    };
    check(
      "REOPEN",
      "Leaving an unlocked gradebook resets edit access before it opens again",
      editingBeforeExit &&
        reopened.mode === "view" &&
        reopened.readOnly &&
        reopened.clearDisabled,
      reopened,
    );
    if (modal) {
      closeModal();
      setTab("sessions");
      await openBulkScoreModal(lessonId);
      const activeRoot = root();
      const next = activeRoot.querySelector(
        '.assessment-navigation button[aria-pressed="false"]',
      );
      action().click();
      next.click();
      const selected = await wait(
        () => next.getAttribute("aria-pressed") === "true",
      );
      check(
        "STAGE_FROM_SESSIONS",
        "Changing the assessment in a modal keeps the same editor and underlying lesson tab",
        selected &&
          root() === activeRoot &&
          mode() === "edit" &&
          !field()?.readOnly &&
          state.tab === "sessions",
        {
          selected,
          sameRoot: root() === activeRoot,
          mode: mode(),
          tab: state.tab,
        },
      );
    }
  } finally {
    window.confirm = confirmClear;
    closeModal();
  }
  return cases;
}

async function gradeDraftScopeFlow() {
  const classroom = getClassObj(state.schoolId, state.classId);
  const original = classroom.lessons.find((item) => item.id === state.lessonId);
  const other = classroom.lessons.find(
    (item) => item.gradingPolicy?.subjectType === "general",
  );
  const wait = async (predicate) => {
    for (let attempt = 0; attempt < 160; attempt++) {
      if (predicate()) return true;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    return false;
  };
  const edit = (selector) =>
    document
      .querySelector(selector)
      ?.closest("[data-grade-edit-surface]")
      .querySelector("[data-grade-edit-action]")
      .click();
  const input = (selector) => document.querySelector(selector);
  const enter = (selector, value) => {
    const field = input(selector);
    field.value = value;
    field.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const page = '#lessonGradesArea input[data-grade="1"]';
  const modal = '#modal:not(.hidden) input[data-grade="1"]';
  const pending = () => EduV24.getReportContext().pendingDrafts;
  const cases = [];
  closeModal();
  goLesson(original.id);
  setTab("grades");
  document
    .querySelector(
      '#lessonGradesArea .assessment-navigation [aria-pressed="true"]',
    )
    .click();
  if (!(await wait(() => !!input(page)?.dataset.assessmentContext)))
    throw Error("Missing contextual grade editor in draft scope fixture.");
  edit(page);
  enter(page, "21");
  goLesson(other.id);
  setTab("grades");
  edit(page);
  const otherInput = input(page),
    otherStudent = otherInput.dataset.student,
    otherStage = EduAcademicYearModel.gradeField(otherInput.dataset.field).slot,
    revised = otherInput.value === "11" ? "12" : "11";
  enter(page, revised);
  edit(page);
  const otherLocked = await wait(
    () =>
      input(page)?.closest("[data-grade-mode]").dataset.gradeMode === "view",
  );
  const otherSaved = getClassObj(state.schoolId, state.classId).lessons.find(
    (item) => item.id === other.id,
  ).assessmentScores[otherStage]?.[otherStudent]?.theory;
  cases.push({
    id: "GRADE_EDIT_ACCESS_UNRELATED_DRAFT",
    name: "Ending editing saves and locks this lesson while another lesson's invalid draft is retained",
    pass: otherLocked && otherSaved === Number(revised) && pending() === 1,
    observed: { otherLocked, otherSaved, pending: pending() },
  });

  goLesson(original.id);
  await openBulkScoreModal(original.id);
  const editableDraft =
    input(modal)?.value === "21" &&
    input(modal)?.getAttribute("aria-invalid") === "true";
  edit(modal);
  document.getElementById("modalClose").click();
  const xReference = await wait(
    () =>
      !!document.querySelector(
        "#modal:not(.hidden) [data-grade-draft-reference-modal]",
      ),
  );
  const preservedAfterX =
    pending() === 1 && input(modal)?.value === "21" && !input(modal)?.readOnly;
  document.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
  );
  await new Promise((resolve) => setTimeout(resolve, 0));
  const preservedAfterEscape = pending() === 1 && input(modal)?.value === "21";
  enter(modal, "18");
  document.getElementById("modalClose").click();
  const correctedAndClosed = await wait(() => !input(modal) && pending() === 0);
  cases.push({
    id: "GRADE_EDIT_ACCESS_MODAL_DISMISS_DRAFT",
    name: "The close button and Escape both retain and locate an invalid draft, and correction reopens the close path",
    pass:
      editableDraft &&
      xReference &&
      preservedAfterX &&
      preservedAfterEscape &&
      correctedAndClosed,
    observed: {
      editableDraft,
      xReference,
      preservedAfterX,
      preservedAfterEscape,
      correctedAndClosed,
    },
  });
  return cases;
}

if (require.main === module)
  main({
    stage: "gradebook-mobile-layout",
    runExtra: async ({ cdp, evaluate, cases, delay }) => {
      await require("./browser-ready.cjs")({ cdp, evaluate, delay });
      const lessonId = await evaluate("(" + gradebookSetup.toString() + ")()");
      const vocationalProfiles = new Map();
      for (const modal of [false, true]) {
        const profiles = new Map();
        const mode = modal ? "modal" : "page";
        await cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
        if (modal)
          await evaluate(
            "openBulkScoreModal(" + JSON.stringify(lessonId) + ")",
          );
        await enableGradeEditing(evaluate, modal);
        for (const width of [
          320, 360, 390, 430, 500, 600, 650, 680, 700, 701, 768, 820, 900, 1024,
          1280, 1440, 1920,
        ]) {
          await cdp("Emulation.setDeviceMetricsOverride", {
            width,
            height: 900,
            deviceScaleFactor: 1,
            mobile: width < 700,
          });
          const observed = await evaluate("(" + measure.toString() + ")()");
          vocationalProfiles.set(mode + width, observed.rowSizes[0]);
          profiles.set(width, observed.rowSizes[0]);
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
        checkGradeGrowth(cases, "vocational", mode, profiles);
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
      await enableGradeEditing(evaluate);
      await checkGradeTyping(
        { cdp, evaluate, cases, delay },
        "#lessonGradesArea .module-simple",
        "module",
      );
      await checkGradeLayouts(
        { cdp, evaluate, cases, delay },
        vocationalProfiles,
      );
      await checkPrecisionThreshold({ cdp, evaluate, cases, delay });
      await cdp("Emulation.setDeviceMetricsOverride", {
        width: 390,
        height: 900,
        deviceScaleFactor: 1,
        mobile: true,
      });
      await require("./browser-ready.cjs")({ cdp, evaluate, delay });
      const fixture = await evaluate(
        "(" +
          prepareGradeDraftReference.toString() +
          ")(" +
          JSON.stringify(lessonId) +
          ")",
      );
      await require("./browser-ready.cjs")({ cdp, evaluate, delay });
      cases.push(
        ...(await evaluate(
          "(" +
            gradeDraftReferenceFlow.toString() +
            ")(" +
            JSON.stringify(fixture) +
            ")",
        )),
      );
      for (const modal of [false, true])
        cases.push(
          ...(await evaluate(
            "(" + gradeEditAccessFlow.toString() + ")(" + modal + ")",
          )),
        );
      cases.push(
        ...(await evaluate("(" + gradeDraftScopeFlow.toString() + ")()")),
      );
    },
  }).catch((error) => {
    console.error(error);
    process.exitCode = 2;
  });
