"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { fixture } = require("./academic-year-fixture.cjs");
test("year manager lists all years without changing their identities or grades", async () => {
  const f = fixture(),
    before = JSON.stringify(f.c.db);
  await f.c.openAcademicYear();
  assert.match(f.effects.html, /1404-1405/);
  assert.match(f.effects.html, /academicYearCreate/);
  assert.match(f.effects.html, /delete-period/);
  assert.equal(JSON.stringify(f.c.db), before);
  assert.doesNotMatch(f.effects.html, /periodTerm|secondTermStart/);
});
test("year manager suggests the year after the latest existing year", async () => {
  const f = fixture();
  f.rows.push({ id: "future", year: "1410-1411", scope: "academic-year" });
  await f.c.openAcademicYear();
  assert.match(f.effects.html, /value="1411-1412"/);
});
for (const change of ["workspace", "connection", "installation", "locked"])
  test("year manager rejects stale pending open: " + change, async () => {
    const f = fixture();
    f.c.flushDrafts = async () => {
      if (change === "workspace") f.c.workspace.id = "other";
      if (change === "connection") f.c.connection = {};
      if (change === "installation") f.c.installationToken = "other";
      if (change === "locked") f.c.locked = true;
    };
    await assert.rejects(f.c.openAcademicYear());
    assert.equal(f.effects.html, "");
  });
test("year manager cannot publish after a catalog read changes the origin", async () => {
  const f = fixture();
  f.c.allFrom = async () => {
    f.c.workspace.revision++;
    return f.rows;
  };
  await assert.rejects(f.c.openAcademicYear(), /stale/);
  assert.equal(f.effects.html, "");
});
