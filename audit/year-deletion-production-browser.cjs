"use strict";

const { main } = require("./data-integrity.cjs"),
  reloadReady = require("./browser-ready.cjs");

// Exercise the commands installed during an actual production bootstrap, not
// handlers installed while the audit flag was true and then reused afterward.
async function productionYearDeletionFlow() {
  const cases = [],
    check = (id, pass) =>
      cases.push({
        id: "YEAR_DELETE_PRODUCTION_" + id,
        name: id,
        pass: !!pass,
      }),
    wait = async (condition, label) => {
      for (let attempt = 0; attempt < 160; attempt++) {
        if (await condition()) return;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw Error("Production year deletion timed out: " + label);
    },
    snapshot = () => EduV24.snapshotInstallation(),
    signature = async () => JSON.stringify((await snapshot()).stores),
    openManager = async () => {
      await EduV24.openAcademicYear();
      await wait(() => document.querySelector(".academic-year-hub"), "manager");
    },
    createYear = async () => {
      await openManager();
      const year = document.getElementById("academicYearValue").value;
      document.getElementById("academicYearCopy").checked = false;
      document.getElementById("academicYearCreate").requestSubmit();
      await wait(() => {
        const current = EduV24.getReportContext();
        return current.year === year && current.ready && !current.saving;
      }, "new annual year");
      return EduV24.getReportContext().id;
    },
    openDelete = async (id) => {
      await openManager();
      const button = document.querySelector(
        '[data-workspace-action="delete-period"][data-key="' + id + '"]',
      );
      if (!button) throw Error("Annual year deletion button is missing");
      button.click();
      await wait(
        () => document.getElementById("periodDeletionConfirmed"),
        "delete preview",
      );
    },
    confirmButton = () =>
      document.querySelector('[data-workspace-action="confirm-delete-period"]');
  const originalConfirm = window.confirm;
  try {
    check(
      "TEST_API_ABSENT",
      globalThis.__EDU_TEST_MODE__ === false && !EduV24.test,
    );
    const origin = EduV24.getReportContext().id,
      firstCreated = await createYear(),
      activeCreated = await createYear();
    await openManager();
    check(
      "NO_LEGACY_MANAGEMENT_CONTROLS",
      !document.querySelector(
        '.academic-year-hub #periodTerm,.academic-year-hub #periodYear,.academic-year-hub [data-workspace-action="new-period"],.academic-year-hub [data-workspace-action="edit-period-label"]',
      ),
    );
    await openDelete(firstCreated);
    check("DELETE_COMMAND_OPENS_ANNUAL_PREVIEW", !!confirmButton());
    const beforeUnchecked = await signature();
    confirmButton().click();
    await wait(
      () => document.getElementById("operationError")?.textContent,
      "unchecked confirmation refusal",
    );
    check(
      "UNCHECKED_CONFIRMATION_PRESERVES_ALL_STORES",
      (await signature()) === beforeUnchecked,
    );
    document
      .querySelector('.period-delete [data-workspace-action="periods"]')
      .click();
    await wait(
      () => document.querySelector(".academic-year-hub"),
      "cancel preview",
    );
    check(
      "CANCEL_PRESERVES_ALL_STORES",
      (await signature()) === beforeUnchecked,
    );

    await openDelete(firstCreated);
    const beforeInactive = await snapshot();
    document.getElementById("periodDeletionConfirmed").checked = true;
    confirmButton().click();
    await wait(
      () =>
        document.querySelector(".academic-year-hub") &&
        EduV24.getReportContext().ready,
      "inactive year deletion",
    );
    await wait(
      () => document.querySelector(".academic-year-hub"),
      "manager after inactive deletion",
    );
    const afterInactive = await snapshot();
    check(
      "INACTIVE_YEAR_DELETED_BY_PRODUCTION_COMMAND",
      !afterInactive.stores.catalog.some((row) => row.id === firstCreated),
    );
    check(
      "CURRENT_YEAR_UNCHANGED_AFTER_INACTIVE_DELETE",
      EduV24.getReportContext().id === activeCreated,
    );
    check(
      "OTHER_YEARS_UNCHANGED_AFTER_INACTIVE_DELETE",
      Object.keys(beforeInactive.stores).every(
        (store) =>
          JSON.stringify(
            beforeInactive.stores[store].filter((row) =>
              store === "catalog"
                ? row.id !== firstCreated
                : row.workspace !== firstCreated,
            ),
          ) === JSON.stringify(afterInactive.stores[store]),
      ),
    );

    await openSettingsModal();
    document.getElementById("newPass").value = "Synthetic-year-delete-password";
    document.getElementById("settingsEditor").requestSubmit();
    await wait(
      () =>
        document.getElementById("modal").classList.contains("hidden") &&
        !EduV24.getReportContext().saving,
      "password save",
    );
    await openDelete(activeCreated);
    check(
      "PROTECTED_YEAR_REQUIRES_OWN_PASSWORD",
      !!document.getElementById("periodDeletionPassword"),
    );
    document.getElementById("periodDeletionConfirmed").checked = true;
    const beforeProtected = await signature();
    confirmButton().click();
    await wait(
      () =>
        document.getElementById("operationError")?.textContent.includes("رمز"),
      "missing password refusal",
    );
    check(
      "MISSING_PASSWORD_PRESERVES_ALL_STORES",
      (await signature()) === beforeProtected,
    );
    document.getElementById("operationError").textContent = "";
    document.getElementById("periodDeletionPassword").value = "wrong-password";
    confirmButton().click();
    await wait(
      () =>
        document
          .getElementById("operationError")
          ?.textContent.includes("درست نیست"),
      "wrong password refusal",
    );
    check(
      "WRONG_PASSWORD_PRESERVES_ALL_STORES",
      (await signature()) === beforeProtected,
    );
    document.getElementById("periodDeletionPassword").value =
      "Synthetic-year-delete-password";
    let confirmationAsked = false;
    window.confirm = () => {
      confirmationAsked = true;
      return false;
    };
    confirmButton().click();
    await wait(() => confirmationAsked, "native confirmation");
    await new Promise((resolve) => setTimeout(resolve, 50));
    check(
      "NATIVE_CONFIRMATION_CANCEL_PRESERVES_ALL_STORES",
      (await signature()) === beforeProtected,
    );
    window.confirm = () => true;
    confirmButton().click();
    await wait(() => {
      const current = EduV24.getReportContext();
      return current.id !== activeCreated && current.ready && !current.saving;
    }, "active year transition");
    await wait(
      () => document.querySelector(".academic-year-hub"),
      "manager after active deletion",
    );
    const afterActive = await snapshot();
    check(
      "ACTIVE_YEAR_DELETED_AND_SAFE_DESTINATION_SELECTED",
      EduV24.getReportContext().id === origin &&
        !EduV24.getReportContext().blocked,
    );
    check(
      "ACTIVE_YEAR_OWNED_DATA_REMOVED",
      Object.entries(afterActive.stores).every(
        ([store, rows]) =>
          !rows.some((row) =>
            store === "catalog"
              ? row.id === activeCreated
              : row.workspace === activeCreated,
          ),
      ),
    );
    check(
      "LAST_YEAR_HAS_NO_DELETE_CONTROL",
      afterActive.stores.catalog.length === 1 &&
        !document.querySelector('[data-workspace-action="delete-period"]'),
    );
    const beforeLast = await signature(),
      forged = document.createElement("button");
    forged.dataset.workspaceAction = "delete-period";
    forged.dataset.key = origin;
    document.getElementById("modalBody").append(forged);
    forged.click();
    await wait(
      () => document.querySelector(".period-delete .full-restore-warning"),
      "last year refusal",
    );
    check(
      "LAST_YEAR_PROTECTED_EVEN_FOR_DISPATCHED_BUTTON",
      !confirmButton() && (await signature()) === beforeLast,
    );
  } catch (error) {
    cases.push({
      id: "YEAR_DELETE_PRODUCTION_ERROR",
      name: "Production year deletion flow",
      pass: false,
      observed: error.message,
    });
  } finally {
    window.confirm = originalConfirm;
  }
  return cases;
}

async function run(env) {
  const original = await env.evaluate("EduV24.snapshotInstallation()"),
    injection = await env.cdp("Page.addScriptToEvaluateOnNewDocument", {
      source: "globalThis.__EDU_TEST_MODE__ = false;",
    });
  let failure;
  try {
    // Keep this scenario independent of preceding audits, which can retain
    // several synthetic years. The saved installation is restored in finally.
    await env.evaluate(`(async()=>{
      closeModal();
      const { schools, sessions, ...metadata } = defaultDB();
      const id = "production-year-seed", at = new Date().toISOString();
      EduV24.previewFullBackup({
        format:"EduManager.FullBackup", version:3, schemaVersion:27,
        exportedAt:at, activeWorkspace:id,
        stores:{
          catalog:[{id,scope:"academic-year",year:metadata.settings.academicYear,revision:1,closed:false,createdAt:at,updatedAt:at}],
          records:[{key:id+"|meta",workspace:id,logical:"meta",value:{...metadata,layout:[]}}],
          events:[],undo:[],reports:[],backups:[]
        },reportDrafts:{},gradeDrafts:[]
      });
      document.getElementById("fullRestoreConfirmed").checked=true;
      await EduV24.restoreFullBackup();
    })()`);
    await reloadReady(env);
    env.cases.push(
      ...(await env.evaluate(
        "(" + productionYearDeletionFlow.toString() + ")()",
      )),
    );
  } catch (error) {
    failure = error;
  }
  try {
    if (!(await env.evaluate("EduV24.getReportContext().ready")))
      await reloadReady(env);
    await env.evaluate(
      `(async()=>{closeModal();EduV24.previewFullBackup(${JSON.stringify(original)});document.getElementById("fullRestoreConfirmed").checked=true;await EduV24.restoreFullBackup();})()`,
    );
  } catch (error) {
    failure ||= new Error("Production deletion fixture could not be restored", {
      cause: error,
    });
  }
  try {
    await env.cdp("Page.removeScriptToEvaluateOnNewDocument", {
      identifier: injection.identifier,
    });
    await reloadReady(env);
  } catch (error) {
    failure ||= error;
  }
  if (failure) throw failure;
}

module.exports = run;
if (require.main === module)
  main({
    stage: "year-deletion-production",
    runBaseline: false,
    runExtra: run,
  }).catch((error) => {
    console.error(error);
    process.exitCode = 2;
  });
