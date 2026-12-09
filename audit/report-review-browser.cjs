"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");

async function prepareReviewFixture() {
  closeModal();
  goReports();
  const ids = globalThis.__reportSurfaceIds;
  state.reportTab = "daily";
  EduPeriodicReports.selectScope(ids.school);
  Object.assign(EduPeriodicReports.filters, {
    mode: "daily",
    date: "2026-11-02",
    detailLevel: "summary",
  });
  render();
  const actual = await EduPeriodicReports.generate();
  if (!actual) throw Error("The actual daily report did not prepare.");
  const snapshot = await EduV24.prepareReportSnapshot({ annual: false }),
    projectedSource = structuredClone(snapshot.data),
    a = projectedSource.schools[0].classes.find((c) => c.id === ids.a),
    b = projectedSource.schools[0].classes.find((c) => c.id === ids.b);
  delete projectedSource.sessions.find(
    (s) => s.classId === ids.a && s.date === "2026-11-02",
  ).attendance[a.students[2].id];
  const model = EduPeriodicReports.build(projectedSource, {
    mode: "daily",
    date: "2026-11-02",
    schoolId: ids.school,
    audience: "management",
    detailLevel: "summary",
  });
  // These are presentation-only DTOs over the real synthetic fixture IDs.
  // No grade or attendance mutation is persisted to the application's stores.
  model.annualGrades = a.students.map((student, index) => ({
    classId: a.id,
    className: a.name,
    lessonId: a.lessons[0].id,
    lessonName: a.lessons[0].name,
    studentId: student.id,
    studentName: student.name,
    studentCode: student.code,
    final: index === 1 ? null : index === 0 ? 0 : 18,
    complete: index !== 1,
    passed: index === 1 ? null : index !== 0,
    components: ["اول", "دوم"].flatMap((term) =>
      ["midterm", "final"].map((stage) => ({
        term,
        stage,
        practical: index === 1 ? null : index === 0 ? 0 : 18,
        theory: index === 1 ? null : index === 0 ? 0 : 18,
        final: index === 1 ? null : index === 0 ? 0 : 18,
        complete: index !== 1,
      })),
    ),
  }));
  model.technicalGrades = b.students.map((student, studentIndex) => ({
    classId: b.id,
    className: b.name,
    lessonId: b.lessons[0].id,
    lessonName: b.lessons[0].name,
    studentId: student.id,
    studentName: student.name,
    studentCode: student.code,
    method: "modular",
    unitBased: true,
    final: null,
    complete: studentIndex !== 1,
    modules: Array.from({ length: 5 }, (_, moduleIndex) => ({
      id: b.lessons[0].id + "_module_" + moduleIndex,
      name: "پودمان آزمایشی " + (moduleIndex + 1),
      final: null,
      units: Array.from({ length: 2 }, (_, unitIndex) => {
        const first = moduleIndex === 0 && unitIndex === 0,
          missing = first && studentIndex === 1,
          failed = first && studentIndex === 0;
        return {
          id: b.lessons[0].id + "_unit_" + moduleIndex + "_" + unitIndex,
          name: "واحد کار " + (unitIndex + 1),
          final: missing ? null : failed ? 6 : 18,
          complete: !missing,
          passed: missing ? null : !failed,
          inputs: { m: missing ? null : 3, c: missing ? null : failed ? 1 : 3 },
        };
      }),
    })),
  }));
  globalThis.__reportReviewFixture = {
    actual,
    model,
    snapshot,
    projectedSource,
  };
  return {
    actualQuality: EduReportCompleteness.build(actual),
    actualAttendanceRate: actual.summary.attendanceRate,
    quality: EduReportCompleteness.build(model),
    academic: EduReportAcademicSummary.build(model),
  };
}

async function preparePrivacyFixture() {
  const fixture = globalThis.__reportReviewFixture,
    ids = globalThis.__reportSurfaceIds,
    source = structuredClone(fixture.projectedSource),
    selected = ids.a + "_student_1";
  for (const school of source.schools)
    for (const classroom of school.classes)
      for (const student of classroom.students)
        if (student.id !== selected) student.name = "PRIVATE_OTHER_PERSON";
  for (const session of source.sessions) {
    for (const student of session.roster)
      if (student.id !== selected) student.name = "PRIVATE_HISTORICAL_PERSON";
    for (const score of session.scores)
      if (score.studentId !== selected) score.note = "PRIVATE_OTHER_NOTE";
  }
  const parent = EduPeriodicReports.build(source, {
    mode: "daily",
    date: "2026-11-02",
    schoolId: ids.school,
    classId: ids.a,
    studentId: selected,
    audience: "parent",
  });
  parent.annualGrades = fixture.model.annualGrades.filter(
    (grade) => grade.studentId === selected && grade.classId === ids.a,
  );
  parent.technicalGrades = [];
  const installation = await EduV24.snapshotInstallation();
  Object.assign(fixture, {
    parent,
    parentSource: source,
    projectedSourceJSON: JSON.stringify(fixture.projectedSource),
    parentSourceJSON: JSON.stringify(source),
    installationJSON: JSON.stringify({
      activeWorkspace: installation.activeWorkspace,
      stores: installation.stores,
    }),
    modelJSON: JSON.stringify(fixture.model),
    parentJSON: JSON.stringify(parent),
  });
  return {
    parentQuality: EduReportCompleteness.build(parent),
    parentAcademic: EduReportAcademicSummary.build(parent),
  };
}

function showReviewFixture(audience) {
  const fixture = globalThis.__reportReviewFixture,
    model = audience === "parent" ? fixture.parent : fixture.model;
  fixture.current = model;
  document.getElementById("periodicReportOutput").innerHTML =
    EduPeriodicReports.documentHtml(model);
  document
    .querySelector(".periodic-document")
    .scrollIntoView({ block: "start" });
  window.scrollBy(0, -80);
}

function inspectReview() {
  const fixture = globalThis.__reportReviewFixture,
    model = fixture.current,
    doc = document.querySelector(".periodic-document"),
    parent = model.audience === "parent",
    followup = doc.querySelector(".report-followup"),
    profile = doc.querySelector(".report-parent-performance"),
    disclosure = doc.querySelector(".report-session-disclosure"),
    groups = [...doc.querySelectorAll(".report-class-group")],
    expectedScores = model.sessions.reduce(
      (sum, session) =>
        sum +
        session.participants.reduce(
          (count, pupil) => count + pupil.scores.length,
          0,
        ),
      0,
    );
  let followupInteractive = parent;
  if (!parent) {
    const first = groups[0];
    first.querySelector(":scope > summary").click();
    followupInteractive =
      first.open &&
      [...first.querySelectorAll(".report-student-row")].every(
        (node) => node.getClientRects().length > 0,
      );
    first.querySelector(":scope > summary").click();
  }
  return {
    reviewRemoved:
      !doc.querySelector('[class*="report-review"]') &&
      !doc.textContent.includes("وضعیت ثبت و پیگیری"),
    correctAudience:
      doc.querySelector("[data-report-audience]").dataset.reportAudience ===
      model.audience,
    schoolLearnerFollowupRetained: parent
      ? !followup
      : !!followup &&
        doc.querySelectorAll(".report-student-row").length ===
          model.students.length &&
        groups.length === 2,
    followupInteractive,
    parentProfileRetained: parent
      ? !!profile &&
        profile.querySelectorAll("[data-performance-metric]").length === 5 &&
        profile.querySelectorAll(".report-performance-record").length ===
          expectedScores
      : !profile,
    sessionsRetained:
      !!disclosure &&
      !disclosure.open &&
      doc.querySelectorAll(".periodic-session").length ===
        model.sessions.length,
    gradeOutputsRetained:
      doc.querySelectorAll(".annual-grades .assessment-student").length ===
        model.annualGrades.length &&
      doc.querySelectorAll(".annual-grade-components > span").length ===
        model.annualGrades.reduce(
          (count, grade) => count + grade.components.length,
          0,
        ) &&
      model.technicalGrades.every((grade) =>
        grade.modules.every((module) => doc.textContent.includes(module.name)),
      ),
    privacy:
      !parent || !/PRIVATE_/.test(doc.textContent + JSON.stringify(model)),
    onlySelectedStudent:
      !parent ||
      (model.students.length === 1 &&
        model.students[0].studentId ===
          globalThis.__reportSurfaceIds.a + "_student_1"),
    noPageOverflow: document.documentElement.scrollWidth <= innerWidth + 1,
    noSurfaceOverflow: doc.scrollWidth <= doc.clientWidth + 1,
    modelsUnchanged:
      JSON.stringify(fixture.model) === fixture.modelJSON &&
      JSON.stringify(fixture.parent) === fixture.parentJSON,
    sourcesUnchanged:
      JSON.stringify(fixture.projectedSource) === fixture.projectedSourceJSON &&
      JSON.stringify(fixture.parentSource) === fixture.parentSourceJSON,
  };
}

async function inspectReviewPrint() {
  const fixture = globalThis.__reportReviewFixture,
    originalFlag = window.__EDU_PRINT_TEST__,
    source = document.querySelector(".periodic-document"),
    before = source.textContent;
  try {
    window.__EDU_PRINT_TEST__ = true;
    const printed = await EduV24.printReport(
      document.querySelector("[data-periodic-print]"),
      {
        context: fixture.snapshot.context,
        validate: () =>
          JSON.stringify(fixture.model) === fixture.modelJSON &&
          JSON.stringify(fixture.parent) === fixture.parentJSON,
      },
    );
    window.addEventListener(
      "beforeprint",
      () => {
        const root = document.getElementById("printRoot");
        globalThis.__reportReviewNativePrinted =
          !!root &&
          !root.querySelector('[class*="report-review"]') &&
          !root.textContent.includes("وضعیت ثبت و پیگیری") &&
          root.querySelectorAll(".periodic-session").length ===
            fixture.current.sessions.length;
      },
      { once: true },
    );
    return {
      printed,
      sourceUnchanged: source.textContent === before,
      sourceStillClosed: [
        ...source.querySelectorAll(
          ".report-class-group,.report-session-disclosure",
        ),
      ].every((details) => !details.open),
    };
  } finally {
    if (originalFlag === undefined) delete window.__EDU_PRINT_TEST__;
    else window.__EDU_PRINT_TEST__ = originalFlag;
  }
}

function inspectPrintedVisibility() {
  const model = globalThis.__reportReviewFixture.current,
    parent = model.audience === "parent",
    print = document.getElementById("printRoot"),
    source = document.querySelector("#periodicReportOutput .periodic-document"),
    records = (node) =>
      JSON.stringify(
        [...node.querySelectorAll(".report-performance-record")].map(
          (row) => row.textContent,
        ),
      ),
    students = [...print.querySelectorAll(".report-student-row")],
    components = [...print.querySelectorAll(".annual-grade-components > span")];
  return {
    reviewRemoved:
      !print.querySelector('[class*="report-review"]') &&
      !print.textContent.includes("وضعیت ثبت و پیگیری"),
    schoolLearnerFollowupRetained:
      parent ||
      (students.length === model.students.length &&
        students.every((node) => node.getClientRects().length > 0)),
    parentPerformanceRetained:
      !parent ||
      (print.querySelectorAll("[data-performance-metric]").length === 5 &&
        records(print) === records(source) &&
        [...print.querySelectorAll(".report-performance-record")].every(
          (node) => node.getClientRects().length > 0,
        )),
    gradeOutputsRetained:
      print.querySelectorAll(".annual-grades .assessment-student").length ===
        model.annualGrades.length &&
      components.length ===
        model.annualGrades.reduce(
          (count, grade) => count + grade.components.length,
          0,
        ) &&
      components.every((node) => node.getClientRects().length > 0),
    sessionsRetained:
      print.querySelectorAll(".periodic-session").length ===
        model.sessions.length &&
      [...print.querySelectorAll(".periodic-session")].every(
        (node) => node.getClientRects().length > 0,
      ),
    disclosuresExpanded: !print.querySelector(
      "details.report-class-group,details.report-session-disclosure,details.report-session-compact",
    ),
    privacy: !parent || !/PRIVATE_/.test(print.textContent),
  };
}

async function inspectUnchanged() {
  const fixture = globalThis.__reportReviewFixture,
    installation = await EduV24.snapshotInstallation();
  return (
    fixture.installationJSON ===
      JSON.stringify({
        activeWorkspace: installation.activeWorkspace,
        stores: installation.stores,
      }) &&
    JSON.stringify(fixture.model) === fixture.modelJSON &&
    JSON.stringify(fixture.parent) === fixture.parentJSON &&
    JSON.stringify(fixture.projectedSource) === fixture.projectedSourceJSON &&
    JSON.stringify(fixture.parentSource) === fixture.parentSourceJSON
  );
}

async function run(env) {
  const { evaluate, cdp, cases } = env,
    previews = fs.mkdtempSync(
      path.join(os.tmpdir(), "edu-report-review-removed-"),
    );
  await require("./browser-ready.cjs")(env);
  try {
    await evaluate(
      "(" + require("./report-surface-layout.cjs").setup.toString() + ")()",
    );
    const data = await evaluate("(" + prepareReviewFixture.toString() + ")()");
    Object.assign(
      data,
      await evaluate("(" + preparePrivacyFixture.toString() + ")()"),
    );
    cases.push({
      id: "report-review-removal-keeps-domain-quality",
      name: "Removing report review UI preserves actual completeness and academic follow-up calculations",
      pass:
        data.actualQuality.expected === 6 &&
        data.actualQuality.recorded === 6 &&
        data.actualQuality.completionRate === 100 &&
        data.actualAttendanceRate === 50 &&
        data.quality.expected === 6 &&
        data.quality.recorded === 5 &&
        data.quality.unknown === 1 &&
        data.quality.partialSessions === 1 &&
        data.academic.totals.assessments === 33 &&
        data.academic.totals.incomplete === 2 &&
        data.academic.totals.needsCompensation === 2 &&
        data.academic.followup.length === 4 &&
        data.parentQuality.expected === 1 &&
        data.parentQuality.recorded === 1 &&
        data.parentQuality.completionRate === 100 &&
        data.parentAcademic.totals.assessments === 1 &&
        data.parentAcademic.totals.needsCompensation === 1,
      observed: data,
    });
    for (const audience of ["management", "parent"]) {
      for (const width of [320, 390, 768, 1280]) {
        await cdp("Emulation.setEmulatedMedia", { media: "" });
        await cdp("Emulation.setDeviceMetricsOverride", {
          width,
          height: 1000,
          deviceScaleFactor: 1,
          mobile: width < 1000,
        });
        await evaluate(
          "(" + showReviewFixture.toString() + ")('" + audience + "')",
        );
        const screen = await evaluate("(" + inspectReview.toString() + ")()");
        cases.push({
          id: "report-review-removed-screen-" + audience + "-" + width,
          name:
            "Review UI is removed without losing " +
            audience +
            " report content at " +
            width,
          pass: Object.values(screen).every((value) => value === true),
          observed: screen,
        });
        if (width === 390 || width === 1280) {
          const screenshot = await cdp("Page.captureScreenshot", {
            format: "png",
          });
          fs.writeFileSync(
            path.join(previews, audience + "-" + width + ".png"),
            Buffer.from(screenshot.data, "base64"),
          );
        }
        const prepared = await evaluate(
          "(" + inspectReviewPrint.toString() + ")()",
        );
        await cdp("Emulation.setEmulatedMedia", { media: "print" });
        const print = await evaluate(
          "(" + inspectPrintedVisibility.toString() + ")()",
        );
        const pdf = await cdp("Page.printToPDF", {
          printBackground: true,
          preferCSSPageSize: true,
          displayHeaderFooter: false,
        });
        const bytes = Buffer.from(pdf.data, "base64"),
          nativePrinted = await evaluate(
            "globalThis.__reportReviewNativePrinted === true",
          );
        cases.push({
          id: "report-review-removed-print-" + audience + "-" + width,
          name:
            "Guarded native printing omits removed review and retains " +
            audience +
            " evidence at " +
            width,
          pass:
            Object.values(prepared).every((value) => value === true) &&
            Object.values(print).every((value) => value === true) &&
            nativePrinted &&
            bytes.subarray(0, 5).toString() === "%PDF-" &&
            bytes.length > 1000,
          observed: {
            ...prepared,
            ...print,
            nativePrinted,
            pdfBytes: bytes.length,
          },
        });
        if (width === 390 || width === 1280)
          fs.writeFileSync(
            path.join(previews, audience + "-" + width + ".pdf"),
            bytes,
          );
        await cdp("Emulation.setEmulatedMedia", { media: "" });
        await evaluate(
          "document.getElementById('printRoot')?.remove(); document.getElementById('printPageStyle')?.remove(); delete globalThis.__reportReviewNativePrinted",
        );
      }
    }
    const unchanged = await evaluate("(" + inspectUnchanged.toString() + ")()");
    cases.push({
      id: "report-review-removal-no-data-mutation",
      name: "Rendering and native printing both audiences leave every installation store and report source unchanged",
      pass: unchanged,
    });
  } finally {
    console.log("Removed review previews: " + previews);
    await cdp("Emulation.setEmulatedMedia", { media: "" });
    await cdp("Emulation.clearDeviceMetricsOverride");
    await evaluate(
      "document.getElementById('printRoot')?.remove(); document.getElementById('printPageStyle')?.remove(); delete globalThis.__reportReviewFixture; delete globalThis.__reportReviewNativePrinted; globalThis.__reportSurfaceCleanup?.()",
    );
  }
}

module.exports = run;
if (require.main === module)
  require("./data-integrity.cjs")
    .main({ stage: "report-review-browser", runExtra: run })
    .catch((error) => {
      console.error(error.stack || String(error));
      process.exitCode = 2;
    });
