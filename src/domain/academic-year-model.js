(function (root) {
  "use strict";

  // The annual model has one owner for sessions and four independent assessment
  // slots. Legacy semester names are interpreted only at this conversion edge.
  const VERSION = 27,
    slots = Object.freeze([
      "assessment-1",
      "assessment-2",
      "assessment-3",
      "assessment-4",
    ]),
    forbidden = new Set(["__proto__", "prototype", "constructor", "toString"]),
    object = (value) =>
      value !== null &&
      typeof value === "object" &&
      Object.prototype.toString.call(value) === "[object Object]",
    copy = (value) => structuredClone(value);

  function fail(path, reason) {
    throw Object.assign(Error(reason + " («" + path + "»)"), {
      code: "ACADEMIC_YEAR_CONVERSION_CONFLICT",
      path,
    });
  }
  function safeTree(value, path = "data", ancestors = new Set()) {
    if (value === null || ["string", "boolean"].includes(typeof value)) return;
    if (typeof value === "number" && Number.isFinite(value)) return;
    if (!object(value) && !Array.isArray(value))
      fail(path, "مقدار غیرقابل ذخیره در فایل وجود دارد");
    if (ancestors.has(value)) fail(path, "ساختار چرخه‌ای معتبر نیست");
    ancestors.add(value);
    for (const key of Object.keys(value)) {
      if (forbidden.has(key)) fail(path, "کلید ناامن در فایل وجود دارد");
      safeTree(value[key], path + "." + key, ancestors);
    }
    ancestors.delete(value);
  }
  function id(value, path) {
    if (
      typeof value !== "string" ||
      !/^[A-Za-z0-9_-]{1,120}$/.test(value) ||
      forbidden.has(value)
    )
      fail(path, "شناسه معتبر نیست");
    return value;
  }
  function index(values, path) {
    if (!Array.isArray(values)) fail(path, "فهرست معتبر نیست");
    const result = new Map();
    for (const value of values) {
      if (!object(value)) fail(path, "عضو فهرست معتبر نیست");
      const key = id(value.id, path);
      if (result.has(key)) fail(path + "." + key, "شناسه تکراری است");
      result.set(key, value);
    }
    return result;
  }
  function canonical(value) {
    return Array.isArray(value)
      ? value.map(canonical)
      : object(value)
        ? Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((key) => [key, canonical(value[key])]),
          )
        : value;
  }
  const same = (a, b) =>
    JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
  function equalField(target, source, field, path) {
    if (!Object.hasOwn(source, field)) return;
    if (Object.hasOwn(target, field) && !same(target[field], source[field]))
      fail(path + "." + field, "دو مقدار متفاوت قابل ادغام خودکار نیستند");
    target[field] = copy(source[field]);
  }
  function mergeFields(target, source, omitted, path) {
    for (const field of Object.keys(source))
      if (!omitted.includes(field)) equalField(target, source, field, path);
  }
  function legacyRole(period, data) {
    const label = period.term ?? data.settings?.academicTerm;
    const inferred = { اول: "first", دوم: "second" }[
      String(label || "").split(" — بازیابی ")[0]
    ];
    if (period.termKind && inferred && period.termKind !== inferred)
      fail(period.id, "عنوان و شناسهٔ نیم‌سال قدیمی با هم سازگار نیستند");
    const role = period.termKind || inferred;
    const saved = data.settings?.academicTerm;
    if (saved !== undefined && label !== undefined && saved !== label)
      fail(period.id, "عنوان نیم‌سال فهرست و دادهٔ داخل فایل متفاوت‌اند");
    if (
      !role &&
      (data.schools || []).every((school) =>
        school.classes.every((classroom) =>
          classroom.lessons.every(
            (lesson) => Object.keys(lesson.kardaneshScores || {}).length === 0,
          ),
        ),
      )
    )
      return "unscoped";
    if (!["first", "second"].includes(role))
      fail(period.id, "نیم‌سال فایل قدیمی مشخص نیست؛ انتخاب حدسی انجام نشد");
    return role;
  }
  function validateScores(bank, students, path, allowed) {
    if (!object(bank)) fail(path, "بانک نمره معتبر نیست");
    for (const [sid, score] of Object.entries(bank)) {
      if (!students.has(sid)) fail(path + "." + sid, "هنرجوی نمره موجود نیست");
      if (!object(score)) fail(path + "." + sid, "رکورد نمره معتبر نیست");
      for (const [field, value] of Object.entries(score)) {
        if (
          !allowed.includes(field) ||
          typeof value !== "number" ||
          !Number.isFinite(value) ||
          value < 0 ||
          value > 20
        )
          fail(path + "." + sid + "." + field, "نمرهٔ ورودی معتبر نیست");
      }
    }
  }
  function assessmentBank(lesson, role, students, path) {
    const bank = lesson.kardaneshScores || {},
      offset = role === "first" ? 0 : 2,
      output = {};
    if (!object(bank)) fail(path, "بانک نمرهٔ قدیمی معتبر نیست");
    const fields = [
      ["midtermPractical", "midtermTheory"],
      ["practical", "theory"],
    ];
    fields.forEach(([practical, theory], stage) => {
      const scores = {};
      for (const [sid, record] of Object.entries(bank)) {
        if (!object(record)) fail(path + "." + sid, "رکورد نمره معتبر نیست");
        const score = {};
        if (record[practical] !== undefined && record[practical] !== null)
          score.practical = record[practical];
        if (record[theory] !== undefined && record[theory] !== null)
          score.theory = record[theory];
        if (Object.keys(score).length) scores[sid] = score;
      }
      validateScores(scores, students, path, ["practical", "theory"]);
      output[slots[offset + stage]] = scores;
    });
    return output;
  }
  function mergeScoreBank(target, source, students, path, fields) {
    source = Object.fromEntries(
      Object.entries(source).map(([sid, score]) => [
        sid,
        object(score)
          ? Object.fromEntries(
              Object.entries(score).filter(
                ([field, value]) =>
                  value !== null &&
                  !(
                    field === "gate" &&
                    fields.includes("c") &&
                    typeof value === "boolean"
                  ),
              ),
            )
          : score,
      ]),
    );
    validateScores(source, students, path, fields);
    for (const [sid, score] of Object.entries(source)) {
      if (
        Object.keys(target[sid] || {}).length &&
        Object.keys(score).length &&
        !same(target[sid], score)
      )
        fail(
          path + "." + sid,
          "دو رکورد نمرهٔ مستقل یا ناقص نباید به یک نمرهٔ تازه تبدیل شوند",
        );
      target[sid] ||= {};
      for (const field of Object.keys(score))
        equalField(target[sid], score, field, path + "." + sid);
    }
  }
  function mergeUnits(target, source, students, path) {
    const existing = index(target, path);
    for (const [uid, unit] of index(source, path)) {
      if (!existing.has(uid)) {
        const fresh = copy(unit);
        fresh.unitScores = {};
        if (fresh.competencyScores !== undefined) fresh.competencyScores = {};
        target.push(fresh);
        existing.set(uid, target.at(-1));
      }
      const next = existing.get(uid);
      mergeFields(
        next,
        unit,
        ["unitScores", "competencyScores"],
        path + "." + uid,
      );
      for (const field of ["unitScores", "competencyScores"]) {
        if (unit[field] === undefined) continue;
        next[field] ||= {};
        mergeScoreBank(
          next[field],
          unit[field],
          students,
          path + "." + uid + "." + field,
          field === "unitScores" ? ["m", "p"] : ["m", "c"],
        );
      }
    }
  }
  function mergeLessons(target, source, students, role, path) {
    const existing = index(target, path);
    for (const [lid, lesson] of index(source, path)) {
      if (!existing.has(lid)) {
        const next = copy(lesson);
        delete next.kardaneshScores;
        if (lesson.usage !== "supplemental")
          next.assessmentScores = Object.fromEntries(
            slots.map((slot) => [slot, {}]),
          );
        next.poudmans = [];
        target.push(next);
        existing.set(lid, next);
      }
      const next = existing.get(lid),
        lessonPath = path + "." + lid;
      if (next.usage !== lesson.usage)
        fail(lessonPath, "کاربرد عادی یا مکمل درس در سوابق یکسان نیست");
      if (lesson.usage === "supplemental") {
        validateSupplementalLesson(lesson, lessonPath);
        mergeFields(next, lesson, [], lessonPath);
        continue;
      }
      mergeFields(
        next,
        lesson,
        ["kardaneshScores", "poudmans", "assessmentScores"],
        lessonPath,
      );
      const assessments = assessmentBank(lesson, role, students, lessonPath);
      for (const [slot, scores] of Object.entries(assessments))
        mergeScoreBank(
          next.assessmentScores[slot],
          scores,
          students,
          lessonPath + ".assessmentScores." + slot,
          ["practical", "theory"],
        );
      const pods = index(next.poudmans, lessonPath + ".poudmans");
      for (const [pid, pod] of index(
        lesson.poudmans || [],
        lessonPath + ".poudmans",
      )) {
        if (!pods.has(pid)) {
          const value = copy(pod);
          value.podScores = {};
          value.units = [];
          next.poudmans.push(value);
          pods.set(pid, value);
        }
        const value = pods.get(pid),
          podPath = lessonPath + ".poudmans." + pid;
        mergeFields(value, pod, ["units", "podScores"], podPath);
        mergeScoreBank(
          value.podScores,
          pod.podScores || {},
          students,
          podPath + ".podScores",
          ["m", "c"],
        );
        mergeUnits(value.units, pod.units || [], students, podPath + ".units");
      }
    }
  }
  function mergeRoster(target, source, path) {
    const known = index([...target.students, ...target.archivedStudents], path);
    for (const [sid, student] of index(
      [...source.students, ...(source.archivedStudents || [])],
      path,
    )) {
      if (known.has(sid))
        mergeFields(known.get(sid), student, [], path + "." + sid);
      else {
        // A student absent from the newest active roster remains historical.
        target.archivedStudents.push(copy(student));
        known.set(sid, target.archivedStudents.at(-1));
      }
    }
    const codes = new Set();
    for (const student of known.values()) {
      if (!student.code) continue;
      if (codes.has(student.code)) fail(path, "کد هنرجویان متفاوت تکراری است");
      codes.add(student.code);
    }
    return new Set(known.keys());
  }
  function mergeSchools(parts) {
    const output = [],
      schools = new Map(),
      classOwners = new Map();
    for (const { data } of parts)
      for (const [sid, school] of index(data.schools, "schools")) {
        if (!schools.has(sid)) {
          const value = copy(school);
          value.classes = [];
          output.push(value);
          schools.set(sid, value);
        }
        const next = schools.get(sid);
        mergeFields(next, school, ["classes"], "schools." + sid);
        const classes = index(next.classes, sid + ".classes");
        for (const [cid, classroom] of index(
          school.classes,
          sid + ".classes",
        )) {
          if (classOwners.has(cid) && classOwners.get(cid) !== sid)
            fail(cid, "یک شناسهٔ کلاس به دو مدرسه تعلق دارد");
          classOwners.set(cid, sid);
          if (classes.has(cid)) continue;
          const value = copy(classroom);
          value.lessons = [];
          value.archivedStudents ||= [];
          next.classes.push(value);
          classes.set(cid, value);
        }
      }
    for (const { period, data, role } of parts)
      for (const school of data.schools)
        for (const classroom of school.classes) {
          const next = schools
              .get(school.id)
              .classes.find((item) => item.id === classroom.id),
            path = school.id + "." + classroom.id,
            students = mergeRoster(next, classroom, path);
          mergeFields(
            next,
            classroom,
            ["students", "archivedStudents", "lessons"],
            path,
          );
          mergeLessons(
            next.lessons,
            classroom.lessons,
            students,
            role,
            path + ".lessons",
          );
          // Source ids are used for diagnostics, never for identity-by-name.
          id(period.id, "sourceWorkspace");
        }
    return output;
  }
  function validateSupplementalLesson(lesson, path) {
    if (Object.hasOwn(lesson, "usage") && lesson.usage !== "supplemental")
      fail(path, "کاربرد درس معتبر نیست");
    if (lesson.usage !== "supplemental") return false;
    if (
      lesson.gradeMode !== "standard" ||
      !Array.isArray(lesson.poudmans) ||
      lesson.poudmans.length ||
      Object.hasOwn(lesson, "gradingPolicy") ||
      (Object.hasOwn(lesson, "kardaneshScores") &&
        (!object(lesson.kardaneshScores) ||
          Object.keys(lesson.kardaneshScores).length)) ||
      (Object.hasOwn(lesson, "assessmentScores") &&
        (!object(lesson.assessmentScores) ||
          Object.values(lesson.assessmentScores).some(
            (bank) => !object(bank) || Object.keys(bank).length,
          ))) ||
      (Object.hasOwn(lesson, "excludedAssessmentScores") &&
        (!Array.isArray(lesson.excludedAssessmentScores) ||
          lesson.excludedAssessmentScores.length))
    )
      fail(
        path,
        "زنگ مکمل نباید پودمان، قواعد ارزشیابی یا نمرهٔ مستقل داشته باشد",
      );
    return true;
  }
  function validate(data, catalog) {
    safeTree({ data, catalog });
    if (
      !object(data) ||
      data.schemaVersion !== VERSION ||
      !object(data.settings) ||
      Object.hasOwn(data.settings, "academicTerm") ||
      !object(catalog) ||
      catalog.scope !== "academic-year" ||
      Object.hasOwn(catalog, "term") ||
      Object.hasOwn(catalog, "termKind") ||
      typeof catalog.closed !== "boolean" ||
      !Number.isSafeInteger(catalog.revision) ||
      catalog.revision < 1
    )
      fail("year", "ساختار سالانه معتبر نیست");
    id(catalog.id, "workspace");
    const year = root.EduAcademicYear.normalize(catalog.year),
      classes = new Map(),
      occupied = new Set(),
      recordIds = new Set();
    if (data.settings.academicYear !== year || catalog.year !== year)
      fail("year", "سال فهرست و دادهٔ داخل فایل باید یکسان و استاندارد باشند");
    for (const [sid, school] of index(data.schools, "schools"))
      for (const [cid, classroom] of index(school.classes, sid + ".classes")) {
        if (classes.has(cid)) fail(cid, "شناسهٔ کلاس تکراری است");
        const students = new Set(
            index(
              [...classroom.students, ...(classroom.archivedStudents || [])],
              cid + ".students",
            ).keys(),
          ),
          lessons = index(classroom.lessons, cid + ".lessons");
        classes.set(cid, { schoolId: sid, lessons });
        for (const [lid, lesson] of lessons) {
          const path = cid + "." + lid;
          if (validateSupplementalLesson(lesson, path)) continue;
          if (Object.hasOwn(lesson, "excludedAssessmentScores")) {
            const excluded = lesson.excludedAssessmentScores;
            if (
              !Array.isArray(excluded) ||
              excluded.some(
                (record) =>
                  !object(record) ||
                  Object.keys(record).length !== 4 ||
                  !students.has(record.studentId) ||
                  ![...slots, "midterm", "final"].includes(record.stage) ||
                  !["practical", "theory"].includes(record.field) ||
                  !Number.isFinite(record.value) ||
                  record.value < 0 ||
                  record.value > 20,
              )
            )
              fail(path, "سوابق نمرهٔ خارج از روش ارزشیابی معتبر نیست");
          }
          if (Object.hasOwn(lesson, "kardaneshScores"))
            fail(path, "بانک نمرهٔ قدیمی نباید در مدل سالانه ذخیره شود");
          if (
            !object(lesson.assessmentScores) ||
            Object.keys(lesson.assessmentScores).length !== slots.length ||
            slots.some((slot) => !Object.hasOwn(lesson.assessmentScores, slot))
          )
            fail(path, "چهار مرحلهٔ مستقل ارزشیابی باید مشخص باشند");
          for (const slot of slots)
            validateScores(
              lesson.assessmentScores[slot],
              students,
              path + "." + slot,
              ["practical", "theory"],
            );
          for (const [pid, pod] of index(
            lesson.poudmans || [],
            path + ".poudmans",
          )) {
            validateScores(pod.podScores || {}, students, path + "." + pid, [
              "m",
              "c",
            ]);
            for (const [uid, unit] of index(
              pod.units || [],
              path + "." + pid + ".units",
            )) {
              validateScores(
                unit.unitScores || {},
                students,
                path + "." + uid,
                ["m", "p"],
              );
              validateScores(
                unit.competencyScores || {},
                students,
                path + "." + uid,
                ["m", "c"],
              );
            }
          }
        }
      }
    for (const field of ["sessions", "notHeldSessions"])
      for (const [rid, record] of index(data[field] || [], field)) {
        const classroom = classes.get(record.classId),
          slot = record.date + "|" + record.period;
        if (recordIds.has(rid))
          fail(field + "." + rid, "شناسهٔ جلسه تکراری است");
        recordIds.add(rid);
        if (
          !root.EduAcademicYear.validDate(record.date) ||
          !Number.isInteger(record.period) ||
          record.period < 0 ||
          record.period > 11 ||
          !classroom ||
          classroom.schoolId !== record.schoolId ||
          !classroom.lessons.has(record.lessonId)
        )
          fail(field + "." + rid, "تاریخ، زنگ یا مالک جلسه معتبر نیست");
        const hasSource = Object.hasOwn(record, "scheduledLessonId"),
          hasSourceName = Object.hasOwn(record, "scheduledLessonName"),
          actual = classroom.lessons.get(record.lessonId),
          source = classroom.lessons.get(record.scheduledLessonId);
        if (
          hasSource !== hasSourceName ||
          (field === "sessions" && actual.usage === "supplemental") ||
          (hasSource &&
            (field !== "sessions" ||
              !source ||
              (source.usage !== "supplemental" &&
                !root.EduSupplementalMigration?.isPendingSource(
                  data.supplementalPlans,
                  record.classId,
                  record.scheduledLessonId,
                  data.sessions,
                )) ||
              record.scheduledLessonId === record.lessonId ||
              typeof record.scheduledLessonName !== "string" ||
              !record.scheduledLessonName.trim() ||
              record.scheduledLessonName.length > 10000))
        )
          fail(field + "." + rid, "درس مبدأ و مقصد جلسهٔ مکمل معتبر نیستند");
        if (occupied.has(slot)) fail(slot, "روز و زنگ جلسه تکراری است");
        occupied.add(slot);
        if (Object.hasOwn(record, "academicTerm"))
          fail(field + "." + rid, "جلسهٔ سالانه نباید به نیم‌سال وابسته باشد");
      }
    return true;
  }
  function assessment(lesson, slot) {
    if (!slots.includes(slot)) fail("assessment", "مرحلهٔ ارزشیابی معتبر نیست");
    if (!object(lesson?.assessmentScores?.[slot]))
      fail("assessment", "بانک نمرات مرحله موجود نیست");
    // A detached view for calculation/export. Editing this object cannot mutate
    // another assessment or the saved annual course.
    const output = copy(lesson);
    delete output.assessmentScores;
    output.kardaneshScores = copy(lesson.assessmentScores[slot]);
    return output;
  }
  function gradeField(value) {
    const match =
      typeof value === "string" &&
      /^assessment([1-4])(Practical|Theory)$/.exec(value);
    return match
      ? { slot: "assessment-" + match[1], field: match[2].toLowerCase() }
      : null;
  }
  function initializeLesson(lesson) {
    if (validateSupplementalLesson(lesson, lesson.id)) return lesson;
    if (lesson.kardaneshScores && Object.keys(lesson.kardaneshScores).length)
      fail(lesson.id, "نمرهٔ قدیمی باید پیش از ثبت سالانه تبدیل شود");
    delete lesson.kardaneshScores;
    lesson.assessmentScores ||= Object.fromEntries(
      slots.map((slot) => [slot, {}]),
    );
    return lesson;
  }
  function planInstallation(value, { decode, collect, validateLegacy } = {}) {
    if (
      typeof decode !== "function" ||
      typeof collect !== "function" ||
      typeof validateLegacy !== "function"
    )
      fail("installation", "اعتبارسنج و مبدل رکوردها باید صریح باشند");
    // Validate the entire source, including historical reports and undo, before
    // preparing any replacement. This operation never touches browser storage.
    const prepared = validateLegacy(copy(value)),
      source = prepared.value,
      groups = new Map(),
      mapping = new Map(),
      years = [],
      output = copy(source);
    safeTree(source);
    if (source.format !== "EduManager.FullBackup")
      fail("installation", "فایل، پشتیبان کامل مدرسه نیست");
    for (const period of source.stores.catalog) {
      const year = root.EduAcademicYear.normalize(period.year);
      if (!groups.has(year)) groups.set(year, []);
      groups.get(year).push({
        period,
        data: decode(
          source.stores.records.filter((row) => row.workspace === period.id),
          { workspaceId: period.id },
        ).data,
      });
    }
    output.stores.catalog = [];
    output.stores.records = [];
    output.reportDrafts = {};
    for (const [year, parts] of groups) {
      const converted =
          parts.length === 1 && parts[0].period.scope === "academic-year"
            ? {
                data: copy(parts[0].data),
                catalog: copy(parts[0].period),
                sourceMap: {},
              }
            : convert(parts),
        targetId = converted.catalog.id;
      validate(converted.data, converted.catalog);
      for (const { period } of parts) mapping.set(period.id, targetId);
      const notes = {},
        recoveredNotes = {};
      const mergeNotes = (target, incoming, owner) => {
        for (const [key, note] of Object.entries(incoming || {})) {
          const segments = key.split("|");
          if (segments[0] !== owner)
            fail(key, "مالک یادداشت گزارش با منبع آن متفاوت است");
          segments[0] = targetId;
          if (segments[1] === "annual" && /academic-year:/.test(segments[2]))
            segments[2] =
              "year:" +
              year +
              ";academic-year:" +
              year +
              (segments[2].endsWith(";ack=1") ? ";ack=1" : "");
          if (segments[1] === "annual" && segments[2] !== "academic-year")
            for (const at of [2, 3])
              if (parts.some(({ period }) => period.id === segments[at]))
                segments[at] = targetId;
          equalField(
            target,
            { [segments.join("|")]: note },
            segments.join("|"),
            "reportDrafts",
          );
        }
      };
      for (const { period } of parts) {
        mergeNotes(notes, source.reportDrafts?.[period.id], period.id);
        mergeNotes(recoveredNotes, period.reportNotesRecovery, period.id);
      }
      if (Object.keys(recoveredNotes).length || Object.keys(notes).length)
        converted.catalog.reportNotesRecovery = { ...recoveredNotes, ...notes };
      else delete converted.catalog.reportNotesRecovery;
      output.reportDrafts[targetId] = notes;
      output.stores.catalog.push(converted.catalog);
      for (const [logical, record] of collect(converted.data))
        output.stores.records.push({
          key: targetId + "|" + logical,
          workspace: targetId,
          logical,
          value: record,
        });
      years.push({
        year,
        workspaceId: targetId,
        sources: parts.map(({ period }) => period.id),
        sourceMap: converted.sourceMap,
      });
    }
    const owner = (row) =>
      row.workspace === undefined
        ? row
        : { ...row, workspace: mapping.get(row.workspace) || row.workspace };
    output.stores.events = (output.stores.events || []).map(owner);
    output.stores.reports = (output.stores.reports || []).map(owner);
    output.stores.backups = (output.stores.backups || []).map(owner);
    // Old undo payloads refer to two different record graphs. They are retained
    // in the immutable source archive, never made executable against the new one.
    output.stores.undo = [];
    output.stores.drafts = (output.stores.drafts || [])
      .filter((row) => !Array.isArray(row.entries))
      .map(owner);
    const portableDrafts = new Map();
    for (const draft of [
      ...(source.gradeDrafts || []),
      ...(source.stores.drafts || []).filter((row) =>
        Array.isArray(row.entries),
      ),
    ]) {
      const previous = portableDrafts.get(draft.key);
      if (
        !previous ||
        draft.generation > previous.generation ||
        (draft.generation === previous.generation &&
          String(draft.updatedAt) > String(previous.updatedAt))
      )
        portableDrafts.set(draft.key, draft);
    }
    output.gradeDrafts = [...portableDrafts.values()].map((draft) => {
      const period = source.stores.catalog.find(
          (row) => row.id === draft.workspace,
        ),
        target = mapping.get(draft.workspace);
      if (!period || !target) fail(draft.key, "سال پیش‌نویس موجود نیست");
      const role =
        period.scope === "academic-year"
          ? null
          : legacyRole(period, { settings: {} });
      return {
        ...copy(draft),
        workspace: target,
        // Keep independently edited old workspaces in different tab owners.
        // A suffix after the document token is insufficient: draft recovery
        // intentionally selects only the newest generation of each tab.
        key:
          period.scope === "academic-year"
            ? draft.key
            : [
                "Edu24",
                "drafts",
                target,
                "source-" +
                  period.id.length +
                  "-" +
                  period.id +
                  "-" +
                  draft.key.split(".")[3],
                ...draft.key.split(".").slice(4),
              ].join("."),
        entries: draft.entries.map((entry) => {
          const next = copy(entry);
          if (!["k", "u", "pod", "unit"].includes(next.kind))
            fail(draft.key, "نوع پیش‌نویس قابل تشخیص نیست");
          if (next.kind === "k" && !gradeField(next.field)) {
            if (
              !role ||
              ![
                "practical",
                "theory",
                "midtermPractical",
                "midtermTheory",
              ].includes(next.field)
            )
              fail(draft.key, "مرحلهٔ پیش‌نویس قابل تشخیص نیست");
            const number =
              (role === "first" ? 0 : 2) +
              (next.field.startsWith("midterm") ? 1 : 2);
            next.field =
              "assessment" +
              number +
              (/Practical$|^practical$/.test(next.field)
                ? "Practical"
                : "Theory");
          }
          next.review = true;
          next.error = "انتقال به سال تحصیلی؛ مقدار را بررسی و تأیید کنید.";
          return next;
        }),
      };
    });
    output.activeWorkspace = mapping.get(source.activeWorkspace);
    if (!output.activeWorkspace)
      fail("activeWorkspace", "سال فعال در فایل موجود نیست");
    output.schemaVersion = VERSION;
    output.version = 3;
    return { value: output, years, archive: copy(value) };
  }
  function convert(parts, { workspaceId } = {}) {
    safeTree(parts);
    if (!Array.isArray(parts) || !parts.length)
      fail("parts", "اطلاعات سال تحصیلی موجود نیست");
    const sources = copy(parts),
      prepared = parts.map(({ period, data }) => {
        if (!object(period) || !object(data) || !object(data.settings))
          fail("parts", "ساختار اطلاعات سال معتبر نیست");
        id(period.id, "workspace");
        const year = root.EduAcademicYear.normalize(period.year);
        if (root.EduAcademicYear.normalize(data.settings.academicYear) !== year)
          fail(period.id, "سال فهرست و دادهٔ داخل فایل متفاوت‌اند");
        if (
          data.schemaVersion !== undefined &&
          (!Number.isInteger(data.schemaVersion) ||
            data.schemaVersion < 22 ||
            data.schemaVersion > 26)
        )
          fail(period.id, "این تبدیل فقط برای فایل‌های قدیمی است");
        if (
          !Number.isSafeInteger(period.revision) ||
          period.revision < 0 ||
          typeof period.closed !== "boolean"
        )
          fail(period.id, "نسخه یا وضعیت قفل اطلاعات معتبر نیست");
        return { period, data, role: legacyRole(period, data), year };
      });
    if (new Set(prepared.map((part) => part.year)).size !== 1)
      fail("year", "سال‌های تحصیلی مختلف قابل ادغام نیستند");
    if (
      prepared.length > 1 &&
      prepared.some((part) => part.role === "unscoped")
    )
      fail(
        "parts",
        "منبع بدون نقش مشخص را نمی‌توان با نسخهٔ دیگری از همین سال ادغام کرد",
      );
    if (
      new Set(
        prepared
          .filter((part) => part.role !== "unscoped")
          .map((part) => part.role),
      ).size !== prepared.filter((part) => part.role !== "unscoped").length
    )
      fail(
        "parts",
        "از یک نیم‌سال چند نسخه وجود دارد؛ منبع معتبر باید مشخص شود",
      );
    if (
      new Set(prepared.map((part) => part.period.id)).size !== prepared.length
    )
      fail("parts", "شناسهٔ منبع تکراری است");
    prepared.sort(
      (a, b) => (a.role === "second" ? 0 : 1) - (b.role === "second" ? 0 : 1),
    );
    const newest = prepared[0],
      output = copy(newest.data),
      year = newest.year,
      targetId = id(workspaceId || newest.period.id, "workspace"),
      records = new Map(),
      occupied = new Map(),
      sourceMap = {};
    output.schools = mergeSchools(prepared);
    output.sessions = [];
    output.notHeldSessions = [];
    output.schemaVersion = VERSION;
    delete output.settings.academicTerm;
    output.settings.academicYear = year;
    // A schedule conflict is not solved by taking whichever tab was open last.
    for (const part of prepared) {
      mergeFields(
        output,
        part.data,
        [
          "schemaVersion",
          "settings",
          "schools",
          "sessions",
          "notHeldSessions",
          "migrationWarnings",
        ],
        "data",
      );
      mergeFields(
        output.settings,
        part.data.settings,
        ["academicYear", "academicTerm"],
        "settings",
      );
      const map = { sessions: {}, notHeldSessions: {} };
      sourceMap[part.period.id] = map;
      for (const field of ["sessions", "notHeldSessions"])
        for (const [sourceId, original] of index(
          part.data[field] || [],
          part.period.id + "." + field,
        )) {
          const slot = original.date + "|" + original.period;
          if (occupied.has(slot))
            fail(slot, "دو جلسه یا علت لغو برای یک روز و زنگ وجود دارد");
          occupied.set(slot, true);
          const record = copy(original);
          let nextId = sourceId,
            sequence = 1;
          while (records.has(nextId)) {
            const suffix = "_annual_" + sequence++;
            nextId = sourceId.slice(0, 120 - suffix.length) + suffix;
          }
          records.set(nextId, true);
          record.id = nextId;
          delete record.academicTerm;
          output[field].push(record);
          map[field][sourceId] = nextId;
        }
    }
    output.migrationWarnings = [
      ...new Set(prepared.flatMap(({ data }) => data.migrationWarnings || [])),
    ];
    const catalog = copy(newest.period);
    catalog.id = targetId;
    catalog.scope = "academic-year";
    catalog.revision = Math.max(1, catalog.revision);
    catalog.legacySources = prepared.map(({ period, role }) => ({
      id: period.id,
      role,
      revision: period.revision,
    }));
    catalog.year = year;
    catalog.closed = prepared.every(({ period }) => period.closed === true);
    delete catalog.term;
    delete catalog.termKind;
    delete catalog.reportSource;
    validate(output, catalog);
    return { data: output, catalog, sourceMap, archive: sources };
  }

  root.EduAcademicYearModel = Object.freeze({
    version: VERSION,
    slots,
    convert,
    validate,
    assessment,
    gradeField,
    initializeLesson,
    planInstallation,
  });
})(globalThis);
