function finalReportData() {
  const classes = [],
    missing = [];
  const independent = workspace.scope === "academic-year";
  for (const school of db.schools)
    for (const c of school.classes) {
      const archivedStudents = independent ? c.archivedStudents || [] : [],
        archivedIds = new Set(archivedStudents.map((student) => student.id)),
        people = [...getSortedStudents(c), ...archivedStudents];
      const students = people.flatMap((st) => {
        const archived = archivedIds.has(st.id);
        const lessons = c.lessons.flatMap((l) => {
          if (l.usage === "supplemental") return [];
          const result = calcV24(c, l, st.id),
            modular = l.gradingPolicy?.method === "modular",
            unitBased = EduPolicy.unitBased(l.gradingPolicy);
          const assessments =
            l.gradeMode === "kardanesh"
              ? independent
                ? { version: 2, stages: result.components }
                : {
                    version: 1,
                    midterm: assessmentResult(l, st.id, "midterm"),
                    final: assessmentResult(l, st.id, "final"),
                  }
              : null;
          if (!archived && assessments)
            for (const [stage, r] of assessments.version === 2
              ? assessments.stages.map((r, index) => [
                  "ارزشیابی " + (index + 1),
                  r,
                ])
              : [
                  ["میان‌ترم", assessments.midterm],
                  ["پایان‌ترم", assessments.final],
                ]) {
              if (
                l.gradingPolicy?.subjectType !== "general" &&
                r.practical === null
              )
                missing.push(
                  c.name +
                    " / " +
                    st.name +
                    " / " +
                    l.name +
                    " / " +
                    stage +
                    " / عملی",
                );
              if (r.theory === null)
                missing.push(
                  c.name +
                    " / " +
                    st.name +
                    " / " +
                    l.name +
                    " / " +
                    stage +
                    " / تئوری",
                );
            }
          // The first term freezes progress without ending annual modules.
          const annualModuleInProgress =
            !independent &&
            modular &&
            (workspace.termKind || academicTermKind(workspace.term)) ===
              "first";
          if (!archived && unitBased && !annualModuleInProgress)
            for (const module of result.modules) {
              if (!module.units.length)
                missing.push(
                  c.name +
                    " / " +
                    st.name +
                    " / " +
                    l.name +
                    " / " +
                    module.name,
                );
              for (const unit of module.units)
                if (!unit.complete)
                  missing.push(
                    c.name +
                      " / " +
                      st.name +
                      " / " +
                      l.name +
                      " / " +
                      module.name +
                      " / " +
                      unit.name,
                  );
            }
          if (!archived && independent && modular && !unitBased) {
            const incomplete = result.modules.filter(
              (module) => !module.complete,
            );
            if (!result.modules.length)
              missing.push(c.name + " / " + st.name + " / " + l.name);
            for (const module of incomplete)
              missing.push(
                c.name + " / " + st.name + " / " + l.name + " / " + module.name,
              );
          }
          const hasIndependentResults = independent && (assessments || modular),
            summary =
              !independent && modular && !unitBased
                ? EduPolicy.moduleAggregate(result.modules)
                : result;
          if (
            !archived &&
            !unitBased &&
            !annualModuleInProgress &&
            !hasIndependentResults &&
            summary.final === null &&
            summary.passed !== false
          )
            missing.push(c.name + " / " + st.name + " / " + l.name);
          const lesson = {
            id: l.id,
            name: l.name,
            mode: l.gradeMode,
            ...(unitBased
              ? { unitBased: true, complete: result.complete }
              : {}),
            ...(assessments ? { assessments } : {}),
            policy: l.gradingPolicy ? clone(l.gradingPolicy) : null,
            courseInfo: EduPolicy.identity(l, workspace.year),
            modules:
              result.modules?.map((module) => {
                if (unitBased) return clone(module);
                const pod = l.poudmans.find((item) => item.id === module.id),
                  inputs = ownScoreRecord(pod?.podScores, st.id);
                return {
                  ...clone(module),
                  inputs: { m: inputs.m ?? null, c: inputs.c ?? null },
                };
              }) || null,
            reason: hasIndependentResults ? "" : summary.reason || "",
            teacher: l.teacher || "",
            practical: result.practical ?? null,
            theory: result.theory ?? null,
            mostamar: result.avgM,
            payani: result.avgP,
            final: hasIndependentResults ? null : summary.final,
            passed: hasIndependentResults ? null : (summary.passed ?? null),
          };
          return archived && !EduFrozenReportValidator.hasRecordedGrades(lesson)
            ? []
            : [lesson];
        });
        if (archived && !lessons.length) return [];
        const averagedLessons = lessons.filter((lesson) => !lesson.unitBased);
        return [
          {
            id: st.id,
            name: st.name,
            code: st.code || "",
            ...(archived ? { membership: "archived" } : {}),
            lessons,
            average:
              !independent &&
              averagedLessons.length &&
              averagedLessons.every((l) => l.final !== null)
                ? averagedLessons.reduce((n, l) => n + l.final, 0) /
                  averagedLessons.length
                : null,
          },
        ];
      });
      if (
        c.students.length &&
        !c.lessons.some((lesson) => lesson.usage !== "supplemental")
      )
        missing.push(c.name + " / بدون درس");
      classes.push({ school: school.name, name: c.name, students });
    }
  if (!classes.some((c) => c.students.length))
    missing.push("دانش‌آموزی برای صدور کارنامه وجود ندارد.");
  return { classes, missing };
}

async function finalizePeriod() {
  assertWorkspaceReadable();
  assertEntityWritable();
  const origin = workspace.id,
    database = connection,
    sourceInstallation = installationToken;
  const assertInstallation = (token) => {
    if (token !== sourceInstallation)
      throw Object.assign(
        Error(
          "سال تحصیلی یا اتصال بانک هنگام بستن تغییر کرد؛ دوباره تلاش کنید.",
        ),
        {
          code: "INSTALLATION_CHANGED",
        },
      );
  };
  if (fileMode)
    throw Error(
      "این عملیات را در نسخه نصب‌شده برنامه یا نشانی HTTPS آن انجام دهید.",
    );
  await flushDrafts({ strict: true });
  await writer.catch(() => {});
  if (workspace.id !== origin || connection !== database)
    throw Error(
      "سال تحصیلی یا اتصال بانک هنگام بستن تغییر کرد؛ دوباره تلاش کنید.",
    );
  assertInstallation(installationToken);
  const context = captureWorkspaceContext();
  const report = finalReportData();
  if (report.missing.length) {
    handleError(
      Error(
        "بستن سال تحصیلی ممکن نیست؛ نمرات ناقص: " +
          report.missing.slice(0, 10).join(" | ") +
          (report.missing.length > 10 ? " و موارد دیگر" : ""),
      ),
    );
    return;
  }
  const term =
    workspace.termKind === "first"
      ? "اول"
      : workspace.termKind === "second"
        ? "دوم"
        : workspace.term;
  if (
    !confirm(
      workspace.scope === "academic-year"
        ? "سال تحصیلی " + workspace.year + " بسته و کارنامهٔ ثابت ثبت شود؟"
        : "نوبت " +
            term +
            " سال تحصیلی " +
            workspace.year +
            " بسته و کارنامه ثابت آن ثبت شود؟",
    )
  )
    return;
  const assertFinalizationCurrent = () => {
    assertWorkspaceContext(context, { write: true });
    assertInstallation(installationToken);
    if (connection !== database)
      throw Error(
        "اتصال بانک هنگام بستن سال تحصیلی تغییر کرد؛ دوباره تلاش کنید.",
      );
    if (busy || drafts.size || assessmentContext.hasDrafts())
      throw Error(
        "ویرایش تازه‌ای هنگام بستن سال تحصیلی ایجاد شد؛ ابتدا آن را ذخیره و دوباره تلاش کنید.",
      );
  };
  assertFinalizationCurrent();
  const at = new Date().toISOString(),
    snapshot = {
      id: uid(),
      workspace: context.id,
      year: workspace.year,
      vocationalTheoryMinimum: 10,
      ...(workspace.scope === "academic-year"
        ? {
            scope: "academic-year",
            gradeAggregation: "none",
            assessmentRounding: "truncate-2",
            ...(report.classes.some((c) =>
              c.students.some((student) => student.membership === "archived"),
            )
              ? { studentCoverage: "active-and-archived-grades" }
              : {}),
          }
        : { term: workspace.term }),
      at,
      classes: report.classes,
    };
  validateFrozenReport(snapshot);
  let finalizedWorkspace;
  let finalizationError;
  const tx = database.transaction(
      ["catalog", "records", "reports", "events", "undo"],
      "readwrite",
    ),
    done = transactionDone(tx);
  const request = tx.objectStore("catalog").get(context.id),
    epoch = tx.objectStore("records").get(RESET_RECORD_KEY);
  let remaining = 2;
  const finalize = () => {
    if (--remaining) return;
    try {
      assertFinalizationCurrent();
      assertInstallation(epoch.result?.value?.token || "");
      if (
        !request.result ||
        request.result.closed ||
        request.result.revision !== context.revision ||
        workspace.id !== context.id ||
        workspace.revision !== context.revision
      ) {
        tx.abort();
        return;
      }
      finalizedWorkspace = {
        ...request.result,
        closed: true,
        closedAt: at,
        ...(snapshot.scope === "academic-year"
          ? { closedReportId: snapshot.id }
          : {}),
        revision: EduRevision.next(request.result.revision),
      };
      tx.objectStore("catalog").put(finalizedWorkspace);
      tx.objectStore("reports").put(snapshot);
      tx.objectStore("undo").delete(context.id);
      tx.objectStore("events").add({
        workspace: context.id,
        at,
        revision: finalizedWorkspace.revision,
        action: "بستن سال تحصیلی و ثبت کارنامه ثابت",
        changes: [],
      });
    } catch (error) {
      finalizationError = error;
      tx.abort();
    }
  };
  request.onsuccess = finalize;
  epoch.onsuccess = finalize;
  try {
    await done;
  } catch (error) {
    throw finalizationError || error;
  }
  if (installationToken !== sourceInstallation) return;
  broadcast({
    workspace: context.id,
    revision: finalizedWorkspace.revision,
  });
  if (workspace.id !== context.id || workspace.revision !== context.revision)
    return;
  workspace =
    snapshot.scope === "academic-year"
      ? {
          ...finalizedWorkspace,
          assessmentRounding: snapshot.assessmentRounding,
          vocationalTheoryMinimum: snapshot.vocationalTheoryMinimum,
        }
      : finalizedWorkspace;
  await assessmentContext.dispose({ abandon: true });
  await openPeriods();
  render();
}

async function reopenPeriod() {
  assertWorkspaceReadable();
  if (fileMode)
    throw Error(
      "این عملیات را در نسخه نصب‌شده برنامه یا نشانی HTTPS آن انجام دهید.",
    );
  if (!workspace.closed) return;
  if (
    !confirm(
      "سال تحصیلی جاری بازگشایی شود؟ کارنامه ثابت قبلی حفظ می‌شود و تغییرات جدید جدا ثبت می‌شوند.",
    )
  )
    return;
  const context = captureWorkspaceContext();
  let reopenedWorkspace;
  const tx = connection.transaction(["catalog", "events"], "readwrite"),
    done = transactionDone(tx),
    request = tx.objectStore("catalog").get(context.id);
  let reopeningError;
  request.onsuccess = () => {
    if (
      !request.result ||
      !request.result.closed ||
      request.result.revision !== context.revision ||
      workspace.id !== context.id ||
      workspace.revision !== context.revision
    ) {
      tx.abort();
      return;
    }
    try {
      reopenedWorkspace = {
        ...request.result,
        closed: false,
        revision: EduRevision.next(request.result.revision),
      };
      delete reopenedWorkspace.closedReportId;
      tx.objectStore("catalog").put(reopenedWorkspace);
      tx.objectStore("events").add({
        workspace: context.id,
        at: new Date().toISOString(),
        revision: reopenedWorkspace.revision,
        action: "بازگشایی سال تحصیلی؛ کارنامه ثابت پیشین محفوظ است",
        changes: [],
      });
    } catch (error) {
      reopeningError = error;
      tx.abort();
    }
  };
  try {
    await done;
  } catch (error) {
    throw reopeningError || error;
  }
  broadcast({
    workspace: context.id,
    revision: reopenedWorkspace.revision,
  });
  if (workspace.id !== context.id || workspace.revision !== context.revision)
    return;
  workspace = reopenedWorkspace;
  await assessmentContext.dispose({ abandon: true });
  await openPeriods();
  render();
}
