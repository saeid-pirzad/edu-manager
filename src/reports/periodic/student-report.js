// Student reports own their selection, range and prepared output. Management
// report filters, notes and prepared documents are never changed here.
const studentReportState = {
  out: null,
  filter: null,
  year: "",
  range: { mode: "year", from: "", to: "" },
  prepared: null,
  generation: 0,
  busy: 0,
};
let studentReportRosterCache = null;

function studentReportFilter(value = {}) {
  return {
    schoolId: String(value.schoolId || ""),
    classId: String(value.classId || ""),
    studentId: String(value.studentId || ""),
  };
}
function studentReportSelection() {
  return root.EduV24.getStudentReportSelection();
}
function studentReportSignature() {
  const live = context();
  return JSON.stringify({
    filter: studentReportState.filter,
    range: studentReportState.range,
    id: live.id,
    revision: live.revision,
    year: live.year,
  });
}
function studentReportScope() {
  const live = context();
  return {
    out: studentReportState.out,
    generation: studentReportState.generation,
    filter: JSON.stringify(studentReportState.filter),
    range: JSON.stringify(studentReportState.range),
    id: live.id,
    year: live.year,
    connection: root.EduV24.getStudentReportConnection(),
  };
}
function isStudentReportScopeCurrent(scope) {
  const live = context(),
    selection = studentReportSelection();
  return !!(
    scope &&
    scope.out?.isConnected &&
    scope.out === studentReportState.out &&
    scope.generation === studentReportState.generation &&
    scope.filter === JSON.stringify(studentReportState.filter) &&
    scope.range === JSON.stringify(studentReportState.range) &&
    scope.filter === JSON.stringify(studentReportFilter(selection)) &&
    selection.view === "reports" &&
    selection.reportTab === "karnameh" &&
    live.id === scope.id &&
    live.year === scope.year &&
    root.EduV24.getStudentReportConnection() === scope.connection &&
    live.ready &&
    live.authenticated &&
    !live.blocked &&
    !live.retired &&
    !live.resetting
  );
}
function isStudentReportCurrent(prepared) {
  const live = context();
  return !!(
    prepared &&
    studentReportState.prepared === prepared &&
    isStudentReportScopeCurrent(prepared.scope) &&
    prepared.signature === studentReportSignature() &&
    !live.saving &&
    !live.pendingDrafts
  );
}
function studentReportError(message = "") {
  const el = document.getElementById("studentReportError");
  if (el) el.textContent = message;
}
function studentReportStatus(message) {
  const el = document.getElementById("studentReportExportStatus");
  if (el) el.textContent = message;
}
function invalidateStudentReport(
  message = "اطلاعات گزارش تغییر کرده است؛ گزارش را دوباره تهیه کنید.",
) {
  const prepared = studentReportState.prepared;
  if (prepared && excelShareSession?.prepared === prepared)
    invalidateExcelShare(message);
  studentReportState.generation++;
  studentReportState.prepared = null;
  studentReportState.busy = 0;
  const out = studentReportState.out;
  if (out?.isConnected)
    out.innerHTML =
      '<div class="card empty" role="status">' + esc(message) + "</div>";
  syncStudentReportControls();
}
function resetStudentReportYear() {
  const year = context().year;
  if (studentReportState.year === year) return;
  studentReportState.year = year;
  studentReportState.range = { mode: "year", from: "", to: "" };
}
function studentReportYearRange() {
  return range("annual", localToday(), context().year);
}
function studentReportControlsHtml() {
  resetStudentReportYear();
  const selected = studentReportState.range,
    custom = selected.mode === "custom";
  return (
    '<section class="student-report-range no-print" aria-label="بازه گزارش دانش‌آموز"><div class="student-report-range-grid"><label for="studentReportRangeMode">بازهٔ حضور و فعالیت<select id="studentReportRangeMode" data-student-report-range="mode"><option value="year"' +
    (!custom ? " selected" : "") +
    '>کل سال تحصیلی</option><option value="custom"' +
    (custom ? " selected" : "") +
    '>بازهٔ دلخواه در همین سال</option></select></label><label for="studentReportFrom"' +
    (!custom ? " hidden" : "") +
    '>از تاریخ<input type="date" id="studentReportFrom" data-student-report-range="from" value="' +
    esc(selected.from) +
    '"></label><label for="studentReportTo"' +
    (!custom ? " hidden" : "") +
    '>تا تاریخ<input type="date" id="studentReportTo" data-student-report-range="to" value="' +
    esc(selected.to) +
    '"></label></div><p id="studentReportError" role="alert"></p></section>'
  );
}
function syncStudentReportControls() {
  const selected = studentReportState.range,
    custom = selected.mode === "custom";
  document.querySelectorAll("[data-student-report-range]").forEach((input) => {
    const key = input.dataset.studentReportRange;
    input.value = selected[key];
    if (key !== "mode") {
      input.closest("label").hidden = !custom;
      input.disabled = !custom;
    }
  });
  root.initShamsiPickers?.();
  studentReportState.out
    ?.querySelectorAll("[data-student-report-output]")
    .forEach((button) => (button.disabled = !!studentReportState.busy));
}
function assertStudentReportScope(scope) {
  if (!isStudentReportScopeCurrent(scope))
    throw Error(
      "هنرجو، بازه یا سال تحصیلی تغییر کرده است؛ گزارش را دوباره تهیه کنید.",
    );
}
async function assertStudentReportSnapshot(snapshot, scope) {
  try {
    await root.EduV24.assertReportSnapshot(snapshot.context);
  } catch (error) {
    // A snapshot rejected at publication time also invalidates the roster
    // derived from it; a superseded request cannot clear a newer cache.
    if (isStudentReportScopeCurrent(scope)) studentReportRosterCache = null;
    throw error;
  }
  assertStudentReportScope(scope);
}
function studentReportBounds(source) {
  const annual = range("annual", localToday(), source.settings.academicYear),
    selected = studentReportState.range;
  if (selected.mode === "year") return annual;
  isoDate(selected.from);
  isoDate(selected.to);
  if (selected.from > selected.to)
    throw Error("تاریخ پایان نباید قبل از تاریخ شروع باشد.");
  if (selected.from < annual.start || selected.to > annual.end)
    throw Error("بازهٔ حضور و فعالیت باید داخل همین سال تحصیلی باشد.");
  if ((isoDate(selected.to) - isoDate(selected.from)) / 86400000 + 1 > 366)
    throw Error("بازهٔ گزارش حداکثر ۳۶۶ روز است.");
  return { start: selected.from, end: selected.to };
}
function studentReportSourceClass(source, filter) {
  const matches = source.schools.flatMap((school) =>
    !filter.schoolId || school.id === filter.schoolId
      ? school.classes
          .filter((classroom) => classroom.id === filter.classId)
          .map((classroom) => ({ school, classroom }))
      : [],
  );
  if (matches.length !== 1)
    throw Error("مدرسه و کلاس این هنرجو را دوباره انتخاب کنید.");
  const match = matches[0],
    people = [
      ...(match.classroom.students || []),
      ...(match.classroom.archivedStudents || []),
      ...source.sessions
        .filter(
          (session) =>
            session.schoolId === match.school.id &&
            session.classId === match.classroom.id,
        )
        .flatMap((session) => session.roster || []),
    ];
  if (!people.some((student) => student.id === filter.studentId))
    throw Error("هنرجو در مدرسه و کلاس انتخاب‌شده پیدا نشد.");
  return match;
}
function studentReportStudents(schoolId, classId) {
  const cached = studentReportRosterCache,
    live = context();
  if (
    !cached ||
    !live.ready ||
    !live.authenticated ||
    live.blocked ||
    live.retired ||
    live.resetting ||
    cached.id !== live.id ||
    cached.year !== live.year ||
    cached.revision !== live.revision ||
    cached.connection !== root.EduV24.getStudentReportConnection()
  )
    return undefined;
  const matches = cached.classes.filter(
    (item) =>
      item.classId === classId && (!schoolId || item.schoolId === schoolId),
  );
  return matches.length === 1
    ? matches[0].students.map((student) => ({ ...student }))
    : [];
}
function cacheStudentReportRoster(snapshot, scope) {
  const cached = studentReportStudents(
    studentReportState.filter.schoolId,
    studentReportState.filter.classId,
  );
  const classes = snapshot.data.schools.flatMap((school) =>
    school.classes.map((classroom) => {
      const students = new Map(
        [
          ...(classroom.students || []),
          ...(classroom.archivedStudents || []),
        ].map((student) => [student.id, student]),
      );
      for (const session of snapshot.data.sessions)
        if (session.schoolId === school.id && session.classId === classroom.id)
          for (const student of session.roster || [])
            if (!students.has(student.id)) students.set(student.id, student);
      return {
        schoolId: school.id,
        classId: classroom.id,
        students: [...students.values()]
          .map((student) => ({
            id: student.id,
            name: student.name,
            code: student.code || "",
          }))
          .sort(
            (a, b) =>
              String(a.name).localeCompare(String(b.name), "fa") ||
              String(a.id).localeCompare(String(b.id)),
          ),
      };
    }),
  );
  assertStudentReportScope(scope);
  studentReportRosterCache = {
    id: scope.id,
    year: scope.year,
    revision: context().revision,
    connection: scope.connection,
    members: snapshot.context.members,
    classes,
  };
  // Rebuild the picker only when its verified annual roster changes. The next
  // mount sees this cache, so async enrichment cannot create a render loop.
  const current = studentReportStudents(
    studentReportState.filter.schoolId,
    studentReportState.filter.classId,
  );
  return JSON.stringify(cached) !== JSON.stringify(current);
}
async function generateStudentReport({ refreshPicker = true } = {}) {
  if (studentReportState.busy || !studentReportState.out?.isConnected)
    return null;
  const filter = studentReportState.filter;
  if (!filter?.classId) return null;
  const token = ++studentReportState.generation,
    scope = studentReportScope(),
    previousOpen = !!studentReportState.out.querySelector(
      "details.periodic-karnameh",
    )?.open;
  studentReportState.busy = token;
  syncStudentReportControls();
  studentReportError();
  try {
    assertStudentReportScope(scope);
    const snapshot = await root.EduV24.prepareReportSnapshot({
      annual: true,
      yearWide: true,
    });
    // The annual picker is also published output: never seed it from a peer
    // term snapshot that became obsolete while the asynchronous read finished.
    await assertStudentReportSnapshot(snapshot, scope);
    const rosterChanged = cacheStudentReportRoster(snapshot, scope);
    if (rosterChanged && refreshPicker) {
      root.render();
      if (!isStudentReportScopeCurrent(scope)) return null;
    }
    if (!filter.studentId) {
      scope.out.innerHTML =
        '<div class="card report-empty" role="status"><p>در این کلاس دانش‌آموزی برای گزارش انتخاب نشده است.</p></div>';
      return null;
    }
    const { school, classroom } = studentReportSourceClass(
        snapshot.data,
        filter,
      ),
      dates = studentReportBounds(snapshot.data),
      custom = studentReportState.range.mode === "custom",
      input = {
        mode: custom ? "weekly" : "annual",
        date: dates.start,
        startDate: dates.start,
        endDate: dates.end,
        schoolId: school.id,
        classId: classroom.id,
        studentId: filter.studentId,
        audience: "parent",
        detailLevel: "full",
        author: "",
        note: "",
      },
      model = build(snapshot.data, input);
    model.mode = "annual";
    model.academicTerm = [
      ...new Set(snapshot.parts.map((part) => part.period.term)),
    ].join(" و ");
    model.studentReport = true;
    model.attendancePeriodCount = Math.max(
      snapshot.data.periods || 1,
      ...snapshot.parts.map((part) => part.data.periods || 1),
    );
    model.studentReportRange = { ...studentReportState.range };
    model.start = dates.start;
    model.end = dates.end;
    // The explicit-date projection retains annual session identities and labels.
    if (custom) {
      const sessions = new Map(
        snapshot.data.sessions.map((session) => [session.id, session]),
      );
      for (const session of model.sessions) {
        const source = sessions.get(session.id);
        if (source?.academicTerm) session.academicTerm = source.academicTerm;
        if (source?.sourcePeriodId)
          session.sourcePeriodId = source.sourcePeriodId;
      }
      // The explicit-date model initially projects session evidence without
      // annual term metadata. Rebuild only after restoring each session's term
      // so HTML and Excel cannot label a first/second-term record as both terms.
      model.parentPerformance = root.EduReportParentPerformance.build(model);
    }
    if (
      model.class?.id !== classroom.id ||
      model.student?.id !== filter.studentId
    )
      throw Error("محدودهٔ گزارش هنرجو معتبر نیست.");
    model.technicalGrades = root.EduV24.annualTechnicalRows(
      snapshot.parts,
      school.id,
      classroom.id,
      filter.studentId,
    );
    model.annualGrades = root.EduV24.annualGradeRows(
      snapshot.parts,
      school.id,
      classroom.id,
      filter.studentId,
    );
    if (
      model.sessions.some(
        (session) =>
          session.classId !== classroom.id ||
          [...session.participants, ...session.marks].some(
            (row) => row.studentId !== filter.studentId,
          ),
      ) ||
      [...model.annualGrades, ...model.technicalGrades].some(
        (row) =>
          row.classId !== classroom.id || row.studentId !== filter.studentId,
      )
    )
      throw Error(
        "داده‌های گزارش با دانش‌آموز و کلاس انتخاب‌شده مطابقت ندارند.",
      );
    model.gradePeriods = snapshot.parts.map((part) => ({
      id: part.period.id,
      ...(part.period.scope === "academic-year"
        ? { scope: "academic-year" }
        : { term: part.period.term }),
      label:
        part.period.scope === "academic-year"
          ? part.period.year
          : part.period.displayTerm || part.period.term,
      revision: part.period.revision,
    }));
    model.periods = model.gradePeriods;
    model.definitions.push(
      "حضور، فعالیت، تکلیف و تذکرها فقط در بازهٔ گزارش و از جلسات ثبت‌شدهٔ همین سال گردآوری شده‌اند؛ نمرات رسمی همیشه وضعیت فعلی کل سال تحصیلی در زمان تهیه گزارش‌اند.",
      "کلاس و هنرجو با شناسه مشترک در سال تحصیلی مرتبط می‌شوند؛ شباهت نام، دلیل ادغام افراد نیست.",
    );
    if (model.annualGrades.length)
      model.definitions.push(
        "نمره هر مرحله طبق تنظیمات همان درس محاسبه می‌شود؛ نهایی سالانه میانگین برابر هر چهار مرحله است و قبولی سالانه فقط با حدنصاب همین میانگین تعیین می‌شود. نمره ناقص، صفر محسوب نمی‌شود.",
      );
    if (model.technicalGrades.some((grade) => grade.unitBased))
      model.definitions.push(
        "در ارزشیابی واحد کار، مستمر و شایستگی و نتیجهٔ هر واحد مستقل و در تمام سال تحصیلی مشترک‌اند؛ پودمان فقط دسته‌بندی است و نمرهٔ تجمیعی پودمان یا درس محاسبه نمی‌شود. ورودی ناقص، صفر نیست.",
      );
    await assertStudentReportSnapshot(snapshot, scope);
    const gradeView = root.EduV24.createPeriodicKarnamehView(snapshot.parts, {
        schoolId: school.id,
        classId: classroom.id,
        student: model.student,
      }),
      prepared = {
        signature: studentReportSignature(),
        context: snapshot.context,
        scope,
        model,
        gradeView,
        get gradeHtml() {
          return gradeView?.sheetHtml() || "";
        },
      };
    const old = studentReportState.prepared;
    if (old && excelShareSession?.prepared === old)
      invalidateExcelShare(
        "گزارش تازه‌ای تهیه شد؛ فایل اکسل را دوباره آماده کنید.",
      );
    studentReportState.prepared = prepared;
    scope.out.innerHTML = documentHtml(model, prepared.gradeHtml, {
      studentReport: true,
    });
    if (previousOpen) {
      const grades = scope.out.querySelector("details.periodic-karnameh");
      if (grades) grades.open = true;
    }
    root.EduV24.initPeriodicKarnameh(
      scope.out,
      prepared.context,
      () => isStudentReportCurrent(prepared),
      null,
      { schoolId: school.id, classId: classroom.id },
    );
    const gradeSheet = scope.out.querySelector(".karnameh-student-sheet"),
      gradeHeading = gradeSheet?.querySelector(".karnameh-report-heading");
    if (gradeSheet && gradeHeading) {
      gradeSheet.classList.add("karnameh-year-document");
      const actions = document.createElement("div");
      actions.className = "karnameh-report-actions no-print";
      actions.innerHTML =
        '<button type="button" class="ghost" data-workspace-action="print">چاپ نمرات / PDF</button>';
      gradeHeading.append(actions);
    }
    return prepared;
  } catch (e) {
    if (isStudentReportScopeCurrent(scope)) {
      invalidateStudentReport(e.message || String(e));
      studentReportError(e.message || String(e));
    }
    return null;
  } finally {
    if (studentReportState.busy === token) {
      studentReportState.busy = 0;
      syncStudentReportControls();
    }
  }
}
function mountStudentReport(out, filter) {
  resetStudentReportYear();
  invalidateStudentReport();
  studentReportState.out = out;
  studentReportState.filter = studentReportFilter(filter);
  studentReportError();
  if (!out) return Promise.resolve(null);
  if (!studentReportState.filter.classId) {
    out.innerHTML =
      '<div class="card report-empty" role="status"><p>برای مشاهدهٔ گزارش، کلاس و یک دانش‌آموز را انتخاب کنید.</p></div>';
    return Promise.resolve(null);
  }
  out.innerHTML =
    '<div class="card empty" role="status">در حال تهیهٔ گزارش دانش‌آموز از سوابق سال تحصیلی…</div>';
  syncStudentReportControls();
  return generateStudentReport();
}
function setStudentReportRange(key, value) {
  key = { startDate: "from", endDate: "to" }[key] || key;
  if (!["mode", "from", "to"].includes(key)) return Promise.resolve(null);
  if (key === "mode" && !["year", "custom"].includes(value))
    return Promise.resolve(null);
  invalidateStudentReport();
  studentReportState.range[key] = String(value);
  if (key === "mode" && studentReportState.range.mode === "custom") {
    try {
      const annual = studentReportYearRange();
      studentReportState.range.from ||= annual.start;
      studentReportState.range.to ||= annual.end;
    } catch (e) {
      studentReportError(e.message || String(e));
    }
  }
  syncStudentReportControls();
  return generateStudentReport();
}
async function studentReportOutput(kind) {
  if (!["print", "xlsx", "xlsx-share", "copy"].includes(kind)) return false;
  // Every delivery is prepared from a fresh durable snapshot of all available
  // terms. A peer revision can refresh this pupil, never reuse another payload.
  const prepared = await generateStudentReport({ refreshPicker: false });
  if (!prepared) return false;
  try {
    if (!isStudentReportCurrent(prepared))
      throw Error("گزارش دیگر معتبر نیست؛ دوباره آن را تهیه کنید.");
    if (kind === "print")
      return await root.EduV24.printReport(
        prepared.scope.out.querySelector(
          '[data-student-report-output="print"]',
        ),
        {
          context: prepared.context,
          validate: () => isStudentReportCurrent(prepared),
        },
      );
    await root.EduV24.assertReportSnapshot(prepared.context);
    if (!isStudentReportCurrent(prepared))
      throw Error("هنرجو یا بازهٔ گزارش تغییر کرده است؛ دوباره تلاش کنید.");
    if (kind === "copy") {
      copyToClipboard(
        textReport(prepared.model),
        prepared.scope.out.querySelector('[data-student-report-output="copy"]'),
      );
      return true;
    }
    const blob = xlsxWorkbook(excelReportSheets(prepared.model)),
      name = excelReportFilename(prepared.model);
    if (!isStudentReportCurrent(prepared))
      throw Error("محدودهٔ گزارش تغییر کرده است؛ دوباره تلاش کنید.");
    if (kind === "xlsx-share")
      return openExcelShare(prepared, blob, name, {
        validate: () => isStudentReportCurrent(prepared),
      });
    downloadLocalFile(blob, name);
    studentReportStatus(
      "فایل اکسل همین دانش‌آموز آماده شد و برای دریافت به مرورگر تحویل داده شد.",
    );
    return true;
  } catch (e) {
    if (isStudentReportScopeCurrent(prepared.scope))
      studentReportError(e.message || String(e));
    return false;
  }
}

function syncAttendanceMonth(picker) {
  const section = picker.closest('[data-student-section="attendance"]');
  if (!section || !studentReportState.out?.contains(section)) return;
  section.querySelectorAll("[data-attendance-month]").forEach((body) => {
    body.dataset.monthVisible = String(
      body.dataset.attendanceMonth === picker.value,
    );
  });
  section.querySelector('[data-attendance-month-step="-1"]').disabled =
    picker.selectedIndex <= 0;
  section.querySelector('[data-attendance-month-step="1"]').disabled =
    picker.selectedIndex >= picker.options.length - 1;
}
document.addEventListener("change", (event) => {
  const monthPicker = event.target.closest?.("[data-attendance-month-picker]");
  if (monthPicker) syncAttendanceMonth(monthPicker);
  const input = event.target.closest?.("[data-student-report-range]");
  if (input)
    setStudentReportRange(input.dataset.studentReportRange, input.value);
});
document.addEventListener("click", (event) => {
  const monthButton = event.target.closest?.("[data-attendance-month-step]");
  if (
    monthButton &&
    !monthButton.disabled &&
    studentReportState.out?.contains(monthButton)
  ) {
    const picker = monthButton
      .closest('[data-student-section="attendance"]')
      .querySelector("[data-attendance-month-picker]");
    picker.selectedIndex = Math.max(
      0,
      Math.min(
        picker.options.length - 1,
        picker.selectedIndex + Number(monthButton.dataset.attendanceMonthStep),
      ),
    );
    syncAttendanceMonth(picker);
    return;
  }
  const button = event.target.closest?.("[data-student-report-output]");
  if (!button || button.disabled || !studentReportState.out?.contains(button))
    return;
  event.preventDefault();
  studentReportOutput(button.dataset.studentReportOutput);
});
root.EduStudentReports = {
  controlsHtml: studentReportControlsHtml,
  mount: mountStudentReport,
  invalidate(message) {
    if (message) studentReportRosterCache = null;
    invalidateStudentReport(message);
  },
  workspaceChanged(message) {
    if (!message) return;
    const members =
        studentReportState.prepared?.context.members ||
        studentReportRosterCache?.members,
      member = members?.find((item) => item.id === message.workspace);
    if (
      [
        "installation-restored",
        "installation-reset",
        "period-deleted",
      ].includes(message.type) ||
      (message.workspace &&
        Number.isSafeInteger(message.revision) &&
        message.revision > 0 &&
        (!member || message.revision > member.revision))
    ) {
      studentReportRosterCache = null;
      invalidateStudentReport(
        "اطلاعات یکی از اطلاعات سال تحصیلی تغییر کرده است؛ گزارش را دوباره تهیه کنید.",
      );
    }
  },
  reset() {
    studentReportRosterCache = null;
    invalidateStudentReport();
    studentReportState.year = "";
    studentReportState.range = { mode: "year", from: "", to: "" };
    studentReportState.out = null;
    studentReportState.filter = null;
  },
  setRange: setStudentReportRange,
  output: studentReportOutput,
  getStudents: studentReportStudents,
  getLast: () =>
    isStudentReportCurrent(studentReportState.prepared)
      ? studentReportState.prepared.model
      : null,
};
