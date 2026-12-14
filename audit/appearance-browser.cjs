"use strict";

const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  ready = require("./browser-ready.cjs"),
  { settleThemePaint } = require("./theme-browser.cjs"),
  { showStudentReport } = require("./student-report-browser.cjs"),
  { setup } = require("./report-surface-layout.cjs");

function readAppearance() {
  const root = document.documentElement,
    body = getComputedStyle(document.body),
    color = (value) =>
      String(value)
        .match(/[\d.]+/g)
        ?.slice(0, 3)
        .map(Number),
    luminance = ([r, g, b]) =>
      [r, g, b]
        .map((channel) => channel / 255)
        .map((channel) =>
          channel <= 0.04045
            ? channel / 12.92
            : ((channel + 0.055) / 1.055) ** 2.4,
        )
        .reduce(
          (sum, channel, index) =>
            sum + channel * [0.2126, 0.7152, 0.0722][index],
          0,
        ),
    background = luminance(color(body.backgroundColor)),
    foreground = luminance(color(body.color));
  return {
    mode: EduAppearance.getMode(),
    theme: root.dataset.theme,
    themeColor: document.querySelector('meta[name="theme-color"]').content,
    navigationSurface: getComputedStyle(root)
      .getPropertyValue("--theme-nav-surface")
      .trim(),
    systemDark: matchMedia("(prefers-color-scheme: dark)").matches,
    selected: document.querySelector(".appearance-settings input:checked")
      ?.value,
    background,
    contrast:
      (Math.max(background, foreground) + 0.05) /
      (Math.min(background, foreground) + 0.05),
    width: innerWidth,
    fits: root.scrollWidth <= innerWidth + 1,
  };
}

async function run(env) {
  const { cdp, evaluate, cases, delay } = env,
    directory = fs.mkdtempSync(path.join(os.tmpdir(), "edu-appearance-")),
    paint = () => evaluate("(" + settleThemePaint.toString() + ")()"),
    appearance = () => evaluate("(" + readAppearance.toString() + ")()"),
    record = (id, name, pass, observed) =>
      cases.push({ id: "APPEARANCE_" + id, name, pass: !!pass, observed }),
    scheme = (value, media = "screen") =>
      cdp("Emulation.setEmulatedMedia", {
        media,
        features: [{ name: "prefers-color-scheme", value }],
      });
  async function waitFor(expression, subject) {
    for (let attempt = 0; attempt < 75; attempt++) {
      if (await evaluate(expression)) return;
      await delay(50);
    }
    throw Error(subject + " did not settle.");
  }
  async function openSettings() {
    await evaluate(`(() => {
      document.querySelector('#pwaWelcome[open] #pwaWelcomeLater')?.click();
      closeModal();
      const settings = document.querySelector('.topbar [data-header-action="settings"]');
      if (!settings) throw Error('Settings action is missing');
      settings.click();
    })()`);
    await waitFor(
      '!!document.querySelector("#modal:not(.hidden) .appearance-settings")',
      "Appearance settings",
    );
    await paint();
  }
  async function choose(mode) {
    await evaluate(`(() => {
      const option = document.querySelector('.appearance-settings input[data-appearance-mode][value="${mode}"]');
      if (!option) throw Error('Appearance option is missing');
      option.click();
    })()`);
    await paint();
    return appearance();
  }
  async function screenshot(name) {
    await evaluate(
      "document.querySelector('#pwaWelcome[open] #pwaWelcomeLater')?.click();document.activeElement?.blur?.()",
    );
    await paint();
    const shot = await cdp("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: false,
    });
    const file = path.join(directory, name + ".png");
    fs.writeFileSync(file, Buffer.from(shot.data, "base64"));
    return file;
  }
  try {
    await ready(env);
    await evaluate("(" + setup.toString() + ")()");
    await evaluate("closeModal();goSchools()");
    await scheme("light");
    await openSettings();
    const initial = await appearance();
    const before = await evaluate(
      "EduV24.snapshotInstallation().then(file=>JSON.stringify([file.activeWorkspace,file.stores]))",
    );
    record(
      "DEFAULT",
      "A fresh profile shows the existing light theme and selects its settings choice",
      initial.mode === "light" &&
        initial.theme === "light" &&
        initial.themeColor === "#33303d" &&
        initial.selected === "light" &&
        initial.background >= 0.7,
      initial,
    );
    const dark = await choose("dark");
    const after = await evaluate(
      "EduV24.snapshotInstallation().then(file=>JSON.stringify([file.activeWorkspace,file.stores]))",
    );
    record(
      "EXPLICIT",
      "The settings radio switches to the dark palette without changing school records",
      dark.mode === "dark" &&
        dark.theme === "dark" &&
        dark.themeColor === dark.navigationSurface &&
        dark.selected === "dark" &&
        !dark.systemDark &&
        dark.background <= 0.2 &&
        dark.contrast >= 4.5 &&
        before === after,
      { ...dark, sameSchoolData: before === after },
    );
    await ready(env);
    await openSettings();
    const reloaded = await appearance();
    record(
      "PERSISTENCE",
      "Reload restores dark appearance and the matching radio while system light is active",
      reloaded.mode === "dark" &&
        reloaded.theme === "dark" &&
        reloaded.selected === "dark" &&
        !reloaded.systemDark,
      reloaded,
    );
    const systemLight = await choose("system");
    await scheme("dark");
    await waitFor(
      'document.documentElement.dataset.theme === "dark"',
      "Live system dark preference",
    );
    const systemDark = await appearance();
    const manualLight = await choose("light");
    await scheme("light");
    await scheme("dark");
    const stillLight = await appearance();
    record(
      "SYSTEM",
      "System mode follows a live color preference change, and manual light overrides system dark",
      systemLight.mode === "system" &&
        systemLight.theme === "light" &&
        systemDark.mode === "system" &&
        systemDark.systemDark &&
        systemDark.theme === "dark" &&
        manualLight.mode === "light" &&
        stillLight.mode === "light" &&
        stillLight.systemDark &&
        stillLight.theme === "light",
      { systemLight, systemDark, manualLight, stillLight },
    );
    for (const width of [390, 1280]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: width === 390,
      });
      for (const mode of ["light", "dark"]) {
        await openSettings();
        await choose(mode);
        const settingsFits = await evaluate(`(() => {
          const field = document.querySelector('.appearance-settings');
          const row = field.getBoundingClientRect();
          const choices = [...field.querySelectorAll('label')];
          return row.width > 0 && choices.length === 3 && choices.every((choice) => {
            const box = choice.getBoundingClientRect();
            return box.width > 0 && box.height >= 32 && box.left >= row.left - 1
              && box.right <= row.right + 1 && choice.scrollWidth <= choice.clientWidth + 1;
          });
        })()`);
        if (mode === "dark" && width === 390)
          await screenshot("settings-dark-" + width);
        await evaluate("closeModal();goSchools();window.scrollTo(0,0)");
        const file = await screenshot("dashboard-" + mode + "-" + width);
        const dashboard = await appearance();
        record(
          "DASHBOARD_" + mode.toUpperCase() + "_" + width,
          "Dashboard and appearance controls fit the " +
            width +
            "px viewport in " +
            mode +
            " mode",
          dashboard.width === width &&
            dashboard.theme === mode &&
            dashboard.fits &&
            dashboard.contrast >= 4.5 &&
            settingsFits,
          { ...dashboard, settingsFits, file },
        );
      }
    }
    await evaluate("(" + setup.toString() + ")()");
    await evaluate(
      "(async()=>{" +
        "const ids=globalThis.__reportSurfaceIds;" +
        "await (" +
        showStudentReport.toString() +
        ")({schoolId:ids.school,classId:ids.a,studentId:ids.a+'_student_1'});" +
        "})()",
    );
    const preview = await evaluate(`(() => {
      const paper = document.querySelector('#karnamehTabOutput .periodic-document');
      const style = paper && getComputedStyle(paper);
      const context = document.createElement("canvas").getContext("2d");
      const normalize = value => {context.fillStyle = value; return context.fillStyle;};
      return {
        dark: document.documentElement.dataset.theme === "dark",
        paper: style?.backgroundColor,
        text: style?.color,
        matchesDarkPalette: !!style &&
          normalize(style.backgroundColor) === normalize(style.getPropertyValue("--theme-surface").trim()) &&
          normalize(style.color) === normalize(style.getPropertyValue("--theme-ink").trim()) &&
          normalize(style.backgroundColor) !== "#ffffff",
        gradeTable: !!paper?.querySelector(".karnameh-student-sheet table"),
      };
    })()`);
    record(
      "REPORT_PREVIEW",
      "The on-screen report and its grade table follow the dark application palette",
      preview.dark && preview.matchesDarkPalette && preview.gradeTable,
      preview,
    );
    await evaluate(
      'document.querySelector("#karnamehTabOutput .periodic-document").scrollIntoView({block:"start"})',
    );
    await screenshot("student-report-dark-preview");
    await evaluate(`(async () => {
      globalThis.__EDU_PRINT_TEST__ = true;
      try {
        if (!await EduStudentReports.output('print')) throw Error('Report print did not prepare');
      } finally {
        delete globalThis.__EDU_PRINT_TEST__;
      }
    })()`);
    await scheme("dark", "print");
    await paint();
    const print = await evaluate(`(() => {
      const root = document.getElementById("printRoot");
      const paper = root.querySelector(".periodic-document");
      return {
        printMedia: matchMedia("print").matches,
        darkPreference: EduAppearance.getMode() === "dark",
        body: getComputedStyle(document.body).backgroundColor,
        root: getComputedStyle(root).backgroundColor,
        paper: getComputedStyle(paper).backgroundColor,
        paperInk: getComputedStyle(paper).color,
        gradeTable: !!paper.querySelector(".karnameh-student-sheet table"),
      };
    })()`);
    record(
      "PRINT",
      "A real print snapshot from dark mode keeps white paper and a populated grade table",
      print.printMedia &&
        print.darkPreference &&
        print.body === "rgb(255, 255, 255)" &&
        print.root === "rgb(255, 255, 255)" &&
        print.paper === "rgb(255, 255, 255)" &&
        print.paperInk === "rgb(48, 44, 55)" &&
        print.gradeTable,
      print,
    );
    const pdf = await cdp("Page.printToPDF", {
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: false,
    });
    const bytes = Buffer.from(pdf.data, "base64");
    const pdfPath = path.join(directory, "student-report-from-dark-mode.pdf");
    fs.writeFileSync(pdfPath, bytes);
    if (process.platform === "win32") {
      const raster = require("./pdf-raster.cjs").rasterizePdf(
        pdfPath,
        path.join(directory, "student-report-pdf"),
        1000,
      );
      const pages = raster.pages.map(({ ink }) => ({
        darkFraction: ink.inkPixels / (ink.width * ink.height),
      }));
      record(
        "PDF",
        "Native PDF pages exported while dark mode is selected contain ink on light paper",
        bytes.subarray(0, 5).toString() === "%PDF-" &&
          pages.length > 0 &&
          pages.every(
            ({ darkFraction }) => darkFraction > 0 && darkFraction <= 0.25,
          ),
        { pages, file: pdfPath },
      );
    }
    await scheme("dark");
    await paint();
    const returned = await appearance();
    const liveReport = await evaluate(`(() => {
      const paper = document.querySelector('#karnamehTabOutput .periodic-document');
      return {
        background: getComputedStyle(paper).backgroundColor,
        temporaryPalette: !!document.querySelector('[data-print-palette]'),
      };
    })()`);
    record(
      "PRINT_RETURN",
      "Leaving print restores the original dark interface preference",
      returned.mode === "dark" &&
        returned.theme === "dark" &&
        returned.background <= 0.2 &&
        liveReport.background === preview.paper &&
        !liveReport.temporaryPalette,
      { ...returned, liveReport },
    );
    const examTheme = await evaluate(`(async () => {
      const exam = {
        title: "آزمون آزمایشی", courseTitle: "طراحی وب",
        school: "هنرستان آزمایشی", teacher: "دبیر آزمایشی",
        date: "2026-12-15", duration: 45,
        questions: [{
          id: "appearance-essay", type: "essay", score: 100,
          text: "یک ویژگی صفحهٔ وب را توضیح دهید.", answer: "پاسخ آزمایشی",
        }],
      };
      const sheet = EduQuestionBankUI.sheet(exam);
      document.body.append(sheet);
      let output;
      const observer = new MutationObserver(() => {
        const frame = document.querySelector(".qb-print-frame");
        if (!frame || frame.dataset.appearanceAudit) return;
        frame.dataset.appearanceAudit = "true";
        frame.contentWindow.print = () => {
          const doc = frame.contentDocument;
          const paper = doc.querySelector(".qb-sheet");
          output = {
            hostTheme: document.documentElement.dataset.theme,
            paper: frame.contentWindow.getComputedStyle(paper).backgroundColor,
            body: frame.contentWindow.getComputedStyle(doc.body).backgroundColor,
          };
          frame.contentWindow.dispatchEvent(new Event("afterprint"));
        };
      });
      observer.observe(document.body, { childList: true });
      try {
        const style = getComputedStyle(sheet);
        const preview = style.backgroundColor;
        const context = document.createElement("canvas").getContext("2d");
        context.fillStyle = preview;
        const previewColor = context.fillStyle;
        context.fillStyle = style.getPropertyValue("--theme-surface").trim();
        const darkPreview = previewColor === context.fillStyle && previewColor !== "#ffffff";
        await EduQuestionBankUI.print(exam);
        return { preview, darkPreview, output };
      } finally {
        observer.disconnect();
        sheet.remove();
      }
    })()`);
    record(
      "EXAM_PREVIEW_AND_PRINT",
      "The exam sheet follows the dark UI while its own print iframe stays white",
      examTheme.darkPreview &&
        examTheme.output?.hostTheme === "dark" &&
        examTheme.output.paper === "rgb(255, 255, 255)" &&
        examTheme.output.body === "rgb(255, 255, 255)",
      examTheme,
    );
  } finally {
    console.log("Appearance screenshots and PDF: " + directory);
    await cdp("Emulation.setEmulatedMedia", { media: "", features: [] });
    await cdp("Emulation.clearDeviceMetricsOverride");
  }
}

module.exports = run;
if (require.main === module)
  require("./data-integrity.cjs")
    .main({ stage: "appearance", runBaseline: false, runExtra: run })
    .catch((error) => {
      console.error(error);
      process.exitCode = 2;
    });
