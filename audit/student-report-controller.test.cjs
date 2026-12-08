"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const plain = (value) => JSON.parse(JSON.stringify(value));
function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function fixture() {
  const a = { id: "a", name: "SELECTED_A", code: "001" },
    b = { id: "b", name: "PRIVATE_B", code: "002" },
    archived = { id: "old", name: "FIRST_TERM_ARCHIVED", code: "003" },
    other = { id: "other", name: "PRIVATE_PARALLEL", code: "004" },
    source = {
      settings: { academicYear: "1405-1406", academicTerm: "اول و دوم" },
      schools: [
        {
          id: "school",
          name: "SCHOOL",
          classes: [
            {
              id: "class",
              name: "CLASS",
              students: [a, b],
              archivedStudents: [archived],
              lessons: [{ id: "lesson", name: "LESSON", teacher: "TEACHER" }],
            },
            {
              id: "parallel",
              name: "PARALLEL",
              students: [other],
              archivedStudents: [],
              lessons: [{ id: "other-lesson", name: "OTHER_LESSON" }],
            },
          ],
        },
      ],
      sessions: [
        {
          id: "first:session",
          sourcePeriodId: "first",
          academicTerm: "اول",
          schoolId: "school",
          classId: "class",
          lessonId: "lesson",
          date: "2026-10-10",
          period: 0,
          roster: [a, b, archived],
          attendance: { a: "present", b: "absent", old: "leave" },
          scores: [
            {
              studentId: "a",
              type: "classGrade",
              value: 15,
              note: "SELECTED_NOTE",
            },
            {
              studentId: "b",
              type: "negative",
              value: 7,
              note: "PRIVATE_NOTE",
            },
          ],
        },
        {
          id: "second:session",
          sourcePeriodId: "second",
          academicTerm: "دوم",
          schoolId: "school",
          classId: "class",
          lessonId: "lesson",
          date: "2027-03-10",
          period: 0,
          roster: [a, b],
          attendance: { a: "absent", b: "present" },
          scores: [
            { studentId: "a", type: "homework", value: 2, note: "SECOND_NOTE" },
          ],
        },
        {
          id: "second:parallel",
          sourcePeriodId: "second",
          academicTerm: "دوم",
          schoolId: "school",
          classId: "parallel",
          lessonId: "other-lesson",
          date: "2027-03-10",
          period: 1,
          roster: [other],
          attendance: { other: "present" },
          scores: [],
        },
      ],
    },
    live = {
      id: "second",
      year: "1405-1406",
      revision: 1,
      ready: true,
      authenticated: true,
      blocked: false,
      retired: false,
      resetting: false,
      saving: false,
      pendingDrafts: 0,
    },
    selection = {
      view: "reports",
      reportTab: "karnameh",
      schoolId: "school",
      classId: "class",
      studentId: "a",
    },
    elements = new Map(),
    calls = {
      snapshots: [],
      renders: 0,
      documents: [],
      gradeScopes: [],
      gradeControls: [],
      downloads: [],
      shares: [],
      prints: [],
      copies: [],
      invalidShares: [],
    },
    management = {
      filters: { mode: "weekly", audience: "management", classId: "parallel" },
      last: { model: "MANAGEMENT_PREPARED", signature: "UNCHANGED" },
      busy: false,
    };
  const f = {
    live,
    selection,
    source,
    calls,
    connection: {},
    prepareHook: null,
    assertionHook: null,
    peerRevision: 1,
    gradeVersion: 10,
  };
  function node() {
    const result = {
      isConnected: true,
      innerHTML: "",
      querySelectorAll: () => [],
      contains: (value) => value?.owner === result,
    };
    result.querySelector = (selector) =>
      selector.includes("data-student-report-output")
        ? { owner: result, isConnected: true }
        : null;
    return result;
  }
  const c = vm.createContext({
    structuredClone,
    Blob,
    console,
    document: {
      addEventListener() {},
      querySelectorAll: () => [],
      getElementById(id) {
        if (!elements.has(id)) elements.set(id, { textContent: "" });
        return elements.get(id);
      },
    },
    esc: String,
    context: () => ({ ...live }),
    excelShareSession: null,
    filters: management.filters,
    last: management.last,
    busy: management.busy,
    documentHtml(model) {
      calls.documents.push(plain(model));
      return JSON.stringify(model);
    },
    excelReportSheets: (model) => plain(model),
    xlsxWorkbook: (model) => model,
    excelReportFilename: () => "student.xlsx",
    downloadLocalFile: (payload, name) =>
      calls.downloads.push({ payload, name }),
    textReport: (model) => JSON.stringify(model),
    copyToClipboard: (payload) => calls.copies.push(payload),
    openExcelShare(prepared, blob, name, options) {
      const session = { prepared, blob, name, ...options };
      calls.shares.push(session);
      c.excelShareSession = session;
      return true;
    },
    invalidateExcelShare(message) {
      calls.invalidShares.push(message);
      if (c.excelShareSession) {
        c.excelShareSession.invalid = true;
        c.excelShareSession.blob = null;
        c.excelShareSession.file = null;
      }
    },
  });
  c.root = c;
  c.render = () => {
    calls.renders++;
  };
  for (const file of [
    "domain/calendar.js",
    "domain/academic-year.js",
    "domain/reporting/attendance.js",
    "domain/reporting/date-ranges.js",
    "domain/reporting/parent-performance.js",
    "domain/reporting/periodic-model.js",
    "reports/periodic/date-range.js",
  ])
    vm.runInContext(
      fs.readFileSync(path.join(__dirname, "../src", file), "utf8"),
      c,
      { filename: file },
    );
  c.build = (data, input) =>
    c.EduReportModel.build(data, input, {
      generatedAt: "2026-12-08T09:00:00Z",
    });
  const gradeRows = (parts, schoolId, classId, studentId) => {
    calls.gradeScopes.push({
      count: parts.length,
      schoolId,
      classId,
      studentId,
    });
    return [{ classId, studentId, value: f.gradeVersion, unitBased: false }];
  };
  c.EduV24 = {
    getStudentReportSelection: () => ({ ...selection }),
    getStudentReportConnection: () => f.connection,
    async prepareReportSnapshot(options) {
      calls.snapshots.push(plain(options));
      const data = structuredClone(source),
        snapshot = {
          data,
          context: {
            id: live.id,
            revision: live.revision,
            members: [
              { id: "first", revision: f.peerRevision },
              { id: "second", revision: live.revision },
            ],
          },
          parts: [
            {
              period: { id: "first", term: "اول", revision: f.peerRevision },
              data,
            },
            {
              period: { id: "second", term: "دوم", revision: live.revision },
              data,
            },
          ],
        };
      if (f.prepareHook) await f.prepareHook(snapshot, calls.snapshots.length);
      return snapshot;
    },
    async assertReportSnapshot(snapshot) {
      if (f.assertionHook) await f.assertionHook(snapshot);
      if (
        snapshot.id !== live.id ||
        snapshot.revision !== live.revision ||
        snapshot.members[0].revision !== f.peerRevision
      )
        throw Error("STALE_SNAPSHOT");
      if (live.saving || live.pendingDrafts) throw Error("UNSAVED_DRAFT");
    },
    annualTechnicalRows: gradeRows,
    annualGradeRows: gradeRows,
    createPeriodicKarnamehView: () => ({ sheetHtml: () => "GRADE_SHEET" }),
    initPeriodicKarnameh(out, context, validate, view, stageScope) {
      calls.gradeControls.push({ out, context, validate, view, stageScope });
    },
    async printReport(button, options) {
      assert.equal(options.validate(), true);
      calls.prints.push(options);
      return true;
    },
  };
  vm.runInContext(
    fs.readFileSync(
      path.join(__dirname, "../src/reports/periodic/student-report.js"),
      "utf8",
    ),
    c,
    { filename: "student-report.js" },
  );
  Object.assign(f, {
    c,
    api: c.EduStudentReports,
    node,
    elements,
    management,
    mount: () => c.EduStudentReports.mount(f.out, selection),
  });
  f.out = node();
  return f;
}

test("student controller joins both terms for one pupil without changing source or management state", async () => {
  const f = fixture(),
    beforeSource = JSON.stringify(f.source),
    beforeManagement = JSON.stringify(f.management);
  await f.mount();
  const model = f.api.getLast();
  assert.equal(model.student.id, "a");
  assert.equal(model.audience, "parent");
  assert.equal(model.academicTerm, "اول و دوم");
  assert.equal(model.sessions.length, 2);
  assert.deepEqual(
    plain(model.sessions.map((session) => session.sourcePeriodId)),
    ["first", "second"],
  );
  assert.equal(model.summary.present, 1);
  assert.equal(model.summary.absent, 1);
  assert.equal(model.summary.recordedMarks, 2);
  assert.doesNotMatch(
    JSON.stringify(model),
    /PRIVATE_B|PRIVATE_NOTE|PRIVATE_PARALLEL/,
  );
  assert.equal(JSON.stringify(f.source), beforeSource);
  assert.equal(JSON.stringify(f.management), beforeManagement);
  assert.ok(
    f.calls.gradeScopes.every(
      (scope) =>
        scope.schoolId === "school" &&
        scope.classId === "class" &&
        scope.studentId === "a" &&
        scope.count === 2,
    ),
  );
  assert.equal(f.calls.gradeControls.length, 1);
  assert.deepEqual(plain(f.calls.gradeControls[0].stageScope), {
    schoolId: "school",
    classId: "class",
  });
  assert.equal(f.calls.gradeControls[0].view, null);
  assert.equal(f.calls.gradeControls[0].validate(), true);
});

test("custom activity interval recomputes dates and evidence while official grades remain whole-year", async () => {
  const f = fixture();
  await f.mount();
  await f.api.setRange("mode", "custom");
  await f.api.setRange("from", "2027-03-01");
  await f.api.setRange("to", "2027-03-31");
  const model = f.api.getLast();
  assert.equal(model.start, "2027-03-01");
  assert.equal(model.end, "2027-03-31");
  assert.equal(model.days.length, 31);
  assert.equal(model.summary.sessions, 1);
  assert.equal(model.summary.absent, 1);
  assert.equal(model.parentPerformance.lessons[0].records.length, 1);
  assert.equal(model.sessions[0].sourcePeriodId, "second");
  assert.equal(model.sessions[0].academicTerm, "دوم");
  assert.equal(
    model.parentPerformance.lessons[0].records[0].academicTerm,
    "دوم",
  );
  assert.equal(model.annualGrades[0].value, 10);
  assert.equal(model.gradePeriods.length, 2);
});

for (const [from, to] of [
  ["2025-01-01", "2027-03-31"],
  ["2027-03-01", "2028-01-01"],
  ["2027-03-20", "2027-03-10"],
  ["2027-02-30", "2027-03-31"],
  ["", "2027-03-31"],
]) {
  test(`invalid or outside-year custom dates reject output: ${from} / ${to}`, async () => {
    const f = fixture();
    await f.mount();
    await f.api.setRange("mode", "custom");
    await f.api.setRange("from", from);
    await f.api.setRange("to", to);
    assert.equal(f.api.getLast(), null);
    assert.equal(await f.api.output("xlsx"), false);
    assert.equal(f.calls.downloads.length, 0);
    assert.notEqual(f.elements.get("studentReportError").textContent, "");
  });
}

test("annual roster exposes historical pupils and remains available through ordinary selection invalidation", async () => {
  const f = fixture();
  assert.equal(f.api.getStudents("school", "class"), undefined);
  await f.mount();
  assert.deepEqual(
    plain(
      f.api
        .getStudents("school", "class")
        .map((student) => student.id)
        .sort(),
    ),
    ["a", "b", "old"],
  );
  f.api.invalidate();
  assert.equal(f.api.getStudents("school", "class").length, 3);
  assert.equal(f.api.getLast(), null);
  f.selection.studentId = "old";
  await f.mount();
  assert.equal(f.api.getLast().student.id, "old");
  assert.equal(f.api.getLast().sessions.length, 1);
  assert.doesNotMatch(f.out.innerHTML, /PRIVATE_B|PRIVATE_NOTE/);
  f.api.workspaceChanged({ workspace: "first", revision: 2 });
  assert.equal(f.api.getLast(), null);
  assert.equal(f.api.getStudents("school", "class"), undefined);
});

for (const stage of ["read", "publication"])
  test(`an obsolete annual snapshot cannot publish its pupil picker cache after ${stage}`, async () => {
    const f = fixture();
    if (stage === "read")
      f.prepareHook = async () => {
        f.peerRevision++;
      };
    else {
      let assertions = 0;
      f.assertionHook = async () => {
        if (++assertions === 2) f.peerRevision++;
      };
    }
    await f.mount();
    assert.equal(f.api.getLast(), null);
    assert.equal(f.calls.documents.length, 0);
    assert.equal(f.api.getStudents("school", "class"), undefined);
  });

for (const key of [
  "ready",
  "authenticated",
  "blocked",
  "retired",
  "resetting",
]) {
  test(`annual roster is hidden when context ${key} is unreadable`, async () => {
    const f = fixture();
    await f.mount();
    f.live[key] = !["ready", "authenticated"].includes(key);
    assert.equal(f.api.getStudents("school", "class"), undefined);
    assert.equal(f.api.getLast(), null);
  });
}

for (const reason of [
  "pupil",
  "class",
  "school",
  "route",
  "year",
  "workspace",
  "connection",
  "detached",
  "locked",
  "blocked",
]) {
  test(`a pending snapshot cannot publish after ${reason} changes`, async () => {
    const f = fixture(),
      gate = deferred(),
      started = deferred();
    f.prepareHook = async () => {
      started.resolve();
      await gate.promise;
    };
    const pending = f.mount();
    await started.promise;
    if (reason === "pupil") f.selection.studentId = "b";
    if (reason === "class") f.selection.classId = "parallel";
    if (reason === "school") f.selection.schoolId = "other-school";
    if (reason === "route") f.selection.reportTab = "daily";
    if (reason === "year") f.live.year = "1406-1407";
    if (reason === "workspace") f.live.id = "another";
    if (reason === "connection") f.connection = {};
    if (reason === "detached") f.out.isConnected = false;
    if (reason === "locked") f.live.authenticated = false;
    if (reason === "blocked") f.live.blocked = true;
    gate.resolve();
    await pending;
    assert.equal(f.api.getLast(), null);
    assert.equal(f.calls.documents.length, 0);
    assert.equal(f.calls.downloads.length, 0);
  });
}

test("older async work cannot replace a newer pupil's document or busy state", async () => {
  const f = fixture(),
    gate = deferred(),
    started = deferred();
  f.prepareHook = async (snapshot, count) => {
    if (count === 1) {
      started.resolve();
      await gate.promise;
    }
  };
  const old = f.mount();
  await started.promise;
  f.selection.studentId = "b";
  f.out.isConnected = false;
  f.out = f.node();
  await f.mount();
  const latest = f.out.innerHTML;
  assert.equal(f.api.getLast().student.id, "b");
  gate.resolve();
  await old;
  assert.equal(f.out.innerHTML, latest);
  assert.equal(f.api.getLast().student.id, "b");
  assert.equal(await f.api.output("xlsx"), true);
  assert.equal(f.calls.downloads[0].payload.student.id, "b");
});

test("every export refreshes durable data; share ownership and pupil scope remain guarded", async () => {
  const f = fixture();
  await f.mount();
  f.gradeVersion = 18;
  const count = f.calls.snapshots.length;
  assert.equal(await f.api.output("xlsx"), true);
  assert.equal(f.calls.snapshots.length, count + 1);
  assert.equal(f.calls.downloads[0].payload.annualGrades[0].value, 18);
  assert.doesNotMatch(
    JSON.stringify(f.calls.downloads),
    /PRIVATE_B|PRIVATE_NOTE/,
  );
  assert.equal(await f.api.output("print"), true);
  assert.equal(f.calls.prints.length, 1);
  assert.equal(await f.api.output("xlsx-share"), true);
  const shared = f.calls.shares[0];
  assert.equal(shared.validate(shared.prepared), true);
  f.selection.studentId = "b";
  assert.equal(shared.validate(shared.prepared), false);
  f.api.invalidate();
  assert.equal(f.calls.invalidShares.length, 1);
});

test("a fresh export refreshes the annual roster without replacing its requested pupil's output node", async () => {
  const f = fixture();
  await f.mount();
  const renders = f.calls.renders;
  f.source.schools[0].classes[0].students.push({
    id: "new",
    name: "PRIVATE_NEW_PUPIL",
    code: "099",
  });
  f.c.render = () => {
    f.calls.renders++;
    f.out.isConnected = false;
  };
  assert.equal(await f.api.output("xlsx"), true);
  assert.equal(f.calls.renders, renders);
  assert.equal(f.calls.downloads[0].payload.student.id, "a");
  assert.doesNotMatch(
    JSON.stringify(f.calls.downloads),
    /PRIVATE_NEW_PUPIL|PRIVATE_B/,
  );
  assert.ok(
    f.api
      .getStudents("school", "class")
      .some((student) => student.id === "new"),
  );
});

for (const message of [
  { workspace: "new-term", revision: 1 },
  { workspace: "first", revision: 2 },
])
  test(
    "a positive annual notification revokes the student report and its own shared bytes: " +
      message.workspace,
    async () => {
      const f = fixture();
      await f.mount();
      assert.equal(await f.api.output("xlsx-share"), true);
      const shared = f.calls.shares[0],
        management = JSON.stringify(f.management);
      assert.equal(shared.validate(shared.prepared), true);
      assert.notEqual(shared.blob, null);
      f.api.workspaceChanged(message);
      assert.equal(shared.validate(shared.prepared), false);
      assert.equal(shared.invalid, true);
      assert.equal(shared.blob, null);
      assert.equal(f.calls.invalidShares.length, 1);
      assert.equal(f.api.getLast(), null);
      assert.equal(f.api.getStudents("school", "class"), undefined);
      assert.equal(JSON.stringify(f.management), management);
      assert.equal(f.calls.downloads.length, 0);
    },
  );

for (const message of [
  { workspace: "first", revision: 1 },
  { workspace: "first", revision: 0 },
  { workspace: "new-term", revision: 0 },
  { workspace: "new-term", revision: -1 },
  { workspace: "new-term", revision: 1.5 },
  { workspace: "new-term", revision: "2" },
  { workspace: "new-term", revision: Number.NaN },
  { workspace: "new-term", revision: Number.MAX_SAFE_INTEGER + 1 },
  { revision: 2 },
  null,
])
  test(
    "neutral or invalid annual notifications preserve the student report and owned share: " +
      JSON.stringify(message),
    async () => {
      const f = fixture();
      await f.mount();
      await f.api.output("xlsx-share");
      const shared = f.calls.shares[0],
        model = f.api.getLast(),
        blob = shared.blob;
      f.api.workspaceChanged(message);
      assert.equal(f.api.getLast(), model);
      assert.equal(shared.validate(shared.prepared), true);
      assert.equal(shared.blob, blob);
      assert.equal(f.calls.invalidShares.length, 0);
      assert.equal(f.api.getStudents("school", "class").length, 3);
    },
  );

test("an unknown annual member cannot revoke another report owner's shared file", async () => {
  const f = fixture();
  await f.mount();
  const other = {
    prepared: f.management.last,
    blob: { bytes: "MANAGEMENT_FILE" },
    invalid: false,
  };
  f.c.excelShareSession = other;
  f.api.workspaceChanged({ workspace: "new-term", revision: 1 });
  assert.equal(f.api.getLast(), null);
  assert.equal(f.calls.invalidShares.length, 0);
  assert.deepEqual(other.blob, { bytes: "MANAGEMENT_FILE" });
  assert.equal(other.invalid, false);
});

test("foreign pupil/class combinations and inconsistent official-grade rows cannot produce documents", async () => {
  const f = fixture();
  f.selection.studentId = "other";
  await f.mount();
  assert.equal(f.api.getLast(), null);
  assert.equal(f.calls.documents.length, 0);
  f.selection.studentId = "a";
  f.c.EduV24.annualGradeRows = () => [{ classId: "parallel", studentId: "b" }];
  await f.mount();
  assert.equal(f.api.getLast(), null);
  assert.equal(f.calls.documents.length, 0);
});

test("a peer write during output validation prevents delivery, and reset forgets the custom range", async () => {
  const f = fixture();
  await f.mount();
  let assertions = 0;
  f.assertionHook = async () => {
    if (++assertions === 2) f.peerRevision++;
  };
  assert.equal(await f.api.output("xlsx"), false);
  assert.equal(f.calls.downloads.length, 0);
  f.assertionHook = null;
  await f.api.setRange("mode", "custom");
  await f.api.setRange("from", "2027-03-01");
  f.api.reset();
  assert.equal(f.api.getLast(), null);
  assert.equal(f.api.getStudents("school", "class"), undefined);
  assert.match(f.api.controlsHtml(), /value="year" selected/);
  assert.doesNotMatch(f.api.controlsHtml(), /value="2027-03-01"/);
});
