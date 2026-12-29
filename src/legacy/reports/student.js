function renderKarnamehTabHtml({ classReport = false } = {}) {
  const allClasses = [];
  db.schools.forEach((s) =>
    s.classes.forEach((c) => allClasses.push({ school: s, class: c })),
  );
  if (!db.schools.some((school) => school.id === karnamehFilter.schoolId))
    karnamehFilter.schoolId = "";
  const classes = allClasses.filter(
    (item) =>
      !karnamehFilter.schoolId || item.school.id === karnamehFilter.schoolId,
  );
  const selected = classes.find(
    (item) => item.class.id === karnamehFilter.classId,
  );
  if (!selected) {
    karnamehFilter.classId = "";
    karnamehFilter.studentId = "";
    karnamehFilter.lessonId = "";
  }
  const people = new Map();
  const annualStudents = selected
    ? window.EduStudentReports.getStudents?.(
        selected.school.id,
        selected.class.id,
      )
    : null;
  if (selected) {
    for (const student of [
      ...selected.class.students,
      ...(selected.class.archivedStudents || []),
    ])
      if (!people.has(student.id)) people.set(student.id, student);
    for (const session of db.sessions.filter(
      (session) =>
        session.schoolId === selected.school.id &&
        session.classId === selected.class.id,
    ))
      for (const student of session.roster || [])
        if (!people.has(student.id)) people.set(student.id, student);
    for (const student of annualStudents || [])
      if (!people.has(student.id)) people.set(student.id, student);
  }
  const students = getSortedStudents({ students: [...people.values()] });
  const lessons = (selected?.class.lessons || []).filter(
    (lesson) => lesson.usage !== "supplemental",
  );
  const selectedLesson = lessons.find(
    (lesson) => lesson.id === karnamehFilter.lessonId,
  );
  if (
    classReport &&
    !selectedLesson &&
    allClasses.some((item) =>
      item.class.lessons?.some(
        (lesson) => lesson.id === karnamehFilter.lessonId,
      ),
    )
  )
    karnamehFilter.lessonId = "";
  const pendingStudent =
    selected &&
    karnamehFilter.studentId &&
    !students.some((student) => student.id === karnamehFilter.studentId) &&
    !Array.isArray(annualStudents);
  if (
    !pendingStudent &&
    !students.some((student) => student.id === karnamehFilter.studentId)
  )
    karnamehFilter.studentId = "";
  if (selected && !karnamehFilter.studentId && !classReport)
    karnamehFilter.studentId =
      getSortedStudents(selected.class)[0]?.id || students[0]?.id || "";
  const groups = db.schools
    .map((school) => {
      const items = classes.filter((item) => item.school.id === school.id);
      if (!items.length) return "";
      return `<optgroup label="${esc(school.name)}">${items.map((item) => `<option value="${esc(item.class.id)}" ${karnamehFilter.classId === item.class.id ? "selected" : ""}>${esc(item.class.name)}</option>`).join("")}</optgroup>`;
    })
    .join("");
  const index = students.findIndex(
    (student) => student.id === karnamehFilter.studentId,
  );
  const studentButton = (student, direction, label) =>
    `<button type="button" class="ghost" data-workspace-action="karnameh-student" data-student-report-nav="${direction}" data-class="${esc(selected?.class.id || "")}" data-key="${esc(student?.id || "")}" aria-label="${esc(label)}"${student ? ` title="${esc(student.name)}"` : " disabled"}><svg class="student-report-nav-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${direction === "previous" ? "m9 6 6 6-6 6" : "m15 6-6 6 6 6"}"/></svg><span>${direction === "previous" ? "قبلی" : "بعدی"}</span></button>`;
  const navigation =
    !classReport && selected && students.length
      ? `<nav class="student-report-pagination" aria-label="انتخاب دانش‌آموز گزارش">${studentButton(students[index - 1], "previous", "دانش‌آموز قبلی")}<span class="student-report-position" role="status" aria-live="polite">${pendingStudent ? "در حال دریافت سوابق" : `${(index + 1).toLocaleString("fa-IR")} از ${students.length.toLocaleString("fa-IR")}`}</span>${studentButton(index >= 0 ? students[index + 1] : null, "next", "دانش‌آموز بعدی")}</nav>`
      : "";
  return `<section class="card karnameh-controls ${classReport ? "class-karnameh-controls" : "student-report-controls"} no-print"><header><h3>${classReport ? "کارنامهٔ کلاس" : "دانش‌آموز"}</h3><p>${classReport ? "مدرسه و کلاس را انتخاب کنید؛ نمرات همهٔ درس‌ها و هنرجویان در سال تحصیلی نمایش داده می‌شود." : "مدرسه، کلاس و دانش‌آموز را انتخاب کنید؛ عملکرد و سوابق او در بازهٔ انتخابی نمایش داده می‌شود."}</p></header><div class="karnameh-filter-grid">
    <label for="karnamehSchool">مدرسه<select id="karnamehSchool" data-legacy-change="reports-student:0"><option value="">همه مدارس</option>${db.schools.map((school) => `<option value="${esc(school.id)}" ${karnamehFilter.schoolId === school.id ? "selected" : ""}>${esc(school.name)}</option>`).join("")}</select></label>
    <label for="karnamehClass">کلاس<select id="karnamehClass" data-legacy-change="reports-student:1" ${classes.length ? "" : "disabled"}><option value="">${classes.length ? "کلاس را انتخاب کنید" : "هنوز کلاسی ثبت نشده"}</option>${groups}</select></label>
    ${classReport ? `<label for="karnamehLesson">درس<select id="karnamehLesson" data-legacy-change="reports-student:15" ${selected ? "" : "disabled"}><option value="">همهٔ دروس</option>${!selectedLesson && karnamehFilter.lessonId ? `<option value="${esc(karnamehFilter.lessonId)}" selected>در حال دریافت فهرست درس‌ها…</option>` : ""}${lessons.map((lesson) => `<option value="${esc(lesson.id)}" ${lesson.id === karnamehFilter.lessonId ? "selected" : ""}>${esc(lesson.name)}</option>`).join("")}</select></label>` : ""}
    ${classReport ? "" : `<label for="karnamehStudent">دانش‌آموز<select id="karnamehStudent" data-legacy-change="reports-student:2" ${selected ? "" : "disabled"}><option value="">${selected ? "دانش‌آموز را انتخاب کنید" : "ابتدا کلاس را انتخاب کنید"}</option>${pendingStudent ? `<option value="${esc(karnamehFilter.studentId)}" selected>در حال دریافت سوابق دانش‌آموز</option>` : ""}${students.map((student) => `<option value="${esc(student.id)}" ${karnamehFilter.studentId === student.id ? "selected" : ""}>${esc(student.name)}${selected.class.students.some((item) => item.id === student.id) ? "" : (selected.class.archivedStudents || []).some((item) => item.id === student.id) ? " — بایگانی" : " — سوابق تحصیلی"}</option>`).join("")}</select></label>`}
    </div>${classReport ? "" : `<div class="student-report-range-controls">${window.EduStudentReports.controlsHtml()}</div>${navigation}`}</section><div id="karnamehTabOutput" aria-live="polite"></div>`;
}
function updateKarnamehFilter(key, val) {
  window.EduStudentReports.invalidate();
  karnamehFilter[key] = val;
  if (key === "schoolId") {
    karnamehFilter.classId = "";
    karnamehFilter.studentId = "";
    karnamehFilter.lessonId = "";
  }
  if (key === "classId") {
    karnamehFilter.studentId = "";
    karnamehFilter.lessonId = "";
  }
  render();
}
function renderKarnamehTabReports() {
  const out = document.getElementById("karnamehTabOutput");
  if (!out) return;
  if (!karnamehFilter.classId) {
    out.innerHTML = `<div class="card"><div class="empty">لطفاً یک کلاس انتخاب کنید.</div></div>`;
    return;
  }
  const cls = findClassById(karnamehFilter.classId);
  if (!cls) {
    out.innerHTML = `<div class="card"><div class="empty">کلاس یافت نشد.</div></div>`;
    return;
  }
  if (karnamehFilter.schoolId && cls.school?.id !== karnamehFilter.schoolId) {
    out.innerHTML =
      '<div class="card report-empty" role="status"><p>کلاس انتخاب‌شده متعلق به این مدرسه نیست؛ کلاس را دوباره انتخاب کنید.</p></div>';
    return;
  }
  if (state.reportTab === "class-karnameh")
    return EduV24.renderAcademicKarnameh(out, {
      ...karnamehFilter,
      studentId: "",
    });
  return window.EduStudentReports.mount(out, { ...karnamehFilter });
}

function legacy_buildOverviewKarnamehHtml(c) {
  const lessons = (c.lessons || []).filter(
    (lesson) => lesson.usage !== "supplemental",
  );
  let h = `<div class="card"><h3>📋 نمای کلی کارنامه کلاس ${esc(c.name)}</h3>
    <div class="row no-print" style="justify-content:flex-end;margin-bottom:14px">
      <button data-legacy-click="reports-student:3">🖨️ چاپ / PDF</button>
    </div>`;
  if (!lessons.length) {
    h += `<div class="empty">درسی تعریف نشده</div></div>`;
    return h;
  }
  h += `<div style="overflow-x:auto"><table class="karnameh-table"><thead><tr>
    <th>#</th><th>دانش‌آموز</th>`;
  lessons.forEach((l) => {
    h += `<th>${esc(l.name)}</th>`;
  });
  h += `<th style="background:var(--theme-primary-soft, #fff5f3);color:var(--theme-primary-hover, #9e3038)">میانگین کل</th></tr></thead><tbody>`;
  const sortedStudents = getSortedStudents(c);
  sortedStudents.forEach((st, i) => {
    let sum = 0,
      count = 0;
    h += `<tr><td>${i + 1}</td><td>${esc(st.name)}</td>`;
    lessons.forEach((l) => {
      const s = calcStudentLesson(c, l, st.id);
      h += `<td>${s.final !== null ? gradeNumberText(s.final) : "—"}</td>`;
      if (s.final !== null) {
        sum += s.final;
        count++;
      }
    });
    const avg = count > 0 ? gradeNumberText(sum / count) : "—";
    h += `<td style="background:var(--theme-primary-soft, #fff5f3);font-weight:700;color:var(--theme-primary-hover, #9e3038)">${avg}</td></tr>`;
  });
  h += `</tbody></table></div></div>`;
  return h;
}

function legacy_buildDetailedKarnamehHtml(c, stId) {
  const student = getStudentObj(c, stId);
  if (!student)
    return `<div class="card"><div class="empty">دانش‌آموز یافت نشد</div></div>`;
  const lessons = (c.lessons || []).filter(
    (lesson) => lesson.usage !== "supplemental",
  );
  let h = `<div class="card"><h3>📋 کارنامه تفصیلی — ${esc(student.name)}</h3>
    <div class="row no-print" style="justify-content:flex-end;margin-bottom:14px">
      <button data-legacy-click="reports-student:4">🖨️ چاپ / PDF</button>
    </div>`;
  if (!lessons.length) {
    h += `<div class="empty">درسی تعریف نشده</div></div>`;
    return h;
  }

  h += `<h4>خلاصه کلی دروس</h4>
    <div style="overflow-x:auto"><table class="karnameh-table"><thead><tr>
      <th>درس</th><th>دبیر</th><th>مستمر / تئوری</th><th>پایانی / عملی</th><th>نهایی</th>
      <th>➕</th><th>➖</th><th>📝</th><th>حاضر</th><th>غایب</th><th>مرخصی</th><th>میانگین کل</th>
    </tr></thead><tbody>`;
  const stats = {};
  let sumFinal = 0,
    countFinal = 0;
  lessons.forEach((l) => {
    stats[l.id] = calcStudentLesson(c, l, stId);
    const s = stats[l.id];
    if (s.final !== null) {
      sumFinal += s.final;
      countFinal++;
    }
    h += `<tr><td>${esc(l.name)}</td><td>${esc(l.teacher || "—")}</td>
      <td>${s.avgM !== null ? gradeNumberText(s.avgM) : "—"}</td>
      <td>${s.avgP !== null ? gradeNumberText(s.avgP) : "—"}</td>
      <td><b>${s.final !== null ? gradeNumberText(s.final) : "—"}</b></td>
      <td style="color:var(--status-success, #166534)">${s.posCount}</td><td style="color:var(--status-danger, #9f2635)">${s.negCount}</td><td>${s.hwCount}</td>
      <td>${(s.att.present || 0) + (s.att.late || 0)}</td><td>${s.att.absent}</td><td>${s.att.leave || 0}</td>
      <td style="background:var(--theme-primary-soft, #fff5f3);font-weight:700;color:var(--theme-primary-hover, #9e3038)">${s.final !== null ? gradeNumberText(s.final) : "—"}</td></tr>`;
  });
  const overallAvg =
    countFinal > 0 ? gradeNumberText(sumFinal / countFinal) : "—";
  h += `</tbody></table></div>`;
  h += `<p style="text-align:left;font-size:1em;margin-top:8px;background:var(--theme-primary-soft, #fff5f3);padding:10px;border-radius:8px">
    <b style="color:var(--theme-primary-hover, #9e3038)">📊 میانگین کل نمرات این دانش‌آموز: ${overallAvg}</b></p>`;

  lessons.forEach((l) => {
    const s = stats[l.id];
    if (l.gradeMode === "kardanesh") {
      h += buildKardaneshSummaryHtml(c, l, stId);
      return;
    }
    h += `<h4 style="margin-top:24px">📚 ${esc(l.name)}</h4>
      <p class="muted" style="font-size:.85em">نمره واحد = میانگین وزنی مستمر و پایانی به همراه امتیازات انتخاب‌شده. نهایی درس نیازمند تکمیل همه واحدهاست.</p>
      <div class="filter-units-box no-print">
        <div style="font-weight:700;color:var(--theme-muted, #6b6675);font-size:.9em">⚙️ اعمال در نمره هر واحد (با کلیک روی هر واحد به‌صورت خودکار ذخیره می‌شود):</div>
        <div class="chips">
          <label><input type="checkbox" data-legacy-change="reports-student:5" data-legacy-change-arg1="${esc(l.id)}"> ➕ مثبت‌ها</label>
          <label><input type="checkbox" data-legacy-change="reports-student:6" data-legacy-change-arg2="${esc(l.id)}"> ➖ منفی‌ها</label>
          <label><input type="checkbox" data-legacy-change="reports-student:7" data-legacy-change-arg3="${esc(l.id)}"> 📝 تکالیف</label>
          <label><input type="checkbox" data-legacy-change="reports-student:8" data-legacy-change-arg4="${esc(l.id)}"> ✅ حضور</label>
          <label><input type="checkbox" data-legacy-change="reports-student:9" data-legacy-change-arg5="${esc(l.id)}"> ⏰ تأخیر</label>
        </div>
      </div>
      <div style="overflow-x:auto"><table class="karnameh-table"><thead><tr>
        <th>پودمان</th><th>واحد</th><th>مستمر / تئوری</th><th>پایانی / عملی</th>
        <th>➕</th><th>➖</th><th>📝</th><th>حاضر</th><th>غایب</th><th>مرخصی</th>
        <th>⚙️ اعمال</th><th>نمره واحد</th>
      </tr></thead><tbody>`;
    l.poudmans.forEach((p) => {
      p.units.forEach((u, ui) => {
        const d = s.details[p.id]?.[u.id] || {
          m: null,
          p: null,
          pos: 0,
          neg: 0,
          hw: 0,
          att: { present: 0, absent: 0, late: 0, leave: 0 },
          final: null,
        };
        const ao = u.applyOptions || {};
        h += `<tr>`;
        if (ui === 0)
          h += `<td rowspan="${p.units.length}">${esc(p.name)}</td>`;
        h += `<td>${esc(u.name)}</td>
          <td>${d.m !== null ? d.m : "—"}</td><td>${d.p !== null ? d.p : "—"}</td>
          <td style="color:var(--status-success, #166534)">${d.pos || 0}</td><td style="color:var(--status-danger, #9f2635)">${d.neg || 0}</td><td>${d.hw || 0}</td>
          <td>${(d.att?.present || 0) + (d.att?.late || 0)}</td><td>${d.att ? d.att.absent : 0}</td><td>${d.att?.leave || 0}</td>
          <td class="no-print"><div style="display:flex;gap:4px;flex-wrap:wrap">
            <label title="مثبت" style="cursor:pointer"><input type="checkbox" ${ao.pos ? "checked" : ""} data-legacy-change="reports-student:10" data-legacy-change-arg9="${esc(l.id)}" data-legacy-change-arg10="${esc(p.id)}" data-legacy-change-arg11="${esc(u.id)}"></label>
            <label title="منفی" style="cursor:pointer"><input type="checkbox" ${ao.neg ? "checked" : ""} data-legacy-change="reports-student:11" data-legacy-change-arg13="${esc(l.id)}" data-legacy-change-arg14="${esc(p.id)}" data-legacy-change-arg15="${esc(u.id)}"></label>
            <label title="تکلیف" style="cursor:pointer"><input type="checkbox" ${ao.hw ? "checked" : ""} data-legacy-change="reports-student:12" data-legacy-change-arg17="${esc(l.id)}" data-legacy-change-arg18="${esc(p.id)}" data-legacy-change-arg19="${esc(u.id)}"></label>
            <label title="حضور" style="cursor:pointer"><input type="checkbox" ${ao.present ? "checked" : ""} data-legacy-change="reports-student:13" data-legacy-change-arg21="${esc(l.id)}" data-legacy-change-arg22="${esc(p.id)}" data-legacy-change-arg23="${esc(u.id)}"></label>
            <label title="تأخیر" style="cursor:pointer"><input type="checkbox" ${ao.late ? "checked" : ""} data-legacy-change="reports-student:14" data-legacy-change-arg25="${esc(l.id)}" data-legacy-change-arg26="${esc(p.id)}" data-legacy-change-arg27="${esc(u.id)}"></label>
          </div></td>
          <td style="background:var(--theme-primary-soft, #fff5f3);font-weight:600;color:var(--theme-primary-hover, #9e3038)">${d.final !== null ? gradeNumberText(d.final) : "—"}</td></tr>`;
      });
    });
    h += `</tbody></table></div>
      <p style="text-align:left;font-size:.9em;background:var(--theme-secondary-soft, #f3effa);padding:8px;border-radius:8px;margin-top:6px">
        <b>📊 نمره نهایی این درس: ${s.final !== null ? gradeNumberText(s.final) : "—"}</b>
        <span class="muted" style="font-size:.85em"> (میانگین نمرات نهایی واحدها)</span>
      </p>`;
  });
  h += `</div>`;
  return h;
}

async function toggleAllApplyForLesson(lessonId, key, checked) {
  const c = findClassById(karnamehFilter.classId);
  if (!c) return;
  const lesson = getLessonObj(c.classObj, lessonId);
  if (!lesson) return;
  lesson.poudmans.forEach((p) =>
    p.units.forEach((u) => {
      if (!u.applyOptions) u.applyOptions = {};
      u.applyOptions[key] = checked;
    }),
  );
  await saveDB({ classId: c.classObj.id });
  renderKarnamehTabReports();
}

function legacy_generateParentReportText(student, c) {
  let text = `📋 گزارش وضعیت دانش‌آموز\n👤 نام: ${student.name} | کلاس: ${c.name}\n`;
  text += `📅 تاریخ گزارش: ${faDate(todayISO())}\n================================\n\n`;
  let hasData = false;
  (c.lessons || [])
    .filter((lesson) => lesson.usage !== "supplemental")
    .forEach((lesson) => {
      const stats = calcStudentLesson(c, lesson, student.id);
      if (
        stats.att.present +
          stats.att.absent +
          stats.att.late +
          (stats.att.leave || 0) >
          0 ||
        stats.posCount + stats.negCount > 0 ||
        stats.final !== null
      ) {
        hasData = true;
        text += `📚 درس: ${lesson.name} (دبیر: ${lesson.teacher || "---"})\n`;
        text += `- حضور: حاضر ${(stats.att.present || 0) + (stats.att.late || 0)} | غایب ${stats.att.absent} | مرخصی ${stats.att.leave || 0} | تأخیر ${stats.att.late}\n`;
        text += `- امتیازات: ➕ ${stats.posCount} | ➖ ${stats.negCount} | 📝 ${stats.hwCount}\n`;
        text += `- نمرات: ${lesson.gradeMode === "kardanesh" ? "تئوری" : "مستمر"} ${stats.avgM !== null ? gradeNumberText(stats.avgM) : "---"} | ${lesson.gradeMode === "kardanesh" ? "عملی" : "پایانی"} ${stats.avgP !== null ? gradeNumberText(stats.avgP) : "---"}\n`;
        text += `- نمره نهایی: ${stats.final !== null ? gradeNumberText(stats.final) : "---"}${lesson.gradeMode === "kardanesh" ? " | " + gradeStatus(stats) : ""}\n--------------------------------\n`;
      }
    });
  if (!hasData) text += `هنوز هیچ اطلاعاتی برای این دانش‌آموز ثبت نشده است.\n`;
  text += `\n✅ تولید شده توسط کلاس‌یار`;
  return text;
}

// ==================== ثبت گروهی نمرات ====================
