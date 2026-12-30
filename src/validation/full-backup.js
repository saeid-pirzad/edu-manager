"use strict";

// Validates full-backup structure. Domain validators are explicit dependencies;
// this module does not access DOM, live workspace state or IndexedDB.
globalThis.EduFullBackupValidator = Object.freeze({
  create({
    backupStores,
    assertSafeDataTree,
    isDataObject,
    isSafeRecordId,
    validateReportNotes,
    decodeWorkspaceRecords,
    validateFrozenReport,
    normalizeDB,
    validatedUndoCandidate,
    isSupportedGradeDraft,
  }) {
    function hasSupplementalData(value) {
      const pending = [value],
        seen = new WeakSet();
      while (pending.length) {
        const item = pending.pop();
        if (!item || typeof item !== "object" || seen.has(item)) continue;
        seen.add(item);
        if (
          item.usage === "supplemental" ||
          Object.hasOwn(item, "scheduledLessonId") ||
          Object.hasOwn(item, "scheduledLessonName")
        )
          return true;
        for (const child of Object.values(item)) pending.push(child);
      }
      return false;
    }
    // Canonicalize only declared year fields on a detached copy. This is also
    // used by startup migration without rewriting grades or historical events.
    function normalizeYears(value) {
      assertSafeDataTree(value);
      const candidate = structuredClone(value),
        pending = [{ kind: "installation", value: candidate }],
        seen = new WeakSet();
      const yearField = (object, key) => {
        if (isDataObject(object) && object[key] !== undefined)
          object[key] = EduAcademicYear.normalize(object[key]);
      };
      const lessonYears = (lesson, frozen = false) => {
        if (!isDataObject(lesson)) return;
        yearField(lesson.courseInfo, "year");
        yearField(frozen ? lesson.policy : lesson.gradingPolicy, "year");
      };
      const classYears = (classroom) => {
        if (Array.isArray(classroom?.lessons))
          for (const lesson of classroom.lessons) lessonYears(lesson);
      };
      const recordYears = (logical, record) => {
        if (logical === "meta") yearField(record?.settings, "academicYear");
        else if (typeof logical === "string" && logical.startsWith("class:"))
          classYears(record);
      };
      while (pending.length) {
        const job = pending.pop(),
          item = job.value;
        if (!isDataObject(item) || seen.has(item)) continue;
        seen.add(item);
        if (job.kind === "database") {
          yearField(item.settings, "academicYear");
          if (Array.isArray(item.schools))
            for (const school of item.schools)
              if (Array.isArray(school?.classes))
                for (const classroom of school.classes) classYears(classroom);
          continue;
        }
        if (job.kind === "report") {
          yearField(item, "year");
          if (Array.isArray(item.classes))
            for (const classroom of item.classes)
              if (Array.isArray(classroom?.students))
                for (const student of classroom.students)
                  if (Array.isArray(student?.lessons))
                    for (const lesson of student.lessons)
                      lessonYears(lesson, true);
          continue;
        }
        const stores = item.stores;
        if (!isDataObject(stores)) continue;
        if (Object.hasOwn(item, "deputyExportIdentity")) {
          if (!globalThis.EduDeputyExportIdentity)
            throw Error("خواندن مشخصات فرستندهٔ پشتیبان در دسترس نیست.");
          item.deputyExportIdentity =
            globalThis.EduDeputyExportIdentity.normalize(
              item.deputyExportIdentity,
            );
        }
        if (Array.isArray(stores.catalog))
          for (const period of stores.catalog) yearField(period, "year");
        if (Array.isArray(stores.records))
          for (const record of stores.records)
            recordYears(record?.logical, record?.value);
        if (Array.isArray(stores.undo))
          for (const undo of stores.undo)
            if (Array.isArray(undo?.before))
              for (const before of undo.before)
                recordYears(before?.key, before?.value);
        if (Array.isArray(stores.reports))
          for (const report of stores.reports)
            pending.push({ kind: "report", value: report });
        if (Array.isArray(stores.backups))
          for (const backup of stores.backups) {
            if (isDataObject(backup?.db))
              pending.push({ kind: "database", value: backup.db });
            if (backup?.full?.format === "EduManager.FullBackup")
              pending.push({ kind: "installation", value: backup.full });
          }
      }
      return candidate;
    }
    function validateCanonicalFullBackup(value) {
      if (
        value?.format !== "EduManager.FullBackup" ||
        ![1, 2, 3].includes(value.version) ||
        ![25, 26, 27].includes(value.schemaVersion) ||
        (value.version === 3) !== (value.schemaVersion === 27)
      )
        throw Error("ساختار پشتیبان کامل پشتیبانی نمی‌شود.");
      assertSafeDataTree(value);
      for (const name of backupStores)
        if (!Array.isArray(value.stores?.[name]))
          throw Error("بخش پشتیبان ناقص است: " + name);
      // Older deliveries declared only the database schema. New deliveries
      // also identify frozen report rules that a reader must implement.
      if (value.requiredFeatures !== undefined) {
        const features = value.requiredFeatures;
        if (
          !Array.isArray(features) ||
          new Set(features).size !== features.length ||
          features.some((feature) => typeof feature !== "string")
        )
          throw Error("فهرست قابلیت‌های موردنیاز پشتیبان معتبر نیست.");
        if (
          features.some(
            (feature) =>
              feature !== "frozen-independent-grades-v1" &&
              feature !== "frozen-quarter-up-v1" &&
              feature !== "frozen-exact-assessments-v1" &&
              feature !== "frozen-two-decimal-assessments-v1" &&
              feature !== "frozen-archived-grades-v1" &&
              feature !== "supplemental-lessons-v1",
          )
        )
          throw Error(
            "این پشتیبان به نسخهٔ جدیدتری از کلاس‌یار نیاز دارد. برنامه را به‌روز کنید و دوباره فایل را بازیابی کنید.",
          );
        if (
          features.includes("frozen-independent-grades-v1") !==
            value.stores.reports.some(
              (row) => row?.gradeAggregation === "none",
            ) ||
          features.includes("frozen-quarter-up-v1") !==
            value.stores.reports.some(
              (row) => row?.assessmentRounding === "quarter-up",
            ) ||
          features.includes("frozen-exact-assessments-v1") !==
            value.stores.reports.some(
              (row) => row?.assessmentRounding === "exact",
            ) ||
          features.includes("frozen-two-decimal-assessments-v1") !==
            value.stores.reports.some(
              (row) => row?.assessmentRounding === "truncate-2",
            ) ||
          features.includes("frozen-archived-grades-v1") !==
            value.stores.reports.some(
              (row) => row?.studentCoverage === "active-and-archived-grades",
            )
        )
          throw Error(
            "قابلیت‌های اعلام‌شدهٔ پشتیبان با کارنامه‌های آن هم‌خوان نیست.",
          );
      }
      if (
        (value.requiredFeatures || []).includes("supplemental-lessons-v1") !==
        hasSupplementalData(value.stores)
      )
        throw Error(
          "قابلیت زنگ‌های مکمل در شناسنامهٔ پشتیبان با داده‌های آن هم‌خوان نیست.",
        );
      if (
        value.reportDrafts !== undefined &&
        (!value.reportDrafts ||
          typeof value.reportDrafts !== "object" ||
          Array.isArray(value.reportDrafts))
      )
        throw Error("فهرست توضیحات پشتیبان معتبر نیست.");
      const ids = new Set(),
        recordsByWorkspace = new Map(),
        recordSets = new Map(),
        periods = [];
      for (const row of value.stores.records) {
        if (!isDataObject(row) || !isSafeRecordId(row.workspace))
          throw Error("رکورد داده باید متعلق به یک سال تحصیلی معتبر باشد.");
        if (
          typeof row.logical === "string" &&
          row.logical.startsWith("session:") &&
          isDataObject(row.value) &&
          Object.hasOwn(row.value, "teachingLog")
        ) {
          const validateTeachingLog = globalThis.EduTeachingLog?.validate;
          if (typeof validateTeachingLog !== "function")
            throw Error("اعتبارسنجی برنامه و یادداشت تدریس آماده نیست.");
          validateTeachingLog(row.value.teachingLog);
        }
        if (!recordsByWorkspace.has(row.workspace))
          recordsByWorkspace.set(row.workspace, []);
        recordsByWorkspace.get(row.workspace).push(row);
      }
      for (const period of value.stores.catalog) {
        if (
          value.schemaVersion === 27 &&
          (period.scope !== "academic-year" ||
            Object.hasOwn(period, "term") ||
            Object.hasOwn(period, "termKind") ||
            periods.some((part) => part.period.year === period.year))
        )
          throw Error(
            "هر سال تحصیلی باید یک شناسنامهٔ مستقل و یکتا داشته باشد.",
          );
        if (
          !isDataObject(period) ||
          !isSafeRecordId(period.id) ||
          ids.has(period.id) ||
          !Number.isSafeInteger(period.revision) ||
          period.revision < 0 ||
          typeof period.closed !== "boolean" ||
          typeof period.createdAt !== "string" ||
          !Number.isFinite(Date.parse(period.createdAt))
        )
          throw Error("شناسنامه سال تحصیلی در پشتیبان نامعتبر است.");
        if (
          period.termKind != null &&
          !["first", "second", "summer"].includes(period.termKind)
        )
          throw Error("نوع نوبت تحصیلی در پشتیبان معتبر نیست.");
        validateReportNotes(period.reportNotesRecovery, period.id);
        if (
          period.reportSource != null &&
          !["primary", "secondary"].includes(period.reportSource)
        )
          throw Error("نوع منبع گزارش در پشتیبان معتبر نیست.");
        validateReportNotes(value.reportDrafts?.[period.id], period.id);
        ids.add(period.id);
        const records = recordsByWorkspace.get(period.id) || [];
        const logical = new Map(records.map((r) => [r.logical, r.value]));
        const meta = logical.get("meta");
        if (
          !meta ||
          !Array.isArray(meta.layout) ||
          logical.size !== records.length ||
          records.some((r) => r.key !== period.id + "|" + r.logical)
        )
          throw Error("رکوردهای سال تحصیلی ناقص یا تکراری است.");
        const normalized = decodeWorkspaceRecords(records, {
          workspaceId: period.id,
        }).data;
        if ((normalized.schemaVersion === 27) !== (value.schemaVersion === 27))
          throw Error("نسخهٔ پشتیبان با ساختار سالانهٔ رکوردها یکسان نیست.");
        recordSets.set(
          period.id,
          new Map(records.map((row) => [row.logical, row.value])),
        );
        if (
          normalized.settings.academicYear !== period.year ||
          normalized.settings.academicTerm !== period.term
        )
          throw Error("عنوان سال تحصیلی با اطلاعات پشتیبان سازگار نیست.");
        periods.push({ period, data: normalized });
      }
      if (Object.keys(value.reportDrafts || {}).some((id) => !ids.has(id)))
        throw Error("توضیحات گزارش متعلق به سال تحصیلی ناموجود است.");
      if (!periods.length || !ids.has(value.activeWorkspace))
        throw Error("سال تحصیلی فعال پشتیبان موجود نیست.");
      // JSON can represent string, numeric and array IndexedDB keys. Keep
      // their types distinct, and reject collisions before any restore prompt.
      const keyToken = (key) => {
        if (
          typeof key === "string" ||
          (typeof key === "number" && Number.isFinite(key))
        )
          return JSON.stringify([typeof key, key]);
        if (!Array.isArray(key)) return null;
        const parts = [];
        for (let index = 0; index < key.length; index++) {
          if (!Object.hasOwn(key, index)) return null;
          const part = keyToken(key[index]);
          if (part === null) return null;
          parts.push(part);
        }
        return JSON.stringify(["array", parts]);
      };
      const rowKeys = new Map(
        ["events", "reports", "backups"].map((name) => [name, new Set()]),
      );
      for (const name of ["records", "events", "undo", "reports", "backups"])
        for (const row of value.stores[name]) {
          if (
            !isDataObject(row) ||
            (row.workspace != null && !ids.has(row.workspace))
          )
            throw Error("رکورد خارج از ترم‌های پشتیبان است.");
          if (
            rowKeys.has(name) &&
            !(name === "events" && row.id === undefined)
          ) {
            const token = keyToken(row.id),
              keys = rowKeys.get(name);
            if (token === null || keys.has(token))
              throw Error(
                "شناسهٔ رکورد در بخش " +
                  name +
                  " نامعتبر یا تکراری است؛ بازیابی انجام نشد.",
              );
            keys.add(token);
          }
          if (name === "undo" && !ids.has(row.id))
            throw Error("شناسه بازگردانی نامعتبر است.");
          if (
            name === "events" &&
            (typeof row.action !== "string" ||
              row.action.length > 10000 ||
              typeof row.at !== "string" ||
              !Number.isFinite(Date.parse(row.at)) ||
              (row.revision !== undefined &&
                (!Number.isSafeInteger(row.revision) || row.revision < 0)) ||
              !Array.isArray(row.changes) ||
              row.changes.some(
                (change) =>
                  !isDataObject(change) ||
                  typeof change.path !== "string" ||
                  change.path.length > 10000,
              ))
          )
            throw Error("ساختار تاریخچه پشتیبان معتبر نیست.");
          if (name === "reports") {
            if (!ids.has(row.workspace))
              throw Error("کارنامه ثابت متعلق به سال تحصیلی موجود نیست.");
            validateFrozenReport(row);
          }
          if (name === "backups" && !row.full) {
            try {
              normalizeDB(row.db, {
                legacy: (row.db?.schemaVersion || 23) < 24,
              });
            } catch (cause) {
              throw Object.assign(
                Error(
                  "پشتیبان داخلی «" +
                    String(row.label || row.id) +
                    "» (" +
                    String(row.id) +
                    ") معتبر نیست؛ بازیابی انجام نشد. " +
                    cause.message,
                ),
                {
                  code: "BACKUP_CHECKPOINT_INVALID",
                  checkpointId: row.id,
                  cause,
                },
              );
            }
          }
        }
      for (const { period } of periods) {
        if (!Object.hasOwn(period, "closedReportId")) continue;
        if (
          period.scope !== "academic-year" ||
          !period.closed ||
          !isSafeRecordId(period.closedReportId) ||
          !value.stores.reports.some(
            (report) =>
              report.id === period.closedReportId &&
              report.workspace === period.id &&
              report.year === period.year &&
              report.scope === "academic-year" &&
              report.at === period.closedAt,
          )
        )
          throw Error(
            "کارنامهٔ ثابت انتخاب‌شده با اطلاعات بستن سال تحصیلی سازگار نیست.",
          );
      }
      const undoIds = new Set();
      for (const undo of value.stores.undo) {
        if (undoIds.has(undo.id))
          throw Error("رکورد بازگردانی سال تحصیلی تکراری است.");
        undoIds.add(undo.id);
        const period = periods.find(
          (item) => item.period.id === undo.id,
        )?.period;
        validatedUndoCandidate(undo, recordSets.get(undo.id), period);
        for (const peer of undo.recoveredPeers || []) {
          const target = periods.find(
            (item) => item.period.id === peer.id,
          )?.period;
          if (
            !target ||
            target.id === undo.id ||
            target.year !== period.year ||
            !Number.isSafeInteger(peer.revision) ||
            peer.revision < 1 ||
            peer.revision > target.revision
          )
            throw Error("سابقهٔ اصلاح نام در نوبت‌های سال تحصیلی معتبر نیست.");
        }
      }
      if (value.version >= 2 && !Array.isArray(value.gradeDrafts))
        throw Error("بخش پیش‌نویس نمره پشتیبان ناقص است.");
      const draftKeys = new Set();
      for (const row of value.gradeDrafts || []) {
        if (
          !isDataObject(row) ||
          !ids.has(row.workspace) ||
          typeof row.key !== "string" ||
          !row.key.startsWith("Edu24.drafts." + row.workspace + ".") ||
          !/^Edu24\.drafts\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/.test(
            row.key,
          ) ||
          draftKeys.has(row.key) ||
          !Number.isSafeInteger(row.generation) ||
          row.generation < 0 ||
          !Array.isArray(row.entries) ||
          !row.entries.every(isSupportedGradeDraft) ||
          typeof row.updatedAt !== "string"
        )
          throw Error("پیش‌نویس نمره پشتیبان نامعتبر است.");
        draftKeys.add(row.key);
      }
      return periods;
    }
    function prepare(value) {
      const candidate = normalizeYears(value);
      const periods = validateCanonicalFullBackup(candidate);
      return { value: candidate, periods };
    }
    function validateFullBackup(value) {
      return prepare(value).periods;
    }
    validateFullBackup.normalizeYears = normalizeYears;
    validateFullBackup.prepare = prepare;
    validateFullBackup.normalize = (value) => prepare(value).value;
    return Object.freeze(validateFullBackup);
  },
});
