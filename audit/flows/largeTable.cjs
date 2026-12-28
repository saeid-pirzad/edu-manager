"use strict";

// One sample per CDP evaluation: three 1,000-row samples must not share the
// runner's 25-second protocol deadline. Aggregation lives in large-table-browser.
module.exports = async function largeTable(size, sample) {
  if (!Number.isInteger(size) || size < 1 || !Number.isInteger(sample))
    throw Error("A positive table size and integer sample are required");
  const settlePaint = async (target) => {
    let revision = 0;
    const observer = new MutationObserver(() => revision++);
    observer.observe(target, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    try {
      // Include showModal's timer and queued observer/rAF enhancements. At least
      // four frames plus two quiet frames avoids timing only HTML insertion.
      await new Promise((resolve) => setTimeout(resolve, 0));
      let previous = revision,
        quiet = 0;
      for (let frame = 1; frame <= 30; frame++) {
        await new Promise(requestAnimationFrame);
        quiet = revision === previous ? quiet + 1 : 0;
        previous = revision;
        if (frame >= 4 && quiet >= 2) return true;
      }
      return false;
    } finally {
      observer.disconnect();
    }
  };
  const modal = document.getElementById("modal"),
    body = document.getElementById("modalBody");
  closeModal();
  goSchools();
  await EduV24.test.settle();
  await document.fonts.ready;
  const settledBefore = await settlePaint(document.body);
  if (!modal.classList.contains("hidden"))
    throw Error(
      "The previous modal did not close before the performance sample",
    );
  const saved = JSON.stringify(db),
    original = db.schools[0]?.classes[0],
    base = original?.lessons.find(
      (item) => item.gradingPolicy?.method === "modular",
    );
  if (!base?.poudmans?.length)
    throw Error("The isolated modular grade fixture is missing");
  const marker = "grade-performance-" + size + "-" + sample,
    title = "Synthetic grade rendering: " + marker,
    classroom = {
      ...original,
      students: Array.from({ length: size }, (_, index) => ({
        id: marker + "_" + index,
        name: "هنرجوی آزمایشی " + index,
        code: String(index),
      })),
    },
    lesson = { ...base, poudmans: [base.poudmans[0]] };
  let observed;
  try {
    const htmlStart = performance.now();
    const html = EduV24.course.table(classroom, lesson, null, true);
    const htmlMs = performance.now() - htmlStart;
    const markedHTML = html.replace(
      "<div ",
      '<div data-performance-sample="' + marker + '" ',
    );
    const mountStart = performance.now();
    const opened = showModal(title, markedHTML);
    const settledMount = await settlePaint(modal);
    const mountAndEnhanceMs = performance.now() - mountStart;
    const root = body.querySelector("[data-performance-sample]"),
      inputs = [...body.querySelectorAll('input[data-grade="1"]')],
      counts = new Map();
    for (const input of inputs)
      counts.set(
        input.dataset.student,
        (counts.get(input.dataset.student) || 0) + 1,
      );
    observed = {
      students: size,
      sample,
      htmlMs,
      mountAndEnhanceMs,
      gradeInputs: inputs.length,
      opened: opened === true,
      visible:
        !modal.classList.contains("hidden") &&
        modal.getAttribute("aria-hidden") === "false" &&
        modal.getClientRects().length > 0 &&
        !!root?.getClientRects().length &&
        getComputedStyle(modal).visibility !== "hidden",
      titleMatches: document.getElementById("modalTitle").textContent === title,
      markerMatches: root?.dataset.performanceSample === marker,
      studentIdentitiesMatch:
        counts.size === size &&
        classroom.students.every((student) => counts.get(student.id) === 2),
      settledBefore,
      settledMount,
      dataUnchanged: JSON.stringify(db) === saved,
    };
    return observed;
  } finally {
    closeModal();
    await EduV24.test.settle();
    const settledAfter = await settlePaint(document.body);
    if (observed) {
      observed.settledAfter = settledAfter;
      observed.closedAfter = modal.classList.contains("hidden");
      observed.dataUnchanged =
        observed.dataUnchanged && JSON.stringify(db) === saved;
    }
  }
};
