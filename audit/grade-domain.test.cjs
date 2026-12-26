"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const context = vm.createContext({ structuredClone });
// Deliberately no DOM, storage or legacy-ui script in this context.
for (const file of ["grade-math.js", "data-boundary.js", "grade-policy.js"])
  vm.runInContext(
    fs.readFileSync(path.join(__dirname, "../assets/scripts", file), "utf8"),
    context,
  );
const policy = context.EduPolicy;

test("modular range reflects the highest continuous mark accepted by registration", () => {
  const p = {
    ...policy.defaults("modular", "1405-1406"),
    continuousStep: 0.3,
    moduleMin: 20,
  };
  assert.equal(
    policy.validate(p),
    true,
    "existing imported settings remain readable",
  );
  assert.equal(policy.parse("5", p, "m", "unit").ok, false);
  assert.equal(policy.parse("4.8", p, "m", "unit").ok, true);
  const range = policy.moduleGradeRange(p);
  assert.equal(range.usableStep, 0.3);
  assert.equal(range.mostamarMax, 4.8);
  assert.equal(range.maxGrade, 19.8);
  assert.equal(range.canPass, false);
  assert.equal(
    policy.moduleGradeRange({ ...p, moduleMin: 19.8 }).canPass,
    true,
  );
  const precise = policy.moduleGradeRange({ ...p, continuousStep: 0.0000003 });
  assert.equal(precise.usableStep, 0.000003);
  assert.equal(precise.mostamarMax, 4.999998);
});

test("grade history uses real values and separates session activities from official grading", () => {
  const module = {
    gradeMode: "standard",
    gradingPolicy: policy.defaults("modular", "1405-1406"),
    poudmans: [{ podScores: { student: {} }, units: [] }],
  };
  assert.equal(policy.hasGrades(module), false);
  module.poudmans[0].podScores.student.m = 0;
  assert.equal(policy.hasGrades(module), true, "zero is a recorded mark");
  assert.equal(
    policy.sessionAffectsGrade(module, {
      scores: [{ type: "positive", value: 0.25 }],
    }),
    false,
  );
  assert.equal(
    policy.sessionAffectsGrade(
      { gradeMode: "standard" },
      { scores: [{ type: "mostamar", value: 12 }] },
    ),
    true,
  );
});

test("grade policy rejects unsafe revision metadata without changing valid score calculations", () => {
  const valid = {
    ...policy.defaults("dual", "1405-1406"),
    revision: Number.MAX_SAFE_INTEGER,
  };
  assert.equal(policy.validate(valid), true);
  assert.equal(policy.dual(valid, 20, 10).final, 17);
  for (const revision of [
    Number.MAX_SAFE_INTEGER + 1,
    Number.MAX_VALUE,
    Infinity,
  ])
    assert.throws(() => policy.validate({ ...valid, revision }), /نسخه یا روش/);
});
test("configurable dual grading uses saved weights and the exact passing threshold", () => {
  const p = {
    ...policy.defaults("dual", "1405-1406"),
    dualConfigurable: true,
    practicalWeight: 60,
    passMin: 12,
  };
  assert.equal(policy.validate(p), true);
  assert.equal(policy.dual(p, 20, 0).final, 12);
  assert.equal(policy.dual(p, 20, 0).passed, false);
  assert.equal(policy.dual(p, 19.999999, 0).passed, false);
  assert.equal(policy.dual(p, 18, 12).final, 15.6);
  assert.equal(policy.dual({ ...p, practicalWeight: 0 }, 20, 10).final, 10);
  assert.equal(policy.dual({ ...p, practicalWeight: 100 }, 20, 10).final, 20);
  assert.match(policy.describe({ gradingPolicy: p }), /60/);
  assert.throws(() => policy.validate({ ...p, practicalWeight: 101 }));
  assert.throws(() => policy.validate({ ...p, passMin: 21 }));
});
test("historical dual policies retain their prior calculation until explicitly configured", () => {
  const old = {
    ...policy.defaults("dual", "1405-1406"),
    practicalWeight: 90,
    passMin: 10,
  };
  assert.equal(policy.dual(old, 20, 0).final, 14);
  assert.equal(policy.dualSettings(old).practicalWeight, 70);
  assert.equal(policy.dualSettings(old).passMin, 14);
});
test("general subjects need one grade, preserve zero and do not use vocational weighting", () => {
  const p = { ...policy.defaults("dual", "1405-1406"), subjectType: "general" };
  assert.equal(policy.validate(p), true);
  assert.equal(policy.dual(p, null, 0).final, 0);
  assert.equal(policy.dual(p, null, 0).complete, true);
  assert.equal(policy.dual(p, 20, 12).final, 12);
  assert.equal(policy.dual(p, 20, null).complete, false);
  assert.equal(policy.dual(p, 20, null).final, null);
  assert.equal(policy.dual(p, null, 8).passed, null);
  assert.throws(() => policy.validate({ ...p, method: "modular" }));
});

test("grade domain works independently and respects the exact passing boundary", () => {
  const p = policy.defaults("dual", "1405-1406");
  assert.equal(policy.dual(p, 20, 0).final, 14);
  assert.equal(policy.dual(p, 20, 0).passed, false);
  assert.equal(policy.dual(p, 19.999999, 0).passed, false);
  assert.equal(policy.dual(p, 18, 12).final, 16.2);
});
test("vocational passing requires the exact written minimum even with high totals and quarter rounding", () => {
  const saved = { ...policy.defaults("dual", "1405-1406"), theoryMin: 0 };
  const original = JSON.stringify(saved);
  for (const p of [saved, { ...saved, dualConfigurable: true }]) {
    for (const calculate of [policy.dual, policy.assessment]) {
      for (const theory of [0, 9.99, 9.999999]) {
        const result = calculate(p, 20, theory);
        assert.ok(result.final >= 14);
        assert.equal(result.complete, true);
        assert.equal(result.passed, false);
        assert.match(result.reason, /نظری کمتر از 10/);
      }
      assert.equal(calculate(p, 20, 10).passed, true);
      assert.equal(calculate(p, 15, 10).passed, false);
      assert.equal(calculate(p, null, 10).passed, null);
      assert.equal(calculate(p, 20, null).passed, null);
    }
  }
  assert.equal(JSON.stringify(saved), original);
  const strict = { ...saved, dualConfigurable: true, theoryMin: 12 };
  assert.equal(policy.dual(strict, 20, 11).passed, false);
  assert.equal(policy.dual(strict, 20, 12).passed, true);
  assert.equal(
    policy.dual({ ...saved, subjectType: "general" }, null, 9).passed,
    null,
  );
});

test("Kardanesh assessments raise the weighted result to the next quarter through the practical grade", () => {
  const p = policy.defaults("dual", "1405-1406"),
    grade = policy.assessment(p, 17, 14);
  assert.equal(grade.rawFinal, 16.1);
  assert.equal(grade.final, 16.25);
  assert.ok(Math.abs(grade.adjustedPractical - 17.214285714285715) < 1e-12);
  assert.equal(policy.dual(p, 17, 14).final, 16.1);
  const updatedTheory = policy.assessment(p, 17, 15);
  assert.equal(updatedTheory.rawFinal, 16.4);
  assert.equal(updatedTheory.final, 16.5);
  assert.ok(
    Math.abs(updatedTheory.adjustedPractical - 17.142857142857142) < 1e-12,
  );
  for (const [raw, final] of [
    [16.25, 16.25],
    [16.250001, 16.5],
    [16.51, 16.75],
    [16.76, 17],
  ])
    assert.equal(policy.assessment(p, raw, raw).final, final);
  assert.equal(policy.assessment(p, 18.5, 13.5).adjustedPractical, undefined);
  assert.equal(policy.assessment(p, 13.99, 13.99).passed, true);
  assert.equal(policy.assessment(p, 17, null).final, null);
});

test("assessment rounding preserves the raw formula when the practical grade cannot reach the quarter", () => {
  const p = policy.defaults("dual", "1405-1406");
  for (const [settings, practical, theory, expected] of [
    [p, 20, 19, 19.7],
    [p, 19.99, 19.9, 19.963],
    [{ ...p, dualConfigurable: true, practicalWeight: 0 }, 17, 16.1, 16.1],
  ]) {
    const grade = policy.assessment(settings, practical, theory);
    assert.equal(grade.final, expected);
    assert.equal(grade.adjustedPractical, undefined);
    assert.equal(grade.quarterRoundingUnavailable, true);
  }
  const atCap = policy.assessment(p, 19.9, 20);
  assert.equal(atCap.adjustedPractical, 20);
  assert.equal(atCap.final, 20);
  const practicalOnly = policy.assessment(
    { ...p, dualConfigurable: true, practicalWeight: 100 },
    16.1,
    19.99,
  );
  assert.equal(practicalOnly.adjustedPractical, 16.25);
  assert.equal(practicalOnly.final, 16.25);
  const fractionalWeight = policy.assessment(
    { ...p, dualConfigurable: true, practicalWeight: 62.5 },
    17,
    14,
  );
  assert.equal(fractionalWeight.adjustedPractical, 17.2);
  assert.equal(fractionalWeight.final, 16);
});

test("rounding retains the written passing minimum and leaves the direct general grade exact", () => {
  const p = {
    ...policy.defaults("dual", "1405-1406"),
    dualConfigurable: true,
    theoryMin: 14.01,
  };
  const weighted = policy.assessment(p, 17, 14);
  assert.equal(weighted.final, 16.25);
  assert.equal(weighted.passed, false);
  const general = policy.assessment(
    { ...p, subjectType: "general" },
    null,
    16.103,
  );
  assert.equal(general.final, 16.103);
  assert.equal(general.adjustedPractical, undefined);
  assert.equal(general.passed, null);
});
test("grade math preserves tiny finite imported grades and rejects zero denominators", () => {
  const p = policy.defaults("dual", "1405-1406");
  for (const value of [1e-100, Number.MIN_VALUE])
    assert.equal(policy.dual(p, value, value).final, value);
  assert.throws(() => context.finiteRatio(1n, 0n));
  assert.equal(context.finiteRatio(-1n, 2n), -0.5);
});
test("grade domain parses Persian digits and keeps missing grades incomplete", () => {
  const p = policy.defaults("dual", "1405-1406");
  assert.equal(policy.parse("۱۸٫۵", p, "practical", "k").value, 18.5);
  assert.equal(policy.parse("۲۱", p, "practical", "k").ok, false);
  assert.equal(policy.dual(p, null, 18).complete, false);
});
test("score records cannot inherit grades or accept reserved identifiers", () => {
  const source = Object.create({ student: { practical: 20 } });
  assert.equal(context.ownScoreRecord(source, "student").practical, undefined);
  for (const id of ["__proto__", "constructor", "toString", "prototype"])
    assert.equal(context.isSafeRecordId(id), false);
  assert.throws(() =>
    context.assertSafeDataTree(JSON.parse('{"__proto__": {"polluted": true}}')),
  );
});
test("modular grading requires competency and honors missing input", () => {
  const p = policy.defaults("modular", "1405-1406");
  assert.equal(policy.moduleResult(p, { m: 2, c: 2 }).final, 12);
  assert.equal(policy.moduleResult(p, { m: 5, c: 1 }).passed, false);
  assert.equal(policy.moduleResult(p, { m: 5 }).complete, false);
});
test("legacy gate settings cannot block a completed module or change its score", () => {
  const p = { ...policy.defaults("modular", "1405-1406"), requireGate: true };
  for (const gate of [undefined, false, true]) {
    const result = policy.moduleResult(p, { m: 5, c: 3, gate });
    assert.equal(result.complete, true);
    assert.equal(result.final, 20);
    assert.equal(result.passed, true);
  }
  assert.equal(policy.moduleResult(p, {}).reason, "نمره‌ای ثبت نشده");
  assert.equal(policy.moduleResult(p, { c: 2 }).reason, "مستمر ثبت نشده");
  assert.equal(policy.moduleResult(p, { m: 0 }).reason, "شایستگی ثبت نشده");
  assert.equal(policy.moduleResult(p, { m: 0, c: 2 }).complete, true);
});
