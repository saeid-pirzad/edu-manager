"use strict";

const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");

const read = (file) =>
    fs.readFileSync(path.join(__dirname, "../src", file), "utf8"),
  plain = (value) => JSON.parse(JSON.stringify(value));

function fixture() {
  const context = vm.createContext({ structuredClone, workspace: {} });
  // Actual shared policies/math, with no browser, storage or workspace runtime.
  for (const file of [
    "domain/grade-math.js",
    "domain/data-boundary.js",
    "domain/grade-policy.js",
    "domain/reporting/academic-results.js",
    "domain/calendar.js",
    "domain/academic-year.js",
    "domain/annual-modules.js",
    "domain/deputy-exchange.js",
    "workspace/domain/defaults-numbers.js",
    "services/grading-results.js",
    "workspace/grading/results.js",
  ])
    vm.runInContext(read(file), context, { filename: file });
  context.knownStudents = (classroom) => [
    ...classroom.students,
    ...(classroom.archivedStudents || []),
  ];
  return context;
}

function lesson(
  context,
  { general = false, modular = false, legacy = false } = {},
) {
  const policy = plain(
    context.EduPolicy.defaults(modular ? "modular" : "dual", "1405-1406"),
  );
  if (general) policy.subjectType = "general";
  return {
    id: "lesson",
    name: "درس آزمایشی",
    teacher: "دبیر آزمایشی",
    gradeMode: modular ? "standard" : "kardanesh",
    ...(legacy ? {} : { gradingPolicy: policy }),
    kardaneshScores: {
      student: {
        midtermPractical: 18,
        midtermTheory: 12,
        practical: 20,
        theory: 0,
      },
    },
    poudmans: modular
      ? [
          {
            id: "pod",
            name: "پودمان اول",
            podScores: { student: { m: 2, c: 2 } },
            units: [
              {
                id: "unit",
                name: "واحد اول",
                unitScores: { student: { m: 0, p: 20 } },
              },
            ],
          },
        ]
      : [],
  };
}

test("precise practical projections keep below-minimum adjusted grades visible", () => {
  const c = fixture(),
    grades = c.EduReportGrades,
    policy = {
      ...c.EduPolicy.defaults("dual", "1405-1406"),
      dualConfigurable: true,
      practicalMin: 20,
    },
    practical = 19.99,
    theory = 19.166666666666668,
    result = {
      practical,
      theory,
      ...c.EduPolicy.assessment(policy, practical, theory),
    };
  assert.equal(result.final, 19.75);
  assert.equal(result.passed, false);
  assert.equal(grades.practicalForResult(result, { display: true }), 19.99);
  assert.equal(grades.practicalForResult(result, { workbook: true }), 19.99);
  const prior = { ...result };
  delete prior.adjustedPracticalDisplay;
  delete prior.adjustedPracticalWorkbookDisplay;
  const restored = grades.withAssessmentPrecision(prior, policy);
  assert.equal(grades.practicalForResult(restored, { display: true }), 19.99);
  assert.equal(prior.adjustedPracticalDisplay, undefined);
});

test("report rounding stays separate from the exact assessment and never displays a failed minimum as passed", () => {
  const c = fixture(),
    grades = c.EduReportGrades,
    policy = {
      ...c.EduPolicy.defaults("dual", "1405-1406"),
      dualConfigurable: true,
      practicalMin: 17.23,
      passMin: 20,
    },
    presentation = grades.practicalPresentation(
      { gradingPolicy: policy },
      true,
    );
  const adjusted = {
    practical: 17,
    theory: 14,
    ...c.EduPolicy.assessment(policy, 17, 14),
  };
  const limit = c.EduPolicy.assessment(policy, 20, 19.999999999999996);
  assert.equal(adjusted.final, 16.25);
  assert.equal(grades.practicalForResult(adjusted), adjusted.adjustedPractical);
  assert.equal(
    grades.practicalForResult(adjusted, { ...presentation, display: true }),
    17.21,
  );
  assert.equal(
    grades.assessmentFinalForReport(adjusted, c.finalText, presentation),
    "16.25",
  );
  assert.equal(
    grades.assessmentFinalForReport(limit, c.finalText, presentation),
    "19.99",
  );
  assert.equal(limit.exactFinal, "19.9999999999999988");
  assert.equal(limit.passed, false);
});

test("Kardanesh report rounds decimal ties and preserves both sides of configured minimums", () => {
  const c = fixture(),
    grades = c.EduReportGrades,
    policy = {
      ...c.EduPolicy.defaults("dual", "1405-1406"),
      dualConfigurable: true,
      passMin: 19.701,
    },
    presentation = grades.practicalPresentation(
      { gradingPolicy: policy },
      true,
    );
  const nearPass = c.EduPolicy.assessment(policy, 20, 19.006667),
    tie = c.EduPolicy.assessment(policy, 20, 19.95);
  assert.equal(nearPass.final, 19.7020001);
  assert.equal(nearPass.passed, true);
  assert.equal(
    grades.assessmentFinalForReport(nearPass, c.finalText, presentation),
    "19.71",
  );
  assert.equal(tie.final, 19.985);
  assert.equal(
    grades.assessmentFinalForReport(tie, c.finalText, presentation),
    "19.99",
  );

  const practicalPolicy = {
      ...policy,
      practicalMin: 16.30571342857143,
      passMin: 14,
    },
    practical = 16,
    theory = 16.120002,
    belowPractical = {
      practical,
      theory,
      ...c.EduPolicy.assessment(practicalPolicy, practical, theory),
    };
  assert.equal(belowPractical.adjustedPractical, practicalPolicy.practicalMin);
  assert.equal(belowPractical.passed, false);
  assert.equal(
    grades.practicalForResult(belowPractical, {
      ...grades.practicalPresentation({ gradingPolicy: practicalPolicy }, true),
      display: true,
    }),
    16.3,
  );

  const incomplete = {
    practical: 17.139,
    theory: null,
    ...c.EduPolicy.assessment(policy, 17.139, null),
  };
  assert.equal(
    grades.practicalForResult(incomplete, { ...presentation, display: true }),
    17.13,
  );
  assert.equal(
    grades.practicalForResult(incomplete, { ...presentation, workbook: true }),
    17.13,
  );
  assert.equal(
    grades.assessmentFinalForReport(incomplete, c.finalText, presentation),
    null,
  );
});

test("whole final grades render without decimals and stay numeric in workbooks", () => {
  const c = fixture(),
    grades = c.EduReportGrades;
  for (const final of [0, 11, 20]) {
    const result = {
      final,
      complete: true,
      threshold: 14,
      passed: final >= 14,
    };
    assert.equal(c.finalText(result), String(final));
    assert.equal(grades.assessmentFinalForReport(result), String(final));
    assert.equal(grades.finalForWorkbook(result, c.finalText), final);
  }
  const belowMinimum = {
    final: 13.999,
    complete: true,
    threshold: 14,
    passed: false,
  };
  assert.equal(c.finalText(belowMinimum), "13.999 (کمتر از 14)");
  assert.equal(
    grades.finalForWorkbook(belowMinimum, c.finalText),
    "13.999 (کمتر از 14)",
  );
  assert.equal(
    grades.assessmentFinalForReport({ final: 14.5, complete: true }),
    "14.50",
  );
});

function parts(first, second = structuredClone(first)) {
  return [first, second].map((course, index) => ({
    period: {
      id: index ? "term_second" : "term_first",
      termKind: index ? "second" : "first",
      term: index ? "دوم" : "اول",
      year: "1405-1406",
      revision: 1,
      closed: false,
    },
    data: {
      settings: { academicYear: "1405-1406" },
      schools: [
        {
          id: "school",
          name: "مدرسه آزمایشی",
          classes: [
            {
              id: "classroom",
              name: "کلاس آزمایشی",
              students: [
                { id: "student", name: "هنرجوی آزمایشی", code: "001" },
              ],
              archivedStudents: [{ id: "archived", name: "هنرجوی بایگانی" }],
              lessons: [course],
            },
          ],
        },
      ],
      sessions: [],
    },
  }));
}

function packet(context, versions) {
  return context.EduDeputyExchange.build({
    sender: { code: "teacher-1", name: "دبیر آزمایشی" },
    schoolId: "school",
    schoolCode: "school-1",
    parts: versions,
    packetId: "packet",
    exportedAt: "2026-11-02T10:00:00.000Z",
  });
}

test("academic report core is independent of DOM, storage and teacher state", () => {
  const c = fixture();
  for (const name of [
    "db",
    "workspace",
    "document",
    "localStorage",
    "indexedDB",
  ])
    Object.defineProperty(c, name, {
      get() {
        throw Error("forbidden ambient dependency: " + name);
      },
    });
  assert.equal(Object.isFrozen(c.EduReportGrades), true);
  assert.equal(c.EduReportGrades.assessment(lesson(c), "student").final, 14);
  assert.equal(
    c.EduReportGrades.modular(lesson(c, { modular: true }), "student")
      .modules[0].final,
    12,
  );
});

test("teacher stage adapters retain complete policy DTOs for dual and general lessons", () => {
  const c = fixture();
  for (const general of [false, true]) {
    const course = lesson(c, { general });
    Object.assign(course.gradingPolicy, {
      dualConfigurable: true,
      practicalWeight: 60,
      practicalMin: 1,
      theoryMin: 2,
      passMin: 12,
    });
    for (const stage of ["midterm", "final"])
      for (const practical of [
        null,
        0,
        1e-100,
        Number.MIN_VALUE,
        19.999999,
        20,
      ])
        for (const theory of [null, 0, 1e-100, 12, 20]) {
          Object.assign(course.kardaneshScores.student, {
            practical,
            theory,
            midtermPractical: practical,
            midtermTheory: theory,
          });
          const rawPractical = general ? null : practical;
          assert.deepEqual(
            plain(c.assessmentResult(course, "student", stage)),
            {
              practical: rawPractical,
              theory,
              ...plain(
                c.EduPolicy.dual(course.gradingPolicy, rawPractical, theory),
              ),
            },
          );
        }
  }
});

test("legacy teacher assessments keep exact prior weighted results and their historical DTO", () => {
  const c = fixture(),
    course = lesson(c, { legacy: true });
  for (const practical of [null, 0, Number.MIN_VALUE, 1e-100, 19.999999, 20])
    for (const theory of [null, 0, Number.MIN_VALUE, 1e-100, 14, 20]) {
      Object.assign(course.kardaneshScores.student, { practical, theory });
      assert.deepEqual(plain(c.assessmentResult(course, "student")), {
        practical,
        theory,
        ...plain(c.weightedKardanesh(practical, theory)),
        complete: practical !== null && theory !== null,
        threshold: 14,
      });
    }
  assert.equal("reason" in c.assessmentResult(course, "missing"), false);
  assert.throws(
    () => c.assessmentResult(course, "student", "unknown"),
    /مرحله/,
  );
});

test("effective weights retain legacy defaults and explicitly configured percentages", () => {
  const c = fixture(),
    course = lesson(c);
  course.gradingPolicy.practicalWeight = 90;
  assert.deepEqual(plain(c.assessmentWeights(course)), {
    practical: 70,
    theory: 30,
  });
  course.gradingPolicy.dualConfigurable = true;
  assert.deepEqual(plain(c.assessmentWeights(course)), {
    practical: 90,
    theory: 10,
  });
  assert.deepEqual(plain(c.assessmentWeights(lesson(c, { legacy: true }))), {
    practical: 70,
    theory: 30,
  });
});

test("stage results ignore inherited score records and never mutate raw inputs", () => {
  const c = fixture(),
    course = lesson(c),
    before = structuredClone(course);
  c.EduReportGrades.assessment(course, "student");
  assert.deepEqual(course, before);
  course.kardaneshScores = Object.create({
    student: { practical: 20, theory: 20 },
  });
  assert.equal(c.assessmentResult(course, "student").complete, false);
});

test("historical frozen totals use four raw stage components, not supplied final values", () => {
  const c = fixture(),
    components = Array.from({ length: 4 }, () => ({
      practical: 18,
      theory: 12,
      practicalWeight: 70,
      final: 999,
      complete: true,
    }));
  assert.deepEqual(plain(c.EduReportGrades.annual(components)), {
    complete: true,
    final: 16.2,
    passed: true,
    threshold: 14,
  });
  assert.throws(
    () => c.EduReportGrades.annual(components.slice(1)),
    /چهار مرحله/,
  );
  components[0].complete = false;
  assert.deepEqual(plain(c.EduReportGrades.annual(components)), {
    complete: false,
    final: null,
    passed: null,
    threshold: 14,
  });
});

test("annual teacher rows preserve order, four stages, exact tiny grades and general semantics", () => {
  const c = fixture();
  for (const general of [false, true])
    for (const grade of [0, Number.MIN_VALUE, 1e-100, 13.999999, 14, 20]) {
      const course = lesson(c, { general });
      Object.assign(course.kardaneshScores.student, {
        practical: grade,
        theory: grade,
        midtermPractical: grade,
        midtermTheory: grade,
      });
      const versions = parts(course),
        before = structuredClone(versions),
        [row] = c.annualGradeRows(
          versions.reverse(),
          "school",
          "classroom",
          "student",
        );
      assert.equal(row.final, null);
      assert.equal(row.complete, true);
      assert.equal(row.passed, null);
      assert.equal(row.threshold, null);
      for (const stage of row.components) {
        assert.equal(stage.final, grade);
        assert.equal(stage.passed, general ? null : grade >= 14);
        assert.equal(stage.threshold ?? null, general ? null : 14);
      }
      assert.deepEqual(
        plain(row.components.map((item) => [item.term, item.stage])),
        [
          ["اول", "midterm"],
          ["اول", "final"],
          ["دوم", "midterm"],
          ["دوم", "final"],
        ],
      );
      assert.deepEqual(versions, before.reverse());
    }
});

test("missing second-term assessments remain incomplete rather than zero", () => {
  const c = fixture(),
    [first] = parts(lesson(c)),
    [row] = c.annualGradeRows([first], "school", "classroom", "student");
  assert.equal(row.complete, false);
  assert.equal(row.final, null);
  assert.deepEqual(plain(row.components.slice(2).map((item) => item.theory)), [
    null,
    null,
  ]);
});

test("each stage retains its own unmet minima without giving the lesson a passing status", () => {
  const c = fixture(),
    course = lesson(c);
  Object.assign(course.gradingPolicy, {
    dualConfigurable: true,
    practicalWeight: 70,
    theoryMin: 10,
    passMin: 14,
  });
  Object.assign(course.kardaneshScores.student, {
    midtermPractical: 20,
    midtermTheory: 0,
    practical: 20,
    theory: 0,
  });
  const [row] = c.annualGradeRows(
    parts(course),
    "school",
    "classroom",
    "student",
  );
  assert.ok(row.components.every((stage) => stage.final === 14));
  assert.ok(row.components.every((stage) => stage.passed === false));
  assert.equal(row.complete, true);
  assert.equal(row.final, null);
  assert.equal(row.passed, null);
});

test("teacher and deputy policy stages are identical including legacy deputy fallback metadata", () => {
  const c = fixture();
  for (const options of [{}, { general: true }, { legacy: true }]) {
    const course = lesson(c, options),
      versions = parts(course),
      before = structuredClone(versions),
      output = packet(c, versions),
      [row] = c.EduDeputyExchange.gradeRows(output),
      fallbackPolicy = {
        ...plain(c.EduPolicy.defaults("dual", "1405-1406")),
        dualConfigurable: false,
      };
    assert.equal(row.stages.length, 4);
    for (const stage of row.stages) {
      const { termKind, stage: name, ...result } = plain(stage);
      assert.ok(["first", "second"].includes(termKind));
      const expected = options.legacy
        ? c.EduReportGrades.assessment(course, "student", name, {
            fallbackPolicy,
          })
        : c.assessmentResult(course, "student", name);
      assert.deepEqual(result, plain(expected));
    }
    assert.deepEqual(versions, before);
  }
});

test("modular results remain annual, exact and identical between teacher and deputy", () => {
  const c = fixture(),
    course = lesson(c, { modular: true });
  for (const score of [
    {},
    { m: 0 },
    { m: 0, c: 3 },
    { m: 5, c: 1 },
    { m: 2, c: 2 },
  ]) {
    course.poudmans[0].podScores.student = score;
    const before = structuredClone(course),
      shared = c.EduReportGrades.modular(course, "student"),
      expected = c.EduPolicy.lesson(
        course.gradingPolicy,
        course.poudmans,
        "student",
      ),
      [row] = c.EduDeputyExchange.gradeRows(packet(c, parts(course))),
      { modules, ...result } = plain(expected);
    assert.deepEqual(plain(shared), plain(expected));
    assert.equal(row.modules.length, 1);
    assert.deepEqual(plain(row.result), result);
    assert.deepEqual(plain(row.modules[0]), {
      id: "pod",
      name: "پودمان اول",
      m: score.m ?? null,
      c: score.c ?? null,
      ...modules[0],
    });
    assert.deepEqual(course, before);
  }
});

test("annual modular teacher traversal still merges terms once with archived students intact", () => {
  const c = fixture(),
    course = lesson(c, { modular: true });
  // Only host-owned non-grade fields are provided by this adapter. All grade
  // calculation and annual merge use the real shared policy and merge modules.
  c.old = { calcStudentLesson: () => ({ hostMetric: 7 }) };
  const versions = parts(course),
    before = structuredClone(versions),
    rows = c.annualTechnicalRows(versions, "school", "classroom");
  assert.equal(rows.length, 2);
  assert.equal(rows[0].term, "سالانه");
  assert.equal(rows[0].final, null);
  assert.equal(rows[0].modules[0].final, 12);
  assert.equal(rows[0].modules[0].continuous, 2);
  assert.equal(rows[0].modules[0].competency, 2);
  assert.equal(rows[0].modules[0].threshold, 12);
  assert.equal(rows[0].units[0].mostamar, 0);
  assert.equal(rows[0].units[0].payani, 20);
  assert.equal(rows[1].complete, false);
  assert.equal(rows[1].final, null);
  assert.deepEqual(versions, before);
});

test("annual modular unit details retain both terms, zero, blank inputs and provenance without changing official grades", () => {
  const c = fixture(),
    first = lesson(c, { modular: true }),
    second = structuredClone(first);
  first.poudmans[0].units[0].unitScores.student = { m: 0, p: 6 };
  second.poudmans[0].units[0].unitScores.student = { m: 14, p: 16 };
  c.old = { calcStudentLesson: () => ({}) };
  const versions = parts(first, second),
    before = structuredClone(versions),
    expected = [
      {
        term: "اول",
        sourcePeriodId: "term_first",
        moduleId: "pod",
        unitId: "unit",
        moduleName: "پودمان اول",
        unitName: "واحد اول",
        mostamar: 0,
        payani: 6,
      },
      {
        term: "دوم",
        sourcePeriodId: "term_second",
        moduleId: "pod",
        unitId: "unit",
        moduleName: "پودمان اول",
        unitName: "واحد اول",
        mostamar: 14,
        payani: 16,
      },
    ];
  for (const order of [versions, [...versions].reverse()]) {
    const rows = c.annualTechnicalRows(order, "school", "classroom"),
      row = rows.find((item) => item.studentId === "student"),
      archived = rows.find((item) => item.studentId === "archived");
    assert.equal(rows.length, 2);
    assert.equal(row.term, "سالانه");
    assert.equal(row.final, null);
    assert.equal(row.modules.length, 1);
    assert.equal(row.modules[0].final, 12);
    assert.deepEqual(plain(row.units), expected);
    assert.deepEqual(
      plain(
        archived.units.map((unit) => [unit.term, unit.mostamar, unit.payani]),
      ),
      [
        ["اول", null, null],
        ["دوم", null, null],
      ],
    );
  }
  assert.deepEqual(versions, before);
});

test("historical unit sources with the same legacy term label stay distinct and deterministic", () => {
  const c = fixture(),
    versions = parts(lesson(c, { modular: true }));
  c.old = { calcStudentLesson: () => ({}) };
  for (const [id, value] of [
    ["legacy_b", 18],
    ["legacy_a", 8],
  ]) {
    const historical = structuredClone(versions[0]);
    historical.period.id = id;
    historical.period.term = "عنوان قدیمی";
    delete historical.period.termKind;
    historical.data.schools[0].classes[0].lessons[0].poudmans[0].units[0].unitScores.student =
      { m: value };
    versions.push(historical);
  }
  const units = (source) =>
    plain(
      c.annualTechnicalRows(source, "school", "classroom", "student")[0].units,
    );
  assert.deepEqual(units(versions), units([...versions].reverse()));
  assert.deepEqual(
    units(versions).map((unit) => [
      unit.sourcePeriodId,
      unit.mostamar,
      unit.payani,
    ]),
    [
      ["term_first", 0, 20],
      ["term_second", 0, 20],
      ["legacy_a", 8, null],
      ["legacy_b", 18, null],
    ],
  );
});

test("modular unit details order by saved term role while preserving customized historical titles", () => {
  const c = fixture(),
    versions = parts(lesson(c, { modular: true }));
  c.old = { calcStudentLesson: () => ({}) };
  Object.assign(versions[0].period, { id: "z_first", term: "عنوان نخست" });
  Object.assign(versions[1].period, { id: "a_second", term: "عنوان بعدی" });
  const [row] = c.annualTechnicalRows(
    [...versions].reverse(),
    "school",
    "classroom",
    "student",
  );
  assert.deepEqual(
    plain(row.units.map((unit) => [unit.sourcePeriodId, unit.term])),
    [
      ["z_first", "عنوان نخست"],
      ["a_second", "عنوان بعدی"],
    ],
  );
});

test("legacy unit rows remain raw per-term records without an invented final", () => {
  const c = fixture(),
    course = lesson(c, { modular: true, legacy: true });
  course.kardaneshScores = {};
  course.poudmans[0].podScores = {};
  const [row] = c.EduDeputyExchange.gradeRows(packet(c, parts(course)));
  assert.equal(row.kind, "legacy");
  assert.equal(row.result, null);
  assert.equal(row.stages.length, 0);
  assert.deepEqual(
    plain(row.units.map((unit) => [unit.termKind, unit.m, unit.p])),
    [
      ["first", 0, 20],
      ["second", 0, 20],
    ],
  );
});
