"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
function fixture() {
  const slots = [
    "assessment-1",
    "assessment-2",
    "assessment-3",
    "assessment-4",
  ];
  const button = { disabled: false, isConnected: true },
    form = {
      isConnected: true,
      querySelector: () => button,
      addEventListener() {},
    };
  const nodes = {
    academicYearCreate: form,
    academicYearValue: { value: "1406-1407" },
    academicYearCopy: { checked: true },
  };
  const lesson = {
    id: "lesson",
    name: "course",
    gradeMode: "kardanesh",
    courseInfo: { year: "1405-1406" },
    gradingPolicy: { confirmed: true, revision: 7 },
    assessmentScores: Object.fromEntries(
      slots.map((slot) => [slot, { student: { practical: 0, theory: 12 } }]),
    ),
    poudmans: [
      {
        podScores: { student: { m: 0, c: 2 } },
        units: [
          {
            unitScores: { student: { m: 0, p: 12 } },
            competencyScores: { student: { m: 0, c: 2 } },
          },
        ],
      },
    ],
  };
  const database = {
    schemaVersion: 27,
    settings: { academicYear: "1405-1406" },
    schools: [
      {
        id: "school",
        classes: [
          {
            id: "class",
            students: [{ id: "student" }],
            archivedStudents: [{ id: "old" }],
            lessons: [lesson],
          },
        ],
      },
    ],
    sessions: [{ id: "session" }],
    notHeldSessions: [{ id: "marker" }],
    masterSchedule: { 6: { 1: { classId: "class" } } },
    migrationWarnings: ["old"],
  };
  const rows = [
    { id: "current", scope: "academic-year", year: "1405-1406", revision: 2 },
    { id: "old", scope: "academic-year", year: "1404-1405", revision: 3 },
  ];
  const effects = { installs: [], switches: [], html: "", saved: 0 };
  const c = vm.createContext({
    workspace: { ...rows[0] },
    connection: {},
    installationToken: "one",
    state: {},
    db: structuredClone(database),
    writer: Promise.resolve(),
    clone: structuredClone,
    document: { getElementById: (id) => nodes[id] || null },
    EduAcademicYear: {
      normalize: (v) => {
        if (!/^\d{4}-\d{4}$/.test(v)) throw Error("invalid year");
        return v;
      },
    },
    EduAcademicYearModel: { slots },
    EduPolicy: { identity: (_lesson, year) => ({ year }) },
    v24DefaultDB: () => ({
      schemaVersion: 27,
      settings: {},
      schools: [],
      sessions: [],
      masterSchedule: {},
    }),
    normalizeDB: (value) => value,
    flushDrafts: async () => {},
    assertWorkspaceReadable() {
      if (c.locked) throw Error("locked");
    },
    captureWorkspaceContext: () => ({
      id: c.workspace.id,
      revision: c.workspace.revision,
    }),
    assertWorkspaceContext: (context) => {
      if (
        c.workspace.id !== context.id ||
        c.workspace.revision !== context.revision
      )
        throw Error("stale context");
    },
    beginRecordEditorSave: () => {
      let finished = false;
      return () => {
        if (!finished) {
          effects.saved++;
          finished = true;
        }
      };
    },
    installWorkspace: async (data, options) => {
      options.assertCurrent?.();
      effects.installs.push({
        data: structuredClone(data),
        year: options.year,
      });
      return { id: "new-year" };
    },
    switchPeriod: async (id) => effects.switches.push(id),
    rememberAcademicYear: (year) => {
      effects.year = year;
    },
    allFrom: async (name) => (name === "catalog" ? structuredClone(rows) : []),
    esc: String,
    showModal: (_title, html) => {
      effects.html = html;
    },
    handleError: (error) => {
      throw error;
    },
  });
  for (const name of [
    "core/async-target.js",
    "periods/year-management.js",
    "periods/year-editor.js",
  ])
    vm.runInContext(
      fs.readFileSync(path.join(__dirname, "../src/workspace", name), "utf8"),
      c,
    );
  return { c, rows, effects, nodes, form, button, lesson };
}
module.exports = { fixture };
