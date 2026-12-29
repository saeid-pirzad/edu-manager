async function open(
  lid = "",
  seed,
  { editNames = false, assertCurrent = () => {} } = {},
) {
  assertCurrent();
  const activeForm = document.getElementById("courseEditor");
  if (saving || activeForm?.getAttribute("aria-busy") === "true") return false;
  if (
    activeForm &&
    activeForm.dataset.savedState !== recordEditorState(activeForm) &&
    !confirm("تغییرات درس ذخیره نشده‌اند؛ فرم دیگری باز شود؟")
  )
    return false;
  const requested = {
    workspace: api.context().id,
    classId: api.state().classId,
  };
  await api.flushDrafts({ strict: true });
  assertCurrent();
  if (saving) return false;
  if (
    requested.workspace !== api.context().id ||
    requested.classId !== api.state().classId
  )
    throw Error(
      "سال تحصیلی یا کلاس هنگام باز شدن فرم تغییر کرد؛ دوباره وارد تنظیمات درس شوید.",
    );
  const c = currentClass();
  if (!c) return;
  const original = c.lessons.find((l) => l.id === lid);
  if (lid && !original && !seed)
    throw Error("این درس دیگر در کلاس وجود ندارد؛ فهرست دروس را تازه کنید.");
  const l = seed || original || newCourseSeed();
  const context = { ...api.context() },
    history =
      original && api.courseHistory
        ? await api.courseHistory(c.id, original.id)
        : null;
  assertCurrent();
  if (
    requested.workspace !== api.context().id ||
    requested.classId !== api.state().classId ||
    context.revision !== api.context().revision
  )
    throw Error(
      "اطلاعات سال تحصیلی هنگام بررسی سوابق تغییر کرد؛ فرم درس را دوباره باز کنید.",
    );
  const locked =
    !!original &&
    (history?.hasGrades ||
      P.hasGrades(original) ||
      api
        .getDB()
        .sessions.some(
          (s) =>
            s.lessonId === lid &&
            s.classId === c.id &&
            P.sessionAffectsGrade(original, s),
        ));
  editing = null;
  api.showCourseClass();
  const panel = document.querySelector("#app .lesson-create");
  if (!panel) return false;
  editing = {
    pageState: { ...api.state() },
    context: { ...api.context() },
    classId: c.id,
    id: original?.id || null,
    seed: structuredClone(l),
    locked,
    usageLocked: courseUsageLocked(original, c, history),
  };
  const h = courseFormHtml(l, original, locked);
  const summary = panel.querySelector("summary");
  summary.querySelector("strong").textContent = original
    ? "مشاهدهٔ درس"
    : "درس جدید";
  summary.querySelector("small").textContent = original
    ? "مشخصات و شیوه نمره‌دهی"
    : "مشخصات درس را وارد کنید";
  panel.replaceChildren(summary);
  panel.insertAdjacentHTML("beforeend", h);
  panel.open = true;
  initializeCourseForm(l, { editNames });
  const form = panel.querySelector(".record-editor");
  (
    form.querySelector("[data-record-enable-edit]") ||
    form.querySelector("#course_name")
  ).focus({ preventScroll: true });
  panel.scrollIntoView({ block: "start", behavior: "smooth" });
}
function courseFormHtml(l, original, locked) {
  const p =
    l.gradingPolicy ||
    P.defaults(l.gradeMode === "kardanesh" ? "dual" : "modular", api.year());
  const newModular =
      (!original || l.usage === "supplemental") && !l.gradingPolicy,
    legacyUnit =
      !!original &&
      l.usage !== "supplemental" &&
      !l.gradingPolicy &&
      l.gradeMode !== "kardanesh",
    variedUnits = usesVariedUnitCounts(original);
  const info = P.identity(l, api.year(), currentClass());
  let h =
    '<form id="courseEditor" class="record-editor course-simple-editor" novalidate><div id="courseError" role="alert"></div><div class="course-grid course-basic-fields">';
  h +=
    select(
      "usage",
      "کاربرد در برنامه",
      [
        ["ordinary", "درس مستقل"],
        ["supplemental", "زنگ مکمل درس‌های دیگر"],
      ],
      l.usage === "supplemental" ? "supplemental" : "ordinary",
      original && editing?.usageLocked ? "disabled" : "",
    ) +
    input("name", "نام درس", l.name) +
    input("teacher", "نام دبیر (اختیاری)", l.teacher) +
    input(
      "periods",
      "زنگ در هفته",
      l.periodsPerWeek ?? 2,
      "text",
      'inputmode="numeric"',
    );
  h +=
    '</div><p id="courseSupplementalHelp" class="muted"' +
    (l.usage === "supplemental" ? "" : " hidden") +
    ">این زنگ در برنامهٔ هفتگی قرار می‌گیرد؛ هنگام تشکیل هر جلسه، درس مقصد همین کلاس را انتخاب می‌کنید. نمرات و گزارش‌ها برای درس مقصد ثبت می‌شوند.</p>";
  if (original && editing?.usageLocked)
    h +=
      '<p class="course-lock-note">کاربرد درس به‌دلیل سوابق جلسه، لغو جلسه یا نمره قابل تغییر نیست.</p>';
  const retainedMetadata = {
    year: info.year || api.year(),
    branch: info.branch || p.branch,
    authority: info.authority,
    circularNumber: p.circularNumber,
    circularDate: p.circularDate,
    reference: p.reference,
  };
  for (const [key, value] of Object.entries(retainedMetadata))
    h += `<input id="course_${key}" type="hidden" value="${esc(value ?? "")}">`;
  h +=
    '<fieldset id="coursePolicy" class="course-main-policy" ' +
    (locked ? "disabled" : "") +
    '><legend>نمره‌دهی درس</legend><div class="course-grid course-method-fields">';
  h += select(
    "subjectType",
    "نوع درس",
    [
      ["vocational", "تخصصی / مهارتی"],
      ["general", "عمومی — نمره مستقیم از ۲۰"],
    ],
    p.subjectType || "vocational",
  );
  h +=
    select(
      "method",
      "شیوه نمره‌دهی",
      [
        ["dual", "نظری و عملی"],
        ["modular", "پودمانی"],
        ...(legacyUnit ? [["legacy-unit", "واحدی قدیمی"]] : []),
      ],
      legacyUnit ? "legacy-unit" : p.method,
    ) +
    select(
      "modularScope",
      "ثبت نمره برای",
      [
        ["unit", "هر واحد کار — مستقل"],
        ["module", "خود پودمان — روش قبلی"],
      ],
      newModular || P.unitBased(p) ? "unit" : "module",
    ) +
    "</div>";
  if (locked)
    h +=
      '<p class="course-lock-note">برای حفظ نمرات این سال تحصیلی، روش و ساختار نمره‌دهی قابل تغییر نیست.</p>';
  if (legacyUnit)
    h +=
      '<p id="courseLegacyUnit" class="muted">هر واحد، نمرهٔ مستمر و پایانی از ۲۰ دارد. سهم مستمر ' +
      esc((l.weightMostamar ?? 40).toLocaleString("fa-IR")) +
      "٪ و سهم پایانی " +
      esc((l.weightPayani ?? 60).toLocaleString("fa-IR")) +
      "٪ است.</p>";
  const dual = P.dualSettings(p);
  h +=
    '<div id="courseDual" class="course-grid course-dual-fields">' +
    input(
      "practicalWeight",
      "سهم عملی (٪)",
      dual.practicalWeight,
      "text",
      'inputmode="decimal"',
    ) +
    input(
      "theoryWeight",
      "سهم نظری (٪) — خودکار",
      100 - dual.practicalWeight,
      "text",
      "readonly",
    ) +
    input(
      "passMin",
      "حداقل نمره قبولی",
      dual.passMin,
      "text",
      'inputmode="decimal"',
    ) +
    `<input id="course_theoryMin" type="hidden" value="${esc(dual.theoryMin)}"><input id="course_practicalMin" type="hidden" value="${esc(dual.practicalMin)}"></div>`;
  if (dual.theoryMin || dual.practicalMin)
    h +=
      '<p id="courseComponentMinimums" class="muted">حدنصاب‌های ثبت‌شدهٔ اجزا ' +
      esc(
        [
          ...(dual.practicalMin
            ? [
                "عملی " +
                  dual.practicalMin.toLocaleString("fa-IR", {
                    maximumSignificantDigits: 17,
                  }),
              ]
            : []),
          ...(dual.theoryMin
            ? [
                "نظری " +
                  dual.theoryMin.toLocaleString("fa-IR", {
                    maximumSignificantDigits: 17,
                  }),
              ]
            : []),
        ].join(" · "),
      ) +
      "</p>";
  h +=
    '<div id="courseModular" class="course-modular-fields"><div class="course-grid">' +
    input(
      "moduleMin",
      "حد قبولی هر پودمان",
      p.moduleMin,
      "text",
      'inputmode="decimal"',
    ) +
    select(
      "competencyMin",
      "حداقل سطح شایستگی",
      [
        [1, "سطح ۱"],
        [2, "سطح ۲"],
        [3, "سطح ۳"],
      ],
      p.competencyMin,
    ) +
    '<div id="courseAdvanced" class="course-structure-fields">';
  for (const key of ["mostamarMax", "continuousStep", "competencyFactor"])
    h += `<input id="course_${key}" type="hidden" value="${esc(p[key])}">`;
  h +=
    input(
      "podCount",
      "تعداد پودمان",
      l.poudmans.length || 5,
      "text",
      'inputmode="numeric"',
    ) +
    input(
      "unitCount",
      "واحد کار در هر پودمان",
      variedUnits ? "" : newModular ? 2 : p.unitCount,
      "text",
      'inputmode="numeric"' + (variedUnits ? ' placeholder="متفاوت"' : ""),
    ) +
    "</div>";
  if (variedUnits)
    h +=
      '<p class="muted">تعداد فعلی واحدها به ترتیب پودمان‌ها ' +
      esc(
        l.poudmans
          .map((pod) => pod.units.length.toLocaleString("fa-IR"))
          .join("، "),
      ) +
      " است. این کادر را برای یکسان‌سازی همهٔ پودمان‌ها پر کنید.</p>";
  if (p.method === "modular") {
    const range = P.moduleGradeRange(p);
    if (p.continuousStep !== 0.5 || !range.canPass)
      h +=
        '<p class="muted">گام مستمر ' +
        esc(
          range.usableStep.toLocaleString("fa-IR", {
            maximumSignificantDigits: 17,
          }),
        ) +
        " و سقف قابل ثبت " +
        esc(
          range.mostamarMax.toLocaleString("fa-IR", {
            maximumFractionDigits: 6,
          }),
        ) +
        " است." +
        (!range.canPass
          ? " برای رسیدن به قبولی، حدنصاب را حداکثر " +
            esc(
              range.maxGrade.toLocaleString("fa-IR", {
                maximumSignificantDigits: 17,
              }),
            ) +
            " وارد کنید."
          : "") +
        "</p>";
  }
  h += "</div></div></fieldset>";
  if (P.inactiveAssessments(l).length || l.excludedAssessmentScores?.length)
    h +=
      '<p class="muted">این درس نمره‌هایی از روش قبلی دارد. آن سوابق در فایل پشتیبان حفظ می‌شوند و محاسبهٔ دفتر نمره با روش فعلی انجام می‌شود.</p>';
  h +=
    '<div class="record-editor-context course-editor-status"><p class="muted">این تعریف در سال تحصیلی جاری استفاده می‌شود.</p></div><div class="record-editor-actions create-panel-footer"><button type="submit" data-mutating="1">' +
    (original ? "ذخیره تغییرات" : "ثبت درس") +
    '</button><button type="button" class="ghost" data-course-cancel>انصراف</button></div></form>';
  return h;
}
function initializeCourseForm(l, { editNames = false } = {}) {
  const form = document.getElementById("courseEditor");
  form.dataset.courseBound = "1";
  bindCourseFormEvents(form);
  if (editNames) prepareStructureNameEditor(l);
  toggleMethod();
  if (api.context().readOnly) {
    form
      .querySelectorAll("input,select,textarea,button[type=submit]")
      .forEach((el) => {
        setControlDisabled(el, true);
      });
    const note = document.createElement("p");
    note.className = "course-readonly-note";
    note.textContent = api.context().closed
      ? "سال تحصیلی بسته است؛ اطلاعات فقط نمایش داده می‌شوند. ویرایش پس از بازگشایی سال تحصیلی امکان‌پذیر است."
      : "اطلاعات فعلاً فقط خواندنی‌اند؛ پیام وضعیت ذخیره‌سازی را بررسی و صفحه را بازخوانی کنید.";
    form.querySelector(".record-editor-context").append(note);
  }
  const openedEditing = editing;
  initializeRecordEditAccess(form, {
    enabled: !editing?.id,
    onEnable: () => {
      const summary = form.closest(".lesson-create")?.querySelector("summary");
      if (summary) {
        summary.querySelector("strong").textContent = "ویرایش درس";
        summary.querySelector("small").textContent = "اصلاح مشخصات همین درس";
      }
    },
    validate: () => {
      writable();
      if (
        editing !== openedEditing ||
        editing.context.id !== api.context().id ||
        editing.context.revision !== api.context().revision ||
        editing.classId !== api.state().classId
      )
        throw Error(
          "کلاس یا اطلاعات درس تغییر کرده است؛ فرم را دوباره باز کنید.",
        );
    },
  });
  rememberRecordEditor(form);
}
