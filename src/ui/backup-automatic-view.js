(function (root) {
  "use strict";

  // Presentation only: neither file handles nor a storage service belong here.
  // Both backup adapters supply their own actions and state to this one view.
  const escape = (value) =>
    String(value ?? "").replace(/[&<>"']/g, (character) => {
      return {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      }[character];
    });
  function classes(...values) {
    return escape(
      [...new Set(values.flatMap((value) => String(value || "").split(/\s+/)))]
        .filter(Boolean)
        .join(" "),
    );
  }
  function idAttribute(value) {
    return value ? ' id="' + escape(value) + '"' : "";
  }
  function attributes(value) {
    return Object.entries(value || {})
      .filter(
        ([name, item]) =>
          /^(?:data-[\w-]+|aria-[\w-]+|id|title|name)$/.test(name) &&
          item !== null &&
          item !== undefined &&
          item !== false,
      )
      .map(([name, item]) => " " + name + '="' + escape(item) + '"')
      .join("");
  }
  const sizeNumber = new Intl.NumberFormat("fa-IR", {
    maximumFractionDigits: 1,
  });
  function fileSize(size) {
    if (!Number.isSafeInteger(size) || size < 0) return "حجم نامشخص";
    const [divisor, unit] =
      size < 1000
        ? [1, "بایت"]
        : size < 1000000
          ? [1000, "کیلوبایت"]
          : [1000000, "مگابایت"];
    return sizeNumber.format(size / divisor) + " " + unit;
  }
  function fileTime(savedAt) {
    let date;
    try {
      date = savedAt ? new Date(savedAt) : null;
    } catch {
      date = null;
    }
    if (!date || !Number.isFinite(date.getTime())) return "هنوز ذخیره نشده";
    return (
      '<time datetime="' +
      escape(date.toISOString()) +
      '">' +
      escape(
        date.toLocaleString("fa-IR-u-ca-persian", {
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        }),
      ) +
      "</time>"
    );
  }
  function compactHtml(options = {}) {
    const { purpose = "", name = "", savedAt } = options;
    let saved = false;
    try {
      saved = Boolean(savedAt) && Number.isFinite(new Date(savedAt).getTime());
    } catch {
      // Unknown metadata must not look like a verified external save.
    }
    const labels = {
      inactive: "ذخیرهٔ خودکار غیرفعال",
      active: "ذخیرهٔ خودکار فعال",
      busy: "در حال ذخیره",
      permission: "نیاز به اجازه",
      paused: "ذخیره متوقف است",
      error: "خطا در ذخیره",
      unsupported: "پشتیبان دستی",
    };
    let state = options.supported === false ? "unsupported" : options.state;
    if (!Object.hasOwn(labels, state)) state = "inactive";
    if (!name && !["error", "unsupported"].includes(state)) state = "inactive";
    if (state === "active" && !saved) state = "paused";
    const scope = options.scope === "bank" ? "bank" : "school";
    return (
      '<button type="button" class="welcome-storage-indicator" data-ui-icon="none" data-storage-control="open" data-scope="' +
      scope +
      '" data-state="' +
      state +
      '" data-active="' +
      (state === "active") +
      '" data-workspace-action="backups" data-backup-scope="' +
      scope +
      '" aria-label="پشتیبان و بازیابی · ' +
      escape(purpose) +
      " · " +
      escape(labels[state]) +
      '" title="' +
      escape(labels[state]) +
      '">' +
      (scope === "bank"
        ? "پشتیبان بانک سؤال و آزمون‌ها"
        : "پشتیبان اطلاعات مدرسه") +
      "</button>"
    );
  }
  function accessHtml({
    files = [],
    busy = false,
    navigating = false,
    error = "",
  } = {}) {
    const labels = {
      active: "فعال",
      busy: "در حال ذخیره",
      permission: "نیاز به مجوز",
      paused: "نیاز به بررسی",
      error: "خطای فایل",
      unsupported: "پشتیبان دستی",
      inactive: "غیرفعال",
    };
    const rows = files
      .map((file) => {
        const scope = file.scope === "bank" ? "bank" : "school";
        let state =
          file.supported === false
            ? "unsupported"
            : Object.hasOwn(labels, file.state)
              ? file.state
              : "inactive";
        if (state === "active") {
          let saved = false;
          try {
            saved =
              !!file.savedAt &&
              Number.isFinite(new Date(file.savedAt).getTime());
          } catch {
            // A malformed date cannot establish a verified file save.
          }
          if (!file.name || !saved) state = file.name ? "paused" : "inactive";
        }
        const permission =
          state === "permission" && file.canRequest && file.supported !== false;
        const action = permission ? "permission" : "settings";
        const icon =
          root.EduIcons?.html(scope === "bank" ? "book" : "school") || "";
        const sizeKnown =
          file.name && Number.isSafeInteger(file.size) && file.size >= 0;
        return (
          '<section class="file-access-file" data-scope="' +
          scope +
          '" data-state="' +
          state +
          '"><div class="file-access-file-heading"><span class="file-access-scope-icon" aria-hidden="true">' +
          icon +
          '</span><div class="file-access-identity"><strong>' +
          escape(file.purpose) +
          '</strong><span class="file-access-scope-description">' +
          (scope === "bank"
            ? "سؤال‌ها و آزمون‌های طراحی‌شده"
            : "کلاس‌ها، دانش‌آموزان و نمرات") +
          '</span></div><span class="file-access-state">' +
          labels[state] +
          '</span></div><div class="file-access-file-meta"><div class="file-access-name-heading"><span>نام فایل</span><bdi class="file-access-name" dir="auto">' +
          escape(file.name) +
          '</bdi></div><dl class="file-access-details"><div><dt>حجم فایل</dt><dd class="file-access-size"' +
          (sizeKnown ? ' data-size-bytes="' + file.size + '"' : "") +
          ">" +
          (file.name ? escape(fileSize(file.size)) : "—") +
          "</dd></div><div><dt>آخرین ذخیرهٔ موفق</dt><dd>" +
          fileTime(file.name ? file.savedAt : null) +
          "</dd></div></dl></div>" +
          (file.message && ["permission", "paused", "error"].includes(state)
            ? '<p class="file-access-message">' + escape(file.message) + "</p>"
            : "") +
          (state === "active" || state === "busy"
            ? ""
            : '<button type="button" class="file-access-' +
              action +
              '" data-ui-icon="none" data-file-access-action="' +
              action +
              '" data-storage-control="' +
              action +
              '" data-scope="' +
              scope +
              '" aria-label="' +
              (permission ? "تأیید مجوز فایل · " : "تنظیم پشتیبان · ") +
              escape(file.purpose) +
              '"' +
              ((permission ? busy || navigating : navigating)
                ? " disabled"
                : "") +
              ">" +
              (permission
                ? scope === "bank"
                  ? "تأیید مجوز بانک سؤال"
                  : "تأیید مجوز مدرسه"
                : "تنظیم پشتیبان") +
              "</button>") +
          "</section>"
        );
      })
      .join("");
    const scope =
      files.find((file) => file.state !== "active")?.scope === "bank"
        ? "bank"
        : "school";
    return (
      '<h2 id="fileAccessTitle">بررسی پشتیبان خودکار</h2>' +
      '<p id="fileAccessDescription">' +
      (files.length > 1
        ? "اطلاعات مدرسه و بانک سؤال در دو فایل جدا ذخیره می‌شوند؛ هر فایل مجوز مستقل دارد."
        : "دسترسی فایل این بخش را تأیید کنید؛ در صورت نیاز، تنظیمات پشتیبان را باز کنید.") +
      "</p>" +
      '<div class="file-access-files" aria-busy="' +
      Boolean(busy || navigating) +
      '">' +
      rows +
      '</div><div class="file-access-footer"><button type="button" class="file-access-settings" data-ui-icon="none" data-file-access-action="settings" data-storage-control="settings" data-scope="' +
      scope +
      '"' +
      (navigating ? " disabled" : "") +
      ">تنظیم مسیر یا دریافت پشتیبان</button></div>" +
      '<p class="file-access-error" role="alert"' +
      (error ? "" : " hidden") +
      ">" +
      escape(error) +
      "</p>"
    );
  }
  function summaryHtml(options = {}) {
    const { name = "", savedAt, needsReview = false } = options;
    let state =
      options.supported === false
        ? "unsupported"
        : options.state ||
          (name ? (needsReview ? "paused" : "active") : "inactive");
    const labels = {
      inactive: "بدون اتصال",
      active: "متصل · ذخیرهٔ خودکار فعال",
      permission: "نیاز به تأیید مجوز",
      paused: "اتصال متوقف است",
      error: "خطا در ذخیره",
      busy: "در حال ذخیره",
      unsupported: "ذخیرهٔ خودکار پشتیبانی نمی‌شود",
    };
    const file = name
      ? '<bdi class="schools-file-name" dir="auto" title="' +
        escape(name) +
        '">' +
        escape(name) +
        "</bdi>"
      : "انتخاب نشده";
    let date;
    try {
      date = savedAt ? new Date(savedAt) : null;
    } catch {
      date = null;
    }
    const saved = date && Number.isFinite(date.getTime());
    if (state === "active" && (!name || !saved))
      state = name ? "paused" : "inactive";
    const time = fileTime(savedAt);
    const sizeKnown =
      name && Number.isSafeInteger(options.size) && options.size >= 0;
    return (
      '<div class="backup-connection" data-state="' +
      escape(state) +
      '"><span>وضعیت اتصال</span><strong>' +
      escape(labels[state] || labels.error) +
      '</strong></div><dl class="backup-file-details"><div class="backup-file-name-row"><dt>نام فایل</dt><dd>' +
      file +
      '</dd></div><div><dt>نوع فایل</dt><dd><bdi dir="ltr">JSON</bdi> · ' +
      "فایل پشتیبان مستقل" +
      "</dd></div><div><dt>آخرین ذخیرهٔ موفق</dt><dd>" +
      time +
      '</dd></div><div><dt>حجم فایل</dt><dd class="backup-file-size"' +
      (sizeKnown ? ' data-size-bytes="' + options.size + '"' : "") +
      ">" +
      (name ? escape(fileSize(options.size)) : "—") +
      '</dd></div><div class="backup-file-location-row"><dt>مسیر فایل</dt><dd>' +
      (name ? "مسیر کامل در مرورگر در دسترس نیست." : "فایل انتخاب نشده") +
      "</dd></div></dl>"
    );
  }
  function noticeHtml({ purpose = "", name = "", message = "" } = {}) {
    return (
      '<span class="single-file-message" role="status">' +
      '<strong class="backup-file-purpose">' +
      escape(purpose) +
      "</strong>" +
      (name
        ? '<bdi class="backup-notice-filename" dir="ltr">' +
          escape(name) +
          "</bdi>"
        : "") +
      '<span class="backup-file-detail">' +
      escape(message) +
      "</span></span>"
    );
  }
  function html(options = {}) {
    const {
      supported = true,
      open = false,
      noticeHidden = false,
      fallback = false,
      ids = {},
      aliases = {},
      actions = {},
      disabled = {},
      className = "",
    } = options;
    const action = (key, label, title) =>
      '<button type="button" class="' +
      classes(key === "choose" ? "" : "ghost", aliases[key]) +
      '" data-backup-file-action="' +
      key +
      '" title="' +
      escape(title) +
      '"' +
      attributes(actions[key]) +
      (!supported || disabled[key] ? " disabled" : "") +
      ">" +
      label +
      "</button>";
    const summary =
      '<div class="' +
      classes("backup-file-summary", aliases.summary) +
      '"' +
      idAttribute(ids.summary) +
      ">" +
      summaryHtml(options) +
      "</div>";
    return (
      '<details class="' +
      classes("backup-automatic", className) +
      '"' +
      (open ? " open" : "") +
      "><summary><span>ذخیره خودکار</span><small>اختیاری</small></summary>" +
      (supported
        ? "<p>اطلاعات فعلی برنامه در فایل انتخابی ذخیره می‌شود؛ برای بازکردن اطلاعات یک فایل، «بازیابی و ادامه کار» را بزنید.</p>" +
          summary +
          '<div class="' +
          classes(
            "single-file-notice backup-automatic-notice",
            aliases.status,
          ) +
          '"' +
          idAttribute(ids.status) +
          " data-backup-file-status" +
          (noticeHidden ? " hidden" : "") +
          ">" +
          noticeHtml(options) +
          '</div><div class="' +
          classes("backup-automatic-fallback", aliases.fallback) +
          '"' +
          idAttribute(ids.fallback) +
          (fallback ? "" : " hidden") +
          "><p>فایل خالی پشتیبان نیست؛ فعلاً «دریافت فایل» را بزنید.</p></div>"
        : '<p role="status"' +
          idAttribute(ids.status) +
          " data-backup-file-status" +
          ">ذخیرهٔ خودکار در این مرورگر در دسترس نیست؛ از «دریافت فایل» استفاده کنید.</p>" +
          summary) +
      '<div class="' +
      classes("row backup-automatic-actions", aliases.actions) +
      '">' +
      action(
        "choose",
        "انتخاب فایل برای ذخیره",
        "ذخیرهٔ اطلاعات فعلی برنامه در فایل و محل انتخابی",
      ) +
      action("save", "ذخیره اکنون", "ذخیره اکنون / اجازه مجدد") +
      action("stop", "قطع اتصال", "قطع اتصال") +
      '</div><p class="backup-automatic-help">«ذخیره اکنون» فایل را فوراً ذخیره و در صورت نیاز مجوز نوشتن را درخواست می‌کند. «قطع اتصال» ذخیرهٔ خودکار را متوقف می‌کند؛ فایل حذف نمی‌شود.</p></details>'
    );
  }
  root.EduBackupAutomaticView = Object.freeze({
    html,
    summaryHtml,
    noticeHtml,
    compactHtml,
    accessHtml,
  });
})(globalThis);
