const validateFullBackup = EduFullBackupValidator.create({
  backupStores,
  assertSafeDataTree,
  isDataObject,
  isSafeRecordId,
  validateReportNotes,
  decodeWorkspaceRecords,
  validateFrozenReport,
  normalizeDB,
  validatedUndoCandidate,
  isSupportedGradeDraft,
});
let pendingFullBackup = null,
  pendingFullBackupSignature = "",
  pendingFullBackupFile = null,
  fullRestoreBusy = false;
function previewFullBackup(
  value,
  { sourceName = "", legacy = false, sourceFile = null } = {},
) {
  if (fullRestoreBusy)
    throw Error("بازیابی کامل در حال انجام است؛ تا پایان آن صبر کنید.");
  const previous = pendingFullBackup,
    previousSignature = pendingFullBackupSignature,
    previousFile = pendingFullBackupFile;
  pendingFullBackup = null;
  pendingFullBackupSignature = "";
  pendingFullBackupFile = null;
  const prepared = validateFullBackup.prepare(value);
  value = prepared.value;
  const periods = prepared.periods;
  const termRole = (period) => {
    const base = String(period.term).split(" — بازیابی ")[0];
    return (
      period.termKind ||
      { اول: "first", دوم: "second", تابستان: "summer" }[base] ||
      base
    );
  };
  const roleKey = ({ period }) =>
    JSON.stringify([period.year, termRole(period)]);
  const duplicateTerms = new Set(periods.map(roleKey)).size !== periods.length;
  const legacyContent =
    new Set(periods.map(({ period }) => period.year)).size > 1 ||
    periods.some(
      ({ period }) => !["first", "second"].includes(termRole(period)),
    );
  const outsideSessions = periods.reduce(
    (total, { period, data }) =>
      total +
      data.sessions.filter(
        (session) => !EduAcademicYear.contains(period.year, session.date),
      ).length,
    0,
  );
  const date = new Date(value.exportedAt || "");
  const exportedAt = Number.isFinite(date.getTime())
    ? date.toLocaleString("fa-IR")
    : "در فایل ثبت نشده";
  const fileContinuationMessage = sourceFile
    ? "<p>پس از بازیابی، ادامهٔ ذخیره در فایل «" +
      esc(sourceFile.name) +
      "» انجام می‌شود. اتصال قبلی کنار گذاشته می‌شود؛ اگر مجوز نوشتن صادر نشود، اطلاعات بازیابی می‌شود و فایل جدید تا دریافت مجوز متوقف می‌ماند.</p>"
    : "<p>در این روش فقط اطلاعات بازیابی می‌شود؛ فایل ورودی به ذخیرهٔ خودکار وصل نمی‌شود. اتصال قبلی متوقف می‌ماند. برای فایل TXT یا مرورگر بدون پشتیبانی، از پشتیبان‌گیری دستی استفاده کنید.</p>";
  const opened = showModal(
    "بازیابی اطلاعات مدرسه",
    '<div class="full-restore"><section class="full-restore-file" aria-label="مشخصات پشتیبان"><h4>پشتیبان کامل مدرسه</h4><dl><div><dt>زمان تهیه</dt><dd>' +
      esc(exportedAt) +
      "</dd></div><div><dt>اطلاعات موجود</dt><dd>" +
      periods.length.toLocaleString("fa-IR") +
      " نوبت، همراه نمرات، جلسات و کارنامه‌ها</dd></div>" +
      (sourceName
        ? "<div><dt>فایل انتخاب‌شده</dt><dd><bdi>" +
          esc(sourceName) +
          "</bdi></dd></div>"
        : "") +
      '</dl><div class="full-restore-periods"><strong>نوبت‌های موجود در خود فایل</strong><ul>' +
      periods
        .map(
          ({ period }) =>
            "<li><bdi>" +
            esc(period.year + " / " + period.term) +
            "</bdi></li>",
        )
        .join("") +
      "</ul></div></section>" +
      (legacy
        ? '<p class="full-restore-safety">این فایل با قالب قدیمی ذخیره شده و فقط اطلاعات نوبت درج‌شده در بالا را دارد. پس از تأیید، تمام سال‌ها و نوبت‌های فعلی حذف می‌شوند و فقط محتوای همین فایل باقی می‌ماند.</p>'
        : "") +
      (outsideSessions
        ? '<section class="full-restore-warning" role="status"><h4>جلسات قدیمی خارج از سال تحصیلی</h4><p>' +
          outsideSessions.toLocaleString("fa-IR") +
          " جلسه خارج از بازهٔ سال خود دارد. این جلسات و سوابقشان حفظ می‌شوند؛ در گزارش سالانهٔ آن سال نمایش داده نمی‌شوند. تاریخ آن‌ها را پس از بازیابی بررسی کنید.</p></section>"
        : "") +
      (duplicateTerms
        ? '<p class="full-restore-warning" role="status">خود فایل چند ورودی با یک سال و نوبت مشابه دارد. بازیابی، همین ورودی‌های داخل فایل را نگه می‌دارد؛ برنامه آن‌ها را ادغام یا حذف نمی‌کند.</p>'
        : "") +
      (legacyContent
        ? '<p class="full-restore-warning" role="status">این فایل سوابق قدیمی چند سال یا عنوان نوبت قدیمی دارد. همهٔ اطلاعات فایل بدون حذف یا ادغام حفظ می‌شوند؛ رابط برنامه در سالِ اطلاعات فعال داخل همین فایل باز می‌شود. پشتیبان‌گیری مستقل از نوبت اول و دوم است.</p>'
        : "") +
      '<section class="full-restore-warning"><h4>اطلاعات مدرسه جایگزین می‌شود</h4><p>تمام اطلاعات مدرسه به وضعیت این فایل برمی‌گردد؛ اطلاعات فایل با داده‌های فعلی ادغام نمی‌شود. بانک سؤال و آزمون‌ها جدا هستند و تغییر نمی‌کنند.</p><p>نوبت جدید یا تکراری ساخته نمی‌شود و وضعیت باز یا بستهٔ نوبت‌ها مطابق فایل خواهد بود.</p>' +
      fileContinuationMessage +
      '</section><label class="full-restore-confirm" for="fullRestoreConfirmed"><input type="checkbox" id="fullRestoreConfirmed"><span>می‌دانم تمام اطلاعات فعلی مدرسه با محتوای این فایل جایگزین می‌شود.</span></label><p id="operationError" role="alert"></p><div class="full-restore-actions"><button type="button" class="danger" data-full-restore data-workspace-action="restore-full">' +
      (sourceFile ? "تأیید بازیابی و ادامه کار" : "تأیید و بازیابی مدرسه") +
      '</button><button type="button" class="ghost" data-workspace-action="close">انصراف</button></div></div>',
  );
  if (opened !== false) {
    pendingFullBackup = value;
    pendingFullBackupSignature = JSON.stringify(value);
    pendingFullBackupFile = sourceFile;
  } else {
    pendingFullBackup = previous;
    pendingFullBackupSignature = previousSignature;
    pendingFullBackupFile = previousFile;
  }
}
async function verifyFullRestoreFile(sourceFile, check = () => {}) {
  check();
  assertClassroomFileName(sourceFile.handle.name);
  const file = await sourceFile.handle.getFile();
  check();
  const text = await file.text();
  check();
  if (
    sourceFile.handle.name !== sourceFile.name ||
    file.name !== sourceFile.name ||
    file.size !== sourceFile.size ||
    file.lastModified !== sourceFile.modified ||
    text !== sourceFile.text
  )
    throw Error(
      "فایل پشتیبان پس از پیش‌نمایش تغییر کرد؛ بازیابی انجام نشد. دوباره فایل را انتخاب کنید.",
    );
  return file;
}
function restoreCatalogSignature(rows) {
  return JSON.stringify(
    rows
      .map((row) => [row.id, row.revision, row.year, row.term, row.closed])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
  );
}
function restoreDraftSignature(rows) {
  return JSON.stringify(
    rows
      .filter(
        (row) =>
          typeof row?.key === "string" && row.key.startsWith("Edu24.drafts."),
      )
      .map((row) => [row.key, JSON.stringify(row)])
      .sort(([a], [b]) => a.localeCompare(b)),
  );
}
function restoreReportNotesSignature() {
  try {
    return JSON.stringify(
      Object.keys(localStorage)
        .filter((key) => key.startsWith("EduManager.periodicDrafts."))
        .sort()
        .map((key) => [key, localStorage.getItem(key)]),
    );
  } catch (error) {
    throw Error(
      "خواندن توضیحات مرورگر برای بررسی تداخل ممکن نیست؛ بازیابی انجام نشد. دسترسی به حافظه مرورگر را فعال و دوباره تلاش کنید.",
      { cause: error },
    );
  }
}
async function commitReportNoteValues(
  id,
  values,
  { preserveExisting = false } = {},
) {
  const safeValues = validateReportNotes(values, id),
    sourceConnection = connection,
    sourceInstallation = installationToken;
  const current = () =>
    connection === sourceConnection &&
    installationToken === sourceInstallation &&
    !resetBusy &&
    !connectionRetired;
  if (!sourceConnection || !current() || periodLoading)
    throw Error(
      "بانک برای ذخیره توضیحات گزارش آماده نیست؛ متن در حافظه حفظ شد.",
    );
  // This transaction serializes localStorage publication with installation
  // replacement. Normal term navigation may finish an already-authorized
  // write to its explicit original owner. A queued old-tab write checks the durable epoch,
  // rather than recreating deleted notes after restore cleanup.
  const tx = sourceConnection.transaction("records", "readwrite"),
    done = transactionDone(tx),
    request = tx.objectStore("records").get(RESET_RECORD_KEY);
  let failure;
  request.onsuccess = () => {
    try {
      if (
        !current() ||
        (request.result?.value?.token || "") !== sourceInstallation ||
        request.result?.value?.phase === "cleanup"
      )
        throw Error(
          "اطلاعات سیستم عوض شده است؛ توضیحات قدیمی روی اطلاعات بازیابی‌شده نوشته نشد.",
        );
      const key = "EduManager.periodicDrafts." + id,
        saved = validateReportNotes(
          JSON.parse(localStorage.getItem(key) || "{}"),
          id,
        );
      localStorage.setItem(
        key,
        JSON.stringify(
          preserveExisting
            ? { ...safeValues, ...saved }
            : { ...saved, ...safeValues },
        ),
      );
    } catch (error) {
      failure = error;
      try {
        tx.abort();
      } catch {}
    }
  };
  try {
    await done;
  } catch (error) {
    throw failure || error;
  }
  return true;
}
async function readSystemRestoreGuard(check = () => {}) {
  if (ready) {
    await flushDrafts().catch(() => {});
    await writer.catch(() => {});
    check();
    await storeDrafts().catch(() => {});
  }
  await draftWriter.catch(() => {});
  check();
  // Read only the revision and draft guards needed for replacement. Damaged
  // records must not prevent recovery, and no operation backup is constructed.
  const names = ["catalog", "drafts"];
  const tx = connection.transaction(names, "readonly"),
    done = transactionDone(tx);
  const values = await Promise.all([
    ...names.map((name) => requestPromise(tx.objectStore(name).getAll())),
    done,
  ]);
  const stores = Object.fromEntries(
    names.map((name, index) => [name, values[index]]),
  );
  return {
    catalog: stores.catalog,
    identity: stores.drafts.find(
      (row) => row?.key === EduDeputyExportIdentity.key,
    ),
    draftSignature: restoreDraftSignature(stores.drafts),
    reportNotesSignature: restoreReportNotesSignature(),
  };
}
function restoreIdentityMatches(original, current) {
  let expected;
  try {
    expected = original
      ? EduDeputyExportIdentity.normalize(original.value)
      : null;
  } catch (error) {
    if (error.code !== "DEPUTY_IDENTITY_INVALID") throw error;
    const fingerprint = (row) => {
      try {
        return JSON.stringify(row ?? null);
      } catch {
        throw Error(
          "مشخصات آسیب‌دیدهٔ فرستنده قابل مقایسهٔ امن نیست؛ بازیابی انجام نشد.",
        );
      }
    };
    return fingerprint(original) === fingerprint(current);
  }
  const live = current
    ? EduDeputyExportIdentity.normalize(current.value)
    : null;
  return (live?.token || null) === (expected?.token || null);
}
async function restoreFullBackup() {
  const protectBankDraft = () => {
    if (globalThis.EduQuestionBankUI?.hasPendingChanges?.())
      throw Error(
        "برای حفظ ویرایش بانک سؤال، ابتدا تغییرات آن را ذخیره یا لغو کنید و منتظر پایان ذخیره بمانید.",
      );
  };
  protectBankDraft();
  if (fullRestoreBusy) throw Error("بازیابی کامل در حال انجام است؛ صبر کنید.");
  if (!pendingFullBackup)
    throw Error("ابتدا فایل پشتیبان کامل را انتخاب کنید.");
  if (!document.getElementById("fullRestoreConfirmed")?.checked)
    throw Error(
      "ابتدا جایگزینی اطلاعات مدرسه با فایل انتخاب‌شده را تأیید کنید.",
    );
  if (fileMode)
    throw Error("بازیابی را در نسخه نصب‌شده یا نشانی HTTPS انجام دهید.");
  if (ready) assertWorkspaceReadable();
  else if (!connection || connectionRetired || resetBusy)
    throw Error("برای اتصال امن به بانک، صفحه را دوباره بارگذاری کنید.");
  const source = pendingFullBackup,
    sourceFile = pendingFullBackupFile,
    origin = captureWorkspaceContext(),
    sourceConnection = connection,
    sourceInstallation = installationToken;
  if (
    !confirm(
      "اطلاعات مدرسه به وضعیت این فایل برگردد؟ بانک سؤال و آزمون‌ها تغییر نمی‌کنند؛ نوبت جدید ساخته نمی‌شود.",
    )
  )
    return false;
  const periods = validateFullBackup(source);
  // Restored workspaces must retain capacity for at least one later edit.
  // Reject exhausted input before pausing the file or draining any writers.
  for (const { period } of periods)
    globalThis.EduRevision.next(globalThis.EduRevision.next(period.revision));
  // Keep permission inside this explicit confirmation gesture. Refusal does
  // not undo a valid restore; the new file remains paused for a later retry.
  let filePermission = Promise.resolve(false);
  if (sourceFile) {
    try {
      filePermission = Promise.resolve(
        sourceFile.handle.requestPermission({ mode: "readwrite" }),
      ).then(
        (value) => value === "granted",
        () => false,
      );
    } catch {}
  }
  fullRestoreBusy = true;
  const hadFileTimer = !!singleFileTimer;
  pauseSingleFile();
  let committedRestore = false,
    ownsLoading = false,
    continuationTarget,
    restoredCount;
  const check = () => {
    protectBankDraft();
    if (
      resetBusy ||
      connectionRetired ||
      connection !== sourceConnection ||
      installationToken !== sourceInstallation ||
      (workspace?.id || "") !== origin.id ||
      pendingFullBackup !== source ||
      pendingFullBackupFile !== sourceFile ||
      JSON.stringify(source) !== pendingFullBackupSignature
    )
      throw Error(
        "بانک، نوبت یا فایل انتخاب‌شده تغییر کرده است؛ پیش‌نمایش را دوباره باز کنید.",
      );
  };
  try {
    const sourceHash = sourceFile
      ? await singleFileRestoreHash(sourceFile.text)
      : "";
    check();
    if (singleFileWriting) await singleFileWriting;
    const guard = await readSystemRestoreGuard(check);
    await draftWriter.catch(() => {});
    check();
    if (periodLoading || busy)
      throw Error(
        "ثبت یا جابه‌جایی اطلاعات در حال انجام است؛ دوباره تلاش کنید.",
      );
    periodLoading = true;
    ownsLoading = true;
    lockControls();
    const rows = Object.fromEntries(
      [...backupStores, "drafts"].map((name) => [name, []]),
    );
    const previous = new Map(guard.catalog.map((row) => [row.id, row]));
    for (const { period, data } of periods) {
      const liveRevision = previous.get(period.id)?.revision;
      const revision = globalThis.EduRevision.next(
        Math.max(
          period.revision,
          Number.isSafeInteger(liveRevision) ? liveRevision : 0,
        ),
      );
      globalThis.EduRevision.next(revision);
      const notes = {
        ...validateReportNotes(period.reportNotesRecovery, period.id),
        ...validateReportNotes(source.reportDrafts?.[period.id], period.id),
      };
      const restored = { ...period, revision, reportNotesRecovery: notes };
      delete restored.reportSource;
      rows.catalog.push(restored);
      for (const [logical, value] of collectRecords(data))
        rows.records.push({
          key: period.id + "|" + logical,
          workspace: period.id,
          logical,
          value,
        });
    }
    for (const name of ["events", "undo", "reports", "backups"])
      rows[name] = source.stores[name]
        .filter((row) => name !== "backups" || !row.full)
        .map((row) => clone(row));
    // Undo entries from the saved state remain tied to their restored revision.
    for (const undo of rows.undo) {
      const restored = rows.catalog.find((row) => row.id === undo.id);
      const saved = source.stores.catalog.find((row) => row.id === undo.id);
      if (
        restored &&
        undo.revision != null &&
        undo.revision === saved?.revision
      )
        undo.revision = restored.revision;
      for (const peer of undo.recoveredPeers || []) {
        const restoredPeer = rows.catalog.find((row) => row.id === peer.id),
          savedPeer = source.stores.catalog.find((row) => row.id === peer.id);
        // Only a guard that matched the saved snapshot may follow its restored
        // revision. A stale peer guard must stay stale, never become executable.
        if (restoredPeer && peer.revision === savedPeer?.revision)
          peer.revision = restoredPeer.revision;
      }
    }
    rows.drafts = (source.gradeDrafts || []).map((row) => ({
      ...clone(row),
      owner: "imported",
      entries: row.entries.map((item) => ({
        ...clone(item),
        review: true,
        error: "بازیابی از فایل؛ نیازمند بررسی",
      })),
    }));
    if (source.deputyExportIdentity !== undefined)
      rows.drafts.push(
        EduDeputyExportIdentity.row({
          ...source.deputyExportIdentity,
          token: uid(),
        }),
      );
    const marker = {
      key: RESET_RECORD_KEY,
      workspace: null,
      logical: "installation-reset",
      value: {
        token: uid(),
        phase: "cleanup",
        at: new Date().toISOString(),
        // Commit selection with the replacement itself. A crash or failed
        // preference cleanup must not reopen an unrelated legacy year.
        academicYear: rows.catalog.find(
          (period) => period.id === source.activeWorkspace,
        ).year,
        activeWorkspace: source.activeWorkspace,
      },
    };
    rows.records.push(marker);
    const names = [...backupStores, "drafts"];
    let restoredSingleFile = null;
    const replaceInstallation = async () => {
      check();
      if (sourceFile) await verifyFullRestoreFile(sourceFile, check);
      check();
      const tx = connection.transaction(names, "readwrite"),
        done = transactionDone(tx);
      let failure;
      const abort = (error) => {
        failure = error;
        try {
          tx.abort();
        } catch {}
      };
      try {
        const request = tx.objectStore("catalog").getAll(),
          epoch = tx.objectStore("records").get(RESET_RECORD_KEY),
          identity = tx.objectStore("drafts").get(EduDeputyExportIdentity.key),
          durableDrafts = tx.objectStore("drafts").getAll();
        let remaining = 4;
        const replace = () => {
          if (--remaining) return;
          try {
            check();
            if ((epoch.result?.value?.token || "") !== sourceInstallation)
              throw Error(
                "اطلاعات سیستم در پنجرهٔ دیگری جایگزین شده است؛ پیش از بازیابی دوباره بررسی کنید.",
              );
            if (!restoreIdentityMatches(guard.identity, identity.result))
              throw Error(
                "مشخصات فرستنده در پنجرهٔ دیگری تغییر کرده است؛ پیش از بازیابی دوباره بررسی کنید.",
              );
            if (
              restoreDraftSignature(durableDrafts.result) !==
              guard.draftSignature
            )
              throw Error(
                "پیش‌نویس نمرات در پنجرهٔ دیگری تغییر کرده است؛ برای حفظ آن‌ها بازیابی انجام نشد. دوباره پشتیبان را بررسی کنید.",
              );
            if (
              restoreCatalogSignature(request.result) !==
              restoreCatalogSignature(guard.catalog)
            )
              throw Error(
                "اطلاعات سیستم در پنجره دیگری تغییر کرده است؛ پیش از بازیابی دوباره بررسی کنید.",
              );
            if (restoreReportNotesSignature() !== guard.reportNotesSignature)
              throw Error(
                "توضیحات گزارش در پنجره دیگری تغییر کرده است؛ برای حفظ آن‌ها بازیابی انجام نشد. فایل را دوباره بررسی کنید.",
              );
            for (const name of names) tx.objectStore(name).clear();
            for (const name of names) {
              // Preserve explicit legacy history IDs before the auto-increment
              // generator assigns IDs to history rows saved without a key.
              const values =
                name === "events"
                  ? [
                      ...rows[name].filter((row) => row.id !== undefined),
                      ...rows[name].filter((row) => row.id === undefined),
                    ]
                  : rows[name];
              for (const row of values) tx.objectStore(name).add(row);
            }
            // Preserve the live device connection, including a change from another tab.
            // Rotate its identity so old versions cannot publish an obsolete snapshot.
            const currentFile = durableDrafts.result.find(
              (row) => row.key === singleFileKey,
            );
            restoredSingleFile = sourceFile
              ? {
                  key: singleFileKey,
                  connectionId: uid(),
                  handle: sourceFile.handle,
                  modified: sourceFile.modified,
                  size: sourceFile.size,
                  savedAt: "",
                  suspension: "restore-source",
                  restoreSourceHash: sourceHash,
                  contentBaseline: EduSingleFilePolicy.contentBaseline(source),
                }
              : currentFile
                ? { ...currentFile, connectionId: uid(), suspension: "restore" }
                : null;
            if (restoredSingleFile)
              tx.objectStore("drafts").put(restoredSingleFile);
          } catch (error) {
            abort(error);
          }
        };
        request.onsuccess = replace;
        epoch.onsuccess = replace;
        identity.onsuccess = replace;
        durableDrafts.onsuccess = replace;
      } catch (error) {
        abort(error);
      }
      try {
        await done;
      } catch (error) {
        throw failure || error;
      }
    };
    // Automatic file writers already hold this origin lock through stream.close().
    // Wait for that publication before replacing the installation and its handle ID.
    const fileLocks = globalThis.navigator?.locks;
    if (fileLocks)
      await fileLocks.request("EduManager.singleFile", replaceInstallation);
    else await replaceInstallation();
    singleFile = restoredSingleFile;
    continuationTarget = sourceFile ? restoredSingleFile : null;
    assessmentContext.dispose({ abandon: true });
    committedRestore = true;
    installationToken = marker.value.token;
    broadcast({ type: "installation-restored" });
    await completeResetCleanup(connection, marker);
    // Reset cleanup removes device preferences. Re-anchor only after it has
    // finished, using the incoming file rather than the overwritten install.
    rememberAcademicYear(
      rows.catalog.find((period) => period.id === source.activeWorkspace).year,
    );
    window.EduPeriodicReports?.resetDrafts();
    window.EduStudentReports?.reset?.();
    const annual = globalThis.EduAnnualModules
      ? await synchronizeAnnualForRead(source.activeWorkspace)
      : null;
    const loaded = await readWorkspaceSnapshot(source.activeWorkspace);
    // Authentication belongs to the installed workspace, never its predecessor.
    // Revoke it synchronously before publishing protected destination data.
    isAuthenticated = false;
    workspace = loaded.period;
    db = loaded.data;
    committed = loaded.records;
    await synchronizeYearNotesScope();
    // All previous writes were drained before replacement. A restored
    // installation starts a new write generation, including after a failed
    // operation in the overwritten installation.
    writeFailureGeneration++;
    writer = Promise.resolve();
    drafts.clear();
    draftGeneration++;
    draftRecoveryFailed = false;
    blocked = false;
    ready = true;
    storageBlocked = false;
    state = {
      view: "schools",
      schoolId: null,
      classId: null,
      lessonId: null,
      tab: "students",
      reportTab: "daily",
    };
    rememberPeriod(workspace.id);
    await loadDrafts();
    pendingFullBackup = null;
    pendingFullBackupSignature = "";
    pendingFullBackupFile = null;
    periodLoading = false;
    ownsLoading = false;
    let notesSaved = true;
    for (const period of rows.catalog)
      if (!hydrateReportNotes(period)) notesSaved = false;
    const notesFlushed = await window.EduPeriodicReports?.flushNotes?.();
    if (notesFlushed !== undefined) notesSaved = notesFlushed;
    closeModal();
    render();
    if (singleFile && !continuationTarget)
      announceSingleFileSuspension(singleFile);
    setStatus(
      "کل اطلاعات فایل بازیابی شد؛ هیچ نوبت تکراری ساخته نشد." +
        (!sourceFile
          ? " ذخیرهٔ خودکار به فایل ورودی وصل نیست؛ اتصال قبلی متوقف است."
          : "") +
        (notesSaved
          ? ""
          : " توضیحات گزارش در بانک محفوظ‌اند؛ ذخیره موقت آن‌ها نیازمند تلاش مجدد است."),
      notesSaved ? "saved" : "pending",
    );
    const recoveryWarning = academicWorkspaceRecoveryWarning(
      workspace,
      rows.catalog,
    );
    if (recoveryWarning) setStatus(recoveryWarning, "pending");
    for (const change of annual?.changed || [])
      broadcast({ ...change, annualModular: true });
    if (annual?.conflicts.length)
      setStatus(
        "بازیابی انجام شد؛ اختلاف اطلاعات قدیمی حفظ شد: " +
          annual.conflicts[0].message,
        "error",
      );
    restoredCount = periods.length;
  } catch (error) {
    if (committedRestore) {
      blocked = true;
      ready = false;
      resetScreen(
        "اطلاعات فایل بازیابی شده است؛ تکمیل بازخوانی نیاز به بارگذاری مجدد دارد. " +
          error.message,
      );
    }
    throw error;
  } finally {
    if (ownsLoading) periodLoading = false;
    fullRestoreBusy = false;
    if (
      !committedRestore &&
      hadFileTimer &&
      singleFile &&
      ready &&
      !blocked &&
      !connectionRetired
    )
      startSingleFile();
    lockControls();
  }
  // File errors after commit are separate from restore errors. They must not
  // block or roll back the successfully restored database.
  if (continuationTarget) {
    try {
      await continueRestoredSingleFile(continuationTarget, filePermission);
    } catch (error) {
      if (singleFile === continuationTarget)
        setStatus(
          "اطلاعات بازیابی شد؛ ادامهٔ ذخیره در فایل جدید فعال نشد. " +
            error.message,
          "pending",
        );
    }
  }
  // The earlier render ran under the restore lock. Recheck external-file
  // access after that lock and any requested continuation have completed.
  if (typeof paintFileAccessGate === "function") paintFileAccessGate();
  return restoredCount;
}
