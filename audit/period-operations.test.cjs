"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { fixture } = require("./academic-year-fixture.cjs");
for (const change of ["workspace", "connection", "form"])
  test("new year refuses stale origin after flushing: " + change, async () => {
    const f = fixture();
    f.c.flushDrafts = async () => {
      if (change === "workspace") f.c.workspace.id = "other";
      if (change === "connection") f.c.connection = {};
      if (change === "form") f.form.isConnected = false;
    };
    await assert.rejects(f.c.createAcademicYear());
    assert.equal(f.effects.installs.length, 0);
    assert.equal(f.button.disabled, false);
  });
test("new year captures input before asynchronous flush and prevents duplicate submission", async () => {
  const f = fixture();
  let release;
  f.c.flushDrafts = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  const pending = f.c.createAcademicYear();
  f.nodes.academicYearValue.value = "1410-1411";
  await assert.rejects(f.c.createAcademicYear());
  release();
  await pending;
  assert.equal(f.effects.installs.length, 1);
  assert.equal(f.effects.installs[0].year, "1406-1407");
  assert.equal(f.effects.saved, 1);
});
test("new year retains own pending grade saves and captures the resulting revision", async () => {
  const f = fixture();
  f.c.flushDrafts = async () => {
    f.c.workspace.revision++;
  };
  await f.c.createAcademicYear();
  assert.equal(f.effects.installs.length, 1);
});
test("new year checks the origin again inside installation", async () => {
  const f = fixture();
  f.c.installWorkspace = async (_data, options) => {
    f.c.workspace.revision++;
    options.assertCurrent();
    throw Error("unreachable");
  };
  await assert.rejects(f.c.createAcademicYear(), /stale/);
  assert.equal(f.effects.switches.length, 0);
});
test("failed installation releases form and allows a deliberate retry", async () => {
  const f = fixture(),
    install = f.c.installWorkspace;
  f.c.installWorkspace = async () => {
    throw Error("disk full");
  };
  await assert.rejects(f.c.createAcademicYear(), /disk full/);
  assert.equal(f.button.disabled, false);
  f.c.installWorkspace = install;
  await f.c.createAcademicYear();
  assert.equal(f.effects.installs.length, 1);
});
