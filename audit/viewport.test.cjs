"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const context = vm.createContext({});
vm.runInContext(
  fs.readFileSync(path.join(__dirname, "../src/ui/viewport.js"), "utf8"),
  context,
);
const read = context.EduViewport.read;
test("pinch zoom alone preserves layout height and does not look like a keyboard", () => {
  const result = read({
    innerHeight: 844,
    visualViewport: { height: 422, scale: 2, offsetTop: 96 },
  });
  assert.equal(result.keyboardReduced, false);
  assert.equal(result.height, 844);
  assert.equal(result.zoomed, true);
  assert.equal(result.top, 0);
});
test("keyboard reduction is detected in unscaled layout coordinates", () => {
  for (const scale of [1, 1.5, 2, 3]) {
    const result = read({
      innerHeight: 844,
      visualViewport: { height: 480 / scale, scale, offsetTop: 12 },
    });
    assert.equal(result.keyboardReduced, true);
    assert.equal(result.height, 480);
    assert.equal(result.top, scale === 1 ? 12 : 0);
  }
});
test("rotation, browser chrome and missing viewport do not report a keyboard", () => {
  for (const host of [
    { innerHeight: 390, visualViewport: { height: 390, scale: 1 } },
    { innerHeight: 844, visualViewport: { height: 764, scale: 1 } },
    { innerHeight: 900 },
  ])
    assert.equal(read(host).keyboardReduced, false);
});
test("invalid viewport scale falls back to one and oversized viewport stays bounded", () => {
  for (const scale of [undefined, 0, -1, NaN])
    assert.equal(
      read({ innerHeight: 800, visualViewport: { height: 900, scale } }).height,
      800,
    );
});
