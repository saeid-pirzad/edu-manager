function renderReports() {
  const tab = normalizeReportTab(state.reportTab);
  state.reportTab = tab;
  const periodic = ["daily", "weekly", "monthly", "annual"].includes(tab);
  const other = ["monthly", "annual"].includes(tab);
  const activeTab = other ? "monthly" : tab;
  const periodicContent = periodic ? EduPeriodicReports.render(tab) : "";
  let h =
    headerHtml() +
    '<header class="workspace-page-heading report-page-heading no-print"><h2>' +
    EduIcons.html("report") +
    "گزارش‌ها</h2></header>";
  h +=
    '<nav class="tabs report-navigation no-print" aria-label="نوع گزارش">' +
    [
      ["teaching", "دبیر", "book"],
      ["karnameh", "دانش‌آموز", "grades"],
      ["class-karnameh", "کارنامه", "report"],
      ["daily", "روزانه", "calendar"],
      ["weekly", "هفتگی", "calendar-week"],
      ["monthly", "سایر", "calendar-month"],
    ]
      .map(
        ([key, label, icon]) =>
          `<button type="button" ${activeTab === key ? 'aria-current="page" ' : ""}class="${activeTab === key ? "active" : ""}" data-legacy-click="reports-navigation:0" data-legacy-click-arg2="${esc(key)}">` +
          '<span class="report-tab-icon" aria-hidden="true">' +
          EduIcons.html(icon) +
          '</span><span class="report-tab-label">' +
          label +
          "</span></button>",
      )
      .join("") +
    "</nav>";
  if (other)
    h +=
      '<nav class="tabs report-subnavigation no-print" aria-label="سایر گزارش‌ها">' +
      [
        ["monthly", "ماهانه"],
        ["annual", "سالانه"],
      ]
        .map(
          ([key, label]) =>
            `<button type="button" class="${tab === key ? "active" : ""}" aria-pressed="${tab === key}" data-legacy-click="reports-navigation:0" data-legacy-click-arg2="${key}">${label}</button>`,
        )
        .join("") +
      "</nav>";
  if (tab === "teaching") h += EduV24.renderTeachingReportTabHtml();
  else if (periodic) h += periodicContent;
  else h += renderKarnamehTabHtml({ classReport: tab === "class-karnameh" });
  return h;
}
