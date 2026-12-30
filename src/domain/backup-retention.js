// Recovery checkpoints are distinct from live educational records and history.
// All selectors are pure: callers keep ownership of storage and transactions.
globalThis.EduBackupRetention = (() => {
  "use strict";
  const transferKind = "supplemental-session-transfer-v1",
    transferLabel = "پیش از انتقال جلسهٔ قدیمی به درس اصلی",
    limit = 8;
  function isTransfer(row) {
    return (
      !!row &&
      !row.full &&
      !row.migrationArchive &&
      (row.kind === transferKind ||
        (row.kind == null && row.label === transferLabel))
    );
  }
  function index(stores) {
    return {
      catalog: new Map(stores.catalog.map((row) => [row.id, row])),
      records: new Map(
        stores.records.map((row) => [
          row.workspace + "|" + row.logical,
          row.value,
        ]),
      ),
    };
  }
  function completed(row, current) {
    if (!isTransfer(row)) return false;
    const saved = row.db,
      period = current.catalog.get(row.workspace),
      get = (logical) => current.records.get(row.workspace + "|" + logical),
      meta = get("meta"),
      plans = Object.entries(saved?.supplementalPlans || {});
    if (
      !period ||
      !meta ||
      saved?.settings?.academicYear !== period.year ||
      !plans.length ||
      Object.keys(meta.supplementalPlans || {}).length ||
      !Array.isArray(saved.sessions) ||
      !saved.sessions.length
    )
      return false;
    // Missing historical sessions may contain unique data: retain the checkpoint.
    if (
      saved.sessions.some((old) => {
        const live = get("session:" + old.id);
        return (
          !live ||
          ["id", "schoolId", "classId", "date", "period"].some(
            (key) => old[key] !== live[key],
          )
        );
      })
    )
      return false;
    return plans.every(([sourceId, plan]) => {
      const classroom = get("class:" + plan?.classId),
        source = classroom?.lessons?.find((lesson) => lesson.id === sourceId),
        sessions = saved.sessions.filter(
          (session) =>
            session.classId === plan?.classId &&
            (session.lessonId === sourceId ||
              session.scheduledLessonId === sourceId),
        );
      if (source?.usage !== "supplemental" || !sessions.length) return false;
      if (
        Object.entries(plan.destinations || {}).some(([id, destination]) => {
          const live = get("session:" + id);
          return (
            !sessions.some((session) => session.id === id) ||
            live?.lessonId !== destination
          );
        })
      )
        return false;
      return sessions.every((old) => {
        const live = get("session:" + old.id),
          destination = classroom.lessons.find(
            (lesson) => lesson.id === live.lessonId,
          );
        return (
          live.scheduledLessonId === sourceId &&
          destination &&
          destination.id !== sourceId &&
          destination.usage !== "supplemental" &&
          (old.scheduledLessonId !== sourceId || old.lessonId === live.lessonId)
        );
      });
    });
  }
  function portable(stores, validateSnapshot) {
    if (!stores.backups.some(isTransfer)) return stores.backups;
    const current = index(stores);
    return stores.backups.filter((row) => {
      if (!isTransfer(row)) return true;
      // Do not hide a damaged archive behind the size optimization.
      validateSnapshot(row);
      return !completed(row, current);
    });
  }
  function retained(stores) {
    if (!stores.backups.some(isTransfer)) return stores.backups;
    const current = index(stores),
      counts = new Map(),
      omitted = new Set();
    // Restrict pruning to proven-complete transfer checkpoints. Other archives,
    // ordinary backups and ambiguous/incomplete transfers are preserved.
    for (const row of stores.backups
      .filter((item) => completed(item, current))
      .slice()
      .sort(
        (a, b) =>
          String(b.at ?? "").localeCompare(String(a.at ?? "")) ||
          String(b.id).localeCompare(String(a.id)),
      )) {
      const count = (counts.get(row.workspace) || 0) + 1;
      counts.set(row.workspace, count);
      if (count > limit) omitted.add(row.id);
    }
    return stores.backups.filter((row) => !omitted.has(row.id));
  }
  return Object.freeze({
    transferKind,
    transferLabel,
    limit,
    isTransfer,
    portable,
    retained,
  });
})();
