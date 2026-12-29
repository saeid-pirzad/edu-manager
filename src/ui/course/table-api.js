const selectedGradeModules = new Map();
const selectedGradeUnits = new Map();
function moduleSelectionKey(c, l) {
  return JSON.stringify([api.context().id, c.id, l.id]);
}
function gradebookStudents(c, studentId) {
  return api
    .students(studentId ? { students: api.knownStudents(c) } : c)
    .filter((student) => !studentId || student.id === studentId);
}
function modularGradebookContext(control) {
  const gradebook = control.closest(".modular-gradebook");
  if (!gradebook) return null;
  const {
      moduleClass,
      moduleLesson,
      moduleSelectionKey: key,
    } = gradebook.dataset,
    classroom = api.findClass(moduleClass),
    lesson = classroom?.lessons.find((item) => item.id === moduleLesson),
    panel = gradebook.querySelector("[data-module-panel]");
  if (
    lesson?.gradingPolicy?.method !== "modular" ||
    !panel ||
    moduleSelectionKey(classroom, lesson) !== key
  )
    return null;
  return { gradebook, classroom, lesson, panel, key };
}
function gradebookSelectedUnit(pod, key) {
  return (
    pod.units.find(
      (unit) => unit.id === selectedGradeUnits.get(key + "|" + pod.id),
    ) || pod.units[0]
  );
}
function replaceModularGradePanel(
  { gradebook, classroom, lesson, panel },
  pod,
  unit,
) {
  const students = gradebookStudents(
    classroom,
    gradebook.dataset.moduleStudent,
  );
  panel.outerHTML = modularGradePanel(classroom, lesson, students, pod, unit);
  gradebook.querySelector("[data-assessment-search]").value = "";
  gradebook.querySelector(".gradebook-no-results").hidden = true;
  api.lockControls();
}
function selectGradeModule(control) {
  const context = modularGradebookContext(control);
  const pod = context?.lesson.poudmans.find(
    (item) => item.id === control.value,
  );
  if (!pod || context.panel.dataset.modulePanel === pod.id) return;
  selectedGradeModules.set(context.key, pod.id);
  const unit = P.unitBased(context.lesson.gradingPolicy)
    ? gradebookSelectedUnit(pod, context.key)
    : null;
  for (const picker of context.gradebook.querySelectorAll("[data-unit-picker]"))
    picker.hidden = picker.dataset.unitModule !== pod.id;
  replaceModularGradePanel(context, pod, unit);
}
function selectGradeUnit(control) {
  const context = modularGradebookContext(control);
  if (
    !context ||
    !P.unitBased(context.lesson.gradingPolicy) ||
    context.panel.dataset.modulePanel !== control.dataset.unitModule
  )
    return;
  const pod = context.lesson.poudmans.find(
      (item) => item.id === control.dataset.unitModule,
    ),
    unit = pod?.units.find((item) => item.id === control.value);
  if (!unit) return;
  selectedGradeUnits.set(context.key + "|" + pod.id, unit.id);
  replaceModularGradePanel(context, pod, unit);
}
function modularStudent(c, l, st, pod, unit, range) {
  const policy = l.gradingPolicy;
  const score = ownScoreRecord(
    unit ? unit.competencyScores : pod.podScores,
    st.id,
  );
  const result = P.moduleResult(policy, score);
  const kind = unit ? "unit" : "pod";
  const resultKey = esc([pod.id, ...(unit ? [unit.id] : []), st.id].join("|"));
  return (
    '<article class="assessment-student" data-result-state="' +
    (!result.complete ? "incomplete" : result.passed ? "passed" : "review") +
    '" data-assessment-name="' +
    esc(st.name) +
    '"><div class="gradebook-student"><h4 title="' +
    esc(st.name) +
    '">' +
    esc(st.name) +
    '</h4></div><div class="assessment-inputs"><label><span>مستمر <small>از ' +
    range.mostamarMax.toLocaleString("fa-IR", { maximumFractionDigits: 6 }) +
    (range.mostamarMax > 0 && range.usableStep !== 0.5
      ? " · گام " +
        range.usableStep.toLocaleString("fa-IR", { maximumFractionDigits: 6 })
      : "") +
    "</small></span>" +
    api.gradeCell(c, l, st, "m", {
      kind,
      pid: pod.id,
      ...(unit ? { uid: unit.id } : {}),
      value: score.m,
    }) +
    "</label><label><span>شایستگی <small>۱، ۲ یا ۳</small></span>" +
    api.gradeCell(c, l, st, "c", {
      kind,
      pid: pod.id,
      ...(unit ? { uid: unit.id } : {}),
      value: score.c,
    }) +
    '</label></div><div class="gradebook-result"><span>' +
    (unit ? "نمره واحد کار" : "نمره پودمان") +
    (range.maxGrade < 20
      ? " · سقف " +
        range.maxGrade.toLocaleString("fa-IR", { maximumFractionDigits: 9 })
      : "") +
    "</span><strong data-" +
    kind +
    '-final="' +
    resultKey +
    '">' +
    api.finalText(result) +
    "</strong><span data-" +
    kind +
    '-status="' +
    resultKey +
    '" title="' +
    esc(result.passed === false ? result.reason || "" : "") +
    '">' +
    esc(api.status(result, { compact: true })) +
    "</span></div></article>"
  );
}
function modularGradePanel(c, l, students, pod, unit) {
  const range = P.moduleGradeRange(l.gradingPolicy),
    rows =
      '<div class="assessment-students">' +
      students
        .map((student) => modularStudent(c, l, student, pod, unit, range))
        .join("") +
      "</div>";
  return (
    '<section class="module-panel" data-module-panel="' +
    esc(pod.id) +
    '" aria-label="' +
    esc(pod.name) +
    '">' +
    (unit
      ? '<section data-unit-panel="' +
        esc(unit.id) +
        '" aria-label="' +
        esc(unit.name) +
        '"><h4 class="unit-gradebook-title">' +
        esc(pod.name + " · " + unit.name) +
        "</h4>" +
        rows +
        "</section>"
      : rows) +
    "</section>"
  );
}
function modularGradebook(c, l, students, studentId = "") {
  const key = moduleSelectionKey(c, l);
  const selected =
    l.poudmans.find((p) => p.id === selectedGradeModules.get(key)) ||
    l.poudmans[0];
  const policy = l.gradingPolicy;
  const unitBased = P.unitBased(policy);
  let h =
    '<div class="card gradebook modular-gradebook module-simple' +
    (unitBased ? " unit-gradebook" : "") +
    '" data-module-selection-key="' +
    esc(key) +
    '" data-module-class="' +
    esc(c.id) +
    '" data-module-lesson="' +
    esc(l.id) +
    '" data-module-student="' +
    esc(studentId || "") +
    '" data-grade-edit-surface="' +
    esc(l.id) +
    '" data-grade-edit-class="' +
    esc(c.id) +
    '" data-grade-mode="view"><header class="module-simple-heading gradebook-heading directory-overview-heading"><span class="directory-symbol" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M6 3h12v18H6V3ZM9 7h6M9 11h6M9 15h2m2 2 2 2 4-4"/></svg></span><div class="dashboard-directory-copy"><div class="gradebook-title"><h3>' +
    esc(l.name) +
    '</h3><span class="gradebook-pass-mark">حد قبولی <bdi>' +
    policy.moduleMin.toLocaleString("fa-IR", { maximumSignificantDigits: 17 }) +
    "</bdi></span></div><p>" +
    (unitBased ? "پودمانی · واحد کار" : "پودمانی · مستمر و شایستگی") +
    '</p></div><span class="lesson-count"><strong>' +
    students.length.toLocaleString("fa-IR") +
    "</strong> <span>هنرجو</span></span></header>" +
    (students.length && selected ? api.gradeEditNoticeHtml?.() || "" : "");
  h +=
    '<div class="module-toolbar"><select data-module-picker aria-label="انتخاب پودمان">' +
    l.poudmans
      .map(
        (pod, index) =>
          '<option value="' +
          esc(pod.id) +
          '"' +
          (pod.id === selected?.id ? " selected" : "") +
          ">" +
          (index + 1).toLocaleString("fa-IR") +
          " · " +
          esc(pod.name) +
          "</option>",
      )
      .join("") +
    "</select>";
  if (unitBased)
    for (const pod of l.poudmans) {
      const selectedUnit = gradebookSelectedUnit(pod, key);
      h +=
        '<select data-unit-picker data-unit-module="' +
        esc(pod.id) +
        '" aria-label="انتخاب واحد کار در ' +
        esc(pod.name) +
        '"' +
        (pod.id === selected?.id ? "" : " hidden") +
        ">" +
        pod.units
          .map(
            (unit, index) =>
              '<option value="' +
              esc(unit.id) +
              '"' +
              (unit.id === selectedUnit?.id ? " selected" : "") +
              ">" +
              (index + 1).toLocaleString("fa-IR") +
              " · " +
              esc(unit.name) +
              "</option>",
          )
          .join("") +
        "</select>";
    }
  h +=
    '<input type="search" data-assessment-search="" aria-label="جست‌وجوی دانش‌آموز" placeholder="جست‌وجوی دانش‌آموز…" autocomplete="off"></div>';
  if (unitBased)
    h +=
      '<p class="unit-gradebook-hint">نمرات هر واحد کار مستقل ثبت می‌شوند.</p>';
  if (!students.length)
    h += '<div class="empty">ابتدا دانش‌آموزان کلاس را اضافه کنید.</div>';
  if (selected)
    h += modularGradePanel(
      c,
      l,
      students,
      selected,
      unitBased ? gradebookSelectedUnit(selected, key) : null,
    );
  return (
    h +
    '<p class="gradebook-no-results" role="status" hidden>دانش‌آموزی با این نام پیدا نشد.</p></div>'
  );
}

function table(c, l, sid, editable = false) {
  if (l.usage === "supplemental") return "";
  if (l.assessmentScores && l.gradeMode === "kardanesh")
    return api.assessmentTable(c, l, sid, editable);
  const policy = l.gradingPolicy;
  if (!policy) return "";
  const students = gradebookStudents(c, sid);
  if (editable && policy.method === "modular")
    return modularGradebook(c, l, students, sid);
  const moduleScope =
    policy.method === "modular"
      ? ' data-module-class="' +
        esc(c.id) +
        '" data-module-lesson="' +
        esc(l.id) +
        '"'
      : "";
  let h =
    '<div class="card course-grades"' +
    moduleScope +
    (editable
      ? ' data-grade-edit-surface="' +
        esc(l.id) +
        '" data-grade-edit-class="' +
        esc(c.id) +
        '" data-grade-mode="view"'
      : "") +
    "><h3>" +
    esc(l.name) +
    "</h3>" +
    (editable && students.length ? api.gradeEditNoticeHtml?.() || "" : "") +
    "<p>" +
    esc(P.describe(l)) +
    "</p><p>ابلاغیه " +
    esc(policy.circularNumber || "ثبت نشده") +
    " | " +
    esc(policy.circularDate) +
    " | " +
    esc(policy.reference) +
    "</p><p>حضور و امتیازهای جلسه به نمره رسمی اضافه نمی‌شوند.</p>";
  if (!policy.confirmed)
    h +=
      '<p class="course-warning">نتایج براساس قواعد پیش‌نویس هستند؛ پیش از بستن کارنامه، قواعد را با ابلاغیه تطبیق دهید.</p>';
  if (editable)
    h +=
      '<div class="grades-intro"><span>ثبت نمرات رسمی</span><p>نمره هر دانش‌آموز را در ستون مربوط وارد کنید؛ وضعیت ذخیره زیر هر ورودی نمایش داده می‌شود.</p><small>' +
      students.length.toLocaleString("fa-IR") +
      " دانش‌آموز</small></div>";
  if (!students.length)
    return (
      h +
      '<div class="empty"><strong>دانش‌آموزی برای نمایش نیست</strong><p>برای ثبت نمره، ابتدا اعضای کلاس را از تب دانش‌آموزان اضافه کنید.</p></div></div>'
    );
  if (policy.subjectType === "general") {
    h +=
      '<div class="table-scroll"><table><thead><tr><th>دانش‌آموز</th><th>نمره از ۲۰</th><th>وضعیت</th></tr></thead><tbody>';
    for (const st of students) {
      const r = api.calc(c, l, st.id);
      h +=
        "<tr><td>" +
        esc(st.name) +
        "</td><td>" +
        (editable
          ? api.gradeCell(c, l, st, "theory", { value: r.theory })
          : api.finalText(r)) +
        "</td><td>" +
        esc(api.status(r)) +
        "</td></tr>";
    }
    return h + "</tbody></table></div></div>";
  }
  if (policy.method === "dual") {
    h +=
      '<div class="table-scroll"><table><thead><tr><th>هنرجو</th><th>عملی</th><th>نظری</th><th>نهایی</th><th>نتیجه و دلیل</th></tr></thead><tbody>';
    for (const st of students) {
      const r = api.calc(c, l, st.id);
      h +=
        "<tr><td>" +
        esc(st.name) +
        "</td><td>" +
        (editable
          ? api.gradeCell(c, l, st, "practical", {
              value: r.practical,
            })
          : (r.practical ?? "—")) +
        "</td><td>" +
        (editable
          ? api.gradeCell(c, l, st, "theory", { value: r.theory })
          : (r.theory ?? "—")) +
        '</td><td data-kfinal="' +
        st.id +
        '">' +
        api.finalText(r) +
        '</td><td data-kstatus="' +
        st.id +
        '">' +
        esc(api.status(r)) +
        "</td></tr>";
    }
    return h + "</tbody></table></div></div>";
  }
  if (P.unitBased(policy)) {
    for (const pod of l.poudmans) {
      h += '<section class="unit-report-module"><h4>' + esc(pod.name) + "</h4>";
      for (const unit of pod.units) {
        h +=
          "<h5>" +
          esc(unit.name) +
          '</h5><div class="table-scroll"><table><thead><tr><th>هنرجو</th><th>مستمر از ' +
          policy.mostamarMax +
          "</th><th>شایستگی ۱ / ۲ / ۳</th><th>نمره واحد کار</th><th>نتیجه و دلیل</th></tr></thead><tbody>";
        for (const st of students) {
          const score = ownScoreRecord(unit.competencyScores, st.id);
          const result = P.moduleResult(policy, score);
          const key = esc([pod.id, unit.id, st.id].join("|"));
          h +=
            "<tr><td>" +
            esc(st.name) +
            "</td><td>" +
            (score.m ?? "—") +
            "</td><td>" +
            (score.c ?? "—") +
            '</td><td data-unit-final="' +
            key +
            '">' +
            api.finalText(result) +
            '</td><td data-unit-status="' +
            key +
            '">' +
            esc(api.status(result)) +
            "</td></tr>";
        }
        h += "</tbody></table></div>";
      }
      h += "</section>";
    }
    return h + "</div>";
  }
  for (const pod of l.poudmans) {
    h +=
      "<h4>" +
      esc(pod.name) +
      "</h4><p>" +
      pod.units.map((u) => esc(u.name)).join(" / ") +
      '</p><div class="table-scroll"><table><thead><tr><th>هنرجو</th><th>مستمر از ' +
      policy.mostamarMax +
      "</th><th>شایستگی ۱ / ۲ / ۳</th>" +
      "<th>نمره پودمان</th><th>نتیجه و دلیل</th></tr></thead><tbody>";
    for (const st of students) {
      const g = ownScoreRecord(pod.podScores, st.id),
        r = P.moduleResult(policy, g);
      h +=
        `<tr><td>${esc(st.name)}</td><td>` +
        (editable
          ? api.gradeCell(c, l, st, "m", {
              kind: "pod",
              pid: pod.id,
              value: g.m,
            })
          : (g.m ?? "—")) +
        "</td><td>" +
        (editable
          ? api.gradeCell(c, l, st, "c", {
              kind: "pod",
              pid: pod.id,
              value: g.c,
            })
          : (g.c ?? "—")) +
        "</td>";
      h += `<td data-pod-final="${pod.id}|${st.id}">${api.finalText(r)}</td><td data-pod-status="${pod.id}|${st.id}">${esc(api.status(r))}</td></tr>`;
    }
    h += "</tbody></table></div>";
  }
  return h + "</div>";
}
installCourseTableEvents();
return {
  renderCreate,
  activateCreate,
  cancelEditor,
  preserveEditor,
  restoreEditor,
  open,
  openNames,
  save,
  add,
  copy,
  gate,
  table,
  toggleMethod,
  toggleBranch,
  error,
};
