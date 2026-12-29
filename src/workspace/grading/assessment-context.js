// A selected assessment is an editing context inside the current academic
// year. Its storage term never becomes the application's active workspace.
const assessmentContext = (() => {
  let selected = null,
    selectionGeneration = 0,
    flushingAssessment = null;
  const fields = new Set([
    "practical",
    "theory",
    "midtermPractical",
    "midtermTheory",
  ]);
  const scopeSuffix = (context) =>
    "-assessment-" +
    context.classroom.id.length +
    "_" +
    context.classroom.id +
    "-" +
    context.lesson.id.length +
    "_" +
    context.lesson.id +
    "-" +
    context.stage;
  const stageField = (context, field) => {
    const annual = globalThis.EduAcademicYearModel?.gradeField(field);
    if (context.period.scope === "academic-year")
      return (
        annual?.slot === context.stage &&
        !(
          annual.field === "practical" &&
          context.lesson.gradingPolicy?.subjectType === "general"
        )
      );
    return (
      fields.has(field) &&
      field.startsWith("midterm") === (context.stage === "midterm") &&
      !(
        context.lesson.gradingPolicy?.subjectType === "general" &&
        ["practical", "midtermPractical"].includes(field)
      )
    );
  };
  const owner = (context) => context.owner;
  const storageKey = (context) =>
    "Edu24.drafts." + context.period.id + "." + owner(context);
  const entryKey = (item) => item.sid + "|" + item.field;
  const parseInput = (context, value) =>
    parseGrade(value, {
      maxDecimals:
        context.lesson.gradingPolicy?.subjectType === "general" ? 6 : 2,
    });
  const draftReferences = (context, items) =>
    Array.from(items, (item) => ({
      ...item,
      assessmentPeriodId: context.period.id,
      assessmentTerm:
        context.period.termKind || academicTermKind(context.period.term),
    }));
  const getClass = (data, schoolId, classId) =>
    data.schools
      .find((school) => school.id === schoolId)
      ?.classes.find((classroom) => classroom.id === classId);
  function check(context, { write = false } = {}) {
    assertWorkspaceReadable();
    if (
      (typeof installationToken === "undefined" ? "" : installationToken) !==
      context.installation
    )
      throw Object.assign(
        Error(
          "اطلاعات در پنجرهٔ دیگری جایگزین شده است؛ صفحه را دوباره باز کنید.",
        ),
        { code: "INSTALLATION_CHANGED" },
      );
    if (
      selected !== context ||
      connection !== context.connection ||
      workspace.id !== context.origin.id ||
      workspace.year !== context.origin.year ||
      (workspace.id === context.period.id &&
        workspace.revision !== context.origin.revision) ||
      periodLoading ||
      resetBusy ||
      connectionRetired
    )
      throw Error(
        "صفحه یا اطلاعات سال تغییر کرده است؛ صفحه را دوباره بارگذاری و پیش‌نویس‌های محفوظ را بررسی کنید.",
      );
    if (write && context.period.closed)
      throw Error(
        "این مرحلهٔ ارزشیابی فقط قابل مشاهده است؛ ابتدا ترم آن را بازگشایی کنید.",
      );
    if (write && (context.stale || !context.authenticated))
      throw Error(
        "اطلاعات یا دسترسی این مرحله تغییر کرده است؛ صفحه را دوباره بارگذاری و پیش‌نویس‌های محفوظ را بررسی کنید.",
      );
  }
  function handles(input) {
    return !!input?.dataset?.assessmentContext;
  }
  function inputContext(input) {
    const context = selected;
    if (!context || input.dataset.assessmentContext !== context.token)
      throw Error(
        "کادر نمره به مرحلهٔ فعلی تعلق ندارد؛ مرحله را دوباره باز کنید.",
      );
    check(context, { write: true });
    if (
      input.dataset.class !== context.classroom.id ||
      input.dataset.lesson !== context.lesson.id ||
      !context.classroom.students.some(
        (student) => student.id === input.dataset.student,
      ) ||
      !stageField(context, input.dataset.field)
    )
      throw Error("دانش‌آموز، درس یا نوع نمرهٔ این مرحله معتبر نیست.");
    return context;
  }
  function showInputState(input, item) {
    input.setAttribute("aria-invalid", item.error ? "true" : "false");
    const note = input.parentElement?.querySelector(".grade-note");
    if (note) {
      const message = item.error || "در انتظار ذخیره";
      if (note.textContent !== message) note.textContent = message;
      const state = item.error ? "error" : "pending";
      if (note.dataset.state !== state) note.dataset.state = state;
    }
    const row = input.closest?.(".assessment-student");
    if (row)
      row.dataset.editState = [...selected.entries.values()].some(
        (entry) => entry.sid === input.dataset.student && entry.error,
      )
        ? "error"
        : "pending";
  }
  function refreshInput(input) {
    const context = selected;
    if (!context || input.dataset.assessmentContext !== context.token) return;
    const item = context.entries.get(
      entryKey({ sid: input.dataset.student, field: input.dataset.field }),
    );
    input.setAttribute("aria-invalid", item?.error ? "true" : "false");
    const note = input.parentElement?.querySelector(".grade-note");
    if (note) {
      const filled = input.value.trim() !== "";
      const message = item
        ? item.error || "در انتظار ذخیره"
        : filled
          ? "ذخیره شد"
          : "";
      if (note.textContent !== message) note.textContent = message;
      note.dataset.state = item
        ? item.error
          ? "error"
          : "pending"
        : filled
          ? "saved"
          : "idle";
    }
  }
  function sameInstallation(context) {
    return (
      !context.abandoned &&
      !resetBusy &&
      !connectionRetired &&
      connection === context.connection &&
      (typeof installationToken === "undefined" ? "" : installationToken) ===
        context.installation
    );
  }
  function ownerVersions(rows, owner) {
    return JSON.stringify(
      [...rows]
        .filter(([key]) => EduGradeDrafts.ownerKey(key) === owner)
        .sort(([a], [b]) => a.localeCompare(b)),
    );
  }
  function localSourceVersions(context) {
    const prefix = "Edu24.drafts." + context.period.id + ".",
      rows = new Map();
    for (const key of Object.keys(localStorage))
      if (key.startsWith(prefix) && key.split(".")[3]?.includes("-assessment"))
        rows.set(key, localStorage.getItem(key));
    return rows;
  }
  function sameDraftIntent(a, b) {
    if (
      !a ||
      !b ||
      a.kind !== b.kind ||
      a.classId !== b.classId ||
      a.lid !== b.lid ||
      entryKey(a) !== entryKey(b)
    )
      return false;
    if (a.remove || b.remove) return a.remove === true && b.remove === true;
    if (a.value === b.value) return true;
    const left = parseGrade(a.value),
      right = parseGrade(b.value);
    return left.ok && right.ok && left.value === right.value;
  }
  function persist(context, { discardEntries } = {}) {
    if (!sameInstallation(context)) return Promise.resolve();
    const generation = context.generation + 1;
    if (!Number.isSafeInteger(generation)) {
      const error = Error(
        "نسخهٔ پیش‌نویس از محدودهٔ معتبر خارج شده است؛ ورودی‌های محفوظ را بررسی کنید.",
      );
      context.persistenceError = error.message;
      draftRecoveryFailed = true;
      setStatus(error.message, "error");
      const operation = Promise.reject(error);
      operation.catch(() => {});
      return operation;
    }
    context.generation = generation;
    const entry = {
      key: storageKey(context),
      workspace: context.period.id,
      owner: owner(context),
      generation,
      entries: discardEntries
        ? []
        : clone(EduGradeDrafts.copyForStorage(context.entries.values())),
      updatedAt: new Date().toISOString(),
    };
    let localFailure = false,
      previousLocal = null;
    try {
      previousLocal = localStorage.getItem(entry.key);
    } catch {}
    if (!discardEntries) {
      try {
        localStorage.setItem(entry.key, JSON.stringify(entry));
      } catch {
        localFailure = true;
      }
    }
    const sourceChanges = discardEntries
      ? recoveredSourceChanges(context, discardEntries, { strict: true })
      : null;
    const targetConnection = context.connection;
    draftWritesPending++;
    const operation = draftWriter
      .catch(() => {})
      .then(async () => {
        if (!sameInstallation(context) || connection !== targetConnection)
          return;
        const tx = targetConnection.transaction(
            ["records", "drafts"],
            "readwrite",
          ),
          done = transactionDone(tx),
          store = tx.objectStore("drafts"),
          epoch = tx
            .objectStore("records")
            .get(
              typeof RESET_RECORD_KEY === "undefined"
                ? "@installation-reset"
                : RESET_RECORD_KEY,
            );
        let persistenceFailure,
          written = false;
        const abort = (error) => {
          persistenceFailure = error;
          try {
            tx.abort();
          } catch {}
        };
        epoch.onsuccess = () => {
          if (
            (epoch.result?.value?.token || "") !== context.installation ||
            !sameInstallation(context)
          ) {
            persistenceFailure = Object.assign(
              Error(
                "اطلاعات سیستم در پنجرهٔ دیگری جایگزین شده است؛ پیش‌نویس قدیمی ثبت نشد.",
              ),
              { code: "INSTALLATION_CHANGED" },
            );
            // A replacement may reuse period IDs and revisions. Do not let
            // this tab's rejected local draft reappear after the next reload.
            try {
              if (localStorage.getItem(entry.key) === JSON.stringify(entry))
                localStorage.removeItem(entry.key);
            } catch {}
            tx.abort();
            return;
          }
          const request = store.get(entry.key);
          request.onsuccess = () => {
            try {
              if (
                discardEntries &&
                (context.generation !== entry.generation ||
                  (request.result &&
                    request.result.generation > entry.generation))
              )
                throw Error(
                  "پیش‌نویس هنگام کنارگذاشتن تغییر کرد؛ ورودی تازه محفوظ ماند.",
                );
              if (
                !request.result ||
                request.result.generation <= entry.generation
              ) {
                store.put(entry);
                written = true;
                sourceChanges?.queue?.({ transaction: tx, abort });
              }
            } catch (error) {
              abort(error);
            }
          };
        };
        try {
          await done;
        } catch (error) {
          throw persistenceFailure || error;
        }
        if (discardEntries && written && sameInstallation(context)) {
          sourceChanges.publish();
          try {
            if (localStorage.getItem(entry.key) === previousLocal)
              localStorage.setItem(entry.key, JSON.stringify(entry));
          } catch {}
        }
        context.persistenceError = "";
        if (localFailure && entry.entries.length)
          setStatus(
            "پیش‌نویس این مرحله در بانک داخلی محفوظ است.",
            "pending",
            captureSaveFeedback({ gradeInput: true }),
          );
        return written;
      })
      .catch((error) => {
        context.persistenceError = error.message;
        draftRecoveryFailed = true;
        setStatus(
          "پیش‌نویس مرحله هنوز پایدار نشده است: " + error.message,
          "error",
        );
        throw error;
      })
      .finally(() => {
        draftWritesPending--;
      });
    draftWriter = operation;
    operation.catch(() => {});
    return operation;
  }
  async function recover(context) {
    const prefix = "Edu24.drafts." + context.period.id + ".",
      rows = new Map(),
      localVersions = new Map(),
      add = (row, expectedKey) => {
        if (expectedKey && row?.key !== expectedKey)
          throw Object.assign(
            Error("کلید پیش‌نویس مرحله معتبر نیست؛ نسخهٔ خام را بررسی کنید."),
            { code: "GRADE_DRAFT_INVALID" },
          );
        if (
          !row?.key?.startsWith(prefix) ||
          !row.key.split(".")[3]?.includes("-assessment")
        )
          return;
        if (
          !Number.isSafeInteger(row.generation) ||
          row.generation < 0 ||
          typeof row.updatedAt !== "string"
        )
          throw Object.assign(
            Error(
              "مشخصات پیش‌نویس مرحله معتبر نیست؛ فایل پشتیبان محفوظ را بررسی کنید.",
            ),
            { code: "GRADE_DRAFT_INVALID" },
          );
        const previous = rows.get(row.key);
        if (
          !previous ||
          previous.generation < row.generation ||
          (previous.generation === row.generation &&
            previous.updatedAt < row.updatedAt)
        )
          rows.set(row.key, row);
      };
    let localKeys = [];
    try {
      localKeys = Object.keys(localStorage);
    } catch {}
    for (const key of localKeys) {
      if (
        !key.startsWith(prefix) ||
        !key.split(".")[3]?.includes("-assessment")
      )
        continue;
      let json;
      try {
        json = localStorage.getItem(key);
      } catch {
        continue;
      }
      localVersions.set(key, json);
      let row;
      try {
        row = JSON.parse(json);
      } catch {
        throw Object.assign(
          Error(
            "متن پیش‌نویس مرحله معتبر نیست؛ فایل پشتیبان محفوظ را بررسی کنید.",
          ),
          { code: "GRADE_DRAFT_INVALID" },
        );
      }
      add(row, key);
    }
    const tx = context.connection.transaction("drafts", "readonly"),
      done = transactionDone(tx),
      saved = await requestPromise(
        tx.objectStore("drafts").index("workspace").getAll(context.period.id),
      );
    await done;
    check(context);
    for (const row of saved) add(row);
    const owners = new Map();
    for (const row of rows.values()) {
      const owner = EduGradeDrafts.ownerKey(row.key);
      if (!owner)
        throw Object.assign(Error("کلید پیش‌نویس مرحله معتبر نیست."), {
          code: "GRADE_DRAFT_INVALID",
        });
      const previous = owners.get(owner);
      if (
        !previous ||
        row.generation > previous.generation ||
        (row.generation === previous.generation &&
          row.updatedAt > previous.updatedAt)
      )
        owners.set(owner, row);
    }
    // An empty newest generation acknowledges its own writer only. A second
    // tab finishing a different cell cannot discard this tab's raw inputs.
    const candidates = [...owners.values()].sort(
      (a, b) =>
        b.generation - a.generation ||
        String(b.updatedAt).localeCompare(String(a.updatedAt)),
    );
    for (const row of candidates)
      if (!Array.isArray(row.entries))
        EduGradeDrafts.assertEntries(row.entries);
    context.generation = Math.max(
      0,
      ...candidates.map((row) => row.generation),
    );
    const suffix = scopeSuffix(context),
      relevant = candidates.filter(
        (row) =>
          row.key.endsWith(suffix) ||
          row.entries.some(
            (item) =>
              item?.classId === context.classroom.id &&
              item?.lid === context.lesson.id &&
              stageField(context, item?.field),
          ),
      ),
      latest = new Map();
    for (const row of relevant) {
      EduGradeDrafts.assertEntries(row.entries);
      for (const original of row.entries) {
        if (
          original.kind !== "k" ||
          original.classId !== context.classroom.id ||
          original.lid !== context.lesson.id ||
          !stageField(context, original.field) ||
          !context.classroom.students.some(
            (student) => student.id === original.sid,
          )
        )
          continue;
        const key = entryKey(original),
          previous = latest.get(key);
        if (
          !previous ||
          String(row.updatedAt) > String(previous.row.updatedAt) ||
          (row.updatedAt === previous.row.updatedAt &&
            row.generation > previous.row.generation)
        )
          latest.set(key, { row, original });
      }
    }
    for (const { original } of latest.values()) {
      const item = clone(original);
      if (item.baseRevision !== context.period.revision || item.review) {
        item.review = true;
        item.error =
          item.baseRevision !== context.period.revision
            ? "دادهٔ این مرحله تغییر کرده است؛ مقدار را بررسی و دوباره وارد کنید."
            : "پیش‌نویس این نمره نیازمند بررسی است. مقدار را دوباره وارد کنید.";
      }
      context.entries.set(entryKey(item), item);
    }
    const persistedVersions = new Map(
      saved.map((row) => [row.key, JSON.stringify(row)]),
    );
    context.recoveredSources = relevant
      .filter((row) => row.entries.length)
      .map((row) => {
        const owner = EduGradeDrafts.ownerKey(row.key);
        return {
          row: clone(row),
          owner,
          persistedVersions: new Map(persistedVersions),
          localVersions: new Map(localVersions),
          persistedOwner: ownerVersions(persistedVersions, owner),
          localOwner: ownerVersions(localVersions, owner),
          acknowledged: clone(
            row.entries.filter((item) =>
              sameDraftIntent(item, latest.get(entryKey(item))?.original),
            ),
          ),
        };
      });
  }
  async function select(kind, stage, identity) {
    const annual =
      kind === "annual" && EduAcademicYearModel.slots.includes(stage);
    if (
      !annual &&
      (!["first", "second"].includes(kind) ||
        !["midterm", "final"].includes(stage))
    )
      throw Error("مرحلهٔ ارزشیابی معتبر نیست.");
    const expectedInstallation =
      typeof installationToken === "undefined" ? "" : installationToken;
    await flush({ strict: true });
    assertWorkspaceReadable();
    const generation = ++selectionGeneration,
      origin = {
        id: workspace.id,
        revision: workspace.revision,
        year: workspace.year,
      },
      targetConnection = connection,
      assertOrigin = () => {
        if (
          (typeof installationToken === "undefined"
            ? ""
            : installationToken) !== expectedInstallation ||
          generation !== selectionGeneration ||
          connection !== targetConnection ||
          workspace.id !== origin.id ||
          workspace.year !== origin.year ||
          workspace.revision !== origin.revision ||
          periodLoading ||
          resetBusy ||
          connectionRetired
        )
          throw Error(
            "صفحه یا سال هنگام انتخاب مرحله تغییر کرد؛ دوباره تلاش کنید.",
          );
      };
    const period = annual
      ? clone(workspace)
      : await ensureAcademicAssessmentTerm(kind);
    assertOrigin();
    if (
      !period ||
      period.year !== origin.year ||
      (annual
        ? period.scope !== "academic-year"
        : (period.termKind || academicTermKind(period.term)) !== kind)
    )
      throw Error("نوبت ارزشیابی متعلق به سال فعال نیست.");
    const snapshot = await readAssessmentSnapshot(
      period.id,
      identity,
      expectedInstallation,
    );
    assertOrigin();
    if (snapshot.period.revision !== period.revision)
      throw Error(
        "اطلاعات مرحله تغییر کرده است؛ انتخاب آن را دوباره انجام دهید.",
      );
    const classroom = getClass(
        snapshot.data,
        identity.schoolId,
        identity.classId,
      ),
      lesson = classroom?.lessons.find((item) => item.id === identity.lessonId);
    if (!lesson || lesson.gradeMode !== "kardanesh")
      throw Error("درس نظری و عملی در مرحلهٔ انتخاب‌شده وجود ندارد.");
    const password = snapshot.data.settings.password;
    if (password && period.id !== workspace.id) {
      const supplied = prompt(
        "برای ورود به نمرات نوبت " +
          (kind === "first" ? "اول" : "دوم") +
          "، رمز همان درس را وارد کنید:",
      );
      if (supplied === null || !(await verifyPassword(supplied, password)))
        throw Error("دسترسی به نمرات این سال تحصیلی تأیید نشد.");
      assertOrigin();
    }
    const context = {
      token: uid(),
      origin,
      connection: targetConnection,
      period: clone(snapshot.period),
      data: snapshot.data,
      classroom,
      lesson,
      schoolId: identity.schoolId,
      stage,
      password,
      authenticated: true,
      entries: new Map(),
      generation: 0,
      owner: documentToken + scopeSuffix({ classroom, lesson, stage }),
      installation: expectedInstallation,
      timer: null,
      persistenceError: "",
    };
    selected = context;
    try {
      await recover(context);
      check(context);
    } catch (error) {
      if (selected === context) {
        context.abandoned = true;
        selected = null;
      }
      throw error;
    }
    if (context.entries.size)
      setStatus(
        rememberGradeDraftReferences(
          draftReferences(context, context.entries.values()),
          "پیش‌نویس این ارزشیابی بازیابی شد.",
          { recovered: true },
        ),
        "pending",
      );
    return context;
  }
  function resolve(classroom, lesson, { refreshClean = false } = {}) {
    const context = selected;
    if (
      !context ||
      context.origin.id !== workspace.id ||
      context.origin.year !== workspace.year ||
      context.classroom.id !== classroom?.id ||
      context.lesson.id !== lesson?.id
    )
      return null;
    if (
      workspace.id === context.period.id &&
      workspace.revision !== context.origin.revision
    ) {
      const cleanLocalAnnualEdit =
        context.period.scope === "academic-year" &&
        workspace.scope === "academic-year" &&
        workspace.revision > context.origin.revision &&
        !workspace.closed &&
        !context.period.closed &&
        !context.stale &&
        context.authenticated &&
        !context.entries.size &&
        !context.persistenceError &&
        !flushingAssessment &&
        !blocked &&
        !periodLoading &&
        context.password === db.settings.password &&
        (!db.settings.password || isAuthenticated) &&
        sameInstallation(context);
      if (cleanLocalAnnualEdit) {
        // Let a fresh editor use the committed course and retain its selected stage.
        if (!refreshClean) return context;
        void dispose({ abandon: true });
        return null;
      }
      workspaceChanged({
        workspace: context.period.id,
        revision: workspace.revision,
      });
    }
    return context;
  }
  function acceptUnrelatedGradeWrite(previous) {
    const context = selected;
    if (
      !context?.entries.size ||
      !previous ||
      context.period.scope !== "academic-year" ||
      context.origin.id !== previous.id ||
      context.origin.revision !== previous.revision ||
      workspace.id !== previous.id ||
      workspace.revision !== previous.revision + 1 ||
      context.connection !== connection ||
      !sameInstallation(context) ||
      workspace.closed ||
      context.password !== db.settings.password ||
      context.persistenceError ||
      context.stale ||
      !context.authenticated ||
      flushingAssessment ||
      blocked ||
      resetBusy ||
      periodLoading ||
      connectionRetired
    )
      return;
    const classroom = getClass(db, context.schoolId, context.classroom.id),
      lesson = classroom?.lessons.find((item) => item.id === context.lesson.id);
    // Only advance across this tab's completed grade write when the parked
    // lesson and its roster are identical to the data the draft was made on.
    if (
      JSON.stringify(lesson) !== JSON.stringify(context.lesson) ||
      JSON.stringify(classroom?.students) !==
        JSON.stringify(context.classroom.students)
    )
      return;
    context.origin.revision = workspace.revision;
    context.period = clone(workspace);
    for (const item of context.entries.values())
      item.baseRevision = workspace.revision;
    persist(context).catch(() => {});
  }
  function cell(classroom, lesson, student, field, { value = null } = {}) {
    const context = resolve(classroom, lesson);
    if (!context)
      return gradeCell(classroom, lesson, student, field, { value });
    const item = context.entries.get(entryKey({ sid: student.id, field })),
      shown = item ? item.value : (value ?? ""),
      locked = readOnly({ dataset: { assessmentContext: context.token } });
    return (
      '<div class="grade-editor"><input type="text" inputmode="decimal" autocomplete="off" dir="ltr" readonly aria-readonly="true" data-grade="1" data-kind="k" data-assessment-context="' +
      esc(context.token) +
      '" data-class="' +
      esc(classroom.id) +
      '" data-lesson="' +
      esc(lesson.id) +
      '" data-student="' +
      esc(student.id) +
      '" data-pod="" data-unit="" data-field="' +
      esc(field) +
      '" aria-invalid="' +
      (item?.error ? "true" : "false") +
      '" value="' +
      esc(shown) +
      '" placeholder="—" aria-label="' +
      esc(student.name + " " + gradeFieldLabel(lesson, field)) +
      '"><button type="button" class="ghost grade-clear no-print" data-clear-grade aria-label="پاک‌کردن نمره"' +
      (locked ? " disabled" : "") +
      '>×</button><small class="grade-note" aria-live="polite" data-state="' +
      (item
        ? item.error
          ? "error"
          : "pending"
        : String(shown).trim() !== ""
          ? "saved"
          : "idle") +
      '">' +
      esc(item ? item.error || "در انتظار ذخیره" : "") +
      "</small></div>"
    );
  }
  function input(input) {
    const context = inputContext(input),
      item = {
        kind: "k",
        baseRevision: context.period.revision,
        classId: context.classroom.id,
        lid: context.lesson.id,
        sid: input.dataset.student,
        pid: "",
        uid: "",
        field: input.dataset.field,
        value: input.value,
        at: new Date().toISOString(),
      },
      parsed = parseInput(context, item.value);
    if (parsed.ok && parsed.normalized !== undefined)
      item.value = input.value = parsed.normalized;
    item.error = parsed.ok ? "" : parsed.message;
    const editing = globalThis.document?.activeElement === input;
    if (editing) EduGradeDrafts.holdEdit(item, input);
    context.entries.set(entryKey(item), item);
    showInputState(input, item);
    persist(context);
    if (!editing) {
      clearTimeout(context.timer);
      if (parsed.ok)
        context.timer = setTimeout(() => flush().catch(() => {}), 180);
    }
  }
  function finish(input) {
    const context = selected;
    if (!context || input.dataset.assessmentContext !== context.token) return;
    const { student: sid, field } = input.dataset;
    EduGradeDrafts.finishEdit(
      context.entries.get(entryKey({ sid, field })),
      input,
    );
  }
  function clear(input) {
    const context = inputContext(input);
    if (!confirm("نمرهٔ همین مرحله پاک شود؟ این تغییر در تاریخچه ثبت می‌شود."))
      return;
    const item = {
      kind: "k",
      baseRevision: context.period.revision,
      classId: context.classroom.id,
      lid: context.lesson.id,
      sid: input.dataset.student,
      pid: "",
      uid: "",
      field: input.dataset.field,
      value: "",
      remove: true,
      error: "",
      at: new Date().toISOString(),
    };
    context.entries.set(entryKey(item), item);
    input.value = "";
    showInputState(input, item);
    persist(context);
    flush().catch(() => {});
  }
  function recoveredSourceChanges(context, entries, { strict = false } = {}) {
    const keys = new Set(entries.map(([key]) => key)),
      ownsEntry = (source, item) =>
        item.kind === "k" &&
        item.classId === context.classroom.id &&
        item.lid === context.lesson.id &&
        stageField(context, item.field) &&
        keys.has(entryKey(item)) &&
        source.acknowledged.some((original) => sameDraftIntent(original, item)),
      sources = (context.recoveredSources || []).filter(
        (source) =>
          source.row.key !== storageKey(context) &&
          source.row.entries.some((item) => ownsEntry(source, item)),
      ),
      consumed = [];
    return {
      queue: sources.length
        ? ({ transaction, abort }) => {
            const store = transaction.objectStore("drafts"),
              request = store.index("workspace").getAll(context.period.id);
            request.onsuccess = () => {
              try {
                const persisted = new Map(
                  request.result.map((row) => [row.key, JSON.stringify(row)]),
                );
                let local;
                try {
                  local = localSourceVersions(context);
                } catch (error) {
                  if (strict) abort(error);
                  return;
                }
                for (const source of sources) {
                  // A new document key is a new owner head too; checking only
                  // the old row could otherwise hide that newer raw input.
                  if (
                    ownerVersions(persisted, source.owner) !==
                      source.persistedOwner ||
                    ownerVersions(local, source.owner) !== source.localOwner
                  )
                    continue;
                  const next = {
                    ...clone(source.row),
                    workspace: context.period.id,
                    generation: source.row.generation + 1,
                    updatedAt: new Date().toISOString(),
                    entries: source.row.entries.filter(
                      (item) => !ownsEntry(source, item),
                    ),
                  };
                  if (!Number.isSafeInteger(next.generation))
                    throw Error(
                      "نسخهٔ پیش‌نویس از محدودهٔ معتبر خارج شده است.",
                    );
                  store.put(next);
                  consumed.push({ source, next });
                }
              } catch (error) {
                abort(error);
              }
            };
          }
        : undefined,
      publish() {
        if (!sameInstallation(context)) return;
        for (const { source, next } of consumed) {
          // IndexedDB's newer row already protects a stale local copy. Updating
          // that copy is best-effort and must not overwrite subsequent input.
          try {
            if (
              ownerVersions(localSourceVersions(context), source.owner) ===
              source.localOwner
            ) {
              const json = JSON.stringify(next);
              localStorage.setItem(next.key, json);
              source.localVersions.set(next.key, json);
              source.localOwner = ownerVersions(
                source.localVersions,
                source.owner,
              );
            }
          } catch {}
          source.row = clone(next);
          source.persistedVersions.set(next.key, JSON.stringify(next));
          source.persistedOwner = ownerVersions(
            source.persistedVersions,
            source.owner,
          );
        }
      },
    };
  }
  async function commit(context, entries) {
    check(context, { write: true });
    const snapshot = await readAssessmentSnapshot(
      context.period.id,
      { schoolId: context.schoolId, classId: context.classroom.id },
      context.installation,
    );
    check(context, { write: true });
    if (
      snapshot.period.revision !== context.period.revision ||
      snapshot.period.closed ||
      snapshot.data.settings.password !== context.password
    ) {
      const error = Error(
        "نمرات یا دسترسی این مرحله در پنجرهٔ دیگری تغییر کرد؛ پیش‌نویس محفوظ است.",
      );
      error.code = "WORKSPACE_CONFLICT";
      throw error;
    }
    const classroom = getClass(
        snapshot.data,
        context.schoolId,
        context.classroom.id,
      ),
      lesson = classroom?.lessons.find((item) => item.id === context.lesson.id);
    if (!lesson || lesson.gradeMode !== "kardanesh")
      throw Error("درس مرحله دیگر وجود ندارد.");
    for (const [, item] of entries) {
      if (
        !classroom.students.some((student) => student.id === item.sid) ||
        !stageField(context, item.field)
      )
        throw Error("هنرجو یا نوع نمرهٔ مرحله تغییر کرده است.");
      const annualField = globalThis.EduAcademicYearModel?.gradeField(
          item.field,
        ),
        grades =
          snapshot.period.scope === "academic-year"
            ? lesson.assessmentScores[annualField.slot]
            : lesson.kardaneshScores || (lesson.kardaneshScores = {}),
        target = writableScoreRecord(grades, item.sid);
      grades[item.sid] = target;
      const field = annualField?.field || item.field;
      if (item.remove) delete target[field];
      else {
        const result = parseInput(context, item.value);
        if (!result.ok) throw Error(result.message);
        target[field] = result.value;
      }
    }
    deriveClass(classroom);
    validateV24({
      ...snapshot.data,
      schools: [
        {
          id: context.schoolId,
          name: snapshot.data.schools.find(
            (school) => school.id === context.schoolId,
          ).name,
          classes: [classroom],
        },
      ],
      masterSchedule: {},
      notHeldSessions: [],
      sessions: [],
    });
    const records = new Map([
        ["meta", JSON.parse(snapshot.records.get("meta"))],
        ["class:" + classroom.id, clone(classroom)],
      ]),
      plan = EduRecordCommitPlan.create(records, snapshot.records),
      annualChanged = [],
      directorySourceUpdates = [],
      draftChanges = recoveredSourceChanges(context, entries);
    if (!plan.changed.length && !plan.removed.length && !draftChanges.queue)
      return snapshot;
    const next = await EduRecordTransaction.commit({
      connection: context.connection,
      expectedInstallation: context.installation,
      workspace: snapshot.period,
      records,
      ...plan,
      action:
        snapshot.period.scope === "academic-year"
          ? "ثبت نمرهٔ ارزشیابی " + context.stage.slice(-1)
          : "ثبت نمرهٔ " +
            (context.stage === "midterm" ? "میان‌ترم " : "پایان‌ترم ") +
            ((snapshot.period.termKind ||
              academicTermKind(snapshot.period.term)) === "first"
              ? "اول"
              : "دوم"),
      keepUndo: true,
      normalizedName,
      academicTermKind,
      annualChanged,
      decodeRecords: decodeWorkspaceRecords,
      historicalRoster,
      directorySourceUpdates,
      queueDraftChanges: draftChanges.queue,
    });
    draftChanges.publish();
    const active =
      sameInstallation(context) &&
      connection === context.connection &&
      workspace.id === snapshot.period.id &&
      workspace.revision === snapshot.period.revision &&
      !resetBusy &&
      !connectionRetired;
    if (active) {
      const liveClass = getClass(db, context.schoolId, classroom.id);
      for (const updated of classroom.lessons) {
        if (updated.usage === "supplemental") continue;
        const liveLesson = liveClass?.lessons.find(
          (item) => item.id === updated.id,
        );
        if (liveLesson) {
          if (snapshot.period.scope === "academic-year")
            liveLesson.assessmentScores = clone(updated.assessmentScores);
          else liveLesson.kardaneshScores = clone(updated.kardaneshScores);
        }
      }
      for (const [key, json] of plan.changed) committed.set(key, json);
      for (const key of plan.removed) committed.delete(key);
      workspace = next;
      context.origin.revision = next.revision;
    }
    for (const [key, json] of plan.changed) snapshot.records.set(key, json);
    snapshot.period = next;
    context.period = clone(next);
    if (sameInstallation(context)) {
      broadcast({ workspace: next.id, revision: next.revision });
      for (const change of annualChanged)
        broadcast({ ...change, annualModular: true });
      scheduleSingleFile();
    }
    return snapshot;
  }
  async function flush({ strict = false, lessonScope = null } = {}) {
    const feedbackScope = captureSaveFeedback({ gradeInput: true });
    while (flushingAssessment) {
      await flushingAssessment;
      if (!lessonScope) {
        if (strict && selected?.entries.size)
          throw Error("ورودی ذخیره‌نشدهٔ مرحله را بررسی کنید.");
        return;
      }
    }
    const context = selected;
    if (
      !context?.entries.size ||
      (lessonScope &&
        (context.classroom.id !== lessonScope.classId ||
          context.lesson.id !== lessonScope.lessonId))
    )
      return;
    clearTimeout(context.timer);
    if (strict) {
      const entries = [...context.entries.values()];
      const review = entries.filter((item) => item.review);
      if (review.length) {
        const error = Error(
          "ابتدا پیش‌نویس نامعتبر یا نیازمند بررسی این مرحله را اصلاح کنید.",
        );
        if (lessonScope)
          error.gradeDraftItems = draftReferences(context, review);
        throw error;
      }
      const invalid = entries.filter(
        (item) => !item.remove && !parseInput(context, item.value).ok,
      );
      if (invalid.length)
        throw Object.assign(
          Error(
            "نمرهٔ نامعتبر یا خالی را اصلاح کنید یا با آیکن پاک‌کن حذف کنید.",
          ),
          {
            gradeDraftItems: draftReferences(context, invalid),
          },
        );
    }
    const entries = [...context.entries].filter(
      ([, item]) =>
        !item.review &&
        (strict || !EduGradeDrafts.isEditing(item)) &&
        (item.remove || parseInput(context, item.value).ok),
    );
    if (!entries.length) return;
    check(context, { write: true });
    busy++;
    paintStatus(feedbackScope);
    const operation = writer
      .catch(() => {})
      .then(() => commit(context, entries));
    writer = operation;
    flushingAssessment = operation
      .then(async (snapshot) => {
        context.period = clone(snapshot.period);
        context.data = snapshot.data;
        context.classroom = getClass(
          snapshot.data,
          context.schoolId,
          context.classroom.id,
        );
        context.lesson = context.classroom.lessons.find(
          (item) => item.id === context.lesson.id,
        );
        for (const [key, item] of entries)
          if (context.entries.get(key) === item) context.entries.delete(key);
        for (const item of context.entries.values())
          item.baseRevision = context.period.revision;
        await persist(context);
        if (selected === context) {
          setStatus(
            context.entries.size
              ? "برخی ورودی‌های مرحله هنوز کامل نیستند."
              : "نمرات این مرحله ذخیره شدند.",
            context.entries.size ? "pending" : "saved",
            feedbackScope,
          );
          refreshGradeResults(entries.map(([, item]) => item));
        }
      })
      .catch(async (error) => {
        for (const [, item] of entries) {
          item.error = "ذخیره نشد: " + error.message;
          if (
            ["WORKSPACE_CONFLICT", "INSTALLATION_CHANGED"].includes(error.code)
          )
            item.review = true;
        }
        await persist(context).catch(() => {});
        if (selected === context) {
          setStatus(
            "نمرات این مرحله ذخیره نشدند؛ پیش‌نویس محفوظ است. " + error.message,
            "error",
            feedbackScope,
          );
          apply();
        }
        throw error;
      })
      .finally(() => {
        busy--;
        paintStatus(feedbackScope, { completed: true });
        flushingAssessment = null;
      });
    await flushingAssessment;
    if (strict && context.entries.size) {
      const error = Error("ورودی ذخیره‌نشدهٔ مرحله را بررسی کنید.");
      if (lessonScope)
        error.gradeDraftItems = draftReferences(
          context,
          context.entries.values(),
        );
      throw error;
    }
    if (
      [...context.entries.values()].some(
        (item) =>
          !item.review &&
          !EduGradeDrafts.isEditing(item) &&
          (item.remove || parseInput(context, item.value).ok),
      )
    )
      context.timer = setTimeout(() => flush().catch(() => {}), 180);
  }
  function apply() {
    const context = selected;
    if (!context) return;
    for (const input of document.querySelectorAll(
      "[data-assessment-context]",
    )) {
      if (input.dataset.assessmentContext !== context.token) continue;
      const item = context.entries.get(
        entryKey({ sid: input.dataset.student, field: input.dataset.field }),
      );
      if (item) {
        input.value = item.value;
        showInputState(input, item);
      }
    }
  }
  async function dispose({ discard = false, abandon = false } = {}) {
    if (!selected) return;
    if (abandon) {
      selected.abandoned = true;
      clearTimeout(selected.timer);
      selected = null;
      selectionGeneration++;
      return;
    }
    if (!discard) await flush({ strict: true });
    const context = selected;
    clearTimeout(context.timer);
    if (discard) {
      const entries = [...context.entries];
      if (!(await persist(context, { discardEntries: entries })))
        throw Error("کنارگذاشتن پیش‌نویس کامل نشد؛ ورودی‌ها محفوظ‌اند.");
      if (selected !== context || !sameInstallation(context))
        throw Object.assign(
          Error("زمینهٔ مرحله تغییر کرد؛ ورودی‌های جدید دست‌نخورده ماندند."),
          { code: "ASSESSMENT_CONTEXT_CHANGED" },
        );
      for (const [key, item] of entries)
        if (context.entries.get(key) === item) context.entries.delete(key);
      if (context.entries.size)
        throw Error(
          "ورودی تازه‌ای ثبت شده است؛ پیش‌نویس باقی‌مانده را بررسی کنید.",
        );
    }
    selected = null;
    selectionGeneration++;
  }
  function readOnly(input) {
    const context = selected;
    return (
      !context ||
      input?.dataset?.assessmentContext !== context.token ||
      context.period.closed ||
      (workspace.id === context.period.id &&
        workspace.revision !== context.origin.revision) ||
      context.stale ||
      !context.authenticated ||
      blocked ||
      resetBusy ||
      connectionRetired ||
      periodLoading
    );
  }
  function workspaceChanged(message) {
    const context = selected;
    if (
      !context ||
      (message?.workspace && message.workspace !== context.period.id) ||
      (message?.revision && message.revision <= context.period.revision)
    )
      return;
    context.stale = true;
    context.authenticated = false;
    for (const item of context.entries.values()) {
      item.review = true;
      item.error =
        typeof message === "string"
          ? message
          : "اطلاعات این مرحله در پنجرهٔ دیگری تغییر کرده است؛ پیش‌نویس نیازمند بررسی است.";
    }
    if (context.entries.size) persist(context);
    apply();
  }
  function snapshot() {
    if (!selected?.entries.size) return null;
    return clone({
      key: storageKey(selected),
      workspace: selected.period.id,
      owner: owner(selected),
      generation: selected.generation,
      entries: EduGradeDrafts.copyForStorage(selected.entries.values()),
      updatedAt: new Date().toISOString(),
    });
  }
  return Object.freeze({
    handles,
    select,
    resolve,
    cell,
    input,
    finish,
    clear,
    refreshInput,
    flush,
    apply,
    acceptUnrelatedGradeWrite,
    dispose,
    readOnly,
    workspaceChanged,
    snapshot,
    hasDraftReference(item) {
      return (
        !!selected &&
        selected.period.id === item.assessmentPeriodId &&
        selected.origin.id === workspace.id &&
        sameInstallation(selected) &&
        selected.classroom.id === item.classId &&
        selected.lesson.id === item.lid &&
        stageField(selected, item.field) &&
        selected.entries.has(entryKey(item))
      );
    },
    persist: () => (selected ? persist(selected) : Promise.resolve()),
    hasDrafts: () => !!selected?.entries.size,
    get pending() {
      return selected?.entries.size || 0;
    },
  });
})();
