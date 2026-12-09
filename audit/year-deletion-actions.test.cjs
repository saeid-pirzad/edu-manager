"use strict";

const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");

function fixture(testMode) {
  const listeners = new Map(),
    calls = [],
    errors = [],
    context = vm.createContext({
      ...(testMode === undefined ? {} : { __EDU_TEST_MODE__: testMode }),
      document: {
        addEventListener(type, handler) {
          listeners.set(type, handler);
        },
      },
      openDeletePeriod: (id) => calls.push(["preview", id]),
      confirmDeletePeriod: () => calls.push(["confirm"]),
      handleError: (error) => errors.push(error.message),
    });
  vm.runInContext(
    fs.readFileSync(
      path.join(__dirname, "../src/workspace/ui/actions.js"),
      "utf8",
    ),
    context,
  );
  context.installWorkspaceActions();
  const click = (
    action,
    { disabled = false, inert = false, inside = true } = {},
  ) => {
    const button = {
      dataset: { workspaceAction: action, key: "annual-year" },
      matches: () => disabled,
      closest: (selector) => (selector === "[inert]" ? inert : inside),
    };
    listeners.get("click")({ target: { closest: () => button } });
  };
  return { context, click, calls, errors };
}

for (const testMode of [undefined, false, true])
  test(
    "year deletion commands dispatch without requiring test mode: " + testMode,
    () => {
      const f = fixture(testMode);
      f.click("delete-period");
      f.click("confirm-delete-period");
      assert.deepEqual(f.calls, [["preview", "annual-year"], ["confirm"]]);
      assert.deepEqual(f.errors, []);
    },
  );

for (const action of ["delete-period", "confirm-delete-period"])
  for (const blocked of [
    { disabled: true },
    { inert: true },
    { inside: false },
  ])
    test(
      "year deletion dispatch retains control boundary: " +
        action +
        JSON.stringify(blocked),
      () => {
        const f = fixture(false);
        f.click(action, blocked);
        assert.deepEqual(f.calls, []);
      },
    );

test("enabling annual deletion does not register retired legacy management commands", () => {
  const f = fixture(false);
  for (const action of ["new-period", "edit-period-label", "save-period-label"])
    f.click(action);
  assert.deepEqual(f.calls, []);
});

test("production deletion dispatch preserves the handler's refusal and error path", async () => {
  const f = fixture(false);
  f.context.openDeletePeriod = () => {
    throw Error("year is protected");
  };
  f.context.confirmDeletePeriod = async () => {
    throw Error("confirmation is missing");
  };
  f.click("delete-period");
  f.click("confirm-delete-period");
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(f.errors, ["year is protected", "confirmation is missing"]);
  assert.deepEqual(f.calls, []);
});
