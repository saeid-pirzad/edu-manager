(function (root) {
  "use strict";
  const FORMAT = "EduManager.DeputyExchange",
    MAX_BYTES = 32 * 1024 * 1024,
    RESERVED = new Set(["__proto__", "constructor", "prototype"]),
    policyKeys = [
      "version",
      "revision",
      "method",
      "year",
      "branch",
      "grade",
      "field",
      "code",
      "authority",
      "circularNumber",
      "circularDate",
      "reference",
      "confirmed",
      "practicalWeight",
      "theoryMin",
      "practicalMin",
      "passMin",
      "mostamarMax",
      "competencyFactor",
      "competencyMin",
      "moduleMin",
      "continuousStep",
      "requireGate",
      "unitCount",
      "dualConfigurable",
      "subjectType",
      "modularScope",
    ];
  function fail(message, code = "DEPUTY_INVALID") {
    throw Object.assign(Error(message), { code });
  }
  function tree(value, { maxBytes = MAX_BYTES, maxNodes = 600000 } = {}) {
    const pending = [[value, 0]],
      seen = new WeakSet();
    let nodes = 0,
      bytes = 0;
    while (pending.length) {
      const [item, depth] = pending.pop();
      if (++nodes > maxNodes || depth > 28)
        fail("حجم یا عمق فایل بیش از حد مجاز است.");
      if (typeof item === "string") bytes += item.length * 3;
      else if (item && typeof item === "object") {
        if (Array.isArray(item) && item.length > maxNodes)
          fail("تعداد اعضای آرایه بیش از حد مجاز است.", "DEPUTY_SIZE_LIMIT");
        if (seen.has(item))
          fail("دادهٔ چرخه‌ای یا ارجاع مشترک در فایل مجاز نیست.");
        seen.add(item);
        if (
          !Array.isArray(item) &&
          Object.prototype.toString.call(item) !== "[object Object]"
        )
          fail("فقط دادهٔ JSON قابل دریافت است.");
        // JSON.stringify can execute an inherited toJSON hook. Reject it
        // without reading/invoking getters before measuring serialization.
        let prototype = item,
          ancestors = 0;
        while (prototype) {
          if (++ancestors > 4) fail("نمونهٔ اجرایی در دادهٔ JSON مجاز نیست.");
          const hook = Object.getOwnPropertyDescriptor(prototype, "toJSON");
          if (hook && (!("value" in hook) || typeof hook.value === "function"))
            fail("دادهٔ اجرایی مجاز نیست.");
          prototype = Object.getPrototypeOf(prototype);
        }
        const keys = Object.keys(item);
        if (
          Array.isArray(item) &&
          (keys.length !== item.length ||
            keys.some((key, index) => key !== String(index)))
        )
          fail("آرایهٔ پراکنده یا دارای ویژگی اضافی، JSON معتبر تبادل نیست.");
        for (const key of keys) {
          if (RESERVED.has(key)) fail("کلید غیرمجاز در فایل.");
          bytes += key.length * 3;
          const descriptor = Object.getOwnPropertyDescriptor(item, key);
          if (!descriptor || !("value" in descriptor))
            fail("دادهٔ اجرایی مجاز نیست.");
          pending.push([descriptor.value, depth + 1]);
        }
      } else if (item !== null && !["number", "boolean"].includes(typeof item))
        fail("مقدار غیر JSON در فایل.");
      else if (typeof item === "number" && !Number.isFinite(item))
        fail("عدد نامعتبر در فایل.");
      if (bytes > maxBytes)
        fail("حجم داده بیش از حد مجاز فایل است.", "DEPUTY_SIZE_LIMIT");
    }
    // The conservative tree budget omits JSON punctuation and numeric text.
    // Machine files use compact JSON; measure those exact UTF-8 bytes too so
    // every accepted export fits the same byte limit used when reading it.
    const serialized = JSON.stringify(value);
    let encodedBytes = 0;
    for (let index = 0; index < serialized.length; index++) {
      const point = serialized.charCodeAt(index);
      if (point <= 127) encodedBytes++;
      else if (point <= 2047) encodedBytes += 2;
      else if (
        point >= 55296 &&
        point <= 56319 &&
        serialized.charCodeAt(index + 1) >= 56320 &&
        serialized.charCodeAt(index + 1) <= 57343
      ) {
        encodedBytes += 4;
        index++;
      } else encodedBytes += 3;
      if (encodedBytes > maxBytes)
        fail("حجم واقعی فایل JSON بیش از حد مجاز است.", "DEPUTY_SIZE_LIMIT");
    }
  }
  function object(value, allowed) {
    if (!value || typeof value !== "object" || Array.isArray(value))
      fail("ساختار فایل معتبر نیست.");
    if (allowed && Object.keys(value).some((key) => !allowed.includes(key)))
      fail("فیلد ناشناخته در فایل تبادل.");
    return value;
  }
  function array(value, max = 100000) {
    if (!Array.isArray(value) || value.length > max)
      fail("تعداد ردیف‌ها معتبر نیست.");
    return value;
  }
  function text(value, max = 10000, required = false) {
    if (
      typeof value !== "string" ||
      value.length > max ||
      (required && !value.trim()) ||
      [...value].some((character) => {
        const point = character.charCodeAt(0);
        return point < 32 && ![9, 10, 13].includes(point);
      })
    )
      fail("متن فایل معتبر نیست.");
    return value;
  }
  function id(value) {
    if (
      typeof value !== "string" ||
      !/^[A-Za-z0-9_-]{1,120}$/.test(value) ||
      Object.getOwnPropertyNames(Object.prototype).includes(value) ||
      RESERVED.has(value)
    )
      fail("شناسهٔ فایل معتبر نیست.");
    return value;
  }
  function code(value) {
    if (typeof value !== "string") fail("کد ثابت مدرسه و دبیر لازم است.");
    const result = value
      .trim()
      .replace(/[۰-۹٠-٩]/g, (digit) =>
        String(digit.charCodeAt(0) - (digit >= "۰" ? 1776 : 1632)),
      )
      .toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9_-]{0,63}$/.test(result))
      fail("کد ثابت باید ۱ تا ۶۴ حرف لاتین، عدد، خط تیره یا زیرخط باشد.");
    return result;
  }
  function integer(value, min = 0, max = Number.MAX_SAFE_INTEGER) {
    if (!Number.isSafeInteger(value) || value < min || value > max)
      fail("عدد صحیح نامعتبر است.");
    return value;
  }
  function numeric(value, max = 20) {
    if (
      typeof value !== "number" ||
      !Number.isFinite(value) ||
      value < 0 ||
      value > max
    )
      fail("نمره یا امتیاز خارج از دامنهٔ مجاز است.");
    return value;
  }
  function date(value) {
    if (
      typeof value !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(Date.parse(value + "T00:00:00Z")) ||
      new Date(value + "T00:00:00Z").toISOString().slice(0, 10) !== value
    )
      fail("تاریخ جلسه نامعتبر است.");
    return value;
  }
  function timestamp(value) {
    if (
      typeof value !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value) ||
      !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString().replace(".000Z", "Z") !==
        value.replace(".000Z", "Z")
    )
      fail("زمان فایل نامعتبر است.");
    return value;
  }
  function year(value) {
    if (
      typeof value !== "string" ||
      !/^\d{4}-\d{4}$/.test(value) ||
      Number(value.slice(5)) !== Number(value.slice(0, 4)) + 1
    )
      fail("سال تحصیلی فایل نامعتبر است.");
    return root.EduAcademicYear.normalize(value);
  }
  const pick = (value, keys) =>
    Object.fromEntries(
      keys
        .filter((key) => value?.[key] !== undefined)
        .map((key) => [key, structuredClone(value[key])]),
    );
  function student(value) {
    object(value, ["id", "name", "code", "recovered"]);
    id(value.id);
    text(value.name, 1000, true);
    if (value.code !== undefined) text(value.code, 120);
    if (value.recovered !== undefined && typeof value.recovered !== "boolean")
      fail("وضعیت هنرجو نامعتبر است.");
  }
  function unique(rows, validateRow, seen = new Set()) {
    for (const row of rows) {
      validateRow(row);
      if (seen.has(row.id)) fail("شناسهٔ تکراری در فایل تبادل.");
      seen.add(row.id);
    }
    return seen;
  }
  function scoreMap(value, fields, students, policy, kind) {
    object(value);
    if (Object.keys(value).length > 10000)
      fail("تعداد نمرات بیش از حد مجاز است.");
    for (const [sid, entry] of Object.entries(value)) {
      id(sid);
      if (!students.has(sid)) fail("نمره برای هنرجوی ناموجود است.");
      object(entry, fields);
      for (const [key, amount] of Object.entries(entry)) {
        if (key === "gate") {
          if (typeof amount !== "boolean")
            fail("وضعیت معیار پودمان نامعتبر است.");
        } else if (amount !== null) {
          numeric(amount);
          if (
            ["pod", "unit"].includes(kind) &&
            (!policy ||
              policy.method !== "modular" ||
              !root.EduPolicy.parse(String(amount), policy, key, kind).ok)
          )
            fail("نمرهٔ پودمانی معتبر نیست.");
        }
      }
    }
  }
  function course(value, students, academicYear, seen, annual = false) {
    object(value, [
      "id",
      "name",
      "teacher",
      "gradeMode",
      "weightMostamar",
      "weightPayani",
      "gradingPolicy",
      "courseInfo",
      "kardaneshScores",
      "assessmentScores",
      "poudmans",
    ]);
    if (
      annual
        ? value.kardaneshScores !== undefined ||
          value.assessmentScores === undefined
        : value.assessmentScores !== undefined
    )
      fail("نسخهٔ فایل با ساختار نمرات درس سازگار نیست.");
    id(value.id);
    text(value.name, 1000, true);
    if (value.teacher !== undefined) text(value.teacher, 1000);
    if (!["standard", "kardanesh"].includes(value.gradeMode))
      fail("نوع درس نامعتبر است.");
    numeric(value.weightMostamar, 100);
    numeric(value.weightPayani, 100);
    if (
      value.gradeMode === "standard" &&
      value.weightMostamar + value.weightPayani !== 100
    )
      fail("وزن‌های درس نامعتبر است.");
    if (value.courseInfo !== undefined) {
      object(value.courseInfo, [
        "year",
        "grade",
        "field",
        "code",
        "authority",
        "branch",
      ]);
      for (const item of Object.values(value.courseInfo)) text(item, 2000);
      if (
        value.courseInfo.year !== undefined &&
        value.courseInfo.year !== academicYear
      )
        fail("سال مشخصات درس متفاوت است.");
    }
    if (value.gradingPolicy !== undefined) {
      object(value.gradingPolicy, policyKeys);
      root.EduPolicy.validate(value.gradingPolicy);
      if (
        value.gradingPolicy.year !== academicYear ||
        (value.gradeMode === "kardanesh") !==
          (value.gradingPolicy.method === "dual")
      )
        fail("قواعد درس با سال و روش آن یکسان نیست.");
    }
    scoreMap(
      value.kardaneshScores || {},
      ["practical", "theory", "midtermPractical", "midtermTheory"],
      students,
    );
    if (value.assessmentScores !== undefined) {
      const slots = [1, 2, 3, 4].map((n) => "assessment-" + n);
      object(value.assessmentScores, slots);
      for (const slot of slots)
        scoreMap(
          value.assessmentScores[slot],
          ["practical", "theory"],
          students,
        );
    }
    unique(
      array(value.poudmans, 20),
      (pod) => {
        object(pod, ["id", "name", "podScores", "units"]);
        id(pod.id);
        text(pod.name, 1000, true);
        scoreMap(
          pod.podScores,
          ["m", "c", "gate"],
          students,
          value.gradingPolicy,
          "pod",
        );
        if (
          root.EduPolicy.unitBased(value.gradingPolicy) &&
          Object.keys(pod.podScores).length
        )
          fail("درس دارای ارزشیابی واحد کار، نمرهٔ مستقیم پودمان ندارد.");
        unique(
          array(pod.units, 10),
          (unit) => {
            object(unit, [
              "id",
              "name",
              "unitScores",
              "competencyScores",
              "applyOptions",
            ]);
            id(unit.id);
            text(unit.name, 1000, true);
            scoreMap(unit.unitScores, ["m", "p"], students);
            if (unit.competencyScores !== undefined) {
              scoreMap(
                unit.competencyScores,
                ["m", "c"],
                students,
                value.gradingPolicy,
                "unit",
              );
              if (
                !root.EduPolicy.unitBased(value.gradingPolicy) &&
                Object.keys(unit.competencyScores).length
              )
                fail("نمرهٔ شایستگی واحد کار با روش درس سازگار نیست.");
            }
            if (unit.applyOptions !== undefined) {
              object(unit.applyOptions, [
                "pos",
                "neg",
                "hw",
                "present",
                "late",
              ]);
              if (
                Object.values(unit.applyOptions).some(
                  (item) => typeof item !== "boolean",
                )
              )
                fail("گزینهٔ واحد نامعتبر است.");
            }
          },
          seen,
        );
        if (value.gradingPolicy?.method === "modular" && !pod.units.length)
          fail("واحد پودمان خالی است.");
      },
      seen,
    );
    if (value.gradingPolicy?.method === "modular" && !value.poudmans.length)
      fail("درس پودمانی بدون پودمان است.");
  }
  function period(value, packet) {
    object(value, [
      "id",
      "termKind",
      "scope",
      "assessmentRounding",
      "previousSources",
      "revision",
      "closed",
      "school",
      "sessions",
    ]);
    id(value.id);
    integer(value.revision);
    if (
      (packet.version === 2
        ? value.scope !== "academic-year" || value.termKind !== undefined
        : !["first", "second"].includes(value.termKind) ||
          value.scope !== undefined ||
          value.previousSources !== undefined) ||
      typeof value.closed !== "boolean"
    )
      fail("ترم فایل نامعتبر است.");
    if (
      value.assessmentRounding !== undefined &&
      (value.scope !== "academic-year" ||
        !value.closed ||
        !["exact", "quarter-up", "truncate-2"].includes(
          value.assessmentRounding,
        ))
    )
      fail("شیوهٔ گردکردن نمرات سال تحصیلی نامعتبر است.");
    if (value.previousSources !== undefined)
      unique(array(value.previousSources, 2), (source) => {
        object(source, ["id", "role", "revision"]);
        id(source.id);
        integer(source.revision);
        if (!["first", "second", "unscoped"].includes(source.role))
          fail("شناسهٔ سابقهٔ انتقال معتبر نیست.");
      });
    object(value.school, ["id", "name", "classes"]);
    if (id(value.school.id) !== packet.school.id)
      fail("مدرسهٔ ترم متفاوت است.");
    text(value.school.name, 1000, true);
    const seen = new Set([value.school.id]),
      classes = new Map(),
      lessons = new Map();
    unique(
      array(value.school.classes, 1000),
      (classroom) => {
        object(classroom, [
          "id",
          "name",
          "grade",
          "field",
          "students",
          "archivedStudents",
          "lessons",
        ]);
        id(classroom.id);
        text(classroom.name, 1000, true);
        if (
          classroom.grade !== undefined &&
          !["", "10", "11", "12"].includes(classroom.grade)
        )
          fail("پایهٔ کلاس نامعتبر است.");
        if (classroom.field !== undefined) text(classroom.field, 1000);
        const students = unique(array(classroom.students, 5000), student);
        unique(array(classroom.archivedStudents, 5000), student, students);
        classes.set(classroom.id, { classroom, students });
        unique(
          array(classroom.lessons, 1000),
          (lesson) => {
            course(
              lesson,
              students,
              packet.academicYear,
              seen,
              packet.version === 2,
            );
            lessons.set(lesson.id, { classId: classroom.id, lesson });
          },
          seen,
        );
      },
      seen,
    );
    const slots = new Set();
    unique(
      array(value.sessions),
      (session) => {
        object(session, [
          "id",
          "schoolId",
          "classId",
          "lessonId",
          "date",
          "period",
          "poudmanId",
          "unitId",
          "roster",
          "attendance",
          "scores",
        ]);
        id(session.id);
        id(session.schoolId);
        id(session.classId);
        id(session.lessonId);
        const classroom = classes.get(session.classId),
          lesson = lessons.get(session.lessonId);
        if (
          session.schoolId !== packet.school.id ||
          !classroom ||
          lesson?.classId !== session.classId
        )
          fail("ارتباط جلسه با مدرسه و درس نامعتبر است.");
        date(session.date);
        if (!root.EduAcademicYear.contains(packet.academicYear, session.date))
          fail("جلسه خارج از سال تحصیلی فایل است.");
        integer(session.period, 0, 11);
        const slot = [session.classId, session.date, session.period].join("|");
        if (slots.has(slot)) fail("جلسهٔ تکراری برای کلاس و زنگ.");
        slots.add(slot);
        const pod =
          session.poudmanId === null
            ? null
            : lesson.lesson.poudmans.find(
                (item) => item.id === id(session.poudmanId),
              );
        if (session.poudmanId !== null && !pod)
          fail("پودمان جلسه نامعتبر است.");
        if (
          session.unitId !== null &&
          !pod?.units.some((unit) => unit.id === id(session.unitId))
        )
          fail("واحد جلسه نامعتبر است.");
        const members = unique(array(session.roster, 5000), (item) => {
          student(item);
          if (!classroom.students.has(item.id))
            fail("هنرجوی جلسه در سوابق کلاس نیست.");
        });
        object(session.attendance);
        for (const [sid, status] of Object.entries(session.attendance)) {
          if (
            !members.has(id(sid)) ||
            typeof status !== "string" ||
            !/^(present|absent|leave|late(?::\d{1,3})?)$/.test(status)
          )
            fail("وضعیت حضور جلسه نامعتبر است.");
        }
        for (const score of array(session.scores, 50000)) {
          object(score, ["studentId", "type", "value", "note"]);
          if (
            !members.has(id(score.studentId)) ||
            ![
              "mostamar",
              "payani",
              "classGrade",
              "activity",
              "positive",
              "negative",
              "homework",
            ].includes(score.type)
          )
            fail("فعالیت جلسه نامعتبر است.");
          numeric(
            score.value,
            ["mostamar", "payani", "classGrade"].includes(score.type)
              ? 20
              : 1000000,
          );
          if (score.note !== undefined) text(score.note);
        }
      },
      seen,
    );
  }
  function canonical(value) {
    if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
    if (value && typeof value === "object")
      return (
        "{" +
        Object.keys(value)
          .sort()
          .map((key) => JSON.stringify(key) + ":" + canonical(value[key]))
          .join(",") +
        "}"
      );
    return JSON.stringify(value);
  }
  function assertAnnual(packet) {
    const unitScoreView = (records) =>
      Object.fromEntries(
        Object.entries(records || {})
          .map(([sid, record]) => [
            sid,
            Object.fromEntries(
              ["m", "c"]
                .filter((field) => record[field] != null)
                .map((field) => [field, record[field]]),
            ),
          ])
          .filter(([, record]) => Object.keys(record).length),
      );
    const lessons = new Map();
    for (const term of packet.periods)
      for (const classroom of term.school.classes)
        for (const lesson of classroom.lessons) {
          const key = classroom.id + "|" + lesson.id,
            previous = lessons.get(key);
          if (
            previous &&
            (previous.gradeMode !== lesson.gradeMode ||
              previous.gradingPolicy?.method !== lesson.gradingPolicy?.method ||
              previous.gradingPolicy?.subjectType !==
                lesson.gradingPolicy?.subjectType)
          )
            fail("نوع درس در دو ترم متفاوت است.");
          if (
            previous &&
            lesson.gradeMode === "kardanesh" &&
            lesson.gradingPolicy?.subjectType !== "general"
          ) {
            const before = root.EduReportGrades.settings(previous),
              after = root.EduReportGrades.settings(lesson);
            if (
              ["practicalWeight", "theoryMin", "practicalMin", "passMin"].some(
                (field) => before[field] !== after[field],
              )
            )
              fail(
                "قواعد نمره‌دهی درس در دو ترم متفاوت است؛ دبیر ابتدا تعارض ضرایب و حدنصاب‌ها را اصلاح کند.",
                "DEPUTY_ANNUAL_CONFLICT",
              );
          }
          if (previous && lesson.gradingPolicy?.method === "modular") {
            const view = (item) => ({
              scope: root.EduPolicy.unitBased(item.gradingPolicy)
                ? "unit"
                : "module",
              rules: pick(item.gradingPolicy, [
                "version",
                "mostamarMax",
                "competencyFactor",
                "competencyMin",
                "moduleMin",
                "continuousStep",
              ]),
              modules: item.poudmans
                .map((pod) => ({
                  id: pod.id,
                  units: root.EduPolicy.unitBased(item.gradingPolicy)
                    ? pod.units
                        .map((unit) => ({
                          id: unit.id,
                          scores: unitScoreView(unit.competencyScores),
                        }))
                        .sort((a, b) => a.id.localeCompare(b.id))
                    : pod.units.map((unit) => unit.id).sort(),
                  ...(root.EduPolicy.unitBased(item.gradingPolicy)
                    ? {}
                    : { scores: pod.podScores }),
                }))
                .sort((a, b) => a.id.localeCompare(b.id)),
            });
            if (canonical(view(previous)) !== canonical(view(lesson)))
              fail(
                "نمرات یا ساختار پودمانی سالانه در دو ترم هماهنگ نیست؛ دبیر ابتدا همگام‌سازی را انجام دهد.",
                "DEPUTY_ANNUAL_CONFLICT",
              );
          }
          lessons.set(key, lesson);
        }
  }
  function validate(input) {
    tree(input);
    object(input, [
      "format",
      "version",
      "id",
      "exportedAt",
      "sender",
      "school",
      "academicYear",
      "scope",
      "periods",
    ]);
    if (
      input.format !== FORMAT ||
      ![1, 2].includes(input.version) ||
      input.scope !== "school-year"
    )
      fail("این فایل، خروجی مخصوص معاون نیست.", "DEPUTY_FORMAT");
    id(input.id);
    timestamp(input.exportedAt);
    year(input.academicYear);
    object(input.sender, ["code", "name"]);
    object(input.school, ["id", "code", "name"]);
    if (
      code(input.sender.code) !== input.sender.code ||
      code(input.school.code) !== input.school.code
    )
      fail("کدهای فایل یکسان‌سازی نشده‌اند.");
    text(input.sender.name, 200, true);
    id(input.school.id);
    text(input.school.name, 1000, true);
    const periods = array(input.periods, 2);
    if (input.version === 2 && periods.length !== 1)
      fail("خروجی سالانه باید یک منبع سال داشته باشد.");
    if (!periods.length) fail("هیچ ترمی در فایل وجود ندارد.");
    unique(periods, (term) => period(term, input));
    if (new Set(periods.map((term) => term.termKind)).size !== periods.length)
      fail("ترم اول یا دوم تکراری است.");
    const latest =
      periods.find((term) => term.termKind === "second") || periods[0];
    if (input.school.name !== latest.school.name)
      fail("نام مدرسهٔ فایل با اطلاعات آخرین ترم یکسان نیست.");
    assertAnnual(input);
    return structuredClone(input);
  }
  function sanitizeSchool(source) {
    return {
      ...pick(source, ["id", "name"]),
      classes: (source.classes || []).map((classroom) => ({
        ...pick(classroom, ["id", "name", "grade", "field"]),
        students: (classroom.students || []).map((item) =>
          pick(item, ["id", "name", "code", "recovered"]),
        ),
        archivedStudents: (classroom.archivedStudents || []).map((item) =>
          pick(item, ["id", "name", "code", "recovered"]),
        ),
        lessons: (classroom.lessons || [])
          .filter((lesson) => lesson.usage !== "supplemental")
          .map((lesson) => ({
            ...pick(lesson, ["id", "name", "teacher"]),
            gradeMode: lesson.gradeMode || "standard",
            weightMostamar: lesson.weightMostamar ?? 40,
            weightPayani: lesson.weightPayani ?? 60,
            ...(lesson.gradingPolicy
              ? { gradingPolicy: pick(lesson.gradingPolicy, policyKeys) }
              : {}),
            ...(lesson.courseInfo
              ? {
                  courseInfo: pick(lesson.courseInfo, [
                    "year",
                    "grade",
                    "field",
                    "code",
                    "authority",
                    "branch",
                  ]),
                }
              : {}),
            ...(lesson.assessmentScores
              ? {
                  assessmentScores: Object.fromEntries(
                    [1, 2, 3, 4].map((n) => [
                      "assessment-" + n,
                      sanitizeScores(
                        lesson.assessmentScores["assessment-" + n],
                        ["practical", "theory"],
                      ),
                    ]),
                  ),
                }
              : {
                  kardaneshScores: sanitizeScores(lesson.kardaneshScores, [
                    "practical",
                    "theory",
                    "midtermPractical",
                    "midtermTheory",
                  ]),
                }),
            poudmans: (lesson.poudmans || []).map((pod) => ({
              ...pick(pod, ["id", "name"]),
              podScores: sanitizeScores(pod.podScores, ["m", "c", "gate"]),
              units: (pod.units || []).map((unit) => ({
                ...pick(unit, ["id", "name"]),
                unitScores: sanitizeScores(unit.unitScores, ["m", "p"]),
                ...(unit.competencyScores !== undefined
                  ? {
                      competencyScores: sanitizeScores(unit.competencyScores, [
                        "m",
                        "c",
                      ]),
                    }
                  : {}),
                ...(unit.applyOptions
                  ? {
                      applyOptions: pick(unit.applyOptions, [
                        "pos",
                        "neg",
                        "hw",
                        "present",
                        "late",
                      ]),
                    }
                  : {}),
              })),
            })),
          })),
      })),
    };
  }
  function sanitizeScores(source, fields) {
    return Object.fromEntries(
      Object.entries(source || {}).map(([sid, value]) => [
        sid,
        pick(value, fields),
      ]),
    );
  }
  function build({
    sender,
    schoolId,
    schoolCode,
    parts,
    packetId,
    exportedAt,
  } = {}) {
    id(schoolId);
    if (!Array.isArray(parts) || !parts.length || parts.length > 2)
      fail("ترم‌های همین سال را انتخاب کنید.");
    const periods = parts
      .map((part) => {
        const metadata = part.period || part.workspace,
          data = part.data || part;
        if (!metadata) fail("مشخصات ترم موجود نیست.");
        const source = (data.schools || []).find(
          (school) => school.id === schoolId,
        );
        if (!source) fail("مدرسه در یکی از ترم‌های انتخاب‌شده وجود ندارد.");
        return {
          id: metadata.id,
          ...(metadata.scope === "academic-year"
            ? {
                scope: "academic-year",
                ...(metadata.closed === true
                  ? {
                      assessmentRounding:
                        metadata.assessmentRounding === undefined
                          ? "exact"
                          : metadata.assessmentRounding,
                    }
                  : {}),
                ...(metadata.legacySources
                  ? { previousSources: structuredClone(metadata.legacySources) }
                  : {}),
              }
            : {
                termKind:
                  metadata.termKind ||
                  { اول: "first", دوم: "second" }[
                    String(metadata.term || "").split(" — بازیابی ")[0]
                  ],
              }),
          revision: metadata.revision,
          closed: metadata.closed === true,
          school: sanitizeSchool(source),
          sessions: (data.sessions || [])
            .filter((session) => {
              if (session.schoolId !== schoolId) return false;
              date(session.date);
              return root.EduAcademicYear.contains(metadata.year, session.date);
            })
            .map((session) => ({
              ...pick(session, [
                "id",
                "schoolId",
                "classId",
                "lessonId",
                "date",
                "period",
              ]),
              poudmanId: session.poudmanId || null,
              unitId: session.unitId || null,
              roster: (session.roster || []).map((item) =>
                pick(item, ["id", "name", "code", "recovered"]),
              ),
              attendance: structuredClone(session.attendance || {}),
              scores: (session.scores || []).map((item) =>
                pick(item, ["studentId", "type", "value", "note"]),
              ),
            })),
        };
      })
      .sort(
        (a, b) =>
          (a.termKind === "first" ? 0 : 1) - (b.termKind === "first" ? 0 : 1),
      );
    const academicYear = (parts[0].period || parts[0].workspace).year;
    if (
      parts.some(
        (part) => (part.period || part.workspace).year !== academicYear,
      )
    )
      fail("خروجی چند سال مجاز نیست.");
    return validate({
      format: FORMAT,
      version: periods[0].scope === "academic-year" ? 2 : 1,
      id: packetId || root.crypto.randomUUID(),
      exportedAt: exportedAt || new Date().toISOString(),
      sender: {
        code: code(sender?.code),
        name: text(sender?.name, 200, true).trim(),
      },
      school: {
        id: schoolId,
        code: code(schoolCode),
        name: periods.at(-1).school.name,
      },
      academicYear,
      scope: "school-year",
      periods,
    });
  }
  function key(packet) {
    return JSON.stringify([
      packet.school.code,
      packet.sender.code,
      packet.academicYear,
    ]);
  }
  function inventory(packet) {
    const sets = Object.fromEntries(
      [
        "periods",
        "classes",
        "students",
        "lessons",
        "sessions",
        "activities",
      ].map((name) => [name, new Set()]),
    );
    for (const term of packet?.periods || []) {
      sets.periods.add(term.id);
      for (const classroom of term.school.classes) {
        sets.classes.add(classroom.id);
        for (const item of [
          ...classroom.students,
          ...classroom.archivedStudents,
        ])
          sets.students.add(classroom.id + "|" + item.id);
        for (const lesson of classroom.lessons)
          sets.lessons.add(classroom.id + "|" + lesson.id);
      }
      for (const session of term.sessions) {
        const prefix = term.id + "|" + session.id;
        sets.sessions.add(prefix);
        const occurrences = new Map();
        for (const item of session.scores) {
          // Legacy session activities have no persistent ID. Compare a
          // multiset of contents, not array positions: reordering is harmless;
          // a changed value counts as one removed and one added observation.
          const fingerprint = canonical({
              studentId: item.studentId,
              type: item.type,
              value: item.value,
              note: item.note ?? "",
            }),
            occurrence = (occurrences.get(fingerprint) || 0) + 1;
          occurrences.set(fingerprint, occurrence);
          sets.activities.add(prefix + "|" + fingerprint + "|" + occurrence);
        }
      }
    }
    return sets;
  }
  function observations(packet) {
    const result = {
      attendance: new Map(),
      assessments: new Map(),
      policies: new Map(),
    };
    const numbers = (base, records, fields) => {
      for (const [sid, record] of Object.entries(records))
        for (const field of fields)
          // Null and a missing field both mean unrecorded. Numeric zero is a
          // real grade and must remain distinguishable from clearing a grade.
          if (typeof record[field] === "number")
            result.assessments.set(
              JSON.stringify([...base, sid, field]),
              record[field],
            );
    };
    for (const term of packet?.periods || []) {
      for (const session of term.sessions)
        for (const [sid, value] of Object.entries(session.attendance))
          result.attendance.set(
            JSON.stringify([term.id, session.id, sid]),
            value,
          );
      for (const classroom of term.school.classes)
        for (const lesson of classroom.lessons) {
          const base = [term.id, classroom.id, lesson.id];
          result.policies.set(
            JSON.stringify(base),
            canonical({
              gradeMode: lesson.gradeMode,
              gradingPolicy: lesson.gradingPolicy || null,
              weightMostamar: lesson.weightMostamar,
              weightPayani: lesson.weightPayani,
              structure: lesson.poudmans
                .map((pod) => ({
                  id: pod.id,
                  units: pod.units
                    .map((unit) => ({
                      id: unit.id,
                      applyOptions: unit.applyOptions || {},
                    }))
                    .sort((a, b) => a.id.localeCompare(b.id)),
                }))
                .sort((a, b) => a.id.localeCompare(b.id)),
            }),
          );
          if (lesson.gradingPolicy?.method === "modular") {
            // A formal module is one annual observation, not one per term.
            // validate() already rejects different shared annual values.
            for (const pod of lesson.poudmans) {
              if (root.EduPolicy.unitBased(lesson.gradingPolicy)) {
                for (const unit of pod.units)
                  numbers(
                    ["annual-unit", classroom.id, lesson.id, pod.id, unit.id],
                    unit.competencyScores || {},
                    ["m", "c"],
                  );
              } else
                numbers(
                  ["annual", classroom.id, lesson.id, pod.id],
                  pod.podScores,
                  ["m", "c"],
                );
            }
          } else if (lesson.gradeMode === "kardanesh") {
            if (lesson.assessmentScores) {
              for (const [slot, bank] of Object.entries(
                lesson.assessmentScores,
              ))
                numbers(
                  [...base, slot],
                  bank,
                  lesson.gradingPolicy?.subjectType === "general"
                    ? ["theory"]
                    : ["practical", "theory"],
                );
            } else
              numbers(
                base,
                lesson.kardaneshScores,
                lesson.gradingPolicy?.subjectType === "general"
                  ? ["theory", "midtermTheory"]
                  : [
                      "practical",
                      "theory",
                      "midtermPractical",
                      "midtermTheory",
                    ],
              );
          } else {
            for (const pod of lesson.poudmans)
              for (const unit of pod.units)
                numbers([...base, pod.id, unit.id], unit.unitScores, [
                  "m",
                  "p",
                ]);
          }
        }
    }
    return result;
  }
  function observationChanges(previous, incoming) {
    const before = observations(previous),
      after = observations(incoming),
      counts = {};
    for (const name of Object.keys(before))
      counts[name] = [
        ...new Set([...before[name].keys(), ...after[name].keys()]),
      ].filter((key) => before[name].get(key) !== after[name].get(key)).length;
    return counts;
  }
  function plan(previous, incoming) {
    incoming = validate(incoming);
    if (previous) previous = validate(previous);
    let status = previous ? "duplicate" : "new",
      metadataChanged = false,
      retainRounding = false;
    const updatedPeriods = [];
    if (previous) {
      if (
        key(previous) !== key(incoming) ||
        previous.school.id !== incoming.school.id
      )
        fail(
          "این کد به منبع دیگری تعلق دارد؛ ادغام خودکار مجاز نیست.",
          "DEPUTY_COLLISION",
        );
      const annualUpgrade = previous.version === 1 && incoming.version === 2;
      if (annualUpgrade) {
        const next = incoming.periods[0];
        for (const old of previous.periods) {
          const provenance = next.previousSources?.find(
            (source) => source.id === old.id && source.role === old.termKind,
          );
          if (
            !provenance ||
            provenance.revision < old.revision ||
            next.revision <= provenance.revision
          )
            fail(
              "منبع سالانه با سابقهٔ قبلی قابل تطبیق نیست؛ فایل جدیدتر از دبیر بگیرید.",
              "DEPUTY_STALE",
            );
        }
        status = "update";
        updatedPeriods.push("academic-year");
      }
      for (const old of annualUpgrade ? [] : previous.periods) {
        const next = incoming.periods.find(
          (term) => term.termKind === old.termKind,
        );
        if (!next || next.revision < old.revision)
          fail(
            "فایل قدیمی یا ناقص است؛ اطلاعات جدیدتر جایگزین نمی‌شود.",
            "DEPUTY_STALE",
          );
        if (old.id !== next.id)
          fail(
            "شناسهٔ منبع ترم تغییر کرده است؛ کد مستقل یا بررسی دبیر لازم است.",
            "DEPUTY_COLLISION",
          );
        if (next.revision === old.revision) {
          const { assessmentRounding: beforeRounding, ...before } = old,
            { assessmentRounding: afterRounding, ...after } = next;
          if (
            canonical(after) !== canonical(before) ||
            (beforeRounding !== undefined &&
              afterRounding !== undefined &&
              beforeRounding !== afterRounding)
          )
            fail(
              "دو محتوای متفاوت با یک شمارهٔ بازبینی؛ فایل جدید از دبیر بگیرید.",
              "DEPUTY_CONFLICT",
            );
          // A re-export may supply the closure rule missing from an older packet.
          // An old copy of the same revision cannot erase that rule again.
          if (beforeRounding === undefined && afterRounding !== undefined) {
            status = "update";
            updatedPeriods.push(next.scope);
          }
          if (beforeRounding !== undefined && afterRounding === undefined)
            retainRounding = true;
        } else {
          status = "update";
          updatedPeriods.push(next.termKind || next.scope);
        }
      }
      for (const next of annualUpgrade ? [] : incoming.periods)
        if (!previous.periods.some((old) => old.termKind === next.termKind)) {
          status = "update";
          updatedPeriods.push(next.termKind);
        }
      if (
        status === "duplicate" &&
        canonical(previous.school) !== canonical(incoming.school)
      )
        fail("مشخصات فایل با بازبینی قبلی ناسازگار است.", "DEPUTY_CONFLICT");
      metadataChanged =
        !retainRounding && previous.sender.name !== incoming.sender.name;
      if (metadataChanged) status = "update";
    }
    const before = inventory(previous),
      after = inventory(incoming),
      counts = {},
      removed = {},
      added = {};
    for (const name of Object.keys(after)) {
      counts[name] = after[name].size;
      removed[name] = [...before[name]].filter(
        (item) => !after[name].has(item),
      ).length;
      added[name] = [...after[name]].filter(
        (item) => !before[name].has(item),
      ).length;
    }
    return {
      status,
      counts,
      removed,
      added,
      updatedPeriods,
      metadataChanged,
      changed: observationChanges(previous, incoming),
    };
  }
  function gradeRows(input) {
    const packet = validate(input),
      rows = new Map();
    for (const term of [...packet.periods].sort(
      (a, b) =>
        (a.termKind === "first" ? 0 : 1) - (b.termKind === "first" ? 0 : 1),
    ))
      for (const classroom of term.school.classes)
        for (const student of [
          ...classroom.students,
          ...classroom.archivedStudents,
        ])
          for (const lesson of classroom.lessons) {
            const key = [classroom.id, student.id, lesson.id].join("|"),
              policy = lesson.gradingPolicy,
              kind =
                policy?.method === "modular"
                  ? "modular"
                  : policy?.subjectType === "general"
                    ? "general"
                    : lesson.gradeMode === "kardanesh"
                      ? "dual"
                      : "legacy";
            const row = rows.get(key) || {
              classId: classroom.id,
              studentId: student.id,
              lessonId: lesson.id,
              stages: [],
              modules: [],
              units: [],
              result: null,
            };
            Object.assign(row, {
              className: classroom.name,
              studentName: student.name,
              studentCode: student.code || "",
              archived: classroom.archivedStudents.some(
                (item) => item.id === student.id,
              ),
              lessonName: lesson.name,
              teacher: lesson.teacher || packet.sender.name,
              kind,
            });
            if (kind === "modular") {
              const { modules, ...result } = root.EduReportGrades.modular(
                lesson,
                student.id,
              );
              if (root.EduPolicy.unitBased(policy)) {
                row.unitBased = true;
                row.modules = modules;
              } else
                row.modules = modules.map((module) => {
                  const grade = ownScoreRecord(
                    lesson.poudmans.find((pod) => pod.id === module.id)
                      .podScores,
                    student.id,
                  );
                  return {
                    id: module.id,
                    name: module.name,
                    m: grade.m ?? null,
                    c: grade.c ?? null,
                    ...module,
                  };
                });
              row.result = result;
            } else if (kind === "legacy") {
              for (const pod of lesson.poudmans)
                for (const unit of pod.units) {
                  const grade = unit.unitScores[student.id] || {};
                  row.units.push({
                    ...(term.scope === "academic-year"
                      ? { scope: "academic-year" }
                      : { termKind: term.termKind }),
                    poudmanId: pod.id,
                    poudmanName: pod.name,
                    unitId: unit.id,
                    unitName: unit.name,
                    m: grade.m ?? null,
                    p: grade.p ?? null,
                  });
                }
            } else {
              const fallbackPolicy = policy || {
                ...root.EduPolicy.defaults("dual", packet.academicYear),
                dualConfigurable: false,
              };
              for (const stage of lesson.assessmentScores
                ? [1, 2, 3, 4].map((n) => "assessment-" + n)
                : ["midterm", "final"]) {
                row.stages.push({
                  ...(term.scope === "academic-year"
                    ? { assessmentId: stage }
                    : { termKind: term.termKind }),
                  stage,
                  ...root.EduReportGrades.assessment(
                    lesson,
                    student.id,
                    stage,
                    {
                      fallbackPolicy,
                      // Earlier packets used quarter-up even after closure.
                      roundUp:
                        !!term.closed &&
                        !["exact", "truncate-2"].includes(
                          term.assessmentRounding,
                        ),
                      truncateFinal:
                        !term.closed ||
                        term.assessmentRounding === "truncate-2",
                    },
                  ),
                });
              }
            }
            rows.set(key, row);
          }
    return [...rows.values()];
  }
  root.EduDeputyExchange = Object.freeze({
    build,
    validate,
    key,
    plan,
    gradeRows,
    normalizeCode: code,
    assertSafeTree: tree,
    maxBytes: MAX_BYTES,
  });
})(globalThis);
