"use strict";
module.exports = function fixture(workspace = "year") {
  const old = {
    id: "session",
    schoolId: "school",
    classId: "class",
    lessonId: "support",
    date: "2026-11-02",
    period: 0,
    attendance: { student: "present" },
    scores: [{ value: 17 }],
  };
  const classroom = {
    id: "class",
    lessons: [{ id: "support", usage: "supplemental" }, { id: "target" }],
  };
  const stores = {
    catalog: [{ id: workspace, year: "1405-1406" }],
    records: [
      { workspace, logical: "meta", value: {} },
      { workspace, logical: "class:class", value: classroom },
      {
        workspace,
        logical: "session:session",
        value: {
          ...structuredClone(old),
          lessonId: "target",
          scheduledLessonId: "support",
        },
      },
    ],
    backups: [
      {
        id: "checkpoint",
        workspace,
        at: "2026-11-03T00:00:00Z",
        label: "پیش از انتقال جلسهٔ قدیمی به درس اصلی",
        db: {
          settings: { academicYear: "1405-1406" },
          schools: [{ classes: [classroom] }],
          sessions: [old],
          supplementalPlans: {
            support: { classId: "class", destinations: { session: "target" } },
          },
        },
      },
    ],
  };
  return stores;
};
