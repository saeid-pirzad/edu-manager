"use strict";
const { main } = require("./data-integrity.cjs");
async function run(env) {
  await require("./browser-ready.cjs")(env);
  const info = await env.evaluate(
    `(async()=>{const cases=[],check=(id,pass)=>cases.push({id:"YEAR_EDITOR_"+id,name:id,pass:!!pass});const original=await EduV24.snapshotInstallation(),origin=EduV24.getReportContext().id;await EduV24.openAcademicYear();check("annual-only",!!document.getElementById("academicYearCreate")&&!document.getElementById("periodTerm"));document.getElementById("academicYearValue").value="1461-1462";document.getElementById("academicYearCreate").requestSubmit();for(let i=0;i<200;i++){if(EduV24.getReportContext().year==="1461-1462"&&EduV24.getReportContext().ready)break;await new Promise(r=>setTimeout(r,50));}const context=EduV24.getReportContext(),next=await EduV24.snapshotInstallation();check("created-year",context.year==="1461-1462"&&context.scope==="academic-year");check("one-record-per-year",new Set(next.stores.catalog.map(r=>r.year)).size===next.stores.catalog.length);check("original-retained",next.stores.catalog.some(r=>r.id===origin));const state=EduV24.test.getState().db;check("clear-history",state.sessions.length===0&&state.notHeldSessions.length===0&&state.schools.every(s=>s.classes.every(c=>c.lessons.every(l=>Object.values(l.assessmentScores).every(b=>Object.keys(b).length===0)))));return{cases,origin,original,created:context.id};})()`,
  );
  env.cases.push(...info.cases);
  await require("./browser-ready.cjs")(env);
  env.cases.push(
    ...(await env.evaluate(
      `(async()=>{const out=[],check=(id,pass)=>out.push({id:"YEAR_EDITOR_"+id,name:id,pass:!!pass});check("reload-selection",EduV24.getReportContext().id===${JSON.stringify(info.created)});await EduV24.openAcademicYear();const origin=${JSON.stringify(info.origin)};document.querySelector('[data-workspace-action="switch-period"][data-key="'+origin+'"]').click();for(let i=0;i<200;i++){if(EduV24.getReportContext().id===origin&&EduV24.getReportContext().ready)break;await new Promise(r=>setTimeout(r,50));}check("switch-existing-year",EduV24.getReportContext().id===origin);return out;})()`,
    )),
  );
  await env.evaluate(
    `(async()=>{closeModal();EduV24.previewFullBackup(${JSON.stringify(info.original)});document.getElementById("fullRestoreConfirmed").checked=true;await EduV24.restoreFullBackup();await EduV24.test.settle();})()`,
  );
  await require("./year-deletion-production-browser.cjs")(env);
}
module.exports = run;
if (require.main === module)
  main({ stage: "academic-year-manager", runExtra: run }).catch((error) => {
    console.error(error);
    process.exitCode = 2;
  });
