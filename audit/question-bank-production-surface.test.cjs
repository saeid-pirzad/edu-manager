"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
require("../src/features/question-bank/domain.js");
require("../src/features/question-bank/school-word.js");
const D = globalThis.EduQuestionBank;

test("the production question bank has no sample generator, menu action or sample-only release step", () => {
  const root = path.resolve(__dirname, "..");
  const mapping = JSON.parse(
    fs.readFileSync(path.join(root, "source-map.json")),
  );
  const ui = fs.readFileSync(
    path.join(root, "src/features/question-bank/ui.js"),
    "utf8",
  );
  const scripts = JSON.parse(
    fs.readFileSync(path.join(root, "package.json")),
  ).scripts;
  assert.doesNotMatch(
    JSON.stringify(mapping),
    /question-bank\/sample-bank\.js/,
  );
  assert.equal(
    fs.existsSync(path.join(root, "src/features/question-bank/sample-bank.js")),
    false,
  );
  assert.doesNotMatch(
    ui,
    /EduQuestionBankSample|افزودن نمونهٔ یازدهم|net11-web/,
  );
  assert.doesNotMatch(scripts["test:question-bank"], /sample-browser/);
  assert.equal(Object.hasOwn(scripts, "review:network-grade11"), false);
});

test("previously saved sample records remain importable, editable and printable as ordinary user data", () => {
  const bank = D.empty();
  bank.courses.push({
    id: "net11-web",
    title: "درس قبلاً ذخیره‌شده",
    structure: "module",
  });
  bank.units.push({
    id: "net11-web-1",
    courseId: "net11-web",
    title: "پودمان یک",
  });
  bank.questions.push({
    id: "net11-q-1",
    unitId: "net11-web-1",
    type: "essay",
    text: "سؤال قبلاً ذخیره‌شده",
    answer: "پاسخ محفوظ",
    explanation: "توضیح ویژهٔ دبیر",
    score: 100,
  });
  const exam = D.generate(
    bank,
    {
      courseId: "net11-web",
      unitIds: ["net11-web-1"],
      title: "آزمون قبلاً ذخیره‌شده",
      school: "",
      teacher: "",
      date: "2026-11-19",
      duration: 30,
      counts: { mcq: 0, boolean: 0, blank: 0, essay: 1 },
    },
    () => 0,
  );
  exam.id = "net11-sample-exam-1";
  bank.exams.push(exam);
  const before = D.size(bank);
  const restored = D.parse(before);
  assert.deepEqual(restored, bank);
  assert.equal(D.size(bank), before);

  restored.questions[0].text = "سؤال ویرایش‌شده";
  restored.courses[0].title = "درس ویرایش‌شده";
  assert.equal(D.validate(restored), restored);
  assert.equal(restored.exams[0].questions[0].text, "سؤال قبلاً ذخیره‌شده");
  assert.equal(restored.exams[0].id, "net11-sample-exam-1");
  assert.deepEqual(D.parse(D.size(restored)), restored);
  const xml = globalThis.EduQuestionBankSchoolWord.documentXml(
    restored.exams[0],
  );
  assert.ok(xml.includes("سؤال قبلاً ذخیره‌شده"));
  assert.ok(!xml.includes("توضیح ویژهٔ دبیر"));
  assert.equal(globalThis.EduQuestionBankSample, undefined);
});
