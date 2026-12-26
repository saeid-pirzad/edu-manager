function openDatabase() {
  return EduDataStore.open({ onVersionChange: retireConnection });
}

async function allFrom(store) {
  const tx = connection.transaction(store, "readonly");
  return requestPromise(tx.objectStore(store).getAll());
}

async function readRecord(store, key) {
  const tx = connection.transaction(store, "readonly");
  return requestPromise(tx.objectStore(store).get(key));
}

function recordKey(key) {
  return workspace.id + "|" + key;
}

const {
  metaValue,
  collectRecords,
  logicalRecordType,
  validateLogicalValue,
  decodeWorkspaceRecords,
  decodeAssessmentRecords,
} = EduWorkspaceRecords.create({
  clone,
  normalizeDB,
  isDataObject,
  isSafeRecordId,
});

async function readWorkspace(id) {
  const tx = connection.transaction("records", "readonly");
  return decodeWorkspaceRecords(
    await requestPromise(workspaceRecordRequest(tx.objectStore("records"), id)),
    { workspaceId: id },
  );
}
function workspaceRecordRequest(store, id) {
  // Record keys are workspaceId + "|" + logical. The next ASCII character
  // bounds the entire prefix without a schema upgrade or a full-store scan.
  return store.getAll(IDBKeyRange.bound(id + "|", id + "}", false, true));
}
async function synchronizeAnnualForRead(id) {
  const directory = await synchronizeAcademicDirectoryForRead(id);
  try {
    const annual = await synchronizeAnnualModularGrades(id);
    return {
      changed: [...directory.changed, ...annual.changed],
      conflicts: [...directory.conflicts, ...annual.conflicts],
    };
  } catch (error) {
    if (error.code !== "ANNUAL_PERIOD_AMBIGUOUS") throw error;
    return {
      changed: directory.changed,
      conflicts: [...directory.conflicts, { message: error.message }],
    };
  }
}

function readWorkspaceReportPeriod(transaction, id) {
  const catalog = transaction.objectStore("catalog").get(id);
  return new Promise((resolve, reject) => {
    catalog.onerror = () => reject(catalog.error);
    catalog.onsuccess = () => {
      const period = catalog.result;
      if (period?.scope !== "academic-year" || !period.closed) {
        resolve(period);
        return;
      }
      const reports = transaction.objectStore("reports");
      const matchesClosure = (report) =>
        report?.workspace === period.id &&
        report.scope === "academic-year" &&
        report.year === period.year &&
        report.at === period.closedAt;
      const finish = (report) =>
        resolve({
          ...period,
          vocationalTheoryMinimum: report?.vocationalTheoryMinimum ?? 0,
          assessmentRounding: ["quarter-up", "truncate-2"].includes(
            report?.assessmentRounding,
          )
            ? report.assessmentRounding
            : "exact",
        });
      if (Object.hasOwn(period, "closedReportId")) {
        if (!isSafeRecordId(period.closedReportId)) {
          reject(Error("شناسهٔ کارنامهٔ ثابتِ بستن این سال معتبر نیست."));
          return;
        }
        const request = reports.get(period.closedReportId);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          if (matchesClosure(request.result)) finish(request.result);
          else reject(Error("کارنامهٔ ثابتِ بستن این سال در دسترس نیست."));
        };
        return;
      }
      // Older annual closures identify their report by the original timestamp.
      // A converted legacy year can be closed without an annual snapshot.
      if (!period.closedAt) {
        finish(null);
        return;
      }
      const request = reports.openCursor();
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor || matchesClosure(cursor.value)) finish(cursor?.value);
        else cursor.continue();
      };
    };
  });
}

async function readWorkspaceSnapshot(id) {
  const tx = connection.transaction(
    ["catalog", "records", "reports"],
    "readonly",
  );
  const done = transactionDone(tx);
  const [period, rows, epoch] = await Promise.all([
    readWorkspaceReportPeriod(tx, id),
    requestPromise(workspaceRecordRequest(tx.objectStore("records"), id)),
    requestPromise(tx.objectStore("records").get(RESET_RECORD_KEY)),
    done,
  ]);
  if (!period) throw Error("سال تحصیلی موجود نیست.");
  return {
    period,
    installationToken: epoch?.value?.token || "",
    ...decodeWorkspaceRecords(rows, { workspaceId: id }),
  };
}

// The catalog, installation and selected class are read under one snapshot.
// Sessions and other classes are not needed to edit a Kardanesh assessment.
async function readAssessmentSnapshot(id, identity, expectedInstallation) {
  const tx = connection.transaction(["catalog", "records"], "readonly"),
    done = transactionDone(tx),
    store = tx.objectStore("records"),
    [period, epoch, meta, classroom] = await Promise.all([
      requestPromise(tx.objectStore("catalog").get(id)),
      requestPromise(store.get("@installation-reset")),
      requestPromise(store.get(id + "|meta")),
      requestPromise(store.get(id + "|class:" + identity.classId)),
      done,
    ]);
  if ((epoch?.value?.token || "") !== expectedInstallation)
    throw Object.assign(
      Error(
        "اطلاعات در پنجرهٔ دیگری جایگزین شده است؛ صفحه را دوباره باز کنید.",
      ),
      { code: "INSTALLATION_CHANGED" },
    );
  if (!period || period.id !== id) throw Error("نوبت این مرحله موجود نیست.");
  return {
    period,
    ...decodeAssessmentRecords([meta, classroom], {
      workspaceId: id,
      schoolId: identity.schoolId,
      classId: identity.classId,
    }),
  };
}
