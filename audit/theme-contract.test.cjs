"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const source = fs.readFileSync(
  path.join(__dirname, "../src/styles/product-tokens.css"),
  "utf8",
);
const tokens = Object.fromEntries(
  [...source.matchAll(/--([\w-]+)\s*:\s*([^;{}]+);/g)].map((match) => [
    match[1],
    match[2].trim(),
  ]),
);
const luminance = (hex) => {
  const reference = /^var\(--([\w-]+)\)$/.exec(hex);
  if (reference) return luminance(tokens[reference[1]]);
  let value = hex.replace(/^#/, "");
  if (value.length === 3)
    value = [...value].map((part) => part + part).join("");
  return value
    .match(/../g)
    .map((part) => parseInt(part, 16) / 255)
    .map((part) =>
      part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4,
    )
    .reduce(
      (sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index],
      0,
    );
};
const contrast = (first, second) => {
  const a = luminance(first),
    b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
};

test("the approved product palette separates coral actions, plum details and neutral surfaces", () => {
  const expected = {
    "theme-brand": "#c34443",
    "theme-primary": "#c34443",
    "theme-primary-hover": "#9e3038",
    "theme-primary-soft": "#fff5f3",
    "theme-primary-line": "#edc3c0",
    "theme-primary-shadow": "#c344431a",
    "theme-accent": "#e7b45b",
    "theme-accent-soft": "#fff5dc",
    "theme-heading-surface": "#fff5de",
    "theme-highlight": "var(--theme-heading-surface)",
    "theme-secondary": "#70579b",
    "theme-secondary-hover": "#574279",
    "theme-secondary-soft": "#f3effa",
    "theme-secondary-line": "#d8cbea",
    "theme-canvas": "#f7f7f9",
    "theme-surface": "#fff",
    "theme-surface-subtle": "#fafafd",
    "theme-surface-muted": "#f0eff4",
    "theme-ink": "#302c37",
    "theme-muted": "#6b6675",
    "theme-line": "#dedce5",
    "theme-line-soft": "#eeecf2",
    "theme-field": "#f0eff4",
    "theme-field-line": "#8b8695",
    "theme-placeholder": "#6b6675",
    "theme-disabled": "#e9e7ee",
    "theme-disabled-ink": "#807a8b",
    "theme-focus": "#c34443",
    "theme-focus-soft": "#c3444324",
    "theme-nav": "#33303d",
    "theme-nav-hover": "#4b4658",
    "theme-nav-surface": "#292632",
    "theme-nav-ink": "#fff",
    "theme-nav-muted": "#e7e2ee",
    "theme-nav-line": "#ffffff26",
    "icon-school-ink": "#926211",
    "icon-school-soft": "#fff3d4",
    "icon-school-line": "#ead4a6",
    "icon-class-ink": "#3f62a5",
    "icon-class-soft": "#eef3fc",
    "icon-class-line": "#c8d6ed",
    "icon-lesson-ink": "#70579b",
    "icon-lesson-soft": "#f3effa",
    "icon-lesson-line": "#d8cbea",
    "modal-heading-surface": "#f4f2f8",
    "modal-heading-ink": "#514266",
    "tab-hover": "#e9e5f1",
    "tab-pressed": "#ddd5e9",
    "tab-selected-pressed": "#832835",
    "action-share-fill": "#3f62a5",
    "action-share-ink": "#3f62a5",
    "action-share-hover": "#304d84",
    "action-share-soft": "#eef3fc",
    "action-share-line": "#c8d6ed",
    "status-success": "#166534",
    "status-success-fill": "#15803d",
    "status-success-hover": "#166534",
    "status-success-soft": "#edf7ef",
    "status-success-line": "#bedbc7",
    "status-warning": "#85570c",
    "status-warning-fill": "#e5b66e",
    "status-warning-hover": "#c99a55",
    "status-warning-soft": "#fff5df",
    "status-warning-line": "#e8d0a5",
  };
  for (const [name, value] of Object.entries(expected))
    assert.equal(tokens[name], value, name);
});

test("normal text and solid buttons meet 4.5:1 across the real theme roles", () => {
  for (const [foreground, background] of [
    ["theme-ink", "theme-canvas"],
    ["theme-ink", "theme-surface"],
    ["theme-muted", "theme-canvas"],
    ["theme-muted", "theme-field"],
    ["theme-primary", "theme-primary-soft"],
    ["theme-secondary", "theme-secondary-soft"],
    ["action-share-ink", "action-share-soft"],
    ["icon-school-ink", "icon-school-soft"],
    ["icon-class-ink", "icon-class-soft"],
    ["icon-lesson-ink", "icon-lesson-soft"],
    ["modal-heading-ink", "modal-heading-surface"],
    ["theme-ink", "theme-highlight"],
  ])
    assert.ok(
      contrast(tokens[foreground], tokens[background]) >= 4.5,
      `${foreground} / ${background}`,
    );
  assert.ok(
    contrast("#fff", tokens["theme-primary"]) >= 4.5,
    "white on coral primary actions",
  );
  assert.ok(
    contrast("#fff", "#33303d") >= 4.5,
    "white on dark neutral navigation",
  );
  assert.ok(
    contrast("#fff", tokens["action-share-fill"]) >= 4.5,
    "white on sharing actions",
  );
  assert.ok(
    contrast("#fff", tokens["theme-secondary"]) >= 4.5,
    "white on secondary actions",
  );
  assert.ok(
    contrast(tokens["theme-ink"], tokens["theme-highlight"]) >= 4.5,
    "soft gold headings preserve dark text contrast",
  );
});

test("focus and form boundaries meet non-text contrast without darkening card dividers", () => {
  assert.ok(contrast(tokens["theme-focus"], tokens["theme-surface"]) >= 3);
  assert.ok(contrast(tokens["theme-field-line"], tokens["theme-surface"]) >= 3);
  assert.ok(contrast(tokens["theme-field-line"], tokens["theme-field"]) >= 3);
  assert.equal(
    tokens["theme-line"],
    "#dedce5",
    "card separators keep their subtle role",
  );
});

test("placeholders and all attendance states preserve readable semantic colors", () => {
  assert.ok(
    contrast(tokens["theme-placeholder"], tokens["theme-field"]) >= 4.5,
  );
  for (const state of [
    "success",
    "info",
    "warning",
    "danger",
    "leave",
    "unknown",
  ])
    assert.ok(
      contrast(tokens[`status-${state}`], tokens[`status-${state}-soft`]) >=
        4.5,
      state,
    );
  for (const state of ["success", "info", "danger", "leave"])
    assert.ok(contrast("#fff", tokens[`status-${state}-fill`]) >= 4.5, state);
  assert.ok(
    contrast(tokens["theme-ink"], tokens["status-warning-fill"]) >= 4.5,
    "the warm warning fill keeps contrasting dark text",
  );
});

test("compatibility color roles resolve without cycles or missing dependencies", () => {
  function visit(name, ancestors = []) {
    assert.ok(Object.hasOwn(tokens, name), `undefined token: ${name}`);
    assert.ok(
      !ancestors.includes(name),
      `cyclic token: ${[...ancestors, name].join(" -> ")}`,
    );
    for (const reference of tokens[name].matchAll(/var\(--([\w-]+)\)/g))
      visit(reference[1], [...ancestors, name]);
  }
  for (const name of Object.keys(tokens)) visit(name);
  assert.equal(tokens["surface-paper"], "var(--theme-surface)");
  assert.equal(tokens["form-milk"], "var(--theme-field)");
  assert.equal(tokens["brand-orange"], "var(--theme-accent)");
});
