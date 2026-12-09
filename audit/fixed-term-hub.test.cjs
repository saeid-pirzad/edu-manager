"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { fixture } = require("./academic-year-fixture.cjs");
for (const closed of [false, true])
  test(
    "annual hub exposes one year scope and appropriate locking action: " +
      closed,
    async () => {
      const f = fixture();
      f.c.workspace.closed = closed;
      await f.c.showAcademicYearManager();
      assert.match(
        f.effects.html,
        new RegExp(
          'data-workspace-action="' +
            (closed ? "reopen-period" : "finalize-period") +
            '"',
        ),
      );
      assert.doesNotMatch(
        f.effects.html,
        /secondTermStart|periodTerm|start-second-term/,
      );
      assert.match(f.effects.html, /academicYearCopy/);
    },
  );
test("annual hub lists frozen reports only for the current year owner", async () => {
  const f = fixture();
  f.c.allFrom = async (name) =>
    name === "catalog"
      ? f.rows
      : [
          { id: "own", workspace: "current", at: "2026-01-01" },
          { id: "foreign", workspace: "old", at: "2026-01-01" },
        ];
  await f.c.showAcademicYearManager();
  assert.match(f.effects.html, /data-key="own"/);
  assert.doesNotMatch(f.effects.html, /data-key="foreign"/);
});
