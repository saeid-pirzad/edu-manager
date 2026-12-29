function attendanceReminderNumber(value) {
  return Number.isFinite(Number(value))
    ? Number(value).toLocaleString("fa-IR")
    : "۰";
}

function attendanceReminderDate(item) {
  return (
    esc(faDate(item.date)) +
    " · زنگ " +
    attendanceReminderNumber(Number(item.period) + 1)
  );
}

function attendanceReminderItems(model) {
  return [...(model?.items || [])].sort(
    (a, b) =>
      String(b.date).localeCompare(String(a.date)) ||
      Number(b.period) - Number(a.period),
  );
}

function attendanceReminderStatus(item) {
  if (item.kind === "empty") return "ثبت شروع نشده";
  if (item.kind === "incomplete")
    return "ناقص · " + attendanceReminderNumber(item.unknown) + " نفر";
  return item.kind === "conflict" ? "نیازمند بررسی" : "ثبت نشده";
}

function attendanceReminderRowHtml(item) {
  const tone = ["missing", "empty", "incomplete", "conflict"].includes(
    item.kind,
  )
    ? item.kind
    : "missing";
  return (
    '<li class="attendance-reminder-item is-' +
    tone +
    (tone === "empty" ? " is-missing" : "") +
    '"><button type="button" class="attendance-reminder-open" id="attendanceReminder-' +
    esc(encodeURIComponent(item.key)) +
    '" data-ui-icon="none" data-workspace-action="attendance-reminder-open" data-key="' +
    esc(item.key) +
    '"><span class="attendance-reminder-identity"><strong>' +
    esc(item.className || "کلاس") +
    '</strong><span class="attendance-reminder-lesson">' +
    esc(item.lessonName || "درس") +
    '</span></span><span class="attendance-reminder-status">' +
    attendanceReminderStatus(item) +
    '</span><span class="attendance-reminder-meta"><span class="attendance-reminder-date">' +
    attendanceReminderDate(item) +
    '</span><span class="attendance-reminder-school">' +
    esc(item.schoolName || "") +
    "</span></span></button></li>"
  );
}

function attendanceReminderRangeHtml(model) {
  return model?.start && model?.end
    ? '<p class="attendance-reminder-range"><span class="attendance-reminder-range-dates"><span>بازهٔ بررسی</span><bdi>' +
        esc(faDate(model.start)) +
        "</bdi> تا <bdi>" +
        esc(faDate(model.end)) +
        '</bdi></span><span class="attendance-reminder-range-note">موارد نیازمند تعیین وضعیت بر اساس برنامهٔ هفتگی فعلی</span></p>'
    : '<p class="attendance-reminder-range"><span class="attendance-reminder-range-note">پیگیری زنگ‌های گذشته بر اساس برنامهٔ هفتگی فعلی</span></p>';
}

function attendanceReminderBellHtml() {
  return (
    '<button type="button" id="attendanceReminderBell" class="attendance-reminder-bell" data-ui-icon="none" data-workspace-action="attendance-reminders-open" data-state="loading" data-pending="false" aria-label="پیگیری حضور‌وغیاب؛ در حال بررسی جلسات" title="پیگیری حضور‌وغیاب؛ در حال بررسی جلسات"><span class="attendance-reminder-bell-icon" aria-hidden="true">' +
    EduIcons.html("bell") +
    '</span><bdi class="attendance-reminder-bell-count" dir="ltr" aria-hidden="true">…</bdi></button>'
  );
}

function paintAttendanceReminderBell(button, { model, error = false } = {}) {
  const count = model?.items?.length || 0,
    label = error
      ? "پیگیری حضور‌وغیاب؛ بررسی کامل نشد، برای بررسی دوباره باز کنید"
      : "پیگیری حضور‌وغیاب؛ " +
        (count
          ? attendanceReminderNumber(count) + " جلسه نیازمند رسیدگی"
          : "موردی برای رسیدگی نیست");
  button.dataset.state = error ? "error" : "ready";
  button.dataset.pending = String(!error && count > 0);
  button.setAttribute("aria-label", label);
  button.title = label;
  button.querySelector(".attendance-reminder-bell-count").textContent = error
    ? "!"
    : count > 99
      ? "۹۹+"
      : attendanceReminderNumber(count);
}

function renderAttendanceReminders(model, { tab = "pending", page = 0 } = {}) {
  const history = tab === "not-held",
    items = attendanceReminderItems(model),
    notHeld = [...(model?.notHeld || [])].sort(compareNotHeldReminders),
    pagination = attendanceReminderPage(history ? notHeld : items, page),
    tabButton = (value, label, count) =>
      '<button type="button" data-ui-icon="none" data-workspace-action="attendance-reminders-tab" data-attendance-followup-tab="' +
      value +
      '" aria-pressed="' +
      String(tab === value) +
      '" aria-controls="attendanceFollowupPanel"><span>' +
      label +
      "</span><bdi>" +
      attendanceReminderNumber(count) +
      "</bdi></button>";
  return (
    '<div class="attendance-followup-content"><div class="attendance-followup-tabs" role="group" aria-label="وضعیت جلسات">' +
    tabButton("pending", "نیازمند رسیدگی", items.length) +
    tabButton("not-held", "برگزارنشده‌ها", notHeld.length) +
    "</div>" +
    attendanceReminderRangeHtml(model) +
    '<section id="attendanceFollowupPanel" class="attendance-followup-panel attendance-reminders" aria-label="' +
    (history ? "جلسات برگزارنشده" : "جلسات نیازمند رسیدگی") +
    '">' +
    (pagination.total
      ? history
        ? attendanceReminderHistoryGroupsHtml(pagination.rows, {
            compact: true,
          })
        : '<ul class="attendance-reminder-items">' +
          pagination.rows.map(attendanceReminderRowHtml).join("") +
          "</ul>"
      : '<p class="attendance-followup-empty">' +
        (history
          ? "جلسهٔ برگزارنشده‌ای ثبت نشده است."
          : "همهٔ موارد بررسی شده‌اند؛ جلسه‌ای برای رسیدگی باقی نمانده است.") +
        "</p>") +
    "</section>" +
    attendanceReminderPaginationHtml(pagination) +
    "</div>"
  );
}
function attendanceReminderPage(rows, requestedPage) {
  const size = 10,
    pages = Math.max(1, Math.ceil(rows.length / size)),
    page = Number.isInteger(requestedPage)
      ? Math.max(0, Math.min(requestedPage, pages - 1))
      : 0,
    offset = page * size;
  return {
    rows: rows.slice(offset, offset + size),
    page,
    pages,
    offset,
    total: rows.length,
  };
}

function attendanceReminderPaginationHtml(pagination) {
  if (!pagination.total) return "";
  const { page, pages, offset, rows, total } = pagination;
  return (
    '<div class="attendance-reminder-pagination"><p>موارد ' +
    attendanceReminderNumber(offset + 1) +
    " تا " +
    attendanceReminderNumber(offset + rows.length) +
    " از " +
    attendanceReminderNumber(total) +
    "</p>" +
    (pages > 1
      ? '<nav aria-label="صفحه‌های پیگیری حضور‌وغیاب"><button type="button" class="ghost" data-workspace-action="attendance-reminders-page" data-page="' +
        Math.max(0, page - 1) +
        '"' +
        (page === 0 ? " disabled" : "") +
        ">قبلی</button><span>صفحهٔ " +
        attendanceReminderNumber(page + 1) +
        " از " +
        attendanceReminderNumber(pages) +
        '</span><button type="button" class="ghost" data-workspace-action="attendance-reminders-page" data-page="' +
        Math.min(pages - 1, page + 1) +
        '"' +
        (page === pages - 1 ? " disabled" : "") +
        ">بعدی</button></nav>"
      : "") +
    "</div>"
  );
}

function attendanceReminderListHtml(model, page = 0) {
  const items = attendanceReminderItems(model),
    pagination = attendanceReminderPage(items, page);
  return (
    '<div class="attendance-reminder-list-dialog"><p class="attendance-reminder-intro">زنگ موردنظر را برای ثبت یا تکمیل حضور‌وغیاب انتخاب کنید.</p>' +
    attendanceReminderRangeHtml(model) +
    (items.length
      ? '<ul class="attendance-reminder-items attendance-reminder-scroll">' +
        pagination.rows.map(attendanceReminderRowHtml).join("") +
        "</ul>"
      : '<p class="attendance-reminders-empty">موردی برای پیگیری باقی نمانده است.</p>') +
    attendanceReminderPaginationHtml(pagination) +
    '<div class="attendance-reminder-dialog-actions"><button type="button" class="ghost" data-workspace-action="close">بستن</button></div></div>'
  );
}

function attendanceReminderDialogHtml(item) {
  const key = esc(item.key),
    missing = item.kind === "missing",
    empty = item.kind === "empty",
    canMarkNotHeld = missing || empty,
    foreignEmpty = empty && item.sourcePeriodId !== workspace?.id,
    conflict = item.kind === "conflict";
  const recordAttributes =
    ' data-key="' +
    key +
    '"' +
    (item.sessionId ? ' data-session="' + esc(item.sessionId) + '"' : "") +
    (item.sourcePeriodId
      ? ' data-workspace="' + esc(item.sourcePeriodId) + '"'
      : "");
  return (
    '<div class="attendance-reminder-dialog is-' +
    (conflict
      ? "conflict"
      : empty
        ? "empty is-missing"
        : missing
          ? "missing"
          : "incomplete") +
    '"><section class="attendance-reminder-summary"><div class="attendance-reminder-summary-meta"><span class="attendance-reminder-date">' +
    attendanceReminderDate(item) +
    '</span><span class="attendance-reminder-status">' +
    attendanceReminderStatus(item) +
    '</span></div><div class="attendance-reminder-session-identity"><h4><span class="attendance-reminder-field-label">کلاس</span><span>' +
    esc(item.className || "کلاس") +
    '</span></h4><p><span class="attendance-reminder-field-label">درس</span><span>' +
    esc(item.lessonName || "درس") +
    '</span></p><small><span class="attendance-reminder-field-label">مدرسه</span><span>' +
    esc(item.schoolName || "") +
    '</span></small></div></section><p class="attendance-reminder-explanation' +
    (conflict ? " is-conflict" : "") +
    '">' +
    (missing
      ? "برنامهٔ هفتگی برای این زنگ کلاس دارد، اما جلسه‌ای ثبت نشده است. برگزاری کلاس یا علت برگزارنشدن آن را مشخص کنید."
      : empty
        ? "جلسه فقط باز شده و هیچ حضور، نمره یا فعالیتی ثبت نشده است. اگر کلاس برگزار نشده، می‌توانید وضعیت آن را با تأیید خود مشخص کنید."
        : conflict
          ? "برای این تاریخ و زنگ، بیش از یک جلسه ثبت شده است. جلسه‌های ثبت‌شده را جداگانه بررسی کنید."
          : "حضور‌وغیاب " +
            attendanceReminderNumber(item.unknown) +
            " نفر از " +
            attendanceReminderNumber(item.total) +
            " نفر هنوز مشخص نشده است. اطلاعات قبلی جلسه حفظ می‌شود؛ فقط موارد تعیین‌نشده را تکمیل کنید.") +
    '</p><div class="attendance-reminder-choices">' +
    (conflict
      ? '<div class="attendance-reminder-conflict-sessions">' +
        (item.sessions || [])
          .map(
            (session, index) =>
              '<button type="button" class="ghost" data-ui-icon="none" data-workspace-action="attendance-reminder-record" data-key="' +
              key +
              '" data-session="' +
              esc(session.sessionId) +
              '" data-workspace="' +
              esc(session.sourcePeriodId) +
              '">' +
              "بررسی جلسهٔ " +
              attendanceReminderNumber(index + 1) +
              "</button>",
          )
          .join("") +
        "</div>"
      : '<section class="attendance-reminder-choice is-record"><h5>' +
        (canMarkNotHeld ? "جلسه برگزار شده" : "تکمیل اطلاعات جلسه") +
        "</h5><p>" +
        (missing
          ? item.supplemental
            ? "ابتدا درس تدریس‌شده در این زنگ مکمل را انتخاب کنید؛ حضور و فعالیت برای همان درس ثبت می‌شود."
            : "حضور‌وغیاب این زنگ را ثبت کنید."
          : "جلسه ابتدا در حالت مشاهده باز می‌شود؛ برای تغییر، ویرایش را فعال کنید.") +
        '</p><div class="attendance-reminder-primary-action"><button type="button" data-ui-icon="none" data-workspace-action="attendance-reminder-record"' +
        recordAttributes +
        (missing ? ' data-mutating="1"' : "") +
        ">" +
        (missing
          ? item.supplemental
            ? "انتخاب درس و ثبت جلسه"
            : "ثبت حضور‌وغیاب این زنگ"
          : "تکمیل حضور‌وغیاب جلسه") +
        "</button></div></section>") +
    (canMarkNotHeld
      ? '<section class="attendance-reminder-choice attendance-reminder-not-held"><h5>جلسه برگزار نشده</h5><p>' +
        (empty
          ? "با تأیید شما، فقط همین رکورد خالی با نشان «برگزار نشده» جایگزین می‌شود. این انتخاب، غیبت هنرجویان را ثبت نمی‌کند."
          : "این زنگ از پیگیری خارج می‌شود. این انتخاب، غیبت هنرجویان را ثبت نمی‌کند.") +
        "</p>" +
        (foreignEmpty ? "" : attendanceCancellationFieldsHtml()) +
        '<button type="button" class="ghost" data-ui-icon="none"' +
        (foreignEmpty ? "" : ' data-mutating="1"') +
        ' data-workspace-action="attendance-reminder-not-held"' +
        (empty ? recordAttributes : ' data-key="' + key + '"') +
        ">" +
        (foreignEmpty
          ? "باز کردن برای تعیین وضعیت"
          : "ثبت علت و خروج از پیگیری") +
        "</button></section>"
      : "") +
    '</div><p id="operationError" role="alert"></p><div class="attendance-reminder-dialog-actions"><button type="button" class="ghost" data-workspace-action="close">بستن</button></div></div>'
  );
}

function attendanceCancellationFieldsHtml(marker = {}) {
  return (
    '<div class="attendance-cancellation-fields"><label><span>علت برگزارنشدن کلاس</span><select id="attendanceCancellationReason" data-mutating="1" required><option value="">علت را انتخاب کنید</option>' +
    Object.entries(EduAttendanceReminders.reasons)
      .map(
        ([value, label]) =>
          '<option value="' +
          esc(value) +
          '"' +
          (marker.reason === value ? " selected" : "") +
          ">" +
          esc(label) +
          "</option>",
      )
      .join("") +
    '</select></label><label><span>شرح علت <small>برای «علت خاص» الزامی است</small></span><textarea id="attendanceCancellationDetail" data-mutating="1" rows="2" maxlength="500"' +
    (marker.reason === "other" ? ' required aria-required="true"' : "") +
    ' placeholder="مثلاً امتحانات نوبت اول یا علت تعطیلی">' +
    esc(marker.reasonDetail || "") +
    "</textarea></label></div>"
  );
}

function attendanceCancellationReasonDialogHtml(marker) {
  return (
    '<div class="attendance-reminder-dialog attendance-cancellation-editor"><section class="attendance-reminder-summary"><h4>' +
    esc(marker.className || "کلاس") +
    " · " +
    esc(marker.lessonName || "درس") +
    "</h4><p>" +
    attendanceReminderDate(marker) +
    "</p><small>" +
    esc(marker.schoolName || "") +
    '</small></section><p class="attendance-reminder-explanation">علت این ثبت را اصلاح کنید؛ وضعیت برگزارنشدن و اطلاعات جلسات حفظ می‌شوند.</p>' +
    attendanceCancellationFieldsHtml(marker) +
    '<p id="operationError" role="alert"></p><div class="attendance-reminder-dialog-actions"><button type="button" data-mutating="1" data-workspace-action="attendance-reminder-reason-save">ذخیرهٔ علت</button><button type="button" class="ghost" data-workspace-action="close">بستن</button></div></div>'
  );
}

function compareNotHeldReminders(a, b) {
  const dateOrder = String(b.date).localeCompare(String(a.date)),
    bellOrder = Number(a.period) - Number(b.period);
  if (dateOrder || bellOrder) return dateOrder || bellOrder;
  const fields = [
    [a.schoolName, b.schoolName],
    [a.className, b.className],
    [a.lessonName, b.lessonName],
    [a.sourcePeriodId || a.workspace, b.sourcePeriodId || b.workspace],
    [a.id || a.key, b.id || b.key],
  ];
  for (const [left, right] of fields) {
    const order = String(left || "").localeCompare(String(right || ""), "fa", {
      numeric: true,
    });
    if (order) return order;
  }
  // Natural collation can equate distinct IDs such as item-1 and item-01.
  // Keep equal-looking entries stable regardless of their input order.
  for (const [left, right] of fields) {
    const l = String(left || ""),
      r = String(right || "");
    if (l !== r) return l < r ? -1 : 1;
  }
  return 0;
}

function attendanceReminderHistoryRowHtml(marker, { compact = false } = {}) {
  const source = marker.sourcePeriodId || marker.workspace || "",
    current = source === workspace?.id,
    reason = Object.hasOwn(EduAttendanceReminders.reasons, marker.reason)
      ? marker.reason
      : "unspecified",
    reasonHtml =
      '<span class="attendance-cancellation-reason" data-reason="' +
      esc(reason) +
      '">' +
      esc(
        reason === "unspecified"
          ? "علت ثبت نشده"
          : EduAttendanceReminders.reasons[reason],
      ) +
      "</span>" +
      (marker.reasonDetail
        ? '<p class="attendance-cancellation-detail" dir="auto">' +
          esc(marker.reasonDetail) +
          "</p>"
        : ""),
    context =
      esc(marker.className || "کلاس") + " · " + esc(marker.lessonName || "درس"),
    editAttributes = compact
      ? ' data-ui-icon="none" aria-label="اصلاح علت برگزارنشدن؛ ' +
        context +
        '"'
      : "",
    restoreAttributes = compact
      ? ' data-ui-icon="none" aria-label="' +
        (current
          ? "بازگرداندن جلسه به پیگیری؛ "
          : "باز کردن جلسه برای اصلاح؛ ") +
        context +
        '"'
      : "",
    restoreLabel = current
      ? compact
        ? "بازگرداندن"
        : "بازگرداندن یادآور"
      : compact
        ? "بررسی جلسه"
        : "باز کردن برای اصلاح";
  return (
    '<li class="attendance-reminder-history-item"><div class="attendance-reminder-history-details"><div class="attendance-reminder-history-meta"><span class="attendance-reminder-date">زنگ ' +
    attendanceReminderNumber(Number(marker.period) + 1) +
    '</span><span class="attendance-reminder-history-tag' +
    (marker.closed ? " is-closed" : "") +
    '">' +
    (marker.closed ? "نوبت بسته" : "برگزار نشده") +
    '</span></div><div class="attendance-reminder-history-identity"><strong>' +
    esc(marker.className || "کلاس") +
    '</strong><span class="attendance-reminder-lesson">' +
    esc(marker.lessonName || "درس") +
    '</span></div><span class="attendance-reminder-school">' +
    esc(marker.schoolName || "") +
    "</span>" +
    (compact
      ? '<div class="attendance-reminder-history-reason" aria-label="علت برگزارنشدن">' +
        reasonHtml +
        "</div>"
      : reasonHtml) +
    '</div><div class="attendance-reminder-history-actions">' +
    (current && !marker.closed
      ? '<button type="button" class="ghost attendance-reminder-reason-edit"' +
        editAttributes +
        ' data-mutating="1" data-workspace-action="attendance-reminder-reason-edit" data-key="' +
        esc(marker.id || marker.key) +
        '" data-workspace="' +
        esc(source) +
        '">' +
        EduIcons.html("edit") +
        "<span>اصلاح علت</span></button>"
      : "") +
    '<button type="button" class="ghost attendance-reminder-history-restore"' +
    restoreAttributes +
    (current ? ' data-mutating="1"' : "") +
    ' data-workspace-action="attendance-reminder-restore" data-key="' +
    esc(marker.id || marker.key) +
    '" data-workspace="' +
    esc(source) +
    '">' +
    EduIcons.html("undo") +
    (compact ? "<span>" + restoreLabel + "</span>" : restoreLabel) +
    "</button></div></li>"
  );
}
function attendanceReminderHistoryGroupsHtml(rows, { compact = false } = {}) {
  const dates = new Map();
  for (const row of rows) {
    if (!dates.has(row.date)) dates.set(row.date, []);
    dates.get(row.date).push(row);
  }
  return (
    '<div class="attendance-reminder-history-groups attendance-reminder-scroll">' +
    [...dates]
      .map(
        ([date, sessions]) =>
          '<section class="attendance-reminder-history-day" data-date="' +
          esc(date) +
          '" aria-label="جلسات برگزارنشدهٔ ' +
          esc(faDate(date)) +
          '"><h4 class="attendance-reminder-history-day-title"><time dir="ltr" datetime="' +
          esc(date) +
          '">' +
          esc(faDate(date)) +
          '</time></h4><ul class="attendance-reminder-items">' +
          sessions
            .map((marker) =>
              attendanceReminderHistoryRowHtml(marker, { compact }),
            )
            .join("") +
          "</ul></section>",
      )
      .join("") +
    "</div>"
  );
}

function renderNotHeldRemindersHtml(markers, page = 0) {
  const rows = [...(markers || [])].sort(compareNotHeldReminders);
  const pagination = attendanceReminderPage(rows, page);
  return (
    '<div class="attendance-reminder-history"><div class="attendance-reminder-history-heading"><span class="attendance-reminder-history-symbol" aria-hidden="true">' +
    EduIcons.html("calendar") +
    '</span><div><p class="attendance-reminder-intro">ثبت‌های برگزارنشدن جلسه</p><small>علت را اصلاح کنید یا با بازگرداندن، وضعیت جلسه را دوباره بررسی کنید.</small></div><span class="attendance-reminder-history-count"><bdi>' +
    attendanceReminderNumber(rows.length) +
    "</bdi><small>جلسه</small></span></div>" +
    (rows.length
      ? attendanceReminderHistoryGroupsHtml(pagination.rows)
      : '<section class="attendance-reminders-empty attendance-reminder-history-empty"><strong>فهرست خالی است</strong><p>زنگ برگزارنشده‌ای ثبت نشده است.</p></section>') +
    (pagination.pages > 1 ? attendanceReminderPaginationHtml(pagination) : "") +
    '<p id="operationError" role="alert"></p><div class="attendance-reminder-dialog-actions"><button type="button" class="ghost" data-workspace-action="close">بستن</button></div></div>'
  );
}
