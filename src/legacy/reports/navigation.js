function renderReports() {
  const tab = normalizeReportTab(state.reportTab);
  state.reportTab = tab;
  const periodic = ["daily", "weekly", "monthly", "annual"].includes(tab);
  const periodicContent = periodic ? EduPeriodicReports.render(tab) : "";
  let h =
    headerHtml() +
    '<header class="report-page-heading"><h2>گزارش‌ها و کارنامه‌ها</h2></header>';
  h +=
    '<nav class="tabs report-navigation no-print" aria-label="نوع گزارش">' +
    [
      ["teaching", "دبیر", "book"],
      ["karnameh", "کارنامه", "grades"],
      ["daily", "روزانه", "calendar"],
      ["weekly", "هفتگی", "calendar-week"],
      ["monthly", "ماهانه", "calendar-month"],
      ["annual", "سالانه", "report"],
    ]
      .map(
        ([key, label, icon]) =>
          `<button type="button" ${tab === key ? 'aria-current="page" ' : ""}class="${tab === key ? "active" : ""}" data-legacy-click="reports-navigation:0" data-legacy-click-arg2="${esc(key)}">` +
          '<span class="report-tab-icon" aria-hidden="true">' +
          EduIcons.html(icon) +
          '</span><span class="report-tab-label">' +
          label +
          "</span></button>",
      )
      .join("") +
    "</nav>";
  if (tab === "teaching") h += EduV24.renderTeachingReportTabHtml();
  else if (periodic) h += periodicContent;
  else h += renderKarnamehTabHtml();
  return h;
}
