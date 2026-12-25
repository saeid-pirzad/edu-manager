function selectGradeDraftOption(select, value) {
  if (
    !select ||
    select.matches(":disabled") ||
    ![...select.options].some((option) => option.value === value)
  )
    throw Error("بخش نمرهٔ این پیش‌نویس اکنون در دسترس نیست.");
  if (select.value !== value) {
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }
}

async function openGradeDraftField(item) {
  const ensureCurrent = preserveAsyncTarget();
  const starting = { ...state };
  const stillOnPage = (page) =>
    ["view", "tab", "schoolId", "classId", "lessonId"].every(
      (key) => state[key] === page[key],
    );
  const target = findClassById(item.classId);
  const classroom = target?.classObj;
  const lesson = getLessonObj(classroom, item.lid);
  if (!lesson)
    throw Error("درس یا هنرجوی این نمره در دفتر نمرات فعال پیدا نشد.");

  const selected =
    item.kind === "k" ? assessmentContext.resolve(classroom, lesson) : null;
  const roster = item.assessmentPeriodId ? selected?.classroom : classroom;
  if (!roster?.students.some((student) => student.id === item.sid))
    throw Error("هنرجوی این نمره در فهرست ارزشیابی پیدا نشد.");

  let stage;
  if (item.kind === "k") {
    const annual = workspace.scope === "academic-year";
    stage = annual
      ? EduAcademicYearModel.gradeField(item.field)?.slot
      : item.field.startsWith("midterm")
        ? "midterm"
        : "final";
    if (!stage || lesson.gradeMode !== "kardanesh")
      throw Error("مرحلهٔ این نمره در دفتر نمرات پیدا نشد.");

    if (item.assessmentPeriodId) {
      if (
        !assessmentContext.hasDraftReference(item) ||
        selected?.stage !== stage
      )
        throw Error(
          "پیش‌نویس این مرحله دیگر باز نیست؛ فهرست را دوباره بررسی کنید.",
        );
    } else if (selected) {
      if (assessmentContext.hasDrafts())
        throw Error("ابتدا پیش‌نویس بازِ ارزشیابی این درس را بررسی کنید.");
      await assessmentContext.dispose();
      ensureCurrent();
      if (!stillOnPage(starting))
        throw Error("صفحه تغییر کرد؛ نمره را دوباره انتخاب کنید.");
    }
  } else {
    const pod = lesson.poudmans.find((entry) => entry.id === item.pid);
    if (!pod || (item.uid && !pod.units.some((unit) => unit.id === item.uid)))
      throw Error("پودمان یا واحد کارِ این نمره پیدا نشد.");
  }

  const modal = document.getElementById("modal");
  if (modal && !modal.classList.contains("hidden")) {
    closeModal();
    if (!modal.classList.contains("hidden")) return false;
  }
  ensureCurrent();
  ++assessmentStageRequest;
  if (stage) assessmentSelectedStage = stage;
  state = {
    ...state,
    view: "lesson",
    tab: "grades",
    schoolId: target.school.id,
    classId: classroom.id,
    lessonId: lesson.id,
  };
  const opened = { ...state };
  render();
  if (item.kind === "u" && !lesson.gradingPolicy) {
    if (
      showModal("ثبت گروهی نمرات", buildLegacyUnitEditor(classroom, lesson)) ===
      false
    )
      return false;
  }

  const root = document.getElementById(
    item.kind === "u" ? "modalBody" : "lessonGradesArea",
  );
  if (item.kind === "pod" || item.kind === "unit") {
    selectGradeDraftOption(
      root?.querySelector("[data-module-picker]"),
      item.pid,
    );
    if (item.kind === "unit")
      selectGradeDraftOption(
        [...root.querySelectorAll("[data-unit-picker]")].find(
          (picker) => picker.dataset.unitModule === item.pid,
        ),
        item.uid,
      );
  }
  const gradebook = root?.querySelector(".gradebook");
  const search = gradebook?.querySelector("[data-assessment-search]");
  if (search?.value) {
    search.value = "";
    filterAssessmentRows(gradebook);
  }
  const input = [...(root?.querySelectorAll("input[data-grade]") || [])].find(
    (field) =>
      field.dataset.kind === item.kind &&
      field.dataset.class === item.classId &&
      field.dataset.lesson === item.lid &&
      field.dataset.student === item.sid &&
      field.dataset.field === item.field &&
      (field.dataset.pod || "") === (item.pid || "") &&
      (field.dataset.unit || "") === (item.uid || "") &&
      assessmentContext.handles(field) === !!item.assessmentPeriodId &&
      !field.closest("[hidden]"),
  );
  if (!input) throw Error("کادر این نمره اکنون در دسترس نیست.");

  // Allow the dialog's focus-return and the shell's UI enhancement to settle.
  await new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(resolve)),
  );
  if (!stillOnPage(opened) || !input.isConnected || input.closest("[inert]"))
    return false;
  input.scrollIntoView({ block: "center", inline: "nearest" });
  if (!input.matches(":disabled")) input.focus({ preventScroll: true });
  return true;
}
