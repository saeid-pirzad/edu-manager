"use strict";

// All fixtures and API shims run in the shared audit's disposable browser
// profile. No user's school, bank, browser profile, or backup file is opened.
const { main } = require("./data-integrity.cjs");

async function installMenuProbe(mode) {
  goSchools();
  globalThis.__qbMenuProbe?.cleanup();
  const methods = ["showPopover", "hidePopover"],
    descriptors = Object.fromEntries(
      methods.map((name) => [
        name,
        Object.getOwnPropertyDescriptor(HTMLElement.prototype, name),
      ]),
    ),
    matches = Element.prototype.matches,
    errors = [],
    calls = { show: 0, hide: 0 },
    onError = (event) => errors.push(event.message || String(event.error)),
    onRejection = (event) => errors.push(String(event.reason));
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  const replace = (name, value) =>
    Object.defineProperty(HTMLElement.prototype, name, {
      configurable: true,
      writable: true,
      value,
    });
  if (["missing", "selector-missing"].includes(mode)) {
    if (mode === "missing") methods.forEach((name) => replace(name, undefined));
    Element.prototype.matches = function (selector) {
      if (selector.includes(":popover-open"))
        throw new DOMException("Unsupported popover selector", "SyntaxError");
      return matches.call(this, selector);
    };
  } else if (mode === "show-throws") {
    replace("showPopover", function () {
      calls.show++;
      throw new DOMException(
        "Popover unavailable in this context",
        "NotSupportedError",
      );
    });
  } else if (mode === "hide-throws") {
    replace("hidePopover", function () {
      calls.hide++;
      throw new DOMException("Popover close failed", "InvalidStateError");
    });
  } else if (mode === "show-noop") {
    replace("showPopover", function () {
      calls.show++;
    });
  } else if (mode === "hide-noop") {
    replace("hidePopover", function () {
      calls.hide++;
    });
  }
  const visible = (node) => {
      if (!node) return false;
      const rect = node.getBoundingClientRect();
      return (
        !node.hidden &&
        getComputedStyle(node).display !== "none" &&
        getComputedStyle(node).visibility !== "hidden" &&
        rect.width > 0 &&
        rect.height > 0
      );
    },
    trigger = (label) =>
      document.querySelector(`.qb-page [aria-label="بیشتر ${label}"]`),
    menu = (label) =>
      document.getElementById(trigger(label)?.getAttribute("aria-controls")),
    items = (label) => [...menu(label).querySelectorAll('[role="menuitem"]')],
    clickByLabel = (label, scope = document.querySelector(".qb-page")) => {
      const button = [...scope.querySelectorAll("button")].find(
        (node) =>
          (
            node.querySelector(".ui-button-label")?.textContent ||
            node.textContent
          ).trim() === label,
      );
      if (!button) throw Error("Missing menu fixture action: " + label);
      button.click();
    };
  globalThis.__qbMenuProbe = {
    mode,
    errors,
    calls,
    trigger,
    menu,
    items,
    visible,
    clickByLabel,
    state(label) {
      const button = trigger(label),
        panel = menu(label),
        enabled = items(label).filter((node) => !node.disabled),
        rect = panel.getBoundingClientRect();
      return {
        expanded: button.getAttribute("aria-expanded"),
        visible: visible(panel),
        focusedItem: enabled.indexOf(document.activeElement),
        focusOnTrigger: document.activeElement === button,
        actionCount: items(label).length,
        enabledCount: enabled.length,
        viewport: {
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom,
          width: innerWidth,
          height: innerHeight,
        },
        errors: errors.slice(),
      };
    },
    async open(course = "menu-chapter", unit = "menu-chapter-unit") {
      goSchools();
      await EduQuestionBankUI.open();
      clickByLabel("بانک سؤال");
      const courseField = document.querySelector(".qb-toolbar select");
      courseField.value = course;
      courseField.dispatchEvent(new Event("change", { bubbles: true }));
      const unitField = document.querySelector(".qb-section-picker select");
      unitField.value = unit;
      unitField.dispatchEvent(new Event("change", { bubbles: true }));
    },
    cleanup() {
      goSchools();
      for (const name of methods) {
        if (descriptors[name])
          Object.defineProperty(HTMLElement.prototype, name, descriptors[name]);
        else delete HTMLElement.prototype[name];
      }
      Element.prototype.matches = matches;
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
      delete globalThis.__qbMenuProbe;
    },
  };
  await globalThis.__qbMenuProbe.open();
  return {
    mode,
    nativeAPI: methods.every(
      (name) => typeof descriptors[name]?.value === "function",
    ),
  };
}

async function runMenuCompatibilityChecks({ evaluate, cdp, cases, delay }) {
  await require("./browser-ready.cjs")({ evaluate, cdp, delay });
  const check = (id, name, result, observed = {}) => {
      const pass = result === true;
      cases.push({ id: "QB_MENU_" + id, name, pass, observed });
      if (!pass) throw Error(name + ": " + JSON.stringify(observed));
    },
    settle = () => delay(80),
    state = (label) =>
      evaluate(`__qbMenuProbe.state(${JSON.stringify(label)})`),
    key = async (value) => {
      const codes = {
        Escape: 27,
        ArrowDown: 40,
        ArrowUp: 38,
        Home: 36,
        End: 35,
      };
      for (const type of ["keyDown", "keyUp"])
        await cdp("Input.dispatchKeyEvent", {
          type,
          key: value,
          code: value,
          windowsVirtualKeyCode: codes[value],
        });
      await settle();
    },
    click = async (expression) => {
      const point = await evaluate(`(async()=>{
        const node=${expression};
        if(!node)throw Error('Missing click target');
        await document.fonts.ready;
        node.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
        // Mounting restores scroll through two rendering frames. Dispatching a
        // pointer before that work completes can open a menu just before the
        // pending scroll correctly dismisses it. Wait for stable geometry and
        // scroll, not a longer wall-clock sleep or a retry of the failed click.
        let previous,stable=0;
        for(let frame=0;frame<120;frame++){
          await new Promise(requestAnimationFrame);
          if(!node.isConnected)throw Error('Click target detached before input');
          const rect=node.getBoundingClientRect(),scroll=[];
          for(let parent=node;parent;parent=parent.parentElement)
            scroll.push([parent.scrollLeft,parent.scrollTop]);
          const geometry=JSON.stringify([
            rect.left,rect.top,rect.width,rect.height,
            scrollX,scrollY,innerWidth,innerHeight,scroll
          ]);
          stable=geometry===previous?stable+1:0;
          previous=geometry;
          if(stable<2)continue;
          const point={x:rect.left+rect.width/2,y:rect.top+rect.height/2};
          if(!rect.width||!rect.height||!node.contains(document.elementFromPoint(point.x,point.y)))
            throw Error('Click target is not visible and unobstructed');
          return point;
        }
        throw Error('Click target geometry and scroll did not stabilize');
      })()`);
      await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
      await cdp("Input.dispatchMouseEvent", {
        type: "mousePressed",
        button: "left",
        clickCount: 1,
        ...point,
      });
      await cdp("Input.dispatchMouseEvent", {
        type: "mouseReleased",
        button: "left",
        clickCount: 1,
        ...point,
      });
      await settle();
    },
    clickTrigger = (label) =>
      click(`__qbMenuProbe.trigger(${JSON.stringify(label)})`);

  await evaluate(`(async()=>{
    closeModal();goSchools();
    const bank=EduQuestionBank.empty();
    bank.courses=[
      {id:'menu-chapter',title:'درس فصلیِ سازگاری منو',structure:'chapter'},
      {id:'menu-module',title:'درس پودمانیِ سازگاری منو',structure:'module'}
    ];
    bank.units=[
      {id:'menu-chapter-unit',courseId:'menu-chapter',title:'فصل آزمایشی'},
      {id:'menu-module-unit',courseId:'menu-module',title:'پودمان آزمایشی'}
    ];
    await EduQuestionBankRepository.save(bank,(await EduQuestionBankRepository.read()).revision);
    globalThis.__qbMenuBaseline={
      bank:JSON.stringify(await EduQuestionBankRepository.read()),
      school:JSON.stringify(db)
    };
  })()`);
  try {
    for (const mode of [
      "native",
      "missing",
      "selector-missing",
      "show-throws",
      "hide-throws",
      "show-noop",
      "hide-noop",
    ]) {
      const api = await evaluate(
        `(${installMenuProbe.toString()})(${JSON.stringify(mode)})`,
      );
      check(
        mode.toUpperCase() + "_API_SETUP",
        `menu compatibility ${mode}: the native reference browser exposes the real API`,
        api.nativeAPI,
        api,
      );
      // Geometry is checked on native and fully unsupported implementations;
      // partial API failures use one mobile viewport to avoid repeating the
      // same responsive paths in every release audit.
      const widths = ["native", "missing"].includes(mode)
        ? [390, 768, 1280]
        : [390];
      for (const width of widths) {
        console.log(`Question-bank menu compatibility: ${mode} ${width}px`);
        await cdp("Emulation.setDeviceMetricsOverride", {
          width,
          height: 900,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await evaluate("__qbMenuProbe.open()");
        await settle();
        for (const label of ["درس", "فصل"]) {
          const prefix = `${mode.toUpperCase().replaceAll("-", "_")}_${width}_${label === "درس" ? "COURSE" : "UNIT"}`,
            name = `menu compatibility ${mode} ${width}px ${label}`;
          let observed = await state(label);
          check(
            prefix + "_INITIAL_CLOSED",
            name +
              ": the menu starts closed and is not exposed as a visible panel",
            !observed.visible &&
              observed.expanded === "false" &&
              observed.actionCount === 3,
            observed,
          );

          await clickTrigger(label);
          observed = await state(label);
          check(
            prefix + "_OPEN",
            name +
              ": a trusted trigger click opens a viewport-contained menu and focuses its first action",
            observed.visible &&
              observed.expanded === "true" &&
              observed.focusedItem === 0 &&
              observed.viewport.left >= 7 &&
              observed.viewport.right <= width - 7 &&
              observed.viewport.top >= 7 &&
              observed.viewport.bottom <= 893,
            observed,
          );
          await clickTrigger(label);
          observed = await state(label);
          check(
            prefix + "_TOGGLE_CLOSED",
            name + ": clicking the same trigger closes the menu",
            !observed.visible && observed.expanded === "false",
            observed,
          );

          await evaluate(
            `__qbMenuProbe.trigger(${JSON.stringify(label)}).focus()`,
          );
          await key("ArrowDown");
          observed = await state(label);
          check(
            prefix + "_KEYBOARD_OPEN",
            name +
              ": ArrowDown opens the menu from its trigger and focuses its first enabled action",
            observed.visible &&
              observed.expanded === "true" &&
              observed.focusedItem === 0,
            observed,
          );
          const focusChecks = [];
          for (const [value, expected] of [
            ["ArrowDown", 1],
            ["End", 2],
            ["ArrowDown", 0],
            ["ArrowUp", 2],
            ["Home", 0],
          ]) {
            await key(value);
            const result = await state(label);
            focusChecks.push({
              key: value,
              expected,
              actual: result.focusedItem,
            });
          }
          check(
            prefix + "_KEYBOARD_NAVIGATION",
            name + ": arrows wrap and Home/End select enabled menu actions",
            focusChecks.every((item) => item.actual === item.expected),
            focusChecks,
          );
          await key("Escape");
          observed = await state(label);
          check(
            prefix + "_ESCAPE",
            name + ": Escape closes the menu and restores focus to its trigger",
            !observed.visible &&
              observed.expanded === "false" &&
              observed.focusOnTrigger,
            observed,
          );

          await clickTrigger(label);
          await click("document.getElementById('qb-title')");
          observed = await state(label);
          check(
            prefix + "_OUTSIDE_POINTER",
            name +
              ": an outside pointer closes the menu without executing an action",
            !observed.visible &&
              observed.expanded === "false" &&
              !observed.focusOnTrigger &&
              !(await evaluate(
                "!!document.querySelector('.qb-page .qb-form,.qb-confirm')",
              )),
            observed,
          );

          await clickTrigger(label);
          await click(`__qbMenuProbe.items(${JSON.stringify(label)})[0]`);
          const addResult = await evaluate(`(()=>{
            const form=document.querySelector('.qb-page .qb-form');
            return {kind:form?.dataset.qbEditor,value:form?.querySelector('input')?.value,
              visibleMenus:[...document.querySelectorAll('.qb-entity-menu')].filter(__qbMenuProbe.visible).length,
              focusInside:!!form?.contains(document.activeElement)};
          })()`);
          check(
            prefix + "_ADD_ACTION",
            name +
              ": add executes the correct action, closes the menu and focuses its blank editor",
            addResult.kind === (label === "درس" ? "course" : "unit") &&
              addResult.value === "" &&
              addResult.visibleMenus === 0 &&
              addResult.focusInside,
            addResult,
          );
          await evaluate("__qbMenuProbe.clickByLabel('بازگشت')");
          await settle();
          await clickTrigger(label);
          await click(`__qbMenuProbe.items(${JSON.stringify(label)})[1]`);
          const editResult = await evaluate(`(()=>{
            const form=document.querySelector('.qb-page .qb-form');
            return {kind:form?.dataset.qbEditor,value:form?.querySelector('input')?.value,
              visibleMenus:[...document.querySelectorAll('.qb-entity-menu')].filter(__qbMenuProbe.visible).length,
              focusInside:!!form?.contains(document.activeElement)};
          })()`);
          check(
            prefix + "_EDIT_ACTION",
            name +
              ": edit executes the correct action, closes the menu and focuses its editor",
            editResult.kind === (label === "درس" ? "course" : "unit") &&
              editResult.value ===
                (label === "درس" ? "درس فصلیِ سازگاری منو" : "فصل آزمایشی") &&
              editResult.visibleMenus === 0 &&
              editResult.focusInside,
            editResult,
          );
          await evaluate("__qbMenuProbe.clickByLabel('بازگشت')");
          await settle();
          await clickTrigger(label);
          await click(`__qbMenuProbe.items(${JSON.stringify(label)})[2]`);
          const deleteResult = await evaluate(`(()=>{
            const confirmation=document.querySelector('.qb-confirm');
            return {confirmation:!!confirmation,text:confirmation?.textContent,
              visibleMenus:[...document.querySelectorAll('.qb-entity-menu')].filter(__qbMenuProbe.visible).length};
          })()`);
          check(
            prefix + "_DELETE_ACTION",
            name +
              ": delete opens only the correct confirmation and closes the menu",
            deleteResult.confirmation &&
              deleteResult.text.includes(
                label === "درس" ? "درس فصلیِ سازگاری منو" : "فصل آزمایشی",
              ) &&
              deleteResult.visibleMenus === 0,
            deleteResult,
          );
          await evaluate(
            "__qbMenuProbe.clickByLabel('انصراف',document.querySelector('.qb-confirm'))",
          );
          await settle();
          const preservation = await evaluate(`(async()=>({
            bank:JSON.stringify(await EduQuestionBankRepository.read())===__qbMenuBaseline.bank,
            school:JSON.stringify(db)===__qbMenuBaseline.school,
            errors:__qbMenuProbe.errors.slice()
          }))()`);
          check(
            prefix + "_DATA_PRESERVED",
            name +
              ": opening, keyboard navigation, editing without saving and cancelled deletion never mutate bank or school data",
            preservation.bank &&
              preservation.school &&
              preservation.errors.length === 0,
            preservation,
          );
        }
        await clickTrigger("درس");
        // The first popup may cover the adjacent trigger at narrow widths.
        // Activate that trigger directly here to test controller exclusivity;
        // each trigger's real pointer behavior is tested independently above.
        await evaluate("__qbMenuProbe.trigger('فصل').click()");
        await settle();
        const exclusivity = await evaluate(`({
          course:__qbMenuProbe.state('درس'),unit:__qbMenuProbe.state('فصل'),
          visibleCount:[...document.querySelectorAll('.qb-entity-menu')].filter(__qbMenuProbe.visible).length
        })`);
        check(
          `${mode.toUpperCase().replaceAll("-", "_")}_${width}_ONE_OPEN_MENU`,
          `menu compatibility ${mode} ${width}px: opening a second entity menu closes the first`,
          !exclusivity.course.visible &&
            exclusivity.course.expanded === "false" &&
            exclusivity.unit.visible &&
            exclusivity.unit.expanded === "true" &&
            exclusivity.visibleCount === 1,
          exclusivity,
        );
        await key("Escape");
      }
      await cdp("Emulation.setDeviceMetricsOverride", {
        width: 390,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await settle();
      await clickTrigger("درس");
      await evaluate(`(()=>{
        const heading=document.getElementById('qb-title');
        heading.tabIndex=-1;heading.focus();
      })()`);
      await settle();
      const focusout = await state("درس");
      check(
        mode.toUpperCase().replaceAll("-", "_") + "_FOCUSOUT_DISMISSAL",
        `menu compatibility ${mode}: moving focus outside closes the menu without moving it back`,
        !focusout.visible &&
          focusout.expanded === "false" &&
          (await evaluate(
            "document.activeElement===document.getElementById('qb-title')",
          )),
        focusout,
      );
      await evaluate(
        "document.getElementById('qb-title').removeAttribute('tabindex')",
      );

      await clickTrigger("درس");
      await cdp("Emulation.setDeviceMetricsOverride", {
        width: 389,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await settle();
      const resized = await state("درس");
      check(
        mode.toUpperCase().replaceAll("-", "_") + "_RESIZE_DISMISSAL",
        `menu compatibility ${mode}: resizing closes a position-sensitive open menu`,
        !resized.visible && resized.expanded === "false",
        resized,
      );
      await cdp("Emulation.setDeviceMetricsOverride", {
        width: 390,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await settle();

      await evaluate(`(()=>{
        const spacer=document.createElement('div');spacer.id='qb-menu-scroll-probe';
        spacer.style.height='1200px';document.body.append(spacer);
      })()`);
      await clickTrigger("درس");
      await evaluate("scrollBy(0,40)");
      await settle();
      const scrolled = await state("درس");
      check(
        mode.toUpperCase().replaceAll("-", "_") + "_SCROLL_DISMISSAL",
        `menu compatibility ${mode}: an actual page scroll closes the floating menu`,
        !scrolled.visible && scrolled.expanded === "false",
        scrolled,
      );
      await evaluate(
        "document.getElementById('qb-menu-scroll-probe').remove();scrollTo(0,0)",
      );
      await settle();

      await evaluate(`(()=>{
        const field=document.querySelector('.qb-toolbar select');
        field.value='';field.dispatchEvent(new Event('change',{bubbles:true}));
        __qbMenuProbe.trigger('درس').focus();
      })()`);
      await key("ArrowUp");
      const disabled = await state("درس");
      await evaluate(
        `__qbMenuProbe.items('درس')[1].click();__qbMenuProbe.items('درس')[2].click()`,
      );
      check(
        mode.toUpperCase().replaceAll("-", "_") + "_DISABLED_ACTIONS",
        `menu compatibility ${mode}: no selected course leaves only add enabled and keyboard navigation skips disabled actions`,
        disabled.visible &&
          disabled.enabledCount === 1 &&
          disabled.focusedItem === 0 &&
          !(await evaluate(
            "!!document.querySelector('.qb-page .qb-form,.qb-confirm')",
          )),
        disabled,
      );
      await key("Escape");
      await evaluate("__qbMenuProbe.open('menu-module','menu-module-unit')");
      await evaluate(`(()=>{
        const spacer=document.createElement('div');spacer.id='qb-menu-layout-probe';
        spacer.style.height='1200px';document.body.append(spacer);
        const before=scrollY,probe=__qbMenuProbe;
        probe.layoutRace={moved:false,readyAtPointer:false,trusted:false};
        probe.trigger('پودمان').addEventListener('pointerdown',event=>{
          probe.layoutRace.readyAtPointer=probe.layoutRace.moved;
          probe.layoutRace.trusted=event.isTrusted;
        },{once:true});
        // Reproduce the deferred mount restoration before a real pointer opens
        // the modular menu. Its scroll must finish before that pointer, rather
        // than dismissing the menu after input has already been dispatched.
        requestAnimationFrame(()=>requestAnimationFrame(()=>{
          scrollBy({top:16,left:0,behavior:'instant'});
          probe.layoutRace.moved=scrollY>before;
        }));
      })()`);
      await clickTrigger("پودمان");
      const modular = await state("پودمان");
      const layoutRace = await evaluate("__qbMenuProbe.layoutRace");
      check(
        mode.toUpperCase().replaceAll("-", "_") + "_POINTER_LAYOUT_READY",
        `menu compatibility ${mode}: the trusted pointer waits for deferred layout scroll before opening the menu`,
        layoutRace.moved && layoutRace.readyAtPointer && layoutRace.trusted,
        layoutRace,
      );
      check(
        mode.toUpperCase().replaceAll("-", "_") + "_MODULAR_MENU",
        `menu compatibility ${mode}: modular courses use the same accessible three-action menu`,
        modular.visible &&
          modular.expanded === "true" &&
          modular.actionCount === 3 &&
          modular.enabledCount === 3,
        modular,
      );
      await key("Escape");
      await evaluate(
        "document.getElementById('qb-menu-layout-probe').remove();scrollTo({top:0,left:0,behavior:'instant'})",
      );
      await settle();
      await evaluate("__qbMenuProbe.trigger('پودمان').focus()");
      await key("ArrowUp");
      const lastItem = await state("پودمان");
      check(
        mode.toUpperCase().replaceAll("-", "_") + "_ARROW_UP_OPENS_LAST",
        `menu compatibility ${mode}: ArrowUp on a closed trigger opens at the last enabled action`,
        lastItem.visible && lastItem.focusedItem === 2,
        lastItem,
      );
      await evaluate(
        `goSchools();document.querySelector('#app button')?.focus()`,
      );
      await settle();
      const focusedAfterDetach = await evaluate(
        "document.activeElement?.outerHTML",
      );
      await key("Escape");
      const detached = await evaluate(`({
        noMenu:!document.querySelector('.qb-entity-menu'),
        focus:document.activeElement?.outerHTML,
        errors:__qbMenuProbe.errors.slice()
      })`);
      check(
        mode.toUpperCase().replaceAll("-", "_") + "_DETACHED_CLEANUP",
        `menu compatibility ${mode}: detaching an open menu leaves no active panel, error or stale Escape focus handler`,
        detached.noMenu &&
          detached.errors.length === 0 &&
          detached.focus === focusedAfterDetach,
        detached,
      );
      const shim = await evaluate(
        `(async()=>({calls:__qbMenuProbe.calls,errors:__qbMenuProbe.errors,
          bank:JSON.stringify(await EduQuestionBankRepository.read())===__qbMenuBaseline.bank,
          school:JSON.stringify(db)===__qbMenuBaseline.school
        }))()`,
      );
      check(
        mode.toUpperCase().replaceAll("-", "_") + "_SHIM_COVERAGE",
        `menu compatibility ${mode}: failure shims are reached without leaking browser errors`,
        shim.errors.length === 0 &&
          shim.bank &&
          shim.school &&
          (!["show-throws", "show-noop"].includes(mode) ||
            shim.calls.show > 0) &&
          (!["hide-throws", "hide-noop"].includes(mode) || shim.calls.hide > 0),
        shim,
      );
      await evaluate("__qbMenuProbe.cleanup()");
      // Let the browser dispatch any final native toggle before installing the
      // next emulated API surface; actual browser capabilities do not change
      // while a native event is queued.
      await settle();
    }
  } finally {
    await evaluate(
      "globalThis.__qbMenuProbe?.cleanup();document.getElementById('qb-menu-scroll-probe')?.remove();document.getElementById('qb-menu-layout-probe')?.remove();delete globalThis.__qbMenuBaseline",
    );
  }
}

module.exports = runMenuCompatibilityChecks;
if (require.main === module)
  main({
    stage: "question-bank-menu-compatibility",
    runExtra: runMenuCompatibilityChecks,
  }).catch((error) => {
    console.error(error.stack || String(error));
    process.exitCode = 2;
  });
