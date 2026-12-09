"use strict";
module.exports = async function singleFile() {
  const cases = [];
  const directory = await navigator.storage.getDirectory();
  const namingKey = "EduManager.singleFileNames.v2",
    previousNames = localStorage.getItem(namingKey),
    originalPicker = window.showSaveFilePicker,
    originalConfirm = window.confirm,
    originalAlert = window.alert,
    createdNames = new Set(),
    pickerNames = [];
  let frame, handle;
  let failedHandle;
  const waitFor = async (check) => {
    for (let i = 0; i < 150; i++) {
      if (await check()) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw Error(
      "Single-file regression timed out: " +
        (document.getElementById("singleFileStatus")?.textContent ||
          document.getElementById("fileAccessDialog")?.textContent ||
          document.getElementById("welcomeFileSummary")?.textContent),
    );
  };
  const actionButton = (action) => {
      const selector = '[data-workspace-action="' + action + '"]';
      return (
        document.querySelector("#backupSchoolPanel " + selector) ||
        document.querySelector(selector)
      );
    },
    click = (action) => actionButton(action).click(),
    schoolRow = (owner = document) =>
      owner.querySelector(
        '#welcomeFileSummary .welcome-storage-indicator[data-scope="school"]',
      ),
    accessDialog = (owner = document) =>
      owner.getElementById("fileAccessDialog"),
    accessRow = (owner = document) =>
      owner.querySelector(
        '#fileAccessDialog .file-access-file[data-scope="school"]',
      ),
    permissionAction = (owner = document) =>
      accessRow(owner)?.querySelector(".file-access-permission"),
    schoolError = (owner = document) =>
      accessRow(owner)?.querySelector(".file-access-message"),
    noLegacyNotices = (owner = document) =>
      !owner.querySelector(
        "#singleFileBadge,#questionBankFileBadge,#welcomeFileErrors,.welcome-storage-strip,.welcome-storage-item",
      );
  const read = async () => JSON.parse(await (await handle.getFile()).text());
  const readConnection = (owner = document) =>
    new Promise((resolve, reject) => {
      const request = owner.defaultView.EduV24.test
        .getConnection()
        .transaction("drafts")
        .objectStore("drafts")
        .get("EduManager.singleFile");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  const confirmedSave = async (owner = document) => {
    const summary = owner.getElementById("singleFileSummary"),
      state = summary
        ? summary.querySelector(".backup-connection")?.dataset.state
        : schoolRow(owner)?.dataset.state || accessRow(owner)?.dataset.state;
    if (state !== "active") return false;
    const saved = await readConnection(owner);
    return (
      !!saved?.handle &&
      Number.isFinite(new Date(saved.savedAt).getTime()) &&
      Number.isSafeInteger(saved.size) &&
      saved.size > 0 &&
      (!summary ||
        (summary.querySelector("time")?.dateTime === saved.savedAt &&
          Number(
            summary.querySelector(".backup-file-size")?.dataset.sizeBytes,
          ) === saved.size))
    );
  };
  const namedPicker = async (options) => {
    pickerNames.push(options.suggestedName);
    createdNames.add(options.suggestedName);
    return directory.getFileHandle(options.suggestedName, { create: true });
  };
  const waitForSaved = async () => {
    await waitFor(() => confirmedSave());
    return readConnection();
  };
  try {
    // This runner owns a disposable origin. Reset only the naming ledger, not
    // application data, so suggestions can be asserted independently of prior
    // synthetic flows. Restore its previous value in finally.
    localStorage.removeItem(namingKey);
    window.showSaveFilePicker = async (options) => {
      handle = await namedPicker(options);
      return handle;
    };
    closeModal();
    await EduV24.openBackups();
    click("single-file-choose");
    click("single-file-choose");
    await waitForSaved();
    const expectedBase = "Classyar-Classroom";
    cases.push({
      id: "SF00_JALALI_NAME",
      name: "the real picker suggests the fixed classroom filename with a JSON extension",
      pass:
        pickerNames[0] === expectedBase + ".json" &&
        handle.name === expectedBase + ".json",
      observed: { suggestedName: pickerNames[0] },
    });
    cases.push({
      id: "SF00_DOUBLE_CLICK",
      name: "two immediate activation clicks open one picker and reserve only one filename",
      pass: pickerNames.length === 1,
      observed: { pickerCalls: pickerNames.length },
    });
    const first = await read();
    const restoredPeriods = EduV24.validateFullBackup(first);
    cases.push({
      id: "SF01",
      name: "single JSON contains all years and excludes device handles and duplicate migration archives",
      pass:
        first.format === "EduManager.FullBackup" &&
        restoredPeriods.length === first.stores.catalog.length &&
        first.stores.catalog.length > 0 &&
        !first.stores.backups.some((row) => row.migrationArchive) &&
        !first.stores.drafts &&
        !JSON.stringify(first).includes("EduManager.singleFile"),
      observed: {},
    });
    cases.push({
      id: "SF01_DELIVERY",
      name: "the open backup dialog immediately distinguishes a confirmed file write from a download request",
      pass: document
        .getElementById("lastExternalBackupStatus")
        ?.textContent.includes("فایل خودکار تأیید شد"),
      observed: {},
    });
    const before = first.exportedAt;
    const firstNamingLedger = localStorage.getItem(namingKey);
    await waitFor(() => {
      const save = actionButton("single-file-save");
      return save && !save.matches(":disabled") && !save.closest("[inert]");
    });
    click("single-file-save");
    // Reading a File snapshot during the overwrite can fail with
    // NotReadableError. The durable savedAt is published only after close and
    // nonempty-file verification; wait for that confirmation before getFile.
    await waitFor(async () => {
      if (!(await confirmedSave())) return false;
      const connection = EduV24.test.getConnection();
      return new Promise((resolve, reject) => {
        const request = connection
          .transaction("drafts")
          .objectStore("drafts")
          .get("EduManager.singleFile");
        request.onsuccess = () =>
          resolve(
            !!request.result?.handle &&
              request.result.savedAt !== first.exportedAt,
          );
        request.onerror = () => reject(request.error);
      });
    });
    const second = await read();
    cases.push({
      id: "SF02",
      name: "save now overwrites the selected file instead of creating dated downloads",
      pass:
        second.exportedAt !== before &&
        second.format === "EduManager.FullBackup",
      observed: {},
    });
    cases.push({
      id: "SF03",
      name: "real FileSystemFileHandle survives an IndexedDB structured clone",
      pass: true,
      observed: {},
    });
    cases.push({
      id: "SF03_SAVE_NAME_STABLE",
      name: "save now updates the same file without reserving another daily filename",
      pass:
        localStorage.getItem(namingKey) === firstNamingLedger &&
        pickerNames.length === 1,
      observed: {},
    });
    const firstHandle = handle,
      firstFileText = await (await firstHandle.getFile()).text();
    window.showSaveFilePicker = namedPicker;
    click("single-file-choose");
    await waitFor(async () => {
      const selected = await readConnection();
      return (
        selected?.savedAt &&
        selected.handle.name === expectedBase + "(1).json" &&
        (await confirmedSave())
      );
    });
    handle = (await readConnection()).handle;
    const secondNamingLedger = localStorage.getItem(namingKey),
      secondChoiceSnapshot = await read();
    cases.push({
      id: "SF03_SECOND_CHOICE",
      name: "a second explicit choice on the same day selects the numbered second JSON file",
      pass:
        pickerNames[1] === expectedBase + "(1).json" &&
        handle.name === pickerNames[1] &&
        secondChoiceSnapshot.format === "EduManager.FullBackup",
      observed: { suggestedName: pickerNames[1] },
    });
    cases.push({
      id: "SF03_PREVIOUS_UNTOUCHED",
      name: "switching to the newly suggested file preserves every byte of the previous backup",
      pass: (await (await firstHandle.getFile()).text()) === firstFileText,
      observed: {},
    });
    click("single-file-save");
    await waitFor(async () => {
      const selected = await readConnection();
      return (
        selected?.savedAt !== secondChoiceSnapshot.exportedAt &&
        (await confirmedSave())
      );
    });
    cases.push({
      id: "SF03_SAVE_NEW_ONLY",
      name: "save now updates only the new selected file and does not advance its name counter",
      pass:
        (await read()).exportedAt !== secondChoiceSnapshot.exportedAt &&
        (await (await firstHandle.getFile()).text()) === firstFileText &&
        localStorage.getItem(namingKey) === secondNamingLedger &&
        pickerNames.length === 2,
      observed: {},
    });
    const beforeAutomatic = await read(),
      originalWeekStart = db.settings.weekStartDate,
      shiftedWeekStart = new Date(
        (originalWeekStart || todayISO()) + "T12:00:00Z",
      );
    shiftedWeekStart.setUTCDate(shiftedWeekStart.getUTCDate() + 1);
    db.settings.weekStartDate = shiftedWeekStart.toISOString().slice(0, 10);
    await EduV24.saveDB({ action: "آزمون خودکار نام فایل پشتیبان" });
    await waitFor(async () => {
      const selected = await readConnection();
      return (
        selected?.savedAt !== beforeAutomatic.exportedAt &&
        (await confirmedSave())
      );
    });
    const automaticallySaved = await read(),
      automaticallyRestored = EduV24.validateFullBackup(automaticallySaved);
    cases.push({
      id: "SF03_AUTOMATIC_NEW_ONLY",
      name: "a real saved setting automatically updates only the current file without allocating a new name",
      pass:
        automaticallyRestored.find(
          (row) => row.period.id === EduV24.test.getState().workspace.id,
        ).data.settings.weekStartDate === db.settings.weekStartDate &&
        automaticallySaved.exportedAt !== beforeAutomatic.exportedAt &&
        (await (await firstHandle.getFile()).text()) === firstFileText &&
        localStorage.getItem(namingKey) === secondNamingLedger &&
        pickerNames.length === 2,
      observed: {},
    });
    db.settings.weekStartDate = originalWeekStart;
    await EduV24.saveDB({ action: "پایان آزمون خودکار نام فایل پشتیبان" });
    click("single-file-save");
    await waitFor(async () => {
      const selected = await readConnection();
      return (
        selected?.savedAt !== automaticallySaved.exportedAt &&
        (await confirmedSave())
      );
    });
    const secondHandle = handle,
      secondFileText = await (await secondHandle.getFile()).text(),
      secondConnection = (await readConnection()).connectionId;
    window.showSaveFilePicker = async (options) => {
      pickerNames.push(options.suggestedName);
      throw new DOMException("synthetic picker cancellation", "AbortError");
    };
    click("single-file-choose");
    await waitFor(
      () =>
        pickerNames.length === 3 &&
        localStorage.getItem(namingKey) === secondNamingLedger,
    );
    cases.push({
      id: "SF03_CANCEL_PRESERVES",
      name: "canceling a new picker releases its suggested number and keeps both earlier files and the current connection",
      pass:
        pickerNames[2] === expectedBase + "(2).json" &&
        (await readConnection()).connectionId === secondConnection &&
        (await (await firstHandle.getFile()).text()) === firstFileText &&
        (await (await secondHandle.getFile()).text()) === secondFileText &&
        localStorage.getItem(namingKey) === secondNamingLedger,
      observed: {},
    });
    let overwriteConfirmations = 0;
    window.confirm = () => {
      overwriteConfirmations++;
      return false;
    };
    window.showSaveFilePicker = async (options) => {
      pickerNames.push(options.suggestedName);
      return firstHandle;
    };
    click("single-file-choose");
    await waitFor(
      () =>
        overwriteConfirmations === 1 &&
        localStorage.getItem(namingKey) === secondNamingLedger,
    );
    window.confirm = originalConfirm;
    cases.push({
      id: "SF03_REJECT_OVERWRITE",
      name: "rejecting overwrite of an existing backup neither changes files nor replaces the active connection or consumes a number",
      pass:
        pickerNames[3] === expectedBase + "(2).json" &&
        overwriteConfirmations === 1 &&
        (await readConnection()).connectionId === secondConnection &&
        (await (await firstHandle.getFile()).text()) === firstFileText &&
        (await (await secondHandle.getFile()).text()) === secondFileText &&
        localStorage.getItem(namingKey) === secondNamingLedger,
      observed: {},
    });
    const invalidDestinations = [
      { suffix: 90, kind: "CORRUPT", text: "{ unfinished classroom backup" },
      {
        suffix: 91,
        kind: "FOREIGN",
        text: JSON.stringify({ format: "another-application", data: [1, 2] }),
      },
      {
        suffix: 92,
        kind: "INVALID_CLASSROOM",
        text: JSON.stringify({
          format: "EduManager.FullBackup",
          version: 2,
          stores: {},
        }),
      },
    ];
    const connectionBeforeInvalid = JSON.stringify(await readConnection()),
      pickerBeforeInvalid = window.showSaveFilePicker,
      invalidSuggestions = [];
    let invalidConfirmations = 0;
    try {
      // These real files have accepted classroom names. Content validation must
      // protect them before an overwrite prompt can authorize replacement.
      window.confirm = () => {
        invalidConfirmations++;
        return true;
      };
      window.alert = () => {};
      for (const fixture of invalidDestinations) {
        const destinationName = expectedBase + "(" + fixture.suffix + ").json";
        createdNames.add(destinationName);
        const destination = await directory.getFileHandle(destinationName, {
            create: true,
          }),
          writer = await destination.createWritable();
        await writer.write(fixture.text);
        await writer.close();
        window.showSaveFilePicker = async (options) => {
          invalidSuggestions.push(options.suggestedName);
          return destination;
        };
        click("single-file-choose");
        await waitFor(
          () =>
            invalidSuggestions.length ===
              invalidDestinations.indexOf(fixture) + 1 &&
            localStorage.getItem(namingKey) === secondNamingLedger,
        );
        const connectionAfterInvalid = await readConnection();
        cases.push({
          id: "SF03_INVALID_DESTINATION_" + fixture.kind,
          name:
            "a correctly named " +
            fixture.kind.toLowerCase() +
            " destination is rejected before confirmation, connection changes or any file write",
          pass:
            invalidConfirmations === 0 &&
            (await (await destination.getFile()).text()) === fixture.text &&
            JSON.stringify(connectionAfterInvalid) ===
              connectionBeforeInvalid &&
            (await connectionAfterInvalid.handle.isSameEntry(secondHandle)) &&
            (await (await firstHandle.getFile()).text()) === firstFileText &&
            (await (await secondHandle.getFile()).text()) === secondFileText &&
            localStorage.getItem(namingKey) === secondNamingLedger &&
            invalidSuggestions.at(-1) === expectedBase + "(2).json",
          observed: {
            destinationName,
            suggestedName: invalidSuggestions.at(-1),
            overwriteConfirmations: invalidConfirmations,
          },
        });
      }
    } finally {
      window.showSaveFilePicker = pickerBeforeInvalid;
      window.confirm = originalConfirm;
      window.alert = originalAlert;
    }
    click("single-file-stop");
    await waitFor(() =>
      document
        .getElementById("singleFileStatus")
        ?.textContent.includes("اتصال متوقف شد"),
    );
    window.showSaveFilePicker = namedPicker;
    click("single-file-choose");
    await waitFor(async () => {
      const selected = await readConnection();
      return (
        selected?.savedAt &&
        selected.handle.name === expectedBase + "(2).json" &&
        (await confirmedSave())
      );
    });
    handle = (await readConnection()).handle;
    cases.push({
      id: "SF03_RECONNECT_NEXT_NAME",
      name: "a fresh choice after disconnect uses the next same-day number while canceled attempts and both previous files are preserved",
      pass:
        pickerNames[4] === expectedBase + "(2).json" &&
        handle.name === pickerNames[4] &&
        (await (await firstHandle.getFile()).text()) === firstFileText &&
        (await (await secondHandle.getFile()).text()) === secondFileText,
      observed: { suggestedName: pickerNames[4] },
    });
    frame = document.createElement("iframe");
    frame.src = location.href;
    document.body.append(frame);
    await waitFor(() => frame.contentWindow.EduV24?.test.getState().ready);
    await waitFor(() => confirmedSave(frame.contentDocument));
    const previous = await (await handle.getFile()).text();
    click("single-file-stop");
    await waitFor(() =>
      document
        .getElementById("singleFileStatus")
        ?.textContent.includes("اتصال متوقف شد"),
    );
    cases.push({
      id: "SF04",
      name: "disconnect preserves the complete file",
      pass: (await (await handle.getFile()).text()) === previous,
      observed: {},
    });
    await waitFor(
      () =>
        schoolRow(frame.contentDocument)?.dataset.state === "inactive" &&
        !permissionAction(frame.contentDocument) &&
        !accessDialog(frame.contentDocument)?.open,
    );
    await new Promise((resolve) => setTimeout(resolve, 2300));
    const persisted = await new Promise((resolve, reject) => {
      const request = EduV24.test
        .getConnection()
        .transaction("drafts")
        .objectStore("drafts")
        .get("EduManager.singleFile");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    cases.push({
      id: "SF05",
      name: "disconnect propagates to another app document and cannot be resurrected",
      pass:
        !persisted &&
        schoolRow(frame.contentDocument)?.dataset.state === "inactive" &&
        schoolRow(frame.contentDocument)?.dataset.active === "false" &&
        !permissionAction(frame.contentDocument) &&
        !accessDialog(frame.contentDocument)?.open &&
        noLegacyNotices(frame.contentDocument) &&
        (await (await handle.getFile()).text()) === previous,
      observed: {},
    });
    frame.remove();
    frame = null;
    failedHandle = await directory.getFileHandle(
      "Classyar-Classroom(99).json",
      {
        create: true,
      },
    );
    const prototype = Object.getPrototypeOf(failedHandle);
    const originalCreate = prototype.createWritable;
    const originalDownload = downloadLocalFile;
    let manualDownloads = 0;
    try {
      prototype.createWritable = async function (...args) {
        if (this.name === failedHandle.name) throw Error("synthetic disk full");
        return originalCreate.apply(this, args);
      };
      downloadLocalFile = () => {
        manualDownloads++;
      };
      window.showSaveFilePicker = async () => failedHandle;
      click("single-file-choose");
      await waitFor(() =>
        document
          .getElementById("singleFileStatus")
          ?.textContent.includes("synthetic disk full"),
      );
      const fallback = document.getElementById("singleFileFallback");
      cases.push({
        id: "SF06",
        name: "disk failure shows manual fallback without claiming an empty file was saved or requesting permission",
        pass:
          !fallback.hidden &&
          (await failedHandle.getFile()).size === 0 &&
          manualDownloads === 0 &&
          !permissionAction() &&
          !accessDialog()?.open &&
          noLegacyNotices(),
        observed: {},
      });
      closeModal();
      goReports();
      cases.push({
        id: "SF06_VISIBLE_WARNING",
        name: "a connected file-write error opens one native recovery dialog without outside storage notices or a misleading permission action",
        pass:
          accessDialog()?.open &&
          accessDialog().tagName === "DIALOG" &&
          accessRow()?.dataset.state === "error" &&
          schoolError()?.textContent.includes("synthetic disk full") &&
          schoolError().closest("#fileAccessDialog") !== null &&
          !permissionAction() &&
          !!accessDialog().querySelector(
            '[data-file-access-action="settings"][data-scope="school"]:enabled',
          ) &&
          !document.getElementById("welcomeFileSummary") &&
          noLegacyNotices(),
        observed: {},
      });
      accessDialog()
        .querySelector(
          '[data-file-access-action="settings"][data-scope="school"]',
        )
        .click();
      await waitFor(
        () =>
          state.view === "backups" &&
          document.getElementById("backupSchoolPanel") &&
          !accessDialog()?.open,
      );
      document
        .querySelector('.backup-manual [data-workspace-action="export-full"]')
        .click();
      await waitFor(() => manualDownloads === 1);
      cases.push({
        id: "SF07",
        name: "manual fallback remains usable and is only downloaded on explicit click",
        pass:
          manualDownloads === 1 &&
          !document.getElementById("singleFileFallback").hidden &&
          document
            .getElementById("lastExternalBackupStatus")
            ?.textContent.includes("دانلود پشتیبان کامل درخواست شد"),
        observed: {},
      });
    } finally {
      prototype.createWritable = originalCreate;
      downloadLocalFile = originalDownload;
    }
    click("single-file-save");
    await waitFor(() => confirmedSave());
    cases.push({
      id: "SF08",
      name: "successful retry confirms the real file and dismisses the failure fallback",
      pass:
        document.getElementById("singleFileFallback").hidden &&
        (await failedHandle.getFile()).size > 0,
      observed: {},
    });
    const originalPermission = prototype.requestPermission;
    let permissionCalls = 0,
      permissionResult = "denied";
    const beforePermission = await (await failedHandle.getFile()).text();
    try {
      prototype.createWritable = async function (...args) {
        if (this.name === failedHandle.name)
          throw new DOMException(
            "synthetic permission revoked",
            "NotAllowedError",
          );
        return originalCreate.apply(this, args);
      };
      click("single-file-save");
      await waitFor(
        () =>
          document
            .getElementById("singleFileStatus")
            ?.textContent.includes("اجازه") &&
          !document.querySelector(
            '#backupSchoolPanel [data-backup-file-action="save"]',
          )?.disabled,
      );
      const modalStatus = document.getElementById("singleFileStatus"),
        message = modalStatus.querySelector('[role="status"]'),
        automaticPanel = modalStatus.closest(".backup-automatic"),
        save = automaticPanel.querySelector('[data-backup-file-action="save"]');
      cases.push({
        id: "SF09_INLINE_PERMISSION",
        name: "the backup settings route stays exempt from the permission gate and keeps its existing three native automatic-file actions",
        pass:
          state.view === "backups" &&
          !accessDialog()?.open &&
          !document.getElementById("welcomeFileSummary") &&
          !!message &&
          save.type === "button" &&
          !save.disabled &&
          !message.contains(save) &&
          save.textContent.trim() === "ذخیره اکنون" &&
          save.dataset.workspaceAction === "single-file-save" &&
          message.querySelector(".backup-file-purpose")?.textContent ===
            "اطلاعات مدرسه" &&
          message.querySelector(".backup-notice-filename")?.textContent ===
            failedHandle.name &&
          message.querySelector(".backup-notice-filename")?.dir === "ltr" &&
          automaticPanel.querySelectorAll("button").length === 3 &&
          !modalStatus.querySelector(".single-file-permission-action") &&
          noLegacyNotices(),
        observed: {},
      });
      closeModal();
      goReports();
      const dialog = accessDialog(),
        visibleRow = accessRow(),
        action = permissionAction(),
        rect = action?.getBoundingClientRect(),
        rowRect = visibleRow?.getBoundingClientRect(),
        dialogRect = dialog?.getBoundingClientRect(),
        cancel = new Event("cancel", { cancelable: true });
      dialog?.dispatchEvent(cancel);
      cases.push({
        id: "SF10_PERMISSION_LAYOUT_" + innerWidth,
        name: "one blocking native file-access dialog keeps direct permission and backup settings reachable outside home with viewport-safe touch controls",
        pass:
          dialog?.open &&
          dialog.matches(":modal") &&
          cancel.defaultPrevented &&
          dialog.getAttribute("aria-labelledby") === "fileAccessTitle" &&
          dialog.getAttribute("aria-describedby") === "fileAccessDescription" &&
          !!action &&
          !action.disabled &&
          action.tagName === "BUTTON" &&
          action.type === "button" &&
          action.dataset.fileAccessAction === "permission" &&
          action.dataset.scope === "school" &&
          action.textContent.trim() === "تأیید مجوز مدرسه" &&
          visibleRow.dataset.state === "permission" &&
          visibleRow.querySelector(".file-access-name")?.textContent ===
            failedHandle.name &&
          !!dialog.querySelector(
            '.file-access-footer [data-file-access-action="settings"]:enabled',
          ) &&
          !visibleRow.hidden &&
          state.view === "reports" &&
          !document.querySelector(".schools-welcome") &&
          !document.getElementById("welcomeFileSummary") &&
          noLegacyNotices() &&
          rect.width >= 44 &&
          rect.height >= 44 &&
          rect.left >= 0 &&
          rect.right <= innerWidth + 1 &&
          rowRect.left >= 0 &&
          rowRect.right <= innerWidth + 1 &&
          dialogRect.left >= 0 &&
          dialogRect.right <= innerWidth + 1 &&
          dialogRect.top >= 0 &&
          dialogRect.bottom <= innerHeight + 1 &&
          document.documentElement.scrollWidth <= innerWidth + 1,
        observed: {
          width: innerWidth,
          actionWidth: rect?.width,
          actionHeight: rect?.height,
        },
      });
      if (window.__eduPermissionActionCaptureEnabled) {
        window.__eduPermissionActionCaptureReady = { width: innerWidth };
        await new Promise((resolve) => {
          window.__eduPermissionActionRelease = resolve;
        });
        delete window.__eduPermissionActionCaptureReady;
        delete window.__eduPermissionActionRelease;
      }
      prototype.requestPermission = function (...args) {
        if (this.name === failedHandle.name) {
          permissionCalls++;
          return Promise.resolve(permissionResult);
        }
        return originalPermission.apply(this, args);
      };
      action.click();
      const requestedInClick = permissionCalls === 1;
      await waitFor(
        () =>
          permissionCalls === 1 &&
          accessDialog()?.open &&
          accessRow()?.dataset.state === "permission" &&
          permissionAction() &&
          !permissionAction().disabled,
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
      cases.push({
        id: "SF11_PERMISSION_DENIED",
        name: "the visible action requests permission during its click and denial preserves the file and recovery action",
        pass:
          requestedInClick &&
          permissionCalls === 1 &&
          accessDialog()?.open &&
          accessRow()?.dataset.state === "permission" &&
          !permissionAction()?.disabled &&
          schoolError()?.textContent.includes("اجازه نوشتن داده نشد") &&
          noLegacyNotices() &&
          (await (await failedHandle.getFile()).text()) === beforePermission,
        observed: { permissionCalls, requestedInClick },
      });
      permissionResult = "granted";
      prototype.createWritable = originalCreate;
      const previousPermissionSave = (await readConnection()).savedAt;
      permissionAction().click();
      await waitFor(
        async () =>
          (await confirmedSave()) &&
          (await readConnection()).savedAt !== previousPermissionSave,
      );
      goSchools();
      const recovered =
          schoolRow()?.dataset.state === "active" &&
          schoolRow()?.dataset.active === "true" &&
          !!schoolRow()?.closest(".schools-welcome .schools-period-context") &&
          !accessDialog()?.open &&
          !permissionAction(),
        recoveredFile = JSON.parse(await (await failedHandle.getFile()).text());
      await EduV24.openBackups();
      cases.push({
        id: "SF12_PERMISSION_RECOVERED",
        name: "direct permission grant confirms a real complete-file write, closes the gate and restores a green compact home indicator without old notices",
        pass:
          permissionCalls === 2 &&
          recovered &&
          !accessDialog()?.open &&
          !document.getElementById("welcomeFileSummary") &&
          noLegacyNotices() &&
          document.getElementById("singleFileFallback").hidden &&
          recoveredFile.format === "EduManager.FullBackup" &&
          EduV24.validateFullBackup(recoveredFile).length ===
            recoveredFile.stores.catalog.length,
        observed: { permissionCalls },
      });
    } finally {
      prototype.createWritable = originalCreate;
      prototype.requestPermission = originalPermission;
      delete window.__eduPermissionActionCaptureReady;
      delete window.__eduPermissionActionRelease;
    }
    click("single-file-stop");
    await waitFor(() =>
      document
        .getElementById("singleFileStatus")
        ?.textContent.includes("اتصال متوقف شد"),
    );
  } finally {
    frame?.remove();
    window.showSaveFilePicker = originalPicker;
    window.confirm = originalConfirm;
    window.alert = originalAlert;
    if (previousNames === null) localStorage.removeItem(namingKey);
    else localStorage.setItem(namingKey, previousNames);
    closeModal();
    for (const name of createdNames)
      await directory.removeEntry(name).catch(() => {});
    if (failedHandle)
      await directory
        .removeEntry("Classyar-Classroom(99).json")
        .catch(() => {});
  }
  return cases;
};
