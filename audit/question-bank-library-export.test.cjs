"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

for (const name of ["domain", "library-export"])
  vm.runInThisContext(
    fs.readFileSync(`src/features/question-bank/${name}.js`, "utf8"),
  );
const D = globalThis.EduQuestionBank;
const L = globalThis.EduQuestionBankLibraryExport;

function question(id, unitId, type, answer) {
  return {
    id,
    unitId,
    type,
    text: 'خروجی چیست؟\r\nif (ready) {\n  console.log("سلام");\n}',
    answer,
    explanation: 'توضیح پاسخ:\n  console.log("a  b");\n\nپایان',
    score: 10000,
    ...(type === "mcq"
      ? { options: ['print("a b")', 'print("a  b")', "۰", "0"] }
      : {}),
  };
}
function fixture() {
  const bank = D.empty();
  bank.revision = 7;
  bank.courses = [
    { id: "general", title: "درس عمومی", structure: "chapter" },
    { id: "modular", title: "درس پودمانی", structure: "module" },
    { id: "empty", title: "درس خالی", structure: "chapter" },
  ];
  bank.units = [
    { id: "g2", courseId: "general", title: "فصل دوم" },
    { id: "g-empty", courseId: "general", title: "فصل خالی" },
    { id: "m2", courseId: "modular", title: "پودمان دوم" },
    { id: "g1", courseId: "general", title: "فصل اول" },
    { id: "m-empty", courseId: "modular", title: "پودمان خالی" },
    { id: "m1", courseId: "modular", title: "پودمان اول" },
  ];
  bank.questions = [
    question("g-mcq", "g1", "mcq", 0),
    question("m-essay", "m1", "essay", "پاسخ تشریحی"),
    question("g-boolean", "g2", "boolean", false),
    question("m-mcq", "m2", "mcq", 0),
    question("g-blank", "g1", "blank", "0"),
    question("m-boolean", "m1", "boolean", true),
    question("g-essay", "g2", "essay", 'if (ready) {\n\tprint("a  b");\n}'),
    question("m-blank", "m2", "blank", "0"),
    ...Array.from({ length: 12 }, (_, i) =>
      question(`extra-${i}`, i % 2 ? "g1" : "g2", "essay", "پاسخ " + i),
    ),
  ];
  bank.exams = [
    {
      id: "archived-exam",
      title: "آزمون پیشین",
      courseTitle: "درس قدیمی",
      school: "",
      teacher: "",
      date: "2026-12-10",
      duration: 60,
      questions: [
        {
          ...question("archived-question", "removed-unit", "blank", "آرشیوی"),
          unitTitle: "بخش قدیمی",
        },
      ],
    },
  ];
  return bank;
}
function assertQuestions(snapshot, bank) {
  for (const section of snapshot.sections) {
    const source = bank.questions.filter((q) => q.unitId === section.id);
    assert.deepEqual(section.questions, source);
    for (let i = 0; i < source.length; i++) {
      assert.notEqual(section.questions[i], source[i]);
      if (source[i].options)
        assert.notEqual(section.questions[i].options, source[i].options);
    }
  }
}
function deepFreeze(value) {
  if (value && typeof value === "object") {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

test("whole-course export groups every type beyond one page in stored unit and question order", () => {
  const bank = fixture();
  const before = JSON.stringify(bank);
  const snapshot = L.create(bank, {
    courseId: "general",
    search: "هیچ تطابقی ندارد",
    type: "mcq",
    page: 2,
  });
  assert.deepEqual(Object.keys(snapshot), [
    "courseId",
    "courseTitle",
    "structure",
    "unitLabel",
    "questionCount",
    "sections",
  ]);
  assert.equal(snapshot.courseId, "general");
  assert.equal(snapshot.courseTitle, "درس عمومی");
  assert.equal(snapshot.structure, "chapter");
  assert.equal(snapshot.unitLabel, "فصل");
  assert.equal(snapshot.questionCount, 16);
  assert.deepEqual(
    snapshot.sections.map((s) => [s.id, s.title]),
    [
      ["g2", "فصل دوم"],
      ["g1", "فصل اول"],
    ],
  );
  assert.deepEqual(
    [
      ...new Set(
        snapshot.sections.flatMap((s) => s.questions.map((q) => q.type)),
      ),
    ].sort(),
    Object.keys(D.types).sort(),
  );
  assertQuestions(snapshot, bank);
  assert.equal(JSON.stringify(bank), before);
});

test("selected chapter preserves zero answers, false, options, newlines and code exactly", () => {
  const bank = fixture();
  bank.questions[0].unitTitle = "عنوان ذخیره‌شده";
  const chapter = L.create(bank, { courseId: "general", unitId: "g1" });
  assert.equal(chapter.sections.length, 1);
  assert.equal(chapter.sections[0].id, "g1");
  assert.equal(chapter.questionCount, 8);
  assert.equal(chapter.sections[0].questions[0].answer, 0);
  assert.equal(chapter.sections[0].questions[0].unitTitle, "عنوان ذخیره‌شده");
  assert.equal(chapter.sections[0].questions[1].answer, "0");
  assertQuestions(chapter, bank);
  const second = L.create(bank, { courseId: "general", unitId: "g2" });
  assert.equal(second.sections[0].questions[0].answer, false);
  assert.equal(
    second.sections[0].questions[1].answer,
    'if (ready) {\n\tprint("a  b");\n}',
  );
  assertQuestions(second, bank);
});

test("module course and single-module scopes use their own labels and omit empty sections", () => {
  const bank = fixture();
  const course = L.create(bank, { courseId: "modular", unitId: "" });
  assert.equal(course.unitLabel, "پودمان");
  assert.equal(course.structure, "module");
  assert.equal(course.questionCount, 4);
  assert.deepEqual(
    course.sections.map((s) => s.id),
    ["m2", "m1"],
  );
  assertQuestions(course, bank);
  const module = L.create(bank, { courseId: "modular", unitId: "m1" });
  assert.equal(module.questionCount, 2);
  assert.deepEqual(
    module.sections.map((s) => s.id),
    ["m1"],
  );
  assertQuestions(module, bank);
});

test("missing, cross-course and empty scopes fail clearly without falling back or changing data", () => {
  const bank = fixture();
  const before = JSON.stringify(bank);
  for (const courseId of [undefined, null, "", "missing", " general", 1])
    assert.throws(
      () => L.create(bank, { courseId }),
      /درس انتخاب‌شده.*وجود ندارد/,
    );
  for (const unitId of [null, "missing", "m1", "g1 ", 1])
    assert.throws(
      () => L.create(bank, { courseId: "general", unitId }),
      /فصل انتخاب‌شده متعلق به این درس نیست یا وجود ندارد/,
    );
  assert.throws(
    () => L.create(bank, { courseId: "modular", unitId: "g1" }),
    /پودمان انتخاب‌شده متعلق به این درس نیست یا وجود ندارد/,
  );
  for (const scope of [
    { courseId: "empty" },
    { courseId: "general", unitId: "g-empty" },
    { courseId: "modular", unitId: "m-empty" },
  ])
    assert.throws(() => L.create(bank, scope), /سؤالی برای خروجی وجود ندارد/);
  for (const scope of [undefined, null, [], "general", true])
    assert.throws(() => L.create(bank, scope), /درس و فصل یا پودمان خروجی/);
  assert.equal(JSON.stringify(bank), before);
});

test("existing bank validation also rejects invalid questions outside the selected scope", () => {
  for (const corrupt of [
    (bank) => (bank.questions[1].answer = ""),
    (bank) => (bank.questions[1].unitId = "missing"),
    (bank) => (bank.units[2].courseId = "missing"),
    (bank) => (bank.exams[0].date = "invalid"),
    (bank) => (bank.unrecognized = true),
  ]) {
    const bank = fixture();
    corrupt(bank);
    const before = JSON.stringify(bank);
    assert.throws(() => L.create(bank, { courseId: "general", unitId: "g1" }));
    assert.equal(JSON.stringify(bank), before);
  }
});

test("the recursively frozen snapshot is detached while source bank remains editable", () => {
  const bank = fixture();
  const snapshot = L.create(bank, { courseId: "general" });
  const before = JSON.stringify(snapshot);
  const frozen = (value) => {
    if (!value || typeof value !== "object") return;
    assert.ok(Object.isFrozen(value));
    Object.values(value).forEach(frozen);
  };
  frozen(snapshot);
  assert.throws(() => (snapshot.courseTitle = "تغییر"), TypeError);
  assert.throws(() => snapshot.sections.push({}), TypeError);
  assert.throws(() => (snapshot.sections[0].title = "تغییر"), TypeError);
  const mcq = snapshot.sections[1].questions[0];
  assert.throws(() => (mcq.text = "تغییر"), TypeError);
  assert.throws(() => (mcq.options[0] = "تغییر"), TypeError);
  bank.courses[0].title = "تغییر درس";
  bank.units[0].title = "تغییر فصل";
  bank.questions[0].text = "تغییر سؤال";
  bank.questions[0].options[0] = "تغییر گزینه";
  bank.questions.length = 0;
  assert.equal(JSON.stringify(snapshot), before);
});

test("creating a snapshot accepts a frozen source and changes no revision or archives", () => {
  const bank = deepFreeze(fixture());
  const before = JSON.stringify(bank);
  const scope = deepFreeze({ courseId: "general", unitId: "g1" });
  assert.equal(L.create(bank, scope).questionCount, 8);
  assert.equal(JSON.stringify(bank), before);
  assert.equal(bank.revision, 7);
  assert.equal(bank.exams.length, 1);
});

test("library export validates once and requires no assessment, date, randomness or exam generation", () => {
  let validations = 0;
  const forbidden = () => {
    throw Error("unexpected exam or persistence operation");
  };
  const context = vm.createContext({
    structuredClone,
    EduQuestionBank: {
      validate(bank) {
        validations++;
        return D.validate(bank);
      },
      generate: forbidden,
    },
    Date: forbidden,
    Math: { random: forbidden },
    crypto: { randomUUID: forbidden },
  });
  vm.runInContext(
    fs.readFileSync("src/features/question-bank/library-export.js", "utf8"),
    context,
  );
  const bank = fixture();
  const seed = bank.questions[0];
  bank.questions = Array.from({ length: 520 }, (_, i) => ({
    ...structuredClone(seed),
    id: `large-${i}`,
  }));
  const before = JSON.stringify(bank);
  const snapshot = context.EduQuestionBankLibraryExport.create(bank, {
    courseId: "general",
  });
  assert.equal(validations, 1);
  assert.equal(snapshot.questionCount, 520);
  assert.equal(snapshot.sections[0].questions.length, 520);
  assert.equal(
    snapshot.sections[0].questions.reduce((sum, q) => sum + q.score, 0),
    5200000,
  );
  assert.equal(JSON.stringify(bank), before);
});
