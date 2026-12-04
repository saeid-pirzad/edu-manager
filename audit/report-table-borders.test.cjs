"use strict";

const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  test = require("node:test"),
  { parsers } = require("prettier/plugins/postcss");

function rules(file) {
  const found = [],
    ast = parsers.css.parse(
      fs.readFileSync(path.join(__dirname, "../src/styles", file), "utf8"),
    );
  function visit(node, media = []) {
    if (node.type === "css-atrule" && node.name === "media")
      media = [...media, node.params.value];
    if (node.type === "css-rule")
      found.push({
        selector: node.raws.selector.replace(/\s+/g, " ").trim(),
        media,
        declarations: Object.fromEntries(
          node.nodes
            .filter((child) => child.type === "css-decl")
            .map((child) => [child.prop, child.value.text]),
        ),
      });
    for (const child of node.nodes || []) visit(child, media);
  }
  visit(ast);
  return found;
}

test("periodic native tables retain their closing rule without changing global table styling", () => {
  const closing = rules("reports/periodic/document.css").find(
    (rule) =>
      rule.selector ===
      ".periodic-document table tbody tr:last-child > :is(th, td)",
  );
  assert.ok(closing, "report tables need a scoped last-row override");
  assert.deepEqual(closing.media, ["screen"]);
  assert.equal(
    closing.declarations["border-bottom"],
    "1px solid var(--theme-line-soft)",
  );
});

test("student grade sheets do not erase the final lesson row boundary", () => {
  const closing = rules("reports/karnameh/sheet.css").find(
    (rule) =>
      rule.selector ===
      "#app .karnameh-student-sheet .karnameh-sheet-table tbody tr:last-child > :is(th, td)",
  );
  assert.ok(closing);
  assert.equal(
    closing.declarations["border-bottom"],
    "1px solid var(--theme-line-soft)",
  );
});

test("native periodic and grade-sheet printing retains complete cell borders", () => {
  const periodic = rules("reports/periodic/document.css").find(
      (rule) =>
        rule.media.includes("print") &&
        rule.selector === ".periodic-document th, .periodic-document td",
    ),
    grades = rules("reports/karnameh/print.css").find(
      (rule) =>
        rule.media.includes("print") &&
        rule.selector === "#printRoot .karnameh-sheet-table :is(th, td)",
    );
  assert.equal(periodic?.declarations.border, "1px solid var(--theme-line)");
  assert.equal(grades?.declarations.border, "0.5pt solid var(--theme-line)");
});

test("the three remaining report export actions keep equal columns at every breakpoint", () => {
  const reportRules = [
      ...rules("reports/periodic/document.css"),
      ...rules("reports/periodic/excel-sharing.css"),
    ],
    grids = reportRules.filter(
      (rule) =>
        rule.selector.endsWith(".periodic-export-actions") &&
        rule.declarations["grid-template-columns"],
    );
  assert.ok(grids.length);
  for (const grid of grids)
    assert.equal(
      grid.declarations["grid-template-columns"],
      "repeat(3, minmax(0, 1fr))",
    );
  for (const rule of reportRules.filter((entry) =>
    entry.selector.includes(".periodic-export-actions"),
  ))
    assert.notEqual(
      rule.declarations["grid-column"],
      "1 / -1",
      "a late responsive sharing rule must not move one export onto its own row",
    );
});

test("narrow report export buttons override the later shared action layout", () => {
  const narrow = rules("reports/periodic/excel-sharing.css").find(
    (rule) =>
      rule.media.includes("screen and (max-width: 400px)") &&
      rule.selector ===
        "#app .periodic-document .periodic-export-actions > button.ui-button-flat",
  );
  assert.ok(
    narrow,
    "the mobile override must outrank shared flat-button rules",
  );
  assert.equal(narrow.declarations["flex-direction"], "column");
  assert.equal(narrow.declarations.padding, "3px 4px");
});

test("tablet and desktop report actions keep centered horizontal groups above the mobile breakpoint", () => {
  const wide = rules("reports/periodic/excel-sharing.css").find(
    (rule) =>
      rule.media.includes("screen and (min-width: 401px)") &&
      rule.selector ===
        "#app .periodic-document .periodic-export-actions > button.ui-button-flat",
  );
  assert.ok(wide, "wide report controls must outrank shared flat-button rules");
  assert.equal(wide.declarations["flex-direction"], "row");
  assert.equal(wide.declarations["flex-wrap"], "nowrap");
  assert.equal(wide.declarations["align-items"], "center");
  assert.equal(wide.declarations["justify-content"], "center");
  assert.equal(wide.declarations.height, "46px");
  assert.equal(wide.declarations["white-space"], "nowrap");
});

test("wide report export icons have a fixed square flex basis independent of global icon sizing", () => {
  const icons = rules("reports/periodic/excel-sharing.css").find(
    (rule) =>
      rule.media.includes("screen and (min-width: 401px)") &&
      rule.selector ===
        "#app .periodic-document .periodic-export-actions > button.ui-button-flat > svg",
  );
  assert.ok(icons);
  assert.equal(icons.declarations.flex, "0 0 18px");
  for (const property of [
    "width",
    "min-width",
    "max-width",
    "height",
    "min-height",
    "max-height",
  ])
    assert.equal(icons.declarations[property], "18px");
});
