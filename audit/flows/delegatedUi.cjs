"use strict";
module.exports = async function delegatedUi() {
  const cases = [];
  const check = (id, name, pass) =>
    cases.push({ id, name, pass: !!pass, observed: {} });
  closeModal();
  await EduV24.test.settle();
  goSchools();
  const school = db.schools[0],
    classroom = school.classes[0];
  const count = db.schools.length;
  const creation = document.querySelector('form[data-entity-create="school"]');
  const submit = new Event("submit", { bubbles: true, cancelable: true });
  creation.dispatchEvent(submit);
  await new Promise((resolve) => setTimeout(resolve, 20));
  check(
    "DU01",
    "delegated school submit prevents navigation and displays validation without adding data",
    submit.defaultPrevented &&
      db.schools.length === count &&
      !!document.getElementById("schoolCreateError").textContent,
  );
  document
    .querySelector(
      '[data-legacy-click="dashboard-open"][data-key="' + school.id + '"]',
    )
    .click();
  check(
    "DU02",
    "delegated dashboard school button navigates using an escaped data identifier",
    state.schoolId === school.id && state.view === "school",
  );
  document
    .querySelector(
      '[data-legacy-click="dashboard-open"][data-key="' + classroom.id + '"]',
    )
    .click();
  check(
    "DU03",
    "delegated dashboard class button survives page replacement",
    state.classId === classroom.id && state.view === "class",
  );
  document.querySelector('[data-workspace-action="periods"]').click();
  for (
    let attempt = 0;
    attempt < 100 && !document.querySelector("#modalBody .academic-year-hub");
    attempt++
  )
    await new Promise((resolve) => setTimeout(resolve, 10));
  check(
    "DU04",
    "workspace year command opens the single-year hub with assessment controls and no multi-year creation",
    document.getElementById("modalTitle").textContent === "سال تحصیلی" &&
      !!document.querySelector("#modalBody .academic-year-hub") &&
      !document.querySelector(
        '#modalBody form[data-workspace-submit="create-academic-year"]',
      ) &&
      !!document.querySelector(
        '#modalBody [data-workspace-action="term-records"]',
      ) &&
      !document.getElementById("newAcademicYear") &&
      !document.getElementById("periodTerm"),
  );
  closeModal();
  showModal(
    "Calendar delegation",
    '<input id="delegatedDate" type="date" value="' + todayISO() + '">',
  );
  initShamsiPickers();
  document.getElementById("delegatedDate").nextElementSibling.click();
  const before = [calViewYear, calViewMonth].join("-");
  document.querySelector('#calPopup [data-calendar-direction="1"]').click();
  check(
    "DU05",
    "delegated calendar month navigation remains open and changes month under CSP",
    calPopup.classList.contains("open") &&
      [calViewYear, calViewMonth].join("-") !== before,
  );
  closeShamsiCalendar();
  const dateField = document.getElementById("delegatedDate");
  dateField.min = dateField.value;
  dateField.max = dateField.value;
  dateField.nextElementSibling.click();
  const boundedMonth = [calViewYear, calViewMonth].join("-");
  const nextMonth = document.querySelector(
    '#calPopup [data-calendar-direction="1"]',
  );
  nextMonth.click();
  check(
    "DU05-RANGE",
    "native date bounds retain the one allowed day and prevent navigation outside its month",
    nextMonth.disabled &&
      document.querySelector('#calPopup [data-calendar-direction="-1"]')
        .disabled &&
      [calViewYear, calViewMonth].join("-") === boundedMonth &&
      document.querySelectorAll("#calPopup .cal-days button:not(:disabled)")
        .length === 1,
  );
  const selectedDate = dateField.value;
  let dateEvents = 0;
  dateField.addEventListener("change", () => dateEvents++);
  const allowedDates = document.querySelectorAll(
    "#calPopup .cal-days button:not(:disabled)",
  );
  dateField.readOnly = true;
  allowedDates[0]?.click();
  check(
    "DU05-LOCK",
    "the actual popup ignores a field made readonly after opening, without dispatching a date change",
    allowedDates.length === 1 &&
      dateField.value === selectedDate &&
      dateEvents === 0 &&
      !calPopup.classList.contains("open"),
  );
  document.querySelector("#calPopup .calendar-close").click();
  check(
    "DU06",
    "delegated calendar close action closes only the popup",
    !calPopup.classList.contains("open") &&
      !document.getElementById("modal").classList.contains("hidden"),
  );
  closeModal();
  goReports();
  document
    .querySelector(
      '[data-legacy-click="reports-navigation:0"][data-legacy-click-arg2="daily"]',
    )
    .click();
  const managementOnly =
    EduPeriodicReports.filters.audience === "management" &&
    !EduPeriodicReports.filters.studentId &&
    !document.querySelector(
      '[data-legacy-change="reports-periodic-render:0"],[data-legacy-change="reports-periodic-render:5"]',
    );
  document
    .querySelector(
      '[data-legacy-click="reports-navigation:0"][data-legacy-click-arg2="karnameh"]',
    )
    .click();
  const originalClassControl = document.getElementById("karnamehClass"),
    schoolControl = document.querySelector(
      '#karnamehSchool[data-legacy-change="reports-student:0"]',
    );
  schoolControl.value = school.id;
  schoolControl.dispatchEvent(new Event("change", { bubbles: true }));
  const classControl = document.querySelector(
    '#karnamehClass[data-legacy-change="reports-student:1"]',
  );
  classControl.value = classroom.id;
  classControl.dispatchEvent(new Event("change", { bubbles: true }));
  const pupilControl = document.querySelector(
      '#karnamehStudent[data-legacy-change="reports-student:2"]',
    ),
    studentId = classroom.students.at(-1)?.id || "";
  if (studentId) {
    pupilControl.value = studentId;
    pupilControl.dispatchEvent(new Event("change", { bubbles: true }));
  }
  const selection = EduV24.getStudentReportSelection();
  check(
    "DU07",
    "delegated Student tab and school, class and pupil selections survive page replacement under CSP",
    managementOnly &&
      originalClassControl !== classControl &&
      !classControl.isConnected &&
      !pupilControl.isConnected &&
      !!studentId &&
      selection.view === "reports" &&
      selection.reportTab === "karnameh" &&
      selection.schoolId === school.id &&
      selection.classId === classroom.id &&
      selection.studentId === studentId &&
      document.getElementById("karnamehStudent").value === studentId &&
      !!document.getElementById("karnamehTabOutput"),
  );
  goMaster();
  const settings = document.querySelector("details.week-settings");
  settings.open = !settings.open;
  await new Promise((resolve) => setTimeout(resolve, 20));
  check(
    "DU08",
    "non-bubbling settings toggle preserves its open state under CSP",
    state.masterSettingsOpen === settings.open,
  );
  goSchools();
  return cases;
};
