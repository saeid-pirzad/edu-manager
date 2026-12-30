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
    const entryPoints = await page(async () => {
      const ids = window.__reportSurfaceIds;
      const messages = [];
      closeModal();
      goMaster();
      clickMasterCell(2, 0);
      document.getElementById("sessNewDate").value = "2026-11-02";
      document
        .getElementById("sessNewDate")
        .dispatchEvent(new Event("change", { bubbles: true }));
      document.getElementById("sessNewLesson").value = ids.a + "_lesson";
      try {
        await startSessionFromMaster(2, 0);
      } catch (e) {
        messages.push({ code: e.code, message: e.message });
      }
      closeModal();
      todayISO = () => "2026-11-02";
      goSchools();
      // Exercise the Today command after a destination has been selected.
      try {
        await EduV24.startTodaySession({
          day: 2,
          period: 0,
          date: "2026-11-02",
          schoolId: ids.school,
          classId: ids.a,
          lessonId: ids.a + "_lesson",
          scheduledLessonId: "audit_support",
        });
      } catch (e) {
        messages.push({ code: e.code, message: e.message });
      }
      closeModal();
      return {
        messages,
        sessions: db.sessions.length,
        markers: db.notHeldSessions.length,
      };
    });
    check(
      "EDGE_CANCEL_ENTRY_POINTS",
      "Weekly and Today commands reject the same cancellation without creating records",
      entryPoints.messages.length === 2 &&
        entryPoints.messages.every(
          (item) => item.code === "ACADEMIC_SESSION_CANCELLED",
        ) &&
        entryPoints.sessions === 0 &&
        entryPoints.markers === 1,
      entryPoints,
    );
    await page(async () => {
      closeModal();
      db.notHeldSessions = [];
      await EduV24.saveDB({
        action: "Remove synthetic cancellation after audit",
      });
      const ids = window.__reportSurfaceIds;
      await EduV24.startTodaySession({
        day: 2,
        period: 0,
        date: "2026-11-02",
        schoolId: ids.school,
        classId: ids.a,
        lessonId: ids.a + "_lesson",
        scheduledLessonId: "audit_support",
      });
    });
    const repetition = await page(async () => {
      const before = await EduV24.snapshotInstallation();
      const session = db.sessions[0];
      for (let i = 0; i < 10; i++) {
        closeModal();
        await EduV24.startTodaySession({ ...session, day: 2 });
        await EduV24.saveDB({
          sessionId: session.id,
          action: "Unchanged supplemental session",
        });
      }
      const after = await EduV24.snapshotInstallation();
      return {
        unchanged:
          JSON.stringify(before.stores) === JSON.stringify(after.stores),
        events: [before.stores.events.length, after.stores.events.length],
        backups: [before.stores.backups.length, after.stores.backups.length],
        sessions: db.sessions.length,
      };
    });
    check(
      "EDGE_REPEAT_NO_GROWTH",
      "Ten repeated starts and unchanged saves create no sessions, checkpoints or history",
      repetition.unchanged && repetition.sessions === 1,
      repetition,
    );
    const edits = await page(async () => {
      closeModal();
      const session = db.sessions[0],
        studentId = session.roster[0].id;
      const before = await EduV24.snapshotInstallation();
      session.attendance[studentId] = "present";
      session.scores.push({
        id: "edge-score",
        studentId,
        type: "classGrade",
        value: 17.25,
        note: "Synthetic supplemental score",
        recordedAt: new Date().toISOString(),
      });
      await EduV24.saveDB({
        sessionId: session.id,
        action: "Supplemental attendance and score",
      });
      const saved = await EduV24.snapshotInstallation();
      for (let i = 0; i < 10; i++) {
        session.attendance[studentId] = "present";
        session.scores[0].value = 17.25;
        await EduV24.saveDB({
          sessionId: session.id,
          action: "Repeated unchanged values",
        });
      }
      const after = await EduV24.snapshotInstallation();
      EduV24.validateFullBackup(after);
      return {
        unchanged:
          JSON.stringify(saved.stores) === JSON.stringify(after.stores),
        eventsAdded: saved.stores.events.length - before.stores.events.length,
        backupUnchanged:
          JSON.stringify(before.stores.backups) ===
          JSON.stringify(after.stores.backups),
        recordsAdded:
          after.stores.records.length - before.stores.records.length,
        owner: session.lessonId,
        expected: window.__reportSurfaceIds.a + "_lesson",
        scores: session.scores.length,
      };
    });
    check(
      "EDGE_EDITS_NO_COPIES",
      "Attendance and grades update one owned session; unchanged values add no history or checkpoints",
      edits.unchanged &&
        edits.eventsAdded === 1 &&
        edits.backupUnchanged &&
        edits.recordsAdded === 0 &&
        edits.owner === edits.expected &&
        edits.scores === 1,
      edits,
    );
    const failed = await page(async () => {
      const before = await EduV24.snapshotInstallation(),
        session = db.sessions[0];
      EduV24.test.failNextWrite();
      session.attendance[session.roster[0].id] = "absent";
      let error = "";
      try {
        await EduV24.saveDB({
          sessionId: session.id,
          action: "Forced failed supplemental edit",
        });
      } catch (e) {
        error = e.name;
      }
      // Drain the rejected writer through an unchanged retry before snapshotting.
      await EduV24.saveDB({ sessionId: session.id, action: "Unchanged retry" });
      const after = await EduV24.snapshotInstallation();
      return {
        error,
        unchanged:
          JSON.stringify(before.stores) === JSON.stringify(after.stores),
        present: db.sessions[0].attendance[session.roster[0].id],
      };
    });
    check(
      "EDGE_FAILED_WRITE_NO_RESIDUE",
      "A failed edit leaves no partial record, event, undo or checkpoint",
      failed.error === "QuotaExceededError" &&
        failed.unchanged &&
        failed.present === "present",
      failed,
    );
    const reassignment = await page(async () => {
      const file = await EduV24.snapshotInstallation();
      // Preserve the history produced by the real creation path in the probe.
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
  .main({ stage: "supplemental-edge-audit", runExtra: run, runBaseline: false })
  .catch((e) => {
    console.error(e.stack);
    process.exitCode = 2;
  });
