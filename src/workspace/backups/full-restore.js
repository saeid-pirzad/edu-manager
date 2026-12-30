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

function assertNoPendingSupplementalRestore(periods) {
  if (
    periods.some(
      ({ data }) => Object.keys(data.supplementalPlans || {}).length > 0,
    )
  )
    throw Error(
      "فایل برای جلسه‌های قدیمی طرح انتقال دارد. ابتدا با نسخهٔ سازگار، تکلیف انتقال‌ها را مشخص کنید و پشتیبان تازه بگیرید.",
    );
}

function supplementalRestoreReview(periods) {
  const sessions = periods.flatMap(({ data }) => data.sessions || []);
  return sessions.length &&
    !sessions.some((session) => session.scheduledLessonId)
    ? "در سوابق جلسات این فایل، ارتباط زنگ مکمل ثبت نشده است. اگر این فایل را پیش از اصلاح جلسات قدیمی تهیه کرده‌اید، نسخهٔ اصلاح‌شده را انتخاب کنید."
    : "";
}

const supplementalRestoreKey = (year, schoolId, classId, id) =>
  JSON.stringify([year, schoolId, classId, id]);

function indexSupplementalRestore(periods) {
  const ordinaryLessons = new Set(),
    sessions = new Map();
  for (const { period, data } of periods) {
    for (const school of data.schools || [])
      for (const classroom of school.classes)
        for (const lesson of classroom.lessons)
          if (lesson.usage !== "supplemental")
            ordinaryLessons.add(
              supplementalRestoreKey(
                period.year,
                school.id,
                classroom.id,
                lesson.id,
              ),
            );
    for (const session of data.sessions || [])
      sessions.set(
        supplementalRestoreKey(
          period.year,
          session.schoolId,
          session.classId,
          session.id,
        ),
        { source: session.scheduledLessonId, destination: session.lessonId },
      );
  }
  return { ordinaryLessons, sessions };
}

function assertNoSupplementalRestoreRollback(incoming, catalog, records) {
  const years = new Map(catalog.map((row) => [row.id, row.year]));
  for (const row of records) {
    const session = row.value;
    if (
      typeof row.logical !== "string" ||
      !row.logical.startsWith("session:") ||
      !session?.scheduledLessonId ||
      !years.has(row.workspace)
    )
      continue;
    const year = years.get(row.workspace),
      source = supplementalRestoreKey(
        year,
        session.schoolId,
        session.classId,
        session.scheduledLessonId,
      ),
      identity = supplementalRestoreKey(
        year,
        session.schoolId,
        session.classId,
        session.id,
      );
    if (
      incoming.ordinaryLessons.has(source) ||
      (incoming.sessions.has(identity) &&
        (incoming.sessions.get(identity).source !== session.scheduledLessonId ||
          incoming.sessions.get(identity).destination !== session.lessonId))
    )
      throw Error(
        "این فایل مالکیت جلسات مکملی را که در این نصب اصلاح شده‌اند تغییر می‌دهد. پشتیبانِ پس از اصلاح جلسات را انتخاب کنید.",
      );
  }
}

function previewFullBackup(
  value,
  { sourceName = "", legacy = false, sourceFile = null } = {},
) {
  if (fullRestoreBusy) throw Error("بازیابی در حال انجام است؛ صبر کنید.");
  const previous = pendingFullBackup,
    previousSignature = pendingFullBackupSignature,
    previousFile = pendingFullBackupFile;
  pendingFullBackup = null;
  pendingFullBackupSignature = "";
  pendingFullBackupFile = null;
  const converted = value?.schemaVersion !== 27,
    prepared = prepareAcademicYearReplacement(value);
  value = prepared.value;
  assertNoPendingSupplementalRestore(prepared.periods);
  const periods = prepared.periods,
    supplementalReview = supplementalRestoreReview(periods),
    exported = new Date(value.exportedAt || ""),
    outside = periods.reduce(
      (total, { period, data }) =>
        total +
        data.sessions.filter(
          (session) => !EduAcademicYear.contains(period.year, session.date),
        ).length,
      0,
    );
  const continuation = sourceFile
    ? "پس از بازیابی، ادامهٔ ذخیره در فایل «" +
      esc(sourceFile.name) +
      "» انجام می‌شود. در صورت صادرنشدن مجوز، اطلاعات بازیابی می‌شود و ذخیرهٔ فایل تا تأیید شما متوقف می‌ماند."
    : "فایل ورودی به ذخیرهٔ خودکار متصل نمی‌شود و اتصال قبلی متوقف می‌ماند؛ برای ادامه، فایل ذخیره را انتخاب کنید.";
  const omittedCheckpoints =
    value.stores.backups.length -
    EduBackupRetention.retained(value.stores).length;
  const opened = showModal(
    "بازیابی اطلاعات مدرسه",
    '<div class="full-restore"><section class="full-restore-file" aria-label="مشخصات پشتیبان"><h4>پشتیبان مدرسه</h4><dl><div><dt>زمان تهیه</dt><dd>' +
      esc(
        Number.isFinite(exported.getTime())
          ? exported.toLocaleString("fa-IR")
          : "ثبت نشده",
      ) +
      "</dd></div><div><dt>محتوای فایل</dt><dd>" +
      periods.length.toLocaleString("fa-IR") +
      " سال تحصیلی، نمرات، جلسات، کارنامه‌ها و پیش‌نویس‌ها</dd></div>" +
      (sourceName
        ? "<div><dt>نام فایل</dt><dd><bdi>" +
          esc(sourceName) +
          "</bdi></dd></div>"
        : "") +
      '</dl><div class="full-restore-periods"><strong>سال‌های تحصیلی</strong><ul>' +
      periods
        .map(
          ({ period }) =>
            "<li><bdi>" +
            esc(period.year) +
            "</bdi> · " +
            (period.closed ? "بسته و فقط خواندنی" : "باز برای ثبت") +
            "</li>",
        )
        .join("") +
      "</ul></div></section>" +
      (omittedCheckpoints
        ? '<p class="full-restore-safety">برای هر سال، هشت نقطهٔ بازیابی آخرِ انتقال تکمیل‌شده نگه داشته می‌شود؛ ' +
          omittedCheckpoints.toLocaleString("fa-IR") +
          " نسخهٔ داخلی قدیمی‌تر وارد نمی‌شود. جلسات، نمرات و تاریخچهٔ عملیات کامل بازیابی می‌شوند؛ اصل فایل تغییر نمی‌کند.</p>"
        : "") +
      (converted || legacy
        ? '<p class="full-restore-safety">فایل قدیمی به ساختار سالانه تبدیل می‌شود. اصل اطلاعات پیش از تبدیل در آرشیو همین پشتیبان نگهداری شده است؛ پیش‌نویس‌های نمره با علامت «نیازمند بررسی» حفظ می‌شوند.</p>'
        : "") +
      (outside
        ? '<section class="full-restore-warning"><h4>سوابق خارج از بازهٔ سال</h4><p>' +
          outside.toLocaleString("fa-IR") +
          " جلسهٔ قدیمی خارج از بازهٔ سال خود دارد. این سوابق حذف نمی‌شوند؛ تاریخ آن‌ها را پس از بازیابی بررسی کنید.</p></section>"
        : "") +
      (supplementalReview
        ? '<section class="full-restore-warning"><h4>بررسی سوابق زنگ مکمل</h4><p>' +
          esc(supplementalReview) +
          "</p></section>"
        : "") +
      '<section class="full-restore-warning"><h4>اطلاعات مدرسه جایگزین می‌شود</h4><p>تمام اطلاعات مدرسه با محتوای فایل جایگزین می‌شود. اطلاعات فعلی با فایل ادغام نمی‌شود؛ بانک سؤال و آزمون‌ها مستقل‌اند و تغییر نمی‌کنند.</p><p>' +
      continuation +
      '</p></section><label class="full-restore-confirm" for="fullRestoreConfirmed"><input type="checkbox" id="fullRestoreConfirmed"><span>جایگزینی تمام اطلاعات مدرسه با محتوای این فایل را تأیید می‌کنم.</span></label><p id="operationError" role="alert"></p><div class="full-restore-actions"><button type="button" class="danger" data-full-restore data-workspace-action="restore-full">' +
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
  const recovering = !ready;
  const tx = connection.transaction(
      recovering ? [...names, "records"] : names,
      "readonly",
    ),
    done = transactionDone(tx);
  const values = await Promise.all([
    ...names.map((name) => requestPromise(tx.objectStore(name).getAll())),
    recovering
      ? requestPromise(tx.objectStore("records").get(RESET_RECORD_KEY))
      : Promise.resolve(null),
    done,
  ]);
  const stores = Object.fromEntries(
    names.map((name, index) => [name, values[index]]),
  );
  return {
    epochToken:
      typeof values[names.length]?.value?.token === "string"
        ? values[names.length].value.token
        : "",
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
    sourceInstallation = installationToken,
    sourceReady = ready;
  const periods = validateFullBackup(source);
  assertNoPendingSupplementalRestore(periods);
  const supplementalReview = supplementalRestoreReview(periods),
    supplementalIncoming = indexSupplementalRestore(periods);
  if (
    !confirm(
      "اطلاعات مدرسه به وضعیت این فایل برگردد؟ بانک سؤال و آزمون‌ها تغییر نمی‌کنند؛ نوبت جدید ساخته نمی‌شود." +
        (supplementalReview ? "\n\n" + supplementalReview : ""),
    )
  )
    return false;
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
      rows[name] = (
        name === "backups"
          ? EduBackupRetention.retained(source.stores)
          : source.stores[name]
      )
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
          records = tx.objectStore("records"),
          epoch = records.get(RESET_RECORD_KEY),
          identity = tx.objectStore("drafts").get(EduDeputyExportIdentity.key),
          durableDrafts = tx.objectStore("drafts").getAll(),
          liveRecords =
            supplementalIncoming.ordinaryLessons.size ||
            supplementalIncoming.sessions.size
              ? records.getAll()
              : null;
        let remaining = liveRecords ? 5 : 4;
        const replace = () => {
          if (--remaining) return;
          try {
            check();
            const durableToken =
              typeof epoch.result?.value?.token === "string"
                ? epoch.result.value.token
                : "";
            if (
              durableToken !==
              (sourceReady ? sourceInstallation : guard.epochToken)
            )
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
            // Compare durable ownership in the same transaction that replaces
            // the installation, including writes from other tabs.
            if (liveRecords)
              assertNoSupplementalRestoreRollback(
                supplementalIncoming,
                request.result,
                liveRecords.result,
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
        if (liveRecords) liveRecords.onsuccess = replace;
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
