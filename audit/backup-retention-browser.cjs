"use strict";
async function run(env) {
  const { evaluate, cases } = env;
  await require("./browser-ready.cjs")(env);
  await evaluate(
    "(" + require("./report-surface-layout.cjs").setup.toString() + ")()",
  );
  const observed = await evaluate(
    "(" +
      (async () => {
        const source = await EduV24.snapshotInstallation();
        const classroom = source.stores.records.find((r) =>
          r.logical.startsWith("class:"),
        );
        const sessionRow = source.stores.records.find(
          (r) =>
            r.logical.startsWith("session:") &&
            r.value.classId === classroom.value.id,
        );
        const sourceId = "retention_support";
        classroom.value.lessons.push({
          id: sourceId,
          name: "زمان مکمل آزمایشی",
          usage: "supplemental",
          gradeMode: "standard",
          poudmans: [],
        });
        sessionRow.value.scheduledLessonId = sourceId;
        sessionRow.value.scheduledLessonName = "زمان مکمل آزمایشی";
        source.requiredFeatures = [
          ...new Set([
            ...(source.requiredFeatures || []),
            "supplemental-lessons-v1",
          ]),
        ];
        const period = EduV24.validateFullBackup(source).find(
          (p) => p.period.id === sessionRow.workspace,
        );
        const historical = structuredClone(period.data);
        const historicLesson = historical.schools
          .flatMap((s) => s.classes)
          .find((c) => c.id === classroom.value.id)
          .lessons.find((l) => l.id === sourceId);
        delete historicLesson.usage;
        const old = historical.sessions.find(
          (s) => s.id === sessionRow.value.id,
        );
        const destination = old.lessonId;
        old.lessonId = sourceId;
        delete old.scheduledLessonId;
        delete old.scheduledLessonName;
        historical.supplementalPlans = {
          [sourceId]: {
            classId: classroom.value.id,
            destinations: { [old.id]: destination },
          },
        };
        source.stores.backups = Array.from({ length: 24 }, (_, i) => ({
          id: "retention" + String(i).padStart(2, "0"),
          workspace: sessionRow.workspace,
          label: EduBackupRetention.transferLabel,
          at: new Date(Date.UTC(2026, 10, i + 1)).toISOString(),
          db: structuredClone(historical),
        }));
        source.stores.backups.push({
          id: "ordinary",
          workspace: sessionRow.workspace,
          label: "پشتیبان مستقل",
          at: new Date().toISOString(),
          db: structuredClone(period.data),
        });
        const inputText = JSON.stringify(source);
        EduV24.validateFullBackup(source);
        EduV24.previewFullBackup(source);
        const retentionExplained = document
          .querySelector(".full-restore")
          .textContent.includes("هشت نقطهٔ بازیابی");
        document.getElementById("fullRestoreConfirmed").checked = true;
        await EduV24.restoreFullBackup();
        await EduV24.test.settle();
        const local = await EduV24.snapshotInstallation();
        const rowsEqual = (file) =>
          JSON.stringify(file.stores.records) ===
          JSON.stringify(local.stores.records);
        const otherStoresEqual = (file) =>
          ["catalog", "records", "events", "undo", "reports"].every(
            (name) =>
              JSON.stringify(file.stores[name]) ===
              JSON.stringify(local.stores[name]),
          ) &&
          JSON.stringify(file.gradeDrafts) ===
            JSON.stringify(local.gradeDrafts) &&
          JSON.stringify(file.reportDrafts) ===
            JSON.stringify(local.reportDrafts);
        const captures = [],
          previousDownload = downloadLocalFile,
          previousPicker = window.showSaveFilePicker;
        let handle;
        const readConnection = () =>
          new Promise((resolve, reject) => {
            const request = EduV24.test
              .getConnection()
              .transaction("drafts")
              .objectStore("drafts")
              .get("EduManager.singleFile");
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
          });
        const wait = async (predicate) => {
          for (let i = 0; i < 160; i++) {
            if (await predicate()) return;
            await new Promise((resolve) => setTimeout(resolve, 50));
          }
          throw Error("Backup retention browser save timed out");
        };
        try {
          downloadLocalFile = (blob, name) => captures.push({ blob, name });
          await EduV24.exportFullBackup();
          await EduV24.openBackupShare();
          if (!EduV24.downloadPreparedBackup())
            throw Error("Prepared share file missing");
          const manual = JSON.parse(await captures[0].blob.text()),
            shared = JSON.parse(await captures[1].blob.text());
          closeModal();
          const directory = await navigator.storage.getDirectory();
          window.showSaveFilePicker = async (options) => {
            handle = await directory.getFileHandle(options.suggestedName, {
              create: true,
            });
            return handle;
          };
          await EduV24.openBackups();
          const button = (action) =>
            document.querySelector(
              '#backupSchoolPanel [data-workspace-action="' + action + '"]',
            );
          button("single-file-choose").click();
          await wait(async () => !!(await readConnection())?.savedAt);
          const automatic = JSON.parse(await (await handle.getFile()).text());
          for (const file of [manual, shared, automatic])
            EduV24.validateFullBackup(file);
          const firstSaved = (await readConnection()).savedAt;
          button("single-file-save").click();
          await wait(
            async () => (await readConnection())?.savedAt !== firstSaved,
          );
          const repeated = JSON.parse(await (await handle.getFile()).text());
          const after = await EduV24.snapshotInstallation();
          button("single-file-stop").click();
          await wait(async () => !(await readConnection())?.handle);
          return {
            retentionExplained,
            sourceUnchanged: inputText === JSON.stringify(source),
            retained: local.stores.backups.map((row) => row.id),
            localCheckpointsUnchanged:
              JSON.stringify(local.stores.backups) ===
              JSON.stringify(after.stores.backups),
            recordsUnchanged: rowsEqual(after),
            outputs: [manual, shared, automatic, repeated].map((file, i) => ({
              route: [
                "download",
                "prepared-sharing",
                "automatic-file",
                "save-again",
              ][i],
              backups: file.stores.backups.map((row) => row.id),
              activeAndHistoryIntact: otherStoresEqual(file),
              bytes: new Blob([JSON.stringify(file)]).size,
            })),
          };
        } finally {
          downloadLocalFile = previousDownload;
          window.showSaveFilePicker = previousPicker;
          closeModal();
          if (handle)
            await (
              await navigator.storage.getDirectory()
            ).removeEntry(handle.name);
        }
      }).toString() +
      ")()",
  );
  cases.push({
    id: "RETENTION_RESTORE",
    name: "Import keeps eight latest completed transfer checkpoints and explains pruning before confirmation",
    pass:
      observed.retentionExplained &&
      observed.sourceUnchanged &&
      JSON.stringify(observed.retained) ===
        JSON.stringify(
          [
            ...Array.from({ length: 8 }, (_, i) => "retention" + (16 + i)),
            "ordinary",
          ].sort(),
        ),
    observed,
  });
  cases.push({
    id: "RETENTION_LOCAL",
    name: "All delivery routes keep local recovery checkpoints and active records intact",
    pass: observed.localCheckpointsUnchanged && observed.recordsUnchanged,
    observed,
  });
  for (const output of observed.outputs)
    cases.push({
      id: "RETENTION_" + output.route,
      name: "Delivery omits completed migration checkpoints and preserves educational records, history and drafts",
      pass:
        output.activeAndHistoryIntact &&
        JSON.stringify(output.backups) === '["ordinary"]',
      observed: output,
    });
}
if (require.main === module)
  require("./data-integrity.cjs")
    .main({
      stage: "backup-retention-delivery",
      runBaseline: false,
      runExtra: run,
    })
    .catch((error) => {
      console.error(error.stack || String(error));
      process.exitCode = 2;
    });
module.exports = { run };
