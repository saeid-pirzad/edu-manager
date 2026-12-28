"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { main } = require("./data-integrity.cjs");
const { settleThemePaint } = require("./theme-browser.cjs");
const reloadReady = require("./browser-ready.cjs");

function inspectReportShell() {
  const page = document.querySelector(".qb-page"),
    header = page.querySelector(":scope>.qb-page-header"),
    title = header.querySelector("#qb-title"),
    symbol = title.querySelector("svg"),
    body = page.querySelector(":scope>.qb-body"),
    tabs = body.querySelector(":scope>.qb-tabs");
  const plain = (node) => {
    const style = getComputedStyle(node);
    return (
      style.backgroundColor === "rgba(0, 0, 0, 0)" &&
      style.backgroundImage === "none" &&
      style.boxShadow === "none" &&
      ["Top", "Right", "Bottom", "Left"].every(
        (side) => parseFloat(style["border" + side + "Width"]) === 0,
      )
    );
  };
  const observed = {
    shell: plain(page) && plain(header),
    noLocalStorageBanner:
      !page.querySelector(
        ".qb-storage-bar,.qb-storage-copy,.qb-storage-state,.qb-storage-filename",
      ) &&
      ![...page.querySelectorAll("button")].some((button) =>
        ["فعال‌سازی خودکار", "تنظیمات ذخیره"].includes(
          button.textContent.trim(),
        ),
      ),
    flow:
      !page.hasAttribute("data-keyboard-viewport") &&
      getComputedStyle(page).overflowY === "visible" &&
      getComputedStyle(body).overflowY === "visible",
    heading:
      header.classList.contains("workspace-page-heading") &&
      symbol.getBoundingClientRect().width >= 36 &&
      title.getBoundingClientRect().width <=
        header.getBoundingClientRect().width &&
      parseFloat(getComputedStyle(header).paddingInlineStart) === 0,
    navigation:
      !tabs ||
      (!tabs.closest(".qb-panel") &&
        parseFloat(getComputedStyle(body).paddingInlineStart) === 0 &&
        parseFloat(getComputedStyle(tabs).marginBottom) === 18 &&
        Math.abs(
          tabs.getBoundingClientRect().right -
            page.getBoundingClientRect().right,
        ) < 1 &&
        Math.abs(
          tabs.getBoundingClientRect().left - page.getBoundingClientRect().left,
        ) < 1),
  };
  if (!Object.values(observed).every(Boolean))
    throw Error(JSON.stringify(observed));
  return true;
}

function inspectFlatEditor() {
  const panel = document.querySelector(".qb-editor-panel"),
    form = panel.querySelector(".qb-form"),
    summary = panel.querySelector(":scope>summary"),
    fields = form.querySelector(".qb-form-fields");
  const transparent = (node) => {
      const style = getComputedStyle(node);
      return (
        style.backgroundColor === "rgba(0, 0, 0, 0)" &&
        style.backgroundImage === "none"
      );
    },
    noBorders = (node, edges = ["Top", "Right", "Bottom", "Left"]) =>
      edges.every(
        (edge) =>
          parseFloat(getComputedStyle(node)["border" + edge + "Width"]) === 0,
      ),
    square = (node) =>
      ["TopLeft", "TopRight", "BottomLeft", "BottomRight"].every(
        (corner) =>
          parseFloat(getComputedStyle(node)["border" + corner + "Radius"]) ===
          0,
      );
  const observed = {
    panel:
      transparent(panel) &&
      noBorders(panel) &&
      square(panel) &&
      getComputedStyle(panel).boxShadow === "none",
    form: transparent(form) && noBorders(form) && square(form),
    heading: transparent(summary) && square(summary),
    groups: [
      ...fields.querySelectorAll(":scope>fieldset,:scope>.qb-optional"),
    ].every(
      (node) =>
        transparent(node) &&
        square(node) &&
        noBorders(node, ["Right", "Bottom", "Left"]),
    ),
    alignment:
      Math.abs(
        summary.getBoundingClientRect().right -
          fields.getBoundingClientRect().right,
      ) < 1,
  };
  if (!Object.values(observed).every(Boolean))
    throw Error(JSON.stringify(observed));
  return true;
}

async function compareClassFormDesign() {
  if (!globalThis.__qbClassCreateReference)
    throw Error("The real class creation form was not captured");
  const panel = document.querySelector(".qb-editor-panel"),
    form = panel?.querySelector(".qb-form"),
    control = form?.querySelector(
      form.dataset.qbEditor === "exam"
        ? ".qb-exam-details input"
        : 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])',
    );
  if (!panel || !form || !control)
    throw Error("A bank editor card and representative field are required");
  const template = document.createElement("template");
  template.innerHTML = globalThis.__qbClassCreateReference;
  const referencePanel = template.content.firstElementChild;
  referencePanel.open = true;
  referencePanel.inert = true;
  referencePanel.setAttribute("aria-hidden", "true");
  referencePanel.style.cssText = `position:fixed;left:-20000px;top:0;width:${panel.getBoundingClientRect().width}px;margin:0;pointer-events:none`;
  referencePanel
    .querySelectorAll("[id]")
    .forEach((node) => node.removeAttribute("id"));
  referencePanel.querySelectorAll("input,button,select").forEach((node) => {
    node.disabled = false;
  });
  document.activeElement?.blur();
  document.getElementById("app").append(referencePanel);
  try {
    await new Promise((resolve) =>
      setTimeout(
        () => requestAnimationFrame(() => requestAnimationFrame(resolve)),
        200,
      ),
    );
    if (referencePanel.querySelector(":focus") || form.querySelector(":focus"))
      throw Error(
        "Compare class and bank fields in their neutral interaction state",
      );
    const values = {},
      compare = (name, reference, bank, properties) => {
        if (!reference || !bank)
          throw Error("Missing class design element: " + name);
        const referenceStyle = getComputedStyle(reference),
          bankStyle = getComputedStyle(bank);
        for (const property of properties)
          values[name + "." + property] = {
            system: referenceStyle[property],
            bank: bankStyle[property],
          };
      };
    const referenceControl = referencePanel.querySelector("input"),
      referenceLabel = referenceControl.closest("label"),
      bankLabel = control.closest("label");
    compare("field", referenceControl, control, [
      "fontFamily",
      "fontSize",
      "backgroundColor",
      "borderTopColor",
      "borderTopLeftRadius",
      "paddingTop",
      "paddingRight",
      "height",
    ]);
    compare("label", referenceLabel, bankLabel, ["fontSize", "rowGap"]);
    // The editor deliberately has no nested card; controls and actions still
    // follow the shared creation form design.
    compare(
      "header",
      referencePanel.querySelector("summary"),
      panel.querySelector("summary"),
      ["paddingTop", "minHeight"],
    );
    compare(
      "headerIcon",
      referencePanel.querySelector(".create-panel-symbol"),
      panel.querySelector(".create-panel-symbol"),
      ["width", "height", "backgroundColor", "color", "borderTopLeftRadius"],
    );
    compare(
      "headerTitle",
      referencePanel.querySelector(".create-panel-title strong"),
      panel.querySelector(".create-panel-title strong"),
      ["fontSize", "fontWeight", "color"],
    );
    compare(
      "primaryAction",
      referencePanel.querySelector('button[type="submit"]'),
      form.querySelector('button[type="submit"]'),
      ["backgroundColor", "color", "height", "borderTopLeftRadius", "fontSize"],
    );
    const compactExam = form.dataset.qbEditor === "exam" && innerWidth <= 700;
    const compactSizes = compactExam
      ? {
          "field.borderTopLeftRadius": "8px",
          "field.paddingTop": "5px",
          "field.paddingRight": "8px",
          "field.height": "44px",
          "label.fontSize": "11px",
          "label.rowGap": "4px",
        }
      : {};
    const pass = Object.entries(values).every(
      ([key, { system, bank }]) => bank === (compactSizes[key] ?? system),
    );
    return { pass, editor: form.dataset.qbEditor, values };
  } finally {
    referencePanel.remove();
  }
}

async function keyboardEditorProbe({ landscape = false } = {}) {
  const viewport = window.visualViewport;
  const dialog = document.querySelector(".qb-page");
  const body = dialog.querySelector(".qb-body");
  const fields = dialog.querySelector(".qb-form-fields");
  const actions = dialog.querySelector(".qb-form > .record-editor-actions");
  const header = dialog.querySelector(":scope > .qb-page-header");
  const tabs = body.querySelector(":scope > .qb-tabs");
  const original = {
    height: viewport.height,
    offset: viewport.offsetTop,
    scale: viewport.scale,
    scroll: body.scrollTop,
    focus: document.activeElement,
    descriptors: Object.fromEntries(
      ["height", "offsetTop", "scale"].map((key) => [
        key,
        Object.getOwnPropertyDescriptor(viewport, key),
      ]),
    ),
  };
  let height = original.height,
    offset = original.offset,
    scale = original.scale;
  const wait = () =>
    new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
  const resize = async (nextHeight, nextOffset, nextScale = 1) => {
    height = nextHeight;
    offset = nextOffset;
    scale = nextScale;
    viewport.dispatchEvent(new Event("resize"));
    viewport.dispatchEvent(new Event("scroll"));
    await wait();
  };
  const visible = (node) =>
    !!node &&
    getComputedStyle(node).display !== "none" &&
    node.getBoundingClientRect().height > 0;
  const geometry = () => {
    const box = dialog.getBoundingClientRect(),
      footer = actions.getBoundingClientRect(),
      bounds = body.getBoundingClientRect();
    const form = actions.closest(".qb-form");
    const formBox = form.getBoundingClientRect();
    const actionStyle = getComputedStyle(actions);
    const bodyStyle = getComputedStyle(body);
    const focused = body.contains(document.activeElement)
      ? document.activeElement
      : null;
    const field = focused?.getBoundingClientRect();
    return {
      pagePosition: getComputedStyle(dialog).position,
      appPosition: getComputedStyle(document.getElementById("app")).position,
      pageAvailableHeight: parseFloat(
        dialog.style.getPropertyValue("--qb-page-available-height"),
      ),
      appWidth: document.documentElement.clientWidth,
      pageWidth: box.width,
      top: box.top,
      bottom: box.bottom,
      height: box.height,
      bodyTop: bounds.top,
      bodyBottom: bounds.bottom,
      footerTop: footer.top,
      footerBottom: footer.bottom,
      scroll: {
        top: body.scrollTop,
        scrollHeight: body.scrollHeight,
        clientHeight: body.clientHeight,
        max: Math.max(0, body.scrollHeight - body.clientHeight),
      },
      form: {
        top: formBox.top,
        bottom: formBox.bottom,
        height: formBox.height,
        scrollHeight: form.scrollHeight,
      },
      actions: {
        height: footer.height,
        offsetHeight: actions.offsetHeight,
        paddingTop: actionStyle.paddingTop,
        paddingBottom: actionStyle.paddingBottom,
        marginTop: actionStyle.marginTop,
        marginBottom: actionStyle.marginBottom,
        position: actionStyle.position,
        bottom: actionStyle.bottom,
      },
      bodyPadding: {
        top: bodyStyle.paddingTop,
        bottom: bodyStyle.paddingBottom,
        scrollTop: bodyStyle.scrollPaddingTop,
        scrollBottom: bodyStyle.scrollPaddingBottom,
      },
      field: field
        ? {
            tag: focused.tagName,
            top: field.top,
            bottom: field.bottom,
            height: field.height,
          }
        : null,
    };
  };
  const initial = geometry();
  const measureChrome = () => ({
    header: header.getBoundingClientRect().height,
    tabs: tabs?.getBoundingClientRect().height || 0,
  });
  const normalChrome = measureChrome();
  let keyboardChrome;
  const controls = [
    ...fields.querySelectorAll(
      'input:not([type="checkbox"]):not([type="radio"]):not([type="date"]),textarea',
    ),
  ].filter(
    (control) => !control.disabled && control.getClientRects().length > 0,
  );
  const originals = controls.map((control) => {
    const css = control.style.cssText,
      height = control.getBoundingClientRect().height;
    let naturalHeight = height;
    if (control.tagName === "TEXTAREA") {
      // A page can gain editing room when its header scrolls out of view.
      // Compare its textarea with the normal rows/minimum size, before the
      // visible-viewport cap, rather than a previously constrained height.
      control.style.setProperty("--qb-textarea-max-height", "100000px");
      naturalHeight = control.getBoundingClientRect().height;
      control.style.cssText = css;
    }
    return {
      control,
      value: control.value,
      css,
      start: control.selectionStart,
      end: control.selectionEnd,
      height,
      naturalHeight,
    };
  });
  const cleanup = async () => {
    for (const item of originals) {
      item.control.value = item.value;
      item.control.style.cssText = item.css;
      if (item.start !== null)
        item.control.setSelectionRange(item.start, item.end);
    }
    for (const key of ["height", "offsetTop", "scale"]) {
      if (original.descriptors[key])
        Object.defineProperty(viewport, key, original.descriptors[key]);
      else delete viewport[key];
    }
    document.activeElement?.blur();
    viewport.dispatchEvent(new Event("resize"));
    viewport.dispatchEvent(new Event("scroll"));
    await wait();
    original.focus?.focus({ preventScroll: true });
    await wait();
    body.scrollTop = original.scroll;
    delete globalThis.__qbKeyboardCleanup;
  };
  globalThis.__qbKeyboardCleanup = cleanup;
  Object.defineProperty(viewport, "height", {
    configurable: true,
    get: () => height,
  });
  Object.defineProperty(viewport, "offsetTop", {
    configurable: true,
    get: () => offset,
  });
  Object.defineProperty(viewport, "scale", {
    configurable: true,
    get: () => scale,
  });
  const cases = [];
  const chromeStable = (expected = keyboardChrome) =>
    !!expected &&
    visible(header) &&
    (!tabs || visible(tabs)) &&
    Math.abs(header.getBoundingClientRect().height - expected.header) <= 1 &&
    (!tabs ||
      Math.abs(tabs.getBoundingClientRect().height - expected.tabs) <= 1);
  try {
    // Pinch zoom and input auto-zoom shrink visualViewport in CSS pixels too.
    // Run the real focus/input/viewport handlers and distinguish them from an
    // unscaled keyboard; mocks remain scoped to this probe and are restored.
    const zoomTarget =
      controls.find((control) => control.tagName === "TEXTAREA") || controls[0];
    for (const [nextScale, keyboard] of [
      [1.5, false],
      [2, false],
      [3, false],
      [2, true],
    ]) {
      const before = geometry(),
        scroll = { x: window.scrollX, y: window.scrollY, body: body.scrollTop },
        scrollCalls = [],
        nativeScroll = { scrollBy: window.scrollBy, scrollTo: window.scrollTo };
      let scrollOwner = body;
      while (
        scrollOwner &&
        !Object.getOwnPropertyDescriptor(scrollOwner, "scrollTop")
      )
        scrollOwner = Object.getPrototypeOf(scrollOwner);
      const scrollProperty = Object.getOwnPropertyDescriptor(
          scrollOwner,
          "scrollTop",
        ),
        ownScrollProperty = Object.getOwnPropertyDescriptor(body, "scrollTop");
      try {
        for (const method of ["scrollBy", "scrollTo"])
          window[method] = function (...args) {
            scrollCalls.push(method);
            return nativeScroll[method].apply(this, args);
          };
        Object.defineProperty(body, "scrollTop", {
          configurable: true,
          get() {
            return scrollProperty.get.call(this);
          },
          set(value) {
            scrollCalls.push("body.scrollTop");
            scrollProperty.set.call(this, value);
          },
        });
        height =
          (keyboard ? (landscape ? 210 : 320) : original.height) / nextScale;
        offset = 60;
        scale = nextScale;
        zoomTarget.focus({ preventScroll: true });
        zoomTarget.dispatchEvent(new Event("input", { bubbles: true }));
        await resize(height, offset, scale);
        const after = geometry(),
          normalized = EduViewport.read(window);
        cases.push({
          phase: keyboard ? "zoom-with-keyboard" : "zoom-only-focus-input",
          scale: nextScale,
          normalized:
            normalized.zoomed &&
            normalized.keyboardReduced === keyboard &&
            Math.abs(
              normalized.height -
                (keyboard ? (landscape ? 210 : 320) : original.height),
            ) <= 1,
          frame:
            !dialog.hasAttribute("data-keyboard-viewport") &&
            getComputedStyle(body).overflowY === "visible" &&
            getComputedStyle(fields).overflowY === "visible" &&
            ["top", "height", "footerTop", "footerBottom"].every(
              (key) => Math.abs(before[key] - after[key]) <= 1,
            ) &&
            Math.abs(before.form.height - after.form.height) <= 1,
          noCustomScroll:
            scrollCalls.length === 0 &&
            window.scrollX === scroll.x &&
            window.scrollY === scroll.y &&
            body.scrollTop === scroll.body,
          focused: document.activeElement === zoomTarget,
          chrome: chromeStable(normalChrome),
          geometry: { before, after, scrollCalls, normalized },
        });
      } finally {
        for (const method of ["scrollBy", "scrollTo"])
          window[method] = nativeScroll[method];
        if (ownScrollProperty)
          Object.defineProperty(body, "scrollTop", ownScrollProperty);
        else delete body.scrollTop;
      }
    }
    document.activeElement?.blur();
    await resize(original.height, original.offset, original.scale);
    const phases = landscape
      ? [
          [250, 0],
          [210, 30],
          [250, 0],
        ]
      : [
          [420, 0],
          [320, 60],
          [420, 0],
        ];
    for (const [nextHeight, nextOffset] of phases) {
      await resize(nextHeight, nextOffset);
      const targets = [
        ...new Set([
          controls[0],
          controls[Math.floor(controls.length / 2)],
          controls.at(-1),
        ]),
      ];
      for (const target of targets) {
        body.scrollTop = 0;
        target.value = "آزمون حفظ نوشته و مکان‌نما ۱۲۳";
        target.focus({ preventScroll: true });
        if (target.selectionStart !== null) target.setSelectionRange(3, 8);
        viewport.dispatchEvent(new Event("resize"));
        await wait();
        if (!keyboardChrome) keyboardChrome = measureChrome();
        const g = geometry(),
          box = target.getBoundingClientRect(),
          before = originals.find((item) => item.control === target);
        const top = Math.max(g.bodyTop, nextOffset),
          bottom = Math.min(g.bodyBottom, g.footerTop, nextOffset + nextHeight);
        const fits = box.top >= top - 0.1 && box.bottom <= bottom + 0.1;
        cases.push({
          phase: "focus",
          viewport: nextHeight,
          offset: nextOffset,
          field: target.tagName,
          frame:
            g.appPosition !== "fixed" &&
            g.pagePosition !== "fixed" &&
            g.pagePosition !== "absolute" &&
            dialog.dataset.keyboardViewport === "true" &&
            getComputedStyle(body).overflowY === "auto" &&
            getComputedStyle(fields).overflowY === "visible" &&
            Math.abs(g.height - g.pageAvailableHeight) <= 1 &&
            g.pageWidth <= g.appWidth &&
            g.bottom <= nextOffset + nextHeight + 1,
          chrome: chromeStable(),
          footer:
            visible(actions) &&
            g.footerTop >= nextOffset - 1 &&
            g.footerBottom <= nextOffset + nextHeight + 1 &&
            g.footerTop >= g.bodyTop - 1,
          fieldVisible: fits,
          size:
            (target.tagName === "TEXTAREA"
              ? box.height >= 44 &&
                box.height <= before.naturalHeight + 1 &&
                box.height <= parseFloat(getComputedStyle(target).maxHeight) + 1
              : Math.abs(box.height - before.height) <= 1) &&
            parseFloat(getComputedStyle(target).fontSize) >= 16,
          preserved:
            target.value === "آزمون حفظ نوشته و مکان‌نما ۱۲۳" &&
            (target.selectionStart === null ||
              (target.selectionStart === 3 && target.selectionEnd === 8)),
          geometry: g,
        });
      }
      const beforeBlur = geometry();
      actions.querySelector("button").focus({ preventScroll: true });
      await wait();
      const afterBlur = geometry();
      cases.push({
        phase: "blur-to-button",
        viewport: nextHeight,
        offset: nextOffset,
        stable: ["top", "bottom", "height", "footerTop", "footerBottom"].every(
          (key) => Math.abs(beforeBlur[key] - afterBlur[key]) <= 1,
        ),
        chrome: chromeStable(),
        footer: afterBlur.footerBottom <= nextOffset + nextHeight + 1,
      });
      await resize(original.height, original.offset);
      const restored = geometry();
      cases.push({
        phase: "keyboard-close",
        frame:
          Math.abs(restored.top - initial.top) <= 1 &&
          Math.abs(restored.height - initial.height) <= 1 &&
          getComputedStyle(body).overflowY === "visible" &&
          getComputedStyle(fields).overflowY === "visible" &&
          !dialog.hasAttribute("data-keyboard-viewport"),
        chrome: chromeStable(normalChrome),
      });
    }
    const textarea = controls.find((control) => control.tagName === "TEXTAREA");
    if (textarea) {
      await resize(landscape ? 210 : 320, landscape ? 30 : 60);
      textarea.value =
        "نوشتهٔ بلند برای کنترل محل شروع و حفظ مکان‌نما. ".repeat(24);
      textarea.style.height = "380px";
      textarea.scrollTop = 0;
      body.scrollTop = 0;
      textarea.focus({ preventScroll: true });
      textarea.setSelectionRange(textarea.value.length, textarea.value.length);
      viewport.dispatchEvent(new Event("resize"));
      await wait();
      const g = geometry(),
        box = textarea.getBoundingClientRect();
      cases.push({
        phase: "long-textarea",
        fieldVisible:
          box.top >= Math.max(g.bodyTop, offset) - 0.1 &&
          box.bottom <=
            Math.min(g.bodyBottom, g.footerTop, offset + height) + 0.1,
        capped: box.height >= 44 && box.height < 380,
        caret:
          textarea.selectionStart === textarea.value.length &&
          textarea.selectionEnd === textarea.value.length,
        preserved:
          textarea.value.startsWith("نوشتهٔ بلند") &&
          textarea.value.length > 300,
        chrome: chromeStable(),
        footer: g.footerBottom <= offset + height + 1,
        geometry: g,
      });
    } else {
      await resize(landscape ? 210 : 320, landscape ? 30 : 60);
      controls.at(-1).focus({ preventScroll: true });
      await wait();
    }
    const pass = cases.every((item) =>
      Object.entries(item).every(
        ([key, value]) =>
          [
            "phase",
            "viewport",
            "offset",
            "scale",
            "field",
            "geometry",
          ].includes(key) || value === true,
      ),
    );
    if (!pass) throw Error(JSON.stringify(cases));
    return {
      cases: cases.length,
      zoomCases: cases.filter((item) => item.phase.startsWith("zoom-")).length,
      landscape,
      longTextarea: !!textarea,
      singleScroller:
        getComputedStyle(body).overflowY === "auto" &&
        getComputedStyle(fields).overflowY === "visible",
    };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

main({
  stage: "question-bank",
  runExtra: async ({ evaluate, cdp, cases, root, delay }) => {
    // The shared integrity checks deliberately leave their school workspace
    // stale. The shared backup menu correctly rejects that context, so start
    // this user workflow in a fresh, readable application just as the business
    // audit does; the bank and school databases themselves remain intact.
    await reloadReady({ cdp, evaluate, delay });
    const evaluateGesture = async (expression) => {
      const result = await cdp("Runtime.evaluate", {
        expression,
        awaitPromise: true,
        returnByValue: true,
        userGesture: true,
      });
      if (result.exceptionDetails)
        throw Error(JSON.stringify(result.exceptionDetails));
      return result.result.value;
    };
    const out = path.join(root, ".cache", "question-bank-audit");
    fs.mkdirSync(out, { recursive: true });
    const designComparisons = [];
    const check = (name, pass) => {
      cases.push({ name: "question bank: " + name, pass: !!pass });
      if (!pass) throw Error(name);
    };
    const checkOptionLayout = async (selector, width) => {
      check(
        `short options share a row and very long options stack vertically ${selector} ${width}`,
        await evaluate(`(async()=>{
          const list=document.querySelector('${selector}');
          const spans=[...list.children].map(item=>item.lastElementChild);
          const original=spans.map(n=>n.textContent);
          const wait=()=>new Promise(r=>setTimeout(r,80));
          spans.forEach(n=>n.textContent='۱');await wait();
          const short=list.dataset.columns==='4'&&getComputedStyle(list).gridTemplateColumns.split(' ').length===4;
          spans[0].textContent='این یک گزینه با متن بسیار طولانی برای بررسی چیدمان گزینه‌های آزمون است'.repeat(3);await wait();
          const long=list.dataset.columns==='1'&&getComputedStyle(list).gridTemplateColumns.split(' ').length===1&&list.scrollWidth<=list.clientWidth+1;
          spans.forEach((n,i)=>n.textContent=original[i]);await wait();
          if(!short||!long)throw Error(JSON.stringify({selector:'${selector}',short,long,width:list.clientWidth,scroll:list.scrollWidth,columns:list.dataset.columns,grid:getComputedStyle(list).gridTemplateColumns}));
          return short&&long;
        })()`),
      );
    };
    const checkNativeTextareaCaret = async (name, observed) => {
      if (!observed.longTextarea) return;
      await evaluate(`(()=>{
        const field=document.activeElement;
        field.setSelectionRange(0,0);
        field.scrollTop=0;
        globalThis.__qbKeyEndEvent={beforeStart:field.selectionStart,beforeEnd:field.selectionEnd,scrollHeight:field.scrollHeight,clientHeight:field.clientHeight};
        document.addEventListener('keydown',event=>{
          const record=globalThis.__qbKeyEndEvent;
          record.key=event.key;record.ctrlKey=event.ctrlKey;
          queueMicrotask(()=>record.defaultPrevented=event.defaultPrevented);
        },{once:true});
      })()`);
      await cdp("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: "End",
        code: "End",
        windowsVirtualKeyCode: 35,
        modifiers: 2,
      });
      await cdp("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: "End",
        code: "End",
        windowsVirtualKeyCode: 35,
        modifiers: 2,
      });
      await delay(50);
      check(
        `${name} long textarea reveals its last caret inside its own visible scroll area`,
        await evaluate(`(()=>{
          const field=document.activeElement,body=document.querySelector('.qb-body'),actions=document.querySelector('.qb-form > .record-editor-actions');
          const box=field.getBoundingClientRect(),bounds=body.getBoundingClientRect(),footer=actions.getBoundingClientRect();
          const pass=field.tagName==='TEXTAREA'&&field.selectionStart===field.value.length&&field.selectionEnd===field.value.length&&field.scrollTop>0&&field.value.startsWith('نوشتهٔ بلند')&&field.value.length>300&&box.height>=44&&box.top>=bounds.top-0.1&&box.bottom<=Math.min(bounds.bottom,footer.top)+0.1;
          if(!pass)throw Error(JSON.stringify({field:field.tagName,caret:field.selectionStart,length:field.value?.length,scrollTop:field.scrollTop,scrollHeight:field.scrollHeight,clientHeight:field.clientHeight,keyEvent:globalThis.__qbKeyEndEvent,box:{top:box.top,bottom:box.bottom,height:box.height},body:{top:bounds.top,bottom:bounds.bottom},footer:{top:footer.top,bottom:footer.bottom}}));delete globalThis.__qbKeyEndEvent;return pass;
        })()`),
      );
    };
    const captureEditor = async (name) => {
      for (const width of name === "unit"
        ? [320, 390, 768, 1440]
        : [390, 768, 1440]) {
        await cdp("Emulation.setDeviceMetricsOverride", {
          width,
          height: 900,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await delay(80);
        check(
          `${name} form fits ${width}`,
          await evaluate(
            `document.querySelector('.qb-body').scrollWidth<=document.querySelector('.qb-body').clientWidth+1`,
          ),
        );
        check(
          `${name} editor uses the reports-style unframed page ${width}`,
          await evaluate("(" + inspectReportShell.toString() + ")()"),
        );
        check(
          `${name} editor remains a normal page inside the main content ${width}`,
          await evaluate(
            `(()=>{const page=document.querySelector('.qb-page');return page.tagName==='SECTION'&&page.closest('#questionBankPageHost')?.closest('#app')&&!page.matches(':modal')&&!document.querySelector('.qb-close')&&getComputedStyle(page).position!=='fixed'&&getComputedStyle(document.getElementById('app')).position!=='fixed';})()`,
          ),
        );
        check(
          `${name} editor keeps its accessible disclosure in document flow ${width}`,
          await evaluate(`(()=>{
            const page=document.querySelector('.qb-page'),body=page.querySelector('.qb-body'),panel=body.querySelector('.qb-editor-panel'),form=panel?.querySelector('.qb-form'),fields=form?.querySelector('.qb-form-fields'),summary=panel?.querySelector(':scope>summary');
            const observed={card:panel?.tagName==='DETAILS'&&panel.open&&panel.classList.contains('card')&&panel.classList.contains('create-panel'),heading:!!summary?.querySelector('.create-panel-symbol svg')&&!!summary.querySelector('.create-panel-title strong')&&!!summary.querySelector('.create-panel-title small')&&!!summary.querySelector('.create-panel-toggle'),editor:form?.classList.contains('record-editor')&&form.dataset.qbEditor===${JSON.stringify(name === "builder" ? "exam" : name)},pageFlow:getComputedStyle(page).overflowY==='visible',bodyFlow:getComputedStyle(body).overflowY==='visible',fieldsFlow:getComputedStyle(fields).overflowY==='visible',noNestedScroll:[page,body,form,fields].every(node=>node.scrollHeight<=node.clientHeight+1),staticActions:getComputedStyle(form.querySelector('.record-editor-actions')).position==='static'};
            if(!Object.values(observed).every(Boolean))throw Error(JSON.stringify(observed));return true;
          })()`),
        );
        check(
          `${name} form has no nested card or boxed field groups ${width}`,
          await evaluate("(" + inspectFlatEditor.toString() + ")()"),
        );
        if (name === "unit")
          check(
            `the new chapter title spans the full form width and keeps save/back actions usable ${width}`,
            await evaluate(`(()=>{
              const form=document.querySelector('.qb-form[data-qb-editor="unit"]'),fields=form.querySelector('.qb-form-fields'),input=fields.querySelector('input'),label=input.closest('label'),actions=form.querySelector('.record-editor-actions'),save=actions.querySelector('button[type=submit]'),back=[...actions.querySelectorAll('button')].find(button=>button.textContent.trim()==='بازگشت');
              const bounds=fields.getBoundingClientRect(),style=getComputedStyle(fields),left=bounds.left+parseFloat(style.paddingLeft)+parseFloat(style.borderLeftWidth),right=bounds.right-parseFloat(style.paddingRight)-parseFloat(style.borderRightWidth),labelBox=label.getBoundingClientRect(),inputBox=input.getBoundingClientRect(),labelStyle=getComputedStyle(label);
              const observed={fullGrid:labelStyle.gridColumnStart==='1'&&labelStyle.gridColumnEnd==='-1',fullLabel:Math.abs(labelBox.left-left)<1&&Math.abs(labelBox.right-right)<1,fullInput:Math.abs(inputBox.left-left)<1&&Math.abs(inputBox.right-right)<1,actions:actions.querySelectorAll('button').length===2&&!!save&&!!back&&!save.disabled&&!back.disabled&&[save,back].every(button=>button.getBoundingClientRect().height>=44),noOverflow:[fields,label,input,actions,document.querySelector('.qb-body')].every(node=>node.scrollWidth<=node.clientWidth+1)};
              if(!Object.values(observed).every(Boolean))throw Error(JSON.stringify({observed,available:{left,right},label:labelBox.toJSON(),input:inputBox.toJSON(),columns:style.gridTemplateColumns}));return true;
            })()`),
          );
        const comparison = await evaluate(
          "(" + compareClassFormDesign.toString() + ")()",
        );
        designComparisons.push({ name, width, ...comparison });
        fs.writeFileSync(
          path.join(out, "design-comparison.json"),
          JSON.stringify(designComparisons, null, 2),
        );
        if (!comparison.pass)
          console.log(
            "Class form design differences",
            name,
            width,
            JSON.stringify(comparison.values),
          );
        check(
          `${name} form matches the actual class creation design ${width}`,
          comparison.pass,
        );
        if (name === "question")
          check(
            `question editor groups context and answer fields ${width}`,
            await evaluate(
              `(()=>{const context=document.querySelector('.qb-question-context'),answer=document.querySelector('.qb-answer-editor');return context?.querySelectorAll('select').length===2&&answer?.tagName==='FIELDSET'&&answer.querySelector('legend')?.textContent==='گزینه‌ها و پاسخ'&&answer.querySelectorAll('input').length===4&&answer.querySelector('select')?.closest('label').classList.contains('qb-field-wide');})()`,
            ),
          );
        const shot = await cdp("Page.captureScreenshot", { format: "png" });
        if (width === 390) {
          try {
            const observed = await evaluate(
              "(" + keyboardEditorProbe.toString() + ")()",
            );
            check(
              `${name} keyboard keeps the frame, fields, caret, chrome and actions usable`,
              observed.cases >= 9 && observed.singleScroller,
            );
            check(
              `${name} zoom and input auto-zoom preserve the form without custom scrolling`,
              observed.zoomCases === 4,
            );
            await checkNativeTextareaCaret(name, observed);
            const keyboardShot = await cdp("Page.captureScreenshot", {
              format: "png",
            });
            fs.writeFileSync(
              path.join(out, `${name}-keyboard-390.png`),
              Buffer.from(keyboardShot.data, "base64"),
            );
          } finally {
            await evaluate("globalThis.__qbKeyboardCleanup?.()");
          }
        }
        fs.writeFileSync(
          path.join(out, `${name}-form-${width}.png`),
          Buffer.from(shot.data, "base64"),
        );
      }
      await cdp("Emulation.setTouchEmulationEnabled", {
        enabled: true,
        maxTouchPoints: 5,
      });
      await cdp("Emulation.setDeviceMetricsOverride", {
        width: 844,
        height: 390,
        deviceScaleFactor: 1,
        mobile: true,
      });
      await delay(80);
      try {
        const observed = await evaluate(
          "(" + keyboardEditorProbe.toString() + ")({landscape:true})",
        );
        check(
          `${name} keyboard supports a phone in landscape`,
          observed.cases >= 9 && observed.singleScroller,
        );
        check(
          `${name} zoom preserves the landscape form and browser panning`,
          observed.zoomCases === 4,
        );
        await checkNativeTextareaCaret(name + " landscape", observed);
      } finally {
        await evaluate("globalThis.__qbKeyboardCleanup?.()");
        await cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
        await cdp("Emulation.setDeviceMetricsOverride", {
          width: 1440,
          height: 900,
          deviceScaleFactor: 1,
          mobile: false,
        });
      }
    };
    await evaluate(`(()=>{
      closeModal();goSchool(db.schools[0].id);
      const panel=document.querySelector('#app>.class-create');
      if(!panel)throw Error('The real class creation form is unavailable');
      panel.open=true;globalThis.__qbClassCreateReference=panel.outerHTML;
      goSchools();
    })()`);
    await evaluate(`closeModal();goSchools();`);
    await delay(300);
    check(
      "menu entry",
      await evaluate(`!!document.querySelector('.question-bank-entry')`),
    );
    await evaluate(
      `for(const d of document.querySelectorAll('.navigation-menu,.workspace-tools'))d.open=true;document.querySelector('.question-bank-entry').focus();document.querySelector('.question-bank-entry').click()`,
    );
    await delay(100);
    await evaluate(`window.__qbOpenBackup=async()=>{
      closeModal();
      document.querySelector('[data-workspace-action="backups"]').click();
      const ready=()=>document.querySelector('#app #backupHub')&&state.view==='backups'&&document.getElementById('modal').classList.contains('hidden');
      for(let i=0;i<100&&!ready();i++)await new Promise(resolve=>setTimeout(resolve,30));
      const hub=document.querySelector('#backupHub');
      if(!ready())throw Error('The shared backup hub did not open');
      hub.querySelector('[data-backup-tab="bank"]').click();
      for(let i=0;i<100&&!hub.querySelector('#backupBankPanel .qb-backup');i++)await new Promise(resolve=>setTimeout(resolve,30));
      if(!hub.querySelector('#backupBankPanel .qb-backup'))throw Error('The question bank backup panel did not mount');
    };window.__qbOpenAutomaticBackup=()=>{
      const details=document.querySelector('#backupBankPanel details.qb-backup-automatic');
      if(!details)throw Error('The automatic backup disclosure is missing');
      if(!details.open)details.querySelector('summary').click();
      if(!details.open)throw Error('The automatic backup disclosure did not open');
    };`);
    check(
      "opening the bank uses a labelled main page without an outer modal",
      await evaluate(
        `document.querySelector('.qb-message').hidden&&document.querySelector('.qb-page').getAttribute('aria-labelledby')==='qb-title'&&!!document.querySelector('#qb-title svg')&&document.querySelector('.qb-page').tagName==='SECTION'&&!document.querySelector('.qb-dialog')&&!document.querySelector('.qb-page').matches(':modal')`,
      ),
    );
    check(
      "the bank has no local storage banner and file management opens in the shared backup hub",
      await evaluate(
        `(async()=>{
          const page=document.querySelector('.qb-page'),tabs=[...page.querySelectorAll('.qb-tabs button')];
          const absent=!page.querySelector('.qb-storage-bar,.qb-storage-copy,.qb-storage-state')
            &&![...page.querySelectorAll('button')].some(button=>['فعال‌سازی خودکار','تنظیمات ذخیره'].includes(button.textContent.trim()));
          await __qbOpenBackup();
          const backup=tabs.length===3&&!tabs.some(tab=>tab.textContent==='پشتیبان')
            &&document.querySelector('#backupHub [data-backup-tab="bank"]').getAttribute('aria-selected')==='true'
            &&!!document.querySelector('#app .qb-backup')
            &&document.querySelectorAll('.qb-file-actions button').length===3
            &&!!document.querySelector('.qb-backup-manual input[type=file]')
            &&[...document.querySelectorAll('.qb-backup-manual button')].some(button=>button.textContent==='دریافت فایل');
          closeModal();
          await EduQuestionBankUI.open();
          document.querySelector('.qb-tabs button').click();
          return absent&&backup&&document.querySelector('.qb-message').hidden&&!document.querySelector('.qb-storage-bar');
        })()`,
      ),
    );
    check(
      "all tabs stay accessible without duplicate storage banners and course selection belongs to the active question panel",
      await evaluate(
        `(()=>{
          const tabs=[...document.querySelectorAll('.qb-tabs button')];
          const accessible=tabs.length===3&&tabs.every(b=>!b.disabled&&!b.hidden);
          for(let index=0;index<3;index++){
            document.querySelectorAll('.qb-tabs button')[index].click();
            if(document.querySelector('.qb-page .qb-storage-bar,.qb-page .qb-storage-copy'))return false;
            if([...document.querySelectorAll('.qb-page button')].some(button=>['فعال‌سازی خودکار','تنظیمات ذخیره'].includes(button.textContent.trim())))return false;
          }
          const independent=!document.querySelector('.qb-page .qb-backup');
          document.querySelector('.qb-tabs button').click();
          return accessible&&independent&&!!document.querySelector('.qb-panel .qb-toolbar')&&!!document.querySelector('.qb-empty');
        })()`,
      ),
    );
    check(
      "an empty exam workspace directs course creation to the question bank without exposing management actions or writing data",
      await evaluate(`(async()=>{
        const before=JSON.stringify(await EduQuestionBankRepository.read()),school=JSON.stringify(db);
        document.querySelectorAll('.qb-tabs button')[1].click();
        const page=document.querySelector('.qb-page'),picker=page.querySelector('.qb-builder-course select'),empty=page.querySelector('.qb-empty');
        const observed={
          noCourses:!(await EduQuestionBankRepository.read()).courses.length,
          placeholder:picker?.value===''&&picker.options.length===1,
          guidance:empty?.querySelector('h4')?.textContent==='ابتدا درس را ایجاد کنید'&&empty.querySelector('p')?.textContent.includes('بانک سؤال')&&empty.querySelector('p')?.textContent.includes('درس و سؤال‌های آن را ثبت کنید'),
          noManagement:!page.querySelector('.qb-context-action,.qb-entity-menu,.qb-course-actions')&&![...page.querySelectorAll('button')].some(button=>/درس جدید|ویرایش درس|حذف درس|بیشتر درس/.test(button.textContent)),
          noForm:!page.querySelector('form')
        };
        document.querySelector('.qb-tabs button').click();
        observed.bankUnchanged=JSON.stringify(await EduQuestionBankRepository.read())===before;
        observed.schoolUnchanged=JSON.stringify(db)===school;
        if(!Object.values(observed).every(Boolean))throw Error(JSON.stringify(observed));
        return true;
      })()`),
    );
    for (const width of [320, 390, 768, 1440]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      check(
        `bank container keeps responsive space below the page header ${width}`,
        await evaluate(`(()=>{
          const host=document.getElementById('questionBankPageHost'),page=host.querySelector('.qb-page'),header=document.querySelector('#app>.topbar'),gap=parseFloat(getComputedStyle(host).marginBlockStart);
          const observed={gap,headerBottom:header.getBoundingClientRect().bottom,pageTop:page.getBoundingClientRect().top};
          if(gap<16||gap>24||observed.pageTop<observed.headerBottom+gap-1)throw Error(JSON.stringify(observed));return true;
        })()`),
      );
      check(
        `empty bank uses the reports-style unframed page ${width}`,
        await evaluate("(" + inspectReportShell.toString() + ")()"),
      );
      for (const index of [0, 1]) {
        await evaluate(
          `document.querySelectorAll('.qb-tabs button')[${index}].click()`,
        );
        await delay(80);
        check(
          `initial course and empty cards align with tabs ${index} ${width}`,
          await evaluate(
            `(()=>{const tabs=document.querySelector('.qb-tabs').getBoundingClientRect(),builder=${index === 1};return ['.qb-course-required','.qb-panel>.qb-empty'].every(selector=>{const r=document.querySelector(selector).getBoundingClientRect();return Math.abs(r.left-tabs.left)<1&&Math.abs(r.right-tabs.right)<1;})&&(!builder||(!document.querySelector('.qb-page .qb-context-action,.qb-page .qb-entity-menu,.qb-page .qb-course-actions')&&document.querySelector('.qb-empty h4').textContent==='ابتدا درس را ایجاد کنید'))&&document.querySelector('.qb-body').scrollWidth<=document.querySelector('.qb-body').clientWidth+1;})()`,
          ),
        );
      }
      const shot = await cdp("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(
        path.join(out, `initial-${width}.png`),
        Buffer.from(shot.data, "base64"),
      );
    }
    await cdp("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    for (const permissionWidth of [320, 390, 768, 1440]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width: permissionWidth,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      check(
        `connected bank permission uses an independent blocking dialog without changing school or question data ${permissionWidth}`,
        await evaluate(`(async()=>{
      goSchools();
      const service=EduQuestionBankFileBackup.service,methods=['subscribe','init','state','saveNow','supported','choose'],original=Object.fromEntries(methods.map(k=>[k,service[k]])),callbacks=new Set(),nativeConfirm=window.confirm;
      const before=JSON.stringify(await EduQuestionBankRepository.read()),config=await EduQuestionBankRepository.readBackup();
      const schoolBefore=JSON.stringify(db),schoolConnection=()=>new Promise((resolve,reject)=>{const tx=EduV24.test.getConnection().transaction('drafts'),request=tx.objectStore('drafts').get('EduManager.singleFile');tx.oncomplete=()=>resolve(JSON.stringify(request.result));tx.onabort=()=>reject(tx.error)}),schoolConfig=await schoolConnection();
      const localBefore=JSON.stringify(Object.keys(localStorage).sort().map(k=>[k,localStorage.getItem(k)]));
      const name='Classyar-QuestionBank (2).json',savedAt='2026-11-17T08:30:00.000Z';
      let calls=0,choices=0,fileState={state:'permission',connected:true,name,savedAt,message:'مجوز فایل نیاز به تأیید دارد.'};
      service.subscribe=fn=>{callbacks.add(fn);fn(fileState);return()=>callbacks.delete(fn);};service.init=async()=>{};service.state=()=>fileState;service.supported=()=>true;
      const emit=next=>{fileState=next;for(const fn of callbacks)fn(fileState);dispatchEvent(new Event('edu-question-bank-file-status'));};
      service.choose=()=>{choices++;return Promise.resolve(false);};
      service.saveNow=()=>{calls++;emit({state:'active',connected:true,name,savedAt,message:'ذخیره شد'});return Promise.resolve(true);};
      try {
        await EduQuestionBankUI.open();document.querySelector('.qb-tabs button').click();
        const page=document.querySelector('.qb-page'),gate=()=>document.getElementById('fileAccessDialog'),row=scope=>gate().querySelector('.file-access-file[data-scope="'+scope+'"]'),permission=scope=>row(scope)?.querySelector('.file-access-permission'),button=permission('bank'),tick=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        const shown=gate().tagName==='DIALOG'&&gate().open&&gate().matches(':modal')&&gate().parentElement===document.body&&button.textContent==='تأیید مجوز بانک سؤال'&&!button.disabled&&!row('school')&&button.parentElement===row('bank')&&!row('bank').querySelector('button button')&&!document.querySelector('#welcomeFileSummary,#singleFileBadge,#questionBankFileBadge,.qb-storage-bar,.qb-storage-state')&&button.getAttribute('aria-label')==='تأیید مجوز فایل · بانک سؤال و آزمون‌ها'&&row('bank').querySelector('.file-access-name').textContent===name&&[...gate().querySelectorAll('button')].every(n=>n.getBoundingClientRect().height>=44&&n.getBoundingClientRect().width>=44)&&[gate(),row('bank')].every(n=>n.scrollWidth<=n.clientWidth+1)&&calls===0;
        button.focus();button.click();await tick();
        const direct=shown&&calls===1&&!gate().open&&document.querySelector('.qb-page')===page&&page.isConnected&&!document.querySelector('#modal:not(.hidden) .qb-backup')&&!document.querySelector('.qb-storage-bar')&&service.state().state==='active';
        emit({state:'permission',connected:true,name,savedAt,message:'مجوز فایل نیاز به تأیید دارد.'});
        await __qbOpenBackup();
        const summary=()=>document.querySelector('.qb-file-summary'),fileName=()=>summary().querySelector('.schools-file-name');
        const visible=document.querySelector('details.qb-backup-automatic').open&&fileName().textContent===name&&!fileName().hidden&&fileName().dir==='auto'&&fileName().title===name&&summary().querySelector('time').dateTime===savedAt&&document.querySelector('.qb-file-status .backup-file-detail').textContent===fileState.message;
        const localRenew=document.querySelector('.qb-file-save');
        const oneAction=!!localRenew&&!localRenew.hidden&&!localRenew.disabled&&localRenew.textContent==='ذخیره اکنون'
          &&document.querySelector('.qb-file-save').textContent==='ذخیره اکنون'
          &&document.querySelectorAll('.qb-backup-automatic .single-file-permission-action').length===0
          &&document.querySelectorAll('.qb-backup-automatic .backup-automatic-actions button').length===3
          &&!gate().open
          &&!localRenew.closest('[inert]')
          &&!document.querySelector('#singleFileBadge,#questionBankFileBadge');
        localRenew.click();await Promise.resolve();
        const renewed=oneAction&&calls===2&&choices===0&&fileName().textContent===name&&document.querySelector('.qb-file-status').dataset.state==='active';
        emit({state:'paused',connected:true,name,savedAt:'invalid',message:'تأیید جایگزینی لازم است'});
        const paused=fileName().textContent===name&&!fileName().hidden&&!summary().querySelector('time')&&summary().textContent.includes('هنوز ذخیره نشده')&&document.querySelector('.qb-file-status .backup-file-detail').textContent==='تأیید جایگزینی لازم است';
        emit({state:'inactive',connected:false,name:'',savedAt:'',message:'اتصال قطع شد'});
        const stopped=!fileName()&&!summary().querySelector('time')&&summary().textContent.includes('انتخاب نشده');
        closeModal();goSchools();emit({state:'permission',connected:true,name,savedAt,message:'مجوز فایل نیاز به تأیید دارد.'});
        service.saveNow=()=>{calls++;emit({state:'paused',connected:true,name,savedAt,message:'فایل هنوز ذخیره نشده؛ تأیید جایگزینی لازم است'});return Promise.resolve(false);};
        permission('bank').click();await tick();
        const warning=()=>row('bank')?.querySelector('.file-access-message');
        const outsidePaused=calls===3&&!document.querySelector('.qb-page')&&gate().open&&gate().matches(':modal')&&row('bank').dataset.state==='paused'&&!permission('bank')&&!!row('bank').querySelector('.file-access-settings')&&warning()?.textContent.includes('تأیید جایگزینی لازم است')&&!document.querySelector('#singleFileBadge,#questionBankFileBadge,#welcomeFileErrors');
        emit({state:'error',connected:true,name,savedAt,message:'فایل تغییر نکرد؛ خطای نوشتن'});
        const outsideError=gate().open&&row('bank').dataset.state==='error'&&!permission('bank')&&warning()?.textContent.includes('خطای نوشتن');
        emit({state:'error',connected:false,name:'',savedAt:'',message:'نام فایل انتخاب‌شده پذیرفته نیست؛ فایل تغییر نکرد'});
        const indicator=document.querySelector('#welcomeFileSummary .welcome-storage-indicator[data-scope="bank"]');
        const unconnectedError=!gate().open&&indicator.dataset.state==='error'&&indicator.dataset.active==='false'&&!document.querySelector('.welcome-storage-permission,.welcome-storage-size,.qb-storage-bar,#welcomeFileErrors');
        emit({state:'active',connected:true,name,savedAt,message:'ذخیره شد'});await EduQuestionBankUI.open();document.querySelector('.qb-tabs button').click();
        [...document.querySelectorAll('.qb-page button')].find(button=>button.textContent==='درس جدید').click();
        const dirtyPage=document.querySelector('.qb-page'),dirtyForm=dirtyPage.querySelector('form'),dirtyInput=dirtyForm.querySelector('input');dirtyInput.value='پیش‌نویس درس محفوظ';dirtyInput.dispatchEvent(new Event('input',{bubbles:true}));
        emit({state:'permission',connected:true,name,savedAt,message:'مجوز فایل نیاز به تأیید دارد.'});
        let confirmations=0;window.confirm=()=>{confirmations++;return false};
        gate().querySelector('.file-access-footer .file-access-settings').click();await tick();
        const dirtyRejected=confirmations===1&&gate().open&&gate().matches(':modal')&&document.querySelector('.qb-page')===dirtyPage&&dirtyInput.isConnected&&dirtyInput.value==='پیش‌نویس درس محفوظ'&&!document.querySelector('.qb-confirm');
        window.confirm=()=>{confirmations++;return true};gate().querySelector('.file-access-footer .file-access-settings').click();await tick();
        const dirtyAccepted=confirmations===2&&!gate().open&&state.view==='backups'&&state.backupTab==='bank'&&!!document.getElementById('backupBankPanel')&&!document.querySelector('.qb-confirm');
        emit({state:'active',connected:true,name,savedAt,message:'ذخیره شد'});await EduQuestionBankUI.open();document.querySelector('.qb-tabs button').click();
        const pendingPage=document.querySelector('.qb-page');let requestGuard,finishRequest,lateWrites=0,busyConfirmations=0;
        service.saveNow=(_approval,{isCurrent}={})=>{calls++;requestGuard=isCurrent;return new Promise(resolve=>{finishRequest=()=>{const current=isCurrent?.()===true;if(current){lateWrites++;emit({state:'active',connected:true,name,savedAt,message:'ذخیره شد'})}resolve(current)}})};
        emit({state:'permission',connected:true,name,savedAt,message:'مجوز فایل نیاز به تأیید دارد.'});permission('bank').click();await tick();
        window.confirm=()=>{busyConfirmations++;return false};gate().querySelector('.file-access-footer .file-access-settings').click();await tick();
        const busyRejected=busyConfirmations===1&&calls===4&&typeof requestGuard==='function'&&requestGuard()&&gate().open&&gate().matches(':modal')&&document.querySelector('.qb-page')===pendingPage&&gate().querySelector('.file-access-files').getAttribute('aria-busy')==='true'&&permission('bank').disabled&&!gate().querySelector('.file-access-footer .file-access-settings').disabled;
        window.confirm=()=>{busyConfirmations++;return true};gate().querySelector('.file-access-footer .file-access-settings').click();
        const cancelledBeforeNavigation=typeof requestGuard==='function'&&!requestGuard();await tick();
        const busyAccepted=busyConfirmations===2&&cancelledBeforeNavigation&&!gate().open&&state.view==='backups'&&state.backupTab==='bank'&&!!document.getElementById('backupBankPanel');
        finishRequest();await tick();
        const lateIgnored=lateWrites===0&&fileState.state==='permission'&&document.querySelector('.qb-file-status').dataset.state==='permission'&&!gate().open&&state.view==='backups'&&state.backupTab==='bank';
        const observed={direct,visible,renewed,paused,stopped,outsidePaused,outsideError,unconnectedError,dirtyRejected,dirtyAccepted,busyRejected,busyAccepted,lateIgnored,schoolUnchanged:JSON.stringify(db)===schoolBefore&&await schoolConnection()===schoolConfig,bankUnchanged:JSON.stringify(await EduQuestionBankRepository.read())===before,configUnchanged:(await EduQuestionBankRepository.readBackup())===config,localUnchanged:JSON.stringify(Object.keys(localStorage).sort().map(k=>[k,localStorage.getItem(k)]))===localBefore};
        if(!Object.values(observed).every(Boolean))throw Error(JSON.stringify({observed,dirtyEscape:{confirmations,view:state.view,backupTab:state.backupTab,gateOpen:gate().open,panel:!!document.getElementById('backupBankPanel'),inline:!!document.querySelector('.qb-confirm'),error:gate().querySelector('.file-access-error')?.textContent}}));
        return true;
      } finally {window.confirm=nativeConfirm;closeModal();goSchools();for(const k of methods)service[k]=original[k];dispatchEvent(new Event('edu-question-bank-file-status'));}
    })()`),
      );
    }
    // Reopen on the initial empty course workspace before exercising course creation.
    await evaluate(
      `(async()=>{goSchools();await EduQuestionBankUI.open();document.querySelector('.qb-tabs button').click();})()`,
    );
    await delay(100);
    await evaluate(
      `window.__qbClick=(label,scope=document.querySelector('#app #backupBankPanel .qb-backup')||document.querySelector('.qb-page'))=>{const b=[...scope.querySelectorAll('button')].find(b=>b.textContent===label);if(!b)throw Error(label);const menu=b.closest('.qb-entity-menu');if(menu&&!menu.matches(':popover-open'))document.querySelector('[aria-controls="'+menu.id+'"]').click();b.click();};window.__qbFill=(label,value)=>{const l=[...document.querySelectorAll('.qb-page label')].find(l=>l.firstChild.textContent===label);if(!l)throw Error(label);const n=l.querySelector('input,textarea,select');n.value=value;n.dispatchEvent(new Event('input',{bubbles:true}));return n;};__qbClick('درس جدید');document.querySelector('.qb-page form').requestSubmit();`,
    );
    await delay(100);
    check(
      "invalid course exposes an accessible error and does not save partial data",
      await evaluate(
        `(async()=>{const status=document.querySelector('.qb-message');return !status.hidden&&status.getAttribute('role')==='alert'&&status.dataset.state==='error'&&!(await EduQuestionBankRepository.read()).courses.length&&!!document.querySelector('.qb-form');})()`,
      ),
    );
    await evaluate(
      `__qbFill('عنوان درس','درس آزمایشی');document.querySelector('.qb-page form').requestSubmit();`,
    );
    await delay(100);
    check(
      "successful local save persists the course without recreating a storage banner",
      await evaluate(
        `(async()=>{
          const bank=await EduQuestionBankRepository.read();
          return bank.courses.length===1&&bank.courses[0].title==='درس آزمایشی'
            &&document.querySelector('.qb-message').hidden&&!document.querySelector('.qb-storage-bar,.qb-storage-state')
            &&[...document.querySelectorAll('.qb-tabs button')].every(b=>!b.hidden&&!b.disabled);
        })()`,
      ),
    );
    check(
      "clearing a course only empties the current panel and keeps tabs accessible",
      await evaluate(
        `(()=>{const picker=()=>document.querySelector('.qb-toolbar select'),tabs=()=>[...document.querySelectorAll('.qb-tabs button')].slice(0,2);const id=picker().value;picker().value='';picker().dispatchEvent(new Event('change'));const empty=!!document.querySelector('.qb-empty')&&tabs().every(b=>!b.disabled&&!b.hidden);picker().value=id;picker().dispatchEvent(new Event('change'));return empty&&!!document.querySelector('.qb-question-library');})()`,
      ),
    );
    check(
      "the exam designer only selects an existing course and explains where a missing course belongs without creating an exam or changing the question scope",
      await evaluate(`(async()=>{
        const before=JSON.stringify(await EduQuestionBankRepository.read()),school=JSON.stringify(db),questionCourse=document.querySelector('.qb-toolbar select').value;
        __qbClick('طراحی آزمون');
        let picker=document.querySelector('.qb-builder-course select');picker.value='';picker.dispatchEvent(new Event('change'));
        picker=document.querySelector('.qb-builder-course select');
        const empty=document.querySelector('.qb-empty'),page=document.querySelector('.qb-page');
        const guidance=empty?.querySelector('h4')?.textContent==='ابتدا درس را انتخاب کنید'&&empty.querySelector('p')?.textContent.includes('اگر در فهرست نیست')&&empty.querySelector('p')?.textContent.includes('بانک سؤال');
        const options=picker.value===''&&picker.options.length===2&&[...picker.options].some(option=>option.value===questionCourse&&option.textContent==='درس آزمایشی');
        const emptyNoManagement=!page.querySelector('.qb-context-action,.qb-entity-menu,.qb-course-actions,form');
        picker.value=questionCourse;picker.dispatchEvent(new Event('change'));
        const selected=document.querySelector('.qb-builder-course select').value===questionCourse&&!!document.querySelector('.qb-builder')&&!page.querySelector('.qb-context-action,.qb-entity-menu,.qb-course-actions');
        __qbClick('بانک سؤال');
        const questionScope=document.querySelector('.qb-toolbar select').value===questionCourse&&!!document.querySelector('.qb-question-library');
        const observed={guidance,options,emptyNoManagement,selected,questionScope,
          bankUnchanged:JSON.stringify(await EduQuestionBankRepository.read())===before,
          schoolUnchanged:JSON.stringify(db)===school};
        if(!Object.values(observed).every(Boolean))throw Error(JSON.stringify(observed));
        return true;
      })()`),
    );
    await evaluate(
      `__qbClick('فصل جدید');__qbFill('عنوان فصل','بخش آزمایشی');document.querySelector('.qb-page form').requestSubmit();`,
    );
    await delay(100);
    await evaluate(`__qbClick('ویرایش درس')`);
    await captureEditor("course");
    check(
      "real input events in the course viewport probe require explicit discard and leave saved data intact",
      await evaluate(`(async()=>{
        const before=JSON.stringify(await EduQuestionBankRepository.read());
        __qbClick('بازگشت');
        const confirmation=document.querySelector('.qb-confirm');
        if(!confirmation||!confirmation.textContent.includes('ذخیره نشده'))return false;
        __qbClick('تأیید',confirmation);
        return !document.querySelector('.qb-form,.qb-confirm')&&JSON.stringify(await EduQuestionBankRepository.read())===before;
      })()`),
    );
    await evaluate(`__qbClick('فصل جدید')`);
    await captureEditor("unit");
    check(
      "real input events in the chapter viewport probe require explicit discard and never create a chapter",
      await evaluate(`(async()=>{
        const before=JSON.stringify(await EduQuestionBankRepository.read());
        __qbClick('بازگشت');
        const confirmation=document.querySelector('.qb-confirm');
        if(!confirmation||!confirmation.textContent.includes('ذخیره نشده'))return false;
        __qbClick('تأیید',confirmation);
        return !document.querySelector('.qb-form,.qb-confirm')&&JSON.stringify(await EduQuestionBankRepository.read())===before;
      })()`),
    );
    await evaluate(
      `__qbClick('افزودن سؤال');__qbFill('فصل',document.querySelector('.qb-page form select').options[1].value);__qbFill('متن سؤال','متن سؤال آزمایشی <img src=x onerror=alert(1)>');for(let i=1;i<=4;i++)__qbFill('گزینه '+i,'گزینه آزمایشی '+i);__qbFill('پاسخ صحیح','2');__qbFill('توضیح پاسخ (اختیاری)','SECRET-EXPLANATION');__qbFill('بارم','۱٫۲۵');document.querySelector('.qb-page form').requestSubmit();`,
    );
    await delay(100);
    check(
      "question persisted safely",
      await evaluate(
        `(async()=>{const b=await EduQuestionBankRepository.read();return b.questions.length===1&&b.questions[0].score===125&&!document.querySelector('.qb-page img');})()`,
      ),
    );
    await evaluate(`__qbClick('ویرایش سؤال')`);
    check(
      "switching question type preserves unsaved options and false answer",
      await evaluate(`(()=>{
        __qbFill('گزینه 1','پیش‌نویس گزینه');__qbFill('پاسخ صحیح','0');
        const change=(value)=>{const n=__qbFill('نوع سؤال',value);n.dispatchEvent(new Event('change'));};
        change('boolean');__qbFill('پاسخ صحیح','false');
        change('essay');__qbFill('پاسخ صحیح','پیش‌نویس تشریحی');
        change('boolean');const boolean=[...document.querySelectorAll('.qb-form label')].find(l=>l.firstChild.textContent==='پاسخ صحیح').querySelector('select').value==='false';
        change('essay');const essay=[...document.querySelectorAll('.qb-form label')].find(l=>l.firstChild.textContent==='پاسخ صحیح').querySelector('textarea').value==='پیش‌نویس تشریحی';
        change('mcq');const labels=[...document.querySelectorAll('.qb-form label')];
        const preserved=labels.find(l=>l.firstChild.textContent==='گزینه 1').querySelector('input').value==='پیش‌نویس گزینه'&&labels.find(l=>l.firstChild.textContent==='پاسخ صحیح').querySelector('select').value==='0';
        __qbFill('گزینه 1','گزینه آزمایشی 1');__qbFill('پاسخ صحیح','2');
        return boolean&&essay&&preserved;
      })()`),
    );
    await captureEditor("question");
    check(
      "course, section and question cards match actual class creation forms at every editor viewport",
      designComparisons.length === 10 &&
        designComparisons.every(({ pass }) => pass),
    );
    await evaluate(
      `__qbFill('متن سؤال','متن ویرایش شده');document.querySelector('.qb-page form').requestSubmit();`,
    );
    await delay(100);
    check(
      "edit persisted",
      await evaluate(
        `(async()=> (await EduQuestionBankRepository.read()).questions[0].text==='متن ویرایش شده')()`,
      ),
    );
    check(
      "other question editors persist typed answers",
      await evaluate(`(async()=>{
      for(const type of ['blank','essay','boolean']) {
        __qbClick('افزودن سؤال');__qbFill('فصل',(await EduQuestionBankRepository.read()).units[0].id);
        const n=__qbFill('نوع سؤال',type);n.dispatchEvent(new Event('change'));
        __qbFill('متن سؤال','سؤال آزمایشی '+type);__qbFill('پاسخ صحیح',type==='boolean'?'false':'SECRET-ANSWER');
        document.querySelector('.qb-page form').requestSubmit();await new Promise(r=>setTimeout(r,100));
      }
      return (await EduQuestionBankRepository.read()).questions.length===4;
    })()`),
    );
    check(
      "course change clears section selection",
      await evaluate(`(async()=>{
      const b=await EduQuestionBankRepository.read();const original=b.courses[0].id;
      const extra=Array.from({length:17},(_,i)=>({...b.questions.find(q=>q.type==='blank'),id:'layout-'+i,text:'سؤال تمرینی '+(i+1)+': '+('در جای خالی واژه مناسب را بنویسید و دلیل انتخاب خود را توضیح دهید. ').repeat(i%3+1)}));
      extra[16].text+='X'.repeat(400);
      await EduQuestionBankRepository.save({...b,questions:[...b.questions,...extra],courses:[...b.courses,{id:'second-course',title:'درس پودمانی',structure:'module'}],units:[...b.units,{id:'second-unit',courseId:'second-course',title:'پودمان اول'}]},b.revision);
      goSchools();await EduQuestionBankUI.open();
      const choose=(id)=>{const n=[...document.querySelectorAll('.qb-page label')].find(l=>l.firstChild.textContent==='درس').querySelector('select');n.value=id;n.dispatchEvent(new Event('change'));};
      choose(original);let unit=[...document.querySelectorAll('.qb-page label')].find(l=>l.firstChild.textContent==='فصل').querySelector('select');unit.value=b.units[0].id;unit.dispatchEvent(new Event('change'));
      choose('second-course');const cleared=[...document.querySelectorAll('.qb-page label')].find(l=>l.firstChild.textContent==='پودمان').querySelector('select').value==='';choose(original);return cleared;
    })()`),
    );
    check(
      "question and builder tabs retain independent courses and sections",
      await evaluate(`(()=>{
        const choose=id=>{const n=document.querySelector('.qb-toolbar select');n.value=id;n.dispatchEvent(new Event('change'));};
        const original=document.querySelector('.qb-toolbar select').value;
        const unit=document.querySelector('.qb-section-picker select');unit.selectedIndex=1;unit.dispatchEvent(new Event('change'));const unitId=unit.value;
        __qbClick('طراحی آزمون');choose('second-course');__qbClick('انتخاب همه');
        __qbClick('بانک سؤال');if(document.querySelector('.qb-confirm'))__qbClick('تأیید',document.querySelector('.qb-confirm'));const questions=document.querySelector('.qb-toolbar select').value===original&&document.querySelector('.qb-section-picker select').value===unitId;
        const score=document.querySelector('.qb-question-toggle>.qb-score'),style=getComputedStyle(score);
        const badge=style.backgroundColor!=='rgba(0, 0, 0, 0)'&&parseFloat(style.borderRadius)>0;
        __qbClick('طراحی آزمون');const builder=document.querySelector('.qb-toolbar select').value==='second-course'&&document.querySelector('.qb-unit-selection input').checked;
        choose(original);return questions&&builder&&badge&&!!document.querySelector('.qb-panel .qb-toolbar');
      })()`),
    );
    check(
      "the question-bank management menu supports keyboard navigation and cancelled deletion without changing data or the separate exam selection",
      await evaluate(`(async()=>{
        const before=JSON.stringify(await EduQuestionBankRepository.read());
        const builderSnapshot=()=>JSON.stringify({course:document.querySelector('.qb-builder-course select').value,fields:[...document.querySelectorAll('.qb-builder input,.qb-builder select,.qb-builder textarea')].map(field=>({type:field.type,value:field.value,checked:field.type==='checkbox'?field.checked:undefined}))});
        const builderBefore=builderSnapshot();
        __qbClick('بانک سؤال');
        if(document.querySelector('.qb-confirm'))throw Error('The clean exam scope unexpectedly prompted a discard');
        const questionCourse=document.querySelector('.qb-toolbar select').value,questionUnit=document.querySelector('.qb-section-picker select').value;
        const trigger=document.querySelector('.qb-toolbar .qb-context-action');trigger.click();
        const menu=document.getElementById(trigger.getAttribute('aria-controls'));
        const items=[...menu.querySelectorAll('[role=menuitem]')];
        const opened=!menu.hidden&&trigger.getAttribute('aria-expanded')==='true'&&items.length===3&&document.activeElement===items[0];
        menu.dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true}));const keyboard=document.activeElement===items[2]&&items[2].textContent==='حذف درس';
        items[2].click();const confirmation=!!document.querySelector('.qb-confirm')&&!menu.matches(':popover-open');
        __qbClick('انصراف',document.querySelector('.qb-confirm'));
        const questionPreserved=document.querySelector('.qb-toolbar select').value===questionCourse&&document.querySelector('.qb-section-picker select').value===questionUnit;
        __qbClick('طراحی آزمون');
        return opened&&keyboard&&confirmation&&questionPreserved&&builderSnapshot()===builderBefore&&!document.querySelector('.qb-page .qb-context-action,.qb-page .qb-entity-menu')&&JSON.stringify(await EduQuestionBankRepository.read())===before;
      })()`),
    );
    check(
      "an unsaved exam draft survives cancelled navigation to course management and is discarded only after explicit confirmation",
      await evaluate(`(async()=>{
        const before=JSON.stringify(await EduQuestionBankRepository.read()),school=JSON.stringify(db),form=document.querySelector('.qb-builder'),course=document.querySelector('.qb-builder-course select').value;
        const selected=()=>JSON.stringify([...document.querySelectorAll('.qb-unit-selection input[type=checkbox]')].map(input=>({id:input.value,checked:input.checked})));
        const sections=selected();__qbFill('عنوان آزمون','پیش‌نویسِ حفظ‌شدهٔ طراحی آزمون');
        __qbClick('بانک سؤال');
        const confirmation=document.querySelector('.qb-confirm');
        const guarded=!!confirmation&&document.querySelector('.qb-builder')===form&&confirmation.textContent.includes('ذخیره نشده')&&!document.querySelector('.qb-page .qb-context-action,.qb-page .qb-entity-menu');
        if(!confirmation)throw Error('The unsaved exam draft was silently discarded');
        __qbClick('انصراف',confirmation);
        const preserved=document.querySelector('.qb-builder')===form&&document.querySelector('.qb-builder-course select').value===course&&selected()===sections&&[...form.querySelectorAll('label')].find(label=>label.firstChild.textContent==='عنوان آزمون').querySelector('input').value==='پیش‌نویسِ حفظ‌شدهٔ طراحی آزمون';
        __qbClick('بانک سؤال');__qbClick('تأیید',document.querySelector('.qb-confirm'));__qbClick('طراحی آزمون');
        const explicitDiscard=document.querySelector('.qb-builder')!==form&&document.querySelector('.qb-builder-course select').value===course&&selected()===sections&&[...document.querySelectorAll('.qb-builder label')].find(label=>label.firstChild.textContent==='عنوان آزمون').querySelector('input').value==='';
        const observed={guarded,preserved,explicitDiscard,bankUnchanged:JSON.stringify(await EduQuestionBankRepository.read())===before,schoolUnchanged:JSON.stringify(db)===school};
        if(!Object.values(observed).every(Boolean))throw Error(JSON.stringify(observed));
        return true;
      })()`),
    );
    await evaluate(
      `__qbClick('انتخاب همه');for(const label of ['چهارگزینه‌ای','جای‌خالی','تشریحی','صحیح / غلط'])__qbFill('تعداد '+label,'۱');__qbFill('نمرهٔ کل آزمون','4.25');__qbFill('عنوان آزمون','آزمون آزمایشی');document.querySelector('.qb-review-generate').click();document.querySelector('.qb-page form').requestSubmit();`,
    );
    await delay(100);
    check(
      "sheet excludes answers",
      await evaluate(
        `!!document.querySelector('.qb-sheet')&&!document.querySelector('.qb-sheet').textContent.includes('SECRET-EXPLANATION')&&!document.querySelector('.qb-sheet').textContent.includes('پاسخ صحیح')`,
      ),
    );
    check(
      "exam sheet separates identity question numbering marks and lined answer space",
      await evaluate(`(()=>{
        const sheet=document.querySelector('.qb-sheet');
        return sheet.querySelectorAll('.qb-student-field').length===2&&[...sheet.querySelectorAll('.qb-student-field')].some(n=>n.textContent.includes('نام و نام خانوادگی')&&n.querySelector('.qb-student-line'))&&sheet.querySelector('.qb-sheet-columns').children.length===3&&sheet.querySelectorAll('.qb-sheet-number').length===4&&[...sheet.querySelectorAll('.qb-sheet-score')].every(n=>n.getAttribute('aria-label').includes('نمره'))&&sheet.querySelector('.qb-answer-space').children.length===4;
      })()`),
    );
    for (const width of [320, 360, 390, 768, 1440]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await delay(80);
      for (const view of ["sheet", "questions", "builder"]) {
        if (view === "sheet")
          await checkOptionLayout(".qb-sheet-options", width);
        if (view === "questions")
          await evaluate(
            `__qbClick('بازگشت به آزمون‌های من');__qbClick('بانک سؤال');`,
          );
        if (view === "builder") await evaluate(`__qbClick('طراحی آزمون')`);
        check(
          `${view} uses independent navigation and natural page flow ${width}`,
          await evaluate("(" + inspectReportShell.toString() + ")()"),
        );
        if (view === "questions") {
          await cdp("Input.dispatchMouseEvent", {
            type: "mouseMoved",
            x: 0,
            y: 0,
            buttons: 0,
          });
          const parity = await evaluate(`(async()=>{
              const host=document.createElement('div');host.className='session-workspace';host.inert=true;host.setAttribute('aria-hidden','true');host.style.cssText='position:fixed;left:-10000px;top:0;width:500px;pointer-events:none';
              host.innerHTML='<nav class="session-mode-picker"><button aria-pressed="true">حضور و غیاب</button><button aria-pressed="false">فعالیت</button></nav><div class="att-row"><span class="att-name">هنرجو</span></div><label class="session-attendance-search">جست‌وجو<input type="search"></label>';
              document.querySelector('.qb-body').append(host);
              const actualSession=host.cloneNode(true);
              document.getElementById('modalBody').append(actualSession);
              try {
                const schedule=document.createElement('nav');schedule.className='week-day-picker';schedule.innerHTML='<button aria-pressed="true">1</button><button aria-pressed="false">2</button>';host.append(schedule);
                // Production enhances new groups in a MutationObserver/rAF
                // pass; compare their final shared paint, not the pre-enhancement frame.
                await (${settleThemePaint.toString()})();
                const decorated=[document.querySelector('.qb-tabs'),schedule,host.querySelector('.session-mode-picker'),actualSession.querySelector('.session-mode-picker')].every(group=>group.classList.contains('ui-tabs')&&[...group.children].every(button=>button.classList.contains('ui-tab')));
                const differences=[];
                const same=(a,b,props)=>{const x=getComputedStyle(a),y=getComputedStyle(b);for(const p of props)if(x[p]!==y[p])differences.push({element:a.className,property:p,bank:x[p],attendance:y[p]});return props.every(p=>x[p]===y[p]);};
                const palette=same(document.querySelector('.qb-tabs'),schedule,['backgroundColor','borderTopWidth','borderRadius','boxShadow',...(innerWidth>700?['paddingTop']:[])])&&same(document.querySelector('.qb-tabs [aria-pressed=true]'),schedule.querySelector('[aria-pressed=true]'),['backgroundColor','color','borderRadius','boxShadow',...(innerWidth>700?['fontSize','lineHeight']:[])])&&same(document.querySelector('.qb-tabs [aria-pressed=false]'),schedule.querySelector('[aria-pressed=false]'),['backgroundColor','color','borderRadius','boxShadow',...(innerWidth>700?['fontSize','lineHeight']:[])]);
                const cards=same(document.querySelector('.qb-question-library'),host.querySelector('.att-row'),['backgroundColor','borderTopColor','borderRadius']);
                // Compact mobile controls keep the palette and readable editable text.
                const mobile=innerWidth>700||same(document.querySelector('.qb-filters input'),host.querySelector('input'),['fontSize']);
                return {pass:decorated&&palette&&cards&&mobile,decorated,differences};
              } finally {host.remove();actualSession.remove();}
            })()`);
          if (!parity.pass)
            console.log(
              "Attendance style differences",
              width,
              JSON.stringify(parity.differences),
            );
          check(
            `question bank matches schedule tabs and attendance cards ${width}`,
            parity.pass,
          );
        }
        if (view === "questions") {
          const compact = await evaluate(
            `(()=>{if(innerWidth>700)return {pass:true};const toolbar=document.querySelector('.qb-toolbar'),picker=document.querySelector('.qb-section-picker'),buttons=[...document.querySelectorAll('.qb-context-action')],toolbarHeight=toolbar.getBoundingClientRect().height,pickerHeight=picker.getBoundingClientRect().height,rowBottom=document.querySelector('.qb-question-row').getBoundingClientRect().bottom,bodyBottom=document.querySelector('.qb-body').getBoundingClientRect().bottom,controls=buttons.map(b=>({label:b.getAttribute('aria-label'),title:b.title,icon:!!b.querySelector('svg'),width:b.getBoundingClientRect().width,height:b.getBoundingClientRect().height})),ordered=(document.querySelector('.qb-question-entry').compareDocumentPosition(document.querySelector('.qb-question-controls'))&Node.DOCUMENT_POSITION_FOLLOWING)!==0;return {pass:toolbarHeight<=84&&pickerHeight<=105&&buttons.length===2&&controls.every(b=>b.label===b.title&&b.icon&&b.width===36&&b.height===36)&&rowBottom<=bodyBottom&&ordered,observed:{toolbarHeight,pickerHeight,controls,rowBottom,bodyBottom,ordered}};})()`,
          );
          if (!compact.pass)
            console.log(
              "Compact context controls",
              width,
              JSON.stringify(compact.observed),
            );
          check(
            `mobile context controls are compact and accessible ${width}`,
            compact.pass,
          );
        }
        if (view === "questions") {
          const alignment = await evaluate(
            `['.qb-toolbar','.qb-section-picker'].map(selector=>{const row=document.querySelector(selector),s=row.querySelector('select').getBoundingClientRect();return {selector,select:{height:s.height,bottom:s.bottom},buttons:[...row.querySelectorAll('.qb-course-actions')].map(b=>{const r=b.getBoundingClientRect();return {height:r.height,bottom:r.bottom,text:b.textContent};})};})`,
          );
          const aligned = alignment.every(
            (row) =>
              Math.abs(row.select.height - (width <= 700 ? 40 : 44)) < 0.5 &&
              row.buttons.length === 1 &&
              row.buttons.every(
                (b) =>
                  Math.abs(b.height - row.select.height) < 0.5 &&
                  Math.abs(b.bottom - row.select.bottom) < 0.5,
              ),
          );
          if (!aligned)
            console.log("Control alignment", width, JSON.stringify(alignment));
          check(
            `course and section selects align with adjacent actions ${width}`,
            aligned,
          );
        }
        if (view === "questions") {
          const controls = await evaluate(
            `['input','select'].map(tag=>{const n=document.querySelector('.qb-filters '+tag),r=n.getBoundingClientRect(),s=getComputedStyle(n);return {height:r.height,bottom:r.bottom,font:s.fontSize,radius:s.borderRadius};})`,
          );
          const [a, b] = controls;
          const matches =
            Math.abs(a.height - (width <= 700 ? 40 : 44)) < 0.5 &&
            Math.abs(a.height - b.height) < 0.5 &&
            Math.abs(a.bottom - b.bottom) < 0.5 &&
            (width <= 700
              ? a.font === "16px" && b.font === "13px"
              : a.font === b.font) &&
            a.radius === b.radius;
          if (!matches)
            console.log("Search alignment", width, JSON.stringify(controls));
          check(
            `question search matches the adjacent select ${width}`,
            matches,
          );
        }
        if (view === "questions")
          check(
            `compact question rows ${width}`,
            await evaluate(
              `(()=>{const rows=[...document.querySelectorAll('.qb-results>.qb-question-row')];return rows.length===10&&rows.every(r=>!r.open&&r.getBoundingClientRect().height<=105)&&document.querySelector('.qb-body').scrollWidth<=document.querySelector('.qb-body').clientWidth+1;})()`,
            ),
          );
        if (view === "questions") {
          check(
            `question list follows document scrolling without a nested scroller ${width}`,
            await evaluate(`(()=>{
            const list=document.querySelector('.qb-question-library>.qb-results');
            const controls=document.querySelector('.qb-question-controls');
            const library=document.querySelector('.qb-question-library');
            const panel=document.querySelector('.qb-panel');
            const before={x:scrollX,y:scrollY};
            list.scrollTop=list.scrollHeight;
            const last=list.lastElementChild;
            last.scrollIntoView({block:'center',behavior:'instant'});
            const rect=last.getBoundingClientRect();
            const pass=[list,library,panel].every(node=>getComputedStyle(node).overflowY==='visible'&&node.scrollHeight<=node.clientHeight+1)
              &&list.scrollTop===0&&scrollY>0&&rect.top<innerHeight&&rect.bottom>0
              &&controls.isConnected&&list.querySelectorAll('.qb-question-row').length===10;
            scrollTo({left:before.x,top:before.y,behavior:'instant'});return pass;
          })()`),
          );
        }
        check(
          `${view} width ${width}`,
          await evaluate(
            `document.querySelector('.qb-page').scrollWidth<=document.querySelector('.qb-page').clientWidth+1`,
          ),
        );
        const shot = await cdp("Page.captureScreenshot", { format: "png" });
        fs.writeFileSync(
          path.join(out, `${view}-${width}.png`),
          Buffer.from(shot.data, "base64"),
        );
        if (view === "questions") {
          check(
            `live search and type filter ${width}`,
            await evaluate(`(()=>{
            const search=__qbFill('جست‌وجو در سؤال‌ها','متن ویرایش شده');search.focus();search.dispatchEvent(new Event('input',{bubbles:true}));
            const focused=document.activeElement===search&&document.querySelectorAll('.qb-results>.qb-question').length===1;
            const type=__qbFill('نوع سؤال','boolean');type.dispatchEvent(new Event('change'));const empty=!!document.querySelector('.qb-results .qb-empty');
            type.value='';type.dispatchEvent(new Event('change'));search.value='';search.dispatchEvent(new Event('input',{bubbles:true}));
            return focused&&empty&&document.querySelectorAll('.qb-results>.qb-question').length===10;
          })()`),
          );
          await evaluate(`__qbClick('بعدی')`);
          check(
            `question heading stays above full-width search and filters ${width}`,
            await evaluate(`(()=>{
              const controls=document.querySelector('.qb-question-controls');
              const heading=controls.querySelector('.qb-list-heading').getBoundingClientRect();
              const filters=controls.querySelector('.qb-filters').getBoundingClientRect();
              const fields=[...controls.querySelectorAll('input,select')].map(n=>n.getBoundingClientRect());
              return heading.bottom<=filters.top+1&&Math.abs(heading.left-filters.left)<1&&Math.abs(heading.right-filters.right)<1&&
                fields.length===2&&Math.abs(fields[0].bottom-fields[1].bottom)<1&&controls.scrollWidth<=controls.clientWidth+1;
            })()`),
          );
          check(
            `pagination shows remaining questions ${width}`,
            await evaluate(
              `document.querySelectorAll('.qb-results>.qb-question').length===10&&document.querySelector('.qb-body').scrollWidth<=document.querySelector('.qb-body').clientWidth+1`,
            ),
          );
          check(
            `numbered pagination reaches the final question without overflow ${width}`,
            await evaluate(`(()=>{
              const pager=document.querySelector('.qb-question-library>.qb-pager');
              pager.querySelector('[aria-label="صفحه ۳"]').click();
              const rows=[...document.querySelectorAll('.qb-question-row')];
              const selected=getComputedStyle(pager.querySelector('[aria-current="page"]'));
              const pass=rows.length===1&&rows[0].querySelector('.qb-question-number').textContent==='۲۱'&&
                pager.querySelector('[aria-current="page"]').getAttribute('aria-label')==='صفحه ۳'&&
                selected.backgroundColor==='rgb(195, 68, 67)'&&selected.color==='rgb(255, 255, 255)'&&selected.borderRadius==='10px'&&
                [...pager.children].find(b=>b.textContent==='بعدی').disabled&&pager.scrollWidth<=pager.clientWidth+1;
              pager.querySelector('[aria-label="صفحه ۲"]').click();
              return pass;
            })()`),
          );
          const nextPage = await cdp("Page.captureScreenshot", {
            format: "png",
          });
          fs.writeFileSync(
            path.join(out, `questions-page2-${width}.png`),
            Buffer.from(nextPage.data, "base64"),
          );
          await evaluate(
            `__qbClick('قبلی');document.querySelector('.qb-question-row').open=true;document.querySelector('.qb-solution').open=true;document.querySelector('.qb-results').scrollIntoView({block:'start'});`,
          );
          const answerShot = await cdp("Page.captureScreenshot", {
            format: "png",
          });
          fs.writeFileSync(
            path.join(out, `question-answer-${width}.png`),
            Buffer.from(answerShot.data, "base64"),
          );
          check(
            `question options and answer fit ${width}`,
            await evaluate(
              `document.querySelector('.qb-body').scrollWidth<=document.querySelector('.qb-body').clientWidth+1&&document.querySelector('.qb-options').children.length===4`,
            ),
          );
          await checkOptionLayout(".qb-options", width);
          check(
            `single expanded row ${width}`,
            await evaluate(
              `(()=>{const rows=document.querySelectorAll('.qb-question-row');rows[1].querySelector('summary').click();return rows[1].open&&!rows[0].open;})()`,
            ),
          );
          await evaluate(
            `document.querySelectorAll('.qb-question-row').forEach(r=>r.open=false);document.querySelector('.qb-solution').open=false;document.querySelector('.qb-body').scrollTop=0;`,
          );
        }
        if (view === "builder") {
          check(
            `exam form has no nested card or boxed field groups ${width}`,
            await evaluate("(" + inspectFlatEditor.toString() + ")()"),
          );
          const comparison = await evaluate(
            "(" + compareClassFormDesign.toString() + ")()",
          );
          designComparisons.push({ name: "builder", width, ...comparison });
          fs.writeFileSync(
            path.join(out, "design-comparison.json"),
            JSON.stringify(designComparisons, null, 2),
          );
          if (!comparison.pass)
            console.log(
              "Class form design differences",
              "builder",
              width,
              JSON.stringify(comparison.values),
            );
          check(
            `exam form matches the actual class creation design ${width}`,
            comparison.pass,
          );
          check(
            `builder fields and actions follow the class form document flow ${width}`,
            await evaluate(`(async()=>{
              const page=document.querySelector('.qb-page'),body=page.querySelector('.qb-body'),card=body.querySelector('.qb-editor-panel'),form=card.querySelector('.qb-form'),fields=form.querySelector('.qb-form-fields'),tabs=body.querySelector('.qb-tabs'),footer=form.querySelector('.record-editor-actions');
              const previous={x:scrollX,y:scrollY};
              const wait=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
              const visibleBounds=()=>{const topbar=document.querySelector('#app>.topbar'),nav=document.getElementById('uiBottomNav');return {top:topbar&&getComputedStyle(topbar).position==='sticky'?Math.max(0,topbar.getBoundingClientRect().bottom):0,bottom:nav?.getClientRects().length&&getComputedStyle(nav).visibility!=='hidden'?Math.min(innerHeight,nav.getBoundingClientRect().top):innerHeight};};
              const inside=node=>{const box=node.getBoundingClientRect(),visible=visibleBounds();return box.height>0&&box.top>=visible.top-1&&box.bottom<=visible.bottom+1;};
              try{
                const last=[...fields.querySelectorAll('input,select,textarea')].filter(field=>!field.disabled&&field.getClientRects().length>0).at(-1);
                last.scrollIntoView({block:'center',behavior:'instant'});await wait();const lastReachable=inside(last);
                footer.scrollIntoView({block:'center',behavior:'instant'});await wait();
                const observed={card:card.tagName==='DETAILS'&&card.open&&card.classList.contains('create-panel'),bodyFlow:getComputedStyle(body).overflowY==='visible',fieldsFlow:getComputedStyle(fields).overflowY==='visible',staticFooter:getComputedStyle(footer).position==='static',tabsFlow:getComputedStyle(tabs).position==='static',lastReachable,footerReachable:inside(footer),noNestedScroll:[page,body,form,fields].every(node=>node.scrollHeight<=node.clientHeight+1),noHorizontal:body.scrollWidth<=body.clientWidth+1&&fields.scrollWidth<=fields.clientWidth+1};
                if(!Object.values(observed).every(Boolean))throw Error(JSON.stringify({observed,scroll:{top:scrollY,max:document.documentElement.scrollHeight-innerHeight},footer:footer.getBoundingClientRect().toJSON(),last:last.getBoundingClientRect().toJSON(),visible:visibleBounds()}));return true;
              }finally{scrollTo({left:previous.x,top:previous.y,behavior:'instant'});}
            })()`),
          );
          check(
            `exam metadata keeps teacher and school visible beside each other ${width}`,
            await evaluate(
              `(()=>{const details=document.querySelector('.qb-exam-details'),labels=[...details.querySelectorAll('label')],school=labels.find(n=>n.firstChild.textContent==='نام مدرسه (اختیاری)'),teacher=labels.find(n=>n.firstChild.textContent==='نام دبیر (اختیاری)'),a=school.getBoundingClientRect(),b=teacher.getBoundingClientRect();return labels.length===5&&teacher.closest('details')===document.querySelector('.qb-editor-panel')&&Math.abs(a.top-b.top)<1&&a.left>=b.right&&details.scrollWidth<=details.clientWidth+1;})()`,
            ),
          );
          await evaluate(
            `document.querySelector('.qb-exam-details').scrollIntoView({block:'center'});`,
          );
          const metadataShot = await cdp("Page.captureScreenshot", {
            format: "png",
          });
          fs.writeFileSync(
            path.join(out, `exam-details-${width}.png`),
            Buffer.from(metadataShot.data, "base64"),
          );
          await evaluate(`document.querySelector('.qb-body').scrollTop=0;`);
          check(
            `question capacity badges stay beside titles above inputs ${width}`,
            await evaluate(
              `(()=>{const badges=[...document.querySelectorAll('.qb-capacity-badge')];return badges.length===4&&badges.every(b=>{const input=b.parentElement.querySelector('input'),r=b.getBoundingClientRect(),title=b.parentElement.querySelector('.qb-count-title').getBoundingClientRect();return Math.abs((r.top+r.bottom)/2-(title.top+title.bottom)/2)<1&&title.left>=r.right&&getComputedStyle(b).gridRowStart==='1'&&r.bottom<=input.getBoundingClientRect().top+1&&r.left>=b.parentElement.getBoundingClientRect().left-1&&b.getAttribute('aria-label').includes('سؤال موجود');});})()`,
            ),
          );
          check(
            `exam date uses the shared interactive Jalali picker ${width}`,
            await evaluate(`(()=>{
              const native=document.getElementById('qb-exam-date');
              const proxy=native.nextElementSibling;
              if(!native.dataset.shamsiApplied||!proxy.dataset.gregorianTarget||!/[۰-۹]/.test(proxy.value))return false;
              proxy.click();
              const popup=document.getElementById('calPopup');
              const bounds=popup.getBoundingClientRect();
              const visible=popup.parentElement===document.body&&popup.classList.contains('open')&&proxy.getAttribute('aria-expanded')==='true'&&document.activeElement.closest('#calPopup')&&bounds.width>0&&bounds.height>0&&bounds.left>=-1&&bounds.right<=innerWidth+1&&bounds.top>=-1&&bounds.bottom<=innerHeight+1;
              const day=popup.querySelector('[data-calendar-action=select]:not(:disabled)');
              day.click();
              return !!visible&&!popup.classList.contains('open')&&/^\\d{4}-\\d{2}-\\d{2}$/.test(native.value)&&/[۰-۹]/.test(proxy.value);
            })()`),
          );
          if (width <= 700)
            check(
              `mobile exam fields keep compact touch dimensions ${width}`,
              await evaluate(
                `(()=>{const referenceHeight=parseFloat(${JSON.stringify(comparison.values["field.height"].system)});const inputs=[...document.querySelectorAll('.qb-builder input:not([type=checkbox]):not([type=date])')].filter(n=>!n.closest('details:not([open])'));const grid=getComputedStyle(document.querySelector('.qb-builder>.qb-form-fields')).gridTemplateColumns;const cards=[...document.querySelectorAll('.qb-count-field')].map(n=>({height:n.getBoundingClientRect().height,rows:getComputedStyle(n).gridTemplateRows}));const pass=referenceHeight>=48&&inputs.length===10&&inputs.every(n=>{const height=n.getBoundingClientRect().height;return innerWidth<=700||n.closest('.qb-count-field')?Math.abs(height-44)<0.5:n.closest('.qb-target-score')?height>=44&&height<=referenceHeight+1:Math.abs(height-referenceHeight)<0.5;})&&cards.every(n=>n.height<=125)&&grid.split(' ').length===2;if(!pass)throw Error(JSON.stringify({referenceHeight,count:inputs.length,inputs:inputs.map(n=>({type:n.type,label:n.closest('label')?.textContent,height:n.getBoundingClientRect().height,computedHeight:getComputedStyle(n).height,minHeight:getComputedStyle(n).minHeight})),gridColumns:grid,cardHeights:cards}));return pass;})()`,
              ),
            );
          const actions = await evaluate(
            `Array.from(document.querySelectorAll('.qb-course-actions>button,.qb-tabs button,.qb-form>.record-editor-actions>button'),b=>({text:b.textContent,tab:!!b.closest('.qb-tabs'),height:b.getBoundingClientRect().height,width:b.clientWidth,scroll:b.scrollWidth}))`,
          );
          const fits =
            actions.length === 5 &&
            actions.filter((action) => action.tab).length === 3 &&
            actions.every(
              (b) =>
                b.height >= (width <= 700 ? (b.tab ? 35.9 : 39.9) : 43.9) &&
                b.height <= 50 &&
                b.scroll <= b.width + 1,
            );
          if (!fits)
            console.log(
              "Question bank action geometry",
              width,
              JSON.stringify(actions),
            );
          check(
            `primary navigation and form actions stay single-row touch targets ${width}`,
            fits,
          );
        }
        if (view === "builder")
          check(
            `builder course selection is full-width and has no course-management menu or buttons ${width}`,
            await evaluate(
              `(()=>{const row=document.querySelector('.qb-builder-course'),select=row.querySelector('select').getBoundingClientRect(),bounds=row.getBoundingClientRect(),style=getComputedStyle(row),left=bounds.left+parseFloat(style.paddingLeft)+parseFloat(style.borderLeftWidth),right=bounds.right-parseFloat(style.paddingRight)-parseFloat(style.borderRightWidth);const observed={oneColumn:style.gridTemplateColumns.split(' ').length===1,fullWidth:Math.abs(select.left-left)<1&&Math.abs(select.right-right)<1,touch:select.height>=44,noManagement:!document.querySelector('.qb-page .qb-context-action,.qb-page .qb-entity-menu,.qb-page .qb-course-actions')&&![...document.querySelectorAll('.qb-page button')].some(button=>/درس جدید|ویرایش درس|حذف درس|بیشتر درس/.test(button.textContent)),noOverflow:row.scrollWidth<=row.clientWidth+1};if(!Object.values(observed).every(Boolean))throw Error(JSON.stringify({observed,select:select.toJSON(),row:bounds.toJSON(),grid:style.gridTemplateColumns}));return true;})()`,
            ),
          );
        if (view === "builder")
          check(
            `builder section edges align in the flat form ${width}`,
            await evaluate(
              `(()=>{const form=document.querySelector('.qb-builder'),fields=form.querySelector('.qb-form-fields'),grid=fields.getBoundingClientRect(),style=getComputedStyle(fields),left=grid.left+parseFloat(style.paddingLeft),right=grid.right-parseFloat(style.paddingRight);const boxes=[...fields.querySelectorAll(':scope>fieldset')].map(n=>n.getBoundingClientRect());const aligned=boxes.length===4&&boxes.every(r=>Math.abs(r.left-left)<1&&Math.abs(r.right-right)<1);if(!aligned)throw Error(JSON.stringify({grid:{left,right},boxes:boxes.map(r=>({left:r.left,right:r.right}))}));return aligned;})()`,
            ),
          );
        if (view === "builder")
          check(
            `builder counts use compact two-column grouping ${width}`,
            await evaluate(
              `(()=>{const grid=document.querySelector('.qb-count-grid');return grid?.querySelectorAll('.qb-count-field').length===4&&getComputedStyle(grid).gridTemplateColumns.split(' ').length===2&&grid.scrollWidth<=grid.clientWidth+1;})()`,
            ),
          );
        if (view === "builder")
          check(
            `live exam composition ${width}`,
            await evaluate(
              `(()=>{__qbClick('انتخاب همه');for(const label of ['چهارگزینه‌ای','جای‌خالی','تشریحی','صحیح / غلط'])__qbFill('تعداد '+label,'۲');return document.querySelector('.qb-plan-summary').textContent.includes('۸')&&document.querySelectorAll('.qb-count-field[data-shortage=true]').length===3;})()`,
            ),
          );
        if (view === "builder") {
          check(
            `exam composition exposes shortage on the input ${width}`,
            await evaluate(
              `Array.from(document.querySelectorAll('.qb-count-field[data-shortage=true] input')).every(n=>!n.validity.valid&&n.getAttribute('aria-invalid')==='true'&&document.getElementById(n.getAttribute('aria-describedby')))`,
            ),
          );
          check(
            `exam duration accepts Persian digits and rejects invalid ranges ${width}`,
            await evaluate(
              `(()=>{const n=__qbFill('مدت آزمون (دقیقه)','۰');const invalid=!n.validity.valid;__qbFill('مدت آزمون (دقیقه)','۶۰');return invalid&&n.validity.valid;})()`,
            ),
          );
        }
      }
      await evaluate(
        `__qbClick('آزمون‌های من');if(document.querySelector('.qb-confirm'))__qbClick('تأیید',document.querySelector('.qb-confirm'));`,
      );
      check(
        `archive width ${width}`,
        await evaluate(
          `document.querySelector('.qb-body').scrollWidth<=document.querySelector('.qb-body').clientWidth+1`,
        ),
      );
      check(
        `archive uses compact rows and aligned search filters ${width}`,
        await evaluate(
          `(()=>{const labels=[...document.querySelectorAll('.qb-archive-filters label')],cards=[...document.querySelectorAll('.qb-exam-card')];return Math.abs(labels[0].getBoundingClientRect().top-labels[1].getBoundingClientRect().top)<1&&cards.length>0&&cards.every(n=>n.getBoundingClientRect().height<=(innerWidth<=700?175:130));})()`,
        ),
      );
      check(
        `backup management stays outside the three bank workspace tabs ${width}`,
        await evaluate(
          `(()=>{const tabs=[...document.querySelectorAll('.qb-tabs button')];return tabs.length===3&&!tabs.some(button=>button.textContent==='پشتیبان')&&!document.querySelector('.qb-page .qb-backup');})()`,
        ),
      );
      const archiveActions = await evaluate(
        `(()=>{const cards=[...document.querySelectorAll('.qb-exam-card')],observed=cards.map(card=>({title:card.querySelector('h3').textContent,actions:[...card.querySelectorAll('.qb-exam-actions button')].map(button=>({text:button.textContent,label:button.getAttribute('aria-label'),height:button.getBoundingClientRect().height,client:button.clientWidth,scroll:button.scrollWidth}))}));return {pass:cards.length>0&&observed.every(card=>card.actions.length===3&&card.actions[1].text==='چاپ'&&card.actions[1].label.includes('PDF')&&card.actions[2].label.includes(card.title)&&card.actions.every(button=>Math.abs(button.height-(innerWidth<=700?40:44))<0.5&&button.scroll<=button.client+1)),observed};})()`,
      );
      if (!archiveActions.pass)
        console.log(
          "Archive action geometry",
          width,
          JSON.stringify(archiveActions.observed),
        );
      check(
        `archive cards expose compact view print and named delete actions ${width}`,
        archiveActions.pass,
      );
      check(
        `archive course filter uses saved exam course names ${width}`,
        await evaluate(
          `(()=>{const filter=document.querySelector('.qb-archive-filters select');return filter&&filter.options.length>=2&&filter.options[0].textContent==='همهٔ درس‌ها'&&getComputedStyle(document.querySelector('.qb-exam-results')).gridTemplateColumns.split(' ').length===1;})()`,
        ),
      );
      const archiveShot = await cdp("Page.captureScreenshot", {
        format: "png",
      });
      fs.writeFileSync(
        path.join(out, `exams-${width}.png`),
        Buffer.from(archiveShot.data, "base64"),
      );
      await evaluate(`__qbClick('مشاهده آزمون');`);
    }
    check(
      "archive preserves search and course filter after exam preview",
      await evaluate(`(()=>{
        __qbClick('بازگشت به آزمون‌های من');
        const title=document.querySelector('.qb-exam-card h3').textContent;
        __qbFill('جست‌وجوی آزمون',title);
        const filter=document.querySelector('.qb-archive-filters select');
        filter.value=filter.options[1].value;filter.dispatchEvent(new Event('change'));
        const selected=filter.value;
        __qbClick('مشاهده آزمون');__qbClick('بازگشت به آزمون‌های من');
        const restored=document.querySelector('.qb-archive-filters input').value===title&&document.querySelector('.qb-archive-filters select').value===selected&&document.querySelectorAll('.qb-exam-card').length>0;
        __qbFill('جست‌وجوی آزمون','');
        const reset=document.querySelector('.qb-archive-filters select');reset.value='';reset.dispatchEvent(new Event('change'));
        __qbClick('مشاهده آزمون');return restored;
      })()`),
    );
    const downloadDir = fs.mkdtempSync(path.join(out, "downloads-"));
    const existingDownloads = new Set(fs.readdirSync(downloadDir));
    await cdp("Browser.setDownloadBehavior", {
      behavior: "allow",
      downloadPath: downloadDir,
    });
    const beforeWord = await evaluate(
      "(async()=>({data:JSON.stringify(await EduQuestionBankRepository.read()),sheet:document.querySelector('.qb-sheet').outerHTML,width:innerWidth,height:innerHeight}))()",
    );
    check(
      "English and Persian print options stay inside the question column, outside scores",
      await evaluate(`(()=>{
        const lists=[...document.querySelectorAll('.qb-sheet-options')];
        return lists.length>0&&lists.every(list=>{
          const original=list.dir;
          const prompt=list.closest('.qb-sheet-question').querySelector('.qb-sheet-prompt p').getBoundingClientRect();
          const pass=['rtl','ltr'].every(dir=>{
            list.dir=dir;
            const bounds=list.getBoundingClientRect();
            return bounds.left>=prompt.left-1&&bounds.right<=prompt.right+1;
          });
          list.dir=original;
          return pass;
        });
      })()`),
    );
    for (const width of [320, 390, 768, 1440]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: width < 700,
      });
      check(
        "school Word export is accessible without overflow " + width,
        await evaluate(
          `(()=>{const panel=document.querySelector('.qb-preview-actions'),button=panel.querySelector('[data-qb-school-word]'),print=panel.children[1],box=panel.getBoundingClientRect(),wordBox=button.getBoundingClientRect(),printBox=print.getBoundingClientRect();const standard=getComputedStyle(panel.firstElementChild),style=getComputedStyle(button);const matching=['borderTopWidth','borderRadius','fontWeight','fontSize'].every(key=>style[key]===standard[key]);const observed={height:wordBox.height,printHeight:printBox.height,top:wordBox.top,printTop:printBox.top,scroll:panel.scrollWidth,width:panel.clientWidth,left:box.left,right:box.right,viewport:innerWidth,color:style.backgroundColor,matching};const pass=!document.querySelector('.qb-school-output')&&panel.children.length===3&&matching&&button.classList.contains('ghost')&&!button.dataset.uiVariant&&observed.height>=44&&Math.abs(wordBox.top-printBox.top)<1&&Math.abs(wordBox.height-printBox.height)<1&&button.scrollWidth<=button.clientWidth+1&&observed.scroll<=observed.width+1&&box.left>=0&&box.right<=innerWidth+1&&style.backgroundColor!==standard.backgroundColor&&style.color!==standard.color&&style.backgroundColor!==getComputedStyle(print).backgroundColor;if(!pass)throw Error(JSON.stringify(observed));return pass;})()`,
        ),
      );
      const wordActionShot = await cdp("Page.captureScreenshot", {
        format: "png",
      });
      fs.writeFileSync(
        path.join(out, `word-actions-${width}.png`),
        Buffer.from(wordActionShot.data, "base64"),
      );
    }
    await cdp("Emulation.setDeviceMetricsOverride", {
      width: beforeWord.width,
      height: beforeWord.height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await evaluate("document.querySelector('[data-qb-school-word]').click()");
    let wordFile;
    for (let attempt = 0; attempt < 100 && !wordFile; attempt++) {
      wordFile = fs
        .readdirSync(downloadDir)
        .find((name) => name.endsWith(".docx"));
      if (!wordFile) await delay(30);
    }
    check(
      "school Word download is a real ZIP containing OOXML, not renamed HTML",
      wordFile &&
        fs.readFileSync(path.join(downloadDir, wordFile)).readUInt32LE(0) ===
          0x04034b50,
    );
    const afterWord = await evaluate(
      "(async()=>({data:JSON.stringify(await EduQuestionBankRepository.read()),sheet:document.querySelector('.qb-sheet').outerHTML}))()",
    );
    check(
      "school Word export never changes saved questions or the existing print sheet",
      beforeWord.data === afterWord.data &&
        beforeWord.sheet === afterWord.sheet,
    );
    await evaluate(
      "(async()=>{__qbClick('بازگشت به آزمون‌های من');await __qbOpenBackup();__qbClick('دریافت فایل');})()",
    );
    for (let i = 0; i < 100; i++) {
      if (
        fs
          .readdirSync(downloadDir)
          .some(
            (n) =>
              !existingDownloads.has(n) &&
              n.startsWith("Classyar-QuestionBank") &&
              n.endsWith(".json"),
          )
      )
        break;
      await delay(100);
    }
    const downloaded = fs
      .readdirSync(downloadDir)
      .find(
        (n) =>
          !existingDownloads.has(n) &&
          n.startsWith("Classyar-QuestionBank") &&
          n.endsWith(".json"),
      );
    check(
      "independent JSON download",
      !!downloaded &&
        JSON.parse(fs.readFileSync(path.join(downloadDir, downloaded), "utf8"))
          .format === "classyar-question-bank",
    );
    await evaluate(
      "(async()=>{closeModal();await EduQuestionBankUI.open();__qbClick('آزمون‌های من');__qbClick('مشاهده آزمون');})()",
    );
    await cdp("Emulation.setEmulatedMedia", { media: "print" });
    check(
      "print only displays exam sheet",
      await evaluate(
        "getComputedStyle(document.querySelector('.qb-sheet')).display!=='none'&&(!document.getElementById('printRoot')||getComputedStyle(document.getElementById('printRoot')).display==='none')",
      ),
    );
    const printedShot = await cdp("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(
      path.join(out, "print-sheet.png"),
      Buffer.from(printedShot.data, "base64"),
    );
    await cdp("Emulation.setEmulatedMedia", { media: "" });
    const pdf = await cdp("Page.printToPDF", {
      printBackground: true,
      preferCSSPageSize: true,
    });
    fs.writeFileSync(
      path.join(out, "exam.pdf"),
      Buffer.from(pdf.data, "base64"),
    );
    check(
      "real PDF generated",
      Buffer.from(pdf.data, "base64").subarray(0, 5).toString() === "%PDF-",
    );
    check(
      "separate print document excludes answers and cleans up",
      await evaluate(`(async()=>{
      const before=document.querySelector('.qb-sheet').outerHTML;let printed=false;
      const observer=new MutationObserver(()=>{const frame=document.querySelector('.qb-print-frame');if(frame)frame.contentWindow.print=()=>{printed=frame.contentDocument.body.textContent.includes('متن ویرایش شده')&&!frame.contentDocument.body.textContent.includes('SECRET-');frame.contentWindow.dispatchEvent(new Event('afterprint'));};});
      observer.observe(document.body,{childList:true});
      try{await EduQuestionBankUI.print((await EduQuestionBankRepository.read()).exams[0]);}finally{observer.disconnect();}
      return printed&&!document.querySelector('.qb-print-frame')&&document.querySelector('.qb-sheet').outerHTML===before;
    })()`),
    );
    check(
      "actual print frame keeps English numbering with text and options outside score column",
      await evaluate(`(async()=>{
        const exam=structuredClone((await EduQuestionBankRepository.read()).exams[0]);
        exam.questions=[
          {type:'boolean',text:'Is this a book?',score:100,answer:true},
          {type:'mcq',text:'Choose the answer?',score:100,options:['One','Two','Three','Four'],answer:0},
          {type:'boolean',text:['این یک book است ؟','let sum = 2 + 3;','console.log(sum);'].join(String.fromCharCode(10)),score:100,answer:false}
        ];
        let observed=false;
        const observer=new MutationObserver(()=>{
          const frame=document.querySelector('.qb-print-frame');
          if(frame)frame.contentWindow.print=()=>{
            const doc=frame.contentDocument,rows=[...doc.querySelectorAll('.qb-sheet-question')];
            const prompt=rows[1].querySelector('.qb-sheet-prompt p');
            const p=prompt.getBoundingClientRect(),options=rows[1].querySelector('.qb-sheet-options'),o=options.getBoundingClientRect();
            const items=[...options.children].map(n=>n.getBoundingClientRect());
            observed=rows.length===3&&rows[0].querySelector('.qb-sheet-prompt p').textContent.startsWith('1. Is this a book?')&&
              rows[0].querySelector('.qb-sheet-number').textContent===''&&prompt.dir==='ltr'&&prompt.textContent==='2. Choose the answer?'&&
              o.left>=p.left-1&&o.right<=p.right+1&&items[0].left<items[3].left&&
              rows[2].querySelector('.qb-sheet-prompt p').dir==='rtl'&&rows[2].querySelector('.qb-sheet-number').textContent==='۳.'&&
              [...rows[2].querySelectorAll('.qb-sheet-line')].map(line=>frame.contentWindow.getComputedStyle(line).direction).join(',')==='rtl,ltr,ltr';
            frame.contentWindow.dispatchEvent(new Event('afterprint'));
          };
        });
        observer.observe(document.body,{childList:true});
        try{await EduQuestionBankUI.print(exam);}finally{observer.disconnect();}
        return observed&&!document.querySelector('.qb-print-frame');
      })()`),
    );
    await evaluate(`__qbClick('بازگشت به آزمون‌های من');`);
    check(
      "large bank renders only one compact page",
      await evaluate(`(async()=>{
      const b=await EduQuestionBankRepository.read();const seed=b.questions.find(q=>q.type==='blank');const extra=Array.from({length:1000},(_,i)=>({...seed,id:'bulk-'+i,text:'سؤال حجیم '+i+' '+seed.text}));
      await EduQuestionBankRepository.save({...b,questions:[...b.questions,...extra]},b.revision);goSchools();await EduQuestionBankUI.open();__qbClick('بانک سؤال');
      const course=__qbFill('درس',b.courses[0].id);course.dispatchEvent(new Event('change'));
      return document.querySelectorAll('.qb-question-row').length===10&&[...document.querySelectorAll('.qb-question-row')].every(r=>!r.open);
    })()`),
    );
    await cdp("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    const bulkShot = await cdp("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(
      path.join(out, "questions-large-390.png"),
      Buffer.from(bulkShot.data, "base64"),
    );
    check(
      "large bank live search remains focused",
      await evaluate(
        `(()=>{const search=__qbFill('جست‌وجو در سؤال‌ها','سؤال حجیم 999');search.focus();search.dispatchEvent(new Event('input',{bubbles:true}));return document.activeElement===search&&document.querySelectorAll('.qb-question-row').length===1&&document.querySelector('.qb-body').scrollWidth<=document.querySelector('.qb-body').clientWidth+1;})()`,
      ),
    );
    check(
      "archive searches all courses and paginates immutable exam snapshots",
      await evaluate(`(async()=>{
        const bank=await EduQuestionBankRepository.read();
        const seed=bank.exams[0];
        const extra=Array.from({length:13},(_,i)=>({...structuredClone(seed),id:'archive-'+i,title:'آزمون آرشیوی '+i,courseTitle:i===12?'كتاب عربي':'درس دیگر'}));
        await EduQuestionBankRepository.save({...bank,exams:[...bank.exams,...extra]},bank.revision);
        goSchools();await EduQuestionBankUI.open();__qbClick('آزمون‌های من');
        const first=document.querySelectorAll('.qb-exam-card').length===10&&!document.querySelector('.qb-toolbar');
        const region=document.querySelector('.qb-exam-results'),controls=document.querySelector('.qb-archive-controls'),top=controls.getBoundingClientRect().top;
        region.scrollTop=300;const bounded=region.scrollTop===0&&getComputedStyle(region).overflowY==='visible'&&controls.getBoundingClientRect().top===top&&region.tabIndex===0;
        __qbClick('بعدی');const second=document.querySelectorAll('.qb-exam-card').length===4&&region.scrollTop===0;
        const search=__qbFill('جست‌وجوی آزمون','کتاب عربی');search.focus();search.dispatchEvent(new Event('input',{bubbles:true}));
        return first&&bounded&&second&&document.querySelectorAll('.qb-exam-card').length===1&&document.activeElement===search;
      })()`),
    );
    await evaluate(
      `__qbFill('جست‌وجوی آزمون','').dispatchEvent(new Event('input',{bubbles:true}));`,
    );
    for (const width of [320, 390, 768, 1440]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      check(
        `archive uses the shared numbered pager without internal scrolling ${width}`,
        await evaluate(`(()=>{
        const pager=document.querySelector('.qb-exam-library>.qb-numbered-pager');
        pager.querySelector('[aria-label="صفحه ۲"]').click();
        const results=document.querySelector('.qb-exam-results');
        const selected=getComputedStyle(pager.querySelector('[aria-current="page"]'));
        return document.querySelectorAll('.qb-exam-card').length===4&&pager.querySelector('[aria-current="page"]').getAttribute('aria-label')==='صفحه ۲'&&
          selected.backgroundColor==='rgb(195, 68, 67)'&&selected.color==='rgb(255, 255, 255)'&&selected.borderRadius==='10px'&&
          getComputedStyle(results).overflowY==='visible'&&results.scrollHeight<=results.clientHeight+1&&pager.scrollWidth<=pager.clientWidth+1&&document.querySelector('.qb-body').scrollWidth<=document.querySelector('.qb-body').clientWidth+1;
      })()`),
      );
    }
    check(
      "archive retains the current numbered page after preview",
      await evaluate(`(()=>{
      __qbClick('مشاهده آزمون');__qbClick('بازگشت به آزمون‌های من');
      return document.querySelectorAll('.qb-exam-card').length===4&&document.querySelector('.qb-exam-library [aria-current="page"]').getAttribute('aria-label')==='صفحه ۲';
    })()`),
    );
    check(
      "simple modular course flow uses two fields then module and question without management menus",
      await evaluate(`(async()=>{
        const settleSave=async()=>{for(let attempt=0;attempt<200;attempt++){if(!document.querySelector('.qb-page[aria-busy="true"],.qb-page .qb-form'))return;await new Promise(resolve=>setTimeout(resolve,25));}throw Error("Question bank save did not settle");};
        __qbClick('بانک سؤال');__qbClick('درس جدید');
        const form=document.querySelector('.qb-form');
        const simple=form.querySelectorAll('input,select,textarea').length===2;
        const type=__qbFill('نوع درس','module');type.dispatchEvent(new Event('change'));
        __qbFill('عنوان درس','دانش فنی');form.requestSubmit();await settleSave();
        const labels=()=>[...document.querySelectorAll('.qb-page label')];
        const modular=labels().some(l=>l.firstChild.textContent==='پودمان')&&!document.querySelector('.qb-course-tools');
        __qbClick('پودمان جدید');__qbFill('عنوان پودمان','پودمان اول');document.querySelector('.qb-form').requestSubmit();await settleSave();
        const bank=await EduQuestionBankRepository.read();const unit=bank.units.find(u=>u.title==='پودمان اول'&&bank.courses.find(c=>c.id===u.courseId)?.title==='دانش فنی');
        const selected=labels().find(l=>l.firstChild.textContent==='پودمان').querySelector('select').value===unit.id;
        __qbClick('افزودن سؤال');
        const ready=labels().find(l=>l.firstChild.textContent==='پودمان').querySelector('select').value===unit.id;
        const kind=__qbFill('نوع سؤال','boolean');kind.dispatchEvent(new Event('change'));
        __qbFill('متن سؤال','سؤال پودمان اول');__qbFill('پاسخ صحیح','false');document.querySelector('.qb-form').requestSubmit();await settleSave();
        const observed={simple,modular,selected,ready,rows:document.querySelectorAll('.qb-question-row').length,found:(await EduQuestionBankRepository.read()).questions.some(q=>q.unitId===unit.id&&q.answer===false)};if(!simple||!modular||!selected||!ready||observed.rows!==1||!observed.found)throw Error(JSON.stringify(observed));return true;
      })()`),
    );
    check(
      "automatic backup writes a real browser file and persists its native handle",
      await evaluateGesture(`(async()=>{
        const service=EduQuestionBankFileBackup.service;
        const native=async(step,operation)=>{try{return await operation();}catch(error){throw Error(step+': '+error);}};
        const directory=await native('open audit directory',()=>navigator.storage.getDirectory());
        const handle=await native('create bank audit file',()=>directory.getFileHandle('Classyar-QuestionBank.json',{create:true}));
        const readFile=()=>native('read bank audit file',()=>handle.getFile());
        const readText=()=>native('read bank audit file contents',()=>navigator.locks.request('ClassyarQuestionBank.file',async()=>(await readFile()).text()));
        const picker=window.showSaveFilePicker;
        try {
          window.showSaveFilePicker=async()=>handle;
          await __qbOpenBackup();__qbOpenAutomaticBackup();__qbClick('انتخاب فایل برای ذخیره');
          for(let i=0;i<100&&service.state().state!=='active';i++)await new Promise(r=>setTimeout(r,30));
          if(service.state().state!=='active')throw Error(service.state().message);
        } finally {window.showSaveFilePicker=picker;}
        const stored=await EduQuestionBankRepository.readBackup();
        const first=EduQuestionBank.parse(await readText());
        const source=await EduQuestionBankRepository.read();
        const initial=stored?.handle?.name===handle.name&&first.revision===source.revision;
        source.questions[0].text+=' — ثبت خودکار';
        const changed=await EduQuestionBankRepository.save(source,source.revision);
        let updated=false;
        for(let i=0;i<150;i++){
          await new Promise(r=>setTimeout(r,100));
          if(EduQuestionBank.parse(await readText()).revision===changed.revision){updated=true;break;}
        }
        const peer=EduQuestionBankFileBackup.create(EduQuestionBankRepository);
        await peer.init();const resumed=peer.state().state==='active';peer.dispose();
        window.__qbAutomaticFile=handle;
        window.__qbAutomaticText=await readText();
        closeModal();goSchools();await EduQuestionBankUI.open();
        await __qbOpenBackup();
        const actualSize=(await readFile()).size,currentConfig=await EduQuestionBankRepository.readBackup(),size=document.querySelector('.qb-file-summary .backup-file-size');
        return initial&&updated&&resumed&&document.querySelector('.qb-file-status').dataset.state==='active'
          &&document.querySelector('details.qb-backup-automatic').open
          &&document.querySelector('.qb-file-name').textContent===handle.name
          &&actualSize>0&&service.state().size===actualSize&&currentConfig.size===actualSize&&size?.dataset.sizeBytes===String(actualSize)&&!!size.textContent.trim()
          &&document.querySelector('.qb-file-summary time').dateTime===(await EduQuestionBankRepository.readBackup()).savedAt;
      })()`),
    );
    check(
      "restoring a bank can reconnect its same native file despite the new local revision",
      await evaluateGesture(`(async()=>{
        const R=EduQuestionBankRepository,service=EduQuestionBankFileBackup.service;
        const before=await R.read(),originalText=await (await __qbAutomaticFile.getFile()).text();
        const upload=document.querySelector('#backupBankPanel input[type=file]'),transfer=new DataTransfer();
        transfer.items.add(await __qbAutomaticFile.getFile());upload.files=transfer.files;upload.dispatchEvent(new Event('change'));
        for(let i=0;i<100&&!document.querySelector('.qb-backup-confirm');i++)await new Promise(r=>setTimeout(r,20));
        const confirmation=document.querySelector('.qb-backup-confirm');if(!confirmation)return false;
        __qbClick('تأیید',confirmation);
        let restored;
        for(let i=0;i<100;i++){restored=await R.read();if(restored.revision>before.revision)break;await new Promise(r=>setTimeout(r,20));}
        if(restored.revision!==before.revision+1||(await (await __qbAutomaticFile.getFile()).text())!==originalText)return false;
        const picker=window.showSaveFilePicker;
        try{
          window.showSaveFilePicker=async()=>__qbAutomaticFile;
          __qbOpenAutomaticBackup();
          __qbClick('انتخاب فایل برای ذخیره');
          for(let i=0;i<100;i++){const config=await R.readBackup();if(service.state().state==='active'&&!config?.suspended)break;await new Promise(r=>setTimeout(r,20));}
          if(service.state().state!=='active')throw Error(service.state().message);
        }finally{window.showSaveFilePicker=picker;}
        const written=EduQuestionBank.parse(await (await __qbAutomaticFile.getFile()).text());
        window.__qbAutomaticText=await (await __qbAutomaticFile.getFile()).text();
        return written.revision===restored.revision&&JSON.stringify({...written,revision:0})===JSON.stringify({...before,revision:0})
          &&!(await R.readBackup()).suspended;
      })()`),
    );
    for (const width of [320, 390, 768, 1440]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await delay(80);
      await evaluate(`__qbOpenAutomaticBackup()`);
      const backupControls = await evaluate(
        `(()=>{const body=document.getElementById('modalBody'),name=document.querySelector('.qb-file-name'),original=name.textContent;name.textContent='Classyar-QuestionBank ('+'1234567890'.repeat(8)+').json';const fits=body.scrollWidth<=body.clientWidth+1&&name.scrollWidth<=name.clientWidth+1;name.textContent=original;const automatic=[...document.querySelectorAll('.qb-file-actions button')],manual=[...document.querySelectorAll('.qb-backup-manual .backup-action-grid > button')].map(button=>button.getBoundingClientRect());return {fits,automatic:automatic.length,singleRow:automatic.every(b=>Math.abs(b.getBoundingClientRect().top-automatic[0].getBoundingClientRect().top)<1),manualRows:manual.length===3&&manual.every(box=>Math.abs(box.top-manual[0].top)<1&&Math.abs(box.width-manual[0].width)<1),buttons:[...document.querySelectorAll('.qb-file-actions button,.qb-backup-manual button')].map(b=>({label:b.textContent,height:b.getBoundingClientRect().height,width:b.clientWidth,scroll:b.scrollWidth}))};})()`,
      );
      const backupFits =
        backupControls.fits &&
        backupControls.automatic === 3 &&
        backupControls.singleRow &&
        backupControls.manualRows &&
        backupControls.buttons.length === 6 &&
        backupControls.buttons.every(
          (b) =>
            b.height >= (width <= 700 ? 39.9 : 43.9) &&
            b.height <= (width <= 600 ? 54 : 50) &&
            b.scroll <= b.width + 1,
        );
      if (!backupFits)
        console.log(
          "Backup control geometry",
          width,
          JSON.stringify(backupControls),
        );
      check(`backup manual and automatic controls fit ${width}`, backupFits);
      await evaluate(
        `document.querySelector('.qb-backup').scrollIntoView({block:'start'})`,
      );
      await delay(60);
      const backupShot = await cdp("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(
        path.join(out, `backup-${width}.png`),
        Buffer.from(backupShot.data, "base64"),
      );
    }
    // Validate restore preview with a genuinely selected File; no early mutation.
    check(
      "bank restore rejects foreign names and renamed classroom content without changing data",
      await evaluate(`(async()=>{
        const before=JSON.stringify(await EduQuestionBankRepository.read());
        const input=document.querySelector('#backupBankPanel input[type=file]');
        for(const [name,content] of [['Classyar-Classroom.json',JSON.stringify(EduQuestionBank.empty())],['Classyar-QuestionBank(1).json',JSON.stringify({format:'EduManager.FullBackup',version:2})]]){
          const transfer=new DataTransfer();transfer.items.add(new File([content],name,{type:'application/json'}));input.files=transfer.files;input.dispatchEvent(new Event('change'));
          await new Promise(r=>setTimeout(r,80));
          if(document.querySelector('.qb-backup-confirm')||JSON.stringify(await EduQuestionBankRepository.read())!==before)return false;
        }
        return true;
      })()`),
    );
    await evaluate(
      `(async()=>{window.__qbSchoolBeforeBankRestore=JSON.stringify((await EduV24.snapshotInstallation()).stores);})()`,
    );
    check(
      "restore preview and complete replacement",
      await evaluate(
        `(async()=>{const before=await EduQuestionBankRepository.read();const replacement=EduQuestionBank.empty();const input=document.querySelector('#backupBankPanel input[type=file]');const transfer=new DataTransfer();transfer.items.add(new File([JSON.stringify(replacement)],'Classyar-QuestionBank (2).json',{type:'application/json'}));input.files=transfer.files;input.dispatchEvent(new Event('change'));await new Promise(r=>setTimeout(r,80));const unchanged=JSON.stringify(await EduQuestionBankRepository.read())===JSON.stringify(before);const preview=document.querySelector('.qb-backup-confirm')?.textContent.includes('۰ درس');__qbClick('تأیید',document.querySelector('.qb-backup-confirm'));await new Promise(r=>setTimeout(r,80));const after=await EduQuestionBankRepository.read();return unchanged&&preview&&!after.questions.length&&!after.exams.length&&!after.courses.length;})()`,
      ),
    );
    check(
      "bank restore preserves classroom stores",
      await evaluate(
        `(async()=>JSON.stringify((await EduV24.snapshotInstallation()).stores)===window.__qbSchoolBeforeBankRestore)()`,
      ),
    );
    check(
      "restore suspends the file mirror and cancelling replacement preserves its previous bytes",
      await evaluateGesture(`(async()=>{
        const service=EduQuestionBankFileBackup.service;
        const preserved=(await (await __qbAutomaticFile.getFile()).text())===__qbAutomaticText;
        const paused=service.state().state==='paused'&&(await EduQuestionBankRepository.readBackup()).suspended==='restore';
        __qbOpenAutomaticBackup();
        __qbClick('ذخیره اکنون');
        for(let i=0;i<100&&!document.querySelector('.qb-backup-confirm');i++)await new Promise(r=>setTimeout(r,20));
        const confirmation=document.querySelector('.qb-backup-confirm');
        if(!confirmation)throw Error(service.state().message);
        __qbClick('انصراف',confirmation);await new Promise(r=>setTimeout(r,30));
        const cancelled=(await (await __qbAutomaticFile.getFile()).text())===__qbAutomaticText;
        await service.stop();closeModal();
        return preserved&&paused&&cancelled&&!(await EduQuestionBankRepository.readBackup())&&(await (await __qbAutomaticFile.getFile()).text())===__qbAutomaticText;
      })()`),
    );
    check(
      "atomic stale revision rejected across browser windows",
      await evaluateGesture(
        `(async()=>{const stale=await EduQuestionBankRepository.read();const peer=window.open('about:blank','question-bank-peer');if(!peer)throw Error('Peer window blocked');try{const script=peer.document.createElement('script');const loaded=new Promise((resolve,reject)=>{script.onload=resolve;script.onerror=reject;});script.src=new URL('assets/scripts/question-bank.js',location.href).href;peer.document.body.append(script);await loaded;await peer.EduQuestionBankRepository.save({...stale,courses:[{id:'winner',title:'پنجره دیگر',structure:'module'}]},stale.revision);try{await EduQuestionBankRepository.save(stale,stale.revision);return false;}catch(e){const current=await EduQuestionBankRepository.read();return current.courses[0].id==='winner'&&e.message.includes('پنجره');}}finally{peer.close();}})()`,
      ),
    );
    await evaluate(`goSchools()`);
    check(
      "leaving the bank returns to the main school page without a modal",
      await evaluate(
        `!document.querySelector('.qb-page')&&!!document.querySelector('#app .topbar')&&!document.querySelector('dialog:modal')&&!!document.querySelector('.question-bank-entry')`,
      ),
    );
    await reloadReady({ cdp, evaluate, delay });
    check(
      "school backup excludes bank",
      await evaluate(
        "(async()=>!JSON.stringify(await EduV24.snapshotInstallation()).includes('winner'))()",
      ),
    );
    check(
      "school restore preserves bank",
      await evaluate(
        "(async()=>{const bank=JSON.stringify(await EduQuestionBankRepository.read());const backup=await EduV24.snapshotInstallation();EduV24.previewFullBackup(backup);document.getElementById('fullRestoreConfirmed').checked=true;await EduV24.restoreFullBackup();return JSON.stringify(await EduQuestionBankRepository.read())===bank;})()",
      ),
    );
    check(
      "offline cache includes bank",
      await evaluate(
        `(async()=>{const keys=await caches.keys();for(const k of keys){const c=await caches.open(k);if(await c.match(new URL('assets/scripts/question-bank.js',location.href).href))return true;}return false;})()`,
      ),
    );
    check(
      "main-page navigation and Escape preserve an unsaved bank editor",
      await evaluate(`(async()=>{
      const click=(label,scope=document.querySelector('.qb-page'))=>[...scope.querySelectorAll('button')].find(b=>b.textContent===label).click();
      closeModal();await EduQuestionBankUI.open();document.querySelector('.qb-tabs button').click();click('درس جدید');const input=document.querySelector('.qb-page form input');input.value='ذخیره نشده';input.dispatchEvent(new Event('input',{bubbles:true}));goSchools();
      const confirmation=document.querySelector('.qb-confirm');const page=document.querySelector('.qb-page');const shown=confirmation?.parentElement===page&&confirmation.tagName==='SECTION'&&!document.querySelector('dialog:modal')&&page.querySelector('.qb-body').inert;
      confirmation.querySelector('button').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));const preserved=!!document.querySelector('.qb-page form')&&!document.querySelector('.qb-confirm')&&!page.querySelector('.qb-body').inert;
      goSchools();click('تأیید',document.querySelector('.qb-confirm'));return shown&&preserved&&!document.querySelector('.qb-page');
    })()`),
    );
    check(
      "school wipe preserves separate bank",
      await evaluate(`(async()=>{
      const before=JSON.stringify(await EduQuestionBankRepository.read());closeModal();await wipeAllData();
      document.getElementById('wipeText').value='حذف';document.getElementById('wipeBackup').checked=true;await EduV24.confirmWipe();
      return JSON.stringify(await EduQuestionBankRepository.read())===before;
    })()`),
    );
    await cdp("Network.emulateNetworkConditions", {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0,
    });
    await reloadReady({ cdp, evaluate, delay }, { ignoreCache: false });
    check(
      "bank opens after offline reload and school wipe",
      await evaluate(
        `(async()=>{await EduQuestionBankUI.open();const b=await EduQuestionBankRepository.read();return !navigator.onLine&&b.courses[0].id==='winner'&&!!document.querySelector('.qb-page');})()`,
      ),
    );
    fs.writeFileSync(
      path.join(out, "checks.json"),
      JSON.stringify(
        cases.filter((c) => c.name?.startsWith("question bank:")),
        null,
        2,
      ),
    );
    await cdp("Network.emulateNetworkConditions", {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
    await cdp("Page.navigate", {
      url: require("node:url").pathToFileURL(path.join(out, "exam.pdf")).href,
    });
    await delay(1500);
    const pdfShot = await cdp("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(
      path.join(out, "pdf-render.png"),
      Buffer.from(pdfShot.data, "base64"),
    );
    console.log("Question bank artifacts: " + out);
  },
}).catch((e) => {
  console.error(e);
  process.exitCode = 2;
});
