"use strict";
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");

function showAnnual() {
  const ids = globalThis.__reportSurfaceIds;
  closeModal();
  goReports();
  EduPeriodicReports.selectScope(ids.school, ids.a);
  setReportTab("annual");
  // Stress native select intrinsic sizing without changing the saved directory.
  for (const [token, text] of [
    [
      "2",
      "هنرستان فنی و حرفه‌ای نمونهٔ شهید بهشتی — مجتمع آموزشی شبکه و نرم‌افزار رایانه منطقهٔ یک",
    ],
    ["3", "یازدهم شبکه و نرم‌افزار رایانه — گروه آموزش تخصصی و کارگاهی الف"],
  ]) {
    const select = document.querySelector(
      '[data-legacy-change="reports-periodic-render:' + token + '"]',
    );
    if (select?.selectedOptions[0])
      select.selectedOptions[0].textContent = text;
  }
  scrollTo(0, 0);
}

function measureAnnual() {
  const root = document.querySelector(".periodic-controls"),
    grid = root.querySelector(".periodic-annual-grid"),
    style = getComputedStyle(grid),
    tracks = (style.gridTemplateColumns.match(/[\d.]+px/g) || []).map(
      parseFloat,
    ),
    fields = [...grid.children],
    boxes = fields.map((field) => field.getBoundingClientRect()),
    expectedTracks = innerWidth < 640 ? 1 : innerWidth < 1100 ? 2 : 4,
    controls = fields.map((field) =>
      field.querySelector("select,input,strong").getBoundingClientRect(),
    ),
    alignedRows = controls.every((box, index) => {
      const first = controls[index - (index % expectedTracks)];
      return (
        Math.abs(box.top - first.top) <= 1 &&
        Math.abs(box.bottom - first.bottom) <= 1
      );
    }),
    overlaps = boxes.some((a, index) =>
      boxes.some(
        (b, other) =>
          other > index &&
          Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1,
      ),
    ),
    labels = [...grid.querySelectorAll(":scope>label")],
    measurements = labels.map((label) => {
      const control = label.querySelector("select,input"),
        box = control.getBoundingClientRect(),
        labelBox = label.getBoundingClientRect(),
        range = document.createRange(),
        labelStyle = getComputedStyle(label),
        controlStyle = getComputedStyle(control);
      range.selectNodeContents(label.firstChild);
      const text = range.getBoundingClientRect();
      return {
        label: label.firstChild.textContent.trim(),
        width: box.width,
        height: box.height,
        font: parseFloat(controlStyle.fontSize),
        labelFont: parseFloat(labelStyle.fontSize),
        labelRightGap: Math.abs(text.right - labelBox.right),
        labelClear:
          text.bottom <= box.top - 2 &&
          text.left >= labelBox.left - 1 &&
          text.right <= labelBox.right + 1,
        selected: control.selectedOptions?.[0]?.textContent,
      };
    }),
    year = grid.querySelector(".periodic-year-field strong"),
    yearField = year.parentElement,
    yearLabel = document.createRange();
  yearLabel.selectNodeContents(yearField.querySelector("span"));
  return {
    viewport: innerWidth,
    tracks,
    expectedTracks,
    fieldCount: fields.length,
    alignedRows,
    noSpanningFields: boxes.every(
      (box) => box.width <= Math.max(...tracks) + 1,
    ),
    controlsFillFields: controls.every(
      (box, index) =>
        Math.abs(box.width - boxes[index].width) <= 1 &&
        Math.abs(box.left - boxes[index].left) <= 1 &&
        Math.abs(box.right - boxes[index].right) <= 1,
    ),
    yearLabelRightGap: Math.abs(
      yearLabel.getBoundingClientRect().right -
        yearField.getBoundingClientRect().right,
    ),
    fits:
      document.documentElement.scrollWidth <= innerWidth + 1 &&
      root.scrollWidth <= root.clientWidth + 1 &&
      grid.scrollWidth <= grid.clientWidth + 1,
    overlaps,
    measurements,
    yearHeight: year.getBoundingClientRect().height,
    year: year.textContent.trim(),
    noTermOrCalendarFields:
      !grid.querySelector("input[type=date]") &&
      !grid.querySelector(
        '[data-legacy-change-arg2="annualFirstId"],[data-legacy-change-arg2="annualSecondId"]',
      ),
    statusOutside: !grid.contains(
      document.getElementById("annualSourceStatus"),
    ),
    managementOnly: !grid.querySelector(
      '[data-legacy-change="reports-periodic-render:0"],[data-legacy-change="reports-periodic-render:5"]',
    ),
  };
}

async function run(env) {
  const { evaluate, cdp, delay, cases } = env,
    previews = fs.mkdtempSync(path.join(os.tmpdir(), "edu-annual-layout-")),
    page = (fn, value) =>
      evaluate("(" + fn.toString() + ")(" + JSON.stringify(value) + ")"),
    check = (id, pass, observed) =>
      cases.push({ id: "ANNUAL_LAYOUT_" + id, name: id, pass, observed });
  await require("./browser-ready.cjs")(env);
  await evaluate(
    "(" + require("./report-surface-layout.cjs").setup.toString() + ")()",
  );
  const before = await evaluate(
    "EduV24.snapshotInstallation().then(snapshot=>JSON.stringify([snapshot.activeWorkspace,snapshot.stores.catalog,snapshot.stores.records]))",
  );
  try {
    for (const width of [
      320, 340, 341, 390, 600, 639, 640, 700, 701, 768, 820, 1024, 1099, 1100,
      1280, 1440,
    ]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height: 1100,
        deviceScaleFactor: 1,
        mobile: width < 1000,
      });
      for (const audience of ["management"]) {
        await page(showAnnual, audience);
        await delay(50);
        const observed = await page(measureAnnual);
        check(
          audience + "_" + width,
          observed.tracks.length === observed.expectedTracks &&
            observed.fieldCount === 4 &&
            observed.alignedRows &&
            observed.noSpanningFields &&
            observed.controlsFillFields &&
            observed.yearLabelRightGap <= 1 &&
            observed.tracks.every((track) => track >= 220) &&
            observed.fits &&
            !observed.overlaps &&
            observed.measurements.every(
              (field) =>
                field.width >= 220 &&
                Math.abs(field.height - 48) <= 1 &&
                field.font >= (width < 1100 ? 16 : 14) &&
                field.labelFont >= 12 &&
                field.labelRightGap <= 1 &&
                field.labelClear,
            ) &&
            Math.abs(observed.yearHeight - 48) <= 1 &&
            observed.year === "1405-1406" &&
            observed.noTermOrCalendarFields &&
            observed.statusOutside &&
            observed.managementOnly,
          observed,
        );
        if ([320, 390, 600, 768, 820, 1024, 1280, 1440].includes(width)) {
          const shot = await cdp("Page.captureScreenshot", { format: "png" });
          fs.writeFileSync(
            path.join(previews, audience + "-" + width + ".png"),
            Buffer.from(shot.data, "base64"),
          );
        }
      }
    }
    const generated = await evaluate(`(async()=>{
      await EduPeriodicReports.generate();const model=EduPeriodicReports.getLast();
      return {annual:model?.mode==='annual',management:model?.audience==='management',noIndividualSelection:!model?.student,sessions:model?.sessions.length===2,output:!!document.querySelector('#periodicReportOutput .periodic-document')};
    })()`);
    check(
      "MANAGEMENT_GENERATION_WITHOUT_PARENT_SELECTOR",
      Object.values(generated).every(Boolean),
      generated,
    );
    const after = await evaluate(
      "EduV24.snapshotInstallation().then(snapshot=>JSON.stringify([snapshot.activeWorkspace,snapshot.stores.catalog,snapshot.stores.records]))",
    );
    check("NO_SAVED_DATA_OR_TERM_CHANGES", before === after);
  } finally {
    console.log("Annual layout previews: " + previews);
    await evaluate("globalThis.__reportSurfaceCleanup?.()");
    await cdp("Emulation.clearDeviceMetricsOverride");
  }
}
module.exports = run;
if (require.main === module)
  require("./data-integrity.cjs")
    .main({ stage: "annual-report-layout", runExtra: run })
    .catch((error) => {
      console.error(error.stack || String(error));
      process.exitCode = 2;
    });
