// Both restore and startup use the same validated conversion. No active record
// is replaced until the complete annual installation and its archive validate.
function prepareAcademicYearReplacement(value) {
  const prepared = validateFullBackup.prepare(value);
  if (prepared.value.schemaVersion === 27) return prepared;
  const plan = EduAcademicYearModel.planInstallation(value, {
    validateLegacy: (source) => validateFullBackup.prepare(source),
    decode: decodeWorkspaceRecords,
    collect: collectRecords,
  });
  const source = prepared.periods[0];
  plan.value.stores.backups.push({
    id: "annual-archive-" + uid(),
    workspace: plan.value.activeWorkspace,
    at: new Date().toISOString(),
    label: "انتقال به ساختار سالانه؛ اصل پشتیبان پیش از تبدیل",
    db: clone(source.data),
    migrationArchive: plan.archive,
  });
  return validateFullBackup.prepare(plan.value);
}

async function migrateStoredAcademicYears() {
  const locks = globalThis.navigator?.locks;
  return locks
    ? locks.request("EduManager.singleFile", () =>
        migrateStoredAcademicYearsUnlocked(),
      )
    : migrateStoredAcademicYearsUnlocked();
}
async function migrateStoredAcademicYearsUnlocked() {
  const database = connection,
    names = [...backupStores, "drafts"],
    read = database.transaction(names, "readonly"),
    readDone = transactionDone(read);
  const [values] = await Promise.all([
    Promise.all(
      names.map((name) => requestPromise(read.objectStore(name).getAll())),
    ),
    readDone,
  ]);
  const original = Object.fromEntries(
    names.map((name, index) => [name, values[index]]),
  );
  if (original.catalog.every((row) => row.scope === "academic-year"))
    return false;
  const storedEpoch = original.records.find(
      (row) => row.key === RESET_RECORD_KEY,
    ),
    sourceToken = storedEpoch?.value?.token || "",
    localDrafts = [],
    localKeys = Object.keys(localStorage);
  for (const key of localKeys)
    if (key.startsWith("Edu24.drafts.")) {
      const raw = localStorage.getItem(key);
      if (raw !== null) localDrafts.push({ key, value: JSON.parse(raw), raw });
    }
  const gradeDrafts = EduGradeDrafts.portableGradeDrafts(
      original.drafts,
      original.catalog,
      localDrafts,
    ),
    reportDrafts = Object.fromEntries(
      original.catalog.map((period) => [
        period.id,
        window.EduPeriodicReports?.getDrafts?.(
          period.id,
          period.reportNotesRecovery,
        ) ||
          JSON.parse(
            localStorage.getItem("EduManager.periodicDrafts." + period.id) ||
              "{}",
          ),
      ]),
    ),
    source = {
      format: "EduManager.FullBackup",
      version: 2,
      schemaVersion: 26,
      exportedAt: new Date().toISOString(),
      activeWorkspace: original.catalog.some(
        (row) => row.id === preferredPeriod(),
      )
        ? preferredPeriod()
        : original.catalog[0].id,
      stores: Object.fromEntries(
        backupStores.map((name) => [
          name,
          name === "records"
            ? original.records.filter((row) => row.key !== RESET_RECORD_KEY)
            : name === "backups"
              ? original.backups.filter((row) => !row.full)
              : original[name],
        ]),
      ),
      reportDrafts,
      gradeDrafts,
    },
    prepared = prepareAcademicYearReplacement(source),
    replacement = prepared.value,
    token = uid(),
    now = new Date().toISOString();
  for (const row of replacement.stores.catalog) {
    row.revision = EduRevision.next(
      Math.max(
        ...original.catalog
          .filter((old) => old.year === row.year)
          .map((old) => old.revision),
      ),
    );
    row.updatedAt = now;
  }
  const tx = database.transaction(names, "readwrite"),
    done = transactionDone(tx);
  let failure;
  const abort = (error) => {
    failure = error;
    try {
      tx.abort();
    } catch {}
  };
  try {
    let remaining = names.length;
    const current = {};
    for (const name of names) {
      const request = tx.objectStore(name).getAll();
      request.onsuccess = () => {
        try {
          current[name] = request.result;
          if (--remaining) return;
          if (connection !== database || connectionRetired)
            throw Error("اتصال هنگام انتقال سال تحصیلی تغییر کرده است.");
          for (const store of names)
            if (
              JSON.stringify(current[store]) !== JSON.stringify(original[store])
            )
              throw Error(
                "اطلاعات هنگام انتقال در پنجرهٔ دیگری تغییر کرد؛ هیچ تبدیلی ثبت نشد.",
              );
          for (const { key, raw } of localDrafts)
            if (localStorage.getItem(key) !== raw)
              throw Error(
                "پیش‌نویس هنگام انتقال تغییر کرد؛ دوباره برنامه را باز کنید.",
              );
          for (const store of backupStores) {
            tx.objectStore(store).clear();
            for (const row of replacement.stores[store])
              tx.objectStore(store).put(row);
          }
          // Local full checkpoints and file handles are not portable records;
          // retain them unchanged. Only grade drafts receive the new ownership.
          for (const row of original.backups.filter((row) => row.full))
            tx.objectStore("backups").put(row);
          for (const row of original.drafts)
            if (row.key?.startsWith("Edu24.drafts."))
              tx.objectStore("drafts").delete(row.key);
          for (const row of replacement.gradeDrafts)
            tx.objectStore("drafts").put(row);
          tx.objectStore("records").put({
            key: RESET_RECORD_KEY,
            workspace: null,
            logical: "installation-reset",
            value: {
              token,
              phase: "complete",
              at: now,
              activeWorkspace: replacement.activeWorkspace,
              academicYear: replacement.stores.catalog.find(
                (row) => row.id === replacement.activeWorkspace,
              ).year,
            },
          });
        } catch (error) {
          abort(error);
        }
      };
    }
  } catch (error) {
    abort(error);
  }
  try {
    await done;
  } catch (error) {
    throw failure || error;
  }
  installationToken = token;
  try {
    localStorage.setItem(RESET_EPOCH_KEY, token);
    for (const { key } of localDrafts) localStorage.removeItem(key);
    for (const row of replacement.gradeDrafts)
      localStorage.setItem(row.key, JSON.stringify(row));
    for (const period of replacement.stores.catalog)
      window.EduPeriodicReports?.restoreDrafts?.(
        period.id,
        replacement.reportDrafts[period.id],
      );
    rememberPeriod(replacement.activeWorkspace);
  } catch {
    /* Durable drafts and notes remain in the database. */
  }
  broadcast({
    type: "installation-restored",
    token,
    previousToken: sourceToken,
  });
  return true;
}
