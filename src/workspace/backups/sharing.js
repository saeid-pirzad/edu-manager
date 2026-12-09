let backupShareSession = null;
function closeBackupShare({ restoreFocus = true } = {}) {
  const session = backupShareSession;
  if (!session) return;
  session.file = session.blob = null;
  backupShareSession = null;
  if (session.inline) {
    session.panel.remove();
    if (restoreFocus)
      document
        .querySelector("#backupSchoolPanel .backup-share-entry")
        ?.focus({ preventScroll: true });
  } else closeModal();
}

function backupShareMessage(session, text, state = "ready") {
  if (backupShareSession !== session || !session.panel.isConnected) return;
  const message = session.panel.querySelector("[data-backup-share-status]");
  message.textContent = text;
  message.dataset.state = state;
  if (state === "error")
    session.panel.querySelector(
      '[data-workspace-action="prepare-share-backup"]',
    ).hidden = false;
}

function checkBackupShare(session) {
  if (
    backupShareSession !== session ||
    !session.panel.isConnected ||
    (session.hub && !session.hub.isCurrent("school")) ||
    (!session.inline &&
      document.getElementById("modal").classList.contains("hidden"))
  )
    throw Error("پنجره ارسال بسته شده است؛ پشتیبان را دوباره آماده کنید.");
  session.ensureCurrent();
  if (connection !== session.connection)
    throw Error("اتصال بانک تغییر کرده است؛ پشتیبان را دوباره آماده کنید.");
  if (session.context) assertWorkspaceContext(session.context);
}

async function openBackupShare() {
  const ensureCurrent = preserveAsyncTarget();
  const hub = typeof backupHubSession === "undefined" ? null : backupHubSession;
  const inline = !!hub?.isCurrent("school");
  const html =
    '<section class="backup-share" id="backupSharePanel"><header class="backup-share-heading"><span aria-hidden="true">' +
    EduIcons.html("shield") +
    "</span><div><h4>اطلاعات مدرسه، در یک فایل</h4><p>ابتدا فایل آماده می‌شود؛ سپس روش ارسال و گیرنده را خودتان انتخاب می‌کنید.</p></div></header>" +
    '<div class="backup-share-file" data-backup-share-file hidden></div><p class="backup-share-status" data-backup-share-status role="status" aria-live="polite">در حال آماده‌سازی و بررسی پشتیبان کامل…</p>' +
    '<p class="backup-share-note">این فایل اطلاعات مدرسه، کل سال تحصیلی و سوابق قدیمیِ موجود را دارد؛ بانک سؤال و آزمون‌ها در فایل جدا هستند. آن را فقط برای گیرنده مورداعتماد بفرستید.</p>' +
    '<div class="backup-share-actions"><button type="button" data-workspace-action="share-backup-file" disabled hidden>انتخاب برنامه و ارسال فایل</button><button type="button" class="ghost" data-workspace-action="download-share-backup" disabled hidden>دریافت فایل برای ارسال دستی</button><button type="button" class="ghost" data-workspace-action="prepare-share-backup" hidden>آماده‌سازی دوباره</button><button type="button" class="ghost" data-workspace-action="close-backup-share">بستن</button></div></section>';
  if (inline) {
    if (backupShareSession?.inline) closeBackupShare();
    const template = document.createElement("template");
    template.innerHTML = html;
    document
      .querySelector("#backupSchoolPanel .backup-manual")
      .after(template.content.firstElementChild);
  } else if (showModal("ارسال پشتیبان مدرسه", html) === false) return false;
  const session = {
    panel: document.getElementById("backupSharePanel"),
    connection,
    ensureCurrent,
    context: null,
    file: null,
    blob: null,
    sharing: false,
    inline,
    hub: inline ? hub : null,
  };
  backupShareSession = session;
  const modal = document.getElementById("modal"),
    observer = new MutationObserver(() => {
      if (
        !session.panel.isConnected ||
        (!session.inline && modal.classList.contains("hidden"))
      ) {
        session.file = null;
        session.blob = null;
        if (backupShareSession === session) backupShareSession = null;
        observer.disconnect();
      }
    });
  observer.observe(modal, { attributes: true, attributeFilter: ["class"] });
  observer.observe(document.getElementById("modalBody"), { childList: true });
  if (inline)
    observer.observe(document.getElementById("app"), { childList: true });
  try {
    const content = await snapshotInstallation({ omitMigrationArchives: true });
    checkBackupShare(session);
    validateFullBackup(content);
    const capturedPeriod = content.stores.catalog.find(
      (row) => row.id === workspace.id,
    );
    if (!capturedPeriod || capturedPeriod.revision !== workspace.revision)
      throw Error(
        "داده‌ها هنگام تهیه فایل تغییر کردند؛ پشتیبان را دوباره آماده کنید.",
      );
    const json = JSON.stringify(content);
    session.name = "Classyar-Classroom.json";
    session.exportedAt = content.exportedAt;
    session.blob = new Blob([json], { type: "application/json" });
    if (typeof File === "function")
      // Chromium rejects .json attachments on some platforms even when
      // canShare reports support. TXT is permitted and keeps identical JSON bytes.
      session.file = new File(
        [session.blob],
        session.name.replace(/\.json$/, ".txt"),
        {
          type: "text/plain",
        },
      );
    session.context = captureWorkspaceContext();
    checkBackupShare(session);
    const fileInfo = session.panel.querySelector("[data-backup-share-file]");
    fileInfo.hidden = false;
    fileInfo.innerHTML =
      '<strong dir="ltr">' +
      esc(session.file?.name || session.name) +
      "</strong><span>" +
      content.stores.catalog.length.toLocaleString("fa-IR") +
      " پروندهٔ سال تحصیلی · " +
      Math.max(1, Math.ceil(session.blob.size / 1024)).toLocaleString("fa-IR") +
      " کیلوبایت</span><span>زمان تهیه: " +
      esc(new Date(content.exportedAt).toLocaleString("fa-IR")) +
      "</span>";
    if (session.file)
      fileInfo.innerHTML +=
        "<span>ارسال با پسوند TXT؛ قابل بازیابی در کلاس‌یار. دانلود مستقیم با پسوند JSON است.</span>";
    const draftCount = (content.gradeDrafts || []).reduce(
      (count, row) => count + row.entries.length,
      0,
    );
    if (draftCount)
      fileInfo.innerHTML +=
        "<span>" +
        draftCount.toLocaleString("fa-IR") +
        " ورودی ناتمام نیز برای بررسی پس از بازیابی در فایل حفظ شده است.</span>";
    let supported = false;
    try {
      supported = !!(
        globalThis.isSecureContext &&
        session.file &&
        typeof navigator.share === "function" &&
        typeof navigator.canShare === "function" &&
        navigator.canShare({ files: [session.file] })
      );
    } catch {
      /* Unsupported or policy-blocked file sharing uses manual download. */
    }
    const share = session.panel.querySelector(
        '[data-workspace-action="share-backup-file"]',
      ),
      download = session.panel.querySelector(
        '[data-workspace-action="download-share-backup"]',
      );
    share.hidden = !supported;
    share.disabled = false;
    download.hidden = false;
    download.disabled = false;
    backupShareMessage(
      session,
      supported
        ? "فایل آماده است. دکمه ارسال را بزنید و ایمیل یا پیام‌رسانی مثل بله را از فهرست دستگاه انتخاب کنید. نمایش برنامه‌ها به دستگاه شما بستگی دارد."
        : "ارسال مستقیم این نوع فایل در این مرورگر در دسترس نیست. فایل را دریافت کنید و در ایمیل یا پیام‌رسان، به‌صورت فایل پیوست بفرستید.",
    );
    return true;
  } catch (error) {
    backupShareMessage(
      session,
      "آماده‌سازی انجام نشد: " + error.message,
      "error",
    );
    if (backupShareSession === session && session.panel.isConnected)
      session.panel.querySelector(
        '[data-workspace-action="prepare-share-backup"]',
      ).hidden = false;
    return false;
  }
}

async function sharePreparedBackup(button) {
  const session = backupShareSession;
  if (!session || session.sharing) return false;
  try {
    checkBackupShare(session);
    if (!session.file) throw Error("ابتدا پشتیبان را دوباره آماده کنید.");
    session.sharing = true;
    setControlLock(button, "backup-sharing", true);
    // No await before share: the second, explicit click preserves user activation.
    await navigator.share({
      files: [session.file],
      title: "پشتیبان مدرسهٔ کلاس‌یار",
    });
    recordFullBackupDelivery({
      kind: "share-handed-off",
      exportedAt: session.exportedAt,
      name: session.file.name,
    });
    backupShareMessage(
      session,
      "فایل به پنجره اشتراک‌گذاری سپرده شد؛ ارسال نهایی و فایل پیوست را در برنامه مقصد بررسی کنید.",
    );
    return true;
  } catch (error) {
    backupShareMessage(
      session,
      error.name === "AbortError"
        ? "اشتراک‌گذاری لغو شد؛ فایل آماده است و می‌توانید دوباره تلاش کنید."
        : error.name === "NotAllowedError"
          ? "مرورگر اجازه اشتراک‌گذاری فایل را نداد. ارسال را با لمس مستقیم دکمه و در صفحه اصلی برنامه امتحان کنید؛ اگر محدودیت ادامه داشت، فایل را دریافت و در برنامه مقصد پیوست کنید."
          : "ارسال انجام نشد: " +
            error.message +
            " می‌توانید فایل را دریافت و دستی پیوست کنید.",
      error.name === "AbortError" ? "ready" : "error",
    );
    return false;
  } finally {
    session.sharing = false;
    if (button?.isConnected) setControlLock(button, "backup-sharing", false);
  }
}

function downloadPreparedBackup() {
  const session = backupShareSession;
  if (!session || session.sharing) return false;
  try {
    checkBackupShare(session);
    if (!session.blob) throw Error("ابتدا پشتیبان را دوباره آماده کنید.");
    downloadLocalFile(session.blob, session.name);
    recordFullBackupDelivery({
      kind: "download-requested",
      exportedAt: session.exportedAt,
      name: session.name,
    });
    backupShareMessage(
      session,
      "دانلود فایل درخواست شد؛ آن را در ایمیل یا بله، به‌صورت فایل پیوست کنید. ذخیره و ارسال نهایی را بررسی کنید.",
    );
    return true;
  } catch (error) {
    backupShareMessage(session, error.message, "error");
    return false;
  }
}
