"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
require("node:vm").runInThisContext(
  fs.readFileSync("src/features/question-bank/domain.js", "utf8"),
);
const D = globalThis.EduQuestionBank;
test("Persian search normalizes Arabic letters, digits, marks and spacing without changing data", () => {
  assert.equal(D.searchText(" كِتاب يكم ١۲ "), D.searchText("کتاب یکم 12"));
  assert.equal(D.searchText("جای‌خالی"), D.searchText("جای خالی"));
  assert.equal(D.searchText("Exam ۳"), "exam 3");
});
function fixture() {
  const b = D.empty();
  b.courses = [
    { id: "c", title: "آزمایشی", structure: "chapter" },
    { id: "c2", title: "دوم", structure: "module" },
  ];
  b.units = [
    { id: "u", title: "اول", courseId: "c" },
    { id: "u2", title: "دوم", courseId: "c2" },
  ];
  b.questions = Object.keys(D.types).map((type, i) => ({
    id: "q" + i,
    unitId: "u",
    type,
    text: "متن " + i,
    explanation: "توضیح",
    score: 125,
    answer: type === "mcq" ? 2 : type === "boolean" ? false : "پاسخ",
    ...(type === "mcq" ? { options: ["الف", "ب", "ج", "د"] } : {}),
  }));
  return b;
}
function spec() {
  return {
    courseId: "c",
    unitIds: ["u"],
    counts: { mcq: 1, blank: 1, essay: 1, boolean: 1 },
    title: "آزمون",
    school: "",
    teacher: "",
    date: "2026-11-16",
    duration: "۶۰",
  };
}
test("exam dates match the positive four-digit year contract of the calendar and native date field", () => {
  const bank = fixture();
  const before = JSON.stringify(bank);
  for (const date of [
    "0000-01-01",
    "0000-02-29",
    "2026-02-29",
    "2026-04-31",
    "10000-01-01",
  ]) {
    assert.throws(() => D.generate(bank, { ...spec(), date }), /مشخصات آزمون/);
    const archived = D.generate(bank, spec());
    archived.date = date;
    assert.throws(
      () => D.parse(JSON.stringify({ ...bank, exams: [archived] })),
      /آزمون/,
    );
  }
  for (const date of ["0001-01-01", "2000-02-29", "2024-02-29", "9999-12-31"]) {
    const exam = D.generate(bank, { ...spec(), date });
    assert.equal(exam.date, date);
    assert.equal(
      D.parse(JSON.stringify({ ...bank, exams: [exam] })).exams[0].date,
      date,
    );
  }
  assert.equal(JSON.stringify(bank), before);
});

test("target exam scores support localized decimals and reject invalid totals", () => {
  assert.equal(D.examScore("۲۰"), 2000);
  assert.equal(D.examScore("٣٠"), 3000);
  assert.equal(D.examScore("۰٫۰۳"), 3);
  assert.equal(D.examScore("50000"), 5000000);
  for (const value of ["", "0", "-1", "50000.01", "1.001", "NaN", "1e1"])
    assert.throws(() => D.examScore(value));
});
test("random selection respects exact twenty and thirty point targets and per-type quotas", () => {
  const b = fixture();
  b.questions = b.questions.flatMap((q) =>
    [500, 750].map((score, i) => ({ ...q, id: q.id + "-" + i, score })),
  );
  const before = JSON.stringify(b);
  for (const target of [20, 30]) {
    const exam = D.generate(b, { ...spec(), totalScore: String(target) });
    assert.deepEqual(
      exam.questions.map((question) => question.type),
      ["mcq", "boolean", "blank", "essay"],
    );
    assert.equal(
      exam.questions.reduce((n, q) => n + q.score, 0),
      target * 100,
    );
    for (const type of Object.keys(D.types))
      assert.equal(exam.questions.filter((q) => q.type === type).length, 1);
    assert.equal(new Set(exam.questions.map((q) => q.id)).size, 4);
  }
  assert.equal(JSON.stringify(b), before);
});
test("score solver agrees with exhaustive mixed-type small-bank combinations including unreachable totals", () => {
  const b = fixture();
  b.questions = b.questions
    .filter((q) => ["blank", "essay"].includes(q.type))
    .flatMap((q) =>
      [25, 75, 150, 225].map((score, i) => ({
        ...q,
        id: q.id + "-" + i,
        score,
      })),
    );
  const possible = new Set();
  for (let mask = 0; mask < 256; mask++) {
    const qs = b.questions.filter((_, i) => mask & (1 << i));
    if (
      qs.filter((q) => q.type === "blank").length === 2 &&
      qs.filter((q) => q.type === "essay").length === 1
    )
      possible.add(qs.reduce((sum, q) => sum + q.score, 0));
  }
  for (let target = 25; target <= 650; target += 25) {
    const config = {
      ...spec(),
      counts: { mcq: 0, blank: 2, essay: 1, boolean: 0 },
      totalScore: String(target / 100),
    };
    if (possible.has(target))
      assert.equal(
        D.generate(b, config, () => 0.3).questions.reduce(
          (sum, q) => sum + q.score,
          0,
        ),
        target,
      );
    else assert.throws(() => D.generate(b, config, () => 0.3), /ترکیبی/);
  }
});
test("deterministic mixed-bank exhaustive oracle preserves exact-score quotas, scope and snapshots", (t) => {
  const random = (initial) => {
    let state = initial;
    return () =>
      (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  };
  const fixtureRandom = random(193729);
  const covered = new Set();
  let banks = 0;
  let targets = 0;
  for (let trial = 0; trial < 64; trial++) {
    const bank = fixture();
    bank.units.push(
      { id: "selected-second", title: "دوم منتخب", courseId: "c" },
      { id: "unselected", title: "انتخاب‌نشده", courseId: "c" },
    );
    bank.questions = [];
    const counts = {};
    let possible = new Set([0]);
    for (const type of Object.keys(D.types)) {
      const count = 1 + Math.floor(fixtureRandom() * 4);
      const scores = Array.from(
        { length: count },
        () => 1 + Math.floor(fixtureRandom() * 6),
      );
      counts[type] = Math.floor(fixtureRandom() * (count + 1));
      if (!counts[type]) covered.add("zero quota");
      if (new Set(scores).size < scores.length) covered.add("repeated marks");
      if (new Set(scores).size > 1) covered.add("different marks");
      const sums = new Set();
      for (let mask = 0; mask < 1 << count; mask++) {
        let selected = 0;
        let total = 0;
        for (let index = 0; index < count; index++)
          if (mask & (1 << index)) {
            selected++;
            total += scores[index];
          }
        if (selected === counts[type]) sums.add(total);
      }
      possible = new Set(
        [...possible].flatMap((total) => [...sums].map((sum) => total + sum)),
      );
      const source = fixture().questions.find(
        (question) => question.type === type,
      );
      bank.questions.push(
        ...scores.map((score, index) => ({
          ...structuredClone(source),
          id: `${trial}-${type}-${index}`,
          unitId: index % 2 ? "selected-second" : "u",
          score,
        })),
        ...["unselected", "u2"].map((unitId) => ({
          ...structuredClone(source),
          id: `${trial}-${type}-${unitId}`,
          unitId,
          score: 1,
        })),
      );
    }
    if (!Object.values(counts).some(Boolean)) continue;
    banks++;
    D.validate(bank);
    const before = JSON.stringify(bank);
    const generationRandom = random(trial + 1);
    const config = {
      ...spec(),
      unitIds: ["u", "selected-second"],
      counts,
    };
    for (let target = 1; target <= Math.max(...possible) + 1; target++) {
      targets++;
      const requested = { ...config, totalScore: (target / 100).toFixed(2) };
      const context = `trial ${trial}, target ${target}`;
      if (!possible.has(target)) {
        covered.add("unreachable total");
        assert.throws(
          () => D.generate(bank, requested, generationRandom),
          /ترکیبی/,
          context,
        );
        continue;
      }
      covered.add("reachable total");
      const exam = D.generate(bank, requested, generationRandom);
      assert.equal(
        exam.questions.reduce((sum, question) => sum + question.score, 0),
        target,
        context,
      );
      assert.equal(
        new Set(exam.questions.map((question) => question.id)).size,
        exam.questions.length,
        context,
      );
      for (const type of Object.keys(D.types))
        assert.equal(
          exam.questions.filter((question) => question.type === type).length,
          counts[type],
          context,
        );
      for (const snapshot of exam.questions) {
        assert.ok(config.unitIds.includes(snapshot.unitId), context);
        const original = bank.questions.find(
          (question) => question.id === snapshot.id,
        );
        const unit = bank.units.find((item) => item.id === original.unitId);
        assert.deepEqual(
          snapshot,
          { ...original, unitTitle: unit.title },
          context,
        );
        assert.notEqual(snapshot, original, context);
        if (snapshot.type === "mcq") {
          covered.add("mcq");
          assert.notEqual(snapshot.options, original.options, context);
        }
      }
    }
    assert.equal(JSON.stringify(bank), before, `trial ${trial} mutated source`);
  }
  assert.deepEqual(
    [...covered].sort(),
    [
      "zero quota",
      "repeated marks",
      "different marks",
      "unreachable total",
      "reachable total",
      "mcq",
    ].sort(),
  );
  t.diagnostic(
    `${targets} targets checked against exhaustive combinations in ${banks} mixed banks`,
  );
});

test("score-search processing limit reports uncertainty without mutating or saving a partial exam", () => {
  const bank = fixture();
  const source = bank.questions.find((question) => question.type === "essay");
  bank.questions = Array.from({ length: 100 }, (_, index) => ({
    ...structuredClone(source),
    id: `budget-${index}`,
    score: (index + 1) * 2,
  }));
  const config = {
    ...spec(),
    counts: { mcq: 0, blank: 0, essay: 50, boolean: 0 },
    totalScore: "50.01",
  };
  const before = JSON.stringify(bank);
  const requested = JSON.stringify(config);
  assert.throws(
    () => D.generate(bank, config, () => 0.3),
    (error) =>
      /حد پردازش/.test(error.message) && /آزمونی ذخیره نشد/.test(error.message),
  );
  assert.equal(JSON.stringify(bank), before);
  assert.equal(JSON.stringify(config), requested);
  assert.equal(bank.exams.length, 0);
});

test("impossible score target never rescales original marks or changes the bank", () => {
  const b = fixture(),
    before = JSON.stringify(b);
  assert.throws(() => D.generate(b, { ...spec(), totalScore: "20" }), /ترکیبی/);
  assert.equal(JSON.stringify(b), before);
  assert.equal(
    D.generate(b, { ...spec(), totalScore: "۵" }).questions.reduce(
      (sum, q) => sum + q.score,
      0,
    ),
    500,
  );
});
test("target score cannot draw matching marks from unselected sections or courses", () => {
  const b = fixture();
  b.questions.push({
    ...b.questions[2],
    id: "foreign-score",
    unitId: "u2",
    score: 2000,
  });
  assert.throws(
    () =>
      D.generate(b, {
        ...spec(),
        counts: { mcq: 0, blank: 0, essay: 1, boolean: 0 },
        totalScore: "20",
      }),
    /ترکیبی/,
  );
});
test("target selection handles five hundred identical marks without recursive stack growth", () => {
  const b = fixture(),
    q = b.questions.find((q) => q.type === "essay");
  b.questions = Array.from({ length: 520 }, (_, i) => ({
    ...q,
    id: "scale-" + i,
    score: 4,
  }));
  const exam = D.generate(b, {
    ...spec(),
    counts: { mcq: 0, blank: 0, essay: 500, boolean: 0 },
    totalScore: "20",
  });
  assert.equal(exam.questions.length, 500);
  assert.equal(
    exam.questions.reduce((sum, q) => sum + q.score, 0),
    2000,
  );
});
test("import rejects coerced question types instead of silently losing them in type filters", () => {
  for (const type of [["essay"], ["mcq"], { toString: () => "essay" }]) {
    const b = fixture();
    b.questions[2].type = type;
    assert.throws(() => D.validate(b), /سؤال یا بارم نامعتبر/);
  }
});
test("section titles are unique within their actual course without delimiter collisions", () => {
  const b = fixture();
  b.courses[0].id = "course:a";
  b.courses[1].id = "course";
  b.units[0].courseId = "course:a";
  b.units[0].title = "b";
  b.units[1].courseId = "course";
  b.units[1].title = "a:b";
  assert.deepEqual(D.parse(D.size(b)), b);
  b.units.push({ id: "third", courseId: "course:a", title: " b " });
  assert.throws(() => D.validate(b), /عنوان خالی یا تکراری/);
});
test("localized score is exact and rejects invalid precision/ranges", () => {
  for (const s of ["۱٫۲۵", "١٫٢٥", "1.25"]) assert.equal(D.score(s), 125);
  for (const s of ["0", "100.01", "1.001", "-1", "NaN", "1e1"])
    assert.throws(() => D.score(s));
  assert.equal(D.score("۰٫۰۱"), 1);
  assert.equal(D.score("100"), 10000);
});
test("all four question types and JSON/BOM round trip", () => {
  const b = fixture();
  assert.deepEqual(D.parse("\uFEFF" + D.size(b)), b);
});

test("new and edited questions reject canonical duplicate choices while historical JSON remains readable", () => {
  const bank = fixture(),
    original = bank.questions[0];
  original.options = ["علی", "علي", "A", "a"];
  const before = JSON.stringify(bank);
  assert.deepEqual(D.parse(before), bank);
  assert.doesNotThrow(() =>
    D.questionEdit({ ...original, text: "متن تازه" }, original),
  );
  assert.throws(
    () => D.questionEdit(structuredClone(original)),
    /چهار پاسخ متمایز/,
  );
  const edited = structuredClone(original);
  edited.options[2] = "B";
  assert.throws(() => D.questionEdit(edited, original), /چهار پاسخ متمایز/);
  const reviewed = D.selectQuestions(bank, spec());
  assert.doesNotThrow(() => D.createReviewedExam(bank, spec(), reviewed));
  reviewed.find((q) => q.type === "mcq").options[2] = "B";
  assert.throws(
    () => D.createReviewedExam(bank, spec(), reviewed),
    /چهار پاسخ متمایز/,
  );
  reviewed.find((q) => q.type === "mcq").options[1] = "حسن";
  assert.doesNotThrow(() => D.createReviewedExam(bank, spec(), reviewed));
  assert.equal(JSON.stringify(bank), before);
});

test("reviewed exam domain enforces its target without rewriting technical whitespace or source questions", () => {
  const bank = fixture(),
    before = JSON.stringify(bank),
    reviewed = D.selectQuestions(bank, spec()),
    essay = reviewed.find((q) => q.type === "essay"),
    mcq = reviewed.find((q) => q.type === "mcq");
  essay.text = "    if ready:\n        run()\n\t";
  essay.answer = "    return value\n";
  essay.explanation = "\t# preserve indentation\n";
  mcq.options[0] = "    print('a  b')\n";
  assert.throws(
    () => D.createReviewedExam(bank, { ...spec(), totalScore: "20" }, reviewed),
    /جمع بارم/,
  );
  const exam = D.createReviewedExam(
    bank,
    { ...spec(), totalScore: "۵" },
    reviewed,
  );
  assert.deepEqual(exam.questions, reviewed);
  assert.notEqual(exam.questions, reviewed);
  assert.equal(JSON.stringify(bank), before);
});
test("sparse and null choice slots cannot enter live questions or archived snapshots", () => {
  for (let missing = 0; missing < 4; missing++) {
    for (const answer of [missing, (missing + 1) % 4]) {
      const bank = fixture();
      bank.questions[0].answer = answer;
      delete bank.questions[0].options[missing];
      assert.throws(() => D.question(bank.questions[0]), /چهار گزینه/);
      assert.throws(() => D.validate(bank), /چهار گزینه/);
      assert.throws(() => D.parse(JSON.stringify(bank)), /چهار گزینه/);

      const archived = fixture();
      archived.exams.push(D.generate(archived, spec()));
      const snapshot = archived.exams[0].questions.find(
        (question) => question.type === "mcq",
      );
      snapshot.answer = answer;
      delete snapshot.options[missing];
      assert.throws(() => D.validate(archived), /چهار گزینه/);
      assert.throws(() => D.parse(JSON.stringify(archived)), /چهار گزینه/);
    }
    const bank = fixture();
    bank.questions[0].options[missing] = null;
    assert.throws(() => D.parse(JSON.stringify(bank)), /چهار گزینه/);
  }
  const complete = fixture();
  complete.exams.push(D.generate(complete, spec()));
  assert.deepEqual(D.parse(D.size(D.validate(complete))), complete);
});

test("rejects invalid options, answer, references, ids, versions and school files", () => {
  for (const change of [
    (b) => b.questions[0].options.pop(),
    (b) => (b.questions[0].options[1] = "الف"),
    (b) => (b.questions[0].answer = null),
    (b) => (b.questions[3].answer = "false"),
    (b) => (b.questions[1].options = []),
    (b) => (b.questions[1].answer = ""),
    (b) => (b.questions[1].unitId = "no"),
    (b) => (b.questions[1].id = "q0"),
    (b) => (b.units[0].courseId = "bad"),
    (b) => (b.version = 2),
    (b) => (b.courses[1].title = "آزمایشی"),
  ]) {
    const b = fixture();
    change(b);
    assert.throws(() => D.validate(b));
  }
  assert.throws(() => D.parse('{"schools":[]}'));
  assert.throws(() => D.parse("{"));
});
test("random selection uses scoped types without replacement and immutable snapshots", () => {
  const b = fixture(),
    e = D.generate(b, spec(), () => 0.4);
  assert.equal(e.questions.length, 4);
  assert.equal(new Set(e.questions.map((q) => q.id)).size, 4);
  assert.equal(
    e.questions.reduce((s, q) => s + q.score, 0),
    500,
  );
  assert.deepEqual(
    e.questions.map((question) => question.type),
    ["mcq", "boolean", "blank", "essay"],
  );
  assert.deepEqual(
    e.questions.find((q) => q.type === "mcq").options,
    b.questions[0].options,
  );
  const frozen = JSON.stringify(e);
  b.questions[0].text = "changed";
  b.questions = [];
  b.units[0].title = "renamed";
  b.courses[0].title = "new";
  assert.equal(JSON.stringify(e), frozen);
  b.exams = [e];
  D.validate(b);
});
test("insufficient pool and invalid counts cannot generate partial exams", () => {
  const b = fixture();
  for (const change of [
    (s) => (s.counts.mcq = 2),
    (s) => (s.counts.mcq = -1),
    (s) => (s.counts.mcq = "1.1"),
    (s) => (s.counts.mcq = 501),
    (s) => (s.counts = { mcq: 0, blank: 0, essay: 0, boolean: 0 }),
    (s) => (s.unitIds = ["u2"]),
    (s) => (s.duration = 601),
    (s) => (s.title = ""),
    (s) => (s.date = "2026-02-31"),
  ]) {
    const s = spec();
    change(s);
    assert.throws(() => D.generate(b, s));
    assert.equal(b.exams.length, 0);
  }
});
test("empty or duplicate exam snapshots rejected", () => {
  const b = fixture(),
    e = D.generate(b, spec());
  b.exams = [e];
  e.questions = [];
  assert.throws(() => D.validate(b));
  e.questions = [b.questions[0], b.questions[0]];
  assert.throws(() => D.validate(b));
});
test("same 20 MiB limit for save export and restore", () => {
  const b = fixture();
  b.questions[0].text = "a".repeat(D.LIMIT);
  assert.throws(() => D.size(b));
  assert.throws(() => D.validate(b));
  assert.throws(() => D.parse(JSON.stringify(b)));
});
test("generation rejects malformed or incomplete specifications with domain errors and no mutations", () => {
  const b = fixture(),
    original = JSON.stringify(b);
  for (const malformed of [undefined, null, "", [], 1, true])
    assert.throws(
      () => D.generate(b, malformed),
      (error) =>
        error instanceof Error &&
        !(error instanceof TypeError) &&
        error.message.includes("مشخصات طرح آزمون"),
    );
  for (const change of [
    (s) => delete s.courseId,
    (s) => (s.courseId = 1),
    (s) => delete s.unitIds,
    (s) => (s.unitIds = "u"),
    (s) => (s.unitIds = {}),
    (s) => (s.unitIds = []),
    (s) => (s.unitIds = ["u", "u"]),
    (s) => (s.unitIds = ["u", null]),
    (s) => delete s.counts,
    (s) => (s.counts = null),
    (s) => (s.counts = []),
    (s) => delete s.counts.mcq,
    (s) => (s.counts.essay = ""),
    (s) => delete s.title,
    (s) => (s.title = 1),
    (s) => delete s.school,
    (s) => (s.school = null),
    (s) => delete s.teacher,
    (s) => (s.teacher = []),
    (s) => delete s.date,
    (s) => (s.date = "2026-02-29"),
    (s) => (s.date = "2026-11-16T00:00:00Z"),
    (s) => delete s.duration,
  ]) {
    const s = spec();
    change(s);
    const before = JSON.stringify(s);
    let randomCalls = 0;
    assert.throws(
      () =>
        D.generate(b, s, () => {
          randomCalls++;
          return 0.5;
        }),
      (error) => error instanceof Error && !(error instanceof TypeError),
    );
    assert.equal(randomCalls, 0);
    assert.equal(JSON.stringify(s), before);
    assert.equal(JSON.stringify(b), original);
  }
});
test("generation enforces the total 500-question limit across otherwise valid type counts", () => {
  const b = fixture();
  b.questions = ["mcq", "blank"].flatMap((type) => {
    const seed = b.questions.find((q) => q.type === type);
    return Array.from({ length: 300 }, (_, i) => ({
      ...structuredClone(seed),
      id: `${type}-${i}`,
    }));
  });
  const s = spec();
  s.counts = { mcq: "۲۵۰", blank: 250, essay: 0, boolean: 0 };
  const before = JSON.stringify(b),
    e = D.generate(b, s, () => 0.5);
  assert.equal(e.questions.length, 500);
  assert.equal(new Set(e.questions.map((q) => q.id)).size, 500);
  assert.equal(e.questions.filter((q) => q.type === "mcq").length, 250);
  assert.equal(
    e.questions.reduce((sum, q) => sum + q.score, 0),
    62500,
  );
  s.counts.mcq = 251;
  let randomCalls = 0;
  assert.throws(
    () =>
      D.generate(b, s, () => {
        randomCalls++;
        return 0.5;
      }),
    /آزمون باید بین ۱ و ۵۰۰ سؤال داشته باشد/,
  );
  assert.equal(randomCalls, 0);
  assert.equal(JSON.stringify(b), before);
});
test("indexed references preserve orphan rejection and exclude questions from another course", () => {
  const b = fixture(),
    foreign = {
      ...structuredClone(b.questions[0]),
      id: "foreign",
      unitId: "u2",
    };
  b.questions.push(foreign);
  const e = D.generate(b, spec(), () => 0.5);
  assert.equal(e.questions.length, 4);
  assert.ok(e.questions.every((q) => q.unitId === "u"));
  const s = spec();
  s.unitIds.push("u2");
  assert.throws(() => D.generate(b, s), /درس و بخش‌های معتبر انتخاب کنید/);
  s.unitIds = ["missing"];
  assert.throws(() => D.generate(b, s), /درس و بخش‌های معتبر انتخاب کنید/);
  const orphanCourse = structuredClone(b);
  orphanCourse.units[0].courseId = "missing";
  assert.throws(() => D.validate(orphanCourse), /ارتباط بخش با درس نامعتبر/);
  const orphanUnit = structuredClone(b);
  orphanUnit.questions[0].unitId = "missing";
  assert.throws(() => D.validate(orphanUnit), /بخش سؤال معتبر نیست/);
});
test("archived questions remain detached after source course and section removal", () => {
  const b = fixture(),
    e = D.generate(b, spec(), () => 0.5),
    frozen = JSON.stringify(e);
  b.exams.push(e);
  b.courses = [];
  b.units = [];
  b.questions = [];
  assert.equal(D.validate(b), b);
  assert.equal(JSON.stringify(e), frozen);
  assert.deepEqual(D.parse(D.size(b)), b);
  const source = fixture(),
    snapshot = D.generate(source, spec(), () => 0.5),
    original = JSON.stringify(source);
  snapshot.questions.find((q) => q.type === "mcq").options[0] = "changed";
  snapshot.questions[0].text = "changed";
  assert.equal(JSON.stringify(source), original);
});
test("validation indexes relationships rather than rescanning course and section identifiers", () => {
  const b = D.empty(),
    reads = { course: 0, unit: 0 };
  const watched = (item, kind) => {
    const id = item.id;
    Object.defineProperty(item, "id", {
      enumerable: true,
      get() {
        reads[kind]++;
        return id;
      },
    });
    return item;
  };
  b.courses = Array.from({ length: 100 }, (_, i) =>
    watched(
      { id: `c-${i}`, title: `Course ${i}`, structure: "chapter" },
      "course",
    ),
  );
  b.units = Array.from({ length: 1000 }, (_, i) =>
    watched({ id: `u-${i}`, courseId: "c-99", title: `Unit ${i}` }, "unit"),
  );
  b.questions = Array.from({ length: 2000 }, (_, i) => ({
    id: `q-${i}`,
    unitId: "u-999",
    type: "blank",
    text: `Question ${i}`,
    answer: "Answer",
    explanation: "",
    score: 100,
  }));
  D.validate(b);
  assert.ok(reads.course <= b.courses.length * 8, JSON.stringify(reads));
  assert.ok(reads.unit <= b.units.length * 8, JSON.stringify(reads));
  reads.course = 0;
  reads.unit = 0;
  const s = spec();
  s.courseId = "c-99";
  s.unitIds = b.units.map((u) => u.id);
  reads.unit = 0;
  s.counts = { mcq: 0, blank: 500, essay: 0, boolean: 0 };
  assert.equal(D.generate(b, s, () => 0.5).questions.length, 500);
  assert.ok(reads.course <= b.courses.length * 10, JSON.stringify(reads));
  assert.ok(reads.unit <= b.units.length * 10, JSON.stringify(reads));
});
test("legacy exact title and option distinctions remain accepted without canonicalization", () => {
  const b = fixture();
  b.courses[0].title = "ریاضی";
  b.courses[1].title = "رياضي";
  b.questions[0].options = ["A", "a", "ی", "ي"];
  assert.equal(D.validate(b), b);
  assert.deepEqual(D.parse(D.size(b)), b);
});
test("new-option comparison normalizes plain Arabic prose but preserves technical content", () => {
  assert.equal(D.optionKey(" A \t"), D.optionKey("A"));
  assert.equal(D.optionKey("a\r\nb"), D.optionKey("a\nb"));
  assert.equal(D.optionKey("كِتاب يكم"), D.optionKey("کِتاب یکم"));
  assert.equal(D.optionKey("على"), D.optionKey("علی"));
  assert.equal(D.optionKey("جای‌خالی"), D.optionKey("جای خالی"));
  assert.equal(D.optionKey(" دو\u200d  واژه\t"), D.optionKey("دو واژه"));
  assert.notEqual(D.optionKey("Ａ"), D.optionKey("A"));
  assert.notEqual(D.optionKey('print("a b")'), D.optionKey('print("a  b")'));
  assert.notEqual(
    D.optionKey("if x:\n  run()"),
    D.optionKey("if x:\n    run()"),
  );
  assert.notEqual(D.optionKey("A"), D.optionKey("a"));
  assert.notEqual(D.optionKey('"علي"'), D.optionKey('"علی"'));
  assert.notEqual(D.optionKey('"الف ب"'), D.optionKey('"الف  ب"'));
  assert.notEqual(D.optionKey("عدد ١"), D.optionKey("عدد ۱"));
  assert.notEqual(D.optionKey("عَلَم"), D.optionKey("عِلْم"));
  assert.notEqual(D.optionKey("کتاب"), D.optionKey("کِتاب"));
  assert.notEqual(D.optionKey("+"), D.optionKey("−"));
});
