let academicYearCreationBusy = false;
async function showAcademicYearManager({ notice = "" } = {}) {
  assertWorkspaceReadable();
  const ensureCurrent = preserveAsyncTarget();
  await flushDrafts({ strict: true });
  await writer.catch(() => {});
  ensureCurrent();
  const context = captureWorkspaceContext(),
    rows = await allFrom("catalog"),
    reports = await allFrom("reports");
  assertWorkspaceContext(context);
  const years = [...rows].sort((a, b) => b.year.localeCompare(a.year));
  const next =
      Math.max(...years.map((row) => Number(row.year.slice(0, 4)))) + 1,
    suggested = next + "-" + (next + 1);
  showModal(
    "سال‌های تحصیلی",
    '<div class="period-hub academic-year-hub"><div class="academic-year-current"><span class="academic-year-symbol" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="4" y="5" width="16" height="16" rx="3"/><path d="M8 3v4m8-4v4M4 11h16m-12 4h3m2 0h3m-8 3h3"/></svg></span><div><span>سال انتخاب‌شده</span><h4><bdi>' +
      esc(workspace.year) +
      '</bdi></h4></div><span class="academic-year-status" data-closed="' +
      workspace.closed +
      '">' +
      (workspace.closed ? "فقط مشاهده" : "آمادهٔ ثبت") +
      "</span><p>جلسات، نمرات و گزارش‌های هر سال، مستقل نگهداری می‌شوند.</p></div>" +
      (notice
        ? '<p class="academic-year-notice" role="status">' +
          esc(notice) +
          "</p>"
        : "") +
      '<section class="academic-year-list"><h4>سال‌های ثبت‌شده <span class="academic-year-count">' +
      years.length.toLocaleString("fa-IR") +
      "</span></h4><ul>" +
      years
        .map(
          (row) =>
            '<li data-selected="' +
            (row.id === workspace.id) +
            '"><div class="academic-year-identity"><strong><bdi>' +
            esc(row.year) +
            '</bdi></strong><span class="academic-year-status" data-closed="' +
            row.closed +
            '">' +
            (row.closed ? "بسته · فقط مشاهده" : "باز برای ثبت") +
            '</span></div><div class="academic-year-actions"><button class="ghost" data-workspace-action="switch-period" data-key="' +
            esc(row.id) +
            '"' +
            (row.id === workspace.id ? ' disabled aria-current="true"' : "") +
            ">" +
            (row.id === workspace.id ? "سال انتخاب‌شده" : "ورود به سال") +
            "</button>" +
            (years.length > 1
              ? '<button class="danger ghost" data-workspace-action="delete-period" data-key="' +
                esc(row.id) +
                '">حذف سال</button>'
              : "") +
            "</div></li>",
        )
        .join("") +
      "</ul></section>" +
      '<section class="period-management academic-year-lock"><div><h4>وضعیت سال جاری</h4><p>بستن سال، ثبت‌ها را قفل و کارنامهٔ ثابت ایجاد می‌کند. بازگشایی، کارنامهٔ قبلی را تغییر نمی‌دهد.</p></div><button class="ghost" data-workspace-action="' +
      (workspace.closed ? "reopen-period" : "finalize-period") +
      '">' +
      (workspace.closed ? "بازگشایی سال" : "بستن سال و ثبت کارنامه") +
      "</button></section>" +
      '<details class="period-list academic-records"><summary><span class="academic-records-icon" aria-hidden="true">＋</span><span class="academic-records-copy"><strong>ساخت سال تحصیلی جدید</strong><span>شروع تازه، با امکان انتقال فهرست‌ها</span></span><span class="academic-records-chevron" aria-hidden="true">⌄</span></summary><form id="academicYearCreate" class="record-editor academic-records-body"><label class="course-field">سال تحصیلی<input id="academicYearValue" dir="ltr" value="' +
      esc(suggested) +
      '" required autocomplete="off"></label><label class="checkbox"><input type="checkbox" id="academicYearCopy" checked>انتقال فهرست مدارس، کلاس‌ها، هنرجویان، درس‌ها و برنامهٔ هفتگی</label><p class="muted">نمرات، جلسات و یادداشت‌ها منتقل نمی‌شوند؛ قواعد دروس در سال جدید نیاز به تأیید دارند.</p><p id="academicYearError" role="alert"></p><button type="submit">ساخت سال جدید</button></form></details>' +
      '<section class="period-reports"><h4>کارنامه‌های ثابت این سال</h4>' +
      (reports.some((report) => report.workspace === workspace.id)
        ? reports
            .filter((report) => report.workspace === workspace.id)
            .map(
              (report) =>
                '<div class="row period-report-row"><span>' +
                esc(new Date(report.at).toLocaleString("fa-IR")) +
                '</span><button class="ghost" data-workspace-action="frozen-report" data-key="' +
                esc(report.id) +
                '">مشاهده / چاپ</button></div>',
            )
            .join("")
        : '<p class="academic-year-empty">هنوز کارنامهٔ ثابتی برای این سال ثبت نشده است.</p>') +
      '</section><p id="operationError" role="alert"></p></div>',
  );
  document
    .getElementById("academicYearCreate")
    ?.addEventListener("submit", (event) => {
      event.preventDefault();
      void createAcademicYear().catch((error) => {
        const target = document.getElementById("academicYearError");
        if (target) target.textContent = error.message;
        else handleError(error);
      });
    });
}
async function createAcademicYear() {
  if (academicYearCreationBusy) throw Error("ساخت سال در حال انجام است.");
  assertWorkspaceReadable();
  const form = document.getElementById("academicYearCreate"),
    context = captureWorkspaceContext(),
    database = connection;
  if (!form) throw Error("فرم ساخت سال را دوباره باز کنید.");
  const year = EduAcademicYear.normalize(
      document.getElementById("academicYearValue").value,
    ),
    copyDirectory = document.getElementById("academicYearCopy").checked;
  const check = () => {
    assertWorkspaceContext(context);
    if (
      connection !== database ||
      !form.isConnected ||
      document.getElementById("academicYearCreate") !== form
    )
      throw Error("اطلاعات یا فرم تغییر کرده است؛ دوباره تلاش کنید.");
  };
  check();
  academicYearCreationBusy = true;
  const finishSave = beginRecordEditorSave(form);
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    await flushDrafts({ strict: true });
    await writer.catch(() => {});
    // Saving pending grades legitimately advances the origin revision.
    if (workspace.id !== context.id || connection !== database)
      throw Error("سال فعال تغییر کرده است.");
    const current = captureWorkspaceContext();
    const next = copyDirectory ? clone(db) : v24DefaultDB();
    next.schemaVersion = 27;
    next.settings.academicYear = year;
    delete next.settings.academicTerm;
    next.sessions = [];
    next.notHeldSessions = [];
    next.migrationWarnings = [];
    for (const school of next.schools)
      for (const classroom of school.classes) {
        classroom.archivedStudents = [];
        for (const lesson of classroom.lessons) {
          delete lesson.kardaneshScores;
          delete lesson.excludedAssessmentScores;
          if (lesson.usage === "supplemental") delete lesson.assessmentScores;
          else
            lesson.assessmentScores = Object.fromEntries(
              EduAcademicYearModel.slots.map((slot) => [slot, {}]),
            );
          for (const pod of lesson.poudmans) {
            pod.podScores = {};
            for (const unit of pod.units) {
              unit.unitScores = {};
              if (unit.competencyScores !== undefined)
                unit.competencyScores = {};
            }
          }
          const identity = EduPolicy.identity(lesson, year, classroom);
          if (lesson.courseInfo || lesson.gradingPolicy)
            lesson.courseInfo = identity;
          if (lesson.gradingPolicy)
            Object.assign(lesson.gradingPolicy, identity, {
              confirmed: false,
              revision: 1,
              circularNumber: "",
              circularDate: "",
              reference: "",
            });
        }
      }
    if (!form.isConnected) throw Error("فرم بسته شده است.");
    assertWorkspaceContext(current);
    const installed = await installWorkspace(normalizeDB(next), {
      year,
      newAcademicYear: true,
      source: current,
      assertCurrent: () => {
        assertWorkspaceContext(current);
        if (connection !== database || !form.isConnected)
          throw Error("فرم یا اطلاعات هنگام ساخت سال تغییر کرده است.");
      },
    });
    finishSave();
    await switchPeriod(installed.id);
    rememberAcademicYear(year);
  } finally {
    finishSave();
    academicYearCreationBusy = false;
    if (button.isConnected) button.disabled = false;
  }
}
