"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

function fixture(initialAria = null) {
  const c = vm.createContext({});
  vm.runInContext(
    fs.readFileSync(
      path.join(__dirname, "../src/workspace/ui/locks-render.js"),
      "utf8",
    ),
    c,
  );
  const attributes = new Map(
    initialAria === null ? [] : [["aria-disabled", initialAria]],
  );
  const button = {
    disabled: false,
    dataset: {},
    getAttribute: (name) => attributes.get(name) ?? null,
    setAttribute: (name, value) => attributes.set(name, value),
    removeAttribute: (name) => attributes.delete(name),
    matches: () => button.dataset.sessionSaveLock === "1",
    closest: () => ({}),
  };
  return { c, button };
}

test("session save lock retains native button state and restores prior accessibility state", () => {
  for (const aria of [null, "false", "true"]) {
    const { c, button } = fixture(aria);
    c.setSessionSaveButtonLock(button, true);
    c.setSessionSaveButtonLock(button, true);
    assert.equal(button.disabled, false);
    assert.equal(button.getAttribute("aria-disabled"), "true");
    c.setSessionSaveButtonLock(button, false);
    assert.equal(button.disabled, false);
    assert.equal(button.getAttribute("aria-disabled"), aria);
    assert.equal(button.dataset.sessionSaveLock, undefined);
  }
});

test("duplicate clicks and keyboard form submits are blocked until saving ends", () => {
  const { c, button } = fixture();
  for (const type of ["click", "submit"]) {
    for (const implicit of [false, true]) {
      let prevented = 0,
        stopped = 0;
      const event = {
        type,
        submitter: implicit ? null : button,
        target: { closest: () => button, querySelector: () => button },
        preventDefault: () => prevented++,
        stopImmediatePropagation: () => stopped++,
      };
      c.setSessionSaveButtonLock(button, true);
      c.guardSessionSavingAction(event);
      assert.equal(prevented, 1);
      assert.equal(stopped, 1);
      c.setSessionSaveButtonLock(button, false);
      c.guardSessionSavingAction(event);
      assert.equal(prevented, 1);
      assert.equal(stopped, 1);
    }
  }
});
