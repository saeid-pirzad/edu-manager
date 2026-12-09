"use strict";

// Genuine two-window regression. Only data-integrity's temporary browser
// profile is used, and clipboard delivery is replaced with an in-page spy.
async function reportCopyFlow() {
  const cases = [],
    check = (id, name, pass, observed = {}) =>
      cases.push({ id, name, pass: !!pass, observed }),
    ids = {
      school: "copy_guard_school",
      classroom: "copy_guard_class",
      lesson: "copy_guard_lesson",
      module: "copy_guard_module",
      unit: "copy_guard_unit",
      student: "copy_guard_student",
      session: "copy_guard_session",
    },
    wait = async (predicate, message) => {
      for (let attempt = 0; attempt < 200; attempt++) {
        if (predicate()) return;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      throw Error(message || "Report-copy browser regression timed out");
    },
    dailyButton = () => document.querySelector("[data-deputy-copy]"),
    copy = async (button) => {
      if (!button || button.disabled)
        throw Error("The actual report copy button is missing or disabled");
      const previous = window.__eduCopyGuardResults.length;
      button.click();
      await wait(
        () => window.__eduCopyGuardResults.length > previous,
        "The report copy handler did not settle",
      );
      return window.__eduCopyGuardResults.at(-1);
    };
  try {
    closeModal();
    await EduV24.test.settle();
    const snapshot = await EduV24.snapshotInstallation(),
      occupiedYears = new Set(
        snapshot.stores.catalog.map((period) => period.year),
      );
    let firstYear = 1493;
    while (occupiedYears.has(firstYear + "-" + (firstYear + 1))) firstYear++;
    const year = firstYear + "-" + (firstYear + 1);
    await EduV24.openAcademicYear();
    document.getElementById("academicYearValue").value = year;
    document.getElementById("academicYearCreate").requestSubmit();
    await wait(
      () =>
        EduV24.getReportContext().year === year &&
        EduV24.getReportContext().ready,
    );
    const pupils = [
      { id: ids.student, name: "COPY_GUARD_STUDENT", code: "001" },
      {
        id: ids.student + "_present",
        name: "COPY_GUARD_PRESENT_PRIVATE",
        code: "002",
      },
      { id: ids.student + "_late", name: "COPY_GUARD_LATE", code: "003" },
      {
        id: ids.student + "_leave",
        name: "COPY_GUARD_LEAVE <em>ESCAPE</em>",
        code: "004",
      },
      { id: ids.student + "_unknown", name: "COPY_GUARD_UNKNOWN", code: "005" },
    ];
    db = EduV24.normalizeDB({
      ...defaultDB(),
      settings: {
        ...db.settings,
        password: "",
        academicYear: year,
      },
      schools: [
        {
          id: ids.school,
          name: "COPY_GUARD_SCHOOL",
          classes: [
            {
              id: ids.classroom,
              name: "COPY_GUARD_CLASS",
              students: pupils.map((student) => ({ ...student })),
              archivedStudents: [],
              lessons: [
                {
                  id: ids.lesson,
                  name: "COPY_GUARD_LESSON",
                  teacher: "COPY_GUARD_TEACHER",
                  gradeMode: "standard",
                  weightMostamar: 40,
                  weightPayani: 60,
                  kardaneshScores: {},
                  poudmans: [
                    {
                      id: ids.module,
                      name: "COPY_GUARD_MODULE",
                      units: [
                        {
                          id: ids.unit,
                          name: "COPY_GUARD_UNIT",
                          unitScores: {},
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
      sessions: [
        {
          id: ids.session,
          schoolId: ids.school,
          classId: ids.classroom,
          lessonId: ids.lesson,
          date: EduAcademicYear.range(year).start,
          period: 0,
          poudmanId: ids.module,
          unitId: ids.unit,
          roster: pupils.map((student) => ({ ...student })),
          attendance: {
            [ids.student]: "absent",
            [ids.student + "_present"]: "present",
            [ids.student + "_late"]: "late:10",
            [ids.student + "_leave"]: "leave",
          },
          scores: [
            {
              studentId: ids.student,
              type: "classGrade",
              value: 18,
              note: "COPY_GUARD_ACTIVITY",
            },
          ],
        },
      ],
      masterSchedule: {},
      migrationWarnings: [],
    });
    db.sessions.push({
      ...structuredClone(db.sessions[0]),
      id: ids.session + "_second_bell",
      period: 1,
      scores: [],
    });
    db.sessions.push({
      ...structuredClone(db.sessions[0]),
      id: ids.session + "_other_date",
      date: EduPeriodicReports.addDays(db.sessions[0].date, 1),
      scores: [],
    });
    const scheduledDays = db.sessions.map((session) =>
      getDayIdxFromDate(session.date),
    );
    db.activeDays = [
      ...new Set([...(db.activeDays || [0, 1, 2, 3, 4, 5]), ...scheduledDays]),
    ];
    for (const session of db.sessions)
      db.masterSchedule[
        getDayIdxFromDate(session.date) + "-" + session.period + "-all"
      ] = {
        schoolId: ids.school,
        classId: ids.classroom,
        lessonId: ids.lesson,
      };
    await saveDB({ action: "Synthetic two-window report-copy fixture" });
    window.__eduCopyGuardCalls = [];
    window.__eduCopyGuardResults = [];
    const originalOutput = EduPeriodicReports.output;
    EduPeriodicReports.output = (...args) =>
      Promise.resolve(originalOutput(...args)).then((result) => {
        window.__eduCopyGuardResults.push(result);
        return result;
      });
    copyToClipboard = (text, button, html) => {
      window.__eduCopyGuardCalls.push({
        text,
        html: html || "",
        route: button?.getAttribute("data-legacy-click"),
      });
    };

    openSessionModal(getSessionById(ids.session));
    const sessionHasUnsavedChanges = hasRecordEditorChanges();
    check(
      "COPY_GUARD01",
      "the session viewer retains its header close action without a footer or per-bell deputy copy control",
      !document.querySelector(
        '#modal [data-legacy-click="sessions-dialog:13"]',
      ) &&
        !document.querySelector("#modal .session-workspace-footer") &&
        !!document.querySelector("#modal .modal-header #modalClose") &&
        !sessionHasUnsavedChanges,
    );
    if (sessionHasUnsavedChanges)
      throw Error("The untouched session viewer fixture has unsaved changes");
    document.getElementById("modalClose").click();
    check(
      "COPY_GUARD01_CLOSE",
      "the session viewer can still be closed from its header",
      document.getElementById("modal").classList.contains("hidden"),
    );
    goReports();
    state.reportTab = "daily";
    EduPeriodicReports.selectScope(ids.school);
    Object.assign(EduPeriodicReports.filters, {
      mode: "daily",
      date: db.sessions[0].date,
      detailLevel: "summary",
    });
    render();
    const beforePrepare = window.__eduCopyGuardCalls.length,
      unprepared = await EduPeriodicReports.output("deputy");
    check(
      "COPY_GUARD02",
      "daily deputy copying waits for an explicitly prepared report",
      dailyButton()?.disabled &&
        unprepared === false &&
        window.__eduCopyGuardCalls.length === beforePrepare,
      { unprepared },
    );
    document
      .querySelector('[data-legacy-click="reports-periodic-render:9"]')
      .click();
    await wait(
      () => EduPeriodicReports.getLast() && !dailyButton()?.disabled,
      "The actual daily report did not prepare",
    );
    const before = window.__eduCopyGuardCalls.length,
      result = await copy(dailyButton()),
      delivery = window.__eduCopyGuardCalls.at(-1);
    check(
      "COPY_GUARD03",
      "the actual daily deputy button delivers all bells on the selected date",
      result === true &&
        window.__eduCopyGuardCalls.length === before + 1 &&
        delivery.text.includes("COPY_GUARD_STUDENT") &&
        delivery.text.includes("COPY_GUARD_LESSON") &&
        delivery.text.includes("زنگ ۱") &&
        delivery.text.includes("زنگ ۲") &&
        (delivery.text.match(/تاریخ:/g) || []).length === 2,
      { route: delivery?.route, result },
    );

    const dailyDelivery = window.__eduCopyGuardCalls.at(-1),
      deputyText = dailyDelivery?.text || "",
      deputyHTML = dailyDelivery?.html || "",
      rich = document.createElement("div");
    rich.innerHTML = deputyHTML;
    check(
      "COPY_FORMAT01",
      "the daily button delivers deputy attendance without present names or academic activities",
      deputyText.startsWith("📋 گزارش کلی برای معاون\n") &&
        deputyText.includes("مدرسه: COPY_GUARD_SCHOOL") &&
        deputyText.includes("سال تحصیلی: " + year) &&
        deputyText.includes("سال تحصیلی: " + year) &&
        deputyText.includes("🟢 حاضر: ۲ نفر") &&
        deputyText.includes("🔴 غایب (۱): COPY_GUARD_STUDENT") &&
        deputyText.includes("🟠 تأخیر (۱): COPY_GUARD_LATE (۱۰ دقیقه)") &&
        deputyText.includes("🟣 مرخصی (۱): COPY_GUARD_LEAVE <em>ESCAPE</em>") &&
        deputyText.includes("⚪ تعیین‌نشده (۱): COPY_GUARD_UNKNOWN") &&
        deputyText.includes("تعیین‌نشده به معنی غیبت نیست") &&
        !deputyText.includes("COPY_GUARD_PRESENT_PRIVATE") &&
        !deputyText.includes("COPY_GUARD_ACTIVITY") &&
        !deputyText.includes("نمره کلاسی") &&
        (deputyText.match(/تاریخ:/g) || []).length === 2,
      { route: dailyDelivery?.route, text: deputyText },
    );
    const boldLabels = [...rich.querySelectorAll("strong")].map(
      (node) => node.textContent,
    );
    check(
      "COPY_FORMAT02",
      "the daily button supplies rich RTL attendance labels and escapes names for the clipboard",
      !!rich.querySelector('div[dir="rtl"]') &&
        ["حاضر", "غایب", "تأخیر", "مرخصی", "تعیین‌نشده"].every((label) =>
          boldLabels.includes(label),
        ) &&
        deputyHTML.includes("&lt;em&gt;ESCAPE&lt;/em&gt;") &&
        !rich.querySelector("em") &&
        !deputyHTML.includes("COPY_GUARD_ACTIVITY") &&
        rich.textContent === deputyText.replace(/\n/g, ""),
      { hasHTML: !!deputyHTML, boldLabels },
    );
    const reportFilters = { ...EduPeriodicReports.filters };
    try {
      Object.assign(EduPeriodicReports.filters, {
        mode: "annual",
        schoolId: "UNRELATED_SCHOOL",
        classId: "UNRELATED_CLASS",
        studentId: "UNRELATED_STUDENT",
        audience: "parent",
        date: "2027-01-01",
      });
      const selectedFilters = JSON.stringify(EduPeriodicReports.filters),
        before = window.__eduCopyGuardCalls.length,
        result = await EduPeriodicReports.output("deputy");
      check(
        "COPY_FORMAT03",
        "daily deputy copying rejects an old prepared report after scope changes",
        result === false &&
          window.__eduCopyGuardCalls.length === before &&
          JSON.stringify(EduPeriodicReports.filters) === selectedFilters &&
          dailyButton()?.disabled,
        { result },
      );
    } finally {
      Object.assign(EduPeriodicReports.filters, reportFilters);
    }
    render();
    if (!(await EduPeriodicReports.generate()))
      throw Error(
        "The daily report could not be prepared for peer invalidation",
      );
    // Keep only synthetic fixture helpers for the second phase. The Node
    // wrapper creates a genuine peer target without depending on popup policy.
    window.__eduCopyGuard = {
      ids,
      wait,
      dailyButton,
      copy,
      periodId: EduV24.getReportContext().id,
      beforeRevision: EduV24.getReportContext().revision,
    };
  } catch (error) {
    check(
      "COPY_GUARD99",
      "report-copy fixture and allowed copies completed",
      false,
      {
        error: error.stack || error.message,
      },
    );
  }
  return cases;
}

async function staleReportCopyFlow(peer) {
  const cases = [],
    check = (id, name, pass, observed = {}) =>
      cases.push({ id, name, pass: !!pass, observed }),
    { ids, wait, dailyButton, periodId, beforeRevision } =
      window.__eduCopyGuard;
  try {
    await wait(
      () => EduV24.getReportContext().blocked,
      "The primary window did not receive the real revision broadcast",
    );
    check(
      "COPY_GUARD04",
      "a genuine peer save changes absent to present and invalidates the primary revision",
      peer.attendance === "present" &&
        peer.periodId === periodId &&
        peer.revision > beforeRevision &&
        getSessionById(ids.session).attendance[ids.student] === "absent" &&
        EduV24.getReportContext().blocked,
      {
        originalRevision: beforeRevision,
        peerRevision: peer.revision,
        primaryBlocked: EduV24.getReportContext().blocked,
      },
    );
    const before = window.__eduCopyGuardCalls.length,
      button = dailyButton();
    button?.click();
    await new Promise((resolve) => setTimeout(resolve, 50));
    const result = await EduPeriodicReports.output("deputy");
    check(
      "COPY_GUARD05",
      "a real peer attendance save disables daily deputy copying and rejects stale delivery",
      button?.disabled &&
        result === false &&
        window.__eduCopyGuardCalls.length === before,
      { result, delivered: window.__eduCopyGuardCalls.length - before },
    );
  } catch (error) {
    check("COPY_GUARD99", "two-window report-copy flow completed", false, {
      error: error.stack || error.message,
    });
  }
  return cases;
}

async function connectPeer(cdp, ws, url) {
  const target = await cdp("Target.createTarget", { url, newWindow: true }),
    port = new URL(ws.url).port;
  let page;
  for (let attempt = 0; attempt < 100; attempt++) {
    const targets = await (
      await fetch("http://127.0.0.1:" + port + "/json")
    ).json();
    page = targets.find((candidate) => candidate.id === target.targetId);
    if (page) break;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  if (!page) {
    await cdp("Target.closeTarget", { targetId: target.targetId });
    throw Error("The peer debugging target did not become available");
  }
  const socket = new WebSocket(page.webSocketDebuggerUrl),
    pending = new Map();
  try {
    await new Promise((resolve, reject) => {
      socket.onopen = resolve;
      socket.onerror = reject;
    });
  } catch (error) {
    socket.close();
    await cdp("Target.closeTarget", { targetId: target.targetId });
    throw error;
  }
  let sequence = 0;
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data),
      request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    clearTimeout(request.timer);
    message.error
      ? request.reject(Error(JSON.stringify(message.error)))
      : request.resolve(message.result);
  };
  const call = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++sequence,
        timer = setTimeout(() => {
          pending.delete(id);
          reject(Error("Peer browser timeout: " + method));
        }, 25000);
      timer.unref();
      pending.set(id, { resolve, reject, timer });
      socket.send(JSON.stringify({ id, method, params }));
    });
  return {
    async evaluate(expression) {
      const result = await call("Runtime.evaluate", {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      if (result.exceptionDetails)
        throw Error(JSON.stringify(result.exceptionDetails));
      return result.result.value;
    },
    async close() {
      socket.close();
      for (const request of pending.values()) {
        clearTimeout(request.timer);
        request.reject(Error("Peer browser closed"));
      }
      pending.clear();
      await cdp("Target.closeTarget", { targetId: target.targetId });
    },
  };
}

async function run({ cdp, evaluate, cases, delay, ws }) {
  const reloadReady = require("./browser-ready.cjs"),
    environment = { cdp, evaluate, delay };
  await reloadReady(environment);
  const original = await evaluate("EduV24.snapshotInstallation()");
  let peer;
  try {
    const prepared = await evaluate("(" + reportCopyFlow.toString() + ")()");
    cases.push(...prepared);
    if (prepared.some((result) => !result.pass)) return;
    const fixture = await evaluate(
      "({url:location.href,periodId:window.__eduCopyGuard.periodId,sessionId:window.__eduCopyGuard.ids.session,studentId:window.__eduCopyGuard.ids.student})",
    );
    peer = await connectPeer(cdp, ws, fixture.url);
    let ready = false;
    for (let attempt = 0; attempt < 200; attempt++) {
      ready = await peer.evaluate(
        "!!globalThis.EduV24?.getReportContext?.().ready",
      );
      if (ready) break;
      await delay(25);
    }
    if (!ready) throw Error("The genuine peer window did not become ready");
    await require("./session-edit-test-helpers.cjs").installSessionEditTestHelper(
      (expression) => peer.evaluate(expression),
    );
    const changed = await peer.evaluate(
      "(async()=>{const expected=" +
        JSON.stringify(fixture) +
        ";if(EduV24.getReportContext().id!==expected.periodId)throw Error('Peer loaded a different academic term');openSessionModal(getSessionById(expected.sessionId));await globalThis.__unlockRecordedSessionForAudit(expected.sessionId);await setAllAttendance('present');return {periodId:EduV24.getReportContext().id,revision:EduV24.getReportContext().revision,attendance:getSessionById(expected.sessionId).attendance[expected.studentId]};})()",
    );
    cases.push(
      ...(await evaluate(
        "(" +
          staleReportCopyFlow.toString() +
          ")(" +
          JSON.stringify(changed) +
          ")",
      )),
    );
  } finally {
    // The stale primary cannot restore safely until its peer has closed and a
    // fresh execution context has loaded the actual committed revision.
    if (peer) await peer.close();
    await reloadReady(environment);
    await evaluate(
      "(async()=>{closeModal();EduV24.previewFullBackup(" +
        JSON.stringify(original) +
        ");document.getElementById('fullRestoreConfirmed').checked=true;await EduV24.restoreFullBackup();await EduV24.test.settle();})()",
    );
  }
}

module.exports = run;
if (require.main === module)
  require("./data-integrity.cjs")
    .main({ stage: "guarded-report-copy-two-windows", runExtra: run })
    .catch((error) => {
      console.error(error.stack || String(error));
      process.exitCode = 2;
    });
