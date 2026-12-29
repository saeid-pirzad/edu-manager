"use strict";

// Reproduce deletion and same-name recreation through actual editor events.
// All data is synthetic, and the original installation is restored in finally.
async function run(env) {
  const { evaluate, cases, delay } = env,
    page = (fn, value = null) =>
      evaluate("(" + fn.toString() + ")(" + JSON.stringify(value) + ")"),
    check = (id, name, pass, observed = {}) =>
      cases.push({ id: "RECREATED_" + id, name, pass: !!pass, observed }),
    wait = async (fn, message) => {
      for (let attempt = 0; attempt < 160; attempt++) {
        if (await fn()) return;
        await delay(50);
      }
      throw Error(message);
    },
    settle = () => page(async () => await EduV24.test.settle()),
    create = async (name, supplemental) => {
      await page(
        async ({ name, supplemental }) => {
          closeModal();
          const ids = window.__reportSurfaceIds;
          Object.assign(state, {
            view: "class",
            schoolId: ids.school,
            classId: ids.a,
            lessonId: null,
            tab: "lessons",
          });
          render();
          await EduV24.course.open();
          document.getElementById("course_name").value = name;
          const usage = document.getElementById("course_usage");
          usage.value = supplemental ? "supplemental" : "ordinary";
          usage.dispatchEvent(new Event("change", { bubbles: true }));
          if (!supplemental) {
            const subject = document.getElementById("course_subjectType");
            subject.value = "general";
            subject.dispatchEvent(new Event("change", { bubbles: true }));
          }
          const form = document.getElementById("courseEditor");
          form.requestSubmit(form.querySelector('button[type="submit"]'));
        },
        { name, supplemental },
      );
      await wait(
        () =>
          page((name) => {
            const ids = window.__reportSurfaceIds;
            return getClassObj(ids.school, ids.a).lessons.some(
              (l) => l.name === name,
            );
          }, name),
        "The same-name course editor did not save: " + name,
      );
      await settle();
      return page((name) => {
        const ids = window.__reportSurfaceIds;
        return getClassObj(ids.school, ids.a).lessons.find(
          (l) => l.name === name,
        ).id;
      }, name);
    },
    navigate = (id) =>
      page((id) => {
        closeModal();
        const ids = window.__reportSurfaceIds;
        Object.assign(state, {
          view: "class",
          schoolId: ids.school,
          classId: ids.a,
          lessonId: null,
          tab: "lessons",
        });
        render();
        document
          .querySelector(
            '[data-legacy-click="ui-school-class:14"][data-legacy-click-arg8="' +
              id +
              '"]',
          )
          .click();
        const form = document.querySelector(".session-create-form");
        return {
          stateLesson: state.lessonId,
          formLesson: form.dataset.sessionLesson,
          handler: form.dataset.legacySubmit,
          argument: form.dataset.legacySubmitArg0,
          source: form.dataset.sessionScheduledLesson || "",
        };
      }, id),
    schedule = async (id, day) => {
      await page(
        async ({ id, day }) => {
          closeModal();
          const ids = window.__reportSurfaceIds;
          goMaster();
          openMasterConfig(day, 0);
          const classInput = document.getElementById("cfgAllClass");
          classInput.value = ids.a;
          classInput.dispatchEvent(new Event("change", { bubbles: true }));
          document.getElementById("cfgAllLesson").value = id;
          await saveMasterConfig(day, 0);
        },
        { id, day },
      );
      await settle();
    },
    remove = async (id, name) => {
      await page(
        ({ id, name }) => {
          deleteLesson(id);
          const input = document.getElementById("deleteEntityName");
          input.value = name;
          input.form.requestSubmit(
            input.form.querySelector('button[type="submit"]'),
          );
        },
        { id, name },
      );
      await wait(
        () =>
          page((id) => {
            const ids = window.__reportSurfaceIds;
            return !getClassObj(ids.school, ids.a).lessons.some(
              (l) => l.id === id,
            );
          }, id),
        "Actual course deletion did not complete: " + name,
      );
      await settle();
      return page(
        (id) => ({
          staleSlots: Object.values(db.masterSchedule).filter(
            (entry) => entry.lessonId === id,
          ),
          stateLesson: state.lessonId,
          stateView: state.view,
          modalHidden: document
            .getElementById("modal")
            .classList.contains("hidden"),
        }),
        id,
      );
    },
    submit = async (date, destination = "") => {
      await page(
        ({ date, destination }) => {
          const form = document.querySelector(".session-create-form");
          if (destination)
            form.elements.destinationLessonId.value = destination;
          form.elements.date.value = date;
          form.elements.date.dispatchEvent(
            new Event("change", { bubbles: true }),
          );
          const first = [...form.elements.period.options].find(
            (option) => option.value,
          );
          if (first) form.elements.period.value = first.value;
          form.requestSubmit(form.querySelector('button[type="submit"]'));
        },
        { date, destination },
      );
      await wait(
        () =>
          page(
            () =>
              !!document.querySelector(
                "#modal:not(.hidden) .session-workspace",
              ) ||
              !!document.querySelector(
                ".session-create .session-validation-alert",
              ),
          ),
        "Lesson-page session submit produced neither session nor validation",
      );
      await settle();
      return page(() => ({
        error:
          document.querySelector(".session-create .session-validation-alert p")
            ?.textContent || "",
        session: document.querySelector(
          "#modal:not(.hidden) .session-workspace",
        )
          ? structuredClone(getSessionById(currentSessionId))
          : null,
      }));
    };
  let configured = false;
  try {
    await require("./browser-ready.cjs")(env);
    await evaluate(
      "(" + require("./report-surface-layout.cjs").setup.toString() + ")()",
    );
    configured = true;
    await page(async () => {
      closeModal();
      db.sessions = [];
      db.notHeldSessions = [];
      db.masterSchedule = {};
      db.settings.weekStartDate = "2026-10-24";
      db.activeDays = [0, 1, 2, 3, 4, 5];
      db.periods = 6;
      await EduV24.saveDB({ action: "Synthetic recreated-course baseline" });
    });
    const ids = await page(() => window.__reportSurfaceIds);
    for (const supplemental of [false, true]) {
      const label = supplemental ? "SUPPLEMENTAL" : "ORDINARY",
        name = supplemental ? "زنگ مکمل بازساخته" : "درس عادی بازساخته",
        day = supplemental ? 2 : 0,
        date = supplemental ? "2026-10-26" : "2026-10-24",
        oldId = await create(name, supplemental);
      await schedule(oldId, day);
      await navigate(oldId);
      const removed = await remove(oldId, name);
      check(
        label + "_DELETE",
        "Deleting the original lesson clears its schedule and active lesson route",
        !removed.staleSlots.length &&
          removed.stateLesson === null &&
          removed.stateView === "class" &&
          removed.modalHidden,
        { oldId, ...removed },
      );
      const newId = await create(name, supplemental),
        form = await navigate(newId);
      check(
        label + "_FORM",
        "Same-name recreation opens a fresh lesson form with the new ID",
        newId !== oldId &&
          form.stateLesson === newId &&
          form.formLesson === newId &&
          form.argument === newId &&
          form.handler === "ui-lesson:6" &&
          form.source === (supplemental ? newId : ""),
        { oldId, newId, ...form },
      );
      const noSchedule = await submit(
        date,
        supplemental ? ids.a + "_lesson" : "",
      );
      check(
        label + "_NO_IMPLICIT_RELINK",
        "Same-name recreation does not silently inherit the deleted lesson schedule",
        !noSchedule.session &&
          !!noSchedule.error &&
          noSchedule.error !== "کلاس و درس مقصد معتبر نیستند.",
        noSchedule,
      );
      await schedule(newId, day);
      await navigate(newId);
      const result = await submit(date, supplemental ? ids.a + "_lesson" : "");
      check(
        label + "_START",
        "The recreated lesson starts from its own page after configuring its own schedule",
        !result.error &&
          result.session?.lessonId ===
            (supplemental ? ids.a + "_lesson" : newId) &&
          (result.session.scheduledLessonId || "") ===
            (supplemental ? newId : ""),
        { oldId, newId, ...result },
      );
    }
    const sourceId = await page(() => {
      const ids = window.__reportSurfaceIds;
      return getClassObj(ids.school, ids.a).lessons.find(
        (lesson) => lesson.name === "زنگ مکمل بازساخته",
      ).id;
    });
    const destinationName = "مقصد مکمل بازساخته",
      oldDestination = await create(destinationName, false);
    await navigate(sourceId);
    await page((id) => {
      document.querySelector(
        ".session-create-form",
      ).elements.destinationLessonId.value = id;
    }, oldDestination);
    const removedDestination = await remove(oldDestination, destinationName),
      afterDelete = await page(() => {
        const form = document.querySelector(".session-create-form");
        return {
          source: form.dataset.sessionScheduledLesson,
          selected: form.elements.destinationLessonId.value,
          options: [...form.elements.destinationLessonId.options].map(
            (option) => option.value,
          ),
        };
      });
    check(
      "DESTINATION_DELETE",
      "Deleting the selected destination refreshes the retained source lesson form",
      removedDestination.stateLesson === sourceId &&
        afterDelete.source === sourceId &&
        afterDelete.selected === "" &&
        !afterDelete.options.includes(oldDestination),
      { oldDestination, ...removedDestination, ...afterDelete },
    );
    const newDestination = await create(destinationName, false);
    await navigate(sourceId);
    const newOptions = await page(() =>
      [
        ...document.querySelector(".session-create-form").elements
          .destinationLessonId.options,
      ].map((option) => ({ id: option.value, label: option.textContent })),
    );
    check(
      "DESTINATION_RECREATED_OPTIONS",
      "The retained source offers only the recreated destination ID for the same name",
      oldDestination !== newDestination &&
        !newOptions.some((option) => option.id === oldDestination) &&
        newOptions.filter((option) => option.label === destinationName)
          .length === 1 &&
        newOptions.some((option) => option.id === newDestination),
      { oldDestination, newDestination, options: newOptions },
    );
    const blankDestination = await submit("2026-11-02");
    check(
      "DESTINATION_REQUIRED",
      "The source lesson page requests a destination explicitly when left blank",
      !blankDestination.session &&
        blankDestination.error === "درس مقصد همین جلسهٔ مکمل را انتخاب کنید.",
      blankDestination,
    );
    const recreatedDestinationSession = await submit(
      "2026-11-02",
      newDestination,
    );
    check(
      "DESTINATION_RECREATED_START",
      "A retained source starts a session for a deleted and same-name recreated destination",
      !recreatedDestinationSession.error &&
        recreatedDestinationSession.session?.lessonId === newDestination &&
        recreatedDestinationSession.session.scheduledLessonId === sourceId,
      {
        oldDestination,
        newDestination,
        sourceId,
        ...recreatedDestinationSession,
      },
    );
  } catch (error) {
    check(
      "BROWSER_ERROR",
      "Same-name recreation UI workflow completed",
      false,
      { error: error.stack || error.message },
    );
  } finally {
    await page(() => closeModal()).catch(() => {});
    if (configured) await evaluate("globalThis.__reportSurfaceCleanup?.()");
  }
}
module.exports = run;
if (require.main === module)
  require("./data-integrity.cjs")
    .main({ stage: "session-recreated-course", runExtra: run })
    .catch((error) => {
      console.error(error.stack || error.message);
      process.exitCode = 2;
    });
