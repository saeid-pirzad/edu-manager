"use strict";

// Real application CSS in an isolated Edge profile; synthetic data only.
// --baseline records the old release for comparison, not theme acceptance.
// --dark reuses the viewport and contrast checks with the dark palette selected.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { main } = require("./data-integrity.cjs");

// Inspect the settled native cascade, not an arbitrary intermediate transition
// frame. This observes animations without finishing/cancelling or restyling them.
// Infinite decorative animations cannot settle and do not delay the audit.
async function settleThemePaint({ timeoutMs = 2000, target = document } = {}) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0)
    throw Error("Theme paint timeout must be a positive finite duration");
  if (!target || typeof target.getAnimations !== "function")
    throw Error("Theme paint target must support native animation inspection");
  let timer,
    expired = false,
    phase = "frames",
    waiting = [];
  const describeAnimation = (animation) => {
    const element = animation.effect?.target,
      style =
        element && typeof getComputedStyle === "function"
          ? getComputedStyle(element)
          : null;
    return {
      state: animation.playState,
      pending: animation.pending,
      currentTime: animation.currentTime,
      startTime: animation.startTime,
      property: animation.transitionProperty,
      name: animation.animationName,
      timing: animation.effect?.getComputedTiming?.(),
      target: element
        ? {
            tag: element.tagName,
            id: element.id,
            classes: String(element.className).slice(0, 180),
            connected: element.isConnected,
            boxes: element.getClientRects?.().length,
            closedDetails: !!element.closest?.("details:not([open])"),
            display: style?.display,
            visibility: style?.visibility,
          }
        : null,
    };
  };
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      expired = true;
      const observed = {
        phase,
        visibility: document.visibilityState,
        waiting: waiting.slice(0, 12).map(describeAnimation),
        current: target
          .getAnimations({ subtree: true })
          .slice(0, 12)
          .map(describeAnimation),
      };
      reject(
        Error(
          "Theme paint did not settle within " +
            timeoutMs +
            "ms: " +
            JSON.stringify(observed),
        ),
      );
    }, timeoutMs);
  });
  const settle = async () => {
    let waitedAnimations = 0,
      batches = 0,
      rejected = false,
      animationError;
    const observed = new WeakSet();
    for (;;) {
      // Include delayed modal setup/MutationObserver/rAF work and paint once
      // more after every completed/cancelled group of finite transitions.
      phase = "frames";
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      if (expired) return;
      if (rejected) throw animationError;
      const finite = target
        .getAnimations({ subtree: true })
        .filter((animation) => {
          if (["finished", "idle"].includes(animation.playState)) return false;
          const timing = animation.effect?.getComputedTiming?.();
          return Number.isFinite(timing?.endTime);
        });
      if (!finite.length) return { waitedAnimations, batches };
      waiting = finite;
      phase = "animations";
      const fresh = finite.filter((animation) => !observed.has(animation));
      waitedAnimations += fresh.length;
      if (fresh.length) batches++;
      for (const animation of fresh) {
        observed.add(animation);
        // Chromium can report a closed-details transition as finished and
        // remove it from getAnimations() without resolving its captured finished
        // promise. Reinspect the live cascade on frames instead of blocking on
        // that stale promise. Still propagate genuine native promise failures.
        void animation.finished.catch((error) => {
          if (error?.name !== "AbortError") {
            rejected = true;
            animationError = error;
          }
        });
      }
      await Promise.resolve();
    }
  };
  try {
    return await Promise.race([settle(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function prepareThemeFixture() {
  closeModal();
  await EduV24.test.settle();
  const snapshot = await EduV24.snapshotInstallation();
  let first = 1431;
  while (
    snapshot.stores.catalog.some(
      (item) => item.year === `${first}-${first + 1}`,
    )
  )
    first++;
  const year = `${first}-${first + 1}`;
  await EduV24.openAcademicYear();
  document.getElementById("academicYearValue").value = year;
  document.getElementById("academicYearCopy").checked = false;
  document.getElementById("academicYearCreate").requestSubmit();
  for (let i = 0; i < 200; i++) {
    if (
      EduV24.getReportContext().year === year &&
      EduV24.getReportContext().ready
    )
      break;
    await new Promise((r) => setTimeout(r, 25));
  }
  const date = jalaliToGregorian(first, 7, 12)
    .map((part, index) => (index ? String(part).padStart(2, "0") : part))
    .join("-");
  const students = [
    "آرمان آزمایشی",
    "بهار آزمایشی",
    "پارسا آزمایشی",
    "ترانه آزمایشی",
    "دانیال آزمایشی",
  ].map((name, index) => ({
    id: `theme_student_${index}`,
    name,
    code: `00${index + 1}`,
  }));
  const lesson = {
    id: "theme_lesson",
    name: "کارگاه طراحی و تصویرسازی",
    teacher: "دبیر آزمایشی",
    gradeMode: "kardanesh",
    gradingPolicy: {
      ...EduPolicy.defaults("dual", year),
      code: "THEME-SYNTHETIC-01",
      confirmed: true,
    },
    poudmans: [],
    assessmentScores: Object.fromEntries(
      ["assessment-1", "assessment-2", "assessment-3", "assessment-4"].map(
        (slot) => [
          slot,
          {
            theme_student_0: { practical: 18, theory: 16 },
            theme_student_1: { practical: 0, theory: 12 },
          },
        ],
      ),
    ),
  };
  const modular = {
    id: "theme_modular",
    name: "راه‌اندازی شبکه‌های رایانه‌ای",
    teacher: "دبیر آزمایشی",
    gradeMode: "standard",
    gradingPolicy: {
      ...EduPolicy.defaults("modular", year),
      code: "THEME-MODULAR-01",
      confirmed: true,
    },
    kardaneshScores: {},
    poudmans: [0, 1, 2].map((index) => ({
      id: `theme_module_${index}`,
      name: `پودمان آزمایشی ${index + 1}`,
      podScores:
        index === 1
          ? {}
          : {
              theme_student_0: { m: 3, c: 3 },
              theme_student_1: { m: 0, c: 1 },
            },
      units: [
        { id: `theme_unit_${index}`, name: "واحد آموزشی", unitScores: {} },
      ],
    })),
  };
  const base = defaultDB();
  base.settings = {
    ...db.settings,
    academicYear: year,
    password: "",
    weekStartDate: date,
  };
  base.schools = [
    {
      id: "theme_school",
      name: "هنرستان آزمایشی رنگ و طراحی",
      classes: [
        {
          id: "theme_class",
          name: "یازدهم تصویرسازی",
          students,
          archivedStudents: [],
          lessons: [lesson, modular],
        },
      ],
    },
  ];
  base.sessions = [
    {
      id: "theme_session",
      schoolId: "theme_school",
      classId: "theme_class",
      lessonId: lesson.id,
      date,
      period: 0,
      poudmanId: null,
      unitId: null,
      roster: structuredClone(students),
      attendance: {
        theme_student_0: "present",
        theme_student_1: "absent",
        theme_student_2: "late:10",
        theme_student_3: "leave",
      },
      scores: [
        {
          studentId: "theme_student_0",
          type: "activity",
          value: 1,
          note: "تمرین آزمایشی کلاس",
        },
      ],
    },
  ];
  const day = (new Date(date + "T00:00:00Z").getUTCDay() + 1) % 7;
  base.activeDays = [day];
  base.masterSchedule = {
    [`${day}-0-all`]: {
      schoolId: "theme_school",
      classId: "theme_class",
      lessonId: lesson.id,
    },
  };
  db = EduV24.normalizeDB(base);
  await saveDB({ action: "Synthetic theme acceptance fixture" });
  await EduV24.test.settle();
  globalThis.__themeFixture = { date, year };
  goSchools();
  document.getElementById("pwaWelcomeLater")?.click();
  return { date, year };
}

// Chromium can retain layout boxes and unresolved transition styles for content
// inside a closed details element. Its first direct summary remains visible;
// everything else must be opened through the real disclosure before sampling.
// Self-contained because the native runner serializes this helper into the page.
function isVisibleThemeElement(element) {
  if (
    !element ||
    !element.isConnected ||
    element.getClientRects().length === 0 ||
    element.closest('[hidden],[aria-hidden="true"],svg,script,style') ||
    getComputedStyle(element).visibility === "hidden" ||
    element.closest(":disabled")
  )
    return false;
  for (let current = element; current; current = current.parentElement) {
    if (current.tagName !== "DETAILS" || current.open) continue;
    const summary = [...current.children].find(
      (child) => child.tagName === "SUMMARY",
    );
    if (!summary?.contains(element)) return false;
  }
  return true;
}

// Composite translucent solid backgrounds rather than assuming every control
// sits on white. Unsupported background images are reported, never accepted as
// contrast evidence. Actual text nodes avoid counting hidden decorative icons.
function inspectTheme(isVisibleThemeElement) {
  const parse = (value) => {
    // Chromium serializes color-mix() results as color(srgb ...), including
    // the shared production hover colors. Preserve their fractional channels.
    const srgb = value.match(/^color\(srgb\s+([^)]+)\)$/);
    if (srgb) {
      const parts = srgb[1]
        .split(/[\s/]+/)
        .filter(Boolean)
        .map(Number);
      return parts.length >= 3 && parts.every(Number.isFinite)
        ? [...parts.slice(0, 3).map((channel) => channel * 255), parts[3] ?? 1]
        : null;
    }
    const match = value.match(/^rgba?\(([^)]+)\)$/);
    if (!match) return null;
    const parts = match[1]
      .split(/[\s,/]+/)
      .filter(Boolean)
      .map(Number);
    return parts.length >= 3 ? [...parts.slice(0, 3), parts[3] ?? 1] : null;
  };
  const blend = (front, back) =>
    front
      .slice(0, 3)
      .map(
        (channel, index) => channel * front[3] + back[index] * (1 - front[3]),
      );
  const luminance = (color) =>
    color
      .slice(0, 3)
      .map((channel) => channel / 255)
      .map((channel) =>
        channel <= 0.04045
          ? channel / 12.92
          : ((channel + 0.055) / 1.055) ** 2.4,
      )
      .reduce(
        (sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index],
        0,
      );
  const contrast = (a, b) => {
    const x = luminance(a),
      y = luminance(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };
  const background = (element) => {
    const chain = [];
    for (let current = element; current; current = current.parentElement)
      chain.unshift(current);
    let color = [255, 255, 255],
      unknown = false;
    for (const item of chain) {
      const style = getComputedStyle(item);
      const next = parse(style.backgroundColor);
      if (!next) return null;
      color = blend(next, color);
      if (next[3] === 1) unknown = false;
      if (style.backgroundImage !== "none") unknown = true;
    }
    return unknown ? null : color;
  };
  const visible = isVisibleThemeElement;
  const describe = (element) =>
    element.tagName.toLowerCase() +
    (element.id ? `#${element.id}` : "") +
    (element.classList.length
      ? "." + [...element.classList].slice(0, 3).join(".")
      : "");
  const modal =
    document.querySelector("dialog:modal") ||
    document.querySelector("#modal:not(.hidden)");
  const scope = modal || document.body;
  const failed = [],
    unsupported = [],
    sampled = [];
  const inspectText = (element, text, style = getComputedStyle(element)) => {
    const bg = background(element),
      fg = parse(style.color);
    if (!bg || !fg) {
      unsupported.push({ element: describe(element), text: text.slice(0, 55) });
      return;
    }
    const size = parseFloat(style.fontSize),
      weight = parseInt(style.fontWeight, 10) || 400;
    const minimum = size >= 24 || (size >= 18.66 && weight >= 700) ? 3 : 4.5;
    const ratio = contrast(blend(fg, bg), bg);
    const item = {
      element: describe(element),
      text: text.slice(0, 70),
      ratio: Number(ratio.toFixed(3)),
      minimum,
      foreground: style.color,
      background: bg.map((value) => Math.round(value)),
    };
    sampled.push(item);
    if (ratio + 0.005 < minimum) failed.push(item);
  };
  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node.parentElement,
      text = node.textContent.trim();
    if (text && element && visible(element)) inspectText(element, text);
  }
  const fields = [
    ...scope.querySelectorAll(
      'input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),select,textarea',
    ),
  ]
    .filter(visible)
    .map((element) => {
      if (element.value) inspectText(element, element.value);
      else if (element.placeholder)
        inspectText(
          element,
          element.placeholder,
          getComputedStyle(element, "::placeholder"),
        );
      const style = getComputedStyle(element),
        outer = background(element.parentElement),
        border = parse(style.borderTopColor);
      const ratio =
        outer && border ? contrast(blend(border, outer), outer) : null;
      return {
        element: describe(element),
        ratio: ratio === null ? null : Number(ratio.toFixed(3)),
        color: style.borderTopColor,
        width: style.borderTopWidth,
        corners: [
          style.borderTopLeftRadius,
          style.borderTopRightRadius,
          style.borderBottomLeftRadius,
          style.borderBottomRightRadius,
        ],
      };
    });
  const tokens = Object.fromEntries(
    [
      "brand",
      "primary",
      "primary-hover",
      "primary-soft",
      "primary-line",
      "accent",
      "accent-soft",
      "heading-surface",
      "highlight",
      "secondary",
      "secondary-hover",
      "secondary-soft",
      "secondary-line",
      "canvas",
      "surface",
      "surface-subtle",
      "surface-muted",
      "ink",
      "muted",
      "line",
      "field",
      "focus",
    ].map((name) => [
      name,
      getComputedStyle(document.documentElement)
        .getPropertyValue(`--theme-${name}`)
        .trim(),
    ]),
  );
  const automatic = scope.querySelector(".backup-automatic"),
    choose = automatic?.querySelector(
      '[data-workspace-action="single-file-choose"]',
    );
  return {
    viewport: innerWidth,
    content: document.documentElement.scrollWidth,
    sampled: sampled.length,
    samples: sampled,
    failed,
    unsupported,
    fields,
    tokens,
    backupAutomatic: {
      exists: !!automatic,
      open: !!automatic?.open,
      filePickerAvailable: typeof window.showSaveFilePicker === "function",
      chooseExists: !!choose,
      chooseVisible: !!choose && visible(choose),
    },
  };
}

async function auditHomeProductIntro({ cdp, evaluate, cases, directory }) {
  const widths = [320, 360, 390, 430, 600, 700, 701, 768, 1024, 1025, 1440];
  for (const width of widths) {
    await cdp("Emulation.setDeviceMetricsOverride", {
      width,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: width <= 600,
    });
    await evaluate("goSchools();window.scrollTo(0,0)");
    await evaluate("(" + settleThemePaint.toString() + ")()");
    const observed = await evaluate(`(()=>{
      const welcome=document.querySelector('#app .schools-welcome'),copy=welcome.querySelector('.schools-welcome-copy'),paragraph=copy.querySelector('.schools-product-intro'),title=copy.querySelector('h2'),icon=welcome.querySelector('.schools-welcome-icon'),rect=paragraph.getBoundingClientRect(),banner=welcome.getBoundingClientRect(),fontSize=parseFloat(getComputedStyle(paragraph).fontSize);
      const mobile=innerWidth<=700,coarse=matchMedia('(pointer: coarse)').matches,tablet=innerWidth>700&&(innerWidth<=1024||(innerWidth<=1280&&coarse));
      const fullIntro=paragraph.querySelector('.schools-product-intro-full'),shortIntro=paragraph.querySelector('.schools-product-intro-short'),visibleIntro=mobile?shortIntro:fullIntro,hiddenIntro=mobile?fullIntro:shortIntro,expectedCopy=mobile?'کلاس، آزمون و گزارش؛ حتی آفلاین.':'کلاس‌یار؛ مدیریت کلاس، طراحی آزمون و گزارش‌های دقیق، حتی آفلاین.';
      const expectedFont=mobile?11:tablet?Math.min(13,Math.max(12,innerWidth*0.017)):Math.min(16,Math.max(12,10+innerWidth*0.004));
      const singleLine=element=>{const range=document.createRange();range.selectNodeContents(element);return new Set([...range.getClientRects()].filter(box=>box.width>0&&box.height>0).map(box=>Math.round(box.top*2)/2)).size===1};
      return {viewport:innerWidth,coarse,tablet,fontSize,expectedFont,geometry:{textWidth:[paragraph.scrollWidth,paragraph.clientWidth],textHeight:[paragraph.scrollHeight,paragraph.clientHeight],copyWidth:[copy.scrollWidth,copy.clientWidth],documentWidth:document.documentElement.scrollWidth},checks:{responsiveAbout:(()=>{const button=welcome.querySelector('.schools-about'),style=getComputedStyle(button),aboutIcon=button.querySelector('svg'),box=button.getBoundingClientRect(),expectedFont=mobile?11:tablet?12:13,expectedIcon=mobile?14:tablet?16:18,expectedPadding=mobile?10:tablet?12:16;return button.textContent==='درباره و ارتباط'&&parseFloat(style.fontSize)===expectedFont&&parseFloat(style.paddingInlineStart)===expectedPadding&&parseFloat(getComputedStyle(aboutIcon).width)===expectedIcon&&box.height>=44&&box.height<=46&&box.width<180&&box.left>=banner.left&&box.right<=banner.right&&button.scrollWidth<=button.clientWidth+1&&style.whiteSpace==='nowrap'})(),copy:paragraph.tagName==='P'&&paragraph.innerText===expectedCopy&&visibleIntro?.textContent===expectedCopy&&visibleIntro.getClientRects().length>0&&hiddenIntro?.getClientRects().length===0,title:title.textContent==='تمرکز بر تدریس'&&parseFloat(getComputedStyle(title).fontSize)===(mobile?20:tablet?24:30),responsiveIcon:parseFloat(getComputedStyle(icon).width)===(mobile?40:tablet?52:68)&&parseFloat(getComputedStyle(icon.querySelector('svg')).width)===(mobile?22:tablet?26:34),fluidFont:Math.abs(fontSize-expectedFont)<=0.02,besideIcon:getComputedStyle(copy).display==='grid'&&Math.abs(rect.right-title.getBoundingClientRect().right)<=1&&rect.right<=icon.getBoundingClientRect().left,singleLineTitle:singleLine(title),singleLineIntro:singleLine(visibleIntro),mobileSingleLine:!mobile||(getComputedStyle(paragraph).whiteSpace==='nowrap'&&rect.height<=parseFloat(getComputedStyle(paragraph).lineHeight)+1),layout:rect.top>=title.getBoundingClientRect().bottom+(mobile?3:tablet?4:9)&&rect.left>=banner.left&&rect.right<=banner.right&&rect.bottom<=banner.bottom,noOverflow:paragraph.scrollWidth<=paragraph.clientWidth+1&&paragraph.scrollHeight<=paragraph.clientHeight+1&&copy.scrollWidth<=copy.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1,backupLabels:[...welcome.querySelectorAll('.welcome-storage-indicator')].map(node=>node.textContent).join('|')==='پشتیبان اطلاعات مدرسه|پشتیبان بانک سؤال و آزمون‌ها'}};
    })()`);
    cases.push({
      name:
        "Home product introduction uses exact copy and responsive typography at " +
        width,
      pass: Object.values(observed.checks).every(Boolean),
      observed,
    });
    const shot = await cdp("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(
      path.join(directory, "home-intro-" + width + ".png"),
      Buffer.from(shot.data, "base64"),
    );
  }
  cases.push({
    name: "Home introduction screenshots recorded",
    pass: true,
    observed: { directory, screenshots: widths.length },
  });
  console.log("Home introduction screenshots: " + directory);
}

async function auditWelcomeStorageStatus({
  cdp,
  evaluate,
  cases,
  directory,
  delay,
}) {
  const add = (name, observed) =>
    cases.push({
      name,
      pass: Object.values(observed).every((value) => value === true),
      observed,
    });
  let screenshots = 0;
  const fixture = await evaluate("__themeFixture");
  const nativeClick = async (selector) => {
    const point = await evaluate(
      `(()=>{const button=document.querySelector(${JSON.stringify(selector)});if(!button||button.disabled)throw Error('Unavailable native control: '+${JSON.stringify(selector)});const rect=button.getBoundingClientRect();return {x:rect.left+rect.width/2,y:rect.top+rect.height/2}})()`,
    );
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
  };
  await evaluate(`(async()=>{
    const service=EduQuestionBankFileBackup.service,methods=['state','subscribe','init','supported','choose','saveNow'];
    const original={picker:window.showSaveFilePicker,confirm:window.confirm,methods:Object.fromEntries(methods.map(key=>[key,service[key]]))};
    const callbacks=new Set(),school=JSON.stringify(db),bank=JSON.stringify(await EduQuestionBankRepository.read()),config=JSON.stringify(await EduQuestionBankRepository.readBackup());
    const audit={original,service,callbacks,school,bank,config,supported:true,fileActions:0,permissionCalls:0,activation:[],operations:[],savedAt:'2026-12-06T08:30:00.000Z',size:131072,names:{school:'MySchool-1405-09-15-'+('نام-بلند-'.repeat(12))+'.json',bank:'Classyar-QuestionBank-'+('نام-بلند-'.repeat(12))+'.json'}};
    service.state=()=>audit.bankState;service.subscribe=fn=>{callbacks.add(fn);fn(audit.bankState);return()=>callbacks.delete(fn)};service.init=async()=>{};service.supported=()=>audit.supported;
    service.choose=async()=>{audit.fileActions++;return false};
    service.saveNow=(_approval,{isCurrent=()=>true}={})=>{audit.permissionCalls++;audit.activation.push(navigator.userActivation.isActive);return new Promise(resolve=>{const operation={isCurrent,finish:()=>{const current=isCurrent();operation.currentAtFinish=current;if(current)audit.set('active');resolve(current)}};audit.operations.push(operation);audit.finishPermission=operation.finish})};
    audit.set=(state,overrides={})=>{
      const options={connected:!['inactive','unsupported'].includes(state),savedAt:audit.savedAt,size:audit.size,...overrides};
      audit.supported=state!=='unsupported';window.showSaveFilePicker=audit.supported?async()=>{audit.fileActions++;throw Error('Status navigation must not choose a file')}:undefined;
      audit.bankState={state,connected:options.connected,name:options.connected?audit.names.bank:'',savedAt:options.savedAt,size:options.size,message:options.message||state};
      for(const callback of callbacks)callback(audit.bankState);dispatchEvent(new Event('edu-question-bank-file-status'));
    };
    globalThis.__themeStorageAudit=audit;audit.set('active');goSchools();
  })()`);
  try {
    await cdp("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "no-preference" }],
    });
    for (const width of [320, 390, 768, 1024, 1440]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: width <= 600,
      });
      await evaluate(
        "__themeStorageAudit.set('active');goSchools();window.scrollTo(0,0)",
      );
      await evaluate("(" + settleThemePaint.toString() + ")()");
      add(
        "Storage indicators stay vertically stacked inside the welcome banner without separate boxes at " +
          width,
        await evaluate(`(()=>{
          const strip=document.getElementById('welcomeFileSummary'),welcome=document.querySelector('.schools-welcome'),context=welcome.querySelector('.schools-period-context'),year=context.querySelector(':scope > span'),items=[...strip.querySelectorAll('.welcome-storage-indicator')],rect=element=>element.getBoundingClientRect(),style=element=>getComputedStyle(element),boxes=items.map(rect),outer=rect(strip),banner=rect(welcome),sides=['Top','Right','Bottom','Left'];
          const plain=element=>{const cs=style(element);return cs.backgroundColor==='rgba(0, 0, 0, 0)'&&cs.backgroundImage==='none'&&cs.boxShadow==='none'&&sides.every(side=>parseFloat(cs['border'+side+'Width'])===0)};
          return {inside:strip.parentElement===context&&welcome.contains(strip)&&strip.tagName==='DIV'&&strip.classList.contains('no-print'),
            layout:boxes.length===2&&boxes[1].top>=boxes[0].bottom-1&&boxes[1].top<=boxes[0].bottom+1&&Math.abs(boxes[0].right-boxes[1].right)<1&&outer.height<=50,
            alignment:outer.top>=rect(year).bottom-1&&outer.left>=banner.left&&outer.right<=banner.right&&outer.bottom<=banner.bottom&&outer.top>banner.top+banner.height/2,
            noBoxes:plain(strip)&&items.every(plain)&&!strip.querySelector('.welcome-storage-strip,.welcome-storage-item,.welcome-storage-permission,.welcome-storage-arrow,.control-icon'),
            bullets:items.every(item=>{const cs=getComputedStyle(item,'::before');return cs.content==='""'&&cs.width==='10px'&&cs.height==='10px'&&cs.borderRadius==='50%'&&cs.backgroundColor!==style(item).color}),
            controls:items.every((item,index)=>{const scope=['school','bank'][index],label=['پشتیبان اطلاعات مدرسه','پشتیبان بانک سؤال و آزمون‌ها'][index];return item.tagName==='BUTTON'&&item.type==='button'&&item.parentElement===strip&&item.dataset.scope===scope&&item.dataset.workspaceAction==='backups'&&item.dataset.backupScope===scope&&item.textContent===label&&!item.disabled&&!item.querySelector('button')&&rect(item).height>=24&&rect(item).height<=28&&rect(item).width>=24&&!!item.title&&item.getAttribute('aria-label').includes(item.title)}),
            noLegacyNotices:!document.querySelector('#singleFileBadge,#questionBankFileBadge,#welcomeFileErrors,.welcome-storage-errors'),
            compact:items.every(item=>!Object.values(__themeStorageAudit.names).some(name=>item.textContent.includes(name)||item.getAttribute('aria-label').includes(name)))&&!strip.querySelector('time,.welcome-storage-size'),
            noOverflow:[strip,...items].every(item=>item.scrollWidth<=item.clientWidth+1)&&document.documentElement.scrollWidth<=innerWidth+1};
        })()`),
      );
      const shot = await cdp("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(
        path.join(directory, "storage-strip-" + width + ".png"),
        Buffer.from(shot.data, "base64"),
      );
      screenshots++;
      for (const scope of ["school", "bank"]) {
        await evaluate(`(async()=>{
          goSchools();document.querySelector('#welcomeFileSummary .welcome-storage-indicator[data-scope="${scope}"]').click();
          for(let attempt=0;attempt<100&&!document.querySelector('#backupHub [data-backup-tab="${scope}"][aria-selected="true"]');attempt++)await new Promise(resolve=>setTimeout(resolve,10));
          for(let attempt=0;attempt<100&&!document.querySelector('#backup${scope === "school" ? "School" : "Bank"}Panel .backup-file-details');attempt++)await new Promise(resolve=>setTimeout(resolve,10));
        })()`);
        add(
          "Storage indicator opens the exact " +
            scope +
            " backup with complete metadata at " +
            width,
          await evaluate(`(()=>{
            const scope=${JSON.stringify(scope)},panel=document.getElementById(scope==='school'?'backupSchoolPanel':'backupBankPanel'),details=panel?.querySelector('.backup-file-details'),file=details?.querySelector('.schools-file-name'),time=details?.querySelector('time'),size=details?.querySelector('.backup-file-size'),audit=__themeStorageAudit;
            return {navigation:state.view==='backups'&&state.backupTab===scope&&!panel.hidden&&!panel.inert&&document.querySelector('#backupHub [data-backup-tab="'+scope+'"]').getAttribute('aria-selected')==='true',
              filename:scope==='bank'?file?.textContent===audit.names.bank&&file.title===audit.names.bank&&file.dir==='auto':!file,time:scope==='bank'?time?.dateTime===audit.savedAt:!time,
              size:scope==='bank'?size?.dataset.sizeBytes===String(audit.size)&&!!size.textContent.trim():!!size&&!size.hasAttribute('data-size-bytes')&&size.textContent==='—',honestLocation:!!details&&details.textContent.includes('مسیر')&&(scope==='bank'?details.textContent.includes('مرورگر'):details.querySelector('.backup-file-location-row dd')?.textContent==='فایل انتخاب نشده')&&!/fakepath|[A-Z]:[\\\\/]/i.test(details.textContent),
              noOverflow:!!details&&[details,panel,document.getElementById('backupHub')].every(item=>item.scrollWidth<=item.clientWidth+1)&&document.documentElement.scrollWidth<=innerWidth+1};
          })()`),
        );
        if (width === 390) {
          const detailsShot = await cdp("Page.captureScreenshot", {
            format: "png",
          });
          fs.writeFileSync(
            path.join(directory, "storage-details-" + scope + "-390.png"),
            Buffer.from(detailsShot.data, "base64"),
          );
          screenshots++;
        }
      }
    }
    add(
      "Only a verified save has a green animated dot while every label remains neutral and truthful",
      await evaluate(`(()=>{
        goSchools();const audit=__themeStorageAudit,context=document.createElement('canvas').getContext('2d'),normalize=color=>{context.fillStyle=color.trim();return context.fillStyle};
        const scenarios=[['inactive',{},'inactive'],['active',{},'active'],['busy',{},'busy'],['permission',{},'permission'],['paused',{},'paused'],['error',{},'error'],['unsupported',{},'unsupported'],['active',{savedAt:'invalid'},'paused'],['active',{connected:false},'inactive']];
        const indicator=scope=>document.querySelector('#welcomeFileSummary .welcome-storage-indicator[data-scope="'+scope+'"]');
        const results=scenarios.map(([state,options,expected])=>{audit.set(state,options);const item=indicator('bank'),school=indicator('school');return item.dataset.state===expected&&item.dataset.active===String(expected==='active')&&school.dataset.state===(state==='unsupported'?'unsupported':'inactive')&&school.dataset.active==='false'&&[item,school].every(button=>{const cs=getComputedStyle(button),dot=getComputedStyle(button,'::before'),active=button.dataset.active==='true',token=cs.getPropertyValue(active?'--status-success':'--status-danger');return normalize(cs.color)===normalize(cs.getPropertyValue('--theme-ink'))&&normalize(dot.backgroundColor)===normalize(token)&&(dot.animationName!=='none')===active&&(!active||(dot.animationIterationCount==='infinite'&&parseFloat(dot.animationDuration)>=1))&&!!button.title&&button.getAttribute('aria-label').includes(button.title)})});
        audit.set('active');indicator('bank').focus();audit.set('busy');const focus=document.activeElement===indicator('bank');
        audit.set('active',{size:undefined});return {states:results.every(Boolean),focusPreserved:focus,noAutomaticPermission:audit.permissionCalls===0,noOldCards:!document.querySelector('#singleFileBadge,#questionBankFileBadge,#welcomeFileErrors,.welcome-storage-item,.welcome-storage-strip')};
      })()`),
    );
    await cdp("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    });
    await evaluate("__themeStorageAudit.set('active');goSchools()");
    await evaluate("(" + settleThemePaint.toString() + ")()");
    add(
      "Reduced-motion preference disables the storage pulse without losing truthful status colors",
      await evaluate(
        `(()=>{const canvas=document.createElement('canvas').getContext('2d'),normalize=color=>{canvas.fillStyle=color.trim();return canvas.fillStyle};const items=[...document.querySelectorAll('#welcomeFileSummary .welcome-storage-indicator')];return {preference:matchMedia('(prefers-reduced-motion: reduce)').matches,static:items.length===2&&items.every(item=>getComputedStyle(item,'::before').animationName==='none'),semantic:items.every(item=>{const cs=getComputedStyle(item),dot=getComputedStyle(item,'::before');return normalize(cs.color)===normalize(cs.getPropertyValue('--theme-ink'))&&normalize(dot.backgroundColor)===normalize(cs.getPropertyValue(item.dataset.active==='true'?'--status-success':'--status-danger'))})}})()`,
      ),
    );
    await cdp("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "no-preference" }],
    });
    for (const width of [320, 390, 768, 1024, 1440]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: width <= 600,
      });
      await evaluate(
        "__themeStorageAudit.set('permission');goSchools();window.scrollTo(0,0)",
      );
      await evaluate("(" + settleThemePaint.toString() + ")()");
      add(
        "Connected bank permission opens a separate accessible native blocking dialog at " +
          width,
        await evaluate(
          `(()=>{const dialog=document.getElementById('fileAccessDialog'),file=dialog.querySelector('.file-access-file[data-scope="bank"]'),button=file.querySelector('.file-access-permission'),rect=dialog.getBoundingClientRect(),audit=__themeStorageAudit;return {native:dialog.tagName==='DIALOG'&&dialog.open&&dialog.matches(':modal')&&dialog.parentElement===document.body&&dialog.getAttribute('aria-modal')==='true'&&!!document.getElementById(dialog.getAttribute('aria-labelledby'))&&!!document.getElementById(dialog.getAttribute('aria-describedby')),independent:dialog!==document.getElementById('modal')&&dialog.querySelectorAll('.file-access-file').length===1&&!dialog.querySelector('.file-access-file[data-scope="school"]')&&file.dataset.state==='permission',metadata:file.querySelector('.file-access-name').textContent===audit.names.bank&&file.querySelector('.file-access-name').dir==='auto',permission:button.tagName==='BUTTON'&&button.type==='button'&&!button.disabled&&button.dataset.scope==='bank'&&button.dataset.fileAccessAction==='permission'&&button.getAttribute('aria-label').includes('بانک سؤال')&&!button.querySelector('button'),focus:dialog.contains(document.activeElement),targets:[...dialog.querySelectorAll('button')].every(item=>item.getBoundingClientRect().height>=44&&item.getBoundingClientRect().width>=44),fits:rect.left>=11&&rect.right<=innerWidth-11&&rect.top>=11&&rect.bottom<=innerHeight-11&&rect.width<=480&&dialog.scrollWidth<=dialog.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1,noAutomaticPermission:audit.permissionCalls===0}})()`,
        ),
      );
      const appearance = await evaluate(
        "(" +
          inspectTheme.toString() +
          ")(" +
          isVisibleThemeElement.toString() +
          ")",
      );
      add(
        "File access dialog text uses readable actual theme colors at " + width,
        {
          readable: appearance.failed.length === 0,
          supported: appearance.unsupported.length === 0,
          sampled: appearance.sampled > 0,
        },
      );
      const shot = await cdp("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(
        path.join(directory, "storage-permission-" + width + ".png"),
        Buffer.from(shot.data, "base64"),
      );
      screenshots++;
      await evaluate("__themeStorageAudit.set('active')");
    }
    await evaluate(
      `(()=>{showModal('ویرایش مستقل','<label>یادداشت<input id="themeStorageDraft" value="پیش‌نویس نباید پاک شود"></label>');__themeStorageAudit.previousModal=document.getElementById('modal');__themeStorageAudit.previousDraft=document.getElementById('themeStorageDraft');__themeStorageAudit.set('permission')})()`,
    );
    await evaluate("(" + settleThemePaint.toString() + ")()");
    await evaluate(
      `(()=>{const audit=__themeStorageAudit,dialog=document.getElementById('fileAccessDialog');audit.beforeKeys={open:dialog.open,modal:dialog.matches(':modal'),state:audit.bankState.state,focus:document.activeElement?.tagName};dialog.addEventListener('cancel',event=>{audit.cancel={prevented:event.defaultPrevented,cancelable:event.cancelable,trusted:event.isTrusted}});dialog.addEventListener('keydown',event=>{audit.lastKey=event.key})})()`,
    );
    await cdp("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "Escape",
      code: "Escape",
      windowsVirtualKeyCode: 27,
    });
    await cdp("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "Escape",
      code: "Escape",
      windowsVirtualKeyCode: 27,
    });
    await cdp("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "Tab",
      code: "Tab",
      windowsVirtualKeyCode: 9,
    });
    await cdp("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "Tab",
      code: "Tab",
      windowsVirtualKeyCode: 9,
    });
    add(
      "Permission gate traps native keyboard interaction without discarding the existing modal draft",
      await evaluate(
        `(()=>{const audit=__themeStorageAudit,dialog=document.getElementById('fileAccessDialog');return {blocked:dialog.open&&dialog.matches(':modal')&&dialog.contains(document.activeElement),editor:document.getElementById('modal')===audit.previousModal&&!audit.previousModal.classList.contains('hidden'),draft:document.getElementById('themeStorageDraft')===audit.previousDraft&&audit.previousDraft.value==='پیش‌نویس نباید پاک شود',noAutomaticPermission:audit.permissionCalls===0}})()`,
      ),
    );
    await cdp("Input.dispatchMouseEvent", {
      type: "mousePressed",
      button: "left",
      clickCount: 1,
      x: 1,
      y: 1,
    });
    await cdp("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button: "left",
      clickCount: 1,
      x: 1,
      y: 1,
    });
    add(
      "Native backdrop clicks cannot bypass connected-file approval or touch the draft",
      await evaluate(
        `(()=>{const audit=__themeStorageAudit,dialog=document.getElementById('fileAccessDialog');return {blocked:dialog.open&&dialog.matches(':modal'),draft:audit.previousDraft.isConnected&&audit.previousDraft.value==='پیش‌نویس نباید پاک شود',noAutomaticPermission:audit.permissionCalls===0}})()`,
      ),
    );
    const approval = await evaluate(
      `(()=>{const rect=document.querySelector('#fileAccessDialog .file-access-permission[data-scope="bank"]').getBoundingClientRect();return {x:rect.left+rect.width/2,y:rect.top+rect.height/2}})()`,
    );
    await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", ...approval });
    await cdp("Input.dispatchMouseEvent", {
      type: "mousePressed",
      button: "left",
      clickCount: 1,
      ...approval,
    });
    await cdp("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button: "left",
      clickCount: 1,
      ...approval,
    });
    add(
      "Only its native approval click starts permission while pending approval stays locked and recovery remains usable",
      await evaluate(
        `(()=>{const audit=__themeStorageAudit,dialog=document.getElementById('fileAccessDialog');return {oneRequest:audit.permissionCalls===1&&audit.activation.length===1&&audit.activation[0]===true,pending:dialog.open&&dialog.matches(':modal')&&dialog.querySelector('.file-access-files').getAttribute('aria-busy')==='true',permissionsLocked:[...dialog.querySelectorAll('.file-access-permission')].every(button=>button.disabled),recoveryAvailable:[...dialog.querySelectorAll('.file-access-settings')].length>0&&[...dialog.querySelectorAll('.file-access-settings')].every(button=>!button.disabled),draft:audit.previousDraft.isConnected&&audit.previousDraft.value==='پیش‌نویس نباید پاک شود'}})()`,
      ),
    );
    await evaluate(
      `(()=>{const audit=__themeStorageAudit;if(typeof audit.finishPermission!=='function')throw Error('Native approval did not start: '+JSON.stringify({calls:audit.permissionCalls,activation:audit.activation,beforeKeys:audit.beforeKeys,cancel:audit.cancel,lastKey:audit.lastKey,view:state.view,dialogOpen:document.getElementById('fileAccessDialog').open,focus:document.activeElement?.tagName}));audit.finishPermission()})()`,
    );
    await evaluate("(" + settleThemePaint.toString() + ")()");
    add(
      "Verified permission completion releases only the access gate and restores the unchanged editor",
      await evaluate(
        `(()=>{const audit=__themeStorageAudit;return {closed:!document.getElementById('fileAccessDialog').open,editor:!audit.previousModal.classList.contains('hidden')&&audit.previousDraft.isConnected&&audit.previousDraft.value==='پیش‌نویس نباید پاک شود',green:document.querySelector('.welcome-storage-indicator[data-scope="bank"]').dataset.active==='true'}})()`,
      ),
    );
    await evaluate(
      "closeModal();goSchools();__themeStorageAudit.set('error',{message:'خطای آزمایشی <b>نوشتن فایل</b>'})",
    );
    add(
      "A broken connected file exposes escaped repair guidance rather than granting or inventing permission",
      await evaluate(
        `(()=>{const dialog=document.getElementById('fileAccessDialog'),file=dialog.querySelector('.file-access-file[data-scope="bank"]');return {blocked:dialog.open&&dialog.matches(':modal'),error:file.dataset.state==='error'&&file.querySelector('.file-access-message').textContent.includes('خطای آزمایشی <b>نوشتن فایل</b>')&&!file.querySelector('b,img,script'),settings:!!file.querySelector('.file-access-settings[data-scope="bank"]')&&!file.querySelector('.file-access-permission'),noAutomaticPermission:__themeStorageAudit.permissionCalls===1}})()`,
      ),
    );
    const settings = await evaluate(
      `(()=>{const rect=document.querySelector('#fileAccessDialog .file-access-file[data-scope="bank"] .file-access-settings').getBoundingClientRect();return {x:rect.left+rect.width/2,y:rect.top+rect.height/2}})()`,
    );
    await cdp("Input.dispatchMouseEvent", {
      type: "mousePressed",
      button: "left",
      clickCount: 1,
      ...settings,
    });
    await cdp("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button: "left",
      clickCount: 1,
      ...settings,
    });
    await evaluate("(" + settleThemePaint.toString() + ")()");
    add(
      "Repair opens the correct backup tab without blocking its manual recovery controls",
      await evaluate(
        `(()=>{const panel=document.getElementById('backupBankPanel');return {route:state.view==='backups'&&state.backupTab==='bank'&&!!panel&&!panel.hidden&&!panel.inert,unblocked:!document.getElementById('fileAccessDialog').open&&document.querySelector('#backupHub [data-backup-tab="bank"]').getAttribute('aria-selected')==='true',noAutomaticPermission:__themeStorageAudit.permissionCalls===1}})()`,
      ),
    );
    await evaluate("goSchools()");
    add(
      "Leaving backup repair reopens a still-unresolved connected file gate",
      await evaluate(
        `(()=>{const dialog=document.getElementById('fileAccessDialog');return {reopened:dialog.open&&dialog.matches(':modal'),independent:!dialog.querySelector('.file-access-file[data-scope="school"]')}})()`,
      ),
    );
    await evaluate("__themeStorageAudit.set('active',{size:undefined})");
    await evaluate(`(async()=>{
      document.querySelector('#welcomeFileSummary .welcome-storage-indicator[data-scope="bank"]').click();
      for(let attempt=0;attempt<100&&!document.querySelector('#backupBankPanel .backup-file-size');attempt++)await new Promise(resolve=>setTimeout(resolve,10));
    })()`);
    add(
      "Unknown file volume stays unknown in details instead of displaying invented zero bytes",
      await evaluate(
        `(()=>{const size=document.querySelector('#backupBankPanel .backup-file-size');return {unknown:!!size&&!size.hasAttribute('data-size-bytes')&&!!size.textContent.trim()&&!/[0۰]/.test(size.textContent)}})()`,
      ),
    );
    add(
      "Opening storage status and its backup tabs never writes a file or changes either database",
      await evaluate(
        `(async()=>{const audit=__themeStorageAudit;return {noFileAction:audit.fileActions===0,school:JSON.stringify(db)===audit.school,bank:JSON.stringify(await EduQuestionBankRepository.read())===audit.bank,config:JSON.stringify(await EduQuestionBankRepository.readBackup())===audit.config}})()`,
      ),
    );
    await evaluate(
      `(()=>{const audit=__themeStorageAudit;goSchools();audit.set('permission');audit.busyWarnings=[];audit.allowBusyNavigation=false;window.confirm=message=>{audit.busyWarnings.push(message);if(audit.allowBusyNavigation)queueMicrotask(()=>{audit.guardAfterConfirmation={current:audit.operations[1].isCurrent(),view:state.view}});return audit.allowBusyNavigation};const button=document.querySelector('#fileAccessDialog .file-access-permission[data-scope="bank"]');button.dataset.fileAccessAction='unknown-action'})()`,
    );
    await nativeClick(
      '#fileAccessDialog .file-access-permission[data-scope="bank"]',
    );
    add(
      "An unknown gate action cannot grant permission or navigate to recovery",
      await evaluate(
        `(()=>{const audit=__themeStorageAudit,dialog=document.getElementById('fileAccessDialog');return {ignored:audit.permissionCalls===1&&audit.busyWarnings.length===0,unchanged:state.view==='schools'&&dialog.open&&dialog.matches(':modal')&&dialog.querySelector('.file-access-file[data-scope="bank"]').dataset.state==='permission'}})()`,
      ),
    );
    await evaluate(
      "document.querySelector('#fileAccessDialog .file-access-permission[data-scope=\"bank\"]').dataset.fileAccessAction='permission'",
    );
    await nativeClick(
      '#fileAccessDialog .file-access-permission[data-scope="bank"]',
    );
    await nativeClick(
      "#fileAccessDialog .file-access-footer .file-access-settings",
    );
    await evaluate("(" + settleThemePaint.toString() + ")()");
    add(
      "Refusing cancellation keeps a pending native permission request and its recovery escape intact",
      await evaluate(
        `(()=>{const audit=__themeStorageAudit,dialog=document.getElementById('fileAccessDialog');return {warned:audit.busyWarnings.length===1&&audit.busyWarnings[0].includes('نوشتن')&&audit.busyWarnings[0].includes('ممکن است'),pending:audit.permissionCalls===2&&audit.operations[1].isCurrent()&&dialog.open&&dialog.matches(':modal')&&dialog.querySelector('.file-access-files').getAttribute('aria-busy')==='true',locked:[...dialog.querySelectorAll('.file-access-permission')].length===1&&[...dialog.querySelectorAll('.file-access-permission')].every(button=>button.disabled),escapeAvailable:[...dialog.querySelectorAll('.file-access-settings')].length>0&&[...dialog.querySelectorAll('.file-access-settings')].every(button=>!button.disabled),noNavigation:state.view==='schools'}})()`,
      ),
    );
    await evaluate("__themeStorageAudit.allowBusyNavigation=true");
    await nativeClick(
      "#fileAccessDialog .file-access-footer .file-access-settings",
    );
    await evaluate(
      `(async()=>{for(let attempt=0;attempt<100&&!(state.view==='backups'&&document.querySelector('#backupHub [data-backup-tab="bank"][aria-selected="true"]'));attempt++)await new Promise(resolve=>setTimeout(resolve,10))})()`,
    );
    await evaluate("(" + settleThemePaint.toString() + ")()");
    add(
      "Accepting pending-request cancellation invalidates its guard before async recovery navigation",
      await evaluate(
        `(()=>{const audit=__themeStorageAudit;return {confirmed:audit.busyWarnings.length===2,immediateCancellation:audit.guardAfterConfirmation?.current===false&&audit.guardAfterConfirmation.view==='schools'&&!audit.operations[1].isCurrent(),recovered:state.view==='backups'&&state.backupTab==='bank'&&!!document.getElementById('backupBankPanel')&&!document.getElementById('fileAccessDialog').open,noFalseSuccess:audit.bankState.state==='permission'&&audit.permissionCalls===2}})()`,
      ),
    );
    await evaluate("goSchools()");
    await nativeClick(
      '#fileAccessDialog .file-access-permission[data-scope="bank"]',
    );
    await evaluate("__themeStorageAudit.operations[1].finish()");
    await evaluate("(" + settleThemePaint.toString() + ")()");
    add(
      "Late completion of an abandoned request cannot save or unlock the newer permission generation",
      await evaluate(
        `(()=>{const audit=__themeStorageAudit,dialog=document.getElementById('fileAccessDialog');return {oldCancelled:audit.operations[1].currentAtFinish===false,newCurrent:audit.permissionCalls===3&&audit.operations[2].isCurrent(),stillPending:dialog.open&&dialog.matches(':modal')&&dialog.querySelector('.file-access-files').getAttribute('aria-busy')==='true'&&dialog.querySelector('.file-access-permission[data-scope="bank"]').disabled,noFalseSuccess:audit.bankState.state==='permission'&&document.querySelector('.welcome-storage-indicator[data-scope="bank"]').dataset.active==='false',escapeAvailable:[...dialog.querySelectorAll('.file-access-settings')].every(button=>!button.disabled)}})()`,
      ),
    );
    await evaluate("__themeStorageAudit.operations[2].finish()");
    await evaluate("(" + settleThemePaint.toString() + ")()");
    add(
      "Only the current generation releases approval and no deferred fixture writes either database",
      await evaluate(
        `(async()=>{const audit=__themeStorageAudit;return {currentSaved:audit.operations[2].currentAtFinish===true&&audit.bankState.state==='active'&&!document.getElementById('fileAccessDialog').open,nativeGestures:audit.activation.length===3&&audit.activation.every(Boolean),noFileAction:audit.fileActions===0,school:JSON.stringify(db)===audit.school,bank:JSON.stringify(await EduQuestionBankRepository.read())===audit.bank,config:JSON.stringify(await EduQuestionBankRepository.readBackup())===audit.config}})()`,
      ),
    );
    await evaluate(
      `(async()=>{const audit=__themeStorageAudit;audit.set('permission');audit.conflictWasOpen=document.getElementById('fileAccessDialog').matches(':modal');const context=EduV24.getReportContext(),peer=new BroadcastChannel('EduManager24');try{peer.postMessage({type:'workspace-changed',workspace:context.id,revision:context.revision+1});for(let attempt=0;attempt<100&&!EduV24.getReportContext().blocked;attempt++)await new Promise(resolve=>setTimeout(resolve,10))}finally{peer.close()}})()`,
    );
    add(
      "A real workspace-conflict notification removes the native gate instead of masking recovery behind a dead dialog",
      await evaluate(
        `(async()=>{const audit=__themeStorageAudit;return {startedOpen:audit.conflictWasOpen,conflict:EduV24.getReportContext().blocked,gateRemoved:!document.getElementById('fileAccessDialog')&&!document.querySelector('dialog:modal'),noPermissionRequest:audit.permissionCalls===3,school:JSON.stringify(db)===audit.school,bank:JSON.stringify(await EduQuestionBankRepository.read())===audit.bank}})()`,
      ),
    );
  } finally {
    await cdp("Emulation.setEmulatedMedia", { features: [] });
    await evaluate(`(()=>{
      const audit=globalThis.__themeStorageAudit;if(!audit)return;const original=audit.original;
      closeModal();goSchools();window.showSaveFilePicker=original.picker;window.confirm=original.confirm;
      for(const [key,value]of Object.entries(original.methods))audit.service[key]=value;
      delete globalThis.__themeStorageAudit;goSchools();dispatchEvent(new Event('edu-question-bank-file-status'));
    })()`);
  }
  await require("./browser-ready.cjs")({ cdp, evaluate, delay });
  await evaluate(
    `globalThis.__themeFixture=${JSON.stringify(fixture)};goSchools()`,
  );
  return screenshots;
}

// Dispatch native pointer/keyboard input against the settled production cascade.
// A forced pseudo class would miss pointer targeting, focus traversal and the
// solid/soft hover selector regression that only appears during interaction.
async function auditInteractiveThemeControls({
  cdp,
  evaluate,
  cases,
  directory,
}) {
  let screenshots = 0;
  const paint = () => evaluate("(" + settleThemePaint.toString() + ")()");
  const pointer = (x = 0, y = 0) =>
    cdp("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x,
      y,
      buttons: 0,
    });
  const sample = async (selector) => {
    const control = await evaluate(`((selector)=>{
      const element=document.querySelector(selector),style=getComputedStyle(element),box=element.getBoundingClientRect(),dialog=element.closest('.modal-dialog'),body=element.closest('#modalBody');
      const label=element.querySelector('.ui-button-label')?.textContent.trim()||[...element.childNodes].filter(node=>node.nodeType===Node.TEXT_NODE).map(node=>node.textContent).join('').trim()||element.innerText.trim();
      return {label,color:style.color,background:style.backgroundColor,tone:element.dataset.uiTone,variant:element.dataset.uiVariant,hovered:element.matches(':hover'),focused:document.activeElement===element,focusVisible:element.matches(':focus-visible'),outline:{color:style.outlineColor,width:style.outlineWidth,style:style.outlineStyle},fits:box.left>=0&&box.right<=innerWidth&&box.top>=0&&box.bottom<=innerHeight&&box.height>=44&&element.scrollWidth<=element.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1&&(!body||body.scrollWidth<=body.clientWidth+1)&&(!dialog||(dialog.getBoundingClientRect().left>=0&&dialog.getBoundingClientRect().right<=innerWidth)),hoverCapable:matchMedia('(hover: hover)').matches};
    })(${JSON.stringify(selector)})`);
    const inspected = await evaluate(
      "(" +
        inspectTheme.toString() +
        ")(" +
        isVisibleThemeElement.toString() +
        ")",
    );
    return {
      ...control,
      text: inspected.samples.filter((item) => item.text === control.label),
    };
  };
  const readable = (control) =>
    control.fits &&
    control.text.length > 0 &&
    control.text.every((item) => item.minimum === 4.5 && item.ratio >= 4.5);
  const hover = async (selector) => {
    const center = await evaluate(`((selector)=>{
      const element=document.querySelector(selector);element.scrollIntoView({block:'center',inline:'nearest'});const box=element.getBoundingClientRect();return {x:box.left+box.width/2,y:box.top+box.height/2};
    })(${JSON.stringify(selector)})`);
    await pointer(center.x, center.y);
    await paint();
    return sample(selector);
  };
  const record = (id, name, pass, observed) =>
    cases.push({ id, name, pass: !!pass, observed });
  const screenshot = async (name) => {
    const shot = await cdp("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: false,
    });
    fs.writeFileSync(
      path.join(directory, name + ".png"),
      Buffer.from(shot.data, "base64"),
    );
    screenshots++;
  };
  for (const width of [390, 1280]) {
    await cdp("Emulation.setDeviceMetricsOverride", {
      width,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await pointer();
    await evaluate(
      "closeModal();goSchools();document.querySelector('.entity-quick-create').open=true",
    );
    await paint();
    const primarySelector = '.entity-quick-create button[type="submit"]';
    await evaluate(
      `document.querySelector(${JSON.stringify(primarySelector)}).scrollIntoView({block:'center'})`,
    );
    const primary = await sample(primarySelector),
      primaryHover = await hover(primarySelector);
    record(
      "THEME_SOLID_PRIMARY_HOVER_" + width,
      "A native hovered solid primary action keeps white text and AA contrast at " +
        width +
        "px",
      [primary, primaryHover].every(readable) &&
        ["create", "save"].includes(primary.tone) &&
        primary.variant === "solid" &&
        primaryHover.hoverCapable &&
        primaryHover.hovered &&
        primary.color === "rgb(255, 255, 255)" &&
        primaryHover.color === primary.color &&
        primaryHover.background !== primary.background,
      { normal: primary, hover: primaryHover },
    );

    // Exercise shared selectors directly as well as the real form above.
    // These controls use production classes/tokens and never write fixture data.
    const matrix = [
      ["primary", "save"],
      ["secondary", "edit"],
      ["share", "share"],
    ].flatMap(([family, tone]) =>
      ["soft", "solid"].map((variant) => ({ family, tone, variant })),
    );
    await evaluate(`((matrix)=>{
      const section=document.createElement('section');section.id='themeInteractionMatrix';section.setAttribute('aria-label','Synthetic shared button acceptance');
      for(const {family,tone,variant} of matrix){const button=document.createElement('button');button.type='button';button.className='ui-button ui-button-flat';button.dataset.uiTone=tone;button.dataset.uiVariant=variant;button.dataset.themeAudit=family+'-'+variant;button.textContent='Shared '+family+' '+variant;section.append(button);}
      document.getElementById('app').append(section);
    })(${JSON.stringify(matrix)})`);
    for (const { family, variant } of matrix) {
      const selector = `[data-theme-audit="${family}-${variant}"]`;
      await pointer();
      await evaluate(
        `document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center'})`,
      );
      await paint();
      const normal = await sample(selector),
        hovered = await hover(selector);
      record(
        `THEME_SHARED_HOVER_${family}_${variant}_${width}`,
        `The shared ${family} ${variant} action preserves AA text during native hover at ${width}px`,
        readable(normal) &&
          readable(hovered) &&
          require("./button-controls-browser.cjs").approvedButtonColors({
            ...normal,
            colorRole: "action",
          }) &&
          hovered.hoverCapable &&
          hovered.hovered &&
          hovered.background !== normal.background &&
          (variant === "solid"
            ? hovered.color === "rgb(255, 255, 255)"
            : hovered.color !== normal.color),
        { normal, hover: hovered },
      );
      if (family === "share") {
        await pointer();
        await evaluate(
          `document.querySelector(${JSON.stringify(selector)}).dataset.copyState='done'`,
        );
        await paint();
        const done = await sample(selector),
          doneHover = await hover(selector);
        record(
          `THEME_COPY_DONE_HOVER_${variant}_${width}`,
          `Completed copy feedback retains its readable success state during native ${variant} hover at ${width}px`,
          readable(done) &&
            readable(doneHover) &&
            doneHover.hovered &&
            done.color === "rgb(22, 101, 52)" &&
            done.background === "rgb(237, 247, 239)" &&
            doneHover.color === done.color &&
            doneHover.background === done.background,
          { done, hover: doneHover },
        );
      }
    }
    await evaluate(
      "document.getElementById('themeInteractionMatrix').remove()",
    );

    await pointer();
    await evaluate(
      "(async()=>{closeModal();goSchool('theme_school');goClass('theme_class');await EduV24.openEntityEditor('class','theme_class','theme_school');document.querySelector('.record-editor[data-record-kind=class] [data-record-enable-edit]').scrollIntoView({block:'center'})})()",
    );
    await paint();
    const classEditSelector =
        '.record-editor[data-record-kind="class"] [data-record-enable-edit]',
      classEdit = await sample(classEditSelector),
      classEditHover = await hover(classEditSelector);
    record(
      "THEME_CLASS_EDIT_ACCESS_HOVER_" + width,
      "The class edit access action retains its solid primary colors and AA text during native hover at " +
        width +
        "px",
      readable(classEdit) &&
        readable(classEditHover) &&
        classEdit.variant === "soft" &&
        classEdit.color === "rgb(255, 255, 255)" &&
        classEdit.background === "rgb(195, 68, 67)" &&
        classEditHover.hovered &&
        classEditHover.color === classEdit.color &&
        classEditHover.background === "rgb(158, 48, 56)",
      { normal: classEdit, hover: classEditHover },
    );

    await pointer();
    await evaluate(
      "closeModal();goSchools();document.querySelector('.schools-about').click();document.querySelector('.about-project-link').scrollIntoView({block:'center'})",
    );
    await paint();
    const aboutSelector = "#modalBody .about-project-link",
      about = await sample(aboutSelector),
      aboutHover = await hover(aboutSelector);
    record(
      "THEME_ABOUT_PROJECT_HOVER_" + width,
      "The About project link remains readable and fits during native mouse hover at " +
        width +
        "px",
      readable(about) &&
        readable(aboutHover) &&
        aboutHover.hovered &&
        aboutHover.color === "rgb(48, 44, 55)" &&
        aboutHover.background === "rgb(237, 195, 192)",
      { normal: about, hover: aboutHover },
    );
    await screenshot("about-project-hover-" + width);
    await pointer();
    for (let tabs = 0; tabs < 16; tabs++) {
      if (
        await evaluate(
          "document.activeElement===document.querySelector('.about-project-link')",
        )
      )
        break;
      for (const type of ["keyDown", "keyUp"])
        await cdp("Input.dispatchKeyEvent", {
          type,
          key: "Tab",
          code: "Tab",
          windowsVirtualKeyCode: 9,
          nativeVirtualKeyCode: 9,
        });
    }
    await paint();
    const aboutFocus = await sample(aboutSelector);
    record(
      "THEME_ABOUT_PROJECT_KEYBOARD_" + width,
      "Keyboard Tab reaches the About project link with a visible focus ring and AA text at " +
        width +
        "px",
      readable(aboutFocus) &&
        aboutFocus.focused &&
        aboutFocus.focusVisible &&
        !aboutFocus.hovered &&
        parseFloat(aboutFocus.outline.width) >= 2 &&
        aboutFocus.outline.style !== "none",
      aboutFocus,
    );
    await screenshot("about-project-keyboard-" + width);

    await pointer();
    await evaluate(
      "closeModal();state.scheduleDay=db.activeDays[0];goMaster();document.querySelector('.week-slot-actions').scrollIntoView({block:'center'})",
    );
    await paint();
    const openSelector =
        '.week-slot-actions [data-legacy-click="schedule-timetable:0"]',
      configureSelector =
        '.week-slot-actions [data-legacy-click="schedule-timetable:17"]',
      open = await sample(openSelector),
      configure = await sample(configureSelector),
      openHover = await hover(openSelector),
      configureHover = await hover(configureSelector);
    record(
      "THEME_WEEKLY_ACTION_ROLES_" + width,
      "Weekly session and configure actions have distinct blue and plum roles with AA text at " +
        width +
        "px",
      [open, configure, openHover, configureHover].every(readable) &&
        open.color === "rgb(255, 255, 255)" &&
        open.background === "rgb(63, 98, 165)" &&
        configure.color === "rgb(112, 87, 155)" &&
        configure.background === "rgb(243, 239, 250)" &&
        openHover.hovered &&
        configureHover.hovered &&
        openHover.background !== configureHover.background &&
        openHover.background !== open.background &&
        configureHover.background !== configure.background,
      { open, configure, openHover, configureHover },
    );
    await screenshot("weekly-action-hover-" + width);
  }
  for (const width of [390, 768, 1280]) {
    await cdp("Emulation.setDeviceMetricsOverride", {
      width,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await pointer();
    await evaluate("closeModal();goMaster();window.scrollTo(0,0)");
    await paint();
    // The filter sits on a two-stop gradient. Bound every possible background
    // channel instead of treating its unmeasured pixels as contrast evidence.
    const filter = await evaluate(`(()=>{
      const field=document.querySelector('.week-filter select'),style=getComputedStyle(field),box=field.getBoundingClientRect();let image=null,valid=true;
      for(let node=field.parentElement;node;node=node.parentElement){const outer=getComputedStyle(node);valid&&=outer.opacity==='1'&&outer.backgroundBlendMode==='normal';if(outer.backgroundImage!=='none'){image=outer.backgroundImage;break;}valid&&=outer.backgroundColor==='rgba(0, 0, 0, 0)';}
      return {image,valid,border:style.borderTopColor,width:style.borderTopWidth,geometry:{box:box.toJSON(),scrollWidth:field.scrollWidth,clientWidth:field.clientWidth,documentWidth:document.documentElement.scrollWidth},fits:box.left>=0&&box.right<=innerWidth&&box.height>=(innerWidth<=700?36:44)&&field.scrollWidth<=field.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1};
    })()`);
    const stops = filter.image?.match(/rgb\([\d.,\s]+\)/g) || [],
      simpleGradient =
        stops.length === 2 &&
        /^linear-gradient\([-\d.]+deg, @, @\)$/.test(
          filter.image.replace(/rgb\([\d.,\s]+\)/g, "@"),
        ),
      parseRGB = (color) => (color.match(/[\d.]+/g) || []).map(Number),
      luminance = (color) =>
        color
          .map((channel) => channel / 255)
          .map((channel) =>
            channel <= 0.04045
              ? channel / 12.92
              : ((channel + 0.055) / 1.055) ** 2.4,
          )
          .reduce(
            (sum, value, index) =>
              sum + value * [0.2126, 0.7152, 0.0722][index],
            0,
          );
    let outlineRatio = null;
    if (filter.valid && simpleGradient && /^rgb\(/.test(filter.border)) {
      const colors = stops.map(parseRGB),
        bounds = [Math.min, Math.max].map((bound) =>
          luminance(
            [0, 1, 2].map((i) => bound(...colors.map((rgb) => rgb[i]))),
          ),
        ),
        ink = luminance(parseRGB(filter.border));
      outlineRatio =
        ink >= bounds[0] && ink <= bounds[1]
          ? 1
          : Math.min(
              ...bounds.map(
                (background) =>
                  (Math.max(ink, background) + 0.05) /
                  (Math.min(ink, background) + 0.05),
              ),
            );
    }
    record(
      "THEME_WEEKLY_FILTER_OUTLINE_" + width,
      "The weekly filter outline exceeds 3:1 across its entire measured gradient at " +
        width +
        "px",
      filter.fits &&
        outlineRatio !== null &&
        outlineRatio >= 3 &&
        parseFloat(filter.width) >= 1,
      { ...filter, minimumRatio: outlineRatio },
    );
  }
  await pointer();
  await evaluate("closeModal();goSchools()");
  return screenshots;
}

async function run({ cdp, evaluate, cases, delay }) {
  const baseline = process.argv.includes("--baseline");
  const dark = !baseline && process.argv.includes("--dark");
  const directory = fs.mkdtempSync(
    path.join(
      os.tmpdir(),
      baseline
        ? "edu-theme-before-"
        : dark
          ? "edu-theme-dark-"
          : "edu-theme-after-",
    ),
  );
  await require("./browser-ready.cjs")({ cdp, evaluate, delay });
  await evaluate("(" + prepareThemeFixture.toString() + ")()");
  if (process.argv.includes("--welcome-intro-only")) {
    await auditHomeProductIntro({ cdp, evaluate, cases, directory });
    return;
  }
  const inspect = () =>
    evaluate(
      "(" +
        inspectTheme.toString() +
        ")(" +
        isVisibleThemeElement.toString() +
        ")",
    );
  const measurements = [];
  const add = (id, name, pass, observed) =>
    cases.push({ id, name, pass: !!pass, observed });
  if (dark) {
    await evaluate(`(async () => {
      document.querySelector('#pwaWelcome[open] #pwaWelcomeLater')?.click();
      closeModal();
      await openSettingsModal();
      document.querySelector('[data-appearance-mode][value="dark"]').click();
      closeModal();
      if (document.documentElement.dataset.theme !== 'dark') throw Error('Dark appearance did not activate');
    })()`);
  }
  const storageScreenshots =
    baseline || dark
      ? 0
      : await auditWelcomeStorageStatus({
          cdp,
          evaluate,
          cases,
          directory,
          delay,
        });
  const interactiveScreenshots =
    baseline || dark
      ? 0
      : await auditInteractiveThemeControls({
          cdp,
          evaluate,
          cases,
          directory,
        });
  const views = [
    [
      "home",
      "closeModal();goSchools();document.querySelector('.entity-quick-create').open=true",
    ],
    [
      "navigation",
      "closeModal();goSchools();await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));const navigation=document.querySelector('.navigation-menu');if(navigation)navigation.open=true;document.querySelector('.workspace-tools').open=true",
    ],
    [
      "school",
      "closeModal();goSchool('theme_school');document.querySelector('.create-panel').open=true",
    ],
    [
      "class",
      "closeModal();goSchool('theme_school');goClass('theme_class');document.querySelector('.create-panel').open=true",
    ],
    [
      "students",
      "closeModal();goSchool('theme_school');goClass('theme_class');setTab('students');document.querySelector('.create-panel').open=true",
    ],
    [
      "lesson",
      "closeModal();goSchool('theme_school');goClass('theme_class');goLesson('theme_lesson')",
    ],
    [
      "attendance",
      "closeModal();openSessionModal(getSessionById('theme_session'))",
    ],
    [
      "activity",
      "closeModal();openSessionModal(getSessionById('theme_session'));showSessionPanel('activity')",
    ],
    [
      "grades",
      "closeModal();goSchool('theme_school');goClass('theme_class');goLesson('theme_lesson');setTab('grades')",
    ],
    [
      "grades-final",
      "closeModal();goSchool('theme_school');goClass('theme_class');goLesson('theme_lesson');setTab('grades');document.querySelector('[data-workspace-action=\"assessment-stage\"][data-stage=\"assessment-2\"]').click();await new Promise(resolve=>setTimeout(resolve,200))",
    ],
    [
      "modular-grades",
      "closeModal();goSchool('theme_school');goClass('theme_class');goLesson('theme_modular');setTab('grades')",
    ],
    ["course-modal", "closeModal();await openLessonConfig('theme_lesson')"],
    [
      "reports",
      "closeModal();goReports();setReportTab('daily');EduPeriodicReports.selectScope('theme_school','theme_class');EduPeriodicReports.set('date',__themeFixture.date);await EduPeriodicReports.generate()",
    ],
    [
      "calendar",
      "closeModal();goReports();setReportTab('daily');EduPeriodicReports.set('date',__themeFixture.date);await new Promise(resolve=>setTimeout(resolve,100));document.querySelector('.periodic-controls [data-gregorian-target]').click()",
    ],
    [
      "karnameh",
      "closeModal();goReports();state.reportTab='karnameh';karnamehFilter={schoolId:'theme_school',classId:'theme_class',studentId:'theme_student_0'};render();await renderKarnamehTabReports()",
    ],
    [
      "backups",
      "closeModal();await EduV24.openBackups();const automatic=document.querySelector('.backup-automatic');if(automatic.open)automatic.querySelector('summary').click()",
    ],
    [
      "backups-automatic-open",
      "closeModal();await EduV24.openBackups();const automatic=document.querySelector('.backup-automatic');if(!automatic.open)automatic.querySelector('summary').click()",
    ],
    [
      "settings",
      "closeModal();document.querySelector('[data-header-action=\"settings\"]').click()",
    ],
  ];
  if (dark)
    views.push(
      [
        "attendance-edit",
        "closeModal();openSessionModal(getSessionById('theme_session'));document.querySelector('[data-session-edit-control]').click()",
      ],
      [
        "exam-archive",
        `closeModal();await EduQuestionBankUI.open();document.querySelector('.qb-tabs button[title="آزمون‌های من"]').click()`,
      ],
    );
  for (const width of [390, 768, 1280]) {
    await cdp("Emulation.setDeviceMetricsOverride", {
      width,
      height: 1200,
      deviceScaleFactor: 1,
      mobile: width < 700,
    });
    for (const [name, open] of views) {
      await evaluate("closeShamsiCalendar()");
      try {
        await evaluate("(async()=>{" + open + ";window.scrollTo(0,0);})()");
      } catch (error) {
        throw Error(`Theme view ${name} at ${width}px failed`, {
          cause: error,
        });
      }
      if (name === "course-modal") {
        const editor = await evaluate(`(()=>{
          const form=document.querySelector('#app #courseEditor');
          const lesson=db.schools.flatMap(s=>s.classes).flatMap(c=>c.lessons).find(l=>l.id==='theme_lesson');
          return {
            formReady:!!form,
            inlineOpen:!!form?.closest('.lesson-create[open]'),
            correctLesson:!!lesson&&form?.querySelector('#course_name')?.value===lesson.name
          };
        })()`);
        add(
          `THEME_COURSE_EDITOR_READY_${width}`,
          `The asynchronous course editor finishes opening before paint is sampled at ${width}px`,
          editor.formReady && editor.inlineOpen && editor.correctLesson,
          editor,
        );
      }
      if (
        !baseline &&
        ["grades", "grades-final", "modular-grades"].includes(name)
      ) {
        // Check the locked view's text before testing editable field outlines.
        await evaluate("(" + settleThemePaint.toString() + ")()");
        const { sampled, failed, unsupported } = await inspect();
        const editing = await evaluate(`(() => {
          const book = document.querySelector('#lessonGradesArea [data-grade-edit-surface]');
          const grades = [...(book?.querySelectorAll('input[data-grade="1"]') || [])];
          const startedLocked = grades.length > 0 && grades.every((input) => input.readOnly);
          book?.querySelector('[data-grade-edit-action]')?.click();
          return {
            startedLocked,
            canEdit: book?.dataset.gradeMode === 'edit' && grades.every((input) => !input.readOnly && !input.disabled)
          };
        })()`);
        add(
          `THEME_GRADE_VIEW_TEXT_${width}_${name}`,
          `Read-only ${name} text remains readable before enabling ${width}px grade entry`,
          editing.startedLocked && sampled >= 5 && failed.length === 0,
          { sampled, failed, unsupported },
        );
        if (!editing.canEdit)
          throw Error(
            `Theme view ${name} did not enable grade editing at ${width}px`,
          );
      }
      await evaluate("(" + settleThemePaint.toString() + ")()");
      const observed = await inspect();
      measurements.push({ width, view: name, ...observed });
      add(
        `THEME_FIT_${width}_${name}`,
        `Theme preserves ${name} viewport at ${width}px`,
        observed.content <= width + 1,
        { width, content: observed.content },
      );
      if (!baseline) {
        if (name === "attendance-edit") {
          const late = observed.samples.filter(({ element }) =>
            /^button\.late\.active(?:\.|$)/.test(element),
          );
          add(
            `THEME_LATE_ACTIVE_${width}`,
            `The editable attendance screen renders the selected late button with readable text at ${width}px`,
            late.length > 0 && late.every(({ ratio }) => ratio >= 4.5),
            late,
          );
        }
        if (name === "exam-archive") {
          const count = observed.samples.find(
            ({ element }) => element === "span.qb-library-count",
          );
          add(
            `THEME_EXAM_ARCHIVE_COUNT_${width}`,
            `The exam archive count is visible and readable at ${width}px`,
            count?.ratio >= 4.5,
            count,
          );
        }
        if (["backups", "backups-automatic-open"].includes(name)) {
          const expectedOpen = name === "backups-automatic-open",
            automatic = observed.backupAutomatic,
            chooseSamples = observed.samples.filter(
              (sample) => sample.text === "انتخاب فایل برای ذخیره",
            );
          add(
            `THEME_BACKUP_DISCLOSURE_${width}_${expectedOpen ? "OPEN" : "CLOSED"}`,
            "Automatic backup controls are sampled only after the real disclosure opens at " +
              width +
              "px",
            automatic.exists &&
              automatic.open === expectedOpen &&
              (automatic.filePickerAvailable
                ? automatic.chooseExists &&
                  automatic.chooseVisible === expectedOpen &&
                  (expectedOpen
                    ? chooseSamples.length > 0 &&
                      chooseSamples.every(
                        (sample) =>
                          sample.minimum === 4.5 &&
                          sample.ratio + 0.005 >= sample.minimum,
                      )
                    : chooseSamples.length === 0)
                : !automatic.chooseExists && chooseSamples.length === 0),
            { ...automatic, expectedOpen, chooseSamples },
          );
        }
        add(
          `THEME_TEXT_${width}_${name}`,
          `Actual ${name} text meets WCAG contrast at ${width}px`,
          observed.sampled >= 5 && observed.failed.length === 0,
          {
            sampled: observed.sampled,
            failed: observed.failed,
            unsupported: observed.unsupported,
          },
        );
        add(
          `THEME_FIELDS_${width}_${name}`,
          `Actual ${name} fields use consistent 5px corners and distinguishable outlines at ${width}px`,
          observed.fields.every(
            (field) =>
              field.ratio !== null &&
              field.ratio >= 3 &&
              parseFloat(field.width) >= 1 &&
              field.corners.every((radius) => radius === "5px"),
          ),
          observed.fields,
        );
      }
      const shot = await cdp("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: false,
      });
      fs.writeFileSync(
        path.join(directory, `${name}-${width}.png`),
        Buffer.from(shot.data, "base64"),
      );
      if (name === "karnameh" && width === 1280 && !baseline) {
        const prepared = await evaluate(`(async () => {
          globalThis.__EDU_PRINT_TEST__ = true;
          document.querySelector('.karnameh-student-sheet [data-workspace-action="print"]').click();
          for(let attempt=0;attempt<150&&!document.querySelector('#printRoot .karnameh-student-sheet');attempt++) await new Promise(resolve=>setTimeout(resolve,15));
          const root=document.getElementById('printRoot');
          if(!root?.querySelector('.karnameh-student-sheet')) throw Error('Actual print action did not authorize the student report');
          return { student:root.textContent.includes('آرمان آزمایشی'), otherStudent:root.textContent.includes('بهار آزمایشی'), sheets:root.querySelectorAll('.karnameh-student-sheet').length, rows:root.querySelectorAll('tbody tr').length };
        })()`);
        await cdp("Emulation.setEmulatedMedia", { media: "print" });
        await evaluate("(" + settleThemePaint.toString() + ")()");
        const printed = await inspect();
        add(
          "THEME_PRINT_CONTENT",
          "The actual authorized print action preserves one student's report and readable colors",
          prepared.student &&
            !prepared.otherStudent &&
            prepared.sheets === 1 &&
            prepared.rows >= 2 &&
            printed.sampled >= 20 &&
            printed.failed.length === 0,
          { prepared, sampled: printed.sampled, failed: printed.failed },
        );
        const printShot = await cdp("Page.captureScreenshot", {
          format: "png",
          captureBeyondViewport: false,
        });
        fs.writeFileSync(
          path.join(directory, "karnameh-print-1280.png"),
          Buffer.from(printShot.data, "base64"),
        );
        const pdf = await cdp("Page.printToPDF", {
          printBackground: true,
          preferCSSPageSize: true,
          displayHeaderFooter: false,
        });
        const content = Buffer.from(pdf.data, "base64");
        fs.writeFileSync(path.join(directory, "karnameh-1280.pdf"), content);
        add(
          "THEME_PRINT_PDF",
          "The real authorized student grade sheet produces a color PDF",
          content.subarray(0, 5).toString() === "%PDF-" &&
            content.length > 5000,
          {
            bytes: content.length,
            file: path.join(directory, "karnameh-1280.pdf"),
          },
        );
        await cdp("Emulation.setEmulatedMedia", { media: "screen" });
        await evaluate(
          "document.getElementById('printRoot')?.remove();document.getElementById('printPageStyle')?.remove();delete globalThis.__EDU_PRINT_TEST__",
        );
      }
    }
  }
  await evaluate("closeModal();goSchools()");
  for (const width of [320, 1024]) {
    await cdp("Emulation.setDeviceMetricsOverride", {
      width,
      height: 1200,
      deviceScaleFactor: 1,
      mobile: width < 700,
    });
    for (const [name, open] of views.filter(([name]) =>
      ["home", "students", "grades", "reports", "backups"].includes(name),
    )) {
      await evaluate("(async()=>{" + open + ";window.scrollTo(0,0);})()");
      await evaluate("(" + settleThemePaint.toString() + ")()");
      const size = await evaluate(
        "({width:innerWidth,content:document.documentElement.scrollWidth})",
      );
      add(
        `THEME_EDGE_${width}_${name}`,
        `Theme preserves ${name} at edge viewport ${width}px`,
        size.content <= width + 1,
        size,
      );
    }
  }
  if (!baseline && !dark) {
    const expected = {
      brand: "#c34443",
      primary: "#c34443",
      "primary-hover": "#9e3038",
      "primary-soft": "#fff5f3",
      "primary-line": "#edc3c0",
      accent: "#e7b45b",
      "accent-soft": "#fff5dc",
      "heading-surface": "#fff5de",
      highlight: "#fff5de",
      secondary: "#70579b",
      "secondary-hover": "#574279",
      "secondary-soft": "#f3effa",
      "secondary-line": "#d8cbea",
      canvas: "#f7f7f9",
      surface: "#fff",
      "surface-subtle": "#fafafd",
      "surface-muted": "#f0eff4",
      ink: "#302c37",
      muted: "#6b6675",
      line: "#dedce5",
      field: "#f0eff4",
      focus: "#c34443",
    };
    const actual = measurements[0].tokens;
    add(
      "THEME_REACTIUM_CONTRACT",
      "The live cascade resolves the approved balanced product color roles",
      Object.entries(expected).every(([key, value]) => actual[key] === value),
      { actual, expected },
    );
    await evaluate(
      "closeModal();goSchools();document.querySelector('.entity-quick-create').open=true",
    );
    await evaluate("(" + settleThemePaint.toString() + ")()");
    await evaluate(
      "document.querySelector('.entity-create-field input').focus()",
    );
    await evaluate("(" + settleThemePaint.toString() + ")()");
    const focus = await evaluate(`(() => {
      const input = document.querySelector('.entity-create-field input');
      const style = getComputedStyle(input);
      return { active: document.activeElement === input, color: style.borderTopColor, width: style.borderTopWidth, shadow: style.boxShadow };
    })()`);
    add(
      "THEME_FOCUS_VISIBLE",
      "A real focused field uses the accessible coral focus indicator",
      focus.active &&
        focus.color === "rgb(195, 68, 67)" &&
        parseFloat(focus.width) >= 1 &&
        focus.shadow !== "none",
      focus,
    );
    await cdp("DOM.enable");
    await cdp("CSS.enable");
    for (const [name, prepare, selector] of [
      [
        "text-input",
        "document.querySelector('.entity-create-field input').blur()",
        ".entity-create-field input",
      ],
      [
        "select",
        "goSchool('theme_school');goClass('theme_class');document.querySelector('.create-panel').open=true",
        "#app select",
      ],
    ]) {
      await evaluate(prepare);
      const document = await cdp("DOM.getDocument");
      const { nodeId } = await cdp("DOM.querySelector", {
        nodeId: document.root.nodeId,
        selector,
      });
      if (!nodeId) throw Error("Theme hover target missing: " + selector);
      await cdp("CSS.forcePseudoState", {
        nodeId,
        forcedPseudoClasses: ["hover"],
      });
      await evaluate("(" + settleThemePaint.toString() + ")()");
      const hover = await inspect();
      const fields =
        name === "select"
          ? hover.fields.filter((field) => field.element.startsWith("select"))
          : hover.fields;
      add(
        `THEME_HOVER_${name}`,
        `Real hovered ${name} keeps its accessible outline`,
        fields.length > 0 &&
          fields.every(
            (field) =>
              field.ratio !== null &&
              field.ratio >= 3 &&
              parseFloat(field.width) >= 1,
          ),
        fields,
      );
      await cdp("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: [] });
    }
  }
  fs.writeFileSync(
    path.join(directory, "measurements.json"),
    JSON.stringify({ baseline, dark, measurements }, null, 2) + "\n",
  );
  add(
    "THEME_ARTIFACTS",
    baseline
      ? "Old release comparison screenshots recorded"
      : "Product theme screenshots recorded",
    fs.readdirSync(directory).filter((name) => name.endsWith(".png")).length ===
      views.length * 3 +
        (baseline ? 0 : 1) +
        storageScreenshots +
        interactiveScreenshots,
    {
      directory,
      screenshots:
        views.length * 3 +
        (baseline ? 0 : 1) +
        storageScreenshots +
        interactiveScreenshots,
      baseline,
      dark,
    },
  );
  console.log("Theme screenshots: " + directory);
}

module.exports = run;
module.exports.settleThemePaint = settleThemePaint;
module.exports.isVisibleThemeElement = isVisibleThemeElement;
module.exports.inspectTheme = inspectTheme;
if (require.main === module)
  main({
    stage: process.argv.includes("--welcome-intro-only")
      ? "home-product-introduction"
      : process.argv.includes("--baseline")
        ? "theme-before-comparison"
        : process.argv.includes("--dark")
          ? "theme-dark-acceptance"
          : "theme-reactium-acceptance",
    runBaseline: !process.argv.includes("--dark"),
    runExtra: run,
  }).catch((error) => {
    console.error(error.stack || String(error));
    process.exitCode = 2;
  });
