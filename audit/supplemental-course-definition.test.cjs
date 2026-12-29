"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const read = (file) =>
    fs.readFileSync(path.join(__dirname, "../src", file), "utf8"),
  plain = (value) => JSON.parse(JSON.stringify(value));

function fixture({
  original,
  sessions = [],
  cancellations = [],
  history = {},
} = {}) {
  const classroom = { id: "class", lessons: original ? [original] : [] },
    data = { schemaVersion: 26, sessions, notHeldSessions: cancellations },
    fields = {
      name: original?.name || "دروس مهارتی",
      teacher: "دبیر",
      periods: "2",
      usage: "supplemental",
      branch: "fani",
      method: "modular",
      subjectType: "vocational",
    },
    context = { id: "year", revision: 1 },
    form = {},
    calls = [];
  const c = vm.createContext({
    structuredClone,
    root: null,
    document: {
      getElementById: (id) =>
        id === "courseEditor" ? form : { value: fields[id.slice(7)] },
      querySelector: () => ({}),
    },
    api: {
      esc: String,
      context: () => context,
      state: () => ({ classId: "class" }),
      year: () => "1405-1406",
      findClass: () => classroom,
      getDB: () => data,
      asciiDigits: String,
      assertWritable() {},
      flushDrafts: async () => {},
      courseHistory: async () => history,
      saveDB: async (scope) => calls.push(scope),
      render() {},
    },
    normalizedName: (value) => value.trim(),
    recordFieldError: (message, field) =>
      Object.assign(Error(message), { field }),
    recordFieldLabel: String,
    beginRecordEditorSave: () => () => {},
    assertRecordEditAccess() {},
    applyStructureNames() {},
  });
  c.root = c;
  vm.runInContext(read("domain/grade-policy.js"), c);
  vm.runInContext(read("ui/course/state-controls.js"), c);
  c.original = original;
  c.context = context;
  vm.runInContext(
    `editing = { context, classId: "class", id: original?.id || null,
    seed: original || { id: "source", gradeMode: "standard", poudmans: [], kardaneshScores: {} },
    locked: false, usageLocked: false };`,
    c,
  );
  vm.runInContext(read("ui/course/save.js"), c);
  return { c, classroom, data, fields, calls };
}
const ordinary = () => ({
  id: "source",
  name: "دروس مهارتی",
  gradeMode: "standard",
  poudmans: [],
});
const supplemental = () => ({ ...ordinary(), usage: "supplemental" });

test("new supplemental definition stores its explicit use without a grade policy or grade book", async () => {
  const f = fixture();
  await f.c.save();
  const lesson = f.classroom.lessons[0];
  assert.equal(lesson.usage, "supplemental");
  assert.equal(lesson.gradeMode, "standard");
  assert.deepEqual(plain(lesson.poudmans), []);
  for (const key of [
    "gradingPolicy",
    "assessmentScores",
    "kardaneshScores",
    "excludedAssessmentScores",
  ])
    assert.equal(Object.hasOwn(lesson, key), false, key);
  assert.equal(lesson.name, "دروس مهارتی");
  assert.equal(f.calls.length, 1);
});

test("an unused ordinary course can explicitly become supplemental; its name never determines usage", async () => {
  const lesson = ordinary(),
    f = fixture({ original: lesson });
  assert.equal(lesson.usage, undefined);
  await f.c.save();
  assert.equal(f.classroom.lessons[0].usage, "supplemental");
  assert.equal(
    lesson.usage,
    undefined,
    "detached candidate leaves original unchanged",
  );
});

for (const kind of [
  "session",
  "source-session",
  "cancellation",
  "source-cancellation",
  "stored-history",
  "stored-cancellation",
])
  test(
    "changing course usage refuses existing " +
      kind +
      " without mutating definitions",
    async () => {
      const record = {
          classId: "class",
          lessonId: kind.startsWith("source-") ? "computer" : "source",
          ...(kind.startsWith("source-")
            ? { scheduledLessonId: "source" }
            : {}),
        },
        f = fixture({
          original: kind.startsWith("source-") ? supplemental() : ordinary(),
          sessions: kind.endsWith("session") ? [record] : [],
          cancellations:
            kind.endsWith("cancellation") && !kind.startsWith("stored")
              ? [record]
              : [],
          history:
            kind === "stored-history"
              ? { hasSessions: true }
              : kind === "stored-cancellation"
                ? { hasCancellations: true }
                : {},
        });
      if (kind.startsWith("source-")) f.fields.usage = "ordinary";
      const before = JSON.stringify(f.classroom);
      await assert.rejects(f.c.save(), /سوابق جلسه|سوابق این درس/);
      assert.equal(JSON.stringify(f.classroom), before);
      assert.equal(f.calls.length, 0);
    },
  );

test("excluded and inactive official grades also lock usage conversion", async () => {
  for (const extra of [
    { excludedAssessmentScores: [{ value: 0 }] },
    { kardaneshScores: { student: { theory: 0 } } },
  ]) {
    const f = fixture({ original: { ...ordinary(), ...extra } });
    await assert.rejects(f.c.save(), /سوابق جلسه/);
    assert.equal(f.calls.length, 0);
  }
});

test("supplemental metadata remains editable after destination sessions are recorded", async () => {
  const f = fixture({
    original: supplemental(),
    sessions: [
      { classId: "class", lessonId: "computer", scheduledLessonId: "source" },
    ],
  });
  f.fields.name = "زمان تمرین مهارت";
  await f.c.save();
  assert.equal(f.classroom.lessons[0].name, "زمان تمرین مهارت");
  assert.equal(f.classroom.lessons[0].usage, "supplemental");
  assert.equal(f.data.sessions[0].lessonId, "computer");
});

test("copy preserves supplemental usage and new identity without introducing grade stores", () => {
  const f = fixture(),
    source = supplemental(),
    copy = f.c.EduPolicy.freshCopy(source, "copy", "1406-1407", () => "new");
  assert.equal(copy.id, "copy");
  assert.equal(copy.usage, "supplemental");
  assert.equal(copy.courseInfo.year, "1406-1407");
  assert.equal(Object.hasOwn(copy, "gradingPolicy"), false);
  assert.equal(Object.hasOwn(copy, "kardaneshScores"), false);
  assert.deepEqual(plain(copy.poudmans), []);
  assert.equal(source.id, "source");
});

test("copying a used supplemental slot creates an independent definition and never copies its session links", async () => {
  const session = {
      classId: "class",
      lessonId: "computer",
      scheduledLessonId: "source",
      scheduledLessonName: "دروس مهارتی",
    },
    f = fixture({ original: supplemental(), sessions: [session] });
  let copiedSeed;
  Object.assign(f.c.api, {
    uid: () => "source-copy",
    actionContext: () => ({ installation: "test" }),
  });
  f.c.open = async (id, seed) => {
    assert.equal(id, "");
    copiedSeed = seed;
  };
  vm.runInContext(read("ui/course/copy-gate.js"), f.c);
  await f.c.copy("source");
  assert.equal(copiedSeed.id, "source-copy");
  assert.equal(copiedSeed.usage, "supplemental");
  assert.equal(Object.hasOwn(copiedSeed, "gradingPolicy"), false);
  f.c.copiedSeed = copiedSeed;
  vm.runInContext(
    "editing.id = null; editing.seed = copiedSeed; editing.locked = false;",
    f.c,
  );
  f.fields.name = copiedSeed.name;
  await f.c.save();
  assert.deepEqual(plain(f.classroom.lessons.map((lesson) => lesson.id)), [
    "source",
    "source-copy",
  ]);
  assert.equal(
    f.c.courseUsageLocked(f.classroom.lessons[1], f.classroom, {}),
    false,
  );
  assert.deepEqual(f.data.sessions, [session]);
  assert.equal(f.data.sessions[0].scheduledLessonId, "source");
});

test("a stale course editor cannot update a recreated same-name definition", async () => {
  const f = fixture({ original: supplemental() }),
    replacement = { ...supplemental(), id: "source-new" };
  f.classroom.lessons = [replacement];
  f.fields.name = "ویرایش قدیمی";
  const before = JSON.stringify(f.classroom);
  await assert.rejects(f.c.save(), /دیگر وجود ندارد/);
  assert.equal(JSON.stringify(f.classroom), before);
  assert.equal(f.calls.length, 0);
});

test("course form exposes the explicit use choice and locks only an existing used definition", () => {
  const f = fixture();
  vm.runInContext(read("domain/grade-math.js"), f.c);
  vm.runInContext(read("ui/course/form.js"), f.c);
  const html = f.c.courseFormHtml(supplemental(), null, false);
  assert.match(html, /id="course_usage"/);
  assert.match(html, /value="supplemental" selected/);
  assert.match(html, /درس مقصد همین کلاس/);
  vm.runInContext("editing.usageLocked = true", f.c);
  assert.match(
    f.c.courseFormHtml(supplemental(), supplemental(), false),
    /id="course_usage" disabled/,
  );
  assert.doesNotMatch(
    f.c.courseFormHtml(ordinary(), null, false),
    /id="course_usage" disabled/,
  );
});

test("the type control hides grading and structure names only for a supplemental slot", () => {
  const fields = new Map(),
    field = (id, value = "") => {
      const label = { firstChild: { textContent: "" } },
        node = {
          value,
          hidden: false,
          disabled: false,
          closest: () => label,
          matches: () => false,
        };
      fields.set("course" + id, node);
      return node;
    };
  for (const id of [
    "Policy",
    "SupplementalHelp",
    "Dual",
    "Modular",
    "Advanced",
    "Names",
    "LegacyUnit",
    "ComponentMinimums",
  ])
    field(id);
  for (const [id, value] of [
    ["usage", "supplemental"],
    ["subjectType", "vocational"],
    ["method", "modular"],
    ["branch", "fani"],
    ["modularScope", "unit"],
    ["moduleMin", "12"],
    ["theoryWeight", "30"],
  ])
    field("_" + id, value);
  const c = vm.createContext({
    document: { getElementById: (id) => fields.get(id) },
    val: (id) => fields.get("course_" + id)?.value,
    courseNumberValue: () => null,
    setControlDisabled: (node, value) => {
      node.disabled = value;
    },
    editing: { locked: false },
  });
  vm.runInContext(read("ui/course/method.js"), c);
  c.toggleMethod();
  assert.equal(fields.get("coursePolicy").hidden, true);
  assert.equal(fields.get("coursePolicy").disabled, true);
  assert.equal(fields.get("courseNames").hidden, true);
  fields.get("course_usage").value = "ordinary";
  c.toggleMethod();
  assert.equal(fields.get("coursePolicy").hidden, false);
  assert.equal(fields.get("coursePolicy").disabled, false);
  assert.equal(fields.get("courseNames").hidden, false);
});
