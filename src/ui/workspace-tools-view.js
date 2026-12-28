(function (root) {
  "use strict";

  // Presentation only; the workspace supplies escaping and trusted icon markup.
  function html({ escapeHtml: esc, iconHtml }) {
    const button = (action, icon, title, extra = "", description = "") =>
      '<button type="button" class="ghost workspace-tool-button ' +
      extra +
      '" data-workspace-action="' +
      action +
      '"><span class="workspace-tool-icon" aria-hidden="true">' +
      iconHtml(icon) +
      '</span><span class="workspace-tool-copy"><span>' +
      esc(title) +
      "</span>" +
      (description
        ? '<span class="workspace-tool-description">' +
          esc(description) +
          "</span>"
        : "") +
      "</span></button>";
    return (
      '<details class="workspace-tools"><summary id="workspaceToolsToggle"><span class="workspace-tools-symbol" aria-hidden="true">' +
      iconHtml("settings") +
      '</span><span>ابزارها</span><span class="workspace-tools-chevron" aria-hidden="true"></span></summary><div class="workspace-tool-actions"><div class="workspace-tool-group">' +
      button(
        "periods",
        "calendar",
        "سال تحصیلی",
        "",
        "سال فعال، چهار مرحلهٔ ارزشیابی و کارنامه‌های نهایی",
      ) +
      button(
        "undo",
        "undo",
        "برگرداندن آخرین تغییر",
        "",
        "فقط آخرین تغییر ثبت‌شده در همین سال تحصیلی",
      ) +
      '<button type="button" class="ghost workspace-tool-button" data-header-action="settings"><span class="workspace-tool-icon" aria-hidden="true">' +
      iconHtml("settings") +
      '</span><span class="workspace-tool-copy"><span>تنظیمات برنامه</span><span class="workspace-tool-description">ظاهر و رمز ورود</span></span></button>' +
      "</div></div></details>"
    );
  }

  root.EduWorkspaceToolsView = Object.freeze({ html });
})(globalThis);
