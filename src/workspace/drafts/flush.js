async function flushDrafts({ strict = false } = {}) {
  const feedbackScope = captureSaveFeedback({ gradeInput: true });
  if (resetBusy || connectionRetired)
    throw Error("ثبت هنگام پاک‌سازی یا تغییر بانک متوقف است.");
  await assessmentContext.flush({ strict });
  clearTimeout(draftTimer);
  if (flushing) {
    await flushing;
    if (strict && drafts.size)
      throw Error("نمره ذخیره‌نشده یا نامعتبر وجود دارد.");
    return;
  }
  const invalid = [...drafts.values()].filter(
    (x) => !x.remove && !parseDraft(x).ok,
  );
  if (strict && [...drafts.values()].some((x) => x.review))
    throw Error("پیش‌نویس تعارض نیازمند بررسی و تأیید است.");
  if (strict && invalid.length)
    throw Error(
      "ابتدا ورودی نامعتبر یا خالی را اصلاح کنید یا با دکمه پاک‌کردن حذف کنید.",
    );
  const entries = [...drafts.entries()].filter(
    ([, x]) => !x.review && (x.remove || parseDraft(x).ok),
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
        let target;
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
            const bank = l.assessmentScores?.[annualField.slot];
            if (!bank) throw Error("بانک ارزشیابی موجود نیست.");
            target = writableScoreRecord(bank, item.sid);
            bank[item.sid] = target;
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
            target = writableScoreRecord(
              l.kardaneshScores || (l.kardaneshScores = {}),
              item.sid,
            );
            l.kardaneshScores[item.sid] = target;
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
          pod.podScores = pod.podScores || {};
          target = writableScoreRecord(pod.podScores, item.sid);
          pod.podScores[item.sid] = target;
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
          unit.competencyScores ||= {};
          target = writableScoreRecord(unit.competencyScores, item.sid);
          unit.competencyScores[item.sid] = target;
        } else {
          if (l.gradingPolicy)
            throw Error("نمرات رسمی را در فرم قواعد درس ثبت کنید.");
          if (!["m", "p"].includes(item.field))
            throw Error("نوع نمره واحد نامعتبر است.");
          const unit = l.poudmans
            .find((p) => p.id === item.pid)
            ?.units.find((u) => u.id === item.uid);
          if (!unit) throw Error("واحد پیش‌نویس موجود نیست.");
          target = writableScoreRecord(
            unit.unitScores || (unit.unitScores = {}),
            item.sid,
          );
          unit.unitScores[item.sid] = target;
        }
        const targetField = annualField?.field || item.field;
        if (item.remove) delete target[targetField];
        else {
          const parsed = parseDraft(item);
          if (!parsed.ok) throw Error(parsed.message);
          target[targetField] = parsed.value;
        }
      }
      await saveDBV24(
        { classId, action: "ثبت نمره (" + c.name + ")" },
        { feedbackScope },
      );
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
  if (drafts.size && [...drafts.values()].some((x) => !x.error && !x.review))
    draftTimer = setTimeout(() => flushDrafts().catch(() => {}), 180);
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
  setStatus("پیش‌نویس ویرایش قبلی بازیابی شد.", "pending");
  applyDrafts();
  if (!db.settings.password || isAuthenticated)
    await flushDrafts().catch(() => {});
}
