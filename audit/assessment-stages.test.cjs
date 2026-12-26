"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const read = (file) =>
  fs.readFileSync(path.join(__dirname, "../src", file), "utf8");
function fixture() {
  const calls = [],
    selections = [],
    context = vm.createContext({
      connection: {},
      workspace: { id: "first", year: "1405-1406", term: "اول", revision: 1 },
      state: {
        view: "lesson",
        schoolId: "school",
        classId: "class",
        lessonId: "lesson",
        tab: "grades",
      },
      assertWorkspaceReadable() {},
      academicTermKind: (term) =>
        ({ اول: "first", دوم: "second" })[term] || null,
      flushDrafts: async ({ strict }) => {
        assert.equal(strict, true);
        calls.push("flush");
      },
      render: () => calls.push("render"),
      switchPeriod() {
        throw Error("stage selection must never switch the global workspace");
      },
      assessmentContext: {
        async select(kind, stage, identity) {
          calls.push("select:" + kind + ":" + stage);
          selections.push(
            JSON.parse(JSON.stringify({ kind, stage, identity })),
          );
          if (context.selectionFailure) throw context.selectionFailure;
          return { period: { id: kind }, stage };
        },
        resolve: () => null,
      },
    });
  vm.runInContext(read("workspace/core/async-target.js"), context);
  vm.runInContext(read("domain/grade-math.js"), context);
  vm.runInContext(read("domain/grade-policy.js"), context);
  vm.runInContext(read("domain/reporting/academic-results.js"), context);
  vm.runInContext(read("workspace/grading/editors.js"), context);
  return { context, calls, selections };
}

test("assessment navigation flushes first, selects the requested stage and preserves the active year workspace", async () => {
  const { context, calls, selections } = fixture(),
    workspace = context.workspace;
  await context.openAssessmentStage({
    dataset: { term: "دوم", stage: "final" },
  });
  assert.deepEqual(calls, ["flush", "select:second:final", "render"]);
  assert.equal(context.workspace, workspace);
  assert.deepEqual(selections[0], {
    kind: "second",
    stage: "final",
    identity: { schoolId: "school", classId: "class", lessonId: "lesson" },
  });
  assert.equal(context.state.lessonId, "lesson");
  assert.equal(context.state.classId, "class");
  assert.equal(context.state.tab, "grades");
  assert.equal(vm.runInContext("assessmentSelectedStage", context), "final");
});

test("assessment navigation cannot retarget another class while waiting for drafts", async () => {
  const { context, calls } = fixture();
  context.flushDrafts = async () => {
    context.state.classId = "other";
  };
  await assert.rejects(
    context.openAssessmentStage({ dataset: { term: "دوم", stage: "final" } }),
  );
  assert.deepEqual(calls, []);
  assert.equal(context.workspace.id, "first");
});

test("assessment navigation leaves the active lesson tab alone if the user leaves during loading", async () => {
  const { context, calls } = fixture();
  context.assessmentContext.select = async () => {
    context.state.tab = "sessions";
  };
  await context.openAssessmentStage({
    dataset: { term: "اول", stage: "final" },
  });
  assert.equal(context.state.tab, "sessions");
  assert.deepEqual(calls, ["flush"]);
});

test("a superseded assessment load cannot replace the last requested stage", async () => {
  const { context, calls } = fixture();
  let rejectOld;
  const oldStarted = new Promise((resolve) => {
    context.assessmentContext.select = async (kind) => {
      if (kind === "first")
        await new Promise((_, reject) => {
          rejectOld = reject;
          resolve();
        });
    };
  });
  const first = context.openAssessmentStage({
    dataset: { term: "اول", stage: "final" },
  });
  await oldStarted;
  await context.openAssessmentStage({
    dataset: { term: "دوم", stage: "midterm" },
  });
  rejectOld(Error("selection superseded"));
  await first;
  assert.equal(vm.runInContext("assessmentSelectedStage", context), "midterm");
  assert.deepEqual(calls, ["flush", "flush", "render"]);
});

test("a protected target-stage authorization failure cannot expose its modal or replace the active authentication", async () => {
  const { context, calls } = fixture(),
    workspace = context.workspace;
  context.isAuthenticated = true;
  context.db = { settings: { password: "source-hash" } };
  context.selectionFailure = Error("login required");
  context.showModal = () => calls.push("must not expose grades");
  await assert.rejects(
    context.openAssessmentStage({
      dataset: { term: "دوم", stage: "final" },
      closest: (selector) =>
        selector === "#modalBody" ? {} : { dataset: {}, closest: () => ({}) },
    }),
    /login required/,
  );
  assert.deepEqual(calls, ["flush", "select:second:final"]);
  assert.equal(context.workspace, workspace);
  assert.equal(context.isAuthenticated, true);
  assert.equal(context.db.settings.password, "source-hash");
  assert.equal(context.state.lessonId, "lesson");
  assert.equal(context.state.tab, "grades");
  assert.equal(vm.runInContext("assessmentSelectedStage", context), "midterm");
});

test("assessment modal keeps its own lesson identity when opened outside the lesson page", async () => {
  const { context, selections } = fixture();
  context.state.lessonId = null;
  await context.openAssessmentStage({
    dataset: { term: "دوم", stage: "final" },
    closest: (selector) =>
      selector === ".assessment-editor"
        ? { dataset: { assessmentLesson: "lesson" } }
        : null,
  });
  assert.equal(context.state.lessonId, "lesson");
  assert.equal(context.workspace.id, "first");
  assert.equal(selections[0].identity.lessonId, "lesson");
});

test("assessment navigation preserves the source when the target context rejects a missing lesson", async () => {
  const { context, calls } = fixture();
  context.selectionFailure = Error("target lesson missing");
  await assert.rejects(
    context.openAssessmentStage({ dataset: { term: "دوم", stage: "midterm" } }),
    /target lesson missing/,
  );
  assert.deepEqual(calls, ["flush", "select:second:midterm"]);
  assert.equal(context.workspace.id, "first");
});

test("an unstarted second assessment is delegated to the annual context without opening a separate term workflow", async () => {
  const { context, calls, selections } = fixture();
  context.openNewPeriod = context.openPeriods = () => {
    throw Error("must not navigate to a term hub from grade entry");
  };
  await context.openAssessmentStage({
    dataset: { term: "دوم", stage: "final" },
  });
  assert.deepEqual(calls, ["flush", "select:second:final", "render"]);
  assert.equal(selections[0].kind, "second");
  assert.equal(context.workspace.id, "first");
  assert.equal(context.workspace.year, "1405-1406");
});

test("ambiguous legacy destination errors are preserved without guessing a stage or switching the active workspace", async () => {
  const { context, calls } = fixture();
  context.selectionFailure = Error(
    "چند نسخه از نوبت مقصد وجود دارد؛ مدیریت نوبت‌ها را بررسی کنید.",
  );
  await assert.rejects(
    context.openAssessmentStage({ dataset: { term: "دوم", stage: "final" } }),
    /چند نسخه.*مدیریت نوبت/,
  );
  assert.deepEqual(calls, ["flush", "select:second:final"]);
  assert.equal(context.workspace.id, "first");
});

test("assessment routing follows fixed term roles even after a visible legacy title was renamed", async () => {
  const { context, calls, selections } = fixture();
  context.workspace.term = "نیمسال پاییز";
  context.workspace.termKind = "first";
  await context.openAssessmentStage({
    dataset: { term: "اول", stage: "final" },
  });
  await context.openAssessmentStage({
    dataset: { term: "دوم", stage: "midterm" },
  });
  assert.deepEqual(calls, [
    "flush",
    "select:first:final",
    "render",
    "flush",
    "select:second:midterm",
    "render",
  ]);
  assert.deepEqual(
    selections.map((selection) => selection.kind),
    ["first", "second"],
  );
  assert.equal(context.workspace.id, "first");
});

test("gradebook offers exactly four fixed stage labels for a renamed legacy term", () => {
  const { context } = fixture();
  context.workspace.term = "عنوان قدیمی مستقل";
  context.workspace.termKind = "second";
  context.getSortedStudents = () => [];
  context.assessmentWeights = () => ({ practical: 70, theory: 30 });
  context.esc = String;
  const html = context.buildAssessmentEditor({}, { id: "lesson", name: "درس" }),
    navigation = html.match(
      /<nav[^>]*assessment-term-navigation[^>]*>(.*?)<\/nav>/s,
    )[1];
  assert.equal((navigation.match(/<button/g) || []).length, 4);
  assert.equal((html.match(/data-term="اول"/g) || []).length, 2);
  assert.equal((html.match(/data-term="دوم"/g) || []).length, 2);
  assert.match(html, /aria-label="میان‌ترم نوبت دوم"/);
  assert.doesNotMatch(html, /عنوان قدیمی مستقل|periodYear|new-period|دوره/);
});

test("editable gradebook shows the pass mark once and keeps only the entered grades and concise result in each row", () => {
  const { context } = fixture(),
    students = [{ id: "student", name: "هنرجو" }],
    lesson = {
      id: "lesson",
      name: "درس",
      gradingPolicy: {
        method: "dual",
        dualConfigurable: true,
        passMin: 16.25,
      },
    };
  context.getSortedStudents = () => students;
  context.assessmentWeights = () => ({
    practical: 70.000001,
    theory: 29.999999,
  });
  context.esc = String;
  context.gradeStatus = () => "قبول";
  context.finalText = (r) => r.final.toFixed(2);
  context.assessmentContext.cell = (_classroom, _lesson, _student, field, r) =>
    `<input data-field="${field}" value="${r.value}">`;
  const result = {
    practical: 17,
    theory: 14,
    final: 16.25,
    adjustedPractical: 17.214285714285715,
    complete: true,
    passed: true,
  };
  context.assessmentResult = () => result;
  const adjusted = context.buildAssessmentEditor({}, lesson);
  assert.match(adjusted, /data-field="midtermPractical" value="17"/);
  assert.match(adjusted, /data-field="midtermTheory" value="14"/);
  assert.match(adjusted, /<bdi>۷۰٫۰۰۰۰۰۱٪<\/bdi>/);
  assert.match(adjusted, /<bdi>۲۹٫۹۹۹۹۹۹٪<\/bdi>/);
  assert.match(adjusted, /data-assessment-final=[^>]+>16\.25<\/strong>/);
  assert.match(
    adjusted,
    /class="gradebook-pass-mark">حد قبولی <bdi>۱۶٫۲۵<\/bdi>/,
  );
  assert.doesNotMatch(adjusted, /تعدیل‌شده|۱۷٫۲۱۴۲۸۶/);
  assert.doesNotMatch(adjusted, /data-assessment-rounding/);

  delete result.adjustedPractical;
  result.quarterRoundingUnavailable = true;
  result.final = 13.99999906000001;
  result.passed = false;
  result.reason = "نهایی کمتر از 16.25";
  const fallback = context.buildAssessmentEditor({}, lesson);
  assert.match(
    fallback,
    /data-assessment-final=[^>]+>13\.99999906000001<\/strong>/,
  );
  assert.doesNotMatch(fallback, /data-assessment-rounding|بدون گردکردن/);
  assert.match(
    fallback,
    /data-assessment-status title="نهایی کمتر از 16\.25">نیازمند جبران<\/span>/,
  );
  result.exactFinal = "13.99999906000001001";
  assert.match(
    context.buildAssessmentEditor({}, lesson),
    /data-assessment-final=[^>]+>13\.99999906000001001<\/strong>/,
  );

  result.theory = result.final = 16.123456;
  const general = context.buildAssessmentEditor(
    {},
    {
      ...lesson,
      gradingPolicy: { subjectType: "general" },
    },
  );
  assert.doesNotMatch(
    general,
    /data-assessment-rounding|midtermPractical|gradebook-pass-mark/,
  );
  assert.match(general, /data-assessment-final=[^>]+>16\.123456<\/strong>/);
});

test("configured practical and theory weights are shared by both grade stages", () => {
  const context = vm.createContext({
    structuredClone,
    workspace: {},
    ownScoreRecord: (records, id) => records?.[id] || {},
  });
  vm.runInContext(read("domain/grade-math.js"), context);
  vm.runInContext(read("domain/grade-policy.js"), context);
  vm.runInContext(read("domain/reporting/academic-results.js"), context);
  vm.runInContext(read("services/grading-results.js"), context);
  vm.runInContext(read("workspace/grading/results.js"), context);
  const lesson = {
    gradingPolicy: {
      ...context.EduPolicy.defaults("dual", "1405-1406"),
      dualConfigurable: true,
      practicalWeight: 60,
    },
    kardaneshScores: {
      student: {
        midtermPractical: 10,
        midtermTheory: 20,
        practical: 18,
        theory: 12,
      },
    },
  };
  assert.equal(context.assessmentWeights(lesson).practical, 60);
  assert.equal(context.assessmentWeights(lesson).theory, 40);
  assert.equal(
    context.assessmentResult(lesson, "student", "midterm").final,
    14,
  );
  assert.equal(
    context.assessmentResult(lesson, "student", "final").final,
    15.6,
  );
  lesson.kardaneshScores.student.practical = 0;
  assert.equal(context.assessmentResult(lesson, "student", "final").final, 4.8);
  delete lesson.kardaneshScores.student.theory;
  assert.equal(
    context.assessmentResult(lesson, "student", "final").final,
    null,
  );
});

test("general assessment keeps the two stages separate and missing grades distinct from zero", () => {
  const context = vm.createContext({
    workspace: {},
    ownScoreRecord: (records, id) => records?.[id] || {},
  });
  vm.runInContext(read("domain/data-boundary.js"), context);
  vm.runInContext(read("domain/grade-math.js"), context);
  vm.runInContext(read("domain/grade-policy.js"), context);
  vm.runInContext(read("domain/reporting/academic-results.js"), context);
  vm.runInContext(read("services/grading-results.js"), context);
  vm.runInContext(read("workspace/grading/results.js"), context);
  const lesson = {
    gradingPolicy: { subjectType: "general" },
    kardaneshScores: { student: { midtermTheory: 0, theory: 18 } },
  };
  assert.equal(context.assessmentResult(lesson, "student", "midterm").final, 0);
  assert.equal(context.assessmentResult(lesson, "student", "final").final, 18);
  assert.equal(
    context.assessmentResult(lesson, "missing", "final").complete,
    false,
  );
});

test("read-only annual gradebook shows four independent scores and their statuses", () => {
  const { context } = fixture();
  vm.runInContext(read("domain/reporting/academic-results.js"), context);
  context.getSortedStudents = (classroom) => classroom.students;
  context.esc = String;
  context.useWorkspaceAssessmentRounding = () => false;
  context.workspaceAssessmentOptions = () => ({
    roundUp: false,
    minimumTheory: 10,
  });
  context.gradeStatus = ({ complete, passed }) =>
    !complete ? "ناقص" : passed ? "قبول" : "نیازمند جبران";
  context.gradingResults = {
    academicYearAssessmentResult: (_lesson, _studentId, options) => {
      assert.equal(options.roundUp, false);
      return {
        final: 19.25,
        components: [
          { complete: true, final: 0, passed: false },
          { complete: true, final: 16.2, passed: true },
          { complete: false, final: null, passed: null },
          { complete: true, final: 18, passed: true },
        ],
      };
    },
  };
  const html = context.annualAssessmentTable(
    { students: [{ id: "student", name: "هنرجو" }] },
    { name: "درس" },
  );
  for (const number of ["۱", "۲", "۳", "۴"])
    assert.ok(html.includes(`ارزشیابی ${number}`));
  assert.equal((html.match(/<td>/g) || []).length, 4);
  assert.match(html, /<strong>0<\/strong><br><small>نیازمند جبران/);
  assert.match(html, /<strong>16\.20<\/strong><br><small>قبول/);
  assert.match(html, /<strong>—<\/strong><br><small>ناقص/);
  assert.doesNotMatch(html, /نتیجهٔ سالانه|19\.25/);
});
