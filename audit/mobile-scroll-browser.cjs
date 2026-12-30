"use strict";

// Diagnostic timing, not a physical-device benchmark. Uses synthetic records,
// an isolated Chromium profile and actual touch input (not synthetic DOM events).
function beginSample() {
  const body = document.getElementById("modalBody"),
    bounds = body.getBoundingClientRect(),
    buttons = [
      ...body.querySelectorAll(
        body.querySelector('[data-session-mode="edit"]')
          ? ".att-btns .present"
          : ".att-btns",
      ),
    ],
    button = buttons.find((node) => {
      const box = node.getBoundingClientRect();
      return box.top > bounds.top + 280 && box.bottom < bounds.bottom - 30;
    });
  if (!button)
    throw Error(
      "No visible attendance button: " +
        JSON.stringify({
          width: innerWidth,
          bounds: bounds.toJSON(),
          scroll: body.scrollTop,
          first: buttons[0]?.getBoundingClientRect().toJSON(),
          count: buttons.length,
          modal: document.getElementById("modal").className,
        }),
    );
  const box = button.getBoundingClientRect(),
    sample = {
      body,
      root: body.querySelector(".session-workspace"),
      app: document.querySelector("#app").firstElementChild,
      rows: [...body.querySelectorAll(".att-row")],
      data: JSON.stringify(db),
      frames: [],
      longTasks: [],
      mutations: 0,
      scrolls: 0,
      positions: [body.scrollTop],
    };
  sample.observer = new MutationObserver((records) => {
    sample.mutations += records.filter(
      (record) => record.type === "childList",
    ).length;
  });
  sample.observer.observe(document.body, { childList: true, subtree: true });
  sample.performanceObserver = new PerformanceObserver((list) => {
    sample.longTasks.push(...list.getEntries().map((entry) => entry.duration));
  });
  sample.performanceObserver.observe({ type: "longtask" });
  sample.scroll = () => {
    sample.scrolls++;
    sample.positions.push(body.scrollTop);
  };
  body.addEventListener("scroll", sample.scroll, { passive: true });
  let previous;
  sample.frame = (time) => {
    if (previous !== undefined) sample.frames.push(time - previous);
    previous = time;
    sample.frameId = requestAnimationFrame(sample.frame);
  };
  sample.frameId = requestAnimationFrame(sample.frame);
  globalThis.__mobileScrollSample = sample;
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

function finishSample() {
  const sample = globalThis.__mobileScrollSample;
  if (!sample) return null;
  cancelAnimationFrame(sample.frameId);
  sample.observer.disconnect();
  sample.performanceObserver.disconnect();
  sample.body.removeEventListener("scroll", sample.scroll);
  delete globalThis.__mobileScrollSample;
  const frames = sample.frames.slice().sort((a, b) => a - b),
    currentRows = [...sample.body.querySelectorAll(".att-row")];
  return {
    students: currentRows.length,
    mode: sample.root.dataset.sessionMode,
    scrollEvents: sample.scrolls,
    distance: Math.max(...sample.positions) - Math.min(...sample.positions),
    frameCount: frames.length,
    maxFrameMs: frames.at(-1) || 0,
    p95FrameMs: frames[Math.floor(frames.length * 0.95)] || 0,
    framesOver50Ms: frames.filter((value) => value > 50).length,
    longTasksMs: sample.longTasks,
    childMutations: sample.mutations,
    dataUnchanged: sample.data === JSON.stringify(db),
    rootRetained:
      sample.root === sample.body.querySelector(".session-workspace"),
    appRetained:
      sample.app === document.querySelector("#app").firstElementChild,
    rowsRetained:
      sample.rows.length === currentRows.length &&
      sample.rows.every((row, index) => row === currentRows[index]),
    modalFits: sample.body.scrollWidth <= sample.body.clientWidth + 1,
  };
}

async function run(env) {
  let touchActive = false;
  const { evaluate, cdp, delay, cases } = env,
    call = (fn, value) =>
      evaluate(
        "(" + fn.toString() + ")(" + JSON.stringify(value ?? null) + ")",
      );
  await require("./browser-ready.cjs")(env);
  await evaluate(
    "document.querySelector('#pwaWelcome[open] #pwaWelcomeLater')?.click()",
  );
  try {
    await call(require("./session-local-render-browser.cjs").setup);
    await cdp("Performance.enable");
    await cdp("Emulation.setTouchEmulationEnabled", {
      enabled: true,
      maxTouchPoints: 1,
    });
    for (const scenario of [
      { width: 320, students: 40, editing: false },
      { width: 390, students: 40, editing: true },
      { width: 390, students: 250, editing: true },
      { width: 768, students: 40, editing: false },
    ]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width: scenario.width,
        height: 844,
        deviceScaleFactor: 1,
        mobile: true,
      });
      await call(async ({ students, editing }) => {
        closeModal();
        const session = getSessionById(
            globalThis.__sessionLocalAudit.ids.session,
          ),
          classroom = getClassObj(session.schoolId, session.classId);
        session.roster = classroom.students.slice(0, students);
        openSessionModal(session);
        if (editing)
          await globalThis.__unlockRecordedSessionForAudit(session.id);
        document.getElementById("modalBody").scrollTop = 300;
      }, scenario);
      await delay(400);
      await call(({ students }) => {
        const body = document.getElementById("modalBody"),
          rows = body.querySelectorAll(".att-btns"),
          button = rows[students > 100 ? Math.floor(students / 2) : 0];
        body.scrollTop +=
          button.getBoundingClientRect().top -
          body.getBoundingClientRect().top -
          body.clientHeight * 0.65;
      }, scenario);
      await delay(100);
      await cdp("Emulation.setCPUThrottlingRate", { rate: 4 });
      const point = await call(beginSample),
        before = await cdp("Performance.getMetrics");
      // Starting on an enabled/disabled attendance button must still pan and
      // must never turn a swipe into an accidental attendance registration.
      for (const direction of [-1, -1, 1]) {
        const startY = direction < 0 ? point.y : point.y - 240;
        await cdp("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: [{ x: point.x, y: startY }],
        });
        touchActive = true;
        for (let step = 1; step <= 15; step++) {
          await cdp("Input.dispatchTouchEvent", {
            type: "touchMove",
            touchPoints: [{ x: point.x, y: startY + direction * step * 16 }],
          });
          await delay(16);
        }
        await cdp("Input.dispatchTouchEvent", {
          type: "touchEnd",
          touchPoints: [],
        });
        touchActive = false;
        await delay(180);
      }
      const after = await cdp("Performance.getMetrics"),
        observed = { ...scenario, ...(await call(finishSample)) },
        previous = new Map(
          before.metrics.map((entry) => [entry.name, entry.value]),
        );
      observed.metrics = Object.fromEntries(
        after.metrics
          .filter((entry) =>
            /^(LayoutCount|RecalcStyleCount|LayoutDuration|RecalcStyleDuration|ScriptDuration|TaskDuration)$/.test(
              entry.name,
            ),
          )
          .map((entry) => [entry.name, entry.value - previous.get(entry.name)]),
      );
      cases.push({
        id: "MOBILE_SCROLL_" + scenario.width + "_" + scenario.students,
        name:
          "Touch scrolling preserves attendance, rows and the page in " +
          (scenario.editing ? "edit" : "read-only") +
          " mode",
        pass:
          observed.students === scenario.students &&
          observed.mode === (scenario.editing ? "edit" : "view") &&
          observed.scrollEvents > 5 &&
          observed.distance > 200 &&
          observed.frameCount > 10 &&
          observed.dataUnchanged &&
          observed.rootRetained &&
          observed.appRetained &&
          observed.rowsRetained &&
          observed.modalFits &&
          observed.childMutations === 0,
        observed,
      });
      await cdp("Emulation.setCPUThrottlingRate", { rate: 1 });
    }
  } finally {
    if (touchActive)
      await cdp("Input.dispatchTouchEvent", {
        type: "touchCancel",
        touchPoints: [],
      });
    await cdp("Emulation.setCPUThrottlingRate", { rate: 1 });
    await call(finishSample);
    await evaluate(
      "(async()=>{const audit=globalThis.__sessionLocalAudit;if(audit)await audit.restore(audit.original);delete globalThis.__sessionLocalAudit;})()",
    );
  }
}

module.exports = { run };
if (require.main === module)
  require("./data-integrity.cjs")
    .main({
      stage: "mobile-scroll-diagnostics",
      runBaseline: false,
      runExtra: run,
    })
    .catch((error) => {
      console.error(error.stack || String(error));
      process.exitCode = 2;
    });
