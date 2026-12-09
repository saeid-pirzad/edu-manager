let filterWorkspace = "";
function selectScope(schoolId = "", classId = "") {
  let school = schoolId ? db.schools.find((s) => s.id === schoolId) : null;
  if (schoolId && !school)
    throw Error("مدرسه این گزارش دیگر وجود ندارد؛ فهرست را تازه کنید.");
  if (classId) {
    school =
      school || db.schools.find((s) => s.classes.some((c) => c.id === classId));
    if (!school?.classes.some((c) => c.id === classId))
      throw Error("کلاس انتخاب‌شده متعلق به این مدرسه نیست.");
  }
  school =
    school ||
    db.schools.find((s) => s.id === filters.schoolId) ||
    db.schools[0];
  Object.assign(filters, {
    schoolId: school?.id || "",
    classId,
    studentId: "",
    audience: "management",
    date: localToday(),
    startDate: "",
    endDate: "",
  });
  filterWorkspace = noteYearScopeId();
  last = null;
}
function initialize(mode) {
  if (filters.audience !== "management" || filters.studentId) {
    filters.audience = "management";
    filters.studentId = "";
    last = null;
  }
  filters.mode = mode;
  const workspaceId = noteYearScopeId();
  if (filterWorkspace && filterWorkspace !== workspaceId) {
    Object.assign(filters, {
      schoolId: "",
      classId: "",
      studentId: "",
      audience: "management",
      date: localToday(),
      startDate: "",
      endDate: "",
      annualFirstId: "",
      annualSecondId: "",
    });
    annualPeriodList = [];
    last = null;
  }
  filterWorkspace = workspaceId;
  if (mode === "weekly" && (!filters.startDate || !filters.endDate)) {
    const dates = range("weekly", filters.date);
    filters.startDate = dates.start;
    filters.endDate = dates.end;
  }
  if (!db.schools.some((s) => s.id === filters.schoolId)) {
    filters.schoolId = db.schools[0]?.id || "";
    filters.classId = "";
    filters.studentId = "";
  }
  const school = db.schools.find((s) => s.id === filters.schoolId);
  if (
    filters.classId &&
    !school?.classes.some((c) => c.id === filters.classId)
  ) {
    filters.classId = "";
    filters.studentId = "";
  }
}
let annualPeriodList = [],
  annualLoadingFor = "",
  annualSourceState = null;
function annualPeriodOptions(field) {
  const kind = field === "annualFirstId" ? "first" : "second";
  return annualPeriodList.filter((row) => row.termKind === kind);
}
function annualSourceSummary() {
  return annualSourceState?.scope === noteYearScopeId()
    ? annualSourceState
    : { text: "در حال بررسی سال تحصیلی", tone: "neutral" };
}
function refreshAnnualSourceStatus() {
  const status = document.getElementById("annualSourceStatus");
  if (!status) return;
  const summary = annualSourceSummary();
  status.textContent = summary.text;
  status.dataset.tone = summary.tone;
}
function loadAnnualPeriodChoices() {
  const expected = noteYearScopeId();
  if (annualLoadingFor === expected) return;
  annualLoadingFor = expected;
  return root.EduV24.listAnnualReportPeriods()
    .then((rows) => {
      if (noteYearScopeId() !== expected || filters.mode !== "annual") return;
      annualPeriodList = rows;
      if (rows.length === 1 && rows[0].scope === "academic-year") {
        annualSourceState = {
          scope: expected,
          text: "تمام سال تحصیلی",
          tone: "info",
        };
        refreshAnnualSourceStatus();
        return;
      }
      const first = annualPeriodOptions("annualFirstId"),
        second = annualPeriodOptions("annualSecondId"),
        duplicate = first.length > 1 || second.length > 1;
      annualSourceState = {
        scope: expected,
        text: duplicate
          ? "ثبت تکراری ترم؛ نیازمند بررسی"
          : !first.length
            ? "ترم اول در دسترس نیست"
            : !second.length
              ? "ترم دوم هنوز شروع نشده"
              : "کل سال تحصیلی",
        tone: duplicate || !first.length ? "warning" : "info",
      };
      refreshAnnualSourceStatus();
    })
    .catch((e) => {
      if (noteYearScopeId() === expected && filters.mode === "annual") {
        annualSourceState = {
          scope: expected,
          text: "وضعیت سال تحصیلی خوانده نشد",
          tone: "warning",
        };
        refreshAnnualSourceStatus();
      }
      error(e);
    })
    .finally(() => {
      if (annualLoadingFor === expected) annualLoadingFor = "";
    });
}
