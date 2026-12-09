"use strict";
module.exports = async function periodLabelEvents() {
  const results = [],
    check = (id, name, pass, observed = {}) =>
      results.push({ id, name, pass: !!pass, observed });
  closeModal();
  await EduV24.test.settle();
  const before = EduV24.getReportContext(),
    savedData = JSON.stringify(db),
    catalog = (await EduV24.snapshotInstallation()).stores.catalog,
    inspectRows = (hub) => {
      const rows = [...hub.querySelectorAll(".academic-year-list > ul > li")],
        entries = rows.map((row) => ({
          id: row.querySelector('[data-workspace-action="switch-period"]')
            ?.dataset.key,
          year: row.querySelector(".academic-year-identity bdi")?.textContent,
          selected: row.dataset.selected === "true",
          current: !!row.querySelector(
            '[data-workspace-action="switch-period"][disabled][aria-current="true"]',
          ),
        }));
      return {
        entries,
        matches:
          entries.length === catalog.length &&
          new Set(entries.map((entry) => entry.id)).size === catalog.length &&
          catalog.every((period) =>
            entries.some(
              (entry) => entry.id === period.id && entry.year === period.year,
            ),
          ) &&
          entries.filter((entry) => entry.selected).length === 1 &&
          entries.every(
            (entry) =>
              entry.selected === (entry.id === before.id) &&
              entry.current === (entry.id === before.id),
          ),
      };
    };
  await EduV24.openPeriods({ notice: "<academic-year-notice>" });
  const hub = document.querySelector(".period-hub"),
    initial = inspectRows(hub);
  check(
    "PL01",
    "the academic-year hub lists every saved year once and identifies the selected year",
    initial.matches,
    initial,
  );
  check(
    "PL02",
    "the annual hub offers year creation without semester or custom-label controls and inline handlers",
    !!hub.querySelector("#academicYearCreate") &&
      !hub.querySelector("#periodTerm, #periodLabelEditor") &&
      ![hub, ...hub.querySelectorAll("*")].some((element) =>
        [...element.attributes].some((attribute) =>
          /^on/i.test(attribute.name),
        ),
      ),
  );
  check(
    "PL03",
    "opening the annual hub escapes its notice and preserves saved data, identity and revision",
    hub.textContent.includes("<academic-year-notice>") &&
      !hub.querySelector("academic-year-notice") &&
      JSON.stringify(db) === savedData &&
      EduV24.getReportContext().revision === before.revision &&
      EduV24.getReportContext().id === before.id,
  );
  closeModal();
  await EduV24.openPeriods();
  const reopened = inspectRows(document.querySelector(".period-hub"));
  check(
    "PL04",
    "reopening the annual hub preserves its year entries, selection and saved data without custom-label editing",
    reopened.matches &&
      JSON.stringify(db) === savedData &&
      !document.getElementById("periodLabelEditor") &&
      EduV24.getReportContext().id === before.id &&
      EduV24.getReportContext().revision === before.revision,
    reopened,
  );
  closeModal();
  return results;
};
