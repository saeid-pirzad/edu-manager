(function (root) {
  "use strict";
  const D = root.EduQuestionBank;
  const fail = (message) => {
    throw Error(message);
  };
  function freeze(value) {
    if (value && typeof value === "object") {
      for (const child of Object.values(value)) freeze(child);
      Object.freeze(value);
    }
    return value;
  }
  function create(bank, scope) {
    D.validate(bank);
    if (!scope || typeof scope !== "object" || Array.isArray(scope))
      fail("درس و فصل یا پودمان خروجی را مشخص کنید.");
    const { courseId, unitId = "" } = scope;
    const course = bank.courses.find((item) => item.id === courseId);
    if (!course) fail("درس انتخاب‌شده در بانک سؤال وجود ندارد.");
    const unitLabel = course.structure === "module" ? "پودمان" : "فصل";
    const units = bank.units.filter((unit) => unit.courseId === course.id);
    if (unitId !== "" && !units.some((unit) => unit.id === unitId))
      fail(`${unitLabel} انتخاب‌شده متعلق به این درس نیست یا وجود ندارد.`);
    const sections = units
      .filter((unit) => unitId === "" || unit.id === unitId)
      .map((unit) => ({ id: unit.id, title: unit.title, questions: [] }));
    const byId = new Map(sections.map((section) => [section.id, section]));
    let questionCount = 0;
    for (const question of bank.questions) {
      const section = byId.get(question.unitId);
      if (!section) continue;
      section.questions.push(structuredClone(question));
      questionCount++;
    }
    if (!questionCount)
      fail(
        unitId === ""
          ? "در این درس سؤالی برای خروجی وجود ندارد."
          : `در ${unitLabel} انتخاب‌شده سؤالی برای خروجی وجود ندارد.`,
      );
    return freeze({
      courseId: course.id,
      courseTitle: course.title,
      structure: course.structure,
      unitLabel,
      questionCount,
      sections: sections.filter((section) => section.questions.length),
    });
  }
  root.EduQuestionBankLibraryExport = { create };
})(globalThis);
