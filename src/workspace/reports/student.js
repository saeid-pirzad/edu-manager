function openKarnamehStudent(classId, studentId = "") {
  assertWorkspaceReadable();
  const found = findClassById(classId);
  const people = found
    ? [
        ...knownStudents(found.classObj),
        ...db.sessions
          .filter(
            (session) =>
              session.schoolId === found.school.id &&
              session.classId === classId,
          )
          .flatMap((session) => session.roster || []),
        ...(window.EduStudentReports?.getStudents?.(found.school.id, classId) ||
          []),
      ]
    : [];
  if (
    !found ||
    (studentId && !people.some((student) => student.id === studentId))
  )
    throw Error(
      "هنرجو یا کلاس دیگر در دسترس نیست؛ کارنامه را دوباره انتخاب کنید.",
    );
  karnamehFilter = { schoolId: found.school.id, classId, studentId };
  window.EduStudentReports?.invalidate();
  state.view = "reports";
  state.reportTab = "karnameh";
  closeModal();
  render();
}

function validateFrozenReport(report) {
  return EduFrozenReportValidator.validate(report, {
    assertSafeDataTree,
    isDataObject,
    isSafeRecordId,
    weightedKardanesh,
    gradePolicy: EduPolicy,
    academicGrades: EduReportGrades,
  });
}

function frozenLessonRows(
  lesson,
  { independent = false, roundedAssessments = false, archived = false } = {},
) {
  if (lesson.policy?.method === "modular" && lesson.modules?.length)
    return (
      "<tr><td>" +
      esc(lesson.name) +
      '</td><td colspan="4">' +
      modularReportGrades(lesson.modules, lesson, { independent }) +
      "</td><td>" +
      (EduPolicy.unitBased(lesson.policy)
        ? "ارزشیابی مستقل واحدهای کار"
        : independent
          ? "ارزشیابی مستقل پودمان‌ها"
          : esc(gradeStatus(lesson))) +
      "</td></tr>"
    );
  const dual = lesson.mode === "kardanesh";
  const general = lesson.policy?.subjectType === "general";
  const annual = lesson.assessments?.version === 2;
  const practicalPresentation = EduReportGrades.practicalPresentation(
    { gradingPolicy: lesson.policy },
    roundedAssessments && annual,
  );
  const stages = annual
    ? [0, 1, 2, 3]
    : dual
      ? ["midterm", "final"]
      : ["final"];
  return stages
    .filter((stage) => {
      if (!archived || !annual) return true;
      const saved = lesson.assessments.stages[stage];
      return saved.practical != null || saved.theory != null;
    })
    .map((stage) => {
      const saved = annual
        ? lesson.assessments.stages[stage]
        : dual
          ? lesson.assessments?.[stage] || (stage === "final" ? lesson : null)
          : lesson;
      const result =
        roundedAssessments && dual && annual && saved
          ? EduReportGrades.withAssessmentPrecision(saved, lesson.policy)
          : saved;
      const practical = result
        ? general
          ? null
          : dual
            ? roundedAssessments
              ? EduReportGrades.practicalForResult(result, {
                  display: true,
                  ...practicalPresentation,
                })
              : result.practical
            : lesson.payani
        : null;
      const theory = result ? (dual ? result.theory : lesson.mostamar) : null;
      return (
        "<tr><td>" +
        esc(lesson.name) +
        "</td><td>" +
        (annual
          ? "ارزشیابی " + (stage + 1).toLocaleString("fa-IR")
          : dual
            ? stage === "midterm"
              ? "میان‌ترم"
              : "پایان‌ترم"
            : "—") +
        "</td><td>" +
        esc(practical ?? "—") +
        "</td><td>" +
        esc(theory ?? "—") +
        "</td><td>" +
        (result
          ? general
            ? esc(theory ?? "—")
            : (EduReportGrades.assessmentFinalForReport(
                result,
                finalText,
                practicalPresentation,
              ) ?? "—")
          : "—") +
        "</td><td>" +
        esc(
          result
            ? lesson.policy || dual
              ? gradeStatus(
                  stage === "final"
                    ? { ...result, reason: lesson.reason || result.reason }
                    : result,
                )
              : archived && result.final == null
                ? "نمره ناقص"
                : "ثبت نهایی"
            : "ثبت نشده در نسخه قدیمی",
        ) +
        "</td></tr>"
      );
    })
    .join("");
}

async function showFrozenReport(id) {
  const ensureCurrent = preserveAsyncTarget(),
    origin = workspace.id,
    sourceConnection = connection;
  const report = await readRecord("reports", id);
  ensureCurrent();
  if (connection !== sourceConnection)
    throw Error("اتصال بانک هنگام خواندن کارنامه تغییر کرده است.");
  if (!report) throw Error("کارنامه ثابت موجود نیست.");
  if (report.workspace !== origin)
    throw Error("این کارنامه متعلق به سال تحصیلی انتخاب‌شده نیست.");
  validateFrozenReport(report);
  const independent = report.gradeAggregation === "none";
  const roundedAssessments = report.assessmentRounding === "quarter-up";
  showModal(
    "کارنامه نهایی ثابت",
    '<div class="frozen-report"><header class="frozen-report-heading"><h2>' +
      esc(report.year + (report.term ? " / " + report.term : "")) +
      "</h2><p>نسخه ثابت ثبت‌شده در " +
      esc(new Date(report.at).toLocaleString("fa-IR")) +
      '</p><button data-workspace-action="print">چاپ / PDF</button></header>' +
      report.classes
        .map(
          (c) =>
            '<section class="frozen-class"><h3>' +
            esc(c.school + " / " + c.name) +
            "</h3>" +
            c.students
              .map(
                (st) =>
                  '<article class="frozen-student"><h4>' +
                  esc(st.name) +
                  (st.membership === "archived"
                    ? ' <small class="muted">· هنرجوی بایگانی‌شده</small>'
                    : "") +
                  '</h4><div class="table-scroll"><table><thead><tr><th>درس</th><th>مرحله</th><th>عملی / پایانی</th><th>نظری / مستمر</th><th>' +
                  (independent ? "نتیجه" : "میانگین / نتیجه") +
                  "</th><th>وضعیت</th></tr></thead><tbody>" +
                  st.lessons
                    .map((lesson) =>
                      frozenLessonRows(lesson, {
                        independent,
                        roundedAssessments,
                        archived: st.membership === "archived",
                      }),
                    )
                    .join("") +
                  "</tbody></table></div>" +
                  (!independent &&
                  st.lessons.some(
                    (lesson) => !EduPolicy.unitBased(lesson.policy),
                  )
                    ? '<p class="frozen-average">' +
                      (st.lessons.some((lesson) =>
                        EduPolicy.unitBased(lesson.policy),
                      )
                        ? "میانگین دروس دارای نمرهٔ نهایی: "
                        : "میانگین نهایی: ") +
                      (Number.isFinite(st.average)
                        ? gradeNumberText(st.average)
                        : "—") +
                      "</p>"
                    : "") +
                  "</article>",
              )
              .join("") +
            "</section>",
        )
        .join("") +
      "</div>",
  );
}

function averageLabel(results) {
  results = results.filter(
    (result) => !result.unitBased && !result.modules && !result.components,
  );
  const numeric = results.filter((r) => Number.isFinite(r.final));
  const missing = results.filter(
    (r) => r.complete === false || (r.final == null && r.passed !== false),
  ).length;
  const remedial = results.filter((r) => r.passed === false).length;
  const pending = missing || numeric.length !== results.length;
  const average = numeric.length
    ? numeric.reduce((n, r) => n + r.final, 0) / numeric.length
    : null;
  const details = [
    missing ? missing + " درس با ورود ناقص" : "",
    remedial ? remedial + " درس نیازمند جبران" : "",
  ].filter(Boolean);
  return {
    applicable: results.length > 0,
    average,
    missing,
    remedial,
    label:
      (pending ? "میانگین ساده موقت" : "میانگین ساده دروس") +
      (details.length ? " (" + details.join("؛ ") + ")" : ""),
  };
}
function scoreSource(c, l, p, u, sid, field) {
  if (ownScoreRecord(u.unitScores, sid)[field] != null)
    return "ثبت گروهی (اولویت بالاتر)";
  const type = field === "m" ? "mostamar" : "payani";
  const x = db.sessions
    .filter(
      (x) =>
        x.classId === c.id &&
        x.lessonId === l.id &&
        x.poudmanId === p.id &&
        x.unitId === u.id &&
        x.scores.some((sc) => sc.studentId === sid && sc.type === type),
    )
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        b.period - a.period ||
        b.id.localeCompare(a.id),
    )[0];
  return x ? "جلسه " + faDate(x.date) + " / زنگ " + (x.period + 1) : "ثبت نشده";
}

function gradeReportStatus(result, label) {
  if (result.unitBased || Array.isArray(result.modules)) {
    const complete = result.complete === true;
    const items = result.unitBased ? "واحدهای کار" : "پودمان‌ها";
    return (
      '<span class="report-grade-status is-' +
      (complete ? "complete" : "pending") +
      '">' +
      (complete ? items + " تکمیل شده" : items + " در حال تکمیل") +
      "</span>"
    );
  }
  const tone =
    result.complete === false ||
    (result.final == null && result.passed !== false)
      ? "pending"
      : result.passed === false
        ? "remedial"
        : result.passed === true
          ? "passed"
          : "complete";
  return (
    '<span class="report-grade-status is-' +
    tone +
    '">' +
    esc(label) +
    "</span>"
  );
}

function assessmentOverviewCell(lesson, sid, parts = null, classId = "") {
  const general = lesson.gradingPolicy?.subjectType === "general";
  const annual = !!lesson.assessmentScores;
  const practicalPresentation = EduReportGrades.practicalPresentation(
    lesson,
    annual && useWorkspaceAssessmentRounding(parts?.[0]?.period),
  );
  const stages = annual
    ? EduAcademicYearModel.slots.map((stage) => ({ term: "", stage }))
    : parts
      ? ["اول", "دوم"].flatMap((term) =>
          ["midterm", "final"].map((stage) => ({ term, stage })),
        )
      : ["midterm", "final"].map((stage) => ({ term: "", stage }));
  return (
    '<div class="report-assessment-stages' +
    (general ? " report-assessment-general" : "") +
    '"><div class="report-mobile-score-heading" aria-hidden="true"><span>مرحله</span><div>' +
    (general ? "" : "<span>عملی</span><span>نظری</span>") +
    "<span>نتیجه</span></div></div>" +
    stages
      .map(({ term, stage }) => {
        const source = annual
          ? lesson
          : parts
            ? parts
                .find((part) => part.period.term === term)
                ?.data.schools.flatMap((school) => school.classes)
                .find((classroom) => classroom.id === classId)
                ?.lessons.find((item) => item.id === lesson.id)
            : lesson;
        if (source && parts) assertCompatibleTermLessons(lesson, source);
        const result = source
          ? assessmentResult(
              source,
              sid,
              stage,
              annual ? parts?.[0]?.period : undefined,
            )
          : { practical: null, theory: null, final: null, complete: false };
        return (
          '<div class="report-lesson-stage"><span class="report-stage-title">' +
          (annual
            ? "ارزشیابی " + stage.slice(-1)
            : stage === "midterm"
              ? "میان‌ترم"
              : "پایان‌ترم") +
          (term ? " " + term : "") +
          '</span><div class="report-stage-values">' +
          (general
            ? ""
            : '<span><span class="report-score-label">عملی</span> <b>' +
              esc(
                EduReportGrades.practicalForResult(result, {
                  display: true,
                  ...practicalPresentation,
                }) ?? "—",
              ) +
              '</b></span><span><span class="report-score-label">نظری</span> <b>' +
              esc(result.theory ?? "—") +
              "</b></span>") +
          '<span><span class="report-score-label">' +
          (general ? "نمره" : "میانگین") +
          "</span> <strong>" +
          (general
            ? esc(result.theory ?? "—")
            : (EduReportGrades.assessmentFinalForReport(
                result,
                finalText,
                practicalPresentation,
              ) ?? "—")) +
          "</strong></span></div></div>"
        );
      })
      .join("") +
    "</div>"
  );
}

function karnamehLessons(parts, schoolId, classroom) {
  const lessons = new Map(
    classroom.lessons.map((lesson) => [lesson.id, lesson]),
  );
  for (const part of parts)
    for (const lesson of part.data.schools
      .find((school) => school.id === schoolId)
      ?.classes.find((item) => item.id === classroom.id)?.lessons || [])
      if (!lessons.has(lesson.id)) lessons.set(lesson.id, lesson);
  return [...lessons.values()].filter(
    (lesson) => lesson.usage !== "supplemental",
  );
}

// Both live and immutable reports use the same module rows. Older frozen
// reports have results only: absent component inputs stay absent, never inferred.
function modularReportGrades(modules, result, { independent = false } = {}) {
  const unitBased =
    result.unitBased === true || EduPolicy.unitBased(result.policy);
  const gradeRow = (item, unit = false) =>
    '<div class="report-module-row' +
    (unit ? " report-unit-row" : "") +
    '" data-' +
    (unit ? "unit" : "module") +
    '-id="' +
    esc(item.id) +
    '"><span class="report-module-title">' +
    esc(item.name) +
    '</span><div class="report-stage-values"><span><span class="report-score-label">مستمر</span><b>' +
    esc(item.inputs?.m ?? "—") +
    '</b></span><span><span class="report-score-label">شایستگی</span><b>' +
    esc(item.inputs?.c ?? "—") +
    '</b></span><span><span class="report-score-label">نتیجه</span><strong>' +
    finalText(item) +
    "</strong>" +
    (unit || independent
      ? '<small class="report-unit-status">' +
        esc(gradeStatus(item)) +
        "</small>"
      : "") +
    "</span></div></div>";
  return (
    '<div class="report-modular-grades"><section class="report-modular-course"><div class="report-mobile-score-heading" aria-hidden="true"><span>' +
    (unitBased ? "واحد کار" : "پودمان") +
    "</span><div><span>مستمر</span><span>شایستگی</span><span>نتیجه</span></div></div>" +
    modules
      .map((module) =>
        unitBased
          ? '<section class="report-unit-module" data-module-id="' +
            esc(module.id) +
            '"><h5>' +
            esc(module.name) +
            "</h5>" +
            module.units.map((unit) => gradeRow(unit, true)).join("") +
            "</section>"
          : gradeRow(module),
      )
      .join("") +
    (unitBased || independent
      ? ""
      : '<div class="report-modular-final"><span>نهایی درس</span><strong>' +
        finalText(result) +
        "</strong></div>") +
    "</section></div>"
  );
}

function modularOverviewCell(
  lesson,
  sid,
  parts = null,
  classId = "",
  source = db,
) {
  if (lesson.gradingPolicy?.method === "modular") {
    const versions = parts || [{ data: source }];
    const schoolId = versions
      .flatMap((part) => part.data.schools || [])
      .find((school) => school.classes.some((item) => item.id === classId))?.id;
    let annual;
    try {
      annual = parts
        ? annualModularLesson(parts, schoolId, classId, lesson, sid)
        : lesson;
    } catch (error) {
      return (
        '<div class="report-modular-conflict" role="alert">' +
        esc(error.message) +
        "</div>"
      );
    }
    const result = EduPolicy.lesson(annual.gradingPolicy, annual.poudmans, sid);
    return modularReportGrades(
      result.unitBased
        ? result.modules
        : result.modules.map((module) => ({
            ...module,
            inputs: ownScoreRecord(
              annual.poudmans.find((pod) => pod.id === module.id)?.podScores,
              sid,
            ),
          })),
      result,
      { independent: true },
    );
  }
  const annual = parts?.[0]?.period.scope === "academic-year";
  const terms = annual ? ["سالانه"] : parts ? ["اول", "دوم"] : [""];
  return (
    '<div class="report-modular-grades">' +
    terms
      .map((term) => {
        const part = annual
          ? parts[0]
          : parts?.find((item) => item.period.term === term);
        const data = parts ? part?.data : source;
        const classroom = data?.schools
          ?.flatMap((school) => school.classes)
          .find((item) => item.id === classId);
        const currentLesson = parts
          ? classroom?.lessons.find((item) => item.id === lesson.id)
          : lesson;
        const title =
          '<section class="report-modular-term"><h4>' +
          esc(annual ? "سال تحصیلی" : "نوبت " + (term || workspace.term)) +
          "</h4>";
        if (!currentLesson)
          return (
            title +
            '<p class="report-modular-empty" aria-label="درس در این سال تحصیلی موجود نیست">—</p></section>'
          );
        assertCompatibleTermLessons(lesson, currentLesson);
        const result = calcV24(
          classroom || { id: classId },
          currentLesson,
          sid,
          data,
        );
        const modular = currentLesson.gradingPolicy?.method === "modular";
        const rows = modular
          ? currentLesson.poudmans.map((pod) => {
              const grade = ownScoreRecord(pod.podScores, sid);
              return {
                id: pod.id,
                name: pod.name,
                mostamar: grade.m ?? null,
                second: grade.c ?? null,
                result: result.modules.find((item) => item.id === pod.id) || {
                  final: null,
                },
              };
            })
          : currentLesson.poudmans.flatMap((pod) =>
              pod.units.map((unit) => {
                const grade = result.details?.[pod.id]?.[unit.id] || {};
                return {
                  id: unit.id,
                  name: pod.name + " / " + unit.name,
                  mostamar: grade.m ?? null,
                  second: grade.p ?? null,
                  result: { final: grade.final ?? null },
                };
              }),
            );
        const secondLabel = modular ? "شایستگی" : "پایانی";
        return (
          title +
          '<div class="report-mobile-score-heading" aria-hidden="true"><span>' +
          (modular ? "پودمان" : "پودمان / واحد") +
          "</span><div><span>مستمر</span><span>" +
          secondLabel +
          "</span><span>نتیجه</span></div></div>" +
          (rows.length
            ? rows
                .map(
                  (row) =>
                    '<div class="report-module-row" data-module-id="' +
                    esc(row.id) +
                    '"><span class="report-module-title">' +
                    esc(row.name) +
                    '</span><div class="report-stage-values"><span><span class="report-score-label">مستمر</span><b>' +
                    esc(row.mostamar ?? "—") +
                    '</b></span><span><span class="report-score-label">' +
                    secondLabel +
                    "</span><b>" +
                    esc(row.second ?? "—") +
                    '</b></span><span><span class="report-score-label">نتیجه</span><strong>' +
                    finalText(row.result) +
                    "</strong></span></div></div>",
                )
                .join("")
            : '<p class="report-modular-empty">—</p>') +
          '<div class="report-modular-final"><span>نهایی درس</span><strong>' +
          finalText(result) +
          "</strong></div></section>"
        );
      })
      .join("") +
    "</div>"
  );
}

function overviewV24(c, options = {}) {
  const lessons = (c.lessons || []).filter(
    (lesson) => lesson.usage !== "supplemental",
  );
  const students = getSortedStudents(
    options.student ? { students: [options.student] } : c,
  );
  if (!lessons.length || !students.length)
    return (
      '<div class="card report-empty" role="status"><h3>کارنامه کلاس ' +
      esc(c.name) +
      "</h3><p>" +
      (!students.length
        ? "هنوز دانش‌آموزی در این کلاس ثبت نشده است."
        : "برای تهیه کارنامه، ابتدا دروس کلاس را اضافه کنید.") +
      "</p></div>"
    );
  return (
    '<div class="card report-document grade-report karnameh-class-overview"><header class="karnameh-report-heading"><div><span class="karnameh-report-kind">نمای کلی کلاس</span><h3>کارنامه کلاس ' +
    esc(c.name) +
    "</h3><p>" +
    esc(
      workspace.year +
        (options.parts ||
        lessons.every((lesson) => lesson.gradingPolicy?.method === "modular")
          ? ""
          : " / " + workspace.term),
    ) +
    '</p></div><button class="no-print" data-workspace-action="print">چاپ / PDF</button></header><div class="karnameh-report-meta"><span>' +
    students.length.toLocaleString("fa-IR") +
    " هنرجو</span><span>" +
    lessons.length.toLocaleString("fa-IR") +
    " درس</span><span>" +
    (options.parts
      ? lessons.every((lesson) => lesson.gradeMode === "kardanesh")
        ? "۴ مرحلهٔ نمره‌دهی"
        : lessons.every((lesson) => lesson.gradingPolicy?.method === "modular")
          ? "ارزشیابی پودمانی سالانه"
          : "کارنامهٔ سال تحصیلی"
      : lessons.every((lesson) => lesson.gradingPolicy?.method === "modular")
        ? "ارزشیابی پودمانی سالانه"
        : workspace.closed
          ? "نوبت بسته‌شده"
          : "نمرات ثبت‌شده تا این لحظه") +
    '</span></div><div class="table-scroll"><table class="grade-report-table karnameh-overview' +
    (options.parts && lessons.length > 2 ? " karnameh-many-lessons" : "") +
    '" data-mobile-layout="cards"><thead><tr><th scope="col">دانش‌آموز</th>' +
    lessons.map((l) => "<th>" + esc(l.name) + "</th>").join("") +
    "</tr></thead><tbody>" +
    students
      .map((st) => {
        return (
          '<tr><td><button type="button" class="karnameh-student-link no-print" data-workspace-action="karnameh-student" data-class="' +
          esc(c.id) +
          '" data-key="' +
          esc(st.id) +
          '" aria-label="' +
          esc("نمایش کارنامهٔ " + st.name) +
          '">' +
          esc(st.name) +
          '</button><span class="karnameh-student-print">' +
          esc(st.name) +
          "</span></td>" +
          lessons
            .map((lesson) =>
              lesson.gradeMode === "kardanesh"
                ? '<td data-report-lesson="' +
                  esc(lesson.name) +
                  '" class="report-grade-cell report-assessment-cell">' +
                  assessmentOverviewCell(lesson, st.id, options.parts, c.id) +
                  "</td>"
                : '<td data-report-lesson="' +
                  esc(lesson.name) +
                  '" class="report-grade-cell report-assessment-cell report-modular-cell">' +
                  modularOverviewCell(
                    lesson,
                    st.id,
                    options.parts,
                    c.id,
                    options.source || db,
                  ) +
                  "</td>",
            )
            .join("") +
          "</tr>"
        );
      })
      .join("") +
    "</tbody></table></div></div>"
  );
}

const karnamehSnapshots = new WeakMap();
const periodicKarnamehViews = new WeakMap();
const periodicKarnamehControllers = new WeakMap();
function createPeriodicKarnamehView(
  parts,
  { schoolId, classId = "", student = null },
) {
  const classes = new Map();
  const ordered = [...parts].sort(
    (a, b) =>
      (a.period.id === workspace.id ? 1 : 0) -
      (b.period.id === workspace.id ? 1 : 0),
  );
  for (const part of ordered)
    for (const c of part.data.schools.find((s) => s.id === schoolId)?.classes ||
      [])
      if (!classId || c.id === classId) classes.set(c.id, c);
  const entries = [],
    classEntries = [];
  for (const c of classes.values()) {
    assertAnnualLessonCompatibility(parts, schoolId, c.id);
    const merged = { ...c, lessons: karnamehLessons(parts, schoolId, c) };
    const people = new Map();
    for (const part of ordered) {
      const version = part.data.schools
        .find((s) => s.id === schoolId)
        ?.classes.find((item) => item.id === c.id);
      if (version)
        for (const person of knownStudents(version))
          people.set(person.id, person);
    }
    const selected = student ? [student] : [...people.values()];
    const school = ordered.at(-1)?.data.schools.find((s) => s.id === schoolId);
    const ownEntries = [];
    for (const person of selected) {
      const entry = {
        classroom: merged,
        student: person,
        schoolName: school?.name || "",
      };
      entries.push(entry);
      ownEntries.push(entry);
    }
    classEntries.push({
      classId: c.id,
      className: c.name,
      entries: ownEntries,
    });
  }
  const renderEntry = (entry) =>
    individualKarnameh(entry.classroom, {
      parts,
      student: entry.student,
      schoolId,
      schoolName: entry.schoolName,
      embedded: true,
    });
  const view = createPeriodicKarnamehEntryView(entries, renderEntry);
  view.classViews = classEntries.map((group) => ({
    classId: group.classId,
    className: group.className,
    view: createPeriodicKarnamehEntryView(group.entries, renderEntry),
  }));
  return view;
}
function createPeriodicKarnamehEntryView(entries, renderEntry) {
  let index = 0;
  let currentHtml = null;
  const entryKey = (entry) =>
    JSON.stringify([entry.classroom.id, entry.student.id]);
  const sheetHtml = () => {
    if (currentHtml === null)
      currentHtml = entries[index] ? renderEntry(entries[index]) : "";
    return currentHtml;
  };
  return {
    count: entries.length,
    get index() {
      return index;
    },
    get selectionKey() {
      return entries[index] ? entryKey(entries[index]) : "";
    },
    selectKey(key) {
      return this.select(entries.findIndex((entry) => entryKey(entry) === key));
    },
    select(next) {
      if (
        !Number.isInteger(next) ||
        next < 0 ||
        next >= entries.length ||
        next === index
      )
        return false;
      index = next;
      currentHtml = null;
      return true;
    },
    sheetHtml,
    html() {
      if (!entries.length) return "";
      return (
        '<nav class="periodic-karnameh-pagination no-print" aria-label="انتخاب دانش‌آموز کارنامه"><button type="button" class="ghost" data-periodic-karnameh-nav="previous"' +
        (index === 0 ? " disabled" : "") +
        '>دانش‌آموز قبلی</button><span class="periodic-karnameh-position" role="status" aria-live="polite" aria-atomic="true">' +
        karnamehSheetNumber(index + 1) +
        " از " +
        karnamehSheetNumber(entries.length) +
        '</span><button type="button" class="ghost" data-periodic-karnameh-nav="next"' +
        (index === entries.length - 1 ? " disabled" : "") +
        '>دانش‌آموز بعدی</button></nav><div class="periodic-karnameh-sheet">' +
        sheetHtml() +
        "</div>"
      );
    },
    renderAll() {
      return entries.map(renderEntry).join("");
    },
  };
}
function periodicKarnamehHtml(parts, filters) {
  return createPeriodicKarnamehView(parts, filters).renderAll();
}
function initPeriodicKarnameh(
  out,
  context,
  validate,
  view = null,
  stageScope = null,
) {
  if (!out?.isConnected || !validate()) return;
  const classReports = view?.classViews
    ? [...out.querySelectorAll(".report-class-report")]
    : [];
  if (classReports.length) {
    periodicKarnamehControllers.get(out)?.abort();
    const classViews = new Map(
      view.classViews.map((group) => [group.classId, group.view]),
    );
    for (const report of classReports) {
      const classView = classViews.get(report.dataset.reportClassId);
      if (!classView) continue;
      initPeriodicKarnameh(
        report,
        context,
        () => out.isConnected && out.contains(report) && validate(),
        classView,
        stageScope,
      );
    }
    return;
  }
  const initializeSheets = () => {
    for (const report of out.querySelectorAll(".karnameh-student-sheet")) {
      karnamehSnapshots.set(report, context);
      initKarnamehStageControls(report, {
        schoolId: stageScope?.schoolId || "",
        classId: stageScope?.classId || "",
        preserveSelection: !!stageScope,
        validate,
      });
    }
  };
  initializeSheets();
  periodicKarnamehControllers.get(out)?.abort();
  if (!view) return;
  const section = out.querySelector("details.periodic-karnameh"),
    sheet = section?.querySelector(".periodic-karnameh-sheet"),
    position = section?.querySelector(".periodic-karnameh-position"),
    previous = section?.querySelector(
      '[data-periodic-karnameh-nav="previous"]',
    ),
    next = section?.querySelector('[data-periodic-karnameh-nav="next"]');
  if (!sheet || !position || !previous || !next) return;
  const controller = new AbortController();
  periodicKarnamehControllers.set(out, controller);
  const current = () => out.isConnected && out.contains(section) && validate();
  periodicKarnamehViews.set(section, { view, validate: current });
  for (const [button, step] of [
    [previous, -1],
    [next, 1],
  ]) {
    button.addEventListener(
      "click",
      () => {
        if (!current() || !view.select(view.index + step)) return;
        const hadFocus = document.activeElement === button;
        sheet.innerHTML = view.sheetHtml();
        position.textContent =
          karnamehSheetNumber(view.index + 1) +
          " از " +
          karnamehSheetNumber(view.count);
        previous.disabled = view.index === 0;
        next.disabled = view.index === view.count - 1;
        initializeSheets();
        // Keep keyboard focus usable when the button just pressed becomes disabled.
        if (button.disabled && hadFocus) (step > 0 ? previous : next).focus();
      },
      { signal: controller.signal },
    );
  }
}
let karnamehRenderGeneration = 0;
function printCurrentKarnameh(button) {
  const report = button.closest(".karnameh-year-document");
  if (!report) return printReport(button);
  const selection = JSON.stringify(karnamehFilter);
  const reportTab = state.reportTab;
  return printReport(button, {
    context: karnamehSnapshots.get(report),
    validate: () =>
      button.isConnected &&
      report.isConnected &&
      document.getElementById("karnamehTabOutput")?.contains(report) &&
      state.view === "reports" &&
      ["karnameh", "class-karnameh"].includes(reportTab) &&
      state.reportTab === reportTab &&
      JSON.stringify(karnamehFilter) === selection,
  });
}

async function renderAcademicKarnameh(out, filter) {
  const generation = ++karnamehRenderGeneration;
  const origin = captureWorkspaceContext();
  const reportTab = state.reportTab;
  const classReport = reportTab === "class-karnameh";
  const current = () =>
    generation === karnamehRenderGeneration &&
    out.isConnected &&
    document.getElementById("karnamehTabOutput") === out &&
    state.view === "reports" &&
    ["karnameh", "class-karnameh"].includes(reportTab) &&
    state.reportTab === reportTab &&
    workspace.id === origin.id &&
    karnamehFilter.classId === filter.classId &&
    karnamehFilter.schoolId === filter.schoolId &&
    (!classReport ||
      (karnamehFilter.lessonId || "") === (filter.lessonId || "")) &&
    (classReport || karnamehFilter.studentId === filter.studentId);
  out.innerHTML =
    '<div class="card" role="status">در حال خواندن نمرات سال تحصیلی…</div>';
  try {
    const snapshot = await prepareKarnamehSnapshot();
    if (!current()) return;
    const active = snapshot.parts.find((part) => part.period.id === origin.id);
    const school = active.data.schools.find(
      (item) =>
        (!filter.schoolId || item.id === filter.schoolId) &&
        item.classes.some((classroom) => classroom.id === filter.classId),
    );
    const classroom = school?.classes.find(
      (item) => item.id === filter.classId,
    );
    if (!classroom) throw Error("کلاس در نوبت فعلی موجود نیست.");
    assertAnnualLessonCompatibility(snapshot.parts, school.id, classroom.id);
    const merged = {
      ...classroom,
      lessons: karnamehLessons(snapshot.parts, school.id, classroom),
    };
    if (classReport) {
      const students = new Map();
      for (const part of [
        ...snapshot.parts.filter((item) => item !== active),
        active,
      ]) {
        const version = part.data.schools
          .find((item) => item.id === school.id)
          ?.classes.find((item) => item.id === classroom.id);
        if (version)
          for (const student of knownStudents(version))
            students.set(student.id, student);
      }
      merged.students = [...students.values()];
    }
    const student =
      !classReport && filter.studentId
        ? knownStudents(classroom).find((item) => item.id === filter.studentId)
        : null;
    if (!classReport && filter.studentId && !student)
      throw Error("هنرجو در کلاس انتخاب‌شده موجود نیست.");
    const options = {
      parts: snapshot.parts,
      student,
      source: active.data,
      schoolId: school.id,
    };
    options.schoolName = school.name;
    if (classReport) {
      const body = classKarnamehLessons(merged, {
        ...options,
        lessonId: filter.lessonId || "",
      });
      const picker = document.getElementById("karnamehLesson");
      if (picker)
        picker.innerHTML =
          '<option value="">همهٔ دروس</option>' +
          merged.lessons
            .map(
              (lesson) =>
                '<option value="' +
                esc(lesson.id) +
                '"' +
                (lesson.id === filter.lessonId ? " selected" : "") +
                ">" +
                esc(lesson.name) +
                "</option>",
            )
            .join("");
      out.innerHTML =
        '<div class="card report-document periodic-document karnameh-class-sheets"><header class="karnameh-report-heading"><div><h3>' +
        esc(classroom.name) +
        "</h3><p>" +
        esc(school.name + " · " + workspace.year) +
        '</p></div><div class="karnameh-class-exports no-print"><button type="button" data-workspace-action="print" aria-label="چاپ / PDF کارنامهٔ دروس کلاس">چاپ / PDF کلاس</button><button type="button" data-workspace-action="karnameh-excel"' +
        (merged.students.length && merged.lessons.length ? "" : " disabled") +
        ">اکسل نمرات کلاس</button></div></header>" +
        body +
        "</div>";
    } else out.innerHTML = individualKarnameh(merged, options);
    const report = out.querySelector(".report-document");
    if (report) {
      report.classList.add("karnameh-year-document");
      karnamehSnapshots.set(report, snapshot.context);
      initKarnamehStageControls(report, {
        schoolId: school.id,
        classId: classroom.id,
        ...(classReport ? { validate: current, preserveSelection: true } : {}),
      });
    }
  } catch (error) {
    if (current())
      out.innerHTML =
        '<div class="card report-empty" role="alert"><p>' +
        esc(error.message) +
        "</p></div>";
  }
}

function termAssessmentReport(c, lesson, sid = "") {
  const general = lesson.gradingPolicy?.subjectType === "general";
  const weights = assessmentWeights(lesson);
  const practicalPresentation = EduReportGrades.practicalPresentation(
    lesson,
    !!lesson.assessmentScores && useWorkspaceAssessmentRounding(),
  );
  const students = getSortedStudents(
    sid ? { students: knownStudents(c) } : c,
  ).filter((st) => !sid || st.id === sid);
  let html =
    '<section class="card grade-report-section"><h3>' +
    esc(lesson.name) +
    '</h3><p class="report-term-label">نوبت ' +
    esc(workspace.term) +
    " · " +
    (general
      ? "عمومی · نمره از ۲۰"
      : "عملی " +
        weights.practical.toLocaleString("fa-IR", {
          maximumFractionDigits: 6,
        }) +
        "٪ · نظری " +
        weights.theory.toLocaleString("fa-IR", { maximumFractionDigits: 6 }) +
        "٪ · نتیجهٔ وزنی از ۲۰") +
    "</p>";
  if (!students.length)
    return (
      html + '<div class="empty">دانش‌آموزی برای نمایش نیست.</div></section>'
    );
  html +=
    '<div class="table-scroll"><table class="grade-report-table"><thead><tr><th scope="col">دانش‌آموز</th><th scope="col">مرحله</th>' +
    (general ? "" : '<th scope="col">عملی</th><th scope="col">نظری</th>') +
    '<th scope="col">' +
    (general ? "نمره" : "میانگین وزنی") +
    '</th><th scope="col">وضعیت</th></tr></thead><tbody>';
  for (const st of students)
    for (const stage of lesson.assessmentScores
      ? EduAcademicYearModel.slots
      : ["midterm", "final"]) {
      const r = assessmentResult(lesson, st.id, stage);
      html +=
        "<tr><td>" +
        esc(st.name) +
        "</td><td>" +
        (lesson.assessmentScores
          ? "ارزشیابی " + stage.slice(-1)
          : stage === "midterm"
            ? "میان‌ترم"
            : "پایان‌ترم") +
        "</td>" +
        (general
          ? ""
          : "<td>" +
            esc(
              EduReportGrades.practicalForResult(r, {
                display: true,
                ...practicalPresentation,
              }) ?? "—",
            ) +
            "</td><td>" +
            esc(r.theory ?? "—") +
            "</td>") +
        "<td><strong>" +
        (general
          ? esc(r.theory ?? "—")
          : (EduReportGrades.assessmentFinalForReport(
              r,
              finalText,
              practicalPresentation,
            ) ?? "—")) +
        "</strong></td><td>" +
        gradeReportStatus(r, gradeStatus(r)) +
        "</td></tr>";
    }
  return html + "</tbody></table></div></section>";
}

function annualReportAttendance(c, lesson, sid, source = db) {
  const counts = EduReportAttendance.emptyCounts(),
    school = source.schools.find((item) =>
      item.classes.some((classroom) => classroom.id === c.id),
    );
  for (const session of source.sessions) {
    if (
      session.schoolId !== school?.id ||
      session.classId !== c.id ||
      session.lessonId !== lesson.id ||
      (Array.isArray(session.roster) &&
        !session.roster.some((student) => student.id === sid))
    )
      continue;
    EduReportAttendance.tally(
      counts,
      EduReportAttendance.normalize(session.attendance[sid]),
    );
  }
  return counts;
}

function annualDetailedReport(c, sid) {
  const school = db.schools.find((item) =>
      item.classes.some((classroom) => classroom.id === c.id),
    ),
    classroom = school?.classes.find((item) => item.id === c.id),
    student = classroom && knownStudents(classroom).find((st) => st.id === sid);
  if (!student) return '<div class="card">دانش‌آموز یافت نشد.</div>';
  const sheet = individualKarnameh(classroom, {
    parts: [{ period: workspace, data: db }],
    schoolId: school.id,
    schoolName: school.name,
    student,
  });
  const reportLessons = classroom.lessons.filter(
    (lesson) => lesson.usage !== "supplemental",
  );
  if (!reportLessons.length) return sheet;
  return (
    sheet +
    '<section class="card grade-report-section"><h3>حضور و غیاب سال تحصیلی</h3><div class="table-scroll"><table class="grade-report-table"><thead><tr><th scope="col">درس</th><th scope="col">حاضر (شامل تأخیر)</th><th scope="col">غایب</th><th scope="col">تأخیر</th><th scope="col">مرخصی</th><th scope="col">تعیین‌نشده</th></tr></thead><tbody>' +
    reportLessons
      .map((lesson) => {
        const attendance = annualReportAttendance(classroom, lesson, sid);
        return (
          '<tr><th scope="row">' +
          esc(lesson.name) +
          "</th>" +
          [
            attendance.present + attendance.late,
            attendance.absent,
            attendance.late,
            attendance.leave,
            attendance.unknown,
          ]
            .map((value) => "<td>" + value + "</td>")
            .join("") +
          "</tr>"
        );
      })
      .join("") +
    "</tbody></table></div></section>"
  );
}

function detailedV24(c, sid) {
  if (workspace.scope === "academic-year") return annualDetailedReport(c, sid);
  const st = getStudentObj(c, sid);
  if (!st) return '<div class="card">دانش‌آموز یافت نشد.</div>';
  const lessons = (c.lessons || []).filter(
      (lesson) => lesson.usage !== "supplemental",
    ),
    stats = lessons.map((l) => calcV24(c, l, sid)),
    mean = averageLabel(stats);
  if (!lessons.length)
    return (
      '<div class="card report-empty" role="status"><h3>کارنامه ' +
      esc(st.name) +
      "</h3><p>هنوز درسی برای این کلاس ثبت نشده است.</p></div>"
    );
  let html =
    '<div class="card report-document grade-report"><header class="karnameh-report-heading"><div><span class="karnameh-report-kind">کارنامه هنرجو</span><h2>کارنامه ' +
    esc(st.name) +
    "</h2><p>کلاس " +
    esc(c.name) +
    " | " +
    esc(workspace.year + (workspace.term ? " / " + workspace.term : "")) +
    " | " +
    (workspace.closed ? "سال تحصیلی بسته" : "گزارش در حال کار") +
    '</p></div><div class="karnameh-report-actions no-print"><button type="button" class="ghost" data-workspace-action="karnameh-student" data-class="' +
    esc(c.id) +
    '" data-key="">نمای کلی کلاس</button><button data-workspace-action="print">چاپ / PDF</button></div></header><div class="table-scroll"><table class="grade-report-table karnameh-individual"><thead><tr><th>درس</th><th>عملی / پایانی</th><th>تئوری / مستمر</th><th>نتیجه پایان‌ترم / درس</th><th>وضعیت</th><th>حضور و غیاب</th></tr></thead><tbody>' +
    lessons
      .map((l, i) => {
        const r = stats[i];
        return (
          "<tr><td>" +
          esc(l.name) +
          "</td><td>" +
          ((l.gradeMode === "kardanesh" ? r.practical : r.avgP) ?? "—") +
          "</td><td>" +
          ((l.gradeMode === "kardanesh" ? r.theory : r.avgM) ?? "—") +
          '</td><td class="report-final-cell"><strong>' +
          (r.unitBased
            ? "نمرات مستقل واحدهای کار"
            : r.modules
              ? "نمرات مستقل پودمان‌ها"
              : finalText(r)) +
          "</strong></td><td>" +
          gradeReportStatus(
            r,
            l.gradingPolicy || l.gradeMode === "kardanesh"
              ? gradeStatus(r)
              : r.final === null
                ? "ناقص"
                : "تکمیل",
          ) +
          '</td><td><div class="report-attendance-counts"><span class="is-present">حاضر <b>' +
          ((r.att.present || 0) + (r.att.late || 0)) +
          '</b></span><span class="is-absent">غایب <b>' +
          r.att.absent +
          '</b></span><span class="is-late">تأخیر <b>' +
          r.att.late +
          '</b></span><span class="is-leave">مرخصی <b>' +
          (r.att.leave || 0) +
          "</b></span></div></td></tr>"
        );
      })
      .join("") +
    "</tbody></table></div>" +
    (mean.applicable
      ? "<p><b>" +
        esc(mean.label) +
        ": " +
        (mean.average === null ? "—" : gradeNumberText(mean.average)) +
        "</b></p>"
      : "");
  for (let i = 0; i < lessons.length; i++) {
    const l = lessons[i],
      r = stats[i];
    if (l.gradeMode === "kardanesh") {
      html += termAssessmentReport(c, l, sid);
      continue;
    }
    if (l.gradingPolicy) {
      html += courseUI.table(c, l, sid, false);
      continue;
    }
    html +=
      "<h3>" +
      esc(l.name) +
      "</h3><p>نمره گروهی بر جلسه اولویت دارد. هر واحد با وزن‌های مستمر " +
      l.weightMostamar +
      "٪ و پایانی " +
      l.weightPayani +
      "٪ محاسبه می‌شود.</p><table><thead><tr><th>پودمان / واحد</th><th>مستمر و منبع</th><th>پایانی و منبع</th><th>نهایی واحد</th></tr></thead><tbody>" +
      l.poudmans
        .map((p) =>
          p.units
            .map((u) => {
              const d = r.details[p.id][u.id];
              return (
                "<tr><td>" +
                esc(p.name + " / " + u.name) +
                "</td><td>" +
                (d.m ?? "—") +
                "<br>" +
                esc(scoreSource(c, l, p, u, sid, "m")) +
                "</td><td>" +
                (d.p ?? "—") +
                "<br>" +
                esc(scoreSource(c, l, p, u, sid, "p")) +
                "</td><td>" +
                finalText(d) +
                "</td></tr>"
              );
            })
            .join(""),
        )
        .join("") +
      "</tbody></table>";
  }
  return html + "</div>";
}

function modularReportText(lesson, result, sid) {
  return result.modules
    .map((module) => {
      const rows = result.unitBased ? module.units : [module];
      const grades = rows.map((item) => {
        const inputs = result.unitBased
          ? item.inputs
          : ownScoreRecord(
              lesson.poudmans.find((pod) => pod.id === module.id)?.podScores,
              sid,
            );
        return (
          item.name +
          ": مستمر " +
          (inputs.m ?? "—") +
          " | شایستگی " +
          (inputs.c ?? "—") +
          " | " +
          finalText(item) +
          " / " +
          gradeStatus(item)
        );
      });
      return (result.unitBased ? module.name + "\n" : "") + grades.join("\n");
    })
    .join("\n");
}

function parentReportV24(st, c, source = db) {
  const annual = workspace.scope === "academic-year",
    reportYear = annual
      ? source.settings?.academicYear || workspace.year
      : workspace.year;
  if (source !== db || annual) {
    const classroom = source.schools
      ?.flatMap((school) => school.classes)
      .find((item) => item.id === c.id);
    const student =
      classroom && knownStudents(classroom).find((item) => item.id === st.id);
    if (!classroom || !student) return;
    c = classroom;
    st = student;
  }
  let text =
    "کارنامه " +
    st.name +
    "\n" +
    reportYear +
    (annual ? "" : " / " + workspace.term) +
    "\nکلاس " +
    c.name +
    "\n";
  for (const l of c.lessons) {
    if (l.usage === "supplemental") continue;
    const r = calcV24(c, l, st.id, source),
      attendance = annual ? annualReportAttendance(c, l, st.id, source) : r.att,
      modular = l.gradingPolicy?.method === "modular",
      annualAssessment = annual && l.assessmentScores,
      practicalPresentation = EduReportGrades.practicalPresentation(
        l,
        !!annualAssessment && useWorkspaceAssessmentRounding(),
      );
    text +=
      "\n" +
      l.name +
      "\n" +
      (l.gradeMode === "kardanesh"
        ? (annualAssessment
            ? EduReportGrades.stages(true)
            : ["midterm", "final"]
          )
            .map((stage) => {
              const result = assessmentResult(
                l,
                st.id,
                annualAssessment ? stage.assessmentId : stage,
              );
              return (
                (annualAssessment
                  ? stage.label
                  : (stage === "midterm" ? "میان‌ترم" : "پایان‌ترم") +
                    " نوبت " +
                    workspace.term) +
                ": " +
                (l.gradingPolicy?.subjectType === "general"
                  ? ""
                  : "عملی " +
                    (EduReportGrades.practicalForResult(result, {
                      display: true,
                      ...practicalPresentation,
                    }) ?? "—") +
                    " | نظری " +
                    (result.theory ?? "—") +
                    " | ") +
                (l.gradingPolicy?.subjectType === "general"
                  ? (result.theory ?? "—")
                  : (EduReportGrades.assessmentFinalForReport(
                      result,
                      finalText,
                      practicalPresentation,
                    ) ?? "—")) +
                " — " +
                gradeStatus(result)
              );
            })
            .join("\n")
        : modular
          ? modularReportText(l, r, st.id)
          : "مستمر " + (r.avgM ?? "—") + " | پایانی " + (r.avgP ?? "—")) +
      (annualAssessment || modular
        ? ""
        : "\nنهایی " +
          finalText(r) +
          (l.gradingPolicy || l.gradeMode === "kardanesh"
            ? " | " + gradeStatus(r)
            : "")) +
      "\nحاضر " +
      ((attendance.present || 0) + (attendance.late || 0)) +
      " | غایب " +
      attendance.absent +
      " | مرخصی " +
      (attendance.leave || 0) +
      " | تأخیر " +
      attendance.late +
      (annual ? " | تعیین‌نشده " + attendance.unknown : "") +
      "\n";
  }
  if (annual) return text;
  const mean = averageLabel(
    c.lessons
      .filter((l) => l.usage !== "supplemental")
      .map((l) => calcV24(c, l, st.id, source)),
  );
  return mean.applicable
    ? text +
        "\n" +
        mean.label +
        ": " +
        (mean.average === null ? "—" : gradeNumberText(mean.average))
    : text;
}
