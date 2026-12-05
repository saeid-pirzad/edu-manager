EduLegacyEvents.register("reports-navigation:0", function (event) {
  return setReportTab(this.getAttribute("data-legacy-click-arg2"));
});
