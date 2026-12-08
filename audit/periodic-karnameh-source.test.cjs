"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
function fixture() {
  const calls = [];
  const c = vm.createContext({
    workspace: { id: "second", year: "1405-1406" },
    knownStudents: (classroom) => [
      ...classroom.students,
      ...(classroom.archivedStudents || []),
    ],
    assertAnnualLessonCompatibility: () => {},
    karnamehSheetNumber: (number) => String(number),
    individualKarnameh: (classroom, options) => {
      calls.push({ classroom, options });
      return options.student.name;
    },
  });
  vm.runInContext(
    fs.readFileSync(
      path.join(__dirname, "../src/workspace/reports/student.js"),
      "utf8",
    ),
    c,
  );
  const parts = ["first", "second"].map((id) => ({
    period: { id },
    data: {
      schools: [
        {
          id: "school",
          name: "SCHOOL",
          classes: [
            {
              id: "class",
              name: id,
              students: [
                { id: "a", name: "SELECTED" },
                { id: "b", name: "PRIVATE" },
              ],
              archivedStudents:
                id === "first" ? [{ id: "old", name: "ARCHIVED" }] : [],
              lessons: [{ id, name: id }],
            },
          ],
        },
        {
          id: "other",
          name: "PRIVATE_SCHOOL",
          classes: [
            {
              id: "class",
              students: [{ id: "other", name: "PRIVATE_OTHER" }],
              lessons: [],
            },
          ],
        },
      ],
    },
  }));
  return { c, calls, parts };
}
test("embedded parent grades call the actual karnameh renderer with selected pupil and annual snapshot only", () => {
  const { c, calls, parts } = fixture();
  const before = JSON.stringify(parts);
  const html = c.periodicKarnamehHtml(parts, {
    schoolId: "school",
    classId: "class",
    student: { id: "a", name: "SELECTED" },
  });
  assert.equal(html, "SELECTED");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.parts, parts);
  assert.equal(calls[0].options.embedded, true);
  assert.equal(calls[0].classroom.name, "second");
  assert.deepEqual(
    Array.from(calls[0].classroom.lessons, (row) => row.id),
    ["second", "first"],
  );
  assert.equal(JSON.stringify(parts), before);
});
test("annual management karnameh retains archived pupils once and excludes other schools", () => {
  const { c, calls, parts } = fixture();
  const html = c.periodicKarnamehHtml(parts, { schoolId: "school" });
  assert.equal(calls.length, 3);
  assert.equal(new Set(calls.map((call) => call.options.student.id)).size, 3);
  assert.ok(html.includes("ARCHIVED"));
  assert.ok(!html.includes("PRIVATE_OTHER"));
});

test("the annual pupil view renders one cached sheet lazily and rejects invalid selections without rendering", () => {
  const { c, calls, parts } = fixture(),
    before = JSON.stringify(parts),
    view = c.createPeriodicKarnamehView(parts, { schoolId: "school" });
  assert.equal(view.count, 3);
  assert.equal(view.index, 0);
  assert.equal(calls.length, 0);
  const first = view.html();
  assert.match(first, /class="periodic-karnameh-pagination no-print"/);
  assert.match(first, /data-periodic-karnameh-nav="previous" disabled/);
  assert.match(first, /class="periodic-karnameh-position"[^>]*>1 از 3</);
  assert.match(first, /class="periodic-karnameh-sheet">SELECTED</);
  assert.ok(!first.includes("PRIVATE"));
  assert.ok(!first.includes("ARCHIVED"));
  assert.equal(view.html(), first);
  assert.equal(view.sheetHtml(), "SELECTED");
  assert.equal(calls.length, 1);
  assert.equal(view.select(1), true);
  const second = view.html();
  assert.match(second, /class="periodic-karnameh-sheet">PRIVATE</);
  assert.equal(view.index, 1);
  assert.equal(calls.length, 2);
  for (const invalid of [-1, 3, 1.5, NaN, Infinity, "2", null, undefined, 1]) {
    assert.equal(view.select(invalid), false);
    assert.equal(view.index, 1);
    assert.equal(view.html(), second);
    assert.equal(calls.length, 2);
  }
  assert.equal(view.select(2), true);
  assert.match(view.html(), /data-periodic-karnameh-nav="next" disabled/);
  assert.equal(view.sheetHtml(), "ARCHIVED");
  assert.equal(calls.length, 3);
  assert.equal(JSON.stringify(parts), before);
});

test("full-scope rendering retains the selected index and its cached sheet", () => {
  const { c, calls, parts } = fixture(),
    view = c.createPeriodicKarnamehView(parts, { schoolId: "school" });
  view.select(1);
  const selected = view.html();
  assert.equal(calls.length, 1);
  const all = view.renderAll();
  assert.equal(all, "SELECTEDPRIVATEARCHIVED");
  assert.equal(calls.length, 4);
  assert.equal(view.index, 1);
  assert.equal(view.html(), selected);
  assert.equal(calls.length, 4);
  assert.ok(!all.includes("PRIVATE_OTHER"));
  for (const call of calls) {
    assert.equal(call.options.parts, parts);
    assert.equal(call.options.embedded, true);
    assert.equal(call.options.schoolId, "school");
  }
});

test("parent scope stays on one selected pupil through screen and full print rendering", () => {
  const { c, calls, parts } = fixture(),
    student = parts[1].data.schools[0].classes[0].students[0],
    view = c.createPeriodicKarnamehView(parts, {
      schoolId: "school",
      classId: "class",
      student,
    });
  assert.equal(view.count, 1);
  const screen = view.html();
  assert.match(screen, /data-periodic-karnameh-nav="previous" disabled/);
  assert.match(screen, /data-periodic-karnameh-nav="next" disabled/);
  assert.equal(view.select(1), false);
  assert.equal(view.select(-1), false);
  assert.equal(view.renderAll(), "SELECTED");
  assert.equal(view.index, 0);
  assert.ok(!screen.includes("PRIVATE"));
  assert.ok(!screen.includes("ARCHIVED"));
  assert.equal(calls.length, 2);
  assert.ok(calls.every((call) => call.options.student === student));
});

test("annual views merge archived and current pupils once per class and preserve duplicate IDs across classes", () => {
  const { c, calls, parts } = fixture();
  parts[1].data.schools[0].classes[0].students[0].name = "CURRENT_NAME";
  parts[1].data.schools[0].classes[0].archivedStudents = [
    { id: "old", name: "LATEST_ARCHIVED_NAME" },
  ];
  for (const part of parts)
    part.data.schools[0].classes.push({
      id: "second-class",
      name: "SECOND_CLASS",
      students: [{ id: "a", name: "SAME_ID_OTHER_CLASS" }],
      archivedStudents: [],
      lessons: [],
    });
  const before = JSON.stringify(parts),
    view = c.createPeriodicKarnamehView(parts, { schoolId: "school" });
  assert.equal(view.count, 4);
  assert.equal(calls.length, 0);
  const html = view.renderAll();
  assert.equal(calls.length, 4);
  assert.equal(
    new Set(
      calls.map((call) => call.classroom.id + ":" + call.options.student.id),
    ).size,
    4,
  );
  assert.equal(
    calls.filter((call) => call.options.student.id === "a").length,
    2,
  );
  assert.ok(html.includes("CURRENT_NAME"));
  assert.ok(html.includes("LATEST_ARCHIVED_NAME"));
  assert.ok(html.includes("SAME_ID_OTHER_CLASS"));
  assert.ok(!html.includes("SELECTED"));
  assert.ok(!html.includes("PRIVATE_OTHER"));
  assert.equal(JSON.stringify(parts), before);
});

test("render work stays bounded by the visible pupil for a large annual scope", () => {
  const { c, calls, parts } = fixture();
  for (const part of parts) {
    const classroom = part.data.schools[0].classes[0];
    classroom.students = Array.from({ length: 512 }, (_, index) => ({
      id: "pupil_" + index,
      name: "PUPIL_" + index,
    }));
    classroom.archivedStudents = [];
  }
  const view = c.createPeriodicKarnamehView(parts, { schoolId: "school" });
  assert.equal(view.count, 512);
  assert.equal(calls.length, 0);
  assert.ok(view.html().includes("PUPIL_0"));
  assert.equal(calls.length, 1);
  view.select(511);
  assert.ok(view.html().includes("PUPIL_511"));
  assert.equal(calls.length, 2);
  assert.deepEqual(
    calls.map((call) => call.options.student.id),
    ["pupil_0", "pupil_511"],
  );
});

test("stable selection keys preserve the class-qualified pupil when scope ordering changes", () => {
  const { c, calls, parts } = fixture();
  for (const part of parts)
    part.data.schools[0].classes.push({
      id: "second-class",
      name: "SECOND_CLASS",
      students: [{ id: "a", name: "SAME_ID_OTHER_CLASS" }],
      archivedStudents: [],
      lessons: [],
    });
  const original = c.createPeriodicKarnamehView(parts, { schoolId: "school" }),
    firstKey = original.selectionKey;
  original.select(3);
  assert.notEqual(original.selectionKey, firstKey);
  assert.deepEqual(JSON.parse(original.selectionKey), ["second-class", "a"]);
  original.select(1);
  const selectedKey = original.selectionKey;
  assert.deepEqual(JSON.parse(selectedKey), ["class", "b"]);
  for (const part of parts) part.data.schools[0].classes.reverse();
  const fresh = c.createPeriodicKarnamehView(parts, { schoolId: "school" });
  assert.equal(fresh.selectKey(selectedKey), true);
  assert.equal(fresh.index, 2);
  assert.equal(fresh.selectionKey, selectedKey);
  assert.equal(calls.length, 0);
  const html = fresh.html();
  assert.match(html, /class="periodic-karnameh-sheet">PRIVATE</);
  assert.equal(fresh.selectKey(JSON.stringify(["missing-class", "b"])), false);
  assert.equal(fresh.selectKey("not a selection key"), false);
  assert.equal(fresh.selectionKey, selectedKey);
  assert.equal(fresh.html(), html);
  assert.equal(calls.length, 1);
});

test("an empty annual scope never asks the pupil renderer for a sheet", () => {
  const { c, calls, parts } = fixture(),
    view = c.createPeriodicKarnamehView(parts, { schoolId: "missing" });
  assert.equal(view.count, 0);
  assert.equal(view.index, 0);
  assert.equal(view.html(), "");
  assert.equal(view.sheetHtml(), "");
  assert.equal(view.renderAll(), "");
  assert.equal(view.select(0), false);
  assert.equal(calls.length, 0);
});
