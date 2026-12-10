"use strict";

// Only the shared harness's disposable browser receives these synthetic banks.
// PDFs are made from the exact document captured at the real UI print boundary.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { rasterizePdf } = require("./pdf-raster.cjs");

function fixture() {
  const bank = {
    format: "classyar-question-bank",
    version: 1,
    revision: 0,
    courses: [
      { id: "library-ch", title: "درس آزمایشی فصل‌ها", structure: "chapter" },
      { id: "library-mo", title: "درس آزمایشی پودمان‌ها", structure: "module" },
      { id: "library-empty", title: "درس خالی آزمایشی", structure: "chapter" },
    ],
    units: [],
    questions: [],
    exams: [],
  };
  for (const [prefix, noun] of [
    ["ch", "فصل"],
    ["mo", "پودمان"],
  ]) {
    // Store B before A, and interleave questions: grouping must follow units.
    for (const suffix of ["b", "empty", "a"])
      bank.units.push({
        id: `library-${prefix}-${suffix}`,
        courseId: `library-${prefix}`,
        title: `${noun} ${suffix === "a" ? "نخست" : suffix === "b" ? "دوم" : "خالی"}`,
      });
  }
  for (let index = 0; index < 18; index++) {
    for (const prefix of ["ch", "mo"]) {
      const id = `LIB-${prefix.toUpperCase()}-${String(index + 1).padStart(2, "0")}`;
      const type = ["boolean", "mcq", "blank", "essay"][index % 4];
      const text =
        index === 3
          ? `خروجی این کد چیست؟ ${id}\nconst message = "سلام";\n  console.log(message);\nconsole.log("Hello"); // نمایش نتیجه`
          : index % 2 === 0
            ? `روش بررسی اتصال شبکه را توضیح دهید. ${id}`
            : `${id} Explain how you would verify the local network connection.`;
      bank.questions.push({
        id,
        unitId: `library-${prefix}-${index < 12 ? "a" : "b"}`,
        type,
        text,
        score: 125,
        answer:
          type === "boolean"
            ? index === 4
            : type === "mcq"
              ? 0
              : type === "blank"
                ? "0"
                : `ANSWER-${id}\nif (ready) {\n  console.log("سلام  دنیا");\n}`,
        explanation: `EXPLANATION-${id}\nدلیل پاسخ و نتیجهٔ مشاهده‌شده را ثبت کنید.`,
        ...(type === "mcq"
          ? {
              options: [
                '<main data-name="a  b">',
                "گزینهٔ دوم",
                "0",
                "<aside>",
              ],
            }
          : {}),
      });
    }
  }
  for (const prefix of ["ch", "mo"]) {
    // Exercise both adaptive option columns and a correct answer after A.
    const longOptions = bank.questions.find(
      (q) => q.id === `LIB-${prefix.toUpperCase()}-06`,
    );
    longOptions.options = [
      "Verify the cable, local IP address, subnet mask and default gateway, then record the result of each network check. ".repeat(
        3,
      ),
      "تنظیمات نشانی و دروازه را بررسی کنید.\nنتیجهٔ آزمون سرویس مقصد را نیز ثبت کنید.",
      "Check the destination service and compare the observed response with the expected result before changing any connection settings. ".repeat(
        3,
      ),
      "0",
    ];
    longOptions.answer = 2;
    const long = bank.questions.find(
      (q) => q.id === `LIB-${prefix.toUpperCase()}-12`,
    );
    long.text +=
      "\n" +
      "برای هر گام، تنظیمات نشانی و دروازه را ثبت کنید و نتیجهٔ قابل مشاهده بنویسید. ".repeat(
        90,
      ) +
      `\nLONG-END-${prefix}`;
    long.answer +=
      "\n" +
      "پاسخ کامل شامل بررسی کابل، نشانی و دروازه و آزمون سرویس مقصد است. ".repeat(
        24,
      ) +
      `\nANSWER-END-${prefix}`;
  }
  bank.exams.push({
    id: "library-archived-exam",
    title: "آزمون آرشیوی آزمایشی",
    courseTitle: "درس آرشیوی",
    school: "",
    teacher: "",
    date: "2026-12-10",
    duration: 60,
    questions: [{ ...bank.questions[0], unitTitle: "بخش آرشیوی" }],
  });
  return bank;
}

function installBrowserHelpers() {
  const select = (selector, value) => {
    const control = document.querySelector(selector);
    if (!control) throw Error("Missing scope selector: " + selector);
    control.value = value;
    control.dispatchEvent(new Event("input", { bubbles: true }));
    control.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const button = (scope) =>
    document.querySelector(`[data-qb-library-export="${scope}"]`);
  const settle = () =>
    new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
  const text = (node) => {
    if (!node) return null;
    return [...node.querySelectorAll(":scope > .qb-bank-line")]
      .map((line) => {
        const copy = line.cloneNode(true);
        copy
          .querySelectorAll(".qb-bank-number,.qb-bank-option-key")
          .forEach((label) => label.remove());
        return copy.textContent;
      })
      .join("\n");
  };
  const state = () => ({
    course: button("course")?.disabled,
    unit: button("unit")?.disabled,
    labels: [
      button("course")?.textContent.trim(),
      button("unit")?.textContent.trim(),
    ],
  });
  globalThis.__qbLibraryAudit = {
    select,
    button,
    settle,
    state,
    async capture(scope, failPrint = false) {
      const control = button(scope);
      if (!control || control.disabled)
        throw Error("Export control unavailable: " + scope);
      let capture = null;
      const observer = new MutationObserver(() => {
        const frame = document.querySelector(".qb-bank-print-frame");
        if (!frame || frame.dataset.auditIntercepted) return;
        frame.dataset.auditIntercepted = "true";
        // Parent print CSS excludes its print iframes. Native child printing
        // lays out the child document independently, so keep this hidden,
        // offscreen frame measurable while CDP emulates print on the parent.
        // The child's styles and geometry checks remain unchanged.
        frame.style.setProperty("display", "block", "important");
        frame.contentWindow.print = () => {
          if (failPrint) throw Error("Synthetic library print failure");
          const doc = frame.contentDocument,
            view = frame.contentWindow;
          const sheet = doc.querySelector(".qb-bank-sheet");
          const bounds = (node) => {
            if (!node) return null;
            const box = node.getBoundingClientRect();
            return {
              left: box.left,
              right: box.right,
              top: box.top,
              bottom: box.bottom,
              width: box.width,
              height: box.height,
            };
          };
          const rgba = (value) => {
            const match = value.match(/^rgba?\((.+)\)$/);
            if (!match) return null;
            const parts = match[1].split(/[\s,/]+/).filter(Boolean);
            if (parts.length < 3) return null;
            return [0, 1, 2, 3].map((index) =>
              parts[index] === undefined
                ? 1
                : parseFloat(parts[index]) *
                  (parts[index].endsWith("%")
                    ? index === 3
                      ? 0.01
                      : 2.55
                    : 1),
            );
          };
          const over = (front, back) => {
            const alpha = front[3] + back[3] * (1 - front[3]);
            return [
              ...front
                .slice(0, 3)
                .map((channel, index) =>
                  alpha
                    ? (channel * front[3] +
                        back[index] * back[3] * (1 - front[3])) /
                      alpha
                    : 0,
                ),
              alpha,
            ];
          };
          const background = (node) => {
            const ancestors = [];
            for (let current = node; current; current = current.parentElement)
              ancestors.push(current);
            let result = [255, 255, 255, 1];
            for (const current of ancestors.reverse()) {
              const paint = rgba(
                view.getComputedStyle(current).backgroundColor,
              );
              if (!paint) return null;
              result = over(paint, result);
            }
            return result;
          };
          const luminance = (color) => {
            const channels = color.slice(0, 3).map((channel) => {
              const value = channel / 255;
              return value <= 0.04045
                ? value / 12.92
                : Math.pow((value + 0.055) / 1.055, 2.4);
            });
            return (
              channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
            );
          };
          const contrast = (node) => {
            const color = view.getComputedStyle(node).color;
            const ink = rgba(color),
              paper = background(node);
            const foreground = ink && paper ? over(ink, paper) : null;
            const light = foreground ? luminance(foreground) : null,
              dark = paper ? luminance(paper) : null;
            return {
              className: node.className,
              text: node.textContent.trim().slice(0, 60),
              color,
              background: paper?.slice(0, 3),
              ratio:
                light === null || dark === null
                  ? null
                  : (Math.max(light, dark) + 0.05) /
                    (Math.min(light, dark) + 0.05),
            };
          };
          const body = bounds(doc.body);
          const overflow = [
            ...sheet.querySelectorAll(
              ".qb-bank-header,.qb-bank-eyebrow,.qb-bank-title,.qb-bank-scope,.qb-bank-summary,.qb-bank-section-heading,.qb-bank-section-title,.qb-bank-section-count,.qb-bank-question-meta,.qb-bank-kind,.qb-bank-score,.qb-bank-prompt,.qb-bank-line,.qb-bank-options,.qb-bank-option,.qb-bank-answer,.qb-bank-answer-label,.qb-bank-answer-text,.qb-bank-explanation-label,.qb-bank-explanation",
            ),
          ]
            .filter((node) => {
              const box = bounds(node);
              const style = view.getComputedStyle(node);
              return (
                box.left < body.left - 1 ||
                box.right > body.right + 1 ||
                node.scrollWidth > node.clientWidth + 2 ||
                (/hidden|clip/.test(style.overflowY) &&
                  node.scrollHeight > node.clientHeight + 2)
              );
            })
            .map((node) => ({
              className: node.className,
              bounds: bounds(node),
              scrollWidth: node.scrollWidth,
              clientWidth: node.clientWidth,
            }));
          capture = {
            html: "<!doctype html>" + doc.documentElement.outerHTML,
            title: doc.title,
            text: sheet.textContent,
            overflow,
            readability: {
              printMedia: view.matchMedia("print").matches,
              contrast: [
                ...sheet.querySelectorAll(
                  ".qb-bank-answer-text,.qb-bank-answer-text .qb-bank-line,.qb-bank-answer-label,.qb-bank-explanation,.qb-bank-explanation .qb-bank-line,.qb-bank-explanation-label,.qb-bank-question-meta,.qb-bank-kind,.qb-bank-score,.qb-bank-summary,.qb-bank-section-count,.qb-bank-scope,.qb-bank-eyebrow,.qb-bank-code,.qb-bank-option[data-correct='true']",
                ),
              ].map(contrast),
              headings: [
                ...sheet.querySelectorAll(".qb-bank-section-heading"),
              ].map((heading) => ({
                box: bounds(heading),
                title: bounds(heading.querySelector(".qb-bank-section-title")),
                count: bounds(heading.querySelector(".qb-bank-section-count")),
              })),
            },
            sections: [...sheet.querySelectorAll(".qb-bank-section")].map(
              (section) => ({
                title: text(section.querySelector(".qb-bank-section-title")),
                questions: [
                  ...section.querySelectorAll(".qb-bank-question"),
                ].map((row) => ({
                  prompt: text(row.querySelector(".qb-bank-prompt")),
                  number: row.querySelector(".qb-bank-number").textContent,
                  options: [...row.querySelectorAll(".qb-bank-option")].map(
                    text,
                  ),
                  optionLayout: {
                    columns:
                      row.querySelector(".qb-bank-options")?.dataset.columns,
                    boxes: [...row.querySelectorAll(".qb-bank-option")].map(
                      bounds,
                    ),
                    correct: [
                      ...row.querySelectorAll(".qb-bank-option"),
                    ].flatMap((option, index) =>
                      option.dataset.correct === "true" ? [index] : [],
                    ),
                  },
                  meta: {
                    kind: row
                      .querySelector(".qb-bank-kind")
                      ?.textContent.trim(),
                    score: row
                      .querySelector(".qb-bank-score")
                      ?.textContent.trim(),
                  },
                  answer: text(row.querySelector(".qb-bank-answer-text")),
                  explanation: text(row.querySelector(".qb-bank-explanation")),
                  lines: [
                    ...row.querySelectorAll(".qb-bank-prompt > .qb-bank-line"),
                  ].map((line) => ({
                    dir: view.getComputedStyle(line).direction,
                    whiteSpace: view.getComputedStyle(line).whiteSpace,
                    code: line.classList.contains("qb-bank-code"),
                    fontFamily: view.getComputedStyle(line).fontFamily,
                  })),
                })),
              }),
            ),
          };
          view.dispatchEvent(new Event("afterprint"));
        };
      });
      observer.observe(document.body, { childList: true });
      try {
        await control.onclick();
      } finally {
        observer.disconnect();
      }
      const cleaned = !document.querySelector(".qb-bank-print-frame");
      if (failPrint)
        return {
          cleaned,
          captured: !!capture,
          usable: !button(scope).disabled,
        };
      if (!capture)
        throw Error("The UI did not reach its actual library print iframe");
      capture.cleaned = cleaned;
      return capture;
    },
  };
  return true;
}

async function run(env) {
  const { cdp, evaluate, cases, delay } = env;
  const check = (id, name, pass, observed) =>
    cases.push({ id, name, pass: pass === true, observed });
  const inside = (inner, outer) =>
    !!inner &&
    !!outer &&
    inner.width > 0 &&
    inner.height > 0 &&
    inner.left >= outer.left - 1 &&
    inner.right <= outer.right + 1 &&
    inner.top >= outer.top - 1 &&
    inner.bottom <= outer.bottom + 1;
  const overlaps = (a, b) =>
    !!a &&
    !!b &&
    a.left < b.right - 1 &&
    b.left < a.right - 1 &&
    a.top < b.bottom - 1 &&
    b.top < a.bottom - 1;
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "edu-question-library-"),
  );
  const bank = fixture();
  const documents = [];
  // The preceding exam audit rewrites the document with captured print HTML.
  await require("./browser-ready.cjs")(env);
  try {
    await evaluate(`(async()=>{
      closeModal();
      const bank=${JSON.stringify(bank)},R=EduQuestionBankRepository;
      await R.save(bank,(await R.read()).revision);
      await EduQuestionBankUI.open();
      globalThis.__qbLibraryBefore=JSON.stringify(await R.read());
      globalThis.__qbLibrarySchoolBefore=JSON.stringify(db);
      return true;
    })()`);
    await evaluate(`(${installBrowserHelpers.toString()})()`);
    const unchanged = () =>
      evaluate(
        "(async()=>JSON.stringify(await EduQuestionBankRepository.read())===__qbLibraryBefore&&JSON.stringify(db)===__qbLibrarySchoolBefore)()",
      );
    for (const width of [320, 768, 1440]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: width < 700,
      });
      const layout = await evaluate(`(async()=>{
        const a=__qbLibraryAudit;a.select('.qb-toolbar select','library-ch');await a.settle();
        const group=document.querySelector('.qb-bank-export-actions'),box=group.getBoundingClientRect();
        const buttons=[...group.querySelectorAll('button')].map(button=>{
          const b=button.getBoundingClientRect();return {left:b.left,right:b.right,width:b.width,height:b.height,scroll:button.scrollWidth,client:button.clientWidth};
        });
        return {viewport:innerWidth,group:{left:box.left,right:box.right},underFilters:group.previousElementSibling?.classList.contains('qb-filters'),
          labelled:group.textContent.includes('خروجی همراه پاسخ'),buttons,overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+1};
      })()`);
      check(
        `QB_LIBRARY_LAYOUT_${width}`,
        "Library PDF controls fit beneath filters on mobile, tablet and desktop",
        layout.underFilters &&
          layout.labelled &&
          !layout.overflow &&
          layout.group.left >= -1 &&
          layout.group.right <= width + 1 &&
          layout.buttons.length === 2 &&
          layout.buttons.every(
            (b) =>
              b.width > 0 &&
              b.height >= 32 &&
              b.left >= layout.group.left - 1 &&
              b.right <= layout.group.right + 1 &&
              b.scroll <= b.client + 1,
          ),
        layout,
      );
    }
    const empty = await evaluate(`(()=>{
      const a=__qbLibraryAudit;a.select('.qb-toolbar select','library-ch');
      const none=a.state();a.select('.qb-section-picker select','library-ch-empty');const section=a.state();
      a.select('.qb-toolbar select','library-empty');const course=a.state();
      a.select('.qb-toolbar select','library-mo');a.select('.qb-section-picker select','library-ch-a');const foreign=a.state();
      return {none,section,course,foreign};
    })()`);
    check(
      "QB_LIBRARY_EMPTY",
      "No selected or foreign unit and empty scopes cannot print",
      empty.none.course === false &&
        empty.none.unit === true &&
        empty.section.course === false &&
        empty.section.unit === true &&
        empty.course.course === true &&
        empty.course.unit === true &&
        empty.foreign.unit === true &&
        empty.foreign.labels[1].includes("پودمان"),
      empty,
    );

    for (const [prefix, noun] of [
      ["ch", "فصل"],
      ["mo", "پودمان"],
    ]) {
      await evaluate(`(()=>{
        const a=__qbLibraryAudit;a.select('.qb-toolbar select','library-${prefix}');a.select('.qb-section-picker select','library-${prefix}-a');
        a.select('.qb-filters select','');a.select('.qb-filters input[type="search"]','');
        document.querySelector('.qb-question-library .qb-pager > button:last-of-type').click();return true;
      })()`);
      for (const scope of ["course", "unit"]) {
        if (scope === "unit")
          await evaluate(`(()=>{
          const a=__qbLibraryAudit;a.select('.qb-filters select','mcq');
          a.select('.qb-filters input[type="search"]','NO-LIBRARY-MATCH');return true;
        })()`);
        const filter =
          await evaluate(`({rows:document.querySelectorAll('.qb-results .qb-question-row').length,
          page:document.querySelector('.qb-pager [aria-current="page"]')?.textContent,enabled:!__qbLibraryAudit.button('${scope}').disabled})`);
        // The iframe's adaptive options and computed styles must use the same
        // print media as the final PDF, rather than screen-only font sizes.
        let prepared;
        await cdp("Emulation.setEmulatedMedia", { media: "print" });
        try {
          prepared = await evaluate(`__qbLibraryAudit.capture('${scope}')`);
        } finally {
          await cdp("Emulation.setEmulatedMedia", { media: "" });
        }
        const units = bank.units.filter(
          (u) =>
            u.courseId === `library-${prefix}` &&
            (scope === "course" || u.id === `library-${prefix}-a`) &&
            bank.questions.some((q) => q.unitId === u.id),
        );
        let ordinal = 0;
        const expected = units.map((unit) => ({
          title: unit.title,
          questions: bank.questions.filter((q) => q.unitId === unit.id),
        }));
        const rows = prepared.sections.flatMap((s) => s.questions);
        const exact =
          prepared.sections.length === expected.length &&
          expected.every((section, i) => {
            const actual = prepared.sections[i];
            return (
              actual.title === section.title &&
              actual.questions.length === section.questions.length &&
              section.questions.every((q, j) => {
                const row = actual.questions[j];
                const number = row.number.replace(/[۰-۹]/g, (digit) =>
                  String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)),
                );
                const answer =
                  q.type === "mcq"
                    ? q.options[q.answer]
                    : q.type === "boolean"
                      ? row.lines[0].dir === "rtl"
                        ? q.answer
                          ? "صحیح"
                          : "غلط"
                        : q.answer
                          ? "True"
                          : "False"
                      : q.answer;
                return (
                  number === `${++ordinal}.` &&
                  row.prompt === q.text &&
                  row.answer === answer &&
                  row.explanation === q.explanation &&
                  JSON.stringify(row.options) ===
                    JSON.stringify(q.options || [])
                );
              })
            );
          });
        const id = `QB_LIBRARY_${prefix.toUpperCase()}_${scope.toUpperCase()}`;
        check(
          id + "_SCOPE",
          "Actual library button exports every scoped question and answer in stored section order",
          exact &&
            prepared.cleaned &&
            filter.enabled &&
            (scope === "course"
              ? filter.rows === 2 && filter.page === "۲"
              : filter.rows === 0) &&
            prepared.title.includes(
              bank.courses.find((c) => c.id === `library-${prefix}`).title,
            ) &&
            prepared.title.includes(scope === "unit" ? units[0].title : noun) &&
            rows.every(
              (row) =>
                prepared.text.includes(row.prompt.match(/LIB-[A-Z]+-\d+/)[0]) &&
                row.answer
                  .split("\n")
                  .every((line) => prepared.text.includes(line)) &&
                row.explanation
                  .split("\n")
                  .every((line) => prepared.text.includes(line)),
            ),
          {
            filter,
            sections: prepared.sections.map((s) => ({
              title: s.title,
              questions: s.questions.length,
            })),
            exact,
            cleaned: prepared.cleaned,
            title: prepared.title,
          },
        );
        const code = rows.find((row) =>
          row.prompt.includes(`LIB-${prefix.toUpperCase()}-04`),
        );
        check(
          id + "_LAYOUT",
          "Mixed Persian and executable code keep line direction, spacing and printable width",
          prepared.overflow.length === 0 &&
            code.lines.map((line) => line.dir).join(",") ===
              "rtl,ltr,ltr,ltr" &&
            rows.every((row) =>
              row.lines.every((line) => line.whiteSpace === "pre-wrap"),
            ) &&
            code.lines
              .slice(1)
              .every((line) => line.code && /monospace/i.test(line.fontFamily)),
          { overflow: prepared.overflow, code: code.lines },
        );
        const contrastFailures = prepared.readability.contrast.filter(
          (sample) => !Number.isFinite(sample.ratio) || sample.ratio < 4.5,
        );
        check(
          id + "_READABILITY",
          "Printed headings and answers fit the page and maintain readable text contrast without unnecessary type or score metadata",
          prepared.readability.printMedia &&
            prepared.overflow.length === 0 &&
            prepared.readability.contrast.length >= rows.length * 3 &&
            contrastFailures.length === 0 &&
            rows.every((row) => !row.meta.kind && !row.meta.score),
          {
            printMedia: prepared.readability.printMedia,
            overflow: prepared.overflow,
            contrastSamples: prepared.readability.contrast.length,
            minimumContrast: Math.min(
              ...prepared.readability.contrast.map((sample) => sample.ratio),
            ),
            contrastFailures,
            unexpectedMetadata: rows
              .filter((row) => row.meta.kind || row.meta.score)
              .map((row) => row.number),
          },
        );
        check(
          id + "_SECTION_HEADINGS",
          "Every section title and count share their heading without overlap or clipping",
          prepared.readability.headings.length === expected.length &&
            prepared.readability.headings.every(
              (heading) =>
                inside(heading.title, heading.box) &&
                inside(heading.count, heading.box) &&
                !overlaps(heading.title, heading.count),
            ),
          prepared.readability.headings,
        );
        const optionChecks = expected
          .flatMap((section) => section.questions)
          .flatMap((question, index) => {
            if (question.type !== "mcq") return [];
            const layout = rows[index].optionLayout;
            const columns = question.id.endsWith("-06") ? "1" : "2";
            const boxes = layout.boxes;
            const separate = boxes.every((box, i) =>
              boxes.slice(i + 1).every((other) => !overlaps(box, other)),
            );
            const flow =
              columns === "1"
                ? boxes.every(
                    (box, i) => !i || box.top >= boxes[i - 1].bottom - 1,
                  )
                : boxes.length === 4 &&
                  Math.abs(boxes[0].top - boxes[1].top) <= 1 &&
                  Math.abs(boxes[2].top - boxes[3].top) <= 1 &&
                  boxes[2].top >= boxes[0].bottom - 1;
            return [
              {
                question: question.id,
                columns,
                actualColumns: layout.columns,
                correct: layout.correct,
                expectedCorrect: question.answer,
                separate,
                flow,
              },
            ];
          });
        check(
          id + "_OPTIONS",
          "Short options use two readable columns, long options stay in one, and only the stored answer is marked correct",
          optionChecks.length > 0 &&
            optionChecks.every(
              (options) =>
                options.actualColumns === options.columns &&
                options.correct.length === 1 &&
                options.correct[0] === options.expectedCorrect &&
                options.separate &&
                options.flow,
            ),
          optionChecks,
        );
        const { html, ...observed } = prepared;
        const name = prefix + "-" + scope;
        fs.writeFileSync(path.join(directory, name + ".html"), html);
        fs.writeFileSync(
          path.join(directory, name + ".json"),
          JSON.stringify(observed, null, 2) + "\n",
        );
        documents.push({ name, html });
      }
    }
    const failure = await evaluate("__qbLibraryAudit.capture('course',true)");
    check(
      "QB_LIBRARY_PRINT_FAILURE",
      "A native print exception removes the iframe and restores the export control",
      failure.cleaned && !failure.captured && failure.usable,
      failure,
    );
    const stale = await evaluate(`(async()=>{
      const a=__qbLibraryAudit,R=EduQuestionBankRepository,read=R.read;
      const bank=await read();let release,reads=0,frames=0;
      const observer=new MutationObserver(records=>{for(const r of records)for(const n of r.addedNodes)if(n.matches?.('.qb-bank-print-frame'))frames++;});
      observer.observe(document.body,{childList:true});
      R.read=()=>{reads++;return new Promise(resolve=>{release=resolve;});};
      try{
        const pending=a.button('course').onclick();
        a.select('.qb-toolbar select','library-ch');
        release(bank);await pending;await a.settle();
        return {reads,frames,cleaned:!document.querySelector('.qb-bank-print-frame'),newCourse:document.querySelector('.qb-toolbar select').value};
      }finally{R.read=read;observer.disconnect();}
    })()`);
    check(
      "QB_LIBRARY_STALE_READ",
      "An export awaiting repository read stops after its course view is replaced",
      stale.reads === 1 &&
        stale.frames === 0 &&
        stale.cleaned &&
        stale.newCourse === "library-ch",
      stale,
    );
    check(
      "QB_LIBRARY_READ_ONLY",
      "Library export preserves repository revision, archives and school data",
      await unchanged(),
      { exports: documents.length, archivedExams: bank.exams.length },
    );

    for (const { name, html } of documents) {
      await evaluate(
        "document.open();document.write(" +
          JSON.stringify(html) +
          ");document.close();true",
      );
      for (let attempt = 0; attempt < 100; attempt++) {
        if (await evaluate("document.readyState==='complete'")) break;
        await delay(30);
      }
      await evaluate(
        "(async()=>{await document.fonts.ready;await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));return true})()",
      );
      const pdf = await cdp("Page.printToPDF", {
        preferCSSPageSize: true,
        printBackground: true,
        displayHeaderFooter: false,
      });
      const bytes = Buffer.from(pdf.data, "base64");
      const file = path.join(directory, name + ".pdf");
      fs.writeFileSync(file, bytes);
      const raster = rasterizePdf(
        file,
        path.join(directory, name + "-raster"),
        1000,
      );
      check(
        "QB_LIBRARY_PDF_" + name.toUpperCase().replace("-", "_"),
        "Exact UI print HTML produces multiple nonblank A4 PDF pages without clipped edges",
        bytes.subarray(0, 5).toString() === "%PDF-" &&
          raster.pageCount >= 2 &&
          raster.pageCount <= 20 &&
          raster.pages.every(
            (page) =>
              Math.abs(page.widthPoints - 595.28) < 2 &&
              Math.abs(page.heightPoints - 841.89) < 2 &&
              page.ink.inkPixels > 1000 &&
              ["topMargin", "bottomMargin", "leftMargin", "rightMargin"].every(
                (key) => page.ink[key] >= 15,
              ),
          ),
        raster,
      );
      if (name === "ch-course") {
        // Native background-free output exercises ordinary monochrome printing
        // without recoloring the captured UI HTML or relying on exact pixels.
        const plainPdf = await cdp("Page.printToPDF", {
          preferCSSPageSize: true,
          printBackground: false,
          displayHeaderFooter: false,
        });
        const plainBytes = Buffer.from(plainPdf.data, "base64");
        const plainFile = path.join(directory, name + "-no-background.pdf");
        fs.writeFileSync(plainFile, plainBytes);
        const plainRaster = rasterizePdf(
          plainFile,
          path.join(directory, name + "-no-background-raster"),
          1000,
        );
        check(
          "QB_LIBRARY_PDF_NO_BACKGROUND",
          "Native PDF output without backgrounds keeps nonblank A4 pages and printable margins",
          plainBytes.subarray(0, 5).toString() === "%PDF-" &&
            plainRaster.pageCount >= 2 &&
            plainRaster.pageCount <= 20 &&
            plainRaster.pages.every(
              (page) =>
                Math.abs(page.widthPoints - 595.28) < 2 &&
                Math.abs(page.heightPoints - 841.89) < 2 &&
                page.ink.inkPixels > 1000 &&
                [
                  "topMargin",
                  "bottomMargin",
                  "leftMargin",
                  "rightMargin",
                ].every((key) => page.ink[key] >= 15),
            ),
          plainRaster,
        );
      }
    }
  } finally {
    console.log("Question bank library audit artifacts: " + directory);
    await cdp("Emulation.setEmulatedMedia", { media: "" });
    await cdp("Emulation.clearDeviceMetricsOverride");
  }
}

module.exports = { run };
if (require.main === module)
  require("./data-integrity.cjs")
    .main({ runExtra: run, stage: "question-bank-library-output" })
    .catch((error) => {
      console.error(error.stack || String(error));
      process.exitCode = 2;
    });
