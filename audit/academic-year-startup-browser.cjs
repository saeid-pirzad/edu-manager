"use strict";
const { main } = require("./data-integrity.cjs");
async function run(env) {
  await require("./academic-year-browser.cjs").run(env);
  const legacy = await env.evaluate("window.auditLegacyInstallation");
  await env.evaluate(
    `(async()=>{await EduV24.test.settle();const source=window.auditLegacyInstallation,connection=EduV24.test.getConnection(),names=Object.keys(source.stores),tx=connection.transaction([...names,"drafts"],"readwrite"),done=EduDataStoreRuntime.transactionDone(tx);for(const name of names){tx.objectStore(name).clear();for(const row of source.stores[name])tx.objectStore(name).put(row);}tx.objectStore("drafts").clear();tx.objectStore("records").put({key:"@installation-reset",workspace:null,logical:"installation-reset",value:{token:"startup-fixture",phase:"complete",activeWorkspace:source.activeWorkspace,academicYear:"1405-1406"}});await done;localStorage.setItem("Edu24.activeWorkspace",source.activeWorkspace);})()`,
  );
  await require("./browser-ready.cjs")(env);
  env.cases.push(
    ...(await env.evaluate(
      `(async()=>{const snapshot=await EduV24.snapshotInstallation(),data=EduV24.test.getState().db,lesson=data.schools.find(s=>s.id==="school_a").classes.find(c=>c.id==="class_a").lessons.find(l=>l.id==="lesson_dual");return[{id:"YEAR-startup-schema",name:"startup atomically converts legacy IndexedDB to one annual workspace",pass:snapshot.version===3&&snapshot.schemaVersion===27&&snapshot.stores.catalog.length===1&&snapshot.stores.catalog[0].scope==="academic-year"},{id:"YEAR-startup-archive",name:"startup retains original source archive",pass:snapshot.stores.backups.some(row=>row.migrationArchive?.stores?.catalog?.length===2)},{id:"YEAR-startup-grades",name:"startup retains four assessment inputs including zero",pass:lesson.assessmentScores["assessment-2"].student_a.practical===0&&Object.keys(lesson.assessmentScores).length===4},{id:"YEAR-startup-sessions",name:"startup retains both historical sessions",pass:data.sessions.length===2}];})()`,
    )),
  );
  const before = await env.evaluate(
    "(async()=>JSON.stringify((await EduV24.snapshotInstallation()).stores.catalog.map(row=>({id:row.id,revision:row.revision}))))()",
  );
  await require("./browser-ready.cjs")(env);
  const after = await env.evaluate(
    "(async()=>JSON.stringify((await EduV24.snapshotInstallation()).stores.catalog.map(row=>({id:row.id,revision:row.revision}))))()",
  );
  env.cases.push({
    id: "YEAR-startup-idempotent",
    name: "a subsequent reload does not migrate or rewrite canonical records",
    pass: before === after,
  });
  const canonical = await env.evaluate("EduV24.snapshotInstallation()");
  const seeded = await env.evaluate(`(async(source)=>{
    source.stores.records.find(row=>row.workspace==='source_second'&&row.logical==='meta').value.settings.password='conflicting-test-password';
    const connection=EduV24.test.getConnection(),names=Object.keys(source.stores),tx=connection.transaction(names,'readwrite'),done=EduDataStoreRuntime.transactionDone(tx);
    for(const name of names){tx.objectStore(name).clear();for(const row of source.stores[name])tx.objectStore(name).put(row);}
    await done;return JSON.stringify({catalog:source.stores.catalog,records:source.stores.records});
  })(${JSON.stringify(legacy)})`);
  await env.cdp("Page.reload", { ignoreCache: true });
  let blocked = false;
  for (let i = 0; i < 200; i++) {
    try {
      blocked = await env.evaluate(
        "document.readyState==='complete'&&!!document.querySelector('[data-workspace-action=raw-recovery]')",
      );
    } catch {}
    if (blocked) break;
    await env.delay(50);
  }
  env.cases.push({
    id: "YEAR-conflict-safe-stop",
    name: "conflicting legacy sources stop startup before replacement",
    pass: blocked,
  });
  env.cases.push(
    ...(await env.evaluate(`(async(expected)=>{
    const original=downloadLocalFile;let captured;
    downloadLocalFile=(blob)=>{void blob.text().then(text=>{captured=JSON.parse(text);});};
    try{document.querySelector('[data-workspace-action=raw-recovery]').click();for(let i=0;i<200&&!captured;i++)await new Promise(r=>setTimeout(r,25));
      const sorted=value=>[...value].sort((a,b)=>String(a.key??a.id).localeCompare(String(b.key??b.id))),source=JSON.parse(expected);
      return[{id:'YEAR-conflict-original',name:'failed startup retains every original catalog and record byte',pass:!!captured&&JSON.stringify(sorted(captured.stores.catalog))===JSON.stringify(sorted(source.catalog))&&JSON.stringify(sorted(captured.stores.records))===JSON.stringify(sorted(source.records))},{id:'YEAR-conflict-recovery-download',name:'recovery action exports both untouched legacy sources',pass:captured?.format==='EduManager.RawRecovery'&&captured.stores.catalog.length===2}];
    }finally{downloadLocalFile=original;}
  })(${JSON.stringify(seeded)})`)),
  );
  await env.evaluate(
    `(async()=>{EduV24.previewFullBackup(${JSON.stringify(canonical)});document.getElementById('fullRestoreConfirmed').checked=true;await EduV24.restoreFullBackup();await EduV24.test.settle();})()`,
  );
  env.cases.push({
    id: "YEAR-conflict-recover",
    name: "a validated annual backup recovers failed startup",
    pass: await env.evaluate(
      "EduV24.getReportContext().ready&&!EduV24.getReportContext().blocked",
    ),
  });
}
if (require.main === module)
  main({
    stage: "academic-year-startup-migration",
    runBaseline: false,
    runExtra: run,
  }).catch((error) => {
    console.error(error);
    process.exitCode = 2;
  });
module.exports = run;
