"use strict";
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
async function run(env) {
  const { evaluate, cases, delay } = env;
  const page = (fn, value = null) =>
    evaluate("(" + fn.toString() + ")(" + JSON.stringify(value) + ")");
  const check = (id, name, pass, observed) =>
    cases.push({ id, name, pass: !!pass, observed });
  await require("./browser-ready.cjs")(env);
  await evaluate(
    "(" + require("./report-surface-layout.cjs").setup.toString() + ")()",
  );
  try {
    await page(async () => {
      const ids = window.__reportSurfaceIds;
      window.__edgeOriginalToday = todayISO;
      todayISO = () => "2026-11-03";
      closeModal();
      db.sessions = [];
      db.notHeldSessions = [];
      const cls = getClassObj(ids.school, ids.a);
      const alternate = structuredClone(cls.lessons[0]);
      alternate.id = "audit_other_destination";
      alternate.name = "درس مقصد دوم آزمایشی";
      cls.lessons.push(alternate);
      cls.lessons.push({
        id: "audit_support",
        name: "زمان مکمل آزمایشی",
        usage: "supplemental",
        gradeMode: "standard",
        poudmans: [],
      });
      db.settings.weekStartDate = "2026-10-24";
      db.masterSchedule = {
        "2-0-all": {
          schoolId: ids.school,
          classId: ids.a,
          lessonId: "audit_support",
        },
      };
      db.activeDays = [0, 1, 2, 3, 4, 5];
      db.periods = 6;
      await EduV24.saveDB({
        action: "Synthetic supplemental edge-case baseline",
      });
      db.notHeldSessions = [
        {
          id: "audit_cancel",
          schoolId: ids.school,
          classId: ids.a,
          lessonId: "audit_support",
          date: "2026-11-02",
          period: 0,
          reason: "exam",
          reasonDetail: "",
          recordedAt: new Date().toISOString(),
        },
      ];
      await EduV24.saveDB({ action: "Synthetic supplemental cancellation" });
      Object.assign(state, {
        view: "lesson",
        schoolId: ids.school,
        classId: ids.a,
        lessonId: "audit_support",
        tab: "sessions",
      });
      render();
      const form = document.querySelector(".session-create-form");
      form.elements.date.value = "2026-11-02";
      form.elements.date.dispatchEvent(new Event("change", { bubbles: true }));
      form.elements.destinationLessonId.value = ids.a + "_lesson";
    });
    await delay(100);
    const before = await page(() => ({
      dateAllowed: sessionCalendarDateAllowed(
        document.querySelector('.session-create-form input[name="date"]'),
        "2026-11-02",
      ),
      preview: document.querySelector("[data-session-slot-preview]")
        .textContent,
      startVisible:
        document.querySelector("[data-session-start]").getClientRects().length >
        0,
      markers: db.notHeldSessions.length,
    }));
    await page(() =>
      document.querySelector(".session-create-form").requestSubmit(),
    );
    await delay(700);
    await page(async () => await EduV24.test.settle());
    const after = await page(async () => ({
      message:
        document.querySelector(".session-validation-alert")?.textContent || "",
      sessionCount: db.sessions.length,
      markers: db.notHeldSessions.length,
      sessions: db.sessions.map((s) => ({
        id: s.id,
        date: s.date,
        period: s.period,
        lessonId: s.lessonId,
        scheduledLessonId: s.scheduledLessonId,
      })),
      cancellations: db.notHeldSessions,
      durable: (await EduV24.snapshotInstallation()).stores.records.filter(
        (r) =>
          r.logical?.startsWith("session:") ||
          (r.logical === "meta" && r.value.notHeldSessions?.length),
      ),
    }));
    check(
      "EDGE_CANCEL_GUIDANCE",
      "Canceled supplemental slot explains its cancellation before trying to create a duplicate",
      !before.startVisible || /لغو|برگزارنشدن/.test(before.preview),
      { before, after },
    );
    check(
      "EDGE_CANCEL_DATA",
      "Canceled supplemental slot preserves its marker and does not create a session",
      after.sessionCount === 0 && after.markers === 1,
      after,
    );
    const backupCheck = await page(async () => {
      const file = await EduV24.snapshotInstallation();
      let error = "";
      closeModal();
      try {
        EduV24.previewFullBackup(file);
      } catch (e) {
        error = e.message;
      }
      closeModal();
      return { error };
    });
    check(
      "EDGE_CANCEL_BACKUP",
      "A snapshot produced after starting a canceled supplemental slot remains restorable",
      !backupCheck.error,
      backupCheck,
    );
    await page(async () => {
      closeModal();
      db.notHeldSessions = [];
      await EduV24.saveDB({
        action: "Remove synthetic cancellation after audit",
      });
    });
    const reassignment = await page(async () => {
      const file = await EduV24.snapshotInstallation();
      // Isolate this probe from the invalid historical undo created by the
      // cancellation probe. Only this synthetic candidate is changed.
      file.stores.undo = [];
      file.stores.backups = [];
      EduV24.previewFullBackup(file);
      closeModal();
      const session = db.sessions[0];
      const before = {
        id: session.id,
        lessonId: session.lessonId,
        scheduledLessonId: session.scheduledLessonId,
      };
      const record = file.stores.records.find(
        (r) => r.logical === "session:" + session.id,
      );
      record.value.lessonId = "audit_other_destination";
      let error = "";
      try {
        EduV24.previewFullBackup(file);
        document.getElementById("fullRestoreConfirmed").checked = true;
        await EduV24.restoreFullBackup();
      } catch (e) {
        error = e.message;
      }
      await EduV24.test.settle();
      const after = db.sessions.find((s) => s.id === before.id);
      return {
        before,
        after: after && {
          id: after.id,
          lessonId: after.lessonId,
          scheduledLessonId: after.scheduledLessonId,
        },
        error,
      };
    });
    check(
      "EDGE_RESTORE_DESTINATION",
      "Supplemental ownership guard detects a changed destination as well as a changed source",
      /مالکیت/.test(reassignment.error) &&
        reassignment.before.lessonId === reassignment.after?.lessonId,
      reassignment,
    );
  } finally {
    await page(() => {
      todayISO = window.__edgeOriginalToday;
      closeModal();
    });
    await evaluate("globalThis.__reportSurfaceCleanup?.()");
  }
  fs.writeFileSync(
    path.join(root, ".cache/supplemental-edge-audit-results-2026-12-30.json"),
    JSON.stringify(cases, null, 2),
  );
}
require("./data-integrity.cjs")
  .main({ stage: "supplemental-edge-audit", runExtra: run })
  .catch((e) => {
    console.error(e.stack);
    process.exitCode = 2;
  });
