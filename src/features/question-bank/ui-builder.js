(function (root) {
  "use strict";
  function create({
    state,
    D,
    el,
    button,
    field,
    number,
    form,
    saveButton,
    questionCountsByUnit,
    unitLabel,
    tabScopes,
    commit,
    preview,
    content,
    render,
  }) {
    function builder(parent) {
      const reviewPageSize = 10;
      const markDrafts = new WeakMap();
      let selectionSeed = (Math.random() * 0x100000000) >>> 0,
        reviewQuestions = null,
        reviewSignature = "",
        reviewStale = false,
        reviewEdited = false,
        reviewIssue = null,
        reviewPage = 0,
        selectionPreview = null;
      const selectionRandom = () => {
        let value = selectionSeed;
        return () => {
          value = (value + 0x6d2b79f5) >>> 0;
          let next = value;
          next = Math.imul(next ^ (next >>> 15), next | 1);
          next ^= next + Math.imul(next ^ (next >>> 7), next | 61);
          return ((next ^ (next >>> 14)) >>> 0) / 0x100000000;
        };
      };
      const f = form(
        parent,
        async () => {
          f.dataset.submitted = "true";
          name.setCustomValidity(
            name.value.trim() ? "" : "عنوان آزمون را وارد کنید.",
          );
          if (reviewQuestions) reviewIssue = validateReviewedQuestions();
          const difference = update();
          if (!reviewQuestions || reviewStale) {
            reviewGenerate.focus();
            return;
          }
          if (reviewIssue) {
            revealReviewIssue();
            return;
          }
          if (!totalScore.reportValidity()) return;
          if (difference !== 0) {
            reviewScore.focus();
            return;
          }
          if (!f.reportValidity()) return;
          const exam = D.createReviewedExam(
            state.bank,
            {
              courseId: state.courseId,
              title: name.value,
              school: school.value,
              teacher: teacher.value,
              date: date.value,
              duration: duration.value,
              totalScore: totalScore.value,
            },
            reviewQuestions,
          );
          const next = { ...state.bank, exams: [...state.bank.exams, exam] };
          if (await commit(next)) preview(exam);
        },
        {
          title: "طراحی آزمون",
          subtitle: "انتخاب بخش‌ها، ترکیب سؤال‌ها و مشخصات آزمون",
          kind: "exam",
        },
      );
      f.classList.add("qb-builder");
      const units = state.bank.units.filter(
        (u) => u.courseId === state.courseId,
      );
      const questionTypes = Object.keys(D.types);
      const questionCounts = questionCountsByUnit(state.bank.questions, units);
      const scope = el("fieldset", undefined, "qb-unit-selection");
      scope.append(el("legend", `۱ · درس و ${unitLabel()}‌های آزمون`));
      f.append(scope);
      const coursePicker = parent.querySelector(".qb-toolbar");
      if (coursePicker) {
        coursePicker.classList.add("qb-builder-course");
        scope.append(coursePicker);
      }
      const unitList = el("div", undefined, "qb-builder-units");
      scope.append(unitList);
      if (!units.length)
        scope.append(
          el(
            "p",
            `ابتدا در تب بانک سؤال، ${unitLabel()} و سؤال‌های آن را ثبت کنید.`,
            "qb-help",
          ),
        );
      const checks = units.map((u) => {
        const n = field(unitList, u.title);
        n.type = "checkbox";
        n.parentElement.prepend(n);
        n.value = u.id;
        n.checked = tabScopes.builder.unitIds?.includes(u.id) || false;
        n.parentElement.append(
          el(
            "small",
            `${number(questionCounts.get(u.id).total)} سؤال`,
            "qb-unit-count",
          ),
        );
        return n;
      });
      const currentSelection = () => ({
        courseId: state.courseId,
        unitIds: checks.filter((c) => c.checked).map((c) => c.value),
        counts: Object.fromEntries(
          Object.entries(counts).map(([type, input]) => [
            type,
            D.digits(input.value),
          ]),
        ),
      });
      const currentSignature = () => JSON.stringify(currentSelection());
      const originals = new Map(state.bank.questions.map((q) => [q.id, q]));
      const selectReviewQuestions = () => {
        const spec = {
          ...currentSelection(),
          totalScore: D.digits(totalScore.value),
        };
        const key = JSON.stringify([state.bank.revision, selectionSeed, spec]);
        // The summary and the explicit generation share one exact-score search.
        // Metadata typing does not repeat the potentially expensive solver.
        if (selectionPreview?.key !== key) {
          try {
            selectionPreview = {
              key,
              questions: D.selectQuestions(state.bank, spec, selectionRandom()),
            };
          } catch (error) {
            selectionPreview = { key, error };
          }
        }
        if (selectionPreview.error) throw selectionPreview.error;
        return structuredClone(selectionPreview.questions);
      };
      const counts = {},
        available = {};
      const plan = el("div", undefined, "qb-plan-summary qb-field-wide");
      plan.setAttribute("role", "status");
      plan.setAttribute("aria-live", "polite");
      const update = ({ sample = true } = {}) => {
        const { unitIds: selected, counts: requestedCounts } =
          currentSelection();
        reviewStale = Boolean(
          reviewQuestions && currentSignature() !== reviewSignature,
        );
        tabScopes.builder.unitIds = selected;
        const capacities = Object.fromEntries(
          questionTypes.map((type) => [type, 0]),
        );
        for (const id of selected)
          for (const type of questionTypes)
            capacities[type] += questionCounts.get(id).types[type];
        let total = 0;
        selectAll.disabled =
          checks.length === 0 || selected.length === checks.length;
        clearAll.disabled = selected.length === 0;
        for (const type of questionTypes) {
          const capacity = capacities[type];
          const requested = Number(requestedCounts[type]);
          if (Number.isInteger(requested) && requested > 0) total += requested;
          available[type].replaceChildren(
            el("span", number(capacity)),
            el("span", " سؤال موجود", "qb-capacity-caption"),
          );
          available[type].setAttribute(
            "aria-label",
            `${number(capacity)} سؤال موجود`,
          );
          available[type].title = `${number(capacity)} سؤال موجود`;
          counts[type].setCustomValidity(
            !/^\d+$/.test(requestedCounts[type]) ||
              !Number.isInteger(requested) ||
              requested < 0 ||
              requested > 500
              ? "تعداد را با عدد صحیح از صفر تا ۵۰۰ وارد کنید."
              : requested > capacity
                ? `فقط ${number(capacity)} سؤال از این نوع در بخش‌های انتخاب‌شده موجود است.`
                : "",
          );
          counts[type].setAttribute(
            "aria-invalid",
            String(!counts[type].validity.valid),
          );
          counts[type].parentElement.dataset.shortage = String(
            Number.isFinite(requested) && requested > capacity,
          );
        }
        scope.dataset.empty = String(selected.length === 0);
        checks[0]?.setCustomValidity(
          selected.length ? "" : `حداقل یک ${unitLabel()} انتخاب کنید.`,
        );
        let target = null;
        let targetError = "";
        try {
          target = D.examScore(totalScore.value);
        } catch (e) {
          targetError = e.message;
        }
        let actual = null;
        let scoreMessage = "";
        if (reviewStale) {
          scoreMessage = "ترکیب سؤال‌ها تغییر کرده؛ دوباره سؤال‌ها را بسازید.";
        } else if (reviewQuestions) {
          if (reviewQuestions.every((q) => Number.isInteger(q.score)))
            actual = reviewQuestions.reduce((sum, q) => sum + q.score, 0);
        } else if (
          sample &&
          selected.length > 0 &&
          total > 0 &&
          total <= 500 &&
          target !== null &&
          Object.values(counts).every((input) => input.validity.valid)
        ) {
          try {
            const questions = selectReviewQuestions();
            actual = questions.reduce((sum, q) => sum + q.score, 0);
          } catch (error) {
            scoreMessage = error.message;
          }
        } else if (total > 500) {
          scoreMessage = "حداکثر ۵۰۰ سؤال برای هر آزمون قابل انتخاب است.";
        }
        const difference =
          actual === null || target === null ? null : actual - target;
        const actualText = actual === null ? "—" : number(actual / 100);
        const targetText = target === null ? "—" : number(target / 100);
        const balanceText =
          actual === null
            ? "بارم را اصلاح کنید"
            : target === null
              ? "هدف را وارد کنید"
              : difference === 0
                ? "برابر است"
                : `${number(Math.abs(difference) / 100)} نمره ${difference < 0 ? "کم" : "بیشتر"}`;
        const scoreLabel = reviewQuestions
          ? "جمع بارم سؤال‌های آزمون"
          : "جمع بارم سؤال‌های انتخاب‌شده";
        const scoreSummary =
          scoreMessage ||
          `${scoreLabel}: ${actualText}${difference === null ? "" : ` از ${targetText} · ${balanceText}`}`;
        totalScore.setCustomValidity(targetError);
        totalScore.setAttribute(
          "aria-invalid",
          String(
            Boolean(targetError) &&
              (totalScore.dataset.touched === "true" ||
                f.dataset.submitted === "true"),
          ),
        );
        for (const input of Object.values(counts))
          input.setAttribute("aria-invalid", String(!input.validity.valid));
        plan.replaceChildren(
          el("span", `${number(selected.length)} بخش انتخاب‌شده`),
          (() => {
            const summary = el("span", scoreSummary, "qb-plan-available");
            if (difference !== null)
              summary.dataset.matches = String(difference === 0);
            return summary;
          })(),
          el(
            "strong",
            `${number(reviewQuestions && !reviewStale ? reviewQuestions.length : total)} سؤال در آزمون`,
          ),
        );
        if (reviewSurface) {
          reviewSurface.dataset.stale = String(reviewStale);
          reviewSurface.hidden = false;
          reviewList.hidden = !reviewQuestions;
          reviewPager.hidden = !reviewQuestions;
          reviewList.inert = reviewStale;
          reviewScore.hidden = !reviewQuestions || reviewStale;
          if (!reviewScore.hidden) {
            reviewScore.dataset.balance =
              difference === 0
                ? "match"
                : difference === null
                  ? "pending"
                  : "mismatch";
            if (reviewActual.textContent !== actualText)
              reviewActual.textContent = actualText;
            if (reviewTarget.textContent !== targetText)
              reviewTarget.textContent = targetText;
            if (reviewBalance.textContent !== balanceText)
              reviewBalance.textContent = balanceText;
          }
          const issue = reviewStale ? null : reviewIssue;
          reviewIssues.hidden = !issue;
          reviewIssues.textContent = issue?.message || "";
          reviewGenerate.textContent = reviewQuestions
            ? "بازچینی تصادفی سؤال‌ها"
            : "ساخت و بازبینی سؤال‌ها";
          reviewHint.textContent = reviewStale
            ? "تعداد یا بخش‌های انتخاب‌شده تغییر کرده‌اند؛ بازبینی فعلی ذخیره نمی‌شود. سؤال‌ها را دوباره بسازید."
            : reviewQuestions
              ? "این نسخه فقط برای همین آزمون است؛ ویرایش‌ها در بانک سؤال تغییر ایجاد نمی‌کنند."
              : "پس از تعیین تعداد سؤال‌ها، آن‌ها را بسازید تا پیش از ذخیره ویرایششان کنید.";
        }
        return difference;
      };
      const selectionActions = el("div", undefined, "qb-selection-actions");
      selectionActions.setAttribute("role", "group");
      selectionActions.setAttribute("aria-label", "انتخاب بخش‌های آزمون");
      scope.append(selectionActions);
      const selectAll = button(
        "انتخاب همه",
        () => {
          checks.forEach((c) => (c.checked = true));
          state.dirty = true;
          update();
        },
        selectionActions,
      );
      const clearAll = button(
        "لغو انتخاب",
        () => {
          checks.forEach((c) => (c.checked = false));
          state.dirty = true;
          update();
        },
        selectionActions,
      );
      selectAll.insertAdjacentHTML("afterbegin", root.EduIcons.html("check"));
      clearAll.insertAdjacentHTML("afterbegin", root.EduIcons.html("minus"));
      checks.forEach((c) => (c.onchange = update));
      const composition = el(
        "fieldset",
        undefined,
        "qb-composition qb-field-wide",
      );
      composition.append(el("legend", "۲ · ترکیب سؤال‌ها"));
      composition.append(
        el(
          "p",
          "تعداد هر نوع و نمرهٔ کل را مشخص کنید. جمع بارم سؤال‌های انتخاب‌شده را پیش از ذخیره بررسی کنید.",
          "qb-composition-hint",
        ),
      );
      f.append(composition);
      const totalScore = field(composition, "نمرهٔ کل آزمون", "20");
      totalScore.parentElement.classList.add("qb-target-score");
      totalScore.inputMode = "decimal";
      totalScore.required = true;
      totalScore.onfocus = totalScore.onclick = () => totalScore.select();
      totalScore.oninput = () => {
        totalScore.dataset.touched = "true";
        update();
      };
      const countGrid = el(
        "div",
        undefined,
        "course-grid qb-field-wide qb-count-grid",
      );
      composition.append(countGrid);
      for (const [type, label] of Object.entries(D.types)) {
        counts[type] = field(countGrid, `تعداد ${label}`, "0");
        counts[type].inputMode = "numeric";
        counts[type].onfocus = counts[type].onclick = () =>
          counts[type].select();
        counts[type].oninput = update;
        counts[type].parentElement.classList.add("qb-count-field");
        counts[type].parentElement.dataset.questionType = type;
        const countTitle = el("span", undefined, "qb-count-title");
        const countPrefix = el("span", "تعداد ");
        countPrefix.hidden = true;
        countTitle.append(countPrefix, document.createTextNode(label));
        counts[type].parentElement.firstChild.replaceWith(countTitle);
        available[type] = el("small", undefined, "qb-capacity-badge");
        available[type].id = `qb-capacity-${type}`;
        counts[type].setAttribute("aria-describedby", available[type].id);
        counts[type].parentElement.append(available[type]);
      }
      composition.append(plan);
      const reviewSurface = el(
          "fieldset",
          undefined,
          "qb-review qb-field-wide",
        ),
        reviewToolbar = el("div", undefined, "qb-review-toolbar"),
        reviewStatus = el("div", undefined, "qb-review-status"),
        reviewHint = el("p", undefined, "qb-review-hint"),
        reviewIssues = el("p", undefined, "qb-review-issues"),
        reviewScore = el("div", undefined, "qb-review-total"),
        reviewActual = el("strong"),
        reviewTarget = el("strong"),
        reviewBalance = el("strong", undefined, "qb-review-balance"),
        reviewList = el("div", undefined, "qb-review-list"),
        reviewPager = el("nav", undefined, "qb-review-pager");
      reviewSurface.append(el("legend", "۳ · بازبینی و ویرایش سؤال‌ها"));
      reviewHint.setAttribute("role", "status");
      reviewIssues.setAttribute("role", "alert");
      reviewScore.setAttribute("role", "status");
      reviewScore.tabIndex = -1;
      const actualLabel = el("span", "جمع بارم");
      const targetLabel = el("span", "نمرهٔ هدف");
      actualLabel.append(reviewActual);
      targetLabel.append(reviewTarget);
      reviewScore.append(actualLabel, targetLabel, reviewBalance);
      reviewPager.setAttribute("aria-label", "صفحه‌بندی سؤال‌های بازبینی");
      reviewStatus.append(reviewHint, reviewIssues);
      reviewToolbar.append(reviewStatus);
      const reviewGenerate = button(
        "ساخت و بازبینی سؤال‌ها",
        generateReview,
        reviewToolbar,
      );
      reviewGenerate.classList.add("qb-review-generate");
      reviewSurface.append(reviewToolbar, reviewScore, reviewList, reviewPager);
      reviewList.hidden = true;
      f.append(reviewSurface);

      function validateReviewedQuestions() {
        if (!reviewQuestions?.length)
          return { message: "آزمون باید دست‌کم یک سؤال داشته باشد." };
        const ids = new Set(),
          selected = new Set(
            checks.filter((check) => check.checked).map((check) => check.value),
          );
        for (const [index, question] of reviewQuestions.entries()) {
          try {
            if (markDrafts.has(question)) D.score(markDrafts.get(question));
            D.questionEdit(question, originals.get(question.id));
            if (ids.has(question.id))
              throw Error("یک سؤال نباید دوبار در آزمون تکرار شود.");
            if (!selected.has(question.unitId))
              throw Error("بخش یکی از سؤال‌ها از انتخاب آزمون خارج شده است.");
            ids.add(question.id);
          } catch (error) {
            return {
              index,
              message: `سؤال ${number(index + 1)}: ${error.message}`,
            };
          }
        }
        return null;
      }

      function revealReviewIssue() {
        const index = reviewIssue.index;
        if (index === undefined) {
          reviewGenerate.focus();
          return;
        }
        const page = Math.floor(index / reviewPageSize);
        if (page !== reviewPage) {
          reviewPage = page;
          renderReview();
        }
        const card = reviewList.querySelector(
          `.qb-review-question[data-index="${index}"]`,
        );
        if (!card) return;
        card.open = true;
        const editor = card.querySelector(".qb-review-editor");
        editor.open = true;
        const control = editor.querySelector(":invalid");
        if (control) control.reportValidity();
        else editor.querySelector("summary").focus();
      }

      function reviewChanged() {
        reviewEdited = true;
        state.dirty = true;
        reviewIssue = validateReviewedQuestions();
        update({ sample: false });
      }

      function syncReviewCounts() {
        for (const type of questionTypes)
          counts[type].value = String(
            reviewQuestions.filter((question) => question.type === type).length,
          );
        reviewSignature = currentSignature();
        reviewStale = false;
      }

      function reviewSelect(parent, label, options, value) {
        const wrapper = el("label", undefined, "course-field qb-review-field"),
          select = el("select");
        wrapper.append(el("span", label));
        for (const [optionValue, text] of options) {
          const option = el("option", text);
          option.value = optionValue;
          select.append(option);
        }
        select.value = String(value);
        select.required = true;
        wrapper.append(select);
        parent.append(wrapper);
        return select;
      }

      function decorateReviewField(control, fieldClass) {
        const wrapper = control.parentElement;
        wrapper.classList.add(fieldClass);
        const titleNode = wrapper.firstChild;
        if (titleNode?.nodeType === Node.TEXT_NODE) {
          wrapper.replaceChild(
            el("span", titleNode.textContent.trim(), "qb-review-field-title"),
            titleNode,
          );
        }
      }

      function renderReview() {
        reviewList.replaceChildren();
        reviewPager.replaceChildren();
        if (!reviewQuestions) return;
        const pageCount = Math.max(
          1,
          Math.ceil(reviewQuestions.length / reviewPageSize),
        );
        reviewPage = Math.max(0, Math.min(reviewPage, pageCount - 1));
        if (pageCount > 1) {
          const previous = button(
            "قبلی",
            () => {
              reviewPage--;
              renderReview();
            },
            reviewPager,
          );
          previous.disabled = reviewPage === 0;
          reviewPager.append(
            el(
              "span",
              `${number(reviewPage + 1)} از ${number(pageCount)}`,
              "qb-review-page-position",
            ),
          );
          const next = button(
            "بعدی",
            () => {
              reviewPage++;
              renderReview();
            },
            reviewPager,
          );
          next.disabled = reviewPage >= pageCount - 1;
        }
        const visibleQuestions = reviewQuestions.slice(
            reviewPage * reviewPageSize,
            (reviewPage + 1) * reviewPageSize,
          ),
          selectedUnits = new Set(
            checks.filter((check) => check.checked).map((check) => check.value),
          ),
          selectedIds = new Set(reviewQuestions.map((question) => question.id)),
          order = ["mcq", "boolean", "blank", "essay"];
        for (const type of order) {
          const allGroupQuestions = reviewQuestions.filter(
              (question) => question.type === type,
            ),
            groupQuestions = visibleQuestions.filter(
              (question) => question.type === type,
            ),
            groupPool = state.bank.questions.filter(
              (question) =>
                question.type === type &&
                selectedUnits.has(question.unitId) &&
                !selectedIds.has(question.id),
            );
          if (!groupQuestions.length && !groupPool.length) continue;
          const group = el("section", undefined, "qb-review-group"),
            heading = el("header", undefined, "qb-review-group-heading"),
            list = el("div", undefined, "qb-review-group-questions");
          group.dataset.questionType = type;
          heading.append(
            el("h4", D.types[type]),
            el("span", `${number(allGroupQuestions.length)} سؤال`),
          );
          const add = button(
            `افزودن ${D.types[type]} از بانک`,
            () => {
              if (!groupPool.length || reviewQuestions.length >= 500) return;
              const source = structuredClone(
                groupPool[Math.floor(Math.random() * groupPool.length)],
              );
              source.unitTitle =
                units.find((unit) => unit.id === source.unitId)?.title || "";
              reviewQuestions = [...reviewQuestions, source].sort(
                (a, b) => order.indexOf(a.type) - order.indexOf(b.type),
              );
              syncReviewCounts();
              reviewPage = Math.floor(
                reviewQuestions.findIndex(
                  (question) => question.id === source.id,
                ) / reviewPageSize,
              );
              renderReview();
              reviewChanged();
            },
            heading,
          );
          add.disabled = !groupPool.length || reviewQuestions.length >= 500;
          group.append(heading, list);

          for (const question of groupQuestions) {
            const index = reviewQuestions.indexOf(question),
              card = el("details", undefined, "qb-review-question"),
              top = el("summary", undefined, "qb-review-question-heading"),
              badge = el("span", number(index + 1), "qb-review-index"),
              prompt = el("p", question.text, "qb-review-prompt"),
              summaryText = el("span", question.text, "qb-review-summary-text"),
              scoreBadge = el("strong", undefined, "qb-review-score"),
              toggle = el("span", undefined, "qb-review-toggle"),
              body = el("div", undefined, "qb-review-question-body"),
              actions = el("div", undefined, "qb-review-question-actions");
            card.dataset.index = String(index);
            prompt.dir = "auto";
            summaryText.dir = "auto";
            toggle.setAttribute("aria-hidden", "true");
            toggle.innerHTML = root.EduIcons.html("chevron-right");
            top.append(badge, summaryText, scoreBadge, toggle);
            const refreshScoreBadge = () => {
              scoreBadge.textContent =
                question.score === null
                  ? "بارم —"
                  : `بارم ${number(question.score / 100)}`;
              scoreBadge.dataset.invalid = String(question.score === null);
            };
            refreshScoreBadge();
            const remove = button(
              "حذف از آزمون",
              () => {
                reviewQuestions.splice(index, 1);
                syncReviewCounts();
                renderReview();
                reviewChanged();
              },
              actions,
            );
            remove.classList.add("ghost", "qb-review-remove");
            const replace = button(
              "جایگزینی تصادفی",
              () => {
                if (!groupPool.length) return;
                const source = structuredClone(
                  groupPool[Math.floor(Math.random() * groupPool.length)],
                );
                source.unitTitle =
                  units.find((unit) => unit.id === source.unitId)?.title || "";
                reviewQuestions[index] = source;
                renderReview();
                reviewChanged();
              },
              actions,
            );
            replace.classList.add("ghost", "qb-review-replace");
            replace.disabled = !groupPool.length;
            const editor = el("details", undefined, "qb-review-editor");
            editor.append(el("summary", "ویرایش متن، پاسخ و بارم"));
            const editorFields = el(
              "div",
              undefined,
              "course-grid qb-review-editor-fields",
            );
            body.append(prompt);
            const scoreRow = el("div", undefined, "qb-review-scoring-row");
            editorFields.append(scoreRow);
            const text = field(
              editorFields,
              "متن سؤال",
              question.text,
              "textarea",
            );
            decorateReviewField(text, "qb-review-question-text");
            text.dir = "auto";
            text.required = true;
            text.oninput = () => {
              question.text = text.value;
              prompt.textContent = question.text;
              summaryText.textContent = question.text;
              reviewChanged();
            };
            const mark = field(
              scoreRow,
              "بارم این سؤال",
              markDrafts.get(question) ?? String(question.score / 100),
            );
            decorateReviewField(mark, "qb-review-mark");
            mark.inputMode = "decimal";
            mark.required = true;
            const validateMark = () => {
              try {
                question.score = D.score(mark.value);
                mark.setCustomValidity("");
              } catch (error) {
                question.score = null;
                mark.setCustomValidity(error.message);
              }
              refreshScoreBadge();
            };
            if (markDrafts.has(question)) validateMark();
            mark.oninput = () => {
              markDrafts.set(question, mark.value);
              validateMark();
              reviewChanged();
            };
            if (type === "mcq") {
              const choices = el("ol", undefined, "qb-review-choices");
              body.append(choices);
              question.options.forEach((value, optionIndex) => {
                const choice = el("li");
                const choiceText = el("bdi", value);
                choice.append(choiceText);
                choices.append(choice);
                const option = field(
                  editorFields,
                  `متن گزینهٔ ${number(optionIndex + 1)}`,
                  value,
                  "textarea",
                );
                decorateReviewField(option, "qb-review-option");
                option.dir = "auto";
                option.required = true;
                option.oninput = () => {
                  question.options[optionIndex] = option.value;
                  choiceText.textContent = question.options[optionIndex];
                  reviewChanged();
                };
              });
              const correct = reviewSelect(
                scoreRow,
                "پاسخ درست",
                [0, 1, 2, 3].map((n) => [String(n), `گزینهٔ ${number(n + 1)}`]),
                question.answer,
              );
              correct.parentElement.classList.add("qb-review-correct");
              correct.previousElementSibling.classList.add(
                "qb-review-field-title",
              );
              correct.onchange = () => {
                question.answer =
                  correct.value === "" ? null : Number(correct.value);
                reviewChanged();
              };
            } else if (type === "boolean") {
              const correct = reviewSelect(
                scoreRow,
                "پاسخ درست",
                [
                  ["true", "صحیح"],
                  ["false", "غلط"],
                ],
                String(question.answer),
              );
              correct.parentElement.classList.add("qb-review-correct");
              correct.previousElementSibling.classList.add(
                "qb-review-field-title",
              );
              correct.onchange = () => {
                question.answer =
                  correct.value === "" ? null : correct.value === "true";
                reviewChanged();
              };
            } else {
              const answer = field(
                editorFields,
                "پاسخ نمونه",
                question.answer,
                "textarea",
              );
              decorateReviewField(answer, "qb-review-answer");
              answer.dir = "auto";
              answer.required = true;
              answer.oninput = () => {
                question.answer = answer.value;
                reviewChanged();
              };
            }
            const explanation = field(
              editorFields,
              "توضیح پاسخ (اختیاری)",
              question.explanation,
              "textarea",
            );
            decorateReviewField(explanation, "qb-review-explanation");
            explanation.dir = "auto";
            explanation.oninput = () => {
              question.explanation = explanation.value;
              reviewChanged();
            };
            explanation.parentElement.classList.add("qb-field-wide");
            editor.append(editorFields);
            body.append(actions, editor);
            card.append(top, body);
            list.append(card);
          }
          reviewList.append(group);
        }
      }

      function generateReview() {
        update();
        const selected = checks
            .filter((check) => check.checked)
            .map((check) => check.value),
          invalidCount = Object.values(counts).find(
            (input) => !input.validity.valid,
          ),
          requestedCount = Object.values(counts).reduce(
            (sum, input) => sum + Number(D.digits(input.value) || 0),
            0,
          );
        if (!selected.length) {
          checks[0]?.focus();
          return;
        }
        if (invalidCount) {
          invalidCount.focus();
          invalidCount.reportValidity();
          return;
        }
        if (!totalScore.reportValidity()) return;
        if (!requestedCount) {
          Object.values(counts)[0]?.focus();
          return;
        }
        if (
          reviewQuestions &&
          reviewEdited &&
          typeof root.confirm === "function" &&
          !root.confirm(
            "سؤال‌های ویرایش‌شده و تغییرات این آزمون با ترکیب تصادفی تازه جایگزین شوند؟",
          )
        )
          return;
        if (reviewQuestions)
          selectionSeed = (Math.random() * 0x100000000) >>> 0;
        try {
          reviewQuestions = selectReviewQuestions();
          reviewPage = 0;
          reviewSignature = currentSignature();
          reviewStale = false;
          reviewEdited = false;
          reviewIssue = validateReviewedQuestions();
          state.dirty = true;
          renderReview();
          reviewSurface.hidden = false;
          update({ sample: false });
          reviewSurface.scrollIntoView({ block: "start", behavior: "smooth" });
        } catch (error) {
          reviewIssues.textContent = error.message;
          reviewIssues.hidden = false;
        }
      }

      const details = el(
        "fieldset",
        undefined,
        "course-grid qb-exam-details qb-field-wide",
      );
      details.append(el("legend", "۴ · مشخصات آزمون"));
      f.append(details);
      update();
      const name = field(details, "عنوان آزمون");
      name.required = true;
      name.autocomplete = "off";
      name.oninput = () => name.setCustomValidity("");
      name.parentElement.classList.add("qb-field-wide");
      const school = field(details, "نام مدرسه (اختیاری)"),
        teacher = field(details, "نام دبیر (اختیاری)");
      school.autocomplete = "organization";
      teacher.autocomplete = "name";
      const today = new Date();
      const localDate = [
        today.getFullYear(),
        String(today.getMonth() + 1).padStart(2, "0"),
        String(today.getDate()).padStart(2, "0"),
      ].join("-");
      const date = field(details, "تاریخ آزمون", localDate);
      date.type = "date";
      date.required = true;
      date.id = "qb-exam-date";
      date.setAttribute("aria-label", "تاریخ آزمون");
      root.initShamsiPickers();
      const duration = field(details, "مدت آزمون (دقیقه)", "60");
      duration.inputMode = "numeric";
      duration.required = true;
      duration.oninput = () => {
        const minutes = Number(D.digits(duration.value));
        duration.setCustomValidity(
          /^\d+$/.test(D.digits(duration.value)) &&
            Number.isInteger(minutes) &&
            minutes >= 1 &&
            minutes <= 600
            ? ""
            : "مدت آزمون را از ۱ تا ۶۰۰ دقیقه وارد کنید.",
        );
      };
      saveButton(f, "ساخت آزمون", () => {
        state.courseId = "";
        state.unitId = "";
        Object.assign(tabScopes.builder, {
          courseId: "",
          unitId: "",
          unitIds: [],
        });
        render();
      });
      requestAnimationFrame(() => {
        if (!f.isConnected) return;
        const fields = f.querySelector(".qb-form-fields");
        content.style.setProperty(
          "--qb-builder-scrollbar",
          `${fields.offsetWidth - fields.clientWidth}px`,
        );
      });
    }
    return { builder };
  }
  root.EduQuestionBankBuilderUI = { create };
})(globalThis);
