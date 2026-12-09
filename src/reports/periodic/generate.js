function set(key, value) {
  if (
    ![
      "audience",
      "date",
      "startDate",
      "endDate",
      "schoolId",
      "classId",
      "studentId",
      "detailLevel",
      "annualFirstId",
      "annualSecondId",
    ].includes(key)
  )
    return;
  if (key === "detailLevel" && !["summary", "full"].includes(value)) return;
  const changes = { [key]: value };
  try {
    if (["date", "startDate", "endDate"].includes(key)) isoDate(value);
    if (key === "endDate" && filters.startDate && value < filters.startDate)
      throw Error("تاریخ پایان نباید قبل از تاریخ شروع باشد.");
    if (key === "date" && filters.mode === "weekly") {
      const dates = range("weekly", value);
      changes.startDate = dates.start;
      changes.endDate = dates.end;
    }
    if (key === "startDate") {
      changes.date = value;
      if (!filters.endDate || filters.endDate < value)
        changes.endDate = addDays(value, 6);
    }
  } catch (e) {
    error(e);
    return;
  }
  Object.assign(filters, changes);
  if (key === "schoolId") {
    filters.classId = "";
    filters.studentId = "";
  }
  if (key === "classId" || key === "audience") filters.studentId = "";
  last = null;
  root.render();
}
function error(e) {
  const el = document.getElementById("periodicError");
  if (el) el.textContent = e.message || String(e);
}
function invalidate(
  message = "اطلاعات گزارش تغییر کرده است؛ دوباره گزارش را تهیه کنید.",
) {
  invalidateExcelShare(message, undefined, { prepared: last });
  last = null;
  const out = document.getElementById("periodicReportOutput");
  if (out)
    out.innerHTML =
      '<div class="card empty" role="status">' + esc(message) + "</div>";
  syncReportActions();
  error(Error(message));
}
function isPreparedCurrent(prepared) {
  return (
    !!prepared &&
    last === prepared &&
    prepared.signature === reportSignature() &&
    (!prepared.route || prepared.route === periodicReportRoute())
  );
}
function periodicReportRoute() {
  const selection = root.EduV24?.getStudentReportSelection?.();
  return selection ? JSON.stringify([selection.view, selection.reportTab]) : "";
}
function syncReportActions() {
  document
    .querySelectorAll(".periodic-build,.periodic-export-actions button")
    .forEach((button) => (button.disabled = busy));
  const copyDisabled = busy || !isPreparedCurrent(last);
  document
    .querySelectorAll("[data-deputy-copy]")
    .forEach((button) => (button.disabled = copyDisabled));
}
async function generate({ preserveGradeNavigation = false } = {}) {
  if (busy) return null;
  const previousClasses = new Map();
  if (preserveGradeNavigation && isPreparedCurrent(last)) {
    const sections = document.querySelectorAll(
      "#periodicReportOutput .report-class-report",
    );
    for (const section of sections) {
      const classId = section.dataset.reportClassId,
        group = last.classReports?.find((item) => item.classId === classId);
      previousClasses.set(classId, {
        key: group?.view?.selectionKey,
        open: section.open,
        gradesOpen: !!section.querySelector("details.periodic-karnameh")?.open,
        attendanceOpen: !!section.querySelector(
          "details.report-class-attendance",
        )?.open,
        sessionsOpen: !!section.querySelector(
          "details.report-session-disclosure",
        )?.open,
      });
    }
  }
  const previousGrade =
    preserveGradeNavigation && last?.gradeView && isPreparedCurrent(last)
      ? {
          key: last.gradeView?.selectionKey,
          open: !!document.querySelector(
            "#periodicReportOutput details.periodic-karnameh",
          )?.open,
        }
      : null;
  busy = true;
  const route = periodicReportRoute();
  let input, signature, preparedNoteScope, preparedNoteVersion;
  syncReportActions();
  try {
    input = inputSnapshot();
    if (noteReadErrors.has(noteWorkspaceId()) && !notes.has(noteKey(filters)))
      throw Error(
        "توضیحات ذخیره‌شده این گزارش قابل خواندن نیست؛ پیش از تهیه گزارش آن را بررسی کنید.",
      );
    const inputSettings = (value) =>
      JSON.stringify(
        Object.fromEntries(
          Object.entries(value).filter(([key]) => key !== "note"),
        ),
      );
    signature = inputSettings(input);
    preparedNoteScope = noteScopeSignature();
    preparedNoteVersion = noteEditGeneration;
    const refreshPreparedInput = () => {
      const current = inputSnapshot(),
        scope = noteScopeSignature();
      if (
        (route && route !== periodicReportRoute()) ||
        signature !== inputSettings(current) ||
        preparedNoteVersion !== noteEditGeneration ||
        (scope === preparedNoteScope && current.note !== input.note)
      )
        throw Error("تنظیمات گزارش تغییر کرده است؛ دوباره گزارش را تهیه کنید.");
      if (noteReadErrors.has(noteWorkspaceId()) && !notes.has(noteKey(filters)))
        throw Error(
          "توضیحات ذخیره‌شده این گزارش قابل خواندن نیست؛ پیش از تهیه گزارش آن را بررسی کنید.",
        );
      input.note = current.note;
      preparedNoteScope = scope;
    };
    const alert = document.getElementById("periodicError");
    if (alert) alert.textContent = "";
    const annual = input.mode === "annual",
      annualOptions = {
        annual: true,
        yearWide: true,
        periodIds: {
          first: input.annualFirstId,
          second: input.annualSecondId,
        },
      };
    const snapshot = await root.EduV24.prepareReportSnapshot(
      annual ? annualOptions : { annual: false },
    );
    refreshPreparedInput();
    const model = build(snapshot.data, input);
    let gradeSnapshot = snapshot;
    if (!annual && model.audience === "parent") {
      // Parent reports retain their explicitly annual grade section, but that
      // must not expand the date-filtered attendance/activity source. Keep both
      // durable snapshots guarded against writes while preparing any output.
      gradeSnapshot = await root.EduV24.prepareReportSnapshot(annualOptions);
      if (
        gradeSnapshot.context.id !== snapshot.context.id ||
        gradeSnapshot.context.revision !== snapshot.context.revision
      )
        throw Error(
          "اطلاعات هنگام تهیه گزارش تغییر کرد؛ دوباره گزارش را تهیه کنید.",
        );
      refreshPreparedInput();
    }
    if (annual || model.audience === "parent") {
      model.technicalGrades = root.EduV24.annualTechnicalRows(
        gradeSnapshot.parts,
        input.schoolId,
        input.classId,
        input.audience === "parent" ? input.studentId : "",
      );
      model.annualGrades = root.EduV24.annualGradeRows(
        gradeSnapshot.parts,
        input.schoolId,
        input.classId,
        input.audience === "parent" ? input.studentId : "",
      );
      model.gradePeriods = gradeSnapshot.parts.map((part) => ({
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
      if (!annual)
        model.definitions.push(
          "جلسات و فعالیت‌های این بازه فقط مربوط به سال تحصیلی انتخاب‌شده‌اند؛ نمرات رسمی، وضعیت فعلی کل سال تحصیلی در زمان تهیه گزارش‌اند.",
        );
      if (model.annualGrades.length)
        model.definitions.push(
          "نمره هر مرحله طبق تنظیمات همان درس محاسبه می‌شود؛ نهایی سالانه میانگین برابر هر چهار مرحله است و قبولی سالانه فقط با حدنصاب همین میانگین تعیین می‌شود، مستقل از وضعیت قبولی مرحله‌ها. نمره ناقص، صفر محسوب نمی‌شود.",
        );
      if (model.technicalGrades.some((grade) => grade.unitBased))
        model.definitions.push(
          "در ارزشیابی واحد کار، مستمر و شایستگی و نتیجهٔ هر واحد مستقل و در تمام سال تحصیلی مشترک‌اند؛ پودمان فقط دسته‌بندی است و نمرهٔ تجمیعی پودمان یا درس محاسبه نمی‌شود. ورودی ناقص، صفر نیست.",
        );
      if (annual)
        model.definitions.push(
          "گزارش سالانه از مهر تا شهریور و شامل جلسات ثبت‌شدهٔ همین سال تحصیلی است؛ نمرات رسمی هر درس مطابق روش ارزشیابی آن گزارش می‌شوند.",
        );
      model.definitions.push(
        "کلاس و هنرجو با شناسه مشترک در سال تحصیلی مرتبط می‌شوند؛ شباهت نام، دلیل ادغام افراد نیست.",
      );
    }
    model.periods = annual
      ? model.gradePeriods
      : [
          {
            id: snapshot.context.id,
            term: model.academicTerm,
            label: model.academicTerm,
            revision: snapshot.context.revision,
          },
        ];
    await root.EduV24.assertReportSnapshot(snapshot.context);
    if (gradeSnapshot !== snapshot)
      await root.EduV24.assertReportSnapshot(gradeSnapshot.context);
    refreshPreparedInput();
    model.note = input.note;
    const gradeView =
      annual || model.audience === "parent"
        ? root.EduV24.createPeriodicKarnamehView(gradeSnapshot.parts, {
            schoolId: input.schoolId,
            classId: input.classId,
            student: model.audience === "parent" ? model.student : null,
          })
        : null;
    if (previousGrade?.key) gradeView?.selectKey(previousGrade.key);
    const classReports = managementClassReports(
      model,
      snapshot.data.schools
        .find((school) => school.id === input.schoolId)
        ?.classes.filter(
          (classroom) => !input.classId || classroom.id === input.classId,
        ) || [],
      gradeView,
    );
    for (const group of classReports) {
      const previous = previousClasses.get(group.classId);
      if (previous?.key) group.view?.selectKey(previous.key);
    }
    last = {
      route,
      signature: reportSignature(),
      context: gradeSnapshot.context,
      model,
      gradeView,
      classReports,
      get gradeHtml() {
        return gradeView?.html() || "";
      },
    };
    const out = document.getElementById("periodicReportOutput");
    if (out) {
      out.innerHTML = documentHtml(
        model,
        classReports.length ? "" : last.gradeHtml,
        {
          classReports,
        },
      );
      for (const section of out.querySelectorAll(".report-class-report")) {
        const previous = previousClasses.get(section.dataset.reportClassId);
        if (!previous) continue;
        section.open = previous.open;
        for (const [selector, open] of [
          ["details.periodic-karnameh", previous.gradesOpen],
          ["details.report-class-attendance", previous.attendanceOpen],
          ["details.report-session-disclosure", previous.sessionsOpen],
        ]) {
          const disclosure = section.querySelector(selector);
          if (disclosure) disclosure.open = open;
        }
      }
      if (!classReports.length && previousGrade?.open) {
        const grades = out.querySelector("details.periodic-karnameh");
        if (grades) grades.open = true;
      }
      initializeReportKarnameh(last);
    }
    return model;
  } catch (e) {
    invalidate(e.message || String(e));
    return null;
  } finally {
    busy = false;
    syncReportActions();
  }
}
function initializeReportKarnameh(prepared) {
  if (!prepared?.gradeView?.count) return;
  root.EduV24.initPeriodicKarnameh(
    document.getElementById("periodicReportOutput"),
    prepared.context,
    () => isPreparedCurrent(prepared),
    prepared.gradeView,
  );
}
