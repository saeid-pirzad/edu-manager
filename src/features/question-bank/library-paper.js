(function (root) {
  "use strict";

  // This renderer receives a validated, detached library snapshot. It never
  // reads or changes the question bank, the exam builder, or the current page.
  function create({ el, number, previewText }) {
    const clean = (value) => previewText.clean(String(value ?? ""));
    const direction = (value, fallback = "rtl") =>
      previewText.direction(clean(value), fallback);
    const letters = {
      rtl: ["الف", "ب", "ج", "د"],
      ltr: ["A", "B", "C", "D"],
    };


    function textBlock(value, tag, className, fallback = "rtl", prefix) {
      const text = clean(value);
      const textDirection = direction(text, fallback);
      const block = el(tag, undefined, className);
      block.dir = textDirection;
      text.split(/\r\n|\r|\n/).forEach((line, index) => {
        const part = el("span", undefined, "qb-bank-line");
        part.dir = direction(line, textDirection);
        if (
          part.dir === "ltr" &&
          /^\s*(?:(?:const|let|var|function|throw|import|dim|private\s+sub|public\s+sub|end\s+sub)\b|from\s+\S+\s+import\b|(?:class|def)\s+[\w$]+[^?]*[:{]|return\b.*[;})]\s*$|(?:if|for|while|switch|catch)\s*\(|[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*\s*(?:[+\-*/]?=(?!=)|\()|<\/?[A-Za-z][\w:-]*(?:\s|\/?>)|[{}][;,\s]*$)/i.test(
            line,
          )
        )
          part.classList.add("qb-bank-code");
        if (prefix) {
          part.classList.add(
            prefix.className === "qb-bank-number"
              ? "qb-bank-numbered-line"
              : "qb-bank-keyed-line",
          );
          const label = el("bdi", undefined, prefix.className);
          if (prefix.className === "qb-bank-number") {
            label.dir = "rtl";
            const value = el("span", prefix.text, "qb-bank-number-value");
            value.dir = "ltr";
            const dot = el("span", ".", "qb-bank-number-dot");
            dot.dir = "ltr";
            label.append(value, dot);
          } else {
            label.dir = prefix.direction;
            label.textContent = prefix.text;
          }
          if (index > 0) {
            label.classList.add("qb-bank-line-label-spacer");
            label.setAttribute("aria-hidden", "true");
          }
          part.append(label);
          const content = el("span", undefined, "qb-bank-line-text");
          content.append(document.createTextNode(line));
          part.append(content);
        } else {
          part.append(document.createTextNode(line));
        }
        block.append(part);
      });
      return block;
    }

    function scopeTitle(snapshot) {
      return snapshot.sections.length === 1
        ? clean(snapshot.sections[0].title)
        : `به تفکیک ${clean(snapshot.unitLabel)}‌ها`;
    }

    function compact(value, limit) {
      const chars = Array.from(clean(value).replace(/\s+/g, " ").trim());
      return chars.length > limit
        ? chars.slice(0, limit - 1).join("") + "…"
        : chars.join("");
    }

    // Titles remain CSS string values, even when they contain quotes, slashes,
    // line breaks, or text resembling a stylesheet rule.
    function cssString(value) {
      return (
        '"' +
        Array.from(value, (char) => {
          const code = char.codePointAt(0);
          return code < 32 ||
            code === 127 ||
            code === 0x2028 ||
            code === 0x2029 ||
            char === '"' ||
            char === "\\"
            ? "\\" + code.toString(16) + " "
            : char;
        }).join("") +
        '"'
      );
    }

    function pageStyle(snapshot, pageName) {
      const style = el("style");
      style.media = "print";
      const title = `${compact(snapshot.courseTitle, 45)}  |  ${compact(scopeTitle(snapshot), 55)}`;
      style.textContent = `@page ${pageName}{size:A4 portrait;margin:23mm 16mm 18mm;
        @top-center{content:${cssString(title)};font-family:IRANSans,sans-serif;font-size:9pt;font-weight:500;color:#3b424d;direction:${direction(snapshot.courseTitle)};text-align:start;vertical-align:bottom;padding-bottom:3mm;border-bottom:0.25mm solid #d5dae0;width:178mm}
        @bottom-center{content:"صفحهٔ " counter(page) " از " counter(pages);font-family:IRANSans,sans-serif;font-size:9pt;color:#616b77;direction:rtl}}
        @page ${pageName}:first{margin-top:16mm;@top-center{content:none;border:0}}`;
      return style;
    }

    function question(q, index) {
      const questionDirection = direction(q.text);
      const row = el("section", undefined, "qb-bank-question");
      row.dir = questionDirection;
      row.append(
        textBlock(q.text, "p", "qb-bank-prompt", questionDirection, {
          // Keep the question sequence consistent across Persian, English,
          // and mixed prompts; the surrounding line controls its placement.
          text: number(index),
          direction: "ltr",
          className: "qb-bank-number",
        }),
      );
      if (q.type === "mcq") {
        const options = el("ol", undefined, "qb-bank-options");
        const ltrOptions = q.options.filter(
          (option) => direction(option, questionDirection) === "ltr",
        ).length;
        options.dir =
          ltrOptions * 2 === q.options.length
            ? questionDirection
            : ltrOptions * 2 > q.options.length
              ? "ltr"
              : "rtl";
        options.dataset.multiline = String(
          q.options.some((option) => /[\r\n]/.test(option)),
        );
        q.options.forEach((option, optionIndex) => {
          const optionDirection = direction(option, questionDirection);
          const item = textBlock(
            option,
            "li",
            "qb-bank-option",
            optionDirection,
            {
              text: `${letters[optionDirection][optionIndex]})`,
              direction: optionDirection,
              className: "qb-bank-option-key",
            },
          );
          item.dataset.correct = String(optionIndex === q.answer);
          options.append(item);
        });
        row.append(options);
      }
      const answer = el("div", undefined, "qb-bank-answer");
      answer.dir = questionDirection;
      answer.append(
        el(
          "p",
          questionDirection === "rtl" ? "پاسخ صحیح" : "Correct answer",
          "qb-bank-answer-label",
        ),
      );
      const value =
        q.type === "mcq"
          ? q.options[q.answer]
          : q.type === "boolean"
            ? questionDirection === "rtl"
              ? q.answer
                ? "صحیح"
                : "غلط"
              : q.answer
                ? "True"
                : "False"
            : q.answer;
      answer.append(
        textBlock(
          value,
          "p",
          "qb-bank-answer-text",
          questionDirection,
          q.type === "mcq"
            ? {
                text: `${letters[direction(value, questionDirection)][q.answer]})`,
                direction: direction(value, questionDirection),
                className: "qb-bank-option-key",
              }
            : undefined,
        ),
      );
      if (clean(q.explanation).trim()) {
        answer.append(
          el(
            "p",
            questionDirection === "rtl" ? "توضیح پاسخ" : "Explanation",
            "qb-bank-explanation-label",
          ),
          textBlock(
            q.explanation,
            "p",
            "qb-bank-explanation",
            questionDirection,
          ),
        );
      }
      row.append(answer);
      return row;
    }

    function sheet(snapshot) {
      const article = el("article", undefined, "qb-bank-sheet");
      article.dir = "rtl";
      article.lang = "fa";
      const pageName = `qb-bank-${root.crypto.randomUUID().replace(/[^a-zA-Z0-9-]/g, "")}`;
      article.style.page = pageName;
      article.append(pageStyle(snapshot, pageName));
      const header = el("header", undefined, "qb-bank-header");
      header.append(
        el("p", "سؤال‌ها و پاسخ‌ها", "qb-bank-eyebrow"),
        textBlock(snapshot.courseTitle, "h1", "qb-bank-title"),
        textBlock(scopeTitle(snapshot), "p", "qb-bank-scope"),
        el(
          "p",
          `${number(snapshot.questionCount)} سؤال · ${number(snapshot.sections.length)} ${clean(snapshot.unitLabel)}`,
          "qb-bank-summary",
        ),
      );
      article.append(header);
      let index = 0;
      for (const section of snapshot.sections) {
        const group = el("section", undefined, "qb-bank-section");
        const heading = el("header", undefined, "qb-bank-section-heading");
        heading.append(
          textBlock(section.title, "h2", "qb-bank-section-title"),
          el(
            "p",
            `${number(section.questions.length)} سؤال`,
            "qb-bank-section-count",
          ),
        );
        group.append(heading);
        for (const q of section.questions) group.append(question(q, ++index));
        article.append(group);
      }
      return article;
    }

    function fitLibraryOptions(container) {
      const doc = container.ownerDocument;
      const context = doc.createElement("canvas").getContext("2d");
      for (const list of container.querySelectorAll(".qb-bank-options")) {
        list.dataset.columns = "1";
        if (!context || !list.clientWidth || list.dataset.multiline === "true")
          continue;
        const view = doc.defaultView;
        const gap = parseFloat(view.getComputedStyle(list).columnGap) || 0;
        const available = (list.clientWidth - gap) / 2;
        const fits = [...list.children].every((item) => {
          const line = item.querySelector(".qb-bank-line");
          const font = view.getComputedStyle(line);
          context.font = `${font.fontWeight} ${font.fontSize} ${font.fontFamily}`;
          const css = view.getComputedStyle(item);
          return (
            context.measureText(line.textContent).width +
              24 +
              parseFloat(css.paddingLeft) +
              parseFloat(css.paddingRight) +
              parseFloat(css.borderLeftWidth) +
              parseFloat(css.borderRightWidth) <=
            available
          );
        });
        if (fits) list.dataset.columns = "2";
      }
    }

    function bounded(promise, message) {
      let timer;
      return Promise.race([
        promise,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(Error(message)), 15000);
        }),
      ]).finally(() => clearTimeout(timer));
    }

    async function print(snapshot, { isCurrent = () => true } = {}) {
      if (!isCurrent()) return false;
      const rendered = sheet(snapshot);
      const frame = el(
        "iframe",
        undefined,
        "qb-print-frame qb-bank-print-frame",
      );
      frame.title = "چاپ سؤال‌ها و پاسخ‌ها";
      frame.setAttribute("aria-hidden", "true");
      frame.style.width = "794px";
      frame.style.visibility = "hidden";
      document.body.append(frame);
      let removalTimer;
      const remove = () => {
        clearTimeout(removalTimer);
        frame.remove();
      };
      try {
        const doc = frame.contentDocument;
        const win = frame.contentWindow;
        doc.documentElement.lang = "fa";
        doc.documentElement.dir = "rtl";
        doc.title = `${clean(snapshot.courseTitle)} - ${scopeTitle(snapshot)} - سؤال‌ها و پاسخ‌ها`;
        const base = doc.createElement("base");
        base.href = document.baseURI;
        doc.head.append(base);
        // Keep the application's embedded offline font and actual stylesheet
        // order. No network-only font or external printing service is needed.
        const loads = [];
        for (const source of document.head.querySelectorAll(
          'link[rel~="stylesheet"], style',
        )) {
          if (source.disabled) continue;
          const copy = source.cloneNode(true);
          if (source.tagName === "LINK") {
            copy.href = source.href;
            loads.push(
              new Promise((resolve, reject) => {
                copy.onload = resolve;
                copy.onerror = () =>
                  reject(Error("فونت و سبک چاپ بارگیری نشد."));
              }),
            );
          }
          doc.head.append(copy);
        }
        const style = doc.createElement("style");
        style.textContent =
          "html,body{margin:0;padding:0;background:white;color:#171c24;font-family:IRANSans,sans-serif}body{width:178mm}body>.qb-bank-sheet{display:block!important;width:100%;max-width:none;padding:0;border:0;box-shadow:none;overflow:visible}";
        doc.head.append(style);
        doc.body.append(doc.importNode(rendered, true));
        await bounded(Promise.all(loads), "بارگیری سبک چاپ طولانی شد.");
        if (!isCurrent()) {
          remove();
          return false;
        }
        if (doc.fonts) {
          await bounded(
            Promise.all([doc.fonts.load("16px IRANSans"), doc.fonts.ready]),
            "بارگیری فونت چاپ طولانی شد.",
          );
        }
        fitLibraryOptions(doc.body);
        await bounded(
          new Promise((resolve) => win.requestAnimationFrame(resolve)),
          "آماده‌سازی صفحهٔ چاپ طولانی شد.",
        );
        if (!isCurrent()) {
          remove();
          return false;
        }
        // Native print can use different font sizes from the screen preview.
        // Refit once its print media rules are active as well as after loading.
        win.addEventListener("beforeprint", () => fitLibraryOptions(doc.body));
        win.addEventListener("afterprint", remove, { once: true });
        win.focus();
        win.print();
        return true;
      } catch (error) {
        remove();
        if (!isCurrent()) return false;
        throw error;
      } finally {
        if (frame.isConnected) removalTimer = setTimeout(remove, 60000);
      }
    }

    return { sheet, print };
  }

  root.EduQuestionBankLibraryPaper = { create };
})(globalThis);
