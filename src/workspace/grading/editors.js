function buildKardaneshEditor(c, l) {
  return buildAssessmentEditor(c, l);
}
let assessmentSelectedStage = "midterm",
  assessmentStageRequest = 0;
async function openAssessmentStage(button) {
  const inModal = !!button.closest?.("#modalBody"),
    term = button.dataset.term,
    stage = button.dataset.stage;
  const annual = workspace.scope === "academic-year";
  if (
    annual
      ? !EduAcademicYearModel.slots.includes(stage)
      : !["اول", "دوم"].includes(term) || !["midterm", "final"].includes(stage)
  )
    throw Error("مرحله ارزشیابی نامعتبر است.");
  const ensureCurrent = preserveAsyncTarget({ classScoped: true }),
    origin = { ...state },
    editor = button.closest?.(".assessment-editor"),
    lessonId = editor?.dataset.assessmentLesson || origin.lessonId,
    request = ++assessmentStageRequest,
    stillViewing = () =>
      request === assessmentStageRequest &&
      state.view === origin.view &&
      state.tab === origin.tab &&
      state.lessonId === origin.lessonId &&
      (!inModal || !!editor?.closest("#modal:not(.hidden)"));
  try {
    await flushDrafts({ strict: true });
    if (!stillViewing()) return;
    ensureCurrent();
    await assessmentContext.select(
      annual ? "annual" : academicTermKind(term),
      stage,
      { schoolId: origin.schoolId, classId: origin.classId, lessonId },
    );
    if (!stillViewing()) return;
    ensureCurrent();
  } catch (error) {
    if (stillViewing()) throw error;
    return;
  }
  assessmentSelectedStage = stage;
  const pageEditor = button.ownerDocument?.querySelector(
    "#lessonGradesArea > .assessment-editor",
  );
  const samePage =
    pageEditor && pageEditor.dataset.assessmentLesson === lessonId;
  if ((inModal && editor) || samePage) {
    const classroom = getClassObj(state.schoolId, state.classId),
      lesson = getLessonObj(classroom, lessonId),
      template = button.ownerDocument.createElement("template");
    template.innerHTML = buildAssessmentEditor(classroom, lesson);
    const updated = template.content.firstElementChild;
    if (inModal)
      updateAssessmentEditor(
        editor,
        samePage ? updated.cloneNode(true) : updated,
        term,
        stage,
      );
    if (samePage) updateAssessmentEditor(pageEditor, updated, term, stage);
    applyDrafts();
    lockControls();
    paintStatus();
    return;
  }
  state = { ...origin, lessonId, view: "lesson", tab: "grades" };
  render();
}

function updateAssessmentEditor(editor, updated, term, stage) {
  for (const tab of editor.querySelectorAll(
    ".assessment-navigation > button",
  )) {
    tab.setAttribute(
      "aria-pressed",
      String(tab.dataset.term === term && tab.dataset.stage === stage),
    );
  }
  for (const selector of [".gradebook-heading", ".assessment-stage-content"])
    editor.querySelector(selector).replaceWith(updated.querySelector(selector));
  if (editor.querySelector("[data-assessment-search]").value)
    filterAssessmentRows(editor);
}

function assessmentGradeStatus(result) {
  if (!result.complete) return "ناقص";
  return result.passed === false ? "نیازمند جبران" : gradeStatus(result);
}

function assessmentFinalText(result, general) {
  if (general) return String(result.theory ?? "—");
  if (result.final == null) return "—";
  if (result.adjustedPractical == null && !result.quarterRoundingUnavailable)
    return EduReportGrades.assessmentFinalForReport(result);
  if (result.exactFinal != null) return result.exactFinal;
  const text = gradeNumberText(result.final),
    threshold = result.threshold ?? 14;
  const wouldHideFinalFailure =
    result.passed === false &&
    result.final < threshold &&
    Number(text) >= threshold;
  return wouldHideFinalFailure ||
    (result.quarterRoundingUnavailable && Number(text) !== result.final)
    ? String(result.final)
    : text;
}

function gradeEditNoticeHtml() {
  return (
    '<div class="grade-edit-notice no-print"><span data-grade-edit-status role="status">فقط مشاهده</span>' +
    '<button type="button" class="ghost" data-grade-edit-action data-workspace-action="grade-toggle-edit" data-ui-tone="edit" data-ui-variant="soft" aria-pressed="false">' +
    (globalThis.EduIcons?.html("edit") || "") +
    "<span data-grade-edit-label>فعال‌کردن ویرایش</span></button></div>"
  );
}

function buildAssessmentEditor(c, l) {
  if (l.usage === "supplemental") return "";
  const context = assessmentContext.resolve(c, l, { refreshClean: true });
  if (context) {
    c = context.classroom;
    l = context.lesson;
  }
  const period = context?.period || workspace;
  const annual = period.scope === "academic-year";
  const general = l.gradingPolicy?.subjectType === "general";
  const stage =
    context?.stage ||
    (annual
      ? EduAcademicYearModel.slots.includes(assessmentSelectedStage)
        ? assessmentSelectedStage
        : "assessment-1"
      : assessmentSelectedStage);
  const mid = stage === "midterm";
  const students = getSortedStudents(c);
  const term =
    (period.termKind || academicTermKind(period.term)) === "second"
      ? "دوم"
      : "اول";
  const stageName = annual
    ? "ارزشیابی " + Number(stage.slice(-1)).toLocaleString("fa-IR")
    : (mid ? "میان‌ترم نوبت " : "پایان‌ترم نوبت ") + term;
  const inputField = (field) =>
    annual
      ? "assessment" +
        stage.slice(-1) +
        (field === "practical" ? "Practical" : "Theory")
      : mid
        ? field === "practical"
          ? "midtermPractical"
          : "midtermTheory"
        : field;
  const weights = assessmentWeights(l),
    passMark = general ? null : EduReportGrades.settings(l).passMin,
    weightText = (weight) =>
      (Number(weight.toFixed(6)) === weight ? "" : "≈ ") +
      weight.toLocaleString("fa-IR", { maximumFractionDigits: 6 }) +
      "٪";
  let html =
    '<div class="card assessment-editor gradebook" data-assessment-lesson="' +
    esc(l.id) +
    '" data-grade-edit-surface="' +
    esc(l.id) +
    '" data-grade-edit-class="' +
    esc(c.id) +
    '" data-grade-mode="view"><header class="gradebook-heading directory-overview-heading"><span class="gradebook-heading-icon directory-symbol" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M6 3h12v18H6V3ZM9 7h6M9 11h6M9 15h2m2 2 2 2 4-4"/></svg></span><div class="gradebook-heading-content dashboard-directory-copy"><div class="gradebook-title"><h3>' +
    esc(l.name) +
    "</h3>" +
    (passMark === null
      ? ""
      : '<span class="gradebook-pass-mark">حد قبولی <bdi>' +
        passMark.toLocaleString("fa-IR", { maximumSignificantDigits: 17 }) +
        "</bdi></span>") +
    '</div><p class="gradebook-meta"><span class="gradebook-method">' +
    (general
      ? "عمومی · یک نمره از ۲۰"
      : "کاردانش · عملی و تئوری · کتبی حداقل " +
        EduReportGrades.settings(l).theoryMin.toLocaleString("fa-IR")) +
    '</span></p></div><span class="gradebook-class-count lesson-count"><strong><bdi>' +
    students.length.toLocaleString("fa-IR") +
    "</bdi></strong> <span>هنرجو</span></span></header>" +
    (students.length ? gradeEditNoticeHtml() : "") +
    '<nav class="assessment-navigation assessment-term-navigation ui-tabs" aria-label="انتخاب مرحلهٔ نمره‌دهی">';
  for (const item of annual
    ? EduAcademicYearModel.slots.map((slot, index) => ({
        stage: slot,
        term: "",
        label: "ارزشیابی " + (index + 1).toLocaleString("fa-IR"),
      }))
    : [
        { term: "اول", stage: "midterm", label: "میان‌ترم اول" },
        { term: "اول", stage: "final", label: "پایان‌ترم اول" },
        { term: "دوم", stage: "midterm", label: "میان‌ترم دوم" },
        { term: "دوم", stage: "final", label: "پایان‌ترم دوم" },
      ])
    html +=
      '<button type="button" class="ui-tab" data-workspace-action="assessment-stage" data-term="' +
      item.term +
      '" data-stage="' +
      item.stage +
      '" aria-pressed="' +
      ((annual || term === item.term) && stage === item.stage) +
      '">' +
      item.label +
      "</button>";
  html +=
    '</nav><div class="gradebook-simple-search"><input type="search" data-assessment-search="" aria-label="جست‌وجوی دانش‌آموز" placeholder="جست‌وجوی دانش‌آموز…" autocomplete="off"></div><div class="assessment-stage-content">';
  if (context?.stale)
    html +=
      '<p class="muted" role="status">اطلاعات این مرحله تغییر کرده است؛ صفحه را دوباره بارگذاری و پیش‌نویس‌ها را بررسی کنید. پیش‌نویس‌های ذخیره‌نشده محفوظ‌اند.</p>';
  if (context?.period.closed)
    html +=
      '<p class="muted" role="status">این مرحله بسته است و نمرات آن فقط نمایش داده می‌شوند؛ سایر بخش‌های سال تحصیلی قابل استفاده‌اند.</p>';
  html +=
    '<section class="assessment-stage" aria-label="' +
    esc(stageName) +
    '"><div class="assessment-students">';
  if (!students.length)
    html +=
      '<div class="empty"><strong>هنوز دانش‌آموزی در کلاس نیست</strong><p>ابتدا از تب دانش‌آموزان، اعضای کلاس را اضافه کنید.</p></div>';
  for (const [index, st] of students.entries()) {
    const r = assessmentResult(l, st.id, stage);
    html +=
      '<article class="assessment-student" data-assessment-complete="' +
      r.complete +
      '" data-result-state="' +
      assessmentResultState(r) +
      '" data-assessment-name="' +
      esc(st.name) +
      '"><div class="gradebook-student"><span class="gradebook-number" aria-hidden="true">' +
      (index + 1).toLocaleString("fa-IR") +
      "</span><h4>" +
      esc(st.name) +
      '</h4></div><div class="assessment-inputs' +
      (general ? " general-inputs" : "") +
      '">' +
      (general
        ? ""
        : '<label><span class="assessment-field-heading"><span>عملی<small class="assessment-field-range">از ۲۰</small></span><small class="assessment-field-weight"><bdi>' +
          weightText(weights.practical) +
          "</bdi></small></span>" +
          assessmentContext.cell(c, l, st, inputField("practical"), {
            value: r.practical,
          }) +
          "</label>") +
      '<label><span class="assessment-field-heading"><span>' +
      (general ? "نمره" : "تئوری") +
      '<small class="assessment-field-range">از ۲۰</small></span>' +
      (general
        ? ""
        : '<small class="assessment-field-weight"><bdi>' +
          weightText(weights.theory) +
          "</bdi></small>") +
      "</span>" +
      assessmentContext.cell(c, l, st, inputField("theory"), {
        value: r.theory,
      }) +
      '</label></div><div class="gradebook-result"><span>' +
      (general ? "نمره ثبت‌شده" : "نتیجه") +
      '</span><strong data-assessment-final="' +
      esc(st.id) +
      '" data-stage="' +
      stage +
      '">' +
      esc(assessmentFinalText(r, general)) +
      "</strong>" +
      ' <span data-assessment-status title="' +
      esc(r.passed === false ? r.reason || "" : "") +
      '">' +
      esc(assessmentGradeStatus(r)) +
      "</span></div></article>";
  }
  return (
    html +
    '</div><p class="gradebook-no-results" role="status" hidden>دانش‌آموزی با این نام پیدا نشد.</p></section></div></div>'
  );
}
function assessmentResultState(result) {
  if (!result.complete) return "incomplete";
  if (result.passed === false) return "review";
  return result.passed === true ? "passed" : "complete";
}
function buildKardaneshSummary(c, l, sid) {
  if (l.assessmentScores) return annualAssessmentTable(c, l, sid);
  if (l.gradingPolicy) return courseUI.table(c, l, sid, false);
  return (
    '<div class="card"><h3>کاردانش — ' +
    esc(l.name) +
    '</h3><p>عملی ۷۰٪ + تئوری ۳۰٪؛ حد قبولی ۱۴ و کتبی حداقل ۱۰. وضعیت قبولی با محاسبه ده‌دهی دقیق تعیین می‌شود.</p><div class="table-scroll"><table><thead><tr><th>دانش‌آموز</th><th>عملی</th><th>تئوری</th><th>نهایی</th><th>وضعیت</th></tr></thead><tbody>' +
    getSortedStudents(sid ? { students: knownStudents(c) } : c)
      .filter((st) => !sid || st.id === sid)
      .map((st) => {
        const r = calcV24(c, l, st.id);
        return (
          "<tr><td>" +
          esc(st.name) +
          "</td><td>" +
          (r.practical ?? "—") +
          "</td><td>" +
          (r.theory ?? "—") +
          "</td><td>" +
          finalText(r) +
          "</td><td>" +
          gradeStatus(r) +
          "</td></tr>"
        );
      })
      .join("") +
    "</tbody></table></div></div>"
  );
}
function annualAssessmentTable(c, lesson, studentId = "", editable = false) {
  if (editable) return buildAssessmentEditor(c, lesson);
  const people = getSortedStudents(
    studentId ? { students: knownStudents(c) } : c,
  ).filter((student) => !studentId || student.id === studentId);
  const stages = EduReportGrades.stages(true);
  const general = lesson.gradingPolicy?.subjectType === "general";
  return (
    '<div class="card gradebook"><h3>' +
    esc(lesson.name) +
    '</h3><div class="table-scroll"><table><thead><tr><th scope="col">هنرجو</th>' +
    stages
      .map((stage) => '<th scope="col">' + esc(stage.label) + "</th>")
      .join("") +
    "</tr></thead><tbody>" +
    people
      .map((student) => {
        const result = gradingResults.academicYearAssessmentResult(
          lesson,
          student.id,
          workspaceAssessmentOptions(),
        );
        return (
          '<tr><th scope="row">' +
          esc(student.name) +
          "</th>" +
          result.components
            .map(
              (stage) =>
                "<td><strong>" +
                esc(assessmentFinalText(stage, general)) +
                "</strong><br><small>" +
                esc(gradeStatus(stage)) +
                "</small></td>",
            )
            .join("") +
          "</tr>"
        );
      })
      .join("") +
    "</tbody></table></div></div>"
  );
}

function refreshGradeResults(changes = null) {
  const affected =
    changes &&
    new Set(
      changes.map((item) => JSON.stringify([item.classId, item.lid, item.sid])),
    );
  const shouldRefresh = (source) =>
    !affected ||
    affected.has(
      JSON.stringify([source?.class, source?.lesson, source?.student]),
    );
  for (const el of document.querySelectorAll("[data-assessment-final]")) {
    const article = el.closest(".assessment-student"),
      source = article?.querySelector("[data-grade]")?.dataset;
    if (!shouldRefresh(source)) continue;
    const c = findClass(source?.class),
      l = getLessonObj(c, source?.lesson);
    if (!l) continue;
    const context = source?.assessmentContext
      ? assessmentContext.resolve(c, l)
      : null;
    const lesson = context?.lesson || l;
    const result = assessmentResult(
      lesson,
      el.dataset.assessmentFinal,
      el.dataset.stage,
    );
    const finalDisplay = assessmentFinalText(
      result,
      lesson.gradingPolicy?.subjectType === "general",
    );
    if (el.textContent !== finalDisplay) el.textContent = finalDisplay;
    article.dataset.assessmentComplete = String(result.complete);
    article.dataset.resultState = assessmentResultState(result);
    const status = article.querySelector("[data-assessment-status]");
    const statusText = assessmentGradeStatus(result);
    if (status.textContent !== statusText) status.textContent = statusText;
    status.title = result.passed === false ? result.reason || "" : "";
  }
  document.querySelectorAll("[data-kfinal]").forEach((el) => {
    const source = el.parentElement?.querySelector("[data-grade]")?.dataset;
    if (!shouldRefresh(source)) return;
    const c = findClass(source?.class || state.classId),
      l = getLessonObj(c, source?.lesson || state.lessonId);
    if (!l) return;
    const sid = el.dataset.kfinal,
      r = calcV24(c, l, sid);
    const finalDisplay = finalText(r);
    if (el.textContent !== finalDisplay) el.textContent = finalDisplay;
    const statusEl = el.parentElement?.querySelector("[data-kstatus]");
    const statusText = gradeStatus(r);
    if (statusEl && statusEl.textContent !== statusText)
      statusEl.textContent = statusText;
  });
  refreshPolicyResults(shouldRefresh);
  for (const root of document.querySelectorAll(".gradebook")) {
    const rows = [...root.querySelectorAll("[data-assessment-complete]")];
    const completed = rows.filter(
      (row) => row.dataset.assessmentComplete === "true",
    ).length;
    const progress = root.querySelector("[data-assessment-progress]");
    const text = root.querySelector("[data-assessment-progress-text]");
    if (progress) progress.value = completed;
    if (text) {
      const message =
        completed.toLocaleString("fa-IR") +
        " از " +
        rows.length.toLocaleString("fa-IR") +
        " تکمیل شده";
      if (text.textContent !== message) text.textContent = message;
    }
  }
  document.querySelectorAll("[data-grade]").forEach((input) => {
    if (!shouldRefresh(input.dataset)) return;
    if (assessmentContext.handles(input)) {
      assessmentContext.refreshInput(input);
      return;
    }
    const note = input.parentElement.querySelector(".grade-note"),
      item = drafts.get(inputKey(contextFromInput(input)));
    input.setAttribute("aria-invalid", item?.error ? "true" : "false");
    if (note) {
      const filled = input.value.trim() !== "";
      const message = item
        ? item.error || "در انتظار ذخیره"
        : filled
          ? "ذخیره شد"
          : "";
      if (note.textContent !== message) note.textContent = message;
      note.dataset.state = item
        ? item.error
          ? "error"
          : "pending"
        : filled
          ? "saved"
          : "idle";
    }
  });
  for (const row of document.querySelectorAll(
    ".gradebook .assessment-student",
  )) {
    if (!shouldRefresh(row.querySelector("[data-grade]")?.dataset)) continue;
    const notes = [...row.querySelectorAll(".grade-note")];
    row.dataset.editState = notes.some((note) => note.dataset.state === "error")
      ? "error"
      : notes.some((note) => note.dataset.state === "pending")
        ? "pending"
        : "saved";
  }
}

async function openBulkV24(lid) {
  const ensureCurrent = preserveAsyncTarget({ classScoped: true });
  await flushDrafts({ lessonScope: { classId: state.classId, lessonId: lid } });
  ensureCurrent();
  const c = getClassObj(state.schoolId, state.classId),
    l = getLessonObj(c, lid);
  if (!l) return;
  if (l.usage === "supplemental")
    throw Error(
      "زنگ مکمل دفتر نمرهٔ مستقل ندارد؛ نمرات را از درس مقصد ثبت کنید.",
    );
  if (l.gradeMode === "kardanesh") {
    showModal("نمرات ارزشیابی درس", buildKardaneshEditor(c, l));
    return;
  }
  if (l.gradingPolicy) {
    showModal("ثبت نمرات براساس قواعد درس", courseUI.table(c, l, null, true));
    return;
  }
  showModal("ثبت گروهی نمرات", buildLegacyUnitEditor(c, l));
}

function buildLegacyUnitEditor(c, l) {
  if (l.usage === "supplemental") return "";
  const students = getSortedStudents(c);
  let html =
    '<div data-grade-edit-surface="' +
    esc(l.id) +
    '" data-grade-edit-class="' +
    esc(c.id) +
    '" data-grade-mode="view">' +
    (students.length && l.poudmans.some((pod) => pod.units.length)
      ? gradeEditNoticeHtml()
      : "") +
    "<p>ورودی فارسی و انگلیسی؛ ذخیره خودکار با نمایش وضعیت. ثبت گروهی بر نمره جلسات اولویت دارد.</p>";
  for (const p of l.poudmans)
    for (const u of p.units)
      html +=
        '<div class="card"><h3>' +
        esc(p.name + " / " + u.name) +
        "</h3><table><thead><tr><th>دانش‌آموز</th><th>مستمر</th><th>پایانی</th></tr></thead><tbody>" +
        students
          .map(
            (st) =>
              "<tr><td>" +
              esc(st.name) +
              "</td><td>" +
              gradeCell(c, l, st, "m", {
                kind: "u",
                pid: p.id,
                uid: u.id,
                value: ownScoreRecord(u.unitScores, st.id)?.m,
              }) +
              "</td><td>" +
              gradeCell(c, l, st, "p", {
                kind: "u",
                pid: p.id,
                uid: u.id,
                value: ownScoreRecord(u.unitScores, st.id)?.p,
              }) +
              "</td></tr>",
          )
          .join("") +
        "</tbody></table></div>";
  return html + "</div>";
}
