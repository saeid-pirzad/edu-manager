// Bind to this form instance only after the modal accepts replacement.
function bindCourseFormEvents(form) {
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void save().catch(error);
  });
  form.querySelector("#course_branch").addEventListener("change", toggleBranch);
  form.querySelector("#course_method").addEventListener("change", toggleMethod);
  form.querySelector("#course_usage").addEventListener("change", toggleMethod);
  form
    .querySelector("#course_modularScope")
    .addEventListener("change", toggleModularScope);
  form
    .querySelector("#course_practicalWeight")
    .addEventListener("input", syncTheoryWeight);
  form
    .querySelector("#course_subjectType")
    ?.addEventListener("change", toggleMethod);
  form
    .querySelector("[data-course-cancel]")
    .addEventListener("click", () => cancelEditor());
}
