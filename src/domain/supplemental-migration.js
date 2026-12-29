"use strict";

// Review selections are drafts; only a complete, verified record projection
// may change historical ownership. No caller-supplied bypass flag is accepted.
(function (root) {
  const copy = (value) => structuredClone(value);
  const canonical = (value) =>
    Array.isArray(value)
      ? value.map(canonical)
      : value && typeof value === "object"
        ? Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((key) => [key, canonical(value[key])]),
          )
        : value;
  const same = (a, b) =>
    JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
  const fail = (message) => {
    throw Error(message);
  };
  function validatePlans(plans) {
    if (plans === undefined) return;
    const object = (v) => v && typeof v === "object" && !Array.isArray(v);
    const id = (v) => typeof v === "string" && /^[A-Za-z0-9_-]{1,120}$/.test(v);
    if (!object(plans)) fail("فهرست تعیین درس جلسات قدیمی معتبر نیست.");
    for (const [source, plan] of Object.entries(plans)) {
      if (
        !id(source) ||
        !object(plan) ||
        !id(plan.classId) ||
        !object(plan.destinations) ||
        Object.keys(plan).some(
          (key) => !["classId", "destinations"].includes(key),
        ) ||
        Object.entries(plan.destinations).some(
          ([session, target]) =>
            !id(session) || !id(target) || target === source,
        )
      )
        fail("انتخاب درس مقصد برای جلسات قدیمی معتبر نیست.");
    }
  }
  function isPendingSource(plans, classId, lessonId, sessions) {
    return !!(
      plans?.[lessonId]?.classId === classId &&
      sessions?.some(
        (s) =>
          s.classId === classId &&
          s.lessonId === lessonId &&
          !s.scheduledLessonId,
      ) &&
      sessions.some(
        (s) => s.classId === classId && s.scheduledLessonId === lessonId,
      )
    );
  }
  function inspect(records, classId, lessonId) {
    const classroom = records.get("class:" + classId);
    const lesson = classroom?.lessons.find((item) => item.id === lessonId);
    if (!lesson || lesson.usage === "supplemental")
      fail("درس مستقل مبدأ دیگر موجود نیست.");
    if (
      root.EduPolicy.hasGrades(lesson) ||
      root.EduPolicy.inactiveAssessments(lesson).length ||
      lesson.excludedAssessmentScores?.length
    )
      fail(
        "این درس نمرهٔ رسمی دارد؛ تبدیل آن به مکمل نیازمند بررسی جداگانهٔ نمرات رسمی است.",
      );
    const sessions = [...records]
      .filter(
        ([key, s]) =>
          key.startsWith("session:") &&
          s.classId === classId &&
          s.lessonId === lessonId,
      )
      .map(([, s]) => s);
    if (!sessions.length) fail("این درس جلسهٔ قدیمی برای انتقال ندارد.");
    if (
      sessions.some(
        (s) =>
          s.scheduledLessonId ||
          s.poudmanId ||
          s.unitId ||
          s.scores.some((score) => ["mostamar", "payani"].includes(score.type)),
      )
    )
      fail(
        "جلسات دارای ارتباط مکمل، پودمان، واحد یا نمرهٔ مستمر و پایانی قدیمی نیازمند بررسی جداگانه‌اند.",
      );
    const origins = new Set(
      [...records]
        .filter(([key]) => key.startsWith("session:"))
        .map(([, s]) => s.scheduledLessonId),
    );
    const destinations = classroom.lessons.filter(
      (item) =>
        item.id !== lessonId &&
        item.usage !== "supplemental" &&
        !origins.has(item.id),
    );
    const plan = records.get("meta")?.supplementalPlans?.[lessonId];
    if (plan && plan.classId !== classId)
      fail("کلاس طرح انتقال با درس مبدأ یکسان نیست.");
    const selected = plan?.destinations || {};
    const pending = sessions.filter(
      (s) => !destinations.some((l) => l.id === selected[s.id]),
    );
    return { classroom, lesson, sessions, destinations, selected, pending };
  }
  function build(records, classId, lessonId, sessionId = null) {
    const info = inspect(records, classId, lessonId);
    const moving = sessionId
      ? info.sessions.filter((s) => s.id === sessionId)
      : info.sessions;
    if (!moving.length) fail("جلسهٔ انتخاب‌شده دیگر برای انتقال موجود نیست.");
    if (moving.some((s) => info.pending.some((pending) => pending.id === s.id)))
      fail("ابتدا درس اصلی جلسهٔ انتخاب‌شده را مشخص و ذخیره کنید.");
    const result = new Map(
      [...records].map(([key, value]) => [key, copy(value)]),
    );
    const lesson = result
      .get("class:" + classId)
      .lessons.find((l) => l.id === lessonId);
    const complete = moving.length === info.sessions.length;
    if (complete) {
      lesson.usage = "supplemental";
      lesson.gradeMode = "standard";
      lesson.poudmans = [];
      for (const key of [
        "gradingPolicy",
        "assessmentScores",
        "kardaneshScores",
        "excludedAssessmentScores",
      ])
        delete lesson[key];
    }
    for (const session of moving) {
      const current = result.get("session:" + session.id);
      current.lessonId = info.selected[session.id];
      current.scheduledLessonId = lessonId;
      current.scheduledLessonName = info.lesson.name;
      delete result.get("meta").supplementalPlans[lessonId].destinations[
        session.id
      ];
    }
    if (complete) delete result.get("meta").supplementalPlans[lessonId];
    if (!Object.keys(result.get("meta").supplementalPlans).length)
      delete result.get("meta").supplementalPlans;
    return result;
  }
  function transition(before, after) {
    const plans = before.get("meta")?.supplementalPlans || {};
    for (const [lessonId, plan] of Object.entries(plans)) {
      const previous = before
        .get("class:" + plan.classId)
        ?.lessons.find((l) => l.id === lessonId);
      if (!previous || previous.usage === "supplemental") continue;
      const moved = [...before].filter(([key, session]) => {
        const next = after.get(key);
        return (
          key.startsWith("session:") &&
          session.classId === plan.classId &&
          session.lessonId === lessonId &&
          !session.scheduledLessonId &&
          next?.scheduledLessonId === lessonId &&
          next.lessonId !== lessonId
        );
      });
      if (!moved.length) continue;
      const expected = build(
        before,
        plan.classId,
        lessonId,
        moved.length === 1 ? moved[0][1].id : null,
      );
      if (
        expected.size !== after.size ||
        [...expected].some(([key, value]) => !same(value, after.get(key)))
      )
        fail(
          "انتقال باید فقط انتساب جلسه را تغییر دهد؛ حضور، نمره، یادداشت، تاریخ و زنگ باید حفظ شوند.",
        );
      return {
        classId: plan.classId,
        lessonId,
        sessions: new Map(moved.map(([key]) => [key, expected.get(key)])),
      };
    }
    return null;
  }
  root.EduSupplementalMigration = Object.freeze({
    validatePlans,
    isPendingSource,
    inspect,
    build,
    transition,
  });
})(globalThis);
