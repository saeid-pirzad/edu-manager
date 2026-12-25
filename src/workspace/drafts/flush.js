async function flushDrafts({ strict = false, lessonScope = null } = {}) {
  const feedbackScope = captureSaveFeedback({ gradeInput: true });
  if (resetBusy || connectionRetired)
    throw Error("ثبت هنگام پاک‌سازی یا تغییر بانک متوقف است.");
  const inScope = (item) =>
    !lessonScope ||
    (item.classId === lessonScope.classId && item.lid === lessonScope.lessonId);
  await assessmentContext.flush({ strict, lessonScope });
  if (!lessonScope) clearTimeout(draftTimer);
  while (flushing) {
    await flushing;
    if (!lessonScope) {
      if (strict && drafts.size)
        throw Error("نمره ذخیره‌نشده یا نامعتبر وجود دارد.");
      return;
    }
  }
  const pending = [...drafts].filter(([, item]) => inScope(item));
  if (strict)
    assertValidGradeDrafts(
      pending.map(([, item]) => item),
      lessonScope,
    );
  const entries = pending.filter(
    ([, item]) => !item.review && (item.remove || parseDraft(item).ok),
  );
  if (!entries.length) return;
  if (db.settings.password && !isAuthenticated)
    throw Error(
      "ابتدا وارد سال تحصیلی شوید؛ پیش‌نویس‌ها بدون ورود ثبت نمی‌شوند.",
    );
  flushing = (async () => {
    const groups = new Map();
    for (const [key, item] of entries) {
      if (!groups.has(item.classId)) groups.set(item.classId, []);
      groups.get(item.classId).push([key, item]);
    }
    for (const [classId, items] of groups) {
      const c = findClass(classId);
      if (!c) throw Error("کلاس پیش‌نویس موجود نیست.");
      for (const [, item] of items) {
        const l = getLessonObj(c, item.lid);
        if (!l || !c.students.some((st) => st.id === item.sid))
          throw Error("دانش‌آموز یا درس پیش‌نویس فعال نیست.");
        let bank;
        const annualField = globalThis.EduAcademicYearModel?.gradeField(
          item.field,
        );
        if (item.kind === "k") {
          if (db.schemaVersion === 27) {
            if (
              !annualField ||
              l.gradeMode !== "kardanesh" ||
              (annualField.field === "practical" &&
                l.gradingPolicy?.subjectType === "general")
            )
              throw Error("مرحله یا نوع نمرهٔ سالانه معتبر نیست.");
            bank = l.assessmentScores?.[annualField.slot];
            if (!bank) throw Error("بانک ارزشیابی موجود نیست.");
          } else {
            if (
              l.gradeMode !== "kardanesh" ||
              ![
                "practical",
                "theory",
                "midtermPractical",
                "midtermTheory",
              ].includes(item.field)
            )
              throw Error("نوع نمره معتبر نیست.");
            bank = l.kardaneshScores ||= {};
          }
        } else if (item.kind === "pod") {
          const pod = l.poudmans.find((p) => p.id === item.pid);
          if (
            !pod ||
            l.gradingPolicy?.method !== "modular" ||
            EduPolicy.unitBased(l.gradingPolicy) ||
            !["m", "c"].includes(item.field)
          )
            throw Error("پودمان یا نوع نمره نامعتبر است.");
          bank = pod.podScores ||= {};
        } else if (item.kind === "unit") {
          const unit = l.poudmans
            .find((p) => p.id === item.pid)
            ?.units.find((u) => u.id === item.uid);
          if (
            !unit ||
            !EduPolicy.unitBased(l.gradingPolicy) ||
            !["m", "c"].includes(item.field)
          )
            throw Error("واحد کار یا نوع نمره نامعتبر است.");
          bank = unit.competencyScores ||= {};
        } else {
          if (l.gradingPolicy)
            throw Error("نمرات رسمی را در فرم قواعد درس ثبت کنید.");
          if (!["m", "p"].includes(item.field))
            throw Error("نوع نمره واحد نامعتبر است.");
          const unit = l.poudmans
            .find((p) => p.id === item.pid)
            ?.units.find((u) => u.id === item.uid);
          if (!unit) throw Error("واحد پیش‌نویس موجود نیست.");
          bank = unit.unitScores ||= {};
        }
        const targetField = annualField?.field || item.field;
        const target = writableScoreRecord(bank, item.sid);
        if (item.remove) delete target[targetField];
        else {
          const parsed = parseDraft(item);
          if (!parsed.ok) throw Error(parsed.message);
          target[targetField] = parsed.value;
        }
        if (Object.keys(target).length) bank[item.sid] = target;
        else delete bank[item.sid];
      }
      const previousWorkspace = workspace;
      await saveDBV24(
        { classId, action: "ثبت نمره (" + c.name + ")" },
        { feedbackScope },
      );
      assessmentContext.acceptUnrelatedGradeWrite?.(previousWorkspace);
      for (const [key, item] of items)
        if (drafts.get(key) === item) drafts.delete(key);
      await storeDrafts();
    }
    if (!drafts.size)
      setStatus("همه نمرات ذخیره شدند.", "saved", feedbackScope);
    else
      setStatus(
        "برخی ورودی‌ها هنوز ذخیره نشده‌اند؛ پیام کنار کادر را بررسی کنید.",
        "pending",
        feedbackScope,
      );
    refreshGradeResults();
    if (
      !document.activeElement?.matches?.("[data-grade]") &&
      !document.activeElement?.closest?.(".gradebook")
    )
      render();
  })()
    .catch(async (error) => {
      try {
        db = (await readWorkspace(workspace.id)).data;
      } catch (ignore) {}
      for (const [key] of entries) {
        const item = drafts.get(key);
        if (item) {
          item.error = "ذخیره نشد: " + error.message;
          if (blocked) item.review = true;
        }
      }
      await storeDrafts();
      setStatus(
        "نمرات ذخیره نشدند؛ پیش‌نویس محفوظ است. " + error.message,
        "error",
        feedbackScope,
      );
      render();
      throw error;
    })
    .finally(() => {
      flushing = null;
    });
  await flushing;
  if (drafts.size && [...drafts.values()].some((x) => !x.error && !x.review)) {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => flushDrafts().catch(() => {}), 180);
  }
  if (strict && lessonScope) {
    const remaining = [...drafts.values()].filter(inScope);
    if (remaining.length) {
      assertValidGradeDrafts(remaining, lessonScope);
      throw Object.assign(Error("نمره‌ای در این درس هنوز ذخیره نشده است."), {
        gradeDraftItems: remaining,
      });
    }
  }
}

function assertValidGradeDrafts(items, lessonScope) {
  const review = items.filter((item) => item.review);
  if (review.length) {
    const error = Error("پیش‌نویس تعارض نیازمند بررسی و تأیید است.");
    if (lessonScope) error.gradeDraftItems = review;
    throw error;
  }
  const invalid = items.filter((item) => !item.remove && !parseDraft(item).ok);
  if (invalid.length)
    throw Object.assign(
      Error("ورودی نامعتبر یا خالی را اصلاح کنید یا با آیکن پاک‌کن حذف کنید."),
      { gradeDraftItems: invalid },
    );
}

async function recoverDrafts() {
  if (!drafts.size) return;
  if ([...drafts.values()].some((x) => x.review)) {
    setStatus(
      "نمرات ثبت‌نشده با اطلاعات جدید اختلاف دارند؛ «بررسی نمرات ثبت‌نشده» را بزنید.",
      "error",
    );
    applyDrafts();
    return;
  }
  setStatus(
    rememberGradeDraftReferences(
      [...drafts.values()],
      "پیش‌نویس نمره بازیابی شد.",
      { recovered: true },
    ),
    "pending",
  );
  applyDrafts();
  if (!db.settings.password || isAuthenticated)
    await flushDrafts().catch(() => {});
}
