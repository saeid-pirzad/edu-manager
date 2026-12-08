"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const {
  approvedButtonColors,
  isClippedAccessibleLabel,
} = require("./button-controls-browser.cjs");

test("visual centering excludes clipped accessible text, not ordinary or merely small labels", () => {
  const hidden = {
    position: "absolute",
    overflow: "hidden",
    clipPath: "inset(50%)",
  };
  assert.equal(isClippedAccessibleLabel(hidden, { width: 1, height: 1 }), true);
  assert.equal(
    isClippedAccessibleLabel(
      { position: "fixed", clip: "rect(0px, 0px, 0px, 0px)" },
      { width: 1, height: 1 },
    ),
    true,
  );
  assert.equal(
    isClippedAccessibleLabel(hidden, { width: 80, height: 20 }),
    false,
  );
  assert.equal(
    isClippedAccessibleLabel(
      { ...hidden, position: "static" },
      { width: 1, height: 1 },
    ),
    false,
  );
  assert.equal(
    isClippedAccessibleLabel(
      { position: "absolute", overflow: "visible" },
      { width: 1, height: 1 },
    ),
    false,
  );
});

test("backup color roles use exact approved product colors without weakening ordinary button rules", () => {
  const button = {
    tone: "download",
    variant: "solid",
    colorRole: "backup-primary",
    color: "rgb(255, 255, 255)",
    background: "rgb(195, 68, 67)",
  };
  assert.equal(approvedButtonColors(button), true);
  assert.equal(approvedButtonColors({ ...button, colorRole: "action" }), false);
  assert.equal(
    approvedButtonColors({ ...button, background: "rgb(255, 0, 0)" }),
    false,
  );
  assert.equal(
    approvedButtonColors({ ...button, variant: "unexpected" }),
    false,
  );
  assert.equal(
    approvedButtonColors({
      ...button,
      colorRole: "action",
      background: "rgb(51, 48, 61)",
    }),
    true,
  );
  const secondary = {
    tone: "share",
    variant: "soft",
    colorRole: "backup-secondary",
    color: "rgb(112, 87, 155)",
    background: "rgb(243, 239, 250)",
  };
  assert.equal(approvedButtonColors(secondary), true);
  assert.equal(
    approvedButtonColors({ ...secondary, colorRole: "action" }),
    false,
  );
  assert.equal(
    approvedButtonColors({ ...secondary, background: "rgb(255, 255, 255)" }),
    false,
  );
  assert.equal(
    approvedButtonColors({
      tone: "upload",
      variant: "soft",
      colorRole: "backup-primary",
      color: "rgb(195, 68, 67)",
      background: "rgb(255, 245, 243)",
    }),
    true,
  );
});

test("weekly semantic colors are exact and do not change unrelated tone contracts", () => {
  const configure = {
    tone: "create",
    variant: "soft",
    colorRole: "weekly-configure",
    color: "rgb(112, 87, 155)",
    background: "rgb(243, 239, 250)",
  };
  assert.equal(approvedButtonColors(configure), true);
  assert.equal(
    approvedButtonColors({ ...configure, colorRole: "action" }),
    false,
  );
  assert.equal(
    approvedButtonColors({ ...configure, color: "rgb(195, 68, 67)" }),
    false,
  );
  const open = {
    tone: "navigate",
    variant: "solid",
    colorRole: "weekly-open",
    color: "rgb(255, 255, 255)",
    background: "rgb(63, 98, 165)",
  };
  assert.equal(approvedButtonColors(open), true);
  assert.equal(approvedButtonColors({ ...open, colorRole: "action" }), false);
  assert.equal(
    approvedButtonColors({ ...open, background: "rgb(112, 87, 155)" }),
    false,
  );
  assert.equal(approvedButtonColors({ ...open, variant: "unexpected" }), false);
});
