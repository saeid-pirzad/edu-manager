"use strict";

// Uses the real feature views and an isolated synthetic installation. Pointer,
// keyboard and touch events exercise the shipped cascade without forcing CSS.
const { main } = require("./data-integrity.cjs");
const fs = require("node:fs");
const path = require("node:path");
const { setup, show } = require("./button-controls-browser.cjs");
const { settleThemePaint } = require("./theme-browser.cjs");

async function extendFixture() {
  const fixture = await EduV24.snapshotInstallation();
  for (const record of fixture.stores.records) {
    if (!record.logical.startsWith("class:")) continue;
    const classroom = record.value;
    const modular = classroom.lessons[1];
    modular.poudmans.push({
      ...structuredClone(modular.poudmans[0]),
      id: classroom.id + "_pod_second",
      name: "پودمان دوم آزمایشی",
      units: [
        { id: classroom.id + "_unit_second", name: "واحد دوم", unitScores: {} },
      ],
    });
    const lesson = structuredClone(modular);
    lesson.id = classroom.id + "_work_units";
    lesson.name = "درس واحدهای کار آزمایشی";
    Object.assign(lesson.gradingPolicy, {
      version: 2,
      modularScope: "unit",
      unitCount: 2,
      code: lesson.id,
    });
    lesson.poudmans = [0, 1].map((position) => ({
      id: lesson.id + "_pod_" + position,
      name: "پودمان " + (position + 1),
      podScores: {},
      units: [0, 1].map((unit) => ({
        id: lesson.id + "_unit_" + position + "_" + unit,
        name: "واحد کار " + (unit + 1),
        unitScores: {},
        competencyScores: Object.fromEntries(
          classroom.students.map((student) => [student.id, { m: 3, c: 2 }]),
        ),
      })),
    }));
    classroom.lessons.push(lesson);
  }
  EduV24.previewFullBackup(fixture);
  document.getElementById("fullRestoreConfirmed").checked = true;
  await EduV24.restoreFullBackup();
  await EduV24.test.settle();
}

async function openExtra(view) {
  const ids = globalThis.__buttonSurfaceIds;
  if (view === "question-bank") {
    await EduQuestionBankUI.open();
    return;
  }
  if (view === "followup") {
    goSchools();
    document.getElementById("attendanceReminderBell").click();
    for (
      let attempt = 0;
      attempt < 150 && !document.querySelector(".attendance-followup-tabs");
      attempt++
    )
      await new Promise((resolve) => setTimeout(resolve, 20));
    if (!document.querySelector(".attendance-followup-tabs"))
      throw Error("Attendance follow-up did not open");
    return;
  }
  if (view === "grade-modal") {
    await openBulkScoreModal(ids.a + "_lesson");
    return;
  }
  if (view === "karnameh") {
    goReports();
    state.reportTab = "karnameh";
    karnamehFilter = { schoolId: ids.school, classId: ids.a, studentId: "" };
    render();
    await renderKarnamehTabReports();
    for (
      let attempt = 0;
      attempt < 150 && !document.querySelector(".karnameh-student-sheet");
      attempt++
    )
      await new Promise((resolve) => setTimeout(resolve, 20));
    if (!document.querySelector(".karnameh-student-sheet"))
      throw Error("Student grade sheet did not render");
    const grades = document.querySelector(
      "#karnamehTabOutput details.periodic-karnameh",
    );
    if (grades) grades.open = true;
  }
}

function inspect(selector, target = "active") {
  const selected = (button) =>
    button.matches(
      '.active,[aria-pressed="true"],[aria-selected="true"],[aria-current="page"]',
    );
  const visible = (button) =>
    button.id !== "tab-audit-sentinel" &&
    !!(
      button.getBoundingClientRect().width &&
      button.getBoundingClientRect().height
    ) &&
    getComputedStyle(button).visibility !== "hidden";
  const group = document.querySelector(selector);
  if (!group) throw Error("Tab group missing: " + selector);
  const buttons = [...group.children].filter(
    (button) => button.tagName === "BUTTON" && visible(button),
  );
  const button = buttons.find((item) =>
    target === "active" ? selected(item) : !selected(item),
  );
  if (!button) throw Error("Tab state missing: " + target + " in " + selector);
  const style = getComputedStyle(button),
    rail = getComputedStyle(group),
    box = button.getBoundingClientRect();
  const channels = (color) =>
    color
      .match(/[\d.]+/g)
      .slice(0, 3)
      .map(Number);
  const luminance = (color) =>
    channels(color)
      .map((part) => {
        part /= 255;
        return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
      })
      .reduce(
        (sum, part, index) => sum + part * [0.2126, 0.7152, 0.0722][index],
        0,
      );
  const background =
    style.backgroundColor === "rgba(0, 0, 0, 0)"
      ? rail.backgroundColor
      : style.backgroundColor;
  const a = luminance(style.color),
    b = luminance(background);
  return {
    groupClass: group.className,
    buttonClass: button.className,
    rail: rail.backgroundColor,
    railLine: rail.borderTopColor,
    background: style.backgroundColor,
    color: style.color,
    icons: [...button.querySelectorAll("svg")].map(
      (icon) => getComputedStyle(icon).color,
    ),
    shadow: style.boxShadow,
    transform: style.transform,
    outline: [
      style.outlineWidth,
      style.outlineStyle,
      style.outlineColor,
      style.outlineOffset,
    ],
    contrast: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
    opacity: style.opacity,
    disabled: button.disabled,
    hover: button.matches(":hover"),
    pressed: button.matches(":active"),
    focusVisible: button.matches(":focus-visible"),
    focused: document.activeElement === button,
    selection: buttons.map((item) => ({
      label: item.textContent.trim(),
      selected: selected(item),
      pressed: item.getAttribute("aria-pressed"),
      current: item.getAttribute("aria-current"),
      tab: item.getAttribute("aria-selected"),
    })),
    selectedCount: buttons.filter(selected).length,
    label: button.textContent.trim(),
    decorated:
      group.classList.contains("ui-tabs") &&
      buttons.every((item) => item.classList.contains("ui-tab")),
    fits:
      group.scrollWidth <= group.clientWidth + 1 &&
      box.left >= -1 &&
      box.right <= innerWidth + 1 &&
      document.documentElement.scrollWidth <= innerWidth + 1,
    box: {
      x: box.x + box.width / 2,
      y: box.y + box.height / 2,
      width: box.width,
      height: box.height,
    },
    hoverCapable: matchMedia(
      "(hover: hover) and (pointer: fine), (any-hover: hover) and (any-pointer: fine)",
    ).matches,
    touchOnly:
      matchMedia("(hover: none) and (pointer: coarse)").matches &&
      !matchMedia("(any-hover: hover)").matches,
  };
}

function targetOperation(selector, target, operation) {
  const selected = (button) =>
    button.matches(
      '.active,[aria-pressed="true"],[aria-selected="true"],[aria-current="page"]',
    );
  const group = document.querySelector(selector);
  const buttons = [...group.children].filter(
    (button) =>
      button.tagName === "BUTTON" &&
      button.id !== "tab-audit-sentinel" &&
      button.getBoundingClientRect().height &&
      button.getBoundingClientRect().width,
  );
  const button = buttons.find((item) =>
    target === "active" ? selected(item) : !selected(item),
  );
  if (!button) throw Error("Tab target unavailable");
  if (operation === "scroll")
    button.scrollIntoView({ block: "center", inline: "nearest" });
  if (operation === "disable") button.disabled = true;
  if (operation === "enable") button.disabled = false;
  if (operation === "sentinel") {
    document.getElementById("tab-audit-sentinel")?.remove();
    const sentinel = document.createElement("button");
    sentinel.id = "tab-audit-sentinel";
    sentinel.type = "button";
    sentinel.textContent = "Keyboard test start";
    sentinel.style.cssText =
      "position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none";
    button.before(sentinel);
    sentinel.focus({ preventScroll: true });
  }
}

const descriptors = [
  ["class", "class", ".classroom-tabs"],
  ["lesson", "lesson", ".classroom-tabs"],
  ["grade-page", "grades", ".classroom-tabs"],
  ["grade-stages", "grades", "#lessonGradesArea .assessment-navigation"],
  ["grade-modal", "grades", "#modalBody .assessment-navigation", "grade-modal"],
  ["question-bank", "class", ".qb-tabs", "question-bank"],
  ["weekly", "schedule", ".week-day-picker"],
  ["reports", "reports", ".report-navigation"],
  ["backups", "backups", ".backup-hub-tabs"],
  ["session", "session", ".session-mode-picker"],
  [
    "karnameh-assessment",
    "reports",
    '[data-karnameh-group-set="assessment"] .karnameh-stage-options',
    "karnameh",
  ],
  [
    "karnameh-modular",
    "reports",
    '[data-karnameh-group-set="modular"] .karnameh-stage-options',
    "karnameh",
  ],
  [
    "karnameh-unit-module",
    "reports",
    '[data-karnameh-group-set="unit"] .karnameh-unit-stage-row:first-child .karnameh-stage-options',
    "karnameh",
  ],
  [
    "karnameh-unit",
    "reports",
    '[data-karnameh-group-set="unit"] .karnameh-unit-stage-row:last-child .karnameh-stage-options',
    "karnameh",
  ],
  ["followup", "class", ".attendance-followup-tabs", "followup"],
];

function observeAssessmentStageSwitch(selector) {
  const navigation = document.querySelector(selector),
    gradebook = navigation.closest(".assessment-editor"),
    search = gradebook.querySelector("[data-assessment-search]"),
    header = document.querySelector("#app .topbar"),
    target = navigation.querySelector('[aria-pressed="false"]'),
    expectedStage = target.dataset.stage,
    query = "دانش‌آموز ناموجود";
  search.value = query;
  search.dispatchEvent(new Event("input", { bubbles: true }));
  target.focus();
  return new Promise((resolve, reject) => {
    const observer = new MutationObserver(() => {
      const current = document.querySelector(selector),
        selected = [...current.querySelectorAll('[aria-pressed="true"]')];
      if (!selected.some((button) => button.dataset.stage === expectedStage))
        return;
      clearTimeout(timeout);
      observer.disconnect();
      const colors = [...current.children].map((button) => ({
        selected: button.getAttribute("aria-pressed") === "true",
        background: getComputedStyle(button).backgroundColor,
      }));
      resolve({
        colors,
        focused: document.activeElement === target,
        sameNavigation: current === navigation,
        sameHeader: document.querySelector("#app .topbar") === header,
        preservedSearch: search.isConnected && search.value === query,
        stage: gradebook.querySelector("[data-assessment-final]")?.dataset
          .stage,
        expectedStage,
        filtered: [
          ...gradebook.querySelectorAll("[data-assessment-name]"),
        ].every((row) => row.hidden),
      });
    });
    const timeout = setTimeout(() => {
      observer.disconnect();
      reject(Error("Assessment stage did not open: " + selector));
    }, 4000);
    observer.observe(
      document.querySelector(
        selector.startsWith("#modalBody") ? "#modalBody" : "#app",
      ),
      {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["aria-pressed"],
      },
    );
    target.click();
  });
}

async function checkAssessmentStageSwitches({ cdp, evaluate, cases }) {
  await cdp("Emulation.setDeviceMetricsOverride", {
    width: 390,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await cdp("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: 0,
    y: 0,
    buttons: 0,
  });
  await evaluate("(" + show.toString() + ")('grades')");
  for (const surface of ["lessonGradesArea", "modalBody"]) {
    if (surface === "modalBody")
      await evaluate("(" + openExtra.toString() + ")('grade-modal')");
    await evaluate("(" + settleThemePaint.toString() + ")()");
    const measured = await evaluate(
      "(" +
        observeAssessmentStageSwitch.toString() +
        ")(" +
        JSON.stringify("#" + surface + " .assessment-navigation") +
        ")",
    );
    cases.push({
      id: "TAB-assessment-first-paint-" + surface,
      name: "Assessment stage switches without flashing or rebuilding navigation",
      pass:
        measured.colors.filter((button) => button.selected).length === 1 &&
        measured.colors.every(({ selected, background }) =>
          selected
            ? background === "rgb(195, 68, 67)"
            : background === "rgba(0, 0, 0, 0)",
        ) &&
        measured.stage === measured.expectedStage &&
        measured.sameNavigation &&
        measured.sameHeader &&
        measured.focused &&
        measured.preservedSearch &&
        measured.filtered,
      observed: measured,
    });
  }
}

async function run(env) {
  const { cdp, evaluate, cases, delay } = env;
  fs.mkdirSync(path.join(__dirname, "../.cache"), { recursive: true });
  await require("./browser-ready.cjs")(env);
  await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
  await evaluate("document.getElementById('pwaWelcomeLater')?.click()");
  await evaluate("(" + setup.toString() + ")()");
  await evaluate("(" + extendFixture.toString() + ")()");
  const data = await evaluate(
    "(async()=>JSON.stringify({records:(await EduV24.snapshotInstallation()).stores.records,bank:await EduQuestionBankRepository.read()}))()",
  );
  const sample = (selector, target = "active") =>
    evaluate(
      "(" +
        inspect.toString() +
        ")(" +
        JSON.stringify(selector) +
        "," +
        JSON.stringify(target) +
        ")",
    );
  const operate = (selector, target, operation) =>
    evaluate(
      "(" +
        targetOperation.toString() +
        ")(" +
        [selector, target, operation].map(JSON.stringify).join(",") +
        ")",
    );
  const settle = () => evaluate("(" + settleThemePaint.toString() + ")()");
  const open = async ([, view, , extra]) => {
    await cdp("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: 0,
      y: 0,
      buttons: 0,
    });
    await evaluate("(" + show.toString() + ")(" + JSON.stringify(view) + ")");
    if (extra)
      await evaluate(
        "(" + openExtra.toString() + ")(" + JSON.stringify(extra) + ")",
      );
    await settle();
  };
  const key = async (value) => {
    const virtual = { Tab: 9, Enter: 13, " ": 32, ArrowLeft: 37 }[value];
    await cdp("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: value,
      code: value === " " ? "Space" : value,
      windowsVirtualKeyCode: virtual,
      nativeVirtualKeyCode: virtual,
      ...(value === "Enter" ? { text: "\r", unmodifiedText: "\r" } : {}),
      ...(value === " " ? { text: " ", unmodifiedText: " " } : {}),
    });
    await cdp("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: value,
      code: value === " " ? "Space" : value,
      windowsVirtualKeyCode: virtual,
      nativeVirtualKeyCode: virtual,
    });
  };
  const palette = (observed, background, color, icon = color) =>
    observed.background === background &&
    observed.color === color &&
    observed.icons.every((value) => value === icon) &&
    observed.shadow === "none" &&
    observed.transform === "none" &&
    observed.contrast >= 4.5;
  const unchanged = (first, last) =>
    JSON.stringify(first.selection) === JSON.stringify(last.selection) &&
    Math.abs(first.box.width - last.box.width) <= 1 &&
    Math.abs(first.box.height - last.box.height) <= 1;
  const record = (id, name, pass, observed) =>
    cases.push({ id: "TAB-" + id, name, pass: !!pass, observed });
  try {
    await checkAssessmentStageSwitches(env);
    for (const width of [320, 390, 768, 1440]) {
      await cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: false,
      });
      for (const descriptor of descriptors) {
        const [name, , selector] = descriptor;
        console.log("Tab interaction: " + name + " " + width);
        const id = name + "-" + width;
        const soft = name === "karnameh-unit";
        const selectedInk = soft ? "rgb(195, 68, 67)" : "rgb(255, 255, 255)";
        const selectedBg = soft ? "rgb(255, 245, 243)" : "rgb(195, 68, 67)";
        const selectedHover = soft ? "rgb(237, 195, 192)" : "rgb(158, 48, 56)";
        const hoverInk = soft ? "rgb(131, 40, 53)" : "rgb(255, 255, 255)";
        await open(descriptor);
        if (name.startsWith("karnameh-") && width > 1024) {
          const desktop = await evaluate(
            `(()=>{const group=document.querySelector(${JSON.stringify(selector)}),table=group?.closest('.karnameh-subject-section').querySelector('table');return {hidden:!!group&&!group.getClientRects().length,completeTable:!!table&&[...table.tHead.querySelectorAll('[data-karnameh-group]')].every(cell=>cell.getBoundingClientRect().width>0)}})()`,
          );
          record(
            id + "-desktop-table",
            name +
              " preserves the complete desktop table and hides its compact stage selector",
            desktop.hidden && desktop.completeTable,
            desktop,
          );
          continue;
        }
        const active = await sample(selector),
          inactive = await sample(selector, "inactive");
        record(
          id + "-normal",
          name + " normal tabs use the approved palette and fit at " + width,
          active.decorated &&
            active.fits &&
            inactive.fits &&
            active.selectedCount === 1 &&
            active.hoverCapable &&
            active.rail === "rgb(240, 239, 244)" &&
            palette(active, selectedBg, selectedInk) &&
            palette(
              inactive,
              "rgba(0, 0, 0, 0)",
              "rgb(48, 44, 55)",
              "rgb(112, 87, 155)",
            ),
          { active, inactive },
        );
        for (const target of ["inactive", "active"]) {
          await operate(selector, target, "scroll");
          const before = await sample(selector, target);
          await cdp("Input.dispatchMouseEvent", {
            type: "mouseMoved",
            x: before.box.x,
            y: before.box.y,
            buttons: 0,
          });
          await settle();
          const hover = await sample(selector, target);
          if (
            target === "inactive" &&
            ((name === "question-bank" && width === 390) ||
              (name === "backups" && width === 768) ||
              (name === "reports" && width === 1440))
          ) {
            const screenshot = await cdp("Page.captureScreenshot", {
              format: "png",
              fromSurface: true,
            });
            fs.writeFileSync(
              path.join(__dirname, "../.cache", `tabs-${name}-${width}.png`),
              Buffer.from(screenshot.data, "base64"),
            );
          }
          record(
            id + "-hover-" + target,
            name +
              " real mouse hover preserves " +
              target +
              " selection at " +
              width,
            hover.hover &&
              unchanged(before, hover) &&
              palette(
                hover,
                target === "active" ? selectedHover : "rgb(233, 229, 241)",
                target === "active" ? hoverInk : "rgb(158, 48, 56)",
              ),
            hover,
          );
          await cdp("Input.dispatchMouseEvent", {
            type: "mousePressed",
            x: before.box.x,
            y: before.box.y,
            button: "left",
            buttons: 1,
            clickCount: 1,
          });
          await settle();
          const down = await sample(selector, target);
          record(
            id + "-pressed-" + target,
            name +
              " real pointer press preserves " +
              target +
              " selection at " +
              width,
            down.pressed &&
              unchanged(before, down) &&
              palette(
                down,
                target === "active"
                  ? soft
                    ? selectedHover
                    : "rgb(131, 40, 53)"
                  : "rgb(221, 213, 233)",
                target === "active" ? hoverInk : "rgb(158, 48, 56)",
              ),
            down,
          );
          // Release outside the button: test its pressed paint without activating.
          await cdp("Input.dispatchMouseEvent", {
            type: "mouseMoved",
            x: 0,
            y: 0,
            buttons: 1,
          });
          await cdp("Input.dispatchMouseEvent", {
            type: "mouseReleased",
            x: 0,
            y: 0,
            button: "left",
            buttons: 0,
            clickCount: 1,
          });
          await settle();
          const restored = await sample(selector, target);
          record(
            id + "-restore-" + target,
            name + " pointer exit restores " + target + " paint at " + width,
            !restored.hover &&
              unchanged(before, restored) &&
              palette(
                restored,
                target === "active" ? selectedBg : "rgba(0, 0, 0, 0)",
                target === "active" ? selectedInk : "rgb(48, 44, 55)",
                target === "active" ? selectedInk : "rgb(112, 87, 155)",
              ),
            restored,
          );
        }
        await operate(selector, "inactive", "disable");
        const disabled = await sample(selector, "inactive");
        await cdp("Input.dispatchMouseEvent", {
          type: "mouseMoved",
          x: disabled.box.x,
          y: disabled.box.y,
          buttons: 0,
        });
        await settle();
        const disabledHover = await sample(selector, "inactive");
        record(
          id + "-disabled",
          name + " disabled tab rejects mouse hover paint at " + width,
          disabledHover.disabled &&
            disabledHover.opacity === "0.5" &&
            unchanged(disabled, disabledHover) &&
            palette(
              disabledHover,
              "rgba(0, 0, 0, 0)",
              "rgb(48, 44, 55)",
              "rgb(112, 87, 155)",
            ),
          disabledHover,
        );
        await operate(selector, "inactive", "enable");
        await cdp("Input.dispatchMouseEvent", {
          type: "mouseMoved",
          x: 0,
          y: 0,
          buttons: 0,
        });
        for (const target of name === "backups"
          ? ["active"]
          : ["inactive", "active"]) {
          await operate(selector, target, "sentinel");
          await key("Tab");
          await settle();
          const focused = await sample(selector, target);
          record(
            id + "-focus-" + target,
            name +
              " native keyboard focus remains visible on " +
              target +
              " at " +
              width,
            focused.focused &&
              focused.focusVisible &&
              focused.outline.join("|") ===
                [
                  "2px",
                  "solid",
                  target === "active" && !soft
                    ? "rgb(255, 255, 255)"
                    : "rgb(195, 68, 67)",
                  "-3px",
                ].join("|") &&
              palette(
                focused,
                target === "active" ? selectedBg : "rgba(0, 0, 0, 0)",
                target === "active" ? selectedInk : "rgb(48, 44, 55)",
                target === "active" ? selectedInk : "rgb(112, 87, 155)",
              ),
            focused,
          );
          await evaluate(
            "document.getElementById('tab-audit-sentinel')?.remove()",
          );
        }
        const destination = await sample(selector, "inactive");
        await operate(
          selector,
          name === "backups" ? "active" : "inactive",
          "sentinel",
        );
        await key("Tab");
        await key(name === "backups" ? "ArrowLeft" : "Enter");
        await delay(120);
        await settle();
        const activated = await sample(selector);
        record(
          id + "-keyboard-activate",
          name +
            " keyboard activation selects the intended real panel at " +
            width,
          activated.label === destination.label &&
            activated.selectedCount === 1 &&
            palette(activated, selectedBg, selectedInk),
          { expected: destination.label, actual: activated },
        );
        await evaluate(
          "document.getElementById('tab-audit-sentinel')?.remove()",
        );
      }
    }
    for (const width of [320, 390]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: true,
      });
      await cdp("Emulation.setTouchEmulationEnabled", {
        enabled: true,
        maxTouchPoints: 1,
      });
      for (const descriptor of descriptors) {
        const [name, , selector] = descriptor;
        await open(descriptor);
        await operate(selector, "inactive", "scroll");
        const before = await sample(selector, "inactive"),
          prior = await sample(selector);
        await cdp("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: [{ x: before.box.x, y: before.box.y }],
        });
        await cdp("Input.dispatchTouchEvent", {
          type: "touchEnd",
          touchPoints: [],
        });
        await delay(180);
        await settle();
        const active = await sample(selector),
          inactive = await sample(selector, "inactive");
        const soft = name === "karnameh-unit";
        record(
          name + "-touch-" + width,
          name +
            " touch selection has no sticky hover or changed unselected palette at " +
            width,
          before.touchOnly &&
            active.label === before.label &&
            active.label !== prior.label &&
            active.selectedCount === 1 &&
            palette(
              active,
              soft ? "rgb(255, 245, 243)" : "rgb(195, 68, 67)",
              soft ? "rgb(195, 68, 67)" : "rgb(255, 255, 255)",
            ) &&
            palette(
              inactive,
              "rgba(0, 0, 0, 0)",
              "rgb(48, 44, 55)",
              "rgb(112, 87, 155)",
            ),
          { before, active, inactive },
        );
      }
    }
    const after = await evaluate(
      "(async()=>JSON.stringify({records:(await EduV24.snapshotInstallation()).stores.records,bank:await EduQuestionBankRepository.read()}))()",
    );
    record(
      "no-record-writes",
      "Tab navigation, hover, keyboard and touch leave school records and question bank unchanged",
      after === data,
    );
  } finally {
    await cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
    await evaluate(
      "document.getElementById('tab-audit-sentinel')?.remove();closeModal();__buttonSurfaceCleanup()",
    );
  }
}

module.exports = run;
module.exports.run = run;
module.exports.checkAssessmentStageSwitches = checkAssessmentStageSwitches;
if (require.main === module)
  main({ stage: "tab-interactions", runExtra: run }).catch((error) => {
    console.error(error.stack || String(error));
    process.exitCode = 2;
  });
