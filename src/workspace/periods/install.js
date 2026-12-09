function validateAcademicTransition(rows, year, term) {
  if (!["اول", "دوم"].includes(term))
    throw Error("هر سال تحصیلی فقط سال تحصیلی دارد.");
  const kind = academicTermKind(term);
  const sameYear = rows.filter((row) => row.year === year);
  if (
    sameYear.some(
      (row) => (row.termKind || academicTermKind(row.term)) === kind,
    )
  )
    throw Error("این سال تحصیلی از سال تحصیلی قبلاً شروع شده است.");
  if (kind === "first") {
    if (
      sameYear.some(
        (row) => (row.termKind || academicTermKind(row.term)) === "second",
      )
    )
      throw Error("این سال نوبت دوم دارد؛ نوبت اول تکراری نسازید.");
    return null;
  }
  const first = sameYear.filter(
    (row) => (row.termKind || academicTermKind(row.term)) === "first",
  );
  if (first.length !== 1)
    throw Error(
      "برای شروع نوبت دوم، باید یک نوبت اول مشخص در همین سال وجود داشته باشد.",
    );
  if (!first[0].closed)
    throw Error(
      "ابتدا نوبت اول همین سال را ببندید؛ سپس نوبت دوم را شروع کنید.",
    );
  return first[0];
}
function remapReportNoteKey(key, target, mapping) {
  const segments = key.split("|");
  segments[0] = target;
  if (segments[1] === "annual" && segments[2].startsWith("academic-year:")) {
    const refs = segments[2].split(":");
    for (let i = 1; i < refs.length; i++)
      if (mapping.has(refs[i])) refs[i] = mapping.get(refs[i]);
    segments[2] = refs.join(":");
  }
  return segments.join("|");
}
function recoveryPeriodTerm(term, marker) {
  const suffix = " — بازیابی " + marker;
  return (
    term
      .slice(0, Math.max(0, 60 - suffix.length))
      .replace(/[\uD800-\uDBFF]$/, "") + suffix
  );
}
function academicTermKind(term) {
  const base = String(term || "").split(" — بازیابی ")[0];
  return { اول: "first", دوم: "second", تابستان: "summer" }[base] || null;
}
async function installWorkspace(data, details) {
  details.assertCurrent?.();
  const id = details.id || uid(),
    now = new Date().toISOString(),
    source = details.source
      ? { id: details.source.id, revision: details.source.revision }
      : null;
  const catalog = {
    id,
    year: EduAcademicYear.normalize(details.year ?? data.settings.academicYear),
    term: details.term || data.settings.academicTerm || "نامشخص",
    termKind:
      details.termKind ||
      academicTermKind(details.term || data.settings.academicTerm),
    revision: 1,
    closed: false,
    createdAt: now,
    updatedAt: now,
  };
  const installed = clone(data);
  installed.settings.academicYear = catalog.year;
  if (data.schemaVersion === 27) {
    catalog.scope = "academic-year";
    delete catalog.term;
    delete catalog.termKind;
    delete installed.settings.academicTerm;
  } else installed.settings.academicTerm = catalog.term;
  validateV24(installed);
  const records = collectRecords(installed);
  const tx = connection.transaction(["records", "catalog"], "readwrite"),
    done = transactionDone(tx);
  let duplicate = false,
    queueError;
  const abortQueue = (error) => {
    queueError = error;
    try {
      tx.abort();
    } catch (ignore) {}
  };
  try {
    const store = tx.objectStore("catalog"),
      existing = store.getAll();
    existing.onsuccess = () => {
      try {
        details.assertCurrent?.();
        if (
          (details.newAcademicYear || catalog.scope === "academic-year") &&
          existing.result.some((row) => row.year === catalog.year)
        )
          throw Error(
            "این سال در پنجرهٔ دیگری ایجاد شده است؛ فهرست سال‌ها را بازخوانی کنید.",
          );
        // The copied roster and course definitions must still belong to the
        // exact source snapshot. Checking only after insertion is too late.
        if (source || details.requireSequence) {
          const liveSource = existing.result.find(
            (row) => row.id === source?.id,
          );
          if (
            !source ||
            typeof source.id !== "string" ||
            !Number.isSafeInteger(source.revision) ||
            source.revision < 1 ||
            !liveSource ||
            liveSource.revision !== source.revision
          ) {
            const error = Error(
              "اطلاعات نوبت مبدأ هنگام ساخت نوبت جدید تغییر کرده است؛ هیچ نوبتی ساخته نشد. فرم را دوباره باز کنید.",
            );
            error.code = "WORKSPACE_CONFLICT";
            throw error;
          }
        }
        if (
          existing.result.some(
            (row) =>
              row.year === catalog.year &&
              ((catalog.termKind &&
                (row.termKind || academicTermKind(row.term)) ===
                  catalog.termKind) ||
                normalizedName(row.term) === normalizedName(catalog.term)),
          )
        ) {
          duplicate = true;
          tx.abort();
          return;
        }
        if (details.assessmentSource) {
          const source = existing.result.find(
            (row) => row.id === details.assessmentSource.id,
          );
          if (
            !source ||
            source.year !== catalog.year ||
            source.revision !== details.assessmentSource.revision ||
            source.year !== details.assessmentSource.year
          )
            throw Error(
              "اطلاعات سال هنگام آماده‌سازی مرحله تغییر کرد؛ مرحلهٔ جدید ساخته نشد.",
            );
        }
        if (details.requireSequence) {
          const first = validateAcademicTransition(
            existing.result,
            catalog.year,
            catalog.term,
          );
          if (first && first.revision !== details.firstRevision)
            throw Error("نوبت اول هنگام شروع نوبت دوم تغییر کرده است.");
        }
        store.add(catalog);
        for (const [logical, value] of records)
          tx.objectStore("records").put({
            key: id + "|" + logical,
            workspace: id,
            logical,
            value,
          });
      } catch (error) {
        abortQueue(error);
      }
    };
  } catch (error) {
    abortQueue(error);
  }
  try {
    await done;
  } catch (error) {
    if (duplicate)
      throw Error("ترم دیگری با همین سال و عنوان نوبت وجود دارد.", {
        cause: error,
      });
    throw queueError || error;
  }
  return catalog;
}
