// Class sections are a presentation of one guarded report, never a new source
// for calculations or exports. Names are labels; identity stays school/class.
function managementClassReports(model, classrooms = [], gradeView = null) {
  if (model.audience !== "management") return [];
  const groups = new Map(),
    views = new Map(
      (gradeView?.classViews || []).map((item) => [item.classId, item.view]),
    ),
    add = (id, name) => {
      if (!id || (model.class && model.class.id !== id)) return;
      if (!groups.has(id))
        groups.set(id, { classId: id, className: name || "کلاس" });
    };
  for (const classroom of classrooms)
    if (!classroom.schoolId || classroom.schoolId === model.school.id)
      add(classroom.id, classroom.name);
  for (const item of gradeView?.classViews || [])
    add(item.classId, item.className);
  if (model.class) add(model.class.id, model.class.name);
  const sourceRows = [
    ...model.sessions,
    ...model.students,
    ...(model.annualGrades || []),
    ...(model.technicalGrades || []),
  ];
  // Pure renderer callers may provide no source class catalogue. A real report
  // always supplies it, so unrelated rows cannot introduce another class.
  if (!classrooms.length && !gradeView?.classViews)
    for (const row of sourceRows) add(row.classId, row.className);
  const ownRows = (rows, id) =>
    (rows || []).filter(
      (row) =>
        row.classId === id &&
        (!row.schoolId || row.schoolId === model.school.id),
    );
  return [...groups.values()]
    .sort(
      (a, b) =>
        String(a.className).localeCompare(String(b.className), "fa", {
          numeric: true,
        }) || String(a.classId).localeCompare(String(b.classId)),
    )
    .map((group) => {
      const sessions = ownRows(model.sessions, group.classId),
        students = ownRows(model.students, group.classId),
        view = views.get(group.classId) || null;
      return {
        ...group,
        view,
        model: {
          ...model,
          class: { id: group.classId, name: group.className },
          sessions,
          students,
          annualGrades: ownRows(model.annualGrades, group.classId),
          technicalGrades: ownRows(model.technicalGrades, group.classId),
          currentGrades: ownRows(model.currentGrades, group.classId),
          note: "",
          warnings: [],
        },
        get gradeHtml() {
          return view?.html() || "";
        },
      };
    });
}

function managementClassDocumentsHtml(classReports) {
  return (
    '<section class="report-class-reports" aria-label="گزارش‌ها به تفکیک کلاس">' +
    classReports
      .map(
        (group, index) =>
          '<details class="report-class-group report-class-report" data-report-class-id="' +
          esc(group.classId) +
          '"' +
          (index === 0 ? " open" : "") +
          '><summary class="report-class-heading report-class-toggle report-class-report-heading"><span class="report-class-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4h18v13H3zM8 21h8M12 17v4M7 8h10M7 12h6"/></svg></span><div class="report-class-report-identity"><h3>' +
          esc(group.className) +
          "</h3><p>" +
          num(group.model.sessions.length) +
          " جلسهٔ ثبت‌شده" +
          (group.view?.count
            ? " · " + num(group.view.count) + " کارنامه"
            : "") +
          '</p></div><svg class="report-class-chevron no-print" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg></summary><div class="report-class-body report-class-report-body">' +
          periodicReportBodyHtml(group.model, group.gradeHtml, {
            classScoped: true,
          }) +
          "</div></details>",
      )
      .join("") +
    "</section>"
  );
}
