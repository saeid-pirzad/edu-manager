"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
async function run(env) {
  const { evaluate, cdp, cases, delay } = env;
  const page = (fn, value = null) =>
    evaluate("(" + fn.toString() + ")(" + JSON.stringify(value) + ")");
  const check = (id, pass, observed = {}) =>
    cases.push({
      id: "SUPPLEMENTAL_MIGRATION_" + id,
      name: id,
      pass: !!pass,
      observed,
    });
  const wait = async (fn) => {
    for (let i = 0; i < 100; i++) {
      if (await fn()) return;
      await delay(60);
    }
    throw Error(
      "Migration UI did not settle: " +
        (await page(() =>
          JSON.stringify({
            notice: document.querySelector("#operationError")?.textContent,
            status: document.querySelector("#saveStatus")?.textContent,
            errors: [
              ...document.querySelectorAll(
                '[role="alert"],.record-save-feedback,.session-validation-alert',
              ),
            ].map((e) => e.textContent),
            edit: document
              .querySelector("[data-session-edit-control]")
              ?.getAttribute("aria-pressed"),
            button: document.querySelector(
              '[data-workspace-action="supplemental-plan-apply"]',
            )?.outerHTML,
            head: document
              .querySelector("#modalBody")
              ?.textContent.slice(0, 2000),
            source: getClassObj(
              window.__reportSurfaceIds.school,
              window.__reportSurfaceIds.a,
            ).lessons.find((l) => l.id === "legacy_theory"),
            plans: db.supplementalPlans,
            sessions: db.sessions
              .filter((s) => s.id.startsWith("legacy_session_"))
              .map((s) => ({
                id: s.id,
                lesson: s.lessonId,
                source: s.scheduledLessonId,
              })),
            tail: document
              .querySelector("#modalBody")
              ?.textContent.slice(-1300),
          }),
        )),
    );
  };
  await require("./browser-ready.cjs")(env);
  await evaluate(
    "(" + require("./report-surface-layout.cjs").setup.toString() + ")()",
  );
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "edu-supplemental-migration-"),
  );
  try {
    await page(async () => {
      const ids = window.__reportSurfaceIds,
        c = getClassObj(ids.school, ids.a);
      c.lessons.push({
        id: "legacy_theory",
        name: "تئوری دروس مهارتی",
        gradeMode: "standard",
        poudmans: [],
        assessmentScores: {
          "assessment-1": {},
          "assessment-2": {},
          "assessment-3": {},
          "assessment-4": {},
        },
      });
      c.lessons.push({
        id: "second_destination",
        name: "درس اصلی دوم",
        gradeMode: "standard",
        poudmans: [],
        assessmentScores: {
          "assessment-1": {},
          "assessment-2": {},
          "assessment-3": {},
          "assessment-4": {},
        },
      });
      db.activeDays = [0, 1, 2, 3, 4, 5];
      db.periods = 4;
      for (const period of [2, 3]) {
        db.masterSchedule["2-" + period + "-all"] = {
          schoolId: ids.school,
          classId: ids.a,
          lessonId: "legacy_theory",
        };
        db.sessions.push({
          id: "legacy_session_" + period,
          schoolId: ids.school,
          classId: ids.a,
          lessonId: "legacy_theory",
          date: "2026-11-30",
          period,
          poudmanId: null,
          unitId: null,
          roster: structuredClone(c.students),
          attendance: { [c.students[0].id]: "late:10" },
          scores: [
            {
              studentId: c.students[0].id,
              type: "classGrade",
              value: 17.25,
              note: "حفظ توضیح",
            },
          ],
          teachingLog: { topics: [], note: "یادداشت اصلی" },
        });
      }
      await EduV24.saveDB({ action: "Synthetic legacy migration fixture" });
      window.__migrationBaseline = structuredClone(
        db.sessions.filter((s) => s.lessonId === "legacy_theory"),
      );
      openSessionModal(db.sessions.find((s) => s.id === "legacy_session_2"));
    });
    const locked = await page(
      () =>
        document.querySelector(
          '[data-workspace-action="supplemental-plan-save"]',
        ).disabled,
    );
    check("LOCKED_BEFORE_EDIT", locked);
    const visibility = await page(() => {
      const ids = window.__reportSurfaceIds,
        c = getClassObj(ids.school, ids.a),
        source = c.lessons.find((l) => l.id === "legacy_theory"),
        session = db.sessions.find((s) => s.id === "legacy_session_2"),
        originalLessons = c.lessons,
        originalScores = source.assessmentScores;
      const inspect = () => {
        openSessionModal(session);
        const panel = document.querySelector(".session-supplemental-plan");
        return {
          visible: !!panel?.querySelector("summary"),
          reason: panel?.querySelector('[role="status"]')?.textContent,
          actionable: !!panel?.querySelector("select,button"),
        };
      };
      try {
        source.assessmentScores = {
          "assessment-1": { [c.students[0].id]: { theory: 15 } },
        };
        const grades = inspect();
        source.assessmentScores = originalScores;
        c.lessons = [source];
        const noDestination = inspect();
        return { grades, noDestination };
      } finally {
        source.assessmentScores = originalScores;
        c.lessons = originalLessons;
        openSessionModal(session);
      }
    });
    check(
      "BLOCKED_TRANSFER_EXPLAINS_REASON_WITHOUT_HIDING_ENTRY",
      visibility.grades.visible &&
        visibility.grades.reason.includes("نمرهٔ رسمی") &&
        !visibility.grades.actionable &&
        visibility.noDestination.visible &&
        visibility.noDestination.reason.includes("درس اصلی دیگری") &&
        !visibility.noDestination.actionable,
      visibility,
    );
    async function choose(id, target) {
      await page(
        ({ id, target }) => {
          openSessionModal(db.sessions.find((s) => s.id === id));
          const toggle = document.querySelector("[data-session-edit-control]");
          if (toggle?.getAttribute("aria-pressed") === "false") toggle.click();
          const panel = document.querySelector(".session-supplemental-plan");
          panel.open = true;
          panel.querySelector("select").value = target;
          panel
            .querySelector('[data-workspace-action="supplemental-plan-save"]')
            .click();
        },
        { id, target },
      );
      await wait(() =>
        page(
          ({ id, target }) =>
            db.supplementalPlans?.legacy_theory?.destinations[id] === target &&
            !document.querySelector(
              '[data-workspace-action="supplemental-plan-save"]',
            ).disabled,
          { id, target },
        ),
      );
      await page(async () => {
        await EduV24.test.settle();
      });
    }
    await choose(
      "legacy_session_2",
      await page(() => window.__reportSurfaceIds.a + "_lesson"),
    );
    const partial = await page(() => ({
      unchanged:
        JSON.stringify(window.__migrationBaseline) ===
        JSON.stringify(
          db.sessions.filter((s) => s.lessonId === "legacy_theory"),
        ),
      apply: !!document.querySelector(
        '[data-workspace-action="supplemental-plan-apply"]',
      ),
    }));
    check(
      "PARTIAL_PLAN_DOES_NOT_MOVE_RECORDS",
      partial.unchanged && partial.apply,
      partial,
    );
    const exported = await page(async () => {
      const file = await EduV24.snapshotInstallation();
      EduV24.validateFullBackup(file);
      window.__migrationDraftFile = file;
      return file.stores.records.find((r) => r.logical === "meta").value
        .supplementalPlans.legacy_theory.destinations;
    });
    check(
      "PLAN_INCLUDED_IN_BACKUP",
      Object.keys(exported).length === 1,
      exported,
    );
    for (const width of [320, 768]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: width < 600,
      });
      await page(() =>
        document
          .querySelector(".session-supplemental-plan")
          .scrollIntoView({ block: "center" }),
      );
      const fits = await page(() => {
        const p = document.querySelector(".session-supplemental-plan"),
          r = p.getBoundingClientRect();
        return (
          r.left >= 0 &&
          r.right <= innerWidth + 1 &&
          p.scrollWidth <= p.clientWidth + 1
        );
      });
      check("LAYOUT_" + width, fits);
      const shot = await cdp("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: false,
      });
      fs.writeFileSync(
        path.join(directory, "plan-" + width + ".png"),
        Buffer.from(shot.data, "base64"),
      );
    }
    await page(async () => {
      closeModal();
      EduV24.previewFullBackup(window.__migrationDraftFile);
      document.getElementById("fullRestoreConfirmed").checked = true;
      await EduV24.restoreFullBackup();
      await EduV24.test.settle();
    });
    check(
      "PLAN_RESTORES",
      await page(
        () =>
          Object.keys(db.supplementalPlans.legacy_theory.destinations)
            .length === 1,
      ),
    );
    async function apply(fail, id = "legacy_session_2") {
      await page(
        ({ fail, id }) => {
          openSessionModal(db.sessions.find((s) => s.id === id));
          const toggle = document.querySelector("[data-session-edit-control]");
          if (toggle?.getAttribute("aria-pressed") === "false") toggle.click();
          document.querySelector(".session-supplemental-plan").open = true;
          window.__migrationConfirm = window.confirm;
          window.confirm = () => true;
          if (fail) EduV24.test.failNextWrite();
          document
            .querySelector('[data-workspace-action="supplemental-plan-apply"]')
            .click();
        },
        { fail, id },
      );
      await wait(() =>
        page(
          ({ fail, id }) =>
            fail
              ? document.body.textContent.includes("آزمون شکست ذخیره")
              : db.sessions.find((s) => s.id === id)?.scheduledLessonId ===
                  "legacy_theory" &&
                !!document.querySelector("[data-session-edit-control]"),
          { fail, id },
        ),
      );
      await page(async (fail) => {
        try {
          await EduV24.test.settle();
        } catch (error) {
          if (!fail) throw error;
        }
        window.confirm = window.__migrationConfirm;
      }, fail);
    }
    await apply(true);
    check(
      "FAILED_WRITE_PRESERVES_PLAN_AND_SESSIONS",
      await page(() => {
        const current = db.sessions.filter(
          (s) => s.lessonId === "legacy_theory",
        );
        return (
          !!db.supplementalPlans?.legacy_theory &&
          JSON.stringify(window.__migrationBaseline) === JSON.stringify(current)
        );
      }),
    );
    await apply(false);
    const intermediate = await page(async () => {
      const ids = window.__reportSurfaceIds,
        classroom = getClassObj(ids.school, ids.a),
        moved = db.sessions.find((s) => s.id === "legacy_session_2"),
        untouched = db.sessions.find((s) => s.id === "legacy_session_3");
      const report = EduReportModel.build(
        db,
        {
          schoolId: ids.school,
          classId: ids.a,
          audience: "parent",
          studentId: classroom.students[0].id,
          mode: "annual",
          date: "2026-11-30",
        },
        { generatedAt: "2026-12-29T10:00:00Z" },
      );
      const file = await EduV24.snapshotInstallation();
      EduV24.validateFullBackup(file);
      window.__migrationPartialFile = file;
      return {
        sourceOrdinary:
          classroom.lessons.find((l) => l.id === "legacy_theory").usage !==
          "supplemental",
        target: moved.lessonId,
        reportTarget: report.sessions.find((s) => s.id === moved.id)?.lessonId,
        untouched:
          JSON.stringify(untouched) ===
          JSON.stringify(window.__migrationBaseline[1]),
        emptyPlanKept:
          Object.keys(db.supplementalPlans.legacy_theory.destinations)
            .length === 0,
      };
    });
    check(
      "ONE_SESSION_REPORTS_IMMEDIATELY_OTHERS_UNCHANGED",
      intermediate.sourceOrdinary &&
        intermediate.untouched &&
        intermediate.emptyPlanKept &&
        intermediate.target === intermediate.reportTarget,
      intermediate,
    );
    await page(async () => {
      closeModal();
      EduV24.previewFullBackup(window.__migrationPartialFile);
      document.getElementById("fullRestoreConfirmed").checked = true;
      await EduV24.restoreFullBackup();
      await EduV24.test.settle();
      openSessionModal(db.sessions.find((s) => s.id === "legacy_session_2"));
    });
    check(
      "PARTIAL_TRANSFER_RESTORES_AND_OFFERS_NEXT",
      await page(
        () =>
          db.sessions.find((s) => s.id === "legacy_session_2")
            .scheduledLessonId === "legacy_theory" &&
          !!document.querySelector(
            '[data-workspace-action="supplemental-plan-next"]',
          ),
      ),
    );
    await page(() => {
      const toggle = document.querySelector("[data-session-edit-control]");
      if (toggle?.getAttribute("aria-pressed") === "false") toggle.click();
      document
        .querySelector('[data-legacy-click="sessions-dialog:all-present"]')
        .click();
    });
    await wait(() =>
      page(() => {
        const s = db.sessions.find((item) => item.id === "legacy_session_2");
        return (
          s.roster.every((student) => s.attendance[student.id] === "present") &&
          !document.querySelector(
            '[data-legacy-click="sessions-dialog:all-present"]',
          ).disabled
        );
      }),
    );
    const editable = await page(async () => {
      await EduV24.test.settle();
      const file = await EduV24.snapshotInstallation();
      EduV24.validateFullBackup(file);
      const s = file.stores.records.find(
        (r) => r.logical === "session:legacy_session_2",
      ).value;
      window.__migrationBaseline[0].attendance = structuredClone(s.attendance);
      return (
        s.lessonId === window.__reportSurfaceIds.a + "_lesson" &&
        s.roster.every((student) => s.attendance[student.id] === "present")
      );
    });
    check("TRANSFERRED_ATTENDANCE_REMAINS_EDITABLE_AND_PERSISTED", editable);
    await page(() =>
      document
        .querySelector('[data-workspace-action="supplemental-plan-next"]')
        .click(),
    );
    check(
      "NEXT_UNTRANSFERRED",
      await page(() => currentSessionId === "legacy_session_3"),
    );
    await choose("legacy_session_3", "second_destination");
    await apply(false, "legacy_session_3");
    const result = await page(async () => {
      const c = getClassObj(
          window.__reportSurfaceIds.school,
          window.__reportSurfaceIds.a,
        ),
        source = c.lessons.find((l) => l.id === "legacy_theory");
      const moved = db.sessions.filter(
        (s) => s.scheduledLessonId === source.id,
      );
      const restored = moved.map((s) => {
        const x = structuredClone(s);
        x.lessonId = source.id;
        delete x.scheduledLessonId;
        delete x.scheduledLessonName;
        return x;
      });
      const file = await EduV24.snapshotInstallation();
      EduV24.validateFullBackup(file);
      return {
        usage: source.usage,
        count: moved.length,
        targets: moved.map((s) => s.lessonId),
        preserved:
          JSON.stringify(restored) ===
          JSON.stringify(window.__migrationBaseline),
        planGone: !db.supplementalPlans?.legacy_theory,
        backup: file.stores.backups.some(
          (b) => b.label === "پیش از انتقال جلسهٔ قدیمی به درس اصلی",
        ),
        valid: true,
      };
    });
    check(
      "ATOMIC_TRANSFER_PRESERVES_PAYLOAD",
      result.usage === "supplemental" &&
        result.count === 2 &&
        new Set(result.targets).size === 2 &&
        result.preserved &&
        result.planGone &&
        result.backup &&
        result.valid,
      result,
    );
    fs.writeFileSync(
      path.join(directory, "results.json"),
      JSON.stringify(result, null, 2),
    );
    console.log("Migration review: " + directory);
  } finally {
    await evaluate("globalThis.__reportSurfaceCleanup?.()");
  }
}
module.exports = { run };
if (require.main === module)
  require("./data-integrity.cjs")
    .main({ stage: "supplemental-migration", runExtra: run })
    .catch((e) => {
      console.error(e.stack || e);
      process.exitCode = 1;
    });
