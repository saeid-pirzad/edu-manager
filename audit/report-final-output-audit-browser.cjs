"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");

async function run(env) {
  const { evaluate, cdp, cases } = env;
  await require("./browser-ready.cjs")(env);
  await evaluate(
    "(" + require("./report-surface-layout.cjs").setup.toString() + ")()",
  );
  await evaluate(
    "globalThis.__finalOutputShowStudent=(" +
      require("./student-report-browser.cjs").showStudentReport.toString() +
      ")",
  );
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "edu-final-output-print-"),
  );
  try {
    await cdp("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 900,
      deviceScaleFactor: 1,
      mobile: true,
    });
    const screen = await evaluate(`(async()=>{
      await __finalOutputShowStudent({schoolId:__reportSurfaceIds.school,classId:__reportSurfaceIds.a,studentId:__reportSurfaceIds.a+'_student_1'});
      const performance=document.querySelector('#karnamehTabOutput details[data-student-section=performance]');
      if(!performance)throw Error('Student performance disclosure is missing');
      if(!performance.open)performance.querySelector(':scope > summary').click();
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const bar=document.querySelector('#karnamehTabOutput .report-performance-presence-bar');
      const geometry={height:bar.getBoundingClientRect().height,segments:[...bar.children].map(node=>node.getBoundingClientRect().height)};
      globalThis.__finalOutputStores=JSON.stringify((await EduV24.snapshotInstallation()).stores);
      const html=document.querySelector('#karnamehTabOutput').innerHTML,rejected=[];
      for(const kind of ['txt','text','json'])rejected.push(await EduStudentReports.output(kind)===false);
      const removedRoutes=rejected.every(Boolean)&&html===document.querySelector('#karnamehTabOutput').innerHTML;
      globalThis.__EDU_PRINT_TEST__=true;
      try{if(!await EduStudentReports.output('print'))throw Error('Print failed');}finally{delete globalThis.__EDU_PRINT_TEST__;}
      addEventListener('beforeprint',()=>{const bar=document.querySelector('#printRoot .report-performance-presence-bar');globalThis.__finalOutputNativeBar=bar?.getBoundingClientRect().height;},{once:true});
      return {...geometry,removedRoutes};
    })()`);
    await cdp("Emulation.setEmulatedMedia", { media: "print" });
    const printed = await evaluate(`(()=>{
      const bar=document.querySelector('#printRoot .report-performance-presence-bar');
      return {height:bar.getBoundingClientRect().height,segments:[...bar.children].map(node=>node.getBoundingClientRect().height),captionsVisible:[...document.querySelectorAll('#printRoot [data-performance-metric] small')].every(node=>getComputedStyle(node).display!=='none'),liveClosed:[...document.querySelectorAll('#karnamehTabOutput .report-session-disclosure,#karnamehTabOutput .report-session-compact')].every(node=>!node.open)};
    })()`);
    const pdf = await cdp("Page.printToPDF", {
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: false,
    });
    fs.writeFileSync(
      path.join(directory, "parent-390.pdf"),
      Buffer.from(pdf.data, "base64"),
    );
    const nativeHeight = await evaluate("globalThis.__finalOutputNativeBar");
    cases.push({
      id: "FINAL_OUTPUT_NATIVE_PRESENCE_BAR",
      name: "The five-pixel source bar and segments survive actual guarded native printing",
      pass:
        screen.height === 5 &&
        printed.height === 5 &&
        nativeHeight === 5 &&
        screen.segments.length > 0 &&
        screen.segments.length === printed.segments.length &&
        screen.segments.every((height) => height === 5) &&
        printed.segments.every((height) => height === 5) &&
        printed.captionsVisible &&
        printed.liveClosed,
      observed: { screen, printed, nativeHeight },
    });
    await cdp("Emulation.setEmulatedMedia", { media: "" });
    const unchanged = await evaluate(
      "(async()=>globalThis.__finalOutputStores===JSON.stringify((await EduV24.snapshotInstallation()).stores))()",
    );
    cases.push({
      id: "FINAL_OUTPUT_REMOVED_ROUTES_NO_WRITES",
      name: "Removed TXT/JSON routes reject without UI or persistent data writes",
      pass: screen.removedRoutes && unchanged,
      observed: { removedRoutes: screen.removedRoutes, unchanged },
    });
  } finally {
    console.log("Final output PDF artifact: " + directory);
    await cdp("Emulation.setEmulatedMedia", { media: "" });
    await cdp("Emulation.clearDeviceMetricsOverride");
    await evaluate(
      "document.getElementById('printRoot')?.remove();document.getElementById('printPageStyle')?.remove();delete globalThis.__finalOutputStores;delete globalThis.__finalOutputNativeBar;delete globalThis.__finalOutputShowStudent;globalThis.__reportSurfaceCleanup?.()",
    );
  }
}
module.exports = run;
if (require.main === module)
  require("./data-integrity.cjs")
    .main({ stage: "final-output-audit", runExtra: run })
    .catch((error) => {
      console.error(error);
      process.exitCode = 2;
    });
