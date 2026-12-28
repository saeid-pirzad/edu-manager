"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");

function fixture() {
  const reads = { layout: 0, style: 0 },
    selectors = [],
    header = control(),
    body = [],
    c = vm.createContext({
      document: {
        addEventListener() {},
        querySelectorAll(selector) {
          selectors.push(selector);
          return selector.includes("#modalBody") ? body : [header, ...body];
        },
      },
      getComputedStyle(element) {
        reads.style++;
        return { visibility: element.hidden ? "hidden" : "visible" };
      },
    });
  function control(options = {}) {
    return {
      tabIndex: 0,
      matches: () => !!options.disabled,
      closest: () => (options.inert ? {} : null),
      getClientRects() {
        reads.layout++;
        return options.collapsed ? [] : [{}];
      },
      ...options,
    };
  }
  vm.runInContext(
    fs.readFileSync(path.join(__dirname, "../src/ui/dialogs.js"), "utf8"),
    c,
  );
  return { c, reads, selectors, header, body, control };
}

test("initial modal focus stops layout inspection at its first eligible body control", () => {
  const f = fixture(),
    first = f.control();
  f.body.push(
    f.control({ disabled: true }),
    f.control({ collapsed: true }),
    f.control({ hidden: true }),
    f.control({ inert: true }),
    first,
  );
  f.body.push(
    ...Array.from({ length: 4000 }, () =>
      f.control({
        getClientRects() {
          throw Error("Offscreen layout should not be requested");
        },
      }),
    ),
  );
  const result = f.c.modalFocusableElements(true);
  assert.equal(result.length, 1);
  assert.equal(result[0], first);
  assert.equal(f.reads.layout, 4);
  assert.equal(f.reads.style, 3);
  assert.ok(
    f.selectors[0]
      .split(",")
      .every((selector) => selector.startsWith("#modalBody ")),
  );
});

test("the default Tab trap retains all eligible header and body controls in DOM order", () => {
  const f = fixture(),
    first = f.control(),
    last = f.control();
  f.body.push(
    first,
    f.control({ disabled: true }),
    f.control({ tabIndex: -1 }),
    f.control({ hidden: true }),
    f.control({ inert: true }),
    last,
  );
  const result = f.c.modalFocusableElements();
  assert.deepEqual(Array.from(result), [f.header, first, last]);
  assert.ok(
    f.selectors[0]
      .split(",")
      .every((selector) => selector.startsWith("#modal ")),
  );
});

test("initial focus returns no candidate when every body control is unavailable", () => {
  const f = fixture();
  f.body.push(f.control({ disabled: true }), f.control({ collapsed: true }));
  assert.equal(f.c.modalFocusableElements(true).length, 0);
});

test("Tab boundaries skip hidden endpoints without measuring the middle rows", () => {
  const f = fixture(),
    last = f.control();
  f.body.push(
    ...Array.from({ length: 4000 }, () =>
      f.control({
        getClientRects() {
          throw Error("Middle rows should not be measured for Tab wrapping");
        },
      }),
    ),
    last,
    f.control({ hidden: true }),
    f.control({ disabled: true }),
  );
  assert.equal(f.c.modalFocusableElements("first")[0], f.header);
  assert.equal(f.c.modalFocusableElements("last")[0], last);
  assert.equal(f.reads.layout, 3);
});
