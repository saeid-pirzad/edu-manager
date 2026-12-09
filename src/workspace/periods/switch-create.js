async function openPeriods(options = {}) {
  return showAcademicYearManager(options);
}

let pendingPeriodDeletion = null,
  periodDeletionBusy = false;

function assertPeriodDeletable(rows, id) {
  const target = rows.find((row) => row.id === id);
  if (!target)
    throw Error("این سال تحصیلی دیگر وجود ندارد؛ فهرست را دوباره باز کنید.");
  if (rows.length <= 1)
    throw Error(
      "تنها سال تحصیلی سیستم قابل حذف نیست. برای شروع دوباره از پاک‌سازی اطلاعات سیستم استفاده کنید.",
    );
  if (
    (target.termKind || academicTermKind(target.term)) === "first" &&
    rows.some(
      (row) =>
        row.year === target.year &&
        (row.termKind || academicTermKind(row.term)) === "second",
    )
  )
    throw Error(
      "نوبت اول مبنای نوبت دوم همین سال است. ابتدا نوبت دوم را حذف کنید؛ حذف هر نوبت، گزارش سالانهٔ آن سال را ناقص می‌کند.",
    );
  return target;
}

async function openDeletePeriod(id) {
  if (periodDeletionBusy)
    throw Error("حذف سال تحصیلی در حال انجام است؛ صبر کنید.");
  const check = preserveAsyncTarget();
  await flushDrafts({ strict: true });
  check();
  const rows = await allFrom("catalog");
  check();
  let target;
  try {
    target = assertPeriodDeletable(rows, id, workspace.id);
  } catch (error) {
    pendingPeriodDeletion = null;
    showModal(
      "حذف سال تحصیلی تحصیلی",
      '<div class="full-restore period-delete"><section class="full-restore-warning"><h4>این سال تحصیلی فعلاً قابل حذف نیست</h4><p>' +
        esc(error.message) +
        '</p></section><button type="button" class="ghost" data-workspace-action="periods">بازگشت به سال‌ها</button></div>',
    );
    return;
  }
  const snapshot = await readWorkspaceSnapshot(id);
  check();
  if (target.revision !== snapshot.period.revision)
    throw Error("اطلاعات سال تحصیلی تغییر کرده است؛ دوباره تلاش کنید.");
  const data = snapshot.data;
  const classes = data.schools.flatMap((school) => school.classes);
  const students = classes.reduce(
    (sum, classroom) => sum + classroom.students.length,
    0,
  );
  const title = target.year + (target.term ? " / " + target.term : "");
  const opened = showModal(
    "حذف سال تحصیلی تحصیلی",
    '<div class="full-restore period-delete"><section class="period-delete-identity"><span>سال تحصیلی انتخاب‌شده برای حذف</span><h4>' +
      esc(title) +
      '</h4></section><div class="period-delete-stats"><div><strong>' +
      classes.length.toLocaleString("fa-IR") +
      "</strong><span>کلاس</span></div><div><strong>" +
      students.toLocaleString("fa-IR") +
      "</strong><span>هنرجو</span></div><div><strong>" +
      data.sessions.length.toLocaleString("fa-IR") +
      '</strong><span>جلسه</span></div></div><section class="full-restore-warning"><h4>چه چیزی حذف می‌شود؟</h4><p>اطلاعات این سال تحصیلی شامل فهرست‌ها، نمرات، حضور و غیاب، کارنامه‌ها و پیش‌نویس‌ها حذف می‌شود. اطلاعات سال‌های تحصیلی دیگر تغییر نمی‌کند.</p><p>گزارش سالانهٔ این سال ممکن است ناقص یا غیرقابل تهیه شود.</p></section>' +
      (id === workspace.id
        ? '<p class="period-delete-transition">این سال تحصیلی مقصد است؛ پس از حذف، برنامه به یکی از سال‌های تحصیلی باقی‌مانده می‌رود.</p>'
        : "") +
      '<p class="full-restore-safety">پشتیبان‌های قبلی باقی می‌مانند.</p>' +
      (data.settings.password
        ? '<label class="period-delete-password" for="periodDeletionPassword">رمز این سال تحصیلی<input type="password" id="periodDeletionPassword" autocomplete="current-password" placeholder="رمز سال تحصیلی انتخاب‌شده"></label>'
        : "") +
      '<label class="full-restore-confirm"><input type="checkbox" id="periodDeletionConfirmed"><span>حذف سال تحصیلی بالا و اطلاعات وابستهٔ آن را تأیید می‌کنم.</span></label><p id="operationError" role="alert"></p><div class="full-restore-actions"><button type="button" class="danger" data-workspace-action="confirm-delete-period">حذف سال تحصیلی انتخاب‌شده</button><button type="button" class="ghost" data-workspace-action="periods">انصراف</button></div></div>',
  );
  if (opened !== false)
    pendingPeriodDeletion = {
      id,
      revision: target.revision,
      origin: workspace.id,
      title,
    };
}

async function confirmDeletePeriod() {
  if (periodDeletionBusy)
    throw Error("حذف سال تحصیلی در حال انجام است؛ صبر کنید.");
  const preview = pendingPeriodDeletion;
  if (!preview || !document.getElementById("periodDeletionConfirmed")?.checked)
    throw Error(
      "ابتدا هشدارها را بخوانید و حذف همین سال تحصیلی را تأیید کنید.",
    );
  let ownsLoading = false,
    deleted = false;
  const sourceConnection = connection,
    sourceInstallation = installationToken;
  const check = () => {
    if (!ownsLoading) assertWorkspaceReadable();
    else if (!ready || blocked || connectionRetired)
      throw Error("اتصال برنامه تغییر کرده است؛ حذف انجام نشد.");
    if (
      fullRestoreBusy ||
      resetBusy ||
      connection !== sourceConnection ||
      installationToken !== sourceInstallation ||
      (periodLoading && !ownsLoading) ||
      pendingPeriodDeletion !== preview ||
      workspace.id !== preview.origin
    )
      throw Error(
        "وضعیت برنامه تغییر کرده است؛ پنجرهٔ حذف را دوباره باز کنید.",
      );
  };
  check();
  periodDeletionBusy = true;
  try {
    const target = await readWorkspaceSnapshot(preview.id);
    check();
    if (target.period.revision !== preview.revision)
      throw Error(
        "اطلاعات سال تحصیلی تغییر کرده است؛ پنجرهٔ حذف را دوباره باز کنید.",
      );
    if (target.data.settings.password) {
      const password = document.getElementById("periodDeletionPassword")?.value;
      if (!password)
        throw Error(
          "رمز سال تحصیلی انتخاب‌شده را وارد کنید؛ حذف انجام نشده است.",
        );
      if (!(await verifyPassword(password, target.data.settings.password)))
        throw Error("رمز نوبت درست نیست؛ حذف انجام نشد.");
      check();
    }
    if (
      !confirm(
        "نوبت «" +
          preview.title +
          "» و تمام اطلاعات وابستهٔ آن حذف شود؟ اطلاعات سال‌های تحصیلی دیگر باقی می‌ماند.",
      )
    )
      return;
    await flushDrafts({ strict: true });
    await writer.catch(() => {});
    check();
    const catalog = await allFrom("catalog");
    check();
    const remaining = catalog.filter((row) => row.id !== preview.id);
    const next =
      remaining.find(
        (row) =>
          row.year === target.period.year &&
          (row.termKind || academicTermKind(row.term)) === "first",
      ) || remaining[0];
    if (!next) throw Error("تنها سال تحصیلی سیستم قابل حذف نیست.");
    periodLoading = true;
    ownsLoading = true;
    lockControls();
    const names = [...backupStores, "drafts"];
    const tx = connection.transaction(names, "readwrite"),
      done = transactionDone(tx);
    let failure;
    const request = tx.objectStore("catalog").getAll(),
      epoch = tx.objectStore("records").get(RESET_RECORD_KEY);
    let pending = 2;
    const remove = () => {
      if (--pending) return;
      try {
        check();
        if ((epoch.result?.value?.token || "") !== sourceInstallation) {
          const error = Error(
            "اطلاعات سیستم در پنجرهٔ دیگری جایگزین شده است؛ حذف انجام نشد. مدیریت سال را دوباره باز کنید.",
          );
          error.code = "INSTALLATION_CHANGED";
          throw error;
        }
        const row = assertPeriodDeletable(
          request.result,
          preview.id,
          workspace.id,
        );
        if (
          row.revision !== preview.revision ||
          restoreCatalogSignature(request.result) !==
            restoreCatalogSignature(catalog)
        )
          throw Error(
            "اطلاعات در پنجرهٔ دیگری تغییر کرده است؛ حذف انجام نشد. دوباره تلاش کنید.",
          );
        tx.objectStore("catalog").delete(preview.id);
        for (const name of names.filter((name) => name !== "catalog")) {
          const cursor = tx.objectStore(name).openCursor();
          cursor.onsuccess = () => {
            const entry = cursor.result;
            if (!entry) return;
            if (
              entry.value.workspace === preview.id ||
              (name === "undo" &&
                (entry.value.id === preview.id ||
                  entry.value.recoveredPeers?.some(
                    (peer) => peer.id === preview.id,
                  )))
            ) {
              if (name === "backups")
                entry.update({
                  ...entry.value,
                  workspace: null,
                  deletedPeriod: preview.title,
                });
              else entry.delete();
            }
            entry.continue();
          };
        }
      } catch (error) {
        failure = error;
        tx.abort();
      }
    };
    request.onsuccess = remove;
    epoch.onsuccess = remove;
    try {
      await done;
    } catch (error) {
      throw failure || error;
    }
    pendingPeriodDeletion = null;
    deleted = true;
    // Other tabs must not write their now-deleted workspace back into the catalog.
    broadcast({ type: "period-deleted", workspace: preview.id });
    try {
      localStorage.removeItem("EduManager.periodicDrafts." + preview.id);
      for (const key of Object.keys(localStorage))
        if (key.startsWith("Edu24.drafts." + preview.id + "."))
          localStorage.removeItem(key);
    } catch {}
    if (workspace.id === preview.id) {
      clearTimeout(draftTimer);
      drafts.clear();
      draftGeneration++;
      await switchPeriod(
        next.id,
        globalThis.__EDU_TEST_MODE__ ? legacyPeriodSwitchToken : null,
      );
    }
    periodLoading = false;
    ownsLoading = false;
    scheduleSingleFile();
    setStatus("نوبت " + preview.title + " حذف شد.", "saved");
    await openPeriods();
  } catch (error) {
    if (deleted && workspace.id === preview.id) {
      ready = false;
      blocked = true;
      resetScreen(
        "نوبت حذف شد؛ برای ورود به نوبت باقی‌مانده، برنامه را دوباره بارگذاری کنید.",
      );
    }
    throw error;
  } finally {
    if (ownsLoading) periodLoading = false;
    periodDeletionBusy = false;
    lockControls();
  }
}

function hydrateReportNotes(period) {
  if (
    !period.reportNotesRecovery ||
    !Object.keys(period.reportNotesRecovery).length
  )
    return true;
  const saved = window.EduPeriodicReports?.restoreDrafts(
    period.id,
    period.reportNotesRecovery,
  );
  if (saved === false)
    setStatus(
      "اطلاعات خوانده شد؛ توضیحات بازیابی‌شده در بانک داخلی محفوظ است. ذخیره توضیحات را از صفحه گزارش دوباره امتحان کنید.",
      "error",
    );
  return saved !== false;
}
const legacyPeriodSwitchToken = Symbol("legacy-period-fixture");
let periodSwitchBusy = false;
async function switchPeriod(id, permission = null) {
  if (periodSwitchBusy)
    throw Error("جابه‌جایی سال تحصیلی در حال انجام است؛ صبر کنید.");
  periodSwitchBusy = true;
  try {
    if (id === workspace.id) {
      closeModal();
      return;
    }
    await flushDrafts({ strict: true });
    await writer.catch(() => {});
    periodLoading = true;
    lockControls();
    const checkYear = (target) => {
      if (!target) throw Error("Academic year unavailable");
    };
    let loaded = await readWorkspaceSnapshot(id);
    checkYear(loaded.period);
    const targetYear = loaded.period.year;
    const annual = globalThis.EduAnnualModules
      ? await synchronizeAnnualForRead(id)
      : null;
    if (annual) loaded = await readWorkspaceSnapshot(id);
    checkYear(loaded.period);
    if (loaded.period.id !== id || loaded.period.year !== targetYear)
      throw Error("سال تحصیلی مقصد هنگام آماده‌سازی تغییر کرده است.");
    if (!ready || resetBusy || connectionRetired)
      throw Error(
        "بانک هنگام جابه‌جایی تغییر کرد؛ صفحه را دوباره بارگذاری کنید.",
      );
    await assessmentContext.dispose({ abandon: true });
    // Authentication belongs to the installed workspace, never its predecessor.
    // Revoke it synchronously before publishing protected destination data.
    isAuthenticated = false;
    workspace = loaded.period;
    db = loaded.data;
    committed = loaded.records;
    await synchronizeYearNotesScope();
    blocked = false;
    storageBlocked = false;
    drafts.clear();
    state = {
      view: "schools",
      schoolId: null,
      classId: null,
      lessonId: null,
      tab: "students",
      reportTab: "daily",
    };
    rememberPeriod(id);
    rememberAcademicYear(workspace.year);
    hydrateReportNotes(workspace);
    await loadDrafts();
    periodLoading = false;
    closeModal();
    render();
    await recoverDrafts();
    for (const change of annual?.changed || [])
      broadcast({ ...change, annualModular: true });
    if (annual?.changed.length) scheduleSingleFile();
    if (annual?.conflicts.length)
      setStatus(
        "اطلاعات قدیمی این سال نیاز به بررسی دارد: " +
          annual.conflicts[0].message,
        "error",
      );
  } finally {
    periodLoading = false;
    periodSwitchBusy = false;
    lockControls();
  }
}

async function openNewPeriod() {
  return showAcademicYearManager();
}
async function createNewPeriod() {
  return createAcademicYear();
}
