"use strict";

// Every record is synthetic. The original installation is restored in finally.
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  { settleThemePaint } = require("./theme-browser.cjs");

async function run(env) {
  const { cdp, evaluate, cases, delay } = env,
    directory = fs.mkdtempSync(
      path.join(os.tmpdir(), "edu-supplemental-course-"),
    ),
    page = (fn, value = null) =>
      evaluate("(" + fn.toString() + ")(" + JSON.stringify(value) + ")"),
    check = (id, name, pass, observed = {}) =>
      cases.push({ id: "SUPPLEMENTAL_" + id, name, pass: !!pass, observed }),
    wait = async (fn, message) => {
      for (let attempt = 0; attempt < 160; attempt++) {
        if (await fn()) return;
        await delay(50);
      }
      throw Error(message);
    },
    settle = () =>
      page(async () => {
        await EduV24.test.settle();
      }),
    waitSession = () =>
      wait(
        () =>
          page(
            () =>
              !!document.querySelector(
                "#modal:not(.hidden) .session-workspace",
              ),
          ),
        "The created session did not open",
      ),
    navigate = (source = false) =>
      page((source) => {
        closeModal();
        const ids = window.__reportSurfaceIds;
        Object.assign(state, {
          view: "lesson",
          schoolId: ids.school,
          classId: ids.a,
          lessonId: source
            ? window.__supplementalBrowser.sourceId
            : ids.a + "_lesson",
          tab: "sessions",
        });
        render();
      }, source),
    weekly = (period = 0) =>
      page((period) => {
        closeModal();
        goMaster();
        clickMasterCell(2, period);
      }, period),
    pickDate = (selector, date) =>
      page(
        ({ selector, date }) => {
          const input = document.querySelector(selector);
          input.nextElementSibling.click();
          const parts = gregorianToJalali(...date.split("-").map(Number));
          calViewYear = parts[0];
          calViewMonth = parts[1];
          renderShamsiCalendar();
          const day = document.querySelector(
            '[data-calendar-day="' + parts[2] + '"]',
          );
          if (!day || day.disabled)
            throw Error("Expected available calendar date: " + date);
          day.click();
          return input.value;
        },
        { selector, date },
      ),
    calendar = (selector) =>
      page((selector) => {
        const input = document.querySelector(selector);
        input.nextElementSibling.click();
        calViewYear = 1405;
        calViewMonth = 8;
        renderShamsiCalendar();
        const offered = [
          ...document.querySelectorAll(
            "#calPopup [data-calendar-day]:not(:disabled)",
          ),
        ].map((button) => {
          const [y, m, d] = jalaliToGregorian(
            calViewYear,
            calViewMonth,
            Number(button.dataset.calendarDay),
          );
          const date =
            y +
            "-" +
            String(m).padStart(2, "0") +
            "-" +
            String(d).padStart(2, "0");
          return { date, day: getDayIdxFromDate(date) };
        });
        closeShamsiCalendar();
        return offered;
      }, selector),
    destination = (selector, value) =>
      page(
        ({ selector, value }) => {
          const select = document.querySelector(selector);
          select.value = value;
          select.dispatchEvent(new Event("change", { bubbles: true }));
        },
        { selector, value },
      ),
    current = () =>
      page(() => {
        const session = getSessionById(currentSessionId);
        return session
          ? {
              id: session.id,
              lessonId: session.lessonId,
              source: session.scheduledLessonId,
              name: session.scheduledLessonName,
              date: session.date,
              period: session.period,
            }
          : null;
      });
  let configured = false;
  try {
    await require("./browser-ready.cjs")(env);
    await evaluate(
      "(" + require("./report-surface-layout.cjs").setup.toString() + ")()",
    );
    configured = true;
    await page(async () => {
      const ids = window.__reportSurfaceIds;
      window.__supplementalBrowser = {
        originalToday: todayISO,
        originalTheme: document.documentElement.dataset.theme,
      };
      closeModal();
      db.sessions = [];
      db.notHeldSessions = [];
      db.masterSchedule = {};
      db.settings.weekStartDate = "2026-10-24";
      db.activeDays = [0, 1, 2, 3, 4, 5];
      db.periods = 6;
      const classroom = getClassObj(ids.school, ids.a);
      classroom.lessons[0].name = "رایانه‌کار";
      const alternate = structuredClone(classroom.lessons[0]);
      alternate.id = ids.a + "_alternate";
      alternate.name = "طراحی رایانه‌ای";
      classroom.lessons.push(alternate);
      await EduV24.saveDB({ action: "Synthetic supplemental course baseline" });
      Object.assign(state, {
        view: "class",
        schoolId: ids.school,
        classId: ids.a,
        tab: "lessons",
      });
      render();
      await EduV24.course.open();
    });
    await wait(
      () => page(() => !!document.getElementById("course_usage")),
      "The real course usage form did not open",
    );
    const formState = await page(() => {
      const usage = document.getElementById("course_usage");
      usage.value = "supplemental";
      usage.dispatchEvent(new Event("change", { bubbles: true }));
      document.getElementById("course_name").value = "دروس مهارتی";
      document.getElementById("course_teacher").value = "دبیر آزمایشی";
      const result = {
        policyHidden: document.getElementById("coursePolicy").hidden,
        sourceUsage: usage.value,
      };
      return result;
    });
    for (const [width, theme] of [
      [320, "light"],
      [375, "dark"],
      [768, "light"],
      [1280, "light"],
    ]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: width < 600,
      });
      await page((theme) => {
        document.documentElement.dataset.theme = theme;
        document
          .querySelector("#courseEditor")
          .scrollIntoView({ block: "start" });
      }, theme);
      await evaluate("(" + settleThemePaint.toString() + ")()");
      const metrics = await page(() => {
        const root = document.querySelector(
            "#courseEditor .course-basic-fields",
          ),
          box = root.getBoundingClientRect();
        return {
          fits:
            document.documentElement.scrollWidth <= innerWidth + 1 &&
            root.scrollWidth <= root.clientWidth + 1,
          controls: [...root.querySelectorAll("input,select")].map((input) => {
            const b = input.getBoundingClientRect();
            return {
              id: input.id,
              width: b.width,
              top: b.top - box.top,
              height: b.height,
            };
          }),
        };
      });
      const screenshot = path.join(
          directory,
          "course-" + width + "-" + theme + ".png",
        ),
        image = await cdp("Page.captureScreenshot", {
          format: "png",
          captureBeyondViewport: false,
        });
      fs.writeFileSync(screenshot, Buffer.from(image.data, "base64"));
      const rowCount = metrics.controls
          .map((control) => control.top)
          .sort((a, b) => a - b)
          .reduce((rows, top) => {
            if (!rows.length || top - rows[rows.length - 1] > 4) rows.push(top);
            return rows;
          }, []).length,
        balancedRows =
          width === 1280
            ? rowCount === 1
            : width === 768
              ? rowCount === 2
              : true;
      check(
        "COURSE_LAYOUT_" + width + "_" + theme,
        "The course usage form fits " + width + "px " + theme,
        metrics.fits && balancedRows,
        { ...metrics, rowCount, screenshot },
      );
    }
    await cdp("Emulation.setDeviceMetricsOverride", {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await page(() => {
      const form = document.getElementById("courseEditor");
      form.requestSubmit(form.querySelector('button[type="submit"]'));
    });
    await wait(
      () =>
        page(() =>
          getClassObj(
            window.__reportSurfaceIds.school,
            window.__reportSurfaceIds.a,
          ).lessons.some((l) => l.usage === "supplemental"),
        ),
      "The real supplemental definition was not saved",
    );
    await settle();
    const definition = await page(async () => {
      const ids = window.__reportSurfaceIds,
        lesson = getClassObj(ids.school, ids.a).lessons.find(
          (l) => l.usage === "supplemental",
        );
      window.__supplementalBrowser.sourceId = lesson.id;
      db.masterSchedule = Object.fromEntries([
        ...[0, 1, 2, 3].map((period) => [
          "0-" + period + "-all",
          { schoolId: ids.school, classId: ids.a, lessonId: ids.a + "_lesson" },
        ]),
        [
          "2-0-all",
          { schoolId: ids.school, classId: ids.a, lessonId: lesson.id },
        ],
      ]);
      await EduV24.saveDB({
        action: "Synthetic Saturday and Monday timetable",
      });
      return {
        id: lesson.id,
        usage: lesson.usage,
        gradePolicy: !!lesson.gradingPolicy,
        assessment: !!lesson.assessmentScores,
        legacyGrades: !!lesson.kardaneshScores,
      };
    });
    check(
      "DEFINITION",
      "The actual course form saves an explicit supplemental source without a grade book",
      formState.policyHidden &&
        definition.usage === "supplemental" &&
        !definition.gradePolicy &&
        !definition.assessment &&
        !definition.legacyGrades,
      { ...formState, ...definition },
    );
    const ids = await page(() => ({
      ...window.__reportSurfaceIds,
      source: window.__supplementalBrowser.sourceId,
    }));

    await navigate();
    const ordinaryCalendar = await calendar(
      '.session-create-form [name="date"]',
    );
    check(
      "NORMAL_CALENDAR",
      "Computer course keeps only its Saturday dates",
      ordinaryCalendar.length > 0 &&
        ordinaryCalendar.every((item) => item.day === 0),
      { dates: ordinaryCalendar },
    );
    await pickDate('.session-create-form [name="date"]', "2026-10-24");
    const bells = await page(() =>
      [
        ...document.querySelector('.session-create-form [name="period"]')
          .options,
      ].map((option) => option.value),
    );
    check(
      "NORMAL_BELLS",
      "Computer Saturday offers bells one through four",
      JSON.stringify(bells) === '["1","2","3","4"]',
      { bells },
    );

    await weekly();
    const sourceBefore = await page(() => ({
      empty: document.getElementById("sessNewLesson").value === "",
      classLocked: document.getElementById("sessNewClass").disabled,
      source: document.querySelector(".session-start-panel").dataset
        .sessionScheduledLesson,
      targets: [...document.getElementById("sessNewLesson").options].map(
        (option) => option.value,
      ),
    }));
    const sourceCalendar = await calendar("#sessNewDate");
    check(
      "EMPTY_DESTINATION_CALENDAR",
      "Monday source calendar works before selecting a destination",
      sourceBefore.empty &&
        sourceBefore.classLocked &&
        sourceBefore.source === ids.source &&
        !sourceBefore.targets.includes(ids.source) &&
        sourceCalendar.length > 0 &&
        sourceCalendar.every((item) => item.day === 2),
      { ...sourceBefore, dates: sourceCalendar },
    );
    await pickDate("#sessNewDate", "2026-10-26");
    await destination("#sessNewLesson", ids.a + "_alternate");
    await destination("#sessNewLesson", ids.a + "_lesson");
    const changed = await page(() => ({
      date: document.getElementById("sessNewDate").value,
      source: document.querySelector(".session-start-panel").dataset
        .sessionScheduledLesson,
      day: document.querySelector(".session-start-panel").dataset.sessionDay,
    }));
    const changedDates = await calendar("#sessNewDate");
    check(
      "DESTINATION_INDEPENDENCE",
      "Changing the real course retains Monday date and source",
      changed.date === "2026-10-26" &&
        changed.source === ids.source &&
        changed.day === "2" &&
        changedDates.every((item) => item.day === 2),
      changed,
    );
    await page(() =>
      document
        .querySelector('[data-legacy-click="schedule-timetable:15"]')
        .click(),
    );
    await waitSession();
    await settle();
    const first = await current();
    check(
      "WEEKLY_CREATE",
      "Monday weekly source creates one computer session directly",
      first?.lessonId === ids.a + "_lesson" &&
        first.source === ids.source &&
        first.date === "2026-10-26" &&
        first.period === 0,
      first,
    );
    await navigate();
    const afterCalendar = await calendar('.session-create-form [name="date"]');
    const normalHistory = await page(
      () => document.querySelector(".session-directory").textContent,
    );
    check(
      "HISTORY_NO_DATE_LEAK",
      "Stored Monday computer session is visible without enabling Mondays in its ordinary calendar",
      afterCalendar.every((item) => item.day === 0) &&
        normalHistory.includes("۱ جلسه"),
      { dates: afterCalendar, history: normalHistory.slice(0, 350) },
    );

    await navigate(true);
    const sourcePage = await page(() => ({
      targets: [
        ...document.querySelector('[name="destinationLessonId"]').options,
      ].map((o) => o.value),
      grades: !!document.querySelector('[data-legacy-click="ui-lesson:5"]'),
      sessionsTab: !!document.querySelector(
        '[data-legacy-click="ui-lesson:4"]',
      ),
      heading: document.querySelector(".supplemental-page-heading h2")
        ?.textContent,
      history: document.querySelector(".session-directory").textContent,
    }));
    check(
      "SOURCE_PAGE",
      "Source page presents a static heading, actual courses and history without redundant tabs",
      !sourcePage.targets.includes(ids.source) &&
        !sourcePage.grades &&
        !sourcePage.sessionsTab &&
        sourcePage.heading === "مدیریت زنگ مکمل" &&
        sourcePage.history.includes("رایانه‌کار"),
      sourcePage,
    );
    await pickDate('.session-create-form [name="date"]', "2026-11-02");
    await destination('[name="destinationLessonId"]', ids.a + "_alternate");
    await page(() => {
      const form = document.querySelector(".session-create-form");
      form.requestSubmit(form.querySelector('button[type="submit"]'));
    });
    await waitSession();
    await settle();
    const second = await current();
    check(
      "SOURCE_PAGE_CREATE",
      "The next Monday may target another course from the source lesson page",
      second?.lessonId === ids.a + "_alternate" &&
        second.source === ids.source &&
        second.date === "2026-11-02",
      second,
    );

    await page(() => {
      closeModal();
      todayISO = () => "2026-11-09";
      goSchools();
    });
    await page(() =>
      document.querySelector('.today-agenda-action[data-period="0"]').click(),
    );
    await wait(
      () =>
        page(
          () =>
            !!document.querySelector(
              "#modal:not(.hidden) .supplemental-session-picker",
            ),
        ),
      "Today source picker did not open",
    );
    check(
      "TODAY_REQUIRES_TARGET",
      "Today supplemental slot asks once for an actual lesson",
      await page(
        () => document.getElementById("supplementalSessionLesson").value === "",
      ),
    );
    await destination("#supplementalSessionLesson", ids.a + "_lesson");
    await page(() =>
      document
        .querySelector('[data-workspace-action="supplemental-session-start"]')
        .click(),
    );
    await waitSession();
    await settle();
    const third = await current();
    await page(() => {
      closeModal();
      goSchools();
    });
    const todayRow = await page(() => {
      const row = document.querySelector(
        '.today-agenda-action[data-period="0"]',
      );
      return {
        id: row.dataset.session,
        label: row.closest(".today-agenda-row").textContent,
      };
    });
    await page(() =>
      document.querySelector('.today-agenda-action[data-period="0"]').click(),
    );
    await waitSession();
    check(
      "TODAY_CONTINUE",
      "Today source continues its saved actual lesson without a second choice",
      todayRow.id === third.id &&
        (await current()).id === third.id &&
        todayRow.label.includes("رایانه‌کار"),
      todayRow,
    );

    await page(() => {
      closeModal();
      todayISO = () => "2026-11-17";
      goSchools();
      document.getElementById("attendanceReminderBell").click();
    });
    await wait(
      () =>
        page(
          () =>
            !!document.querySelector(
              '[data-workspace-action="attendance-reminder-open"][data-key^="2026-11-16|0|"]',
            ),
        ),
      "The past Monday source reminder was not rendered",
    );
    await page(() =>
      document
        .querySelector(
          '[data-workspace-action="attendance-reminder-open"][data-key^="2026-11-16|0|"]',
        )
        .click(),
    );
    await wait(
      () =>
        page(
          () =>
            !!document.querySelector(
              '[data-workspace-action="attendance-reminder-record"]',
            ),
        ),
      "The source reminder did not open",
    );
    await page(() =>
      document
        .querySelector('[data-workspace-action="attendance-reminder-record"]')
        .click(),
    );
    await wait(
      () =>
        page(() => !!document.querySelector(".supplemental-session-picker")),
      "The reminder did not ask for its real course",
    );
    await destination("#supplementalSessionLesson", ids.a + "_lesson");
    await page(() =>
      document
        .querySelector('[data-workspace-action="supplemental-session-start"]')
        .click(),
    );
    await waitSession();
    await settle();
    const fourth = await current();
    check(
      "REMINDER_CREATE",
      "Historical supplemental reminder records the selected real course on its original Monday",
      fourth?.date === "2026-11-16" &&
        fourth.lessonId === ids.a + "_lesson" &&
        fourth.source === ids.source,
      fourth,
    );

    const report = await page(async () => {
      closeModal();
      const ids = window.__reportSurfaceIds,
        snapshot = await EduV24.prepareReportSnapshot({ annual: true });
      const model = EduReportModel.build(
        snapshot.data,
        {
          mode: "annual",
          date: "2026-11-17",
          schoolId: ids.school,
          classId: ids.a,
          audience: "management",
        },
        { generatedAt: new Date().toISOString() },
      );
      const grades = EduV24.annualGradeRows(snapshot.parts, ids.school, ids.a);
      return {
        sessionCount: model.sessions.length,
        actual: model.sessions.map((s) => s.lessonId),
        lessons: model.lessons.map((l) => l.lessonName),
        gradeLessonIds: grades.map((row) => row.lessonId),
        source: window.__supplementalBrowser.sourceId,
      };
    });
    check(
      "REPORT_ATTRIBUTION",
      "All four sessions report under actual courses and the source has no grade row",
      report.sessionCount === 4 &&
        report.actual.every((id) => id !== report.source) &&
        !report.lessons.includes("دروس مهارتی") &&
        !report.gradeLessonIds.includes(report.source),
      report,
    );
    const roundtrip = await page(async () => {
      const file = await EduV24.snapshotInstallation(),
        before = JSON.stringify(db.sessions);
      const features = file.requiredFeatures || [];
      EduV24.validateFullBackup(file);
      closeModal();
      EduV24.previewFullBackup(file);
      document.getElementById("fullRestoreConfirmed").checked = true;
      await EduV24.restoreFullBackup();
      await EduV24.test.settle();
      return {
        features,
        preserved: JSON.stringify(db.sessions) === before,
        sourceCount: db.sessions.filter(
          (s) => s.scheduledLessonId === window.__supplementalBrowser.sourceId,
        ).length,
      };
    });
    check(
      "BACKUP_ROUNDTRIP",
      "Full backup identifies supplemental support and restores every actual destination and source",
      roundtrip.features.includes("supplemental-lessons-v1") &&
        roundtrip.preserved &&
        roundtrip.sourceCount === 4,
      roundtrip,
    );

    // The same Monday has three independent supplemental bells. Exercise each
    // entry route, then real attendance/score controls and persisted reports.
    await page(async () => {
      closeModal();
      const ids = window.__reportSurfaceIds;
      for (const period of [1, 2])
        db.masterSchedule["2-" + period + "-all"] = {
          schoolId: ids.school,
          classId: ids.a,
          lessonId: window.__supplementalBrowser.sourceId,
        };
      todayISO = () => "2026-11-23";
      await EduV24.saveDB({ action: "Synthetic multi-bell source schedule" });
    });
    const sameDay = [];
    for (const [period, route] of ["weekly", "lesson", "today"].entries()) {
      const target = ids.a + (period === 1 ? "_alternate" : "_lesson");
      if (route === "weekly") {
        await weekly(period);
        await pickDate("#sessNewDate", "2026-11-23");
        await destination("#sessNewLesson", target);
        await page(() =>
          document
            .querySelector('[data-legacy-click="schedule-timetable:15"]')
            .click(),
        );
      } else if (route === "lesson") {
        await navigate(true);
        await pickDate('.session-create-form [name="date"]', "2026-11-23");
        await destination(
          '.session-create-form [name="period"]',
          String(period + 1),
        );
        await destination('[name="destinationLessonId"]', target);
        await page(() => {
          const form = document.querySelector(".session-create-form");
          form.requestSubmit(form.querySelector('button[type="submit"]'));
        });
      } else {
        await page(() => {
          closeModal();
          goSchools();
          document
            .querySelector('.today-agenda-action[data-period="2"]')
            .click();
        });
        await wait(
          () =>
            page(() => !!document.getElementById("supplementalSessionLesson")),
          "Multi-bell Today destination selector did not open",
        );
        await destination("#supplementalSessionLesson", target);
        await page(() =>
          document
            .querySelector(
              '[data-workspace-action="supplemental-session-start"]',
            )
            .click(),
        );
      }
      await waitSession();
      await settle();
      const created = await current();
      sameDay.push(created);
      check(
        "MULTIBELL_" + route,
        "Independent destination from " + route,
        created?.lessonId === target &&
          created.source === ids.source &&
          created.date === "2026-11-23" &&
          created.period === period,
        created,
      );
      const studentId = await page((period) => {
        const session = getSessionById(currentSessionId),
          studentId = session.roster[0].id,
          kind = period === 1 ? "absent" : "present";
        document
          .querySelector('.att-btns[data-sid="' + studentId + '"] .' + kind)
          .click();
        return studentId;
      }, period);
      await settle();
      await page(
        ({ studentId, period }) => {
          showSessionPanel("activity");
          const form = document.querySelector("#modalBody .session-entry-form");
          form.elements.studentId.value = studentId;
          form.elements.type.value = "classGrade";
          form.elements.type.dispatchEvent(
            new Event("change", { bubbles: true }),
          );
          form.elements.value.value = String([17.25, 12.5, 19][period]);
          form.elements.note.value = "Supplemental route " + period;
          form.requestSubmit(
            form.querySelector(
              'button[type="submit"]:not([data-session-next])',
            ),
          );
        },
        { studentId, period },
      );
      await wait(
        () => page(() => getSessionById(currentSessionId).scores.length === 1),
        "Supplemental session score was not saved",
      );
      await settle();
    }
    const attribution = await page(async () => {
      closeModal();
      const ids = window.__reportSurfaceIds,
        snapshot = await EduV24.prepareReportSnapshot({ annual: true }),
        model = EduReportModel.build(
          snapshot.data,
          {
            mode: "annual",
            date: "2026-11-23",
            schoolId: ids.school,
            classId: ids.a,
            audience: "management",
          },
          { generatedAt: new Date().toISOString() },
        );
      return {
        sessions: snapshot.data.sessions
          .filter((s) => s.date === "2026-11-23")
          .sort((a, b) => a.period - b.period)
          .map((s) => ({
            id: s.id,
            lessonId: s.lessonId,
            period: s.period,
            attendance: s.attendance[s.roster[0].id],
            scores: s.scores.map((score) => score.value),
          })),
        reports: model.sessions
          .filter((s) => s.date === "2026-11-23")
          .sort((a, b) => a.period - b.period)
          .map((s) => ({
            lessonId: s.lessonId,
            marks: s.marks.map((mark) => mark.value),
          })),
        total: model.sessions.length,
        sourceReported: model.sessions.some(
          (s) => s.lessonId === window.__supplementalBrowser.sourceId,
        ),
      };
    });
    check(
      "MULTIBELL_PERSISTED_REPORTS",
      "All routes persist attendance and grades only to their chosen actual lesson",
      attribution.total === 7 &&
        !attribution.sourceReported &&
        attribution.sessions.length === 3 &&
        attribution.reports.length === 3 &&
        attribution.sessions.every(
          (s, i) =>
            s.id === sameDay[i].id &&
            s.lessonId === sameDay[i].lessonId &&
            s.period === i &&
            s.attendance === (i === 1 ? "absent" : "present") &&
            JSON.stringify(s.scores) ===
              JSON.stringify([[17.25], [12.5], [19]][i]) &&
            attribution.reports[i].lessonId === s.lessonId &&
            JSON.stringify(attribution.reports[i].marks) ===
              JSON.stringify(s.scores),
        ),
      attribution,
    );
    for (const session of sameDay) {
      await page((period) => {
        closeModal();
        goSchools();
        document
          .querySelector('.today-agenda-action[data-period="' + period + '"]')
          .click();
      }, session.period);
      await waitSession();
      const reopened = await current();
      const noMigrationControls = await page(
        () =>
          !document.querySelector(
            '#modalBody .session-supplemental-plan, #modalBody [data-workspace-action^="supplemental-plan-"]',
          ),
      );
      check(
        "MULTIBELL_CONTINUE_" + session.period,
        "Today continues the same saved target from every origin",
        reopened.id === session.id &&
          reopened.lessonId === session.lessonId &&
          noMigrationControls &&
          (await page(() => db.sessions.length === 7)),
        reopened,
      );
    }

    // Simulate a record saved before the slot was assigned to a supplemental
    // course. The stale Today row reproduces the reported conflict; a refreshed
    // row must expose the record's actual owner without rewriting that record.
    const previousRecord = await page(async () => {
      closeModal();
      todayISO = () => "2026-11-30";
      goSchools();
      const previous = structuredClone(
        db.sessions.find((s) => s.date === "2026-11-23" && s.period === 0),
      );
      previous.id = "supplemental-previous-record";
      previous.date = "2026-11-30";
      delete previous.scheduledLessonId;
      delete previous.scheduledLessonName;
      const currentEntry = structuredClone(db.masterSchedule["2-0-all"]);
      db.masterSchedule["2-0-all"].lessonId = previous.lessonId;
      db.sessions.push(previous);
      await EduV24.saveDB({
        action: "Synthetic previously occupied source bell",
      });
      db.masterSchedule["2-0-all"] = currentEntry;
      await EduV24.saveDB({
        action: "Synthetic timetable changed after session",
      });
      return JSON.stringify(previous);
    });
    await page(() =>
      document.querySelector('.today-agenda-action[data-period="0"]').click(),
    );
    await wait(
      () =>
        page(
          () =>
            !!document.querySelector(
              ".today-agenda-row .session-validation-alert",
            ),
        ),
      "The stale Today shortcut did not explain its occupied bell",
    );
    const conflict = await page(() => ({
      message: document.querySelector(
        ".today-agenda-row .session-validation-alert",
      ).textContent,
      previous: JSON.stringify(getSessionById("supplemental-previous-record")),
      count: db.sessions.length,
    }));
    check(
      "OCCUPIED_STALE_ROW",
      "Stale Today reports the recorded owner without creating or changing a session",
      conflict.message.includes("رایانه‌کار") &&
        conflict.message.includes("ثبت قبلی") &&
        conflict.previous === previousRecord &&
        conflict.count === 8,
      conflict,
    );
    const plannedEntry = await page(() => {
      const previous = structuredClone(db.masterSchedule["2-0-all"]);
      db.schools.push({
        id: "compact-plan-school",
        name: "هنرستان حافظ",
        classes: [
          {
            id: "compact-plan-class",
            name: "دوازدهم تصویرسازی",
            students: [],
            lessons: [
              {
                id: "compact-plan-source",
                name: "تئوری دروس مهارتی",
                usage: "supplemental",
              },
            ],
          },
        ],
      });
      db.masterSchedule["2-0-all"] = {
        schoolId: "compact-plan-school",
        classId: "compact-plan-class",
        lessonId: "compact-plan-source",
      };
      return previous;
    });
    try {
      for (const width of [320, 375, 768]) {
        await cdp("Emulation.setDeviceMetricsOverride", {
          width,
          height: 900,
          deviceScaleFactor: 1,
          mobile: width < 600,
        });
        await page(() => {
          closeModal();
          goSchools();
        });
        const compact = await page(() => {
          const row = document
              .querySelector('.today-agenda-action[data-period="0"]')
              .closest(".today-agenda-row"),
            details = row.querySelector(".today-agenda-plan-mobile"),
            desktop = row.querySelector(".today-agenda-plan-desktop");
          row.scrollIntoView({ block: "center" });
          return {
            mobileVisible: !!details.getClientRects().length,
            desktopVisible: !!desktop.getClientRects().length,
            height: details.getBoundingClientRect().height,
            open: details.open,
            short: details.querySelector("summary").textContent,
            full: details.querySelector("div").textContent,
            fits:
              document.documentElement.scrollWidth <= innerWidth + 1 &&
              row.scrollWidth <= row.clientWidth + 1,
          };
        });
        const screenshot = path.join(
            directory,
            "compact-today-plan-" + width + ".png",
          ),
          shot = await cdp("Page.captureScreenshot", {
            format: "png",
            captureBeyondViewport: false,
          });
        fs.writeFileSync(screenshot, Buffer.from(shot.data, "base64"));
        check(
          "COMPACT_TODAY_PLAN_" + width,
          "Different-class planned slot stays one line on mobile and retains full details",
          compact.fits &&
            !compact.open &&
            compact.short === "برنامه: تئوری دروس مهارتی" &&
            compact.full.includes("هنرستان حافظ") &&
            compact.full.includes("دوازدهم تصویرسازی") &&
            (width < 700
              ? compact.mobileVisible &&
                !compact.desktopVisible &&
                compact.height <= 28
              : !compact.mobileVisible && compact.desktopVisible),
          { ...compact, screenshot },
        );
        if (width < 700) {
          const expanded = await page(() => {
            const details = document.querySelector(".today-agenda-plan-mobile"),
              before = JSON.stringify(db.sessions);
            details.querySelector("summary").click();
            const result =
              details.open &&
              details.querySelector("div").getClientRects().length > 0 &&
              JSON.stringify(db.sessions) === before;
            details.querySelector("summary").click();
            return result && !details.open;
          });
          check(
            "COMPACT_TODAY_EXPAND_" + width,
            "Mobile planned school and class details expand on tap without changing session data",
            expanded,
          );
        }
      }
    } finally {
      await page((entry) => {
        db.masterSchedule["2-0-all"] = entry;
        db.schools = db.schools.filter(
          (school) => school.id !== "compact-plan-school",
        );
        goSchools();
      }, plannedEntry);
    }
    for (const width of [320, 768]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: width < 600,
      });
      await page(() => {
        closeModal();
        goSchools();
      });
      const occupiedRow = await page(() => {
        const button = document.querySelector(
            '.today-agenda-action[data-period="0"]',
          ),
          row = button.closest(".today-agenda-row"),
          box = row.getBoundingClientRect();
        return {
          label: row.textContent,
          id: button.dataset.session,
          fits:
            document.documentElement.scrollWidth <= innerWidth + 1 &&
            row.scrollWidth <= row.clientWidth + 1 &&
            box.right <= innerWidth + 1,
        };
      });
      check(
        "OCCUPIED_ROW_" + width,
        "Changed timetable exposes the previous recorded lesson at " +
          width +
          "px",
        occupiedRow.id === "supplemental-previous-record" &&
          occupiedRow.label.includes("رایانه‌کار") &&
          occupiedRow.label.includes("دروس مهارتی") &&
          occupiedRow.label.includes("ثبت قبلی") &&
          occupiedRow.fits,
        occupiedRow,
      );
      await page(() =>
        document.querySelector('.today-agenda-action[data-period="0"]').click(),
      );
      await waitSession();
      const continued = await page(() => ({
        id: currentSessionId,
        previous: JSON.stringify(
          getSessionById("supplemental-previous-record"),
        ),
        count: db.sessions.length,
      }));
      check(
        "OCCUPIED_CONTINUE_" + width,
        "Previous-session button opens the original record without reassignment or duplicate at " +
          width +
          "px",
        continued.id === "supplemental-previous-record" &&
          continued.previous === previousRecord &&
          continued.count === 8,
        continued,
      );
      for (const route of ["weekly", "lesson"]) {
        const openRoute =
            route === "weekly" ? () => weekly(0) : () => navigate(true),
          dateSelector =
            route === "weekly"
              ? "#sessNewDate"
              : '.session-create-form [name="date"]';
        await openRoute();
        const preview = await page((route) => {
          const root = document.querySelector(
              route === "weekly"
                ? "#modalBody .session-start-panel"
                : ".session-create-form",
            ),
            previous = root.querySelector(
              '[data-legacy-click="session-slot-open"]',
            ),
            box = previous?.closest(".session-slot-existing"),
            destination = root.querySelector(
              route === "weekly"
                ? "#sessNewLesson"
                : '[name="destinationLessonId"]',
            );
          box?.scrollIntoView({ block: "center" });
          return {
            id: previous?.dataset.session,
            emptyTarget: destination.value === "",
            targetHidden: destination.getClientRects().length === 0,
            startHidden:
              root.querySelector("[data-session-start]").hidden &&
              root.querySelector("[data-session-start]").getClientRects()
                .length === 0,
            label: box?.textContent,
            height: box?.getBoundingClientRect().height,
            fits:
              !!box &&
              box.scrollWidth <= box.clientWidth + 1 &&
              document.documentElement.scrollWidth <= innerWidth + 1,
          };
        }, route);
        const screenshot = path.join(
            directory,
            "occupied-" + route + "-" + width + ".png",
          ),
          capture = await cdp("Page.captureScreenshot", {
            format: "png",
            captureBeyondViewport: false,
          });
        fs.writeFileSync(screenshot, Buffer.from(capture.data, "base64"));
        check(
          "OCCUPIED_PREVIEW_" + route + "_" + width,
          "Occupied " +
            route +
            " offers the prior session without requiring a destination",
          preview.id === "supplemental-previous-record" &&
            preview.emptyTarget &&
            preview.targetHidden &&
            preview.startHidden &&
            preview.label.includes("رایانه‌کار") &&
            preview.fits &&
            preview.height <= 120,
          { ...preview, screenshot },
        );
        await page(
          (route) =>
            document
              .querySelector(
                (route === "weekly" ? "#modalBody" : ".session-create-form") +
                  ' [data-legacy-click="session-slot-open"]',
              )
              .click(),
          route,
        );
        await waitSession();
        check(
          "OCCUPIED_OPEN_" + route + "_" + width,
          "Previous-session action opens the original record from " + route,
          await page(
            () =>
              currentSessionId === "supplemental-previous-record" &&
              db.sessions.length === 8 &&
              getSessionById(currentSessionId).scores[0].value === 17.25,
          ),
        );
        await openRoute();
        await pickDate(dateSelector, "2026-12-07");
        const free = await page((route) => {
          const root = document.querySelector(
            route === "weekly"
              ? "#modalBody .session-start-panel"
              : ".session-create-form",
          );
          return (
            !root.querySelector("[data-session-start]").hidden &&
            root.querySelector("[data-session-slot-preview]").hidden
          );
        }, route);
        await pickDate(dateSelector, "2026-11-30");
        if (route === "lesson") {
          await destination('.session-create-form [name="period"]', "2");
          check(
            "OCCUPIED_FREE_BELL_" + width,
            "Changing to an unused bell restores the start action",
            await page(
              () =>
                !document.querySelector(
                  ".session-create-form [data-session-start]",
                ).hidden &&
                document.querySelector(
                  ".session-create-form [data-session-slot-preview]",
                ).hidden,
            ),
          );
          await destination('.session-create-form [name="period"]', "1");
        }
        check(
          "OCCUPIED_DATE_CHANGE_" + route + "_" + width,
          "Changing date refreshes occupied/free actions in " + route,
          free &&
            (await page(
              (route) =>
                document.querySelector(
                  (route === "weekly" ? "#modalBody" : ".session-create-form") +
                    " [data-session-start]",
                ).hidden,
              route,
            )),
        );
      }
    }

    for (const width of [320, 375, 768])
      for (const theme of ["light", "dark"]) {
        await cdp("Emulation.setDeviceMetricsOverride", {
          width,
          height: 900,
          deviceScaleFactor: 1,
          mobile: width < 600,
        });
        await page((theme) => {
          document.documentElement.dataset.theme = theme;
        }, theme);
        await weekly();
        await destination("#sessNewLesson", ids.a + "_lesson");
        await evaluate("(" + settleThemePaint.toString() + ")()");
        const metrics = await page(() => {
          const root = document.querySelector(
              "#modalBody .session-start-panel",
            ),
            box = root.getBoundingClientRect();
          const controls = [
            ...root.querySelectorAll("select,input,button"),
          ].filter(
            (el) =>
              el.getClientRects().length &&
              getComputedStyle(el).display !== "none",
          );
          return {
            viewport: innerWidth,
            documentFits:
              document.documentElement.scrollWidth <= innerWidth + 1,
            rootFits:
              box.left >= 0 &&
              box.right <= innerWidth &&
              root.scrollWidth <= root.clientWidth + 1,
            controlsFit: controls.every((el) => {
              const b = el.getBoundingClientRect();
              return (
                b.left >= box.left - 1 &&
                b.right <= box.right + 1 &&
                b.width > 0
              );
            }),
            day: root.dataset.sessionDay,
          };
        });
        const screenshot = path.join(
            directory,
            "source-" + width + "-" + theme + ".png",
          ),
          image = await cdp("Page.captureScreenshot", {
            format: "png",
            captureBeyondViewport: false,
          });
        fs.writeFileSync(screenshot, Buffer.from(image.data, "base64"));
        check(
          "LAYOUT_" + width + "_" + theme,
          "Source form fits " + width + "px in " + theme,
          metrics.documentFits &&
            metrics.rootFits &&
            metrics.controlsFit &&
            metrics.day === "2",
          { ...metrics, screenshot },
        );
      }
  } catch (error) {
    check(
      "BROWSER_ERROR",
      "Supplemental course browser workflow completed",
      false,
      { error: error.stack || error.message, directory },
    );
  } finally {
    await page(() => {
      if (window.__supplementalBrowser) {
        todayISO = window.__supplementalBrowser.originalToday;
        document.documentElement.dataset.theme =
          window.__supplementalBrowser.originalTheme;
      }
      closeModal();
    }).catch(() => {});
    await cdp("Emulation.setDeviceMetricsOverride", {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });
    if (configured) await evaluate("globalThis.__reportSurfaceCleanup?.()");
  }
}
module.exports = run;
if (require.main === module)
  require("./data-integrity.cjs")
    .main({ stage: "supplemental-course", runExtra: run })
    .catch((error) => {
      console.error(error.stack || error.message);
      process.exitCode = 2;
    });
