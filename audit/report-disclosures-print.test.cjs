"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");

// Small DOM model for the actual preparePrint clone pipeline. Selectors match
// node identities/classes rather than returning a hardcoded disclosure list.
class Element {
  constructor(tag, className = "", text = "", ...children) {
    this.tagName = tag;
    this.className = className;
    this.dataset = {};
    this.attrs = new Map();
    if (className) this.attrs.set("class", className);
    this.rules = new Map();
    this.style = {
      setProperty: (...args) => this.rules.set(args[0], args.slice(1)),
      removeProperty: (name) => this.rules.delete(name),
    };
    this._text = text;
    this.childNodes = [];
    this.append(...children);
  }
  get attributes() {
    return [...this.attrs].map(([name, value]) => ({ name, value }));
  }
  get children() {
    return this.childNodes;
  }
  get textContent() {
    return (
      this._text + this.childNodes.map((child) => child.textContent).join("")
    );
  }
  set innerHTML(value) {
    this._text = value;
    this.childNodes = [];
  }
  get open() {
    return this.attrs.has("open");
  }
  set open(value) {
    if (value) this.attrs.set("open", "");
    else this.attrs.delete("open");
  }
  setAttribute(name, value) {
    this.attrs.set(name, value);
    if (name === "class") this.className = value;
  }
  removeAttribute(name) {
    this.attrs.delete(name);
  }
  matches(selector) {
    return selector.split(",").some((part) => {
      const [tag, ...classes] = part.trim().split(".");
      return (
        (tag === "*" || !tag || tag === this.tagName) &&
        classes.every((name) => this.className.split(" ").includes(name))
      );
    });
  }
  querySelectorAll(selector) {
    return this.childNodes.flatMap((child) => [
      ...(child.matches(selector) ? [child] : []),
      ...child.querySelectorAll(selector),
    ]);
  }
  querySelector(selector) {
    if (selector === ":scope > summary")
      return (
        this.childNodes.find((child) => child.tagName === "summary") || null
      );
    return this.querySelectorAll(selector)[0] || null;
  }
  append(...nodes) {
    for (const node of nodes) {
      node.remove();
      node.parentElement = this;
      this.childNodes.push(node);
    }
  }
  remove() {
    if (!this.parentElement) return;
    const siblings = this.parentElement.childNodes;
    siblings.splice(siblings.indexOf(this), 1);
    this.parentElement = null;
  }
  replaceWith(node) {
    const parent = this.parentElement;
    parent.childNodes.splice(parent.childNodes.indexOf(this), 1, node);
    node.parentElement = parent;
    this.parentElement = null;
  }
  cloneNode() {
    const copy = new Element(
      this.tagName,
      this.className,
      this._text,
      ...this.childNodes.map((child) => child.cloneNode(true)),
    );
    copy.attrs = new Map(this.attrs);
    copy.dataset = { ...this.dataset };
    copy.rules = new Map(this.rules);
    return copy;
  }
}
function snapshot(node) {
  return {
    tag: node.tagName,
    className: node.className,
    attrs: [...node.attrs],
    rules: [...node.rules],
    text: node._text,
    children: node.childNodes.map(snapshot),
  };
}
function disclosure(groupClass, bodyClass, key, open = false) {
  const body = new Element(
      "div",
      bodyClass,
      "Topic " + key + " · full private note " + key,
    ),
    heading = new Element(
      "summary",
      "lesson-heading",
      "",
      new Element("span", "", "Lesson " + key),
    ),
    details = new Element("details", groupClass, "", heading, body);
  details.setAttribute("class", groupClass);
  details.open = open;
  body.style.setProperty("display", "none", "important");
  return details;
}
function print(source) {
  const body = new Element("body"),
    head = new Element("head"),
    c = vm.createContext({
      workspace: { year: "1405-1406", term: "first" },
      esc: String,
      document: {
        body,
        head,
        getElementById: () => null,
        createElement: (tag) => new Element(tag),
      },
    });
  vm.runInContext(
    fs.readFileSync(
      path.join(__dirname, "../src/workspace/reports/printing.js"),
      "utf8",
    ),
    c,
  );
  return c.preparePrint({
    closest: (selector) => (selector === "#modal" ? null : source),
  });
}

test("printing closed teaching lessons and nested days expands every cloned disclosure without toggling the live report", () => {
  const source = new Element(
    "article",
    "report-document teaching-report",
    "",
    disclosure(
      "teaching-report-lesson-group",
      "teaching-report-lesson-body",
      "A",
    ),
    disclosure(
      "teaching-report-lesson-group",
      "teaching-report-lesson-body",
      "B",
      true,
    ),
  );
  for (const [index, lesson] of source.children.entries()) {
    const body = lesson.querySelector(".teaching-report-lesson-body");
    for (const [dayIndex, suffix] of ["first", "second"].entries()) {
      const day = disclosure(
        "teaching-report-day",
        "teaching-report-day-body",
        ["A", "B"][index] + "-" + suffix,
        dayIndex === 0,
      );
      day
        .querySelector("summary")
        .setAttribute("class", "teaching-report-day-heading");
      body.append(day);
    }
  }
  const before = snapshot(source),
    printed = print(source),
    groups = printed.querySelectorAll("section.teaching-report-lesson-group");
  assert.deepEqual(
    snapshot(source),
    before,
    "live disclosure state and content must stay unchanged",
  );
  assert.equal(
    printed.querySelectorAll("details.teaching-report-lesson-group").length,
    0,
  );
  assert.equal(groups.length, 2);
  assert.equal(
    printed.querySelectorAll("details.teaching-report-day").length,
    0,
  );
  for (const [index, group] of groups.entries()) {
    assert.equal(group.dataset.printExpanded, "true");
    assert.equal(group.querySelector("summary"), null);
    assert.equal(
      group.querySelector("header.lesson-heading").textContent,
      "Lesson " + ["A", "B"][index],
    );
    assert.deepEqual(
      group.querySelector(".teaching-report-lesson-body").rules.get("display"),
      ["block", "important"],
    );
    assert.ok(group.textContent.includes("Topic " + ["A", "B"][index]));
    assert.ok(
      group.textContent.includes("full private note " + ["A", "B"][index]),
    );
    const days = group.querySelectorAll("section.teaching-report-day");
    assert.equal(days.length, 2);
    for (const [dayIndex, day] of days.entries()) {
      const key = ["A", "B"][index] + "-" + ["first", "second"][dayIndex];
      assert.equal(day.dataset.printExpanded, "true");
      assert.equal(
        day.querySelector("header.teaching-report-day-heading").textContent,
        "Lesson " + key,
      );
      assert.deepEqual(
        day.querySelector(".teaching-report-day-body").rules.get("display"),
        ["block", "important"],
      );
      assert.ok(day.textContent.includes("Topic " + key));
      assert.ok(day.textContent.includes("full private note " + key));
    }
  }
});

test("teaching expansion preserves existing attendance disclosures and ignores unrelated details", () => {
  const source = new Element(
      "article",
      "report-document",
      "",
      disclosure("report-class-group", "report-class-body", "class"),
      disclosure("report-session-disclosure", "report-session-body", "session"),
      disclosure("report-session-compact", "report-session-content", "compact"),
      disclosure("unrelated-screen-options", "unrelated-body", "options"),
    ),
    before = snapshot(source),
    printed = print(source);
  for (const name of [
    "report-class-group",
    "report-session-disclosure",
    "report-session-compact",
  ])
    assert.equal(printed.querySelectorAll("section." + name).length, 1);
  assert.equal(
    printed.querySelectorAll("details.unrelated-screen-options").length,
    1,
  );
  assert.equal(
    printed.querySelector("details.unrelated-screen-options").open,
    false,
  );
  assert.deepEqual(snapshot(source), before);
});
