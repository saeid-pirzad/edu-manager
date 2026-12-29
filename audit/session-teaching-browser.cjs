"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { settleThemePaint } = require("./theme-browser.cjs");

async function seedTeachingFixture() {
  const fixture = await EduV24.snapshotInstallation(),
    ids = { ...globalThis.__reportSurfaceIds },
    row = fixture.stores.records.find(
      (record) =>
        record.workspace === ids.second &&
        record.logical.startsWith("session:") &&
        record.value.classId === ids.a &&
        record.value.id.startsWith(ids.second + "_session_"),
    );
  fixture.stores.records = fixture.stores.records.filter(
    (record) =>
      !record.logical.startsWith("session:") ||
      !record.value.id.startsWith(ids.first + "_session_"),
  );
  ids.session = row.value.id;
  ids.history = row.value.id + "_teaching_history";
  for (const record of fixture.stores.records) {
    if (!record.logical.startsWith("session:")) continue;
    if (record === row) {
      delete record.value.teachingLog;
      record.value.scores[0].note = "PRIVATE_GRADE_NOTE";
    } else
      record.value.teachingLog = {
        topics: [
          {
            id: "private-topic",
            title:
              record.workspace === ids.first
                ? "PRIVATE_OTHER_TERM"
                : "PRIVATE_OTHER_LESSON",
            done: true,
          },
        ],
        note: "PRIVATE_REPORT_NOTE",
      };
  }
  const history = structuredClone(row);
  history.value.id = ids.history;
  history.value.date = "2026-11-03";
  history.value.period = 1;
  history.value.scores = [];
  history.value.teachingLog = {
    topics: [
      { id: "history-topic", title: "HISTORY_LESSON_TOPIC", done: true },
    ],
    note: "HISTORY_LESSON_NOTE",
  };
  history.logical = "session:" + ids.history;
  history.key = history.workspace + "|" + history.logical;
  fixture.stores.records.push(history);
  const oldYear = structuredClone(history);
  oldYear.value.id = row.value.id + "_teaching_old_year";
  oldYear.value.date = "2025-11-03";
  oldYear.value.period = 2;
  oldYear.value.teachingLog = {
    topics: [{ id: "old-year-topic", title: "PRIVATE_OTHER_YEAR", done: true }],
    note: "PRIVATE_OTHER_YEAR_NOTE",
  };
  oldYear.logical = "session:" + oldYear.value.id;
  oldYear.key = oldYear.workspace + "|" + oldYear.logical;
  fixture.stores.records.push(oldYear);
  closeModal();
  EduV24.previewFullBackup(fixture);
  document.getElementById("fullRestoreConfirmed").checked = true;
  await EduV24.restoreFullBackup();
  await EduV24.test.settle();
  closeModal();
  openSessionModal(getSessionById(ids.session));
  return ids;
}

async function protectedValues() {
  const snapshot = await EduV24.snapshotInstallation();
  return JSON.stringify(
    snapshot.stores.records
      .filter((record) => record.logical.startsWith("session:"))
      .map((record) => {
        const s = record.value;
        return [
          record.workspace,
          s.id,
          s.schoolId,
          s.classId,
          s.lessonId,
          s.date,
          s.period,
          s.roster,
          s.attendance,
          s.scores,
          s.poudmanId,
          s.unitId,
        ];
      }),
  );
}

function inspectTeachingActions() {
  const panel = document.querySelector(".session-teaching"),
    topicForm = panel.querySelector(".session-teaching-topic-form"),
    add = topicForm.querySelector(".session-teaching-topic-submit"),
    save = panel.querySelector(".session-teaching-note-submit"),
    tab = document.querySelector('[data-session-tab="teaching"]'),
    input = topicForm.elements.title,
    addStyle = getComputedStyle(add),
    saveStyle = getComputedStyle(save),
    formGap = parseFloat(getComputedStyle(topicForm).columnGap),
    probe = document.createElement("canvas").getContext("2d"),
    normalColor = (value) => {
      probe.fillStyle = value.trim();
      return probe.fillStyle;
    };
  const addSurface = normalColor(addStyle.backgroundColor),
    saveSurface = normalColor(saveStyle.backgroundColor);
  return {
    addWidth: add.offsetWidth,
    inputWidth: input.offsetWidth,
    addSurface,
    addInk: normalColor(addStyle.color),
    saveSurface,
    checks: {
      iconOnly:
        add.textContent.trim() === "" &&
        add.getAttribute("aria-label") === "افزودن سرفصل" &&
        !!add.querySelector('svg[aria-hidden="true"]'),
      compactAdd:
        add.offsetWidth === 44 &&
        Math.abs(
          topicForm.clientWidth -
            (input.offsetWidth + add.offsetWidth + formGap),
        ) <= 1,
      blueAdd:
        addSurface ===
          normalColor(addStyle.getPropertyValue("--action-share-soft")) &&
        normalColor(addStyle.color) ===
          normalColor(addStyle.getPropertyValue("--action-share-ink")),
      greenSave:
        saveSurface ===
          normalColor(saveStyle.getPropertyValue("--status-success-fill")) &&
        saveSurface !== normalColor(getComputedStyle(tab).backgroundColor),
      readableSave:
        save.textContent.trim() === "ذخیره یادداشت" &&
        parseFloat(saveStyle.fontSize) >= 13 &&
        save.scrollWidth <= save.clientWidth + 1,
    },
  };
}

async function run(env) {
  const { evaluate, cdp, cases, delay } = env,
    previews = fs.mkdtempSync(path.join(os.tmpdir(), "edu-session-teaching-")),
    check = (id, pass, observed) =>
      cases.push({ id: "TEACHING_" + id, name: id, pass: !!pass, observed }),
    click = (selector) =>
      evaluate(
        "document.querySelector(" + JSON.stringify(selector) + ").click()",
      ),
    wait = async (expression) => {
      for (let attempt = 0; attempt < 200; attempt++) {
        if (await evaluate(expression)) return;
        await delay(25);
      }
      throw Error("Teaching browser wait: " + expression);
    },
    savedLog = (id) =>
      evaluate(
        "EduTeachingLog.read(getSessionById(" + JSON.stringify(id) + "))",
      ),
    printMediaReady = async () => {
      await cdp("Emulation.setEmulatedMedia", { media: "print" });
      let observed;
      // The protocol response can precede the renderer's media/style update.
      // Poll the actual print state; never replace the strict paper assertion
      // with a delay or accept a nonwhite page when the paper rule is absent.
      for (let attempt = 0; attempt < 200; attempt++) {
        observed = await evaluate(`(() => {
          const body=document.body,style=getComputedStyle(body);
          return {media:matchMedia('print').matches,source:body.matches('body:has(> #printRoot .teaching-report)'),color:style.backgroundColor,image:style.backgroundImage};
        })()`);
        if (
          observed.media &&
          observed.source &&
          observed.color === "rgb(255, 255, 255)" &&
          observed.image === "none"
        )
          return;
        await delay(25);
      }
      throw Error(
        "Teaching print media did not become ready: " +
          JSON.stringify(observed),
      );
    };
  await require("./browser-ready.cjs")(env);
  await evaluate("document.getElementById('pwaWelcomeLater')?.click()");
  const original = await evaluate("EduV24.snapshotInstallation()");
  await cdp("Browser.setDownloadBehavior", {
    behavior: "allow",
    downloadPath: previews,
  });
  try {
    await evaluate(
      "(" + require("./report-surface-layout.cjs").setup.toString() + ")()",
    );
    const ids = await evaluate("(" + seedTeachingFixture.toString() + ")()"),
      protectedBefore = await evaluate(
        "(" + protectedValues.toString() + ")()",
      ),
      title =
        'TOPIC_EDITED <img src=x onerror="globalThis.__teachingXss=1"> & IP addressing',
      note =
        "SESSION_NOTE <script>globalThis.__teachingXss=2</script>\nتمرین شبکه و نکات آزمون A&B";
    const reportFilter = async (name, value) => {
        await evaluate(
          "(()=>{const input=document.querySelector('[data-teaching-report-filter=" +
            name +
            "]');input.value=" +
            JSON.stringify(value) +
            ";input.dispatchEvent(new Event('change',{bubbles:true}));})()",
        );
        await wait(
          "document.querySelector('[data-teaching-report-filter=" +
            name +
            "]')?.value===" +
            JSON.stringify(value),
        );
      },
      openReportTab = async () => {
        await evaluate("closeModal();goReports()");
        await click(".report-navigation [data-legacy-click-arg2=teaching]");
        await wait("!!document.querySelector('.teaching-report-controls')");
      },
      generateReport = async () => {
        await click("[data-workspace-action=teaching-report-generate]");
        await wait(
          "!!document.querySelector('#teachingReportOutput .teaching-report')",
        );
      },
      scopeReport = async () => {
        await reportFilter("schoolId", ids.school);
        await reportFilter("classId", ids.a);
        await reportFilter("lessonId", ids.a + "_lesson");
        await reportFilter("from", "");
        await reportFilter("to", "");
        await generateReport();
      };
    await wait(
      "!!document.querySelector('.session-workspace [data-session-tab=teaching]')",
    );
    await click("[data-session-tab=teaching]");
    const locked = await evaluate(`(()=>{
      const root=document.querySelector('.session-workspace'),panel=root.querySelector('[data-session-panel="teaching"]'),controls=[...panel.querySelectorAll('form input,form textarea,form button,[data-mutating="1"]')].filter(node=>node.matches('input,textarea,button'));
      return {view:root.dataset.sessionMode==='view',tabs:root.querySelectorAll('[data-session-tab]').length===3&&[...root.querySelectorAll('[data-session-tab]')].every(button=>!button.disabled),panelVisible:!panel.hidden,writeControls:controls.length,locked:controls.every(control=>control.disabled),simplePanel:!panel.querySelector('.session-teaching-heading,[data-teaching-progress],[data-workspace-action="teaching-report"]'),noStoredEmptyLog:!Object.hasOwn(getSessionById(currentSessionId),'teachingLog')};
    })()`);
    check(
      "EXISTING_SESSION_READ_ONLY",
      locked.view &&
        locked.tabs &&
        locked.panelVisible &&
        locked.writeControls >= 4 &&
        locked.locked &&
        locked.simplePanel &&
        locked.noStoredEmptyLog,
      locked,
    );
    await click(".session-teaching-topic-form button[type=submit]");
    check(
      "VIEWING_DOES_NOT_WRITE",
      protectedBefore ===
        (await evaluate("(" + protectedValues.toString() + ")()")) &&
        !Object.hasOwn(
          await evaluate("getSessionById(" + JSON.stringify(ids.session) + ")"),
          "teachingLog",
        ),
    );
    await click("[data-workspace-action=session-toggle-edit]");
    await wait(
      "document.querySelector('.session-workspace').dataset.sessionMode==='edit'",
    );
    const typeTopic = (value) =>
        evaluate(
          "(()=>{const input=document.querySelector('.session-teaching-topic-form').elements.title;input.value=" +
            JSON.stringify(value) +
            ";input.dispatchEvent(new Event('input',{bubbles:true}))})()",
        ),
      submitTopic = async (value) => {
        await typeTopic(value);
        await click(".session-teaching-topic-submit");
      },
      submitNote = async (value) => {
        await evaluate(
          "(()=>{const form=document.querySelector('.session-teaching-note-form');form.elements.note.value=" +
            JSON.stringify(value) +
            ";form.elements.note.dispatchEvent(new Event('input',{bubbles:true}))})()",
        );
        await click(".session-teaching-note-submit");
      },
      captureTopicNodes = () =>
        evaluate(
          `globalThis.__teachingRetainedNodes=[...document.querySelectorAll('.session-teaching-topic')].map(row=>({row,id:row.dataset.teachingTopicId,controls:[...row.querySelectorAll('input,button')]}));true`,
        ),
      checkTopicNodes = async (action) => {
        const observed = await evaluate(`(() => {
          const before=globalThis.__teachingRetainedNodes,current=[...document.querySelectorAll('.session-teaching-topic')];
          return {rows:before.length,retainedRows:before.filter((item,index)=>item.row.isConnected&&current[index]===item.row&&item.row.dataset.teachingTopicId===item.id).length,controls:before.reduce((count,item)=>count+item.controls.length,0),retainedControls:before.reduce((count,item)=>count+item.controls.filter((control,index)=>control.isConnected&&item.row.querySelectorAll('input,button')[index]===control).length,0)};
        })()`);
        check(
          action + "_RETAINS_TOPIC_NODES",
          observed.rows > 0 &&
            observed.retainedRows === observed.rows &&
            observed.retainedControls === observed.controls,
          observed,
        );
      };
    await cdp("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 900,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await cdp("Emulation.setTouchEmulationEnabled", {
      enabled: true,
      maxTouchPoints: 1,
    });
    await typeTopic("TOPIC_A");
    const point = await evaluate(`(()=>{
      const button=document.querySelector('.session-teaching-topic-submit');
      button.scrollIntoView({block:'center'});
      const rect=button.getBoundingClientRect();
      return {x:rect.left+rect.width/2,y:rect.top+rect.height/2};
    })()`);
    await cdp("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [point],
    });
    await cdp("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await wait(
      "EduTeachingLog.read(getSessionById(currentSessionId)).topics.length===1&&!EduV24.test.getState().busy",
    );
    await cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
    await cdp("Emulation.clearDeviceMetricsOverride");
    await submitTopic("TOPIC_TO_DELETE");
    await wait(
      "EduTeachingLog.read(getSessionById(currentSessionId)).topics.length===2&&!EduV24.test.getState().busy",
    );
    await captureTopicNodes();
    await click("[data-teaching-topic-edit]");
    check(
      "EDIT_REUSES_TOPIC_FORM",
      await evaluate(
        "!!document.querySelector('.session-teaching-topic-form').dataset.topicId&&document.querySelector('.session-teaching-topic-form').elements.title.value==='TOPIC_A'",
      ),
    );
    await submitTopic(title);
    await wait(
      "EduTeachingLog.read(getSessionById(currentSessionId)).topics[0].title===" +
        JSON.stringify(title) +
        "&&!EduV24.test.getState().busy",
    );
    await checkTopicNodes("RENAME");
    await click("[data-teaching-topic-toggle]");
    await wait(
      "EduTeachingLog.read(getSessionById(currentSessionId)).topics[0].done===true&&!EduV24.test.getState().busy",
    );
    await checkTopicNodes("TOGGLE");
    await evaluate(
      "globalThis.__teachingOriginalConfirm=window.confirm;window.confirm=()=>true;document.querySelectorAll('[data-teaching-topic-delete]')[1].click()",
    );
    await wait(
      "EduTeachingLog.read(getSessionById(currentSessionId)).topics.length===1&&!EduV24.test.getState().busy",
    );
    await evaluate(
      "window.confirm=globalThis.__teachingOriginalConfirm;delete globalThis.__teachingOriginalConfirm",
    );
    await captureTopicNodes();
    await submitNote(note);
    await wait(
      "EduTeachingLog.read(getSessionById(currentSessionId)).note===" +
        JSON.stringify(note) +
        "&&!EduV24.test.getState().busy",
    );
    await checkTopicNodes("NOTE_SAVE");
    await evaluate("delete globalThis.__teachingRetainedNodes");
    const expected = await savedLog(ids.session);
    check(
      "CRUD_DONE_NOTE_AND_ESCAPING",
      expected.topics.length === 1 &&
        expected.topics[0].title === title &&
        expected.topics[0].done === true &&
        expected.note === note &&
        (await evaluate(
          "!globalThis.__teachingXss&&!document.querySelector('.session-teaching img,.session-teaching script')",
        )),
      expected,
    );
    check(
      "ATTENDANCE_GRADES_ROSTER_UNCHANGED",
      protectedBefore ===
        (await evaluate("(" + protectedValues.toString() + ")()")),
    );
    await evaluate("EduV24.test.failNextWrite()");
    await submitNote(note + "\nRETAIN_FAILED_DRAFT");
    await wait(
      "!EduV24.test.getState().busy&&!!document.querySelector('[data-teaching-feedback]:not([hidden])')",
    );
    const noteFailure = await evaluate(
      "({stored:EduTeachingLog.read(getSessionById(currentSessionId)).note,input:document.querySelector('.session-teaching-note-form').elements.note.value,editable:!document.querySelector('.session-teaching-note-form').elements.note.disabled})",
    );
    check(
      "FAILED_NOTE_ROLLS_BACK_PRESERVES_DRAFT",
      noteFailure.stored === note &&
        noteFailure.input === note + "\nRETAIN_FAILED_DRAFT" &&
        noteFailure.editable &&
        protectedBefore ===
          (await evaluate("(" + protectedValues.toString() + ")()")),
      noteFailure,
    );
    await submitNote(noteFailure.input);
    await wait(
      "!EduV24.test.getState().busy&&EduTeachingLog.read(getSessionById(currentSessionId)).note===" +
        JSON.stringify(noteFailure.input),
    );
    check(
      "FAILED_NOTE_RETRY_SAVES_EXACTLY",
      (await savedLog(ids.session)).note === noteFailure.input,
    );
    await submitNote(note);
    await wait(
      "!EduV24.test.getState().busy&&EduTeachingLog.read(getSessionById(currentSessionId)).note===" +
        JSON.stringify(note),
    );
    await evaluate("EduV24.test.failNextWrite()");
    await click("[data-teaching-topic-toggle]");
    await wait(
      "!EduV24.test.getState().busy&&!!document.querySelector('[data-teaching-feedback]:not([hidden])')",
    );
    const toggleFailure = await evaluate(
      "({stored:EduTeachingLog.read(getSessionById(currentSessionId)).topics[0].done,checked:document.querySelector('[data-teaching-topic-toggle]').checked,editable:!document.querySelector('[data-teaching-topic-toggle]').disabled})",
    );
    check(
      "FAILED_DONE_ROLLS_BACK_CHECKBOX",
      Object.values(toggleFailure).every(Boolean) &&
        protectedBefore ===
          (await evaluate("(" + protectedValues.toString() + ")()")),
      toggleFailure,
    );
    await click("[data-teaching-topic-toggle]");
    await wait(
      "!EduV24.test.getState().busy&&EduTeachingLog.read(getSessionById(currentSessionId)).topics[0].done===false",
    );
    check(
      "FAILED_DONE_RETRY_SAVES_EXACTLY",
      (await savedLog(ids.session)).topics[0].done === false,
    );
    await click("[data-teaching-topic-toggle]");
    await wait(
      "!EduV24.test.getState().busy&&EduTeachingLog.read(getSessionById(currentSessionId)).topics[0].done===true",
    );
    const guard = await evaluate(`(()=>{
      const form=document.querySelector('.session-teaching-note-form'),input=form.elements.note,saved=input.value,original=window.confirm;let prompted=false;
      input.value='UNSAVED_TEACHING_NOTE';input.dispatchEvent(new Event('input',{bubbles:true}));window.confirm=()=>{prompted=true;return false;};
      try{closeModal();return {prompted,stillOpen:!document.getElementById('modal').classList.contains('hidden'),textRetained:input.value==='UNSAVED_TEACHING_NOTE',storedUntouched:EduTeachingLog.read(getSessionById(currentSessionId)).note===saved};}
      finally{window.confirm=original;input.value=saved;input.dispatchEvent(new Event('input',{bubbles:true}));}
    })()`);
    check(
      "UNSAVED_NOTE_CLOSE_GUARD",
      Object.values(guard).every(Boolean),
      guard,
    );
    await click("[data-teaching-topic-edit]");
    const refreshedDrafts = await evaluate(`(()=>{
      const oldRoot=document.querySelector('.session-workspace'),topic=oldRoot.querySelector('.session-teaching-topic-form'),note=oldRoot.querySelector('.session-teaching-note-form'),topicId=topic.dataset.topicId,topicBaseline=topic.dataset.savedState,noteBaseline=note.dataset.savedState,stored=JSON.stringify(EduTeachingLog.read(getSessionById(currentSessionId))),original=window.confirm;
      const titleDraft='  UNSAVED_REFRESH_TOPIC  ',noteDraft='  UNSAVED_REFRESH_NOTE\\nSecond line  ';let prompts=0;
      topic.elements.title.value=titleDraft;note.elements.note.value=noteDraft;
      for(const field of [topic.elements.title,note.elements.note])field.dispatchEvent(new Event('input',{bubbles:true}));
      window.confirm=()=>{prompts++;return false;};
      try {
        openSessionModal(getSessionById(currentSessionId));
        const root=document.querySelector('.session-workspace'),nextTopic=root.querySelector('.session-teaching-topic-form'),nextNote=root.querySelector('.session-teaching-note-form');
        const result={remounted:root!==oldRoot,noDiscardPrompt:prompts===0,titleRetained:nextTopic.elements.title.value===titleDraft,noteRetained:nextNote.elements.note.value===noteDraft,editingRetained:nextTopic.dataset.topicId===topicId,topicBaselineRetained:nextTopic.dataset.savedState===topicBaseline,noteBaselineRetained:nextNote.dataset.savedState===noteBaseline,bothStillDirty:[nextTopic,nextNote].every(form=>recordEditorState(form)!==form.dataset.savedState),storedUntouched:JSON.stringify(EduTeachingLog.read(getSessionById(currentSessionId)))===stored};
        closeModal();
        result.closeStillGuarded=prompts===1&&!document.getElementById('modal').classList.contains('hidden')&&nextTopic.elements.title.value===titleDraft&&nextNote.elements.note.value===noteDraft;
        return result;
      } finally {
        window.confirm=()=>true;
        const currentTopic=document.querySelector('.session-teaching-topic-form'),currentNote=document.querySelector('.session-teaching-note-form');
        if(currentTopic)currentTopic.querySelector('[data-workspace-action="teaching-topic-cancel"]').click();
        if(currentNote){currentNote.elements.note.value=EduTeachingLog.read(getSessionById(currentSessionId)).note;currentNote.elements.note.dispatchEvent(new Event('input',{bubbles:true}));}
        window.confirm=original;
      }
    })()`);
    check(
      "SAME_SESSION_REFRESH_PRESERVES_TEACHING_DRAFTS_AND_GUARDS",
      Object.values(refreshedDrafts).every(Boolean),
      refreshedDrafts,
    );
    await cdp("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: 0,
      y: 0,
      buttons: 0,
    });
    const settleActions = () =>
      evaluate(
        "(" +
          settleThemePaint.toString() +
          ")({target:document.querySelector('.session-teaching')})",
      );
    for (const width of [320, 390, 768, 1024, 1440]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: false,
      });
      const layout = await evaluate(`(()=>{
        const root=document.querySelector('.session-workspace'),panel=root.querySelector('[data-session-panel="teaching"]'),body=document.getElementById('modalBody'),tabs=[...root.querySelectorAll('[data-session-tab]')],bounds=tabs.map(button=>button.getBoundingClientRect()),buttons=[...panel.querySelectorAll('button')].filter(button=>button.getClientRects().length),title=panel.querySelector('input[name=title]'),note=panel.querySelector('textarea'),topics=[...panel.querySelectorAll('.session-teaching-topic')],titleHeight=title.getBoundingClientRect().height,noteHeight=note.getBoundingClientRect().height;
        const fullBorder=node=>{const style=getComputedStyle(node);return ['Top','Right','Bottom','Left'].every(side=>parseFloat(style['border'+side+'Width'])>0&&style['border'+side+'Style']!=='none');},target=node=>{const box=node.getBoundingClientRect();return box.height>=44&&box.width>=44;};
        const transparent=color=>color==='transparent'||(color.startsWith('rgba(')||color.startsWith('hsla('))&&parseFloat(color.slice(color.lastIndexOf(',')+1))===0||color.includes('/')&&parseFloat(color.slice(color.lastIndexOf('/')+1))===0;
        const topicActionStyles=topics.flatMap(topic=>[...topic.querySelectorAll('.session-teaching-topic-actions button')].map(button=>{const style=getComputedStyle(button);return {background:style.backgroundColor,image:style.backgroundImage,borders:['Top','Right','Bottom','Left'].map(side=>style['border'+side+'Color'])};}));
        body.scrollTop=0;
        return {checks:{fits:body.scrollWidth<=body.clientWidth+1&&[panel,...panel.querySelectorAll('form,label,input,textarea,.session-teaching-topic')].every(node=>node.scrollWidth<=node.clientWidth+1),threeTabs:tabs.length===3&&bounds.every(box=>Math.abs(box.top-bounds[0].top)<=1),tabLabelsFit:tabs.every(button=>button.scrollWidth<=button.clientWidth+1&&[...button.querySelectorAll('span')].every(span=>span.scrollWidth<=span.clientWidth+1)),touchTargets:tabs.every(target)&&buttons.every(target)&&topics.every(topic=>target(topic.querySelector('label'))),compactTitle:titleHeight>=44&&titleHeight<=44.5,compactButtons:buttons.every(button=>button.getBoundingClientRect().height<=44.5),compactNote:note.rows===2&&noteHeight>=72&&noteHeight<=80.5,iosInputFonts:innerWidth>768||[title,note].every(input=>parseFloat(getComputedStyle(input).fontSize)>=16),flatTopics:topics.length>0&&topics.every(topic=>!fullBorder(topic)&&getComputedStyle(topic).boxShadow==='none'),quietTopicActions:topicActionStyles.length===topics.length*2&&topicActionStyles.every(style=>transparent(style.background)&&style.image==='none'&&style.borders.every(transparent)),doneState:topics.every(topic=>topic.dataset.done===String(topic.querySelector('input[type=checkbox]').checked))},geometry:{titleHeight,noteHeight,noteRows:note.rows,buttonHeights:buttons.map(button=>button.getBoundingClientRect().height),inputFonts:[title,note].map(input=>getComputedStyle(input).fontSize),topicActionStyles}};
      })()`);
      check(
        "EDITOR_LAYOUT_" + width,
        Object.values(layout.checks).every(Boolean),
        layout,
      );
      await settleActions();
      const actions = await evaluate(
        "(" + inspectTeachingActions.toString() + ")()",
      );
      check(
        "TEACHING_ACTIONS_" + width,
        Object.values(actions.checks).every(Boolean),
        actions,
      );
      const fieldParity = await evaluate(`(()=>{
        const geometry=selector=>{const el=document.querySelector(selector),style=getComputedStyle(el);return {height:el.getBoundingClientRect().height,font:parseFloat(style.fontSize),radius:parseFloat(style.borderRadius)};};
        showSessionPanel('activity');const activityInput=geometry('.session-entry-form [name=value]'),activityButton=geometry('.session-entry-form button[type=submit]');showSessionPanel('teaching');const teachingInput=geometry('.session-teaching-topic-form [name=title]'),teachingButton=geometry('.session-teaching-topic-form button[type=submit]'),teachingNote=geometry('.session-teaching textarea');
        return {activityInput,activityButton,teachingInput,teachingButton,teachingNote};
      })()`);
      check(
        "EDITOR_COMPACT_FIELD_GEOMETRY_" + width,
        Math.abs(fieldParity.teachingInput.height - 44) <= 0.5 &&
          Math.abs(fieldParity.teachingButton.height - 44) <= 0.5 &&
          Math.abs(
            fieldParity.teachingInput.height -
              fieldParity.teachingButton.height,
          ) <= 0.5 &&
          fieldParity.teachingInput.font >= 16 &&
          fieldParity.activityInput.radius === 5 &&
          fieldParity.teachingInput.radius === 5 &&
          fieldParity.teachingNote.radius === 5,
        fieldParity,
      );
      const shot = await cdp("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(
        path.join(previews, "editor-" + width + ".png"),
        Buffer.from(shot.data, "base64"),
      );
      await click("[data-teaching-topic-edit]");
      const editingLayout = await evaluate(`(()=>{
        const form=document.querySelector('.session-teaching-topic-form'),body=document.getElementById('modalBody'),buttons=[...form.querySelectorAll('button')].filter(button=>button.getClientRects().length),input=form.elements.title;
        return {editing:!!form.dataset.topicId,saveLabel:buttons[0].textContent.trim()==='ذخیره'&&buttons[0].getAttribute('aria-label')==='ذخیره سرفصل',cancelVisible:buttons.length===2,fits:body.scrollWidth<=body.clientWidth+1&&form.scrollWidth<=form.clientWidth+1&&[...form.querySelectorAll('label,button')].every(node=>node.scrollWidth<=node.clientWidth+1),compactField:Math.abs(input.getBoundingClientRect().height-44)<=0.5,touchTargets:buttons.every(button=>{const box=button.getBoundingClientRect();return box.height>=44&&box.height<=44.5&&box.width>=44;}),labelsFit:buttons.every(button=>button.scrollWidth<=button.clientWidth+1)};
      })()`);
      check(
        "EDITOR_EDIT_FORM_LAYOUT_" + width,
        Object.values(editingLayout).every(Boolean),
        editingLayout,
      );
      await click("[data-workspace-action=teaching-topic-cancel]");
      await wait(
        "!document.querySelector('.session-teaching-topic-form').dataset.topicId",
      );
    }
    const previousTheme = await evaluate(`(()=>{
      const root=document.documentElement;
      const previous=root.getAttribute('data-theme');
      root.dataset.theme='dark';
      return previous;
    })()`);
    try {
      await settleActions();
      const darkActions = await evaluate(
        "(" + inspectTeachingActions.toString() + ")()",
      );
      check(
        "DARK_TEACHING_ACTIONS",
        Object.values(darkActions.checks).every(Boolean),
        darkActions,
      );
    } finally {
      await evaluate(`(()=>{
        const theme=${JSON.stringify(previousTheme)},root=document.documentElement;
        if(theme===null)root.removeAttribute('data-theme');
        else root.dataset.theme=theme;
      })()`);
    }
    const backup = await evaluate("EduV24.snapshotInstallation()"),
      backupRow = backup.stores.records.find(
        (record) =>
          record.workspace === ids.second &&
          record.logical === "session:" + ids.session,
      );
    check(
      "FULL_BACKUP_CONTAINS_LOG",
      JSON.stringify(backupRow.value.teachingLog) === JSON.stringify(expected),
    );
    fs.writeFileSync(
      path.join(previews, "teaching-backup.json"),
      JSON.stringify(backup, null, 2),
    );
    await require("./browser-ready.cjs")(env);
    await evaluate(
      "openSessionModal(getSessionById(" +
        JSON.stringify(ids.session) +
        "));showSessionPanel('teaching')",
    );
    check(
      "RELOAD_RETAINS_LOG_RELOCKS",
      JSON.stringify(await savedLog(ids.session)) ===
        JSON.stringify(expected) &&
        (await evaluate(
          "document.querySelector('.session-workspace').dataset.sessionMode==='view'&&document.querySelector('.session-teaching-note-form').elements.note.disabled",
        )),
    );
    await evaluate(
      "(async()=>{closeModal();EduV24.previewFullBackup(" +
        JSON.stringify(backup) +
        ");document.getElementById('fullRestoreConfirmed').checked=true;await EduV24.restoreFullBackup();await EduV24.test.settle();closeModal();openSessionModal(getSessionById(" +
        JSON.stringify(ids.session) +
        "));showSessionPanel('teaching')})()",
    );
    check(
      "FULL_BACKUP_RESTORE_RETAINS_LOG",
      JSON.stringify(await savedLog(ids.session)) ===
        JSON.stringify(expected) &&
        protectedBefore ===
          (await evaluate("(" + protectedValues.toString() + ")()")),
    );
    await openReportTab();
    const navigation = await evaluate(`(()=>{
      const buttons=[...document.querySelectorAll('.report-navigation [data-legacy-click-arg2]')],keys=buttons.map(button=>button.dataset.legacyClickArg2),filters=[...document.querySelectorAll('[data-teaching-report-filter]')],range=EduAcademicYear.range(db.settings.academicYear);
      return {order:keys.indexOf('teaching')>=0&&keys.indexOf('teaching')<keys.indexOf('karnameh'),label:buttons[keys.indexOf('teaching')].querySelector('.report-tab-label')?.textContent.trim()==='دبیر',selected:state.view==='reports'&&state.reportTab==='teaching',defaults:filters.length===5&&filters.every(control=>control.value===''),explicitGeneration:!document.querySelector('#teachingReportOutput .teaching-report'),dates:filters.filter(control=>['from','to'].includes(control.dataset.teachingReportFilter)).length===2&&filters.filter(control=>['from','to'].includes(control.dataset.teachingReportFilter)).every(control=>control.min===range.start&&control.max===range.end),projectShamsiPicker:filters.filter(control=>['from','to'].includes(control.dataset.teachingReportFilter)).every(control=>control.dataset.shamsiApplied==='1'&&control.nextElementSibling?.dataset.gregorianTarget==='true'),noSessionAction:!document.querySelector('[data-workspace-action=teaching-report],[data-workspace-action=teaching-report-back]')};
    })()`);
    check(
      "REPORT_MAIN_NAV_ORDER_AND_YEAR_LIMITS",
      Object.values(navigation).every(Boolean),
      navigation,
    );
    check(
      "REPORT_OBSOLETE_SUBMENUS_REMOVED",
      await evaluate(`(()=>{
        const app=document.getElementById('app'),obsoleteKeys=['comprehensive','lessonReport'];
        return !app.querySelector('.report-extra,[data-legacy-click="reports-comprehensive:2"],[data-legacy-click="reports-comprehensive:3"]')&&!app.textContent.includes('گزارش‌های دیگر')&&[...app.querySelectorAll('[data-legacy-click-arg2]')].every(control=>!obsoleteKeys.includes(control.dataset.legacyClickArg2));
      })()`),
    );
    for (const obsoleteTab of ["comprehensive", "lessonReport"]) {
      await evaluate(
        "state.reportTab=" + JSON.stringify(obsoleteTab) + ";render()",
      );
      check(
        "REPORT_OBSOLETE_ROUTE_FALLS_BACK_" + obsoleteTab,
        await evaluate(`(()=>{
          const app=document.getElementById('app'),selected=app.querySelector('.report-navigation [aria-current="page"]');
          return state.reportTab==='daily'&&selected?.dataset.legacyClickArg2==='daily'&&!!app.querySelector('.periodic-controls')&&!app.querySelector('.report-extra,[data-legacy-click="reports-comprehensive:2"],[data-legacy-click="reports-comprehensive:3"]');
        })()`),
      );
    }
    await click(".report-navigation [data-legacy-click-arg2=teaching]");
    await wait("!!document.querySelector('.teaching-report-controls')");
    await generateReport();
    const defaultReport = await evaluate(
      "(()=>{const report=document.querySelector('#teachingReportOutput .teaching-report');return {allLessons:report.textContent.includes('PRIVATE_OTHER_LESSON')&&report.textContent.includes('HISTORY_LESSON_TOPIC'),currentYearScope:report.textContent.includes('1405-1406')&&!report.textContent.includes('PRIVATE_OTHER_TERM'),currentYear:!report.textContent.includes('PRIVATE_OTHER_YEAR'),noScores:!report.textContent.includes('PRIVATE_GRADE_NOTE'),explicitScope:document.querySelectorAll('.teaching-report-table tbody tr').length===3};})()",
    );
    check(
      "REPORT_DEFAULT_ALL_LESSONS_SELECTED_TERM_ONLY",
      Object.values(defaultReport).every(Boolean),
      defaultReport,
    );
    const lessonGroups = await evaluate(`(()=>{
      const report=document.querySelector('#teachingReportOutput .teaching-report'),groups=[...report.querySelectorAll('details.teaching-report-lesson-group')],rows=[...report.querySelectorAll('.teaching-report-table tbody tr')];
      const selected=groups.find(group=>group.textContent.includes('HISTORY_LESSON_TOPIC'));
      const result={twoGroups:groups.length===2,closedByDefault:groups.every(group=>!group.open),firstDayOnlyPerLesson:groups.every(group=>[...group.querySelectorAll('details.teaching-report-day')].every((day,index)=>day.open===(index===0))),allPeriodsGrouped:rows.length===3&&groups.reduce((sum,group)=>sum+group.querySelectorAll('.teaching-report-table tbody tr').length,0)===3,noSummaryCards:!report.querySelector('.teaching-report-summary'),noOverviewTable:!report.querySelector('.teaching-report-overview,.teaching-report-lessons'),coverageAfterActions:report.querySelector('.teaching-report-actions').nextElementSibling?.classList.contains('teaching-report-coverage')};
      if(!selected)return {...result,independentToggle:false,visibleContent:false,canCollapse:false};
      selected.querySelector(':scope > summary').click();
      result.independentToggle=selected.open&&groups.filter(group=>group!==selected).every(group=>!group.open);
      result.visibleContent=selected.querySelector('.teaching-report-lesson-body').getBoundingClientRect().height>0&&selected.querySelectorAll('.teaching-report-table tbody tr').length===2;
      selected.querySelector(':scope > summary').click();
      result.canCollapse=groups.every(group=>!group.open);
      return result;
    })()`);
    check(
      "REPORT_LESSON_GROUPS_DEFAULT_COLLAPSE_AND_TOGGLE",
      Object.values(lessonGroups).every(Boolean),
      lessonGroups,
    );
    await reportFilter("schoolId", ids.school);
    check(
      "SCHOOL_FILTER_INVALIDATES_OUTPUT_AND_RESETS_CHILDREN",
      await evaluate(
        "!document.querySelector('#teachingReportOutput .teaching-report')&&document.querySelector('[data-teaching-report-filter=classId]').value===''&&document.querySelector('[data-teaching-report-filter=lessonId]').value===''",
      ),
    );
    await reportFilter("classId", ids.a);
    await reportFilter("lessonId", ids.a + "_lesson");
    await reportFilter("classId", ids.b);
    check(
      "CLASS_FILTER_RESETS_LESSON_AND_LIMITS_OPTIONS",
      await evaluate(
        "document.querySelector('[data-teaching-report-filter=lessonId]').value===''&&!!document.querySelector('[data-teaching-report-filter=lessonId] option[value=" +
          ids.b +
          "_lesson]')&&!document.querySelector('[data-teaching-report-filter=lessonId] option[value=" +
          ids.a +
          "_lesson]')",
      ),
    );
    await reportFilter("lessonId", ids.b + "_lesson");
    await reportFilter("schoolId", "");
    check(
      "SCHOOL_CHANGE_CLEARS_EXISTING_CHILD_SELECTIONS",
      await evaluate(
        "document.querySelector('[data-teaching-report-filter=classId]').value===''&&document.querySelector('[data-teaching-report-filter=lessonId]').value===''",
      ),
    );
    await reportFilter("schoolId", ids.school);
    await reportFilter("classId", ids.a);
    await reportFilter("lessonId", ids.a + "_lesson");
    await reportFilter("from", "2026-11-03");
    await reportFilter("to", "2026-11-03");
    await generateReport();
    check(
      "REPORT_DATE_RANGE_IS_INCLUSIVE_AND_SCOPED",
      await evaluate(
        "document.querySelector('.teaching-report').textContent.includes('HISTORY_LESSON_TOPIC')&&!document.querySelector('.teaching-report').textContent.includes('TOPIC_EDITED')&&document.querySelectorAll('.teaching-report-table tbody tr').length===1",
      ),
    );
    for (const [id, from, to] of [
      ["REVERSED", "2026-11-04", "2026-11-03"],
      ["OUTSIDE_YEAR", "2025-11-03", "2026-11-03"],
    ]) {
      await reportFilter("from", from);
      await reportFilter("to", to);
      await click("[data-workspace-action=teaching-report-generate]");
      await wait(
        "!!document.querySelector('[data-teaching-report-error],#teachingReportError')?.textContent.trim()",
      );
      check(
        "REPORT_REJECTS_" + id + "_RANGE",
        await evaluate(
          "!document.querySelector('#teachingReportOutput .teaching-report')&&!document.querySelector('[data-teaching-report-error],#teachingReportError').hidden",
        ),
      );
    }
    await scopeReport();
    const report = await evaluate(
      "(()=>{const report=document.querySelector('.teaching-report');return {selectedTopic:report.textContent.includes(" +
        JSON.stringify(title) +
        "),selectedNote:report.textContent.includes(" +
        JSON.stringify(note) +
        "),history:report.textContent.includes('HISTORY_LESSON_TOPIC')&&report.textContent.includes('HISTORY_LESSON_NOTE'),scoped:!report.textContent.includes('PRIVATE_'),escaped:!report.querySelector('img,script')&&!globalThis.__teachingXss,teacherShown:!!report.querySelector('p.teaching-report-teacher bdi'),noStudentData:db.schools.flatMap(school=>school.classes.flatMap(classroom=>classroom.students)).every(student=>!report.textContent.includes(student.name)),currentYearScope:report.textContent.includes('1405-1406')};})()",
    );
    check(
      "REPORT_SCOPE_PRIVACY_ESCAPING",
      Object.values(report).every(Boolean),
      report,
    );
    check(
      "REPORT_SCOPED_LESSON_GROUP_CLOSED_WITH_COMPLETE_EVIDENCE",
      await evaluate(`(()=>{
        const groups=[...document.querySelectorAll('#teachingReportOutput details.teaching-report-lesson-group')];
        return groups.length===1&&!groups[0].open&&groups[0].querySelectorAll('.teaching-report-table tbody tr').length===2&&groups[0].querySelectorAll('.teaching-report-note[data-period]').length===2&&!groups[0].closest('.teaching-report').querySelector('.teaching-report-summary,.teaching-report-overview,.teaching-report-lessons');
      })()`),
    );
    const dayGroups = await evaluate(`(()=>{
      const group=document.querySelector('#teachingReportOutput details.teaching-report-lesson-group'),days=[...group.querySelectorAll('.teaching-report-day')],sessions=[getSessionById(${JSON.stringify(ids.session)}),getSessionById(${JSON.stringify(ids.history)})],dates=[...new Set(sessions.map(session=>session.date))].sort(),periodTitles=['زنگ اول','زنگ دوم'];
      return {twoOrderedDays:days.length===2&&days.length===dates.length&&days.every((day,index)=>day.querySelector('.teaching-report-day-heading time')?.dateTime===dates[index]),nativeDisclosures:days.every(day=>day.tagName==='DETAILS'&&!!day.querySelector(':scope > summary.teaching-report-day-heading')&&!!day.querySelector(':scope > .teaching-report-day-body')),firstDayOnly:days.every((day,index)=>day.open===(index===0)),allPeriodsRetained:days.reduce((sum,day)=>sum+new Set([...day.querySelectorAll('.teaching-report-table tbody tr')].map(row=>Number(row.dataset.period))).size,0)===sessions.length,correctDayEvidence:days.every((day,index)=>{
        const expected=sessions.filter(session=>session.date===dates[index]),heading=day.querySelector('.teaching-report-day-heading'),tables=[...day.querySelectorAll('table.teaching-report-table')],table=tables[0],rows=table?[...table.querySelectorAll('tbody tr')]:[],notesBoxes=[...day.querySelectorAll('.teaching-report-notes')],notes=[...day.querySelectorAll('.teaching-report-note[data-period]')];
        return tables.length===1&&table.querySelectorAll('thead tr > th').length===4&&[...table.querySelectorAll('thead tr > th')].every((cell,index)=>cell.textContent.trim()===['ردیف','زنگ','سرفصل','وضعیت'][index])&&!!table.querySelector('col.teaching-report-index-col')&&!!(heading.compareDocumentPosition(table)&Node.DOCUMENT_POSITION_FOLLOWING)&&notesBoxes.length===1&&notesBoxes[0].querySelector(':scope > h5').textContent.includes('یادداشت‌های روز')&&notes.every(note=>note.parentElement===notesBoxes[0])&&rows.every((row,rowIndex)=>row.querySelector('td.teaching-report-index')?.textContent.trim()===(rowIndex+1).toLocaleString('fa-IR')&&row.querySelector('td.teaching-report-period')&&!row.querySelector('[rowspan]')&&(!rowIndex||Number(row.dataset.period)>=Number(rows[rowIndex-1].dataset.period)))&&expected.every(session=>{
          const log=EduTeachingLog.read(session),entries=rows.filter(row=>Number(row.dataset.period)===session.period),note=notes.find(entry=>Number(entry.dataset.period)===session.period);
          return entries.length===Math.max(1,log.topics.length)&&entries.every(row=>row.querySelector('td.teaching-report-period').textContent.trim()===periodTitles[session.period]&&row.querySelector('td.teaching-report-period').dataset.tone===String(session.period))&&log.topics.every(topic=>entries.some(row=>row.textContent.includes(topic.title)))&&(!log.note.trim()||!!note&&note.querySelector('h6').textContent.trim()===periodTitles[session.period]&&note.querySelector('p').textContent===log.note);
        })&&notes.every((note,noteIndex)=>!!(table.compareDocumentPosition(note)&Node.DOCUMENT_POSITION_FOLLOWING)&&(!noteIndex||Number(note.dataset.period)>=Number(notes[noteIndex-1].dataset.period)));
      })};
    })()`);
    check(
      "REPORT_DAYS_ORDER_AND_SESSION_EVIDENCE",
      Object.values(dayGroups).every(Boolean),
      dayGroups,
    );
    await click(
      "#teachingReportOutput details.teaching-report-lesson-group > summary",
    );
    await wait(
      "!!document.querySelector('#teachingReportOutput details.teaching-report-lesson-group[open]')",
    );
    check(
      "REPORT_FIRST_DAY_VISIBLE_OTHERS_COLLAPSED",
      await evaluate(`(()=>{
        const days=[...document.querySelectorAll('#teachingReportOutput details.teaching-report-day')];
        return days.length===2&&days[0].open&&!days[1].open&&days[0].querySelector('.teaching-report-day-body').getBoundingClientRect().height>0&&days[1].querySelector('.teaching-report-day-body').getBoundingClientRect().height===0&&days.every(day=>day.querySelector(':scope > summary').getBoundingClientRect().height>=44);
      })()`),
    );
    for (const width of [320, 390, 1440]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await evaluate(
        "document.querySelector('.teaching-report').scrollIntoView({block:'start'})",
      );
      const shot = await cdp("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(
        path.join(previews, "report-default-days-" + width + ".png"),
        Buffer.from(shot.data, "base64"),
      );
    }
    await click(
      "#teachingReportOutput details.teaching-report-day:nth-of-type(2) > summary",
    );
    await wait(
      "[...document.querySelectorAll('#teachingReportOutput details.teaching-report-day')].every(day=>day.open)",
    );
    for (const width of [320, 390, 768, 1024, 1440]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: false,
      });
      const fits = await evaluate(
        "(()=>{const body=document.getElementById('app'),report=document.querySelector('.teaching-report'),controls=document.querySelector('.teaching-report-controls');return document.documentElement.scrollWidth<=innerWidth+1&&body.scrollWidth<=body.clientWidth+1&&[report,controls,...controls.querySelectorAll('input,select,button,label'),...report.querySelectorAll('table,td,th,p,li')].every(node=>node.scrollWidth<=node.clientWidth+1);})()",
      );
      check("REPORT_LAYOUT_" + width, fits);
      const coverageLayout = await evaluate(`(() => {
        const report = document.querySelector('.teaching-report');
        const cards = [...report.querySelectorAll('.teaching-report-lesson-summary > div')];
        const all = [...report.querySelectorAll('.teaching-report-coverage,.teaching-report-lesson-summary,.teaching-report-teacher'), ...cards];
        return {twoCoverageCards: report.querySelectorAll('[data-teaching-coverage]').length === 2, fourLessonCards: cards.length === 4, fits: all.every(node => node.scrollWidth <= node.clientWidth + 1), equalRow: cards.every(node => Math.abs(node.getBoundingClientRect().top - cards[0].getBoundingClientRect().top) < 1)};
      })()`);
      check(
        "REPORT_COVERAGE_LAYOUT_" + width,
        Object.values(coverageLayout).every(Boolean),
        coverageLayout,
      );
      const dayToggle = await evaluate(`(()=>{
        const days=[...document.querySelectorAll('#teachingReportOutput details.teaching-report-day')],summary=days[1].querySelector(':scope > summary'),firstBody=days[0].querySelector('.teaching-report-day-body'),body=days[1].querySelector('.teaching-report-day-body');
        const initial=days.every(day=>day.open);summary.click();
        const independentlyCollapsed=days[0].open&&!days[1].open&&firstBody.getBoundingClientRect().height>0&&body.getBoundingClientRect().height===0;
        summary.click();
        return {initial,independentlyCollapsed,reopened:days.every(day=>day.open)&&body.getBoundingClientRect().height>0,headingsFit:days.every(day=>{const heading=day.querySelector(':scope > summary'),bounds=heading.getBoundingClientRect();return bounds.height>=44&&heading.scrollWidth<=heading.clientWidth+1&&!!heading.querySelector('.teaching-report-day-chevron');})};
      })()`);
      check(
        "REPORT_DAY_DISCLOSURE_TOGGLE_" + width,
        Object.values(dayToggle).every(Boolean),
        dayToggle,
      );
      const groupLayout = await evaluate(`(()=>{
        const group=document.querySelector('#teachingReportOutput details.teaching-report-lesson-group'),summary=group.querySelector(':scope > summary'),body=group.querySelector('.teaching-report-lesson-body'),bounds=summary.getBoundingClientRect();
        const days=[...body.querySelectorAll('.teaching-report-day')],outlined=node=>{const style=getComputedStyle(node);return ['Top','Right','Bottom','Left'].every(side=>parseFloat(style['border'+side+'Width'])>=1&&style['border'+side+'Style']!=='none');};
        return {opened:group.open,summaryTouchTarget:bounds.height>=44,summaryFits:summary.scrollWidth<=summary.clientWidth+1&&[...summary.querySelectorAll('strong,small,span,bdi')].every(node=>node.scrollWidth<=node.clientWidth+1),bodyFits:body.scrollWidth<=body.clientWidth+1,outlinedDays:days.length===2&&days.every(outlined),visibleDayTables:[...body.querySelectorAll('table.teaching-report-table')].length===2&&[...body.querySelectorAll('table.teaching-report-table')].every(table=>table.getBoundingClientRect().height>0),visibleNotes:[...body.querySelectorAll('.teaching-report-note[data-period]')].length===2&&[...body.querySelectorAll('.teaching-report-note[data-period]')].every(note=>note.getBoundingClientRect().height>0&&note.scrollWidth<=note.clientWidth+1),oneNotesBoxPerDay:days.every(day=>day.querySelectorAll('.teaching-report-notes').length===1&&[...day.querySelectorAll('.teaching-report-note[data-period]')].every(note=>{const style=getComputedStyle(note);return !outlined(note)&&style.boxShadow==='none';})),visibleDayHeadings:[...body.querySelectorAll('.teaching-report-day-heading')].length===2&&[...body.querySelectorAll('.teaching-report-day-heading')].every(heading=>heading.getBoundingClientRect().height>0&&heading.scrollWidth<=heading.clientWidth+1)};
      })()`);
      check(
        "REPORT_LESSON_GROUP_LAYOUT_" + width,
        Object.values(groupLayout).every(Boolean),
        groupLayout,
      );
      const reportNavigation = await evaluate(`(()=>{
        const buttons=[...document.querySelectorAll('.report-navigation>button')],bounds=buttons.map(button=>button.getBoundingClientRect()),controls=[...document.querySelectorAll('.teaching-report-controls input,.teaching-report-controls select,.teaching-report-controls button')].filter(control=>control.getClientRects().length);
        return {sixTabs:buttons.length===6,sameRow:bounds.every(box=>Math.abs(box.top-bounds[0].top)<=1),touchTargets:bounds.every(box=>box.height>=44),labelsFit:buttons.every(button=>button.scrollWidth<=button.clientWidth+1&&[...button.querySelectorAll('span')].every(span=>span.scrollWidth<=span.clientWidth+1)),filterTargets:controls.length>=6&&controls.every(control=>control.getBoundingClientRect().height>=44&&control.getBoundingClientRect().height<=52)};
      })()`);
      check(
        "REPORT_NAV_FILTER_GEOMETRY_" + width,
        Object.values(reportNavigation).every(Boolean),
        reportNavigation,
      );
      const reportControls = await evaluate(`(()=>{
        const report=document.querySelector('.teaching-report'),buttons=[...report.querySelectorAll('.teaching-report-actions>button')],bounds=buttons.map(button=>button.getBoundingClientRect()),captionHidden=[...report.querySelectorAll('caption')].every(caption=>{const style=getComputedStyle(caption),box=caption.getBoundingClientRect();return style.display==='none'||style.position==='absolute'&&box.width<=1&&box.height<=1&&(style.clip!=='auto'||style.clipPath!=='none');}),heading=report.querySelector('thead th'),headingStyle=getComputedStyle(heading),bodyCellStyles=[...report.querySelectorAll('tbody th')].map(cell=>getComputedStyle(cell));
        const palette=document.createElement('i');palette.style.cssText='display:none;background:var(--theme-nav);color:var(--theme-nav-ink)';report.append(palette);
        const expected=getComputedStyle(palette),graphiteHeader=headingStyle.backgroundColor===expected.backgroundColor&&headingStyle.color===expected.color,whiteHeaderInk=headingStyle.color==='rgb(255, 255, 255)';palette.remove();
        const indexHeaderRange=document.createRange();indexHeaderRange.selectNodeContents(heading);
        const indexHeaderSingleLine=indexHeaderRange.getClientRects().length===1,indexColumnWideEnough=heading.getBoundingClientRect().width>=(innerWidth<=600?40:52)-0.5;
        const levels=['details.teaching-report-lesson-group > summary','.teaching-report-day-heading','.teaching-report-notes > h5'].map(selector=>getComputedStyle(report.querySelector(selector)).backgroundColor),periodColors=[...report.querySelectorAll('td.teaching-report-period')].map(cell=>getComputedStyle(cell).backgroundColor);
        return {sameRow:buttons.length===2&&bounds.every(box=>Math.abs(box.top-bounds[0].top)<=1),touchTargets:bounds.every(box=>box.height>=44),compactActions:bounds.every(box=>box.height<=88),captionHidden,graphiteHeader,whiteHeaderInk,indexHeaderSingleLine,indexColumnWideEnough,distinctSectionHeaders:new Set(levels).size===3,distinctPeriodColors:periodColors.length===2&&new Set(periodColors).size===2,bodyCellsReadable:bodyCellStyles.length>0&&bodyCellStyles.every(style=>style.backgroundColor!==headingStyle.backgroundColor&&style.color!==headingStyle.color)};
      })()`);
      check(
        "REPORT_COMPACT_READABLE_" + width,
        Object.values(reportControls).every(Boolean),
        reportControls,
      );
      await evaluate("window.scrollTo(0,0)");
      const controlsShot = await cdp("Page.captureScreenshot", {
        format: "png",
      });
      fs.writeFileSync(
        path.join(previews, "report-controls-" + width + ".png"),
        Buffer.from(controlsShot.data, "base64"),
      );
      await evaluate(
        "document.querySelector('.teaching-report').scrollIntoView({block:'start'})",
      );
      const shot = await cdp("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(
        path.join(previews, "report-" + width + ".png"),
        Buffer.from(shot.data, "base64"),
      );
      if (width === 320 || width === 1440) {
        await click(
          "#teachingReportOutput details.teaching-report-lesson-group > summary",
        );
        await wait(
          "!document.querySelector('#teachingReportOutput details.teaching-report-lesson-group[open]')",
        );
        const closedShot = await cdp("Page.captureScreenshot", {
          format: "png",
        });
        fs.writeFileSync(
          path.join(previews, "report-closed-" + width + ".png"),
          Buffer.from(closedShot.data, "base64"),
        );
        await click(
          "#teachingReportOutput details.teaching-report-lesson-group > summary",
        );
        await wait(
          "!!document.querySelector('#teachingReportOutput details.teaching-report-lesson-group[open]')",
        );
      }
    }
    const noteDividerLayouts = [];
    // Exercise a second note's visual separator without changing saved session
    // evidence. Remove this preview before privacy, Excel and print checks.
    await evaluate(`(()=>{
      const note=document.querySelector('#teachingReportOutput .teaching-report-notes > .teaching-report-note[data-period]'),preview=note.cloneNode(true);
      preview.dataset.auditNotePreview='1';preview.dataset.period=String(Number(note.dataset.period)+1);
      preview.querySelector('h6').textContent='زنگ دوم';
      preview.querySelector('p').textContent='تمرین‌های این زنگ بررسی شد. ادامهٔ فعالیت در جلسهٔ بعد.';
      note.parentElement.append(preview);
    })()`);
    try {
      for (const width of [320, 1440]) {
        await cdp("Emulation.setDeviceMetricsOverride", {
          width,
          height: 1000,
          deviceScaleFactor: 1,
          mobile: false,
        });
        const layout = await evaluate(`(()=>{
          const preview=document.querySelector('[data-audit-note-preview]'),first=preview.previousElementSibling,box=preview.parentElement,style=getComputedStyle(preview),firstStyle=getComputedStyle(first),transparent=color=>color==='transparent'||color==='rgba(0, 0, 0, 0)';
          box.scrollIntoView({block:'center'});
          return {width:innerWidth,checks:{oneSharedBox:box.matches('.teaching-report-notes')&&box.querySelectorAll(':scope > .teaching-report-note').length===2,sharedHeading:box.querySelector(':scope > h5').textContent.includes('یادداشت‌های روز'),spacingWithoutSeparator:parseFloat(style.borderBlockStartWidth)===0&&parseFloat(style.paddingBlockStart)>=10,firstHasNoSeparator:parseFloat(firstStyle.borderBlockStartWidth)===0,noIndependentCards:[first,preview].every(note=>{const computed=getComputedStyle(note);return ['Right','Bottom','Left'].every(side=>parseFloat(computed['border'+side+'Width'])===0)&&parseFloat(computed.borderTopLeftRadius)===0&&computed.boxShadow==='none'&&transparent(computed.backgroundColor);}),fits:[box,first,preview,...box.querySelectorAll('h5,h6,p')].every(node=>node.scrollWidth<=node.clientWidth+1)},style:{separator:style.borderBlockStartWidth+' '+style.borderBlockStartStyle+' '+style.borderBlockStartColor,background:style.backgroundColor}};
        })()`);
        noteDividerLayouts.push(layout);
        const dividerShot = await cdp("Page.captureScreenshot", {
          format: "png",
        });
        fs.writeFileSync(
          path.join(previews, "notes-divider-" + width + ".png"),
          Buffer.from(dividerShot.data, "base64"),
        );
      }
    } finally {
      await evaluate(
        "document.querySelectorAll('[data-audit-note-preview]').forEach(note=>note.remove())",
      );
    }
    check(
      "REPORT_SHARED_NOTES_DIVIDER_GEOMETRY",
      noteDividerLayouts.length === 2 &&
        noteDividerLayouts.every((layout) =>
          Object.values(layout.checks).every(Boolean),
        ),
      noteDividerLayouts,
    );
    const periodToneLayouts = [];
    // Display three sample periods only in the report DOM. Saved evidence and
    // the export model retain their original rows throughout this preview.
    await evaluate(`(()=>{
      const original=document.querySelector('#teachingReportOutput .teaching-report-table tbody tr'),titles=['زنگ اول','زنگ دوم','زنگ سوم'],topics=['مرور مفاهیم و پرسش‌های جلسهٔ قبل','آموزش موضوع جدید با مثال عملی','حل تمرین و جمع‌بندی درس'];
      original.dataset.auditPeriodOriginal='1';original.hidden=true;
      for(let period=0;period<3;period++){
        const row=original.cloneNode(true);delete row.dataset.auditPeriodOriginal;row.hidden=false;row.dataset.auditPeriodPreview='1';row.dataset.period=String(period);
        row.querySelector('td.teaching-report-index').textContent=(period+1).toLocaleString('fa-IR');
        const cell=row.querySelector('td.teaching-report-period');cell.dataset.tone=String(period);cell.textContent=titles[period];row.cells[2].textContent=topics[period];
        original.parentElement.append(row);
      }
    })()`);
    try {
      for (const width of [320, 1440]) {
        await cdp("Emulation.setDeviceMetricsOverride", {
          width,
          height: 1000,
          deviceScaleFactor: 1,
          mobile: false,
        });
        const layout = await evaluate(`(()=>{
          const rows=[...document.querySelectorAll('[data-audit-period-preview]')],table=rows[0].closest('table'),periods=rows.map(row=>row.querySelector('td.teaching-report-period')),colors=periods.map(cell=>getComputedStyle(cell).backgroundColor);
          const probes=[],palette=[];
          try{for(let tone=0;tone<12;tone++){const row=document.createElement('tr'),cell=document.createElement('td');row.style.display='none';cell.className='teaching-report-period';cell.dataset.tone=String(tone);row.append(cell);table.tBodies[0].append(row);probes.push(row);palette.push(getComputedStyle(cell).backgroundColor);}}
          finally{probes.forEach(row=>row.remove());}
          // Compare each row to itself: alternating topic-cell stripes are
          // independent of a period's tone and must remain unchanged.
          const ordinaryColors=()=>rows.map(row=>[0,2,3].map(index=>getComputedStyle(row.cells[index]).backgroundColor)),before=ordinaryColors();
          let after,changedPeriodColors;
          try{periods.forEach((cell,index)=>cell.dataset.tone=String(index+3));after=ordinaryColors();changedPeriodColors=periods.map(cell=>getComputedStyle(cell).backgroundColor);}
          finally{periods.forEach((cell,index)=>cell.dataset.tone=String(index));}
          const opaque=color=>{if(color==='transparent')return false;if(color.includes('/'))return parseFloat(color.slice(color.lastIndexOf('/')+1))>=0.999;if(color.startsWith('rgba(')||color.startsWith('hsla('))return parseFloat(color.slice(color.lastIndexOf(',')+1))>=0.999;return true;};
          table.closest('.teaching-report-day').scrollIntoView({block:'center'});
          return {width:innerWidth,checks:{threePeriods:rows.length===3&&rows.every((row,index)=>row.dataset.period===String(index)&&periods[index].dataset.tone===String(index)),threeSoftColors:new Set(colors).size===3&&colors.every(color=>color!=='transparent'&&color!=='rgba(0, 0, 0, 0)'),allTwelveColorsDistinct:palette.length===12&&new Set(palette).size===12,allTwelveColorsOpaque:palette.every(opaque),onlyPeriodColumnChanges:JSON.stringify(before)===JSON.stringify(after)&&changedPeriodColors.every((color,index)=>color!==colors[index]),fits:[table,...rows,...rows.flatMap(row=>[...row.cells])].every(node=>node.scrollWidth<=node.clientWidth+1)},colors,palette,ordinaryColorsBefore:before,ordinaryColorsAfter:after,changedPeriodColors};
        })()`);
        periodToneLayouts.push(layout);
        const toneShot = await cdp("Page.captureScreenshot", { format: "png" });
        fs.writeFileSync(
          path.join(previews, "period-tones-" + width + ".png"),
          Buffer.from(toneShot.data, "base64"),
        );
      }
    } finally {
      await evaluate(`(()=>{
        document.querySelectorAll('[data-audit-period-preview]').forEach(row=>row.remove());
        const original=document.querySelector('[data-audit-period-original]');if(original){original.hidden=false;delete original.dataset.auditPeriodOriginal;}
      })()`);
    }
    check(
      "REPORT_PERIOD_TONES_ONLY_STYLE_THE_PERIOD_COLUMN",
      periodToneLayouts.length === 2 &&
        periodToneLayouts.every((layout) =>
          Object.values(layout.checks).every(Boolean),
        ),
      periodToneLayouts,
    );
    await click("[data-workspace-action=teaching-report-excel]");
    for (
      let attempt = 0;
      attempt < 160 &&
      !fs.readdirSync(previews).some((file) => file.endsWith(".xlsx"));
      attempt++
    )
      await delay(50);
    const excelFile = fs
        .readdirSync(previews)
        .find((file) => file.endsWith(".xlsx")),
      workbook = excelFile
        ? require("./xlsx-reader.cjs")(path.join(previews, excelFile))
        : null,
      excelValues = workbook
        ? workbook.sheets.flatMap((sheet) =>
            sheet.rows.flatMap((row) => Object.values(row.cells)),
          )
        : [],
      excelText = JSON.stringify(workbook);
    check(
      "REPORT_ACTUAL_XLSX",
      !!workbook &&
        excelValues.includes(title) &&
        excelValues.includes(note) &&
        excelValues.includes("HISTORY_LESSON_TOPIC") &&
        !excelText.includes("PRIVATE_"),
      { file: excelFile, sheets: workbook?.sheets.length },
    );
    await evaluate(
      "document.querySelectorAll('#teachingReportOutput details.teaching-report-day[open]').forEach(day=>day.querySelector(':scope > summary').click())",
    );
    await click(
      "#teachingReportOutput details.teaching-report-lesson-group > summary",
    );
    await wait(
      "!document.querySelector('#teachingReportOutput details.teaching-report-lesson-group[open]')",
    );
    await evaluate(
      "globalThis.__EDU_PRINT_TEST__=true;document.querySelector('.teaching-report [data-workspace-action=print]').click()",
    );
    await wait("!!document.querySelector('#printRoot .teaching-report')");
    check(
      "REPORT_PRINT_EXPANDS_CLOSED_DAYS_WITHOUT_TOGGLING_SOURCE",
      await evaluate(`(()=>{
        const report=document.querySelector('#printRoot .teaching-report');
        return !document.querySelector('#teachingReportOutput details.teaching-report-day[open]')&&report.querySelectorAll('section.teaching-report-day[data-print-expanded=true]').length===2&&!report.querySelector('details.teaching-report-day');
      })()`),
    );
    await evaluate(
      "delete globalThis.__EDU_PRINT_TEST__;addEventListener('beforeprint',()=>{const report=document.querySelector('#printRoot .teaching-report');globalThis.__teachingNativePrint=!!report&&!report.querySelector('input,textarea,select,button,form')&&!report.textContent.includes('PRIVATE_');},{once:true})",
    );
    await printMediaReady();
    const print = await evaluate(
      "(()=>{const report=document.querySelector('#printRoot .teaching-report');return {whitePaper:getComputedStyle(document.body).backgroundColor==='rgb(255, 255, 255)',noInputs:!document.querySelector('#printRoot input,#printRoot textarea,#printRoot select,#printRoot button,#printRoot form'),noObsoleteSummaries:!report.querySelector('.teaching-report-summary,.teaching-report-overview,.teaching-report-lessons'),closedScreenGroups:!document.querySelector('#teachingReportOutput details.teaching-report-lesson-group[open]'),allPrintedTablesVisible:[...report.querySelectorAll('table.teaching-report-table')].length===2&&[...report.querySelectorAll('table.teaching-report-table')].every(table=>table.getBoundingClientRect().height>0),allPrintedNotesVisible:[...report.querySelectorAll('.teaching-report-note[data-period]')].length===2&&[...report.querySelectorAll('.teaching-report-note[data-period]')].every(note=>note.getBoundingClientRect().height>0),allPrintedDaysVisible:[...report.querySelectorAll('.teaching-report-day-heading')].length===2&&[...report.querySelectorAll('.teaching-report-day-heading')].every(heading=>heading.getBoundingClientRect().height>0),allContent:report.textContent.includes(" +
        JSON.stringify(title) +
        ")&&report.textContent.includes(" +
        JSON.stringify(note) +
        ")&&report.textContent.includes('HISTORY_LESSON_TOPIC'),private:!report.textContent.includes('PRIVATE_')};})()",
    );
    const pdf = await cdp("Page.printToPDF", {
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: false,
    });
    fs.writeFileSync(
      path.join(previews, "teaching-report.pdf"),
      Buffer.from(pdf.data, "base64"),
    );
    check(
      "REPORT_GUARDED_NATIVE_PRINT",
      Object.values(print).every(Boolean) &&
        (await evaluate("globalThis.__teachingNativePrint===true")),
      print,
    );
    await cdp("Emulation.setEmulatedMedia", { media: "" });
    await evaluate(
      "document.getElementById('printRoot')?.remove();document.getElementById('printPageStyle')?.remove()",
    );
    await evaluate(
      "openSessionModal(getSessionById(" +
        JSON.stringify(ids.session) +
        "));showSessionPanel('teaching')",
    );
    await wait("!!document.querySelector('.session-workspace')");
    check(
      "REPORT_DOES_NOT_UNLOCK_STORED_SESSION",
      await evaluate(
        "document.querySelector('.session-workspace').dataset.sessionMode==='view'&&document.querySelector('[data-session-tab=teaching]').getAttribute('aria-pressed')==='true'&&!document.querySelector('[data-session-panel=teaching]').hidden",
      ),
    );
    check(
      "FINAL_NO_GRADE_OR_ATTENDANCE_MUTATION",
      protectedBefore ===
        (await evaluate("(" + protectedValues.toString() + ")()")) &&
        JSON.stringify(await savedLog(ids.session)) ===
          JSON.stringify(expected),
    );
    const stress = structuredClone(backup),
      stressRecord = stress.stores.records.find(
        (record) =>
          record.workspace === ids.second &&
          record.logical === "session:" + ids.session,
      ),
      stressEnd = "STRESS_NOTE_END_SENTINEL";
    stressRecord.value.teachingLog = {
      topics: Array.from({ length: 80 }, (_, index) => ({
        id: "stress-topic-" + index,
        title:
          "STRESS_TOPIC_" +
          (index + 1) +
          " — تمرین راه‌اندازی شبکه و بررسی تنظیمات IP، خطاهای اتصال و عیب‌یابی عملی",
        done: index % 2 === 0,
      })),
      note:
        Array.from(
          { length: 55 },
          (_, index) =>
            "STRESS_NOTE_" +
            (index + 1) +
            " — نکته‌های تدریس، تمرین شبکه و موارد مهم برای آزمون عملی",
        ).join("\n") +
        "\n" +
        stressEnd,
    };
    await evaluate(
      "(async()=>{closeModal();EduV24.previewFullBackup(" +
        JSON.stringify(stress) +
        ");document.getElementById('fullRestoreConfirmed').checked=true;await EduV24.restoreFullBackup();await EduV24.test.settle();closeModal();openSessionModal(getSessionById(" +
        JSON.stringify(ids.session) +
        "));showSessionPanel('teaching')})()",
    );
    await openReportTab();
    await scopeReport();
    check(
      "STRESS_SCREEN_ALL_TOPICS_AND_NOTE",
      await evaluate(
        "document.querySelectorAll('.teaching-report-table tbody tr').length===81&&[...document.querySelectorAll('.teaching-report-day')].every(day=>[...day.querySelectorAll('.teaching-report-table tbody tr')].every((row,index)=>row.querySelector('td.teaching-report-index')?.textContent.trim()===(index+1).toLocaleString('fa-IR')))&&document.querySelector('.teaching-report').textContent.includes('STRESS_TOPIC_80')&&document.querySelector('.teaching-report').textContent.includes(" +
          JSON.stringify(stressEnd) +
          ")",
      ),
    );
    check(
      "STRESS_SCREEN_LESSON_GROUPS_CLOSED",
      await evaluate(
        "document.querySelectorAll('#teachingReportOutput details.teaching-report-lesson-group').length===1&&!document.querySelector('#teachingReportOutput details.teaching-report-lesson-group[open]')",
      ),
    );
    await evaluate(
      "globalThis.__EDU_PRINT_TEST__=true;document.querySelector('.teaching-report [data-workspace-action=print]').click()",
    );
    await wait("!!document.querySelector('#printRoot .teaching-report')");
    await evaluate("delete globalThis.__EDU_PRINT_TEST__");
    await printMediaReady();
    const stressPrint = await evaluate(
      "(()=>{const root=document.querySelector('#printRoot .teaching-report'),rows=[...root.querySelectorAll('.teaching-report-table tbody tr')];return {whitePaper:getComputedStyle(document.body).backgroundColor==='rgb(255, 255, 255)',noObsoleteSummaries:!root.querySelector('.teaching-report-summary,.teaching-report-overview,.teaching-report-lessons'),rows:rows.length,visibleRows:rows.every(row=>getComputedStyle(row).display==='table-row'&&row.getBoundingClientRect().height>0),closedScreenGroups:!document.querySelector('#teachingReportOutput details.teaching-report-lesson-group[open]'),allPrintedNotesVisible:[...root.querySelectorAll('.teaching-report-note[data-period]')].length===2&&[...root.querySelectorAll('.teaching-report-note[data-period]')].every(note=>note.getBoundingClientRect().height>0&&note.querySelector('p').getBoundingClientRect().height>0),allPrintedDaysVisible:[...root.querySelectorAll('.teaching-report-day-heading')].length===2&&[...root.querySelectorAll('.teaching-report-day-heading')].every(heading=>heading.getBoundingClientRect().height>0),finalTopic:root.textContent.includes('STRESS_TOPIC_80'),finalNote:root.textContent.includes(" +
        JSON.stringify(stressEnd) +
        "),private:!root.textContent.includes('PRIVATE_'),noInputs:!root.querySelector('input,textarea,select,button,form')};})()",
    );
    check(
      "STRESS_PRINT_ALL_TOPICS_AND_NOTE",
      stressPrint.rows === 81 &&
        Object.entries(stressPrint)
          .filter(([key]) => key !== "rows")
          .every(([, value]) => value),
      stressPrint,
    );
    check(
      "STRESS_PRINT_PRESERVES_FIRST_DAY_ONLY_ON_SCREEN",
      await evaluate(
        "[...document.querySelectorAll('#teachingReportOutput details.teaching-report-day')].every((day,index)=>day.open===(index===0))&&!document.querySelector('#printRoot details.teaching-report-day')",
      ),
    );
    check(
      "STRESS_PRINT_PENDING_TOPICS",
      await evaluate(`(() => {
      const printed = document.querySelector('#printRoot .teaching-report-pending');
      const live = document.querySelector('#teachingReportOutput details.teaching-report-pending');
      const rows = [...(printed?.querySelectorAll('li') || [])];
      return !!printed && printed.dataset.printExpanded === 'true' && rows.length === 40 && rows.every(row => row.getBoundingClientRect().height > 0) && !!live && !live.open;
    })()`),
    );
    const stressPdfFile = path.join(previews, "teaching-stress.pdf"),
      stressPdf = await cdp("Page.printToPDF", {
        printBackground: true,
        preferCSSPageSize: true,
        displayHeaderFooter: false,
      });
    fs.writeFileSync(stressPdfFile, Buffer.from(stressPdf.data, "base64"));
    const stressRaster = require("./pdf-raster.cjs").rasterizePdf(
      stressPdfFile,
      path.join(previews, "stress-raster"),
      1200,
    );
    fs.writeFileSync(
      path.join(previews, "stress-raster.json"),
      JSON.stringify(stressRaster, null, 2),
    );
    check(
      "STRESS_NATIVE_MULTIPAGE_PDF",
      stressRaster.pageCount >= 2 &&
        stressRaster.pageCount <= 20 &&
        stressRaster.pages.every((page) => page.ink.inkPixels > 100),
      {
        file: stressPdfFile,
        pages: stressRaster.pageCount,
        finalPage: stressRaster.pages.at(-1)?.file,
      },
    );
    check(
      "STRESS_NO_GRADE_OR_ATTENDANCE_MUTATION",
      protectedBefore ===
        (await evaluate("(" + protectedValues.toString() + ")()")),
    );
    await cdp("Emulation.setEmulatedMedia", { media: "" });
    const rosterRepair = structuredClone(backup),
      rosterRepairRecord = rosterRepair.stores.records.find(
        (record) =>
          record.workspace === ids.second &&
          record.logical === "session:" + ids.session,
      );
    rosterRepairRecord.value.roster = [];
    rosterRepairRecord.value.attendance = {};
    rosterRepairRecord.value.scores = [];
    await evaluate(
      "(async()=>{document.getElementById('printRoot')?.remove();document.getElementById('printPageStyle')?.remove();closeModal();EduV24.previewFullBackup(" +
        JSON.stringify(rosterRepair) +
        ");document.getElementById('fullRestoreConfirmed').checked=true;await EduV24.restoreFullBackup();await EduV24.test.settle();closeModal();openSessionModal(getSessionById(" +
        JSON.stringify(ids.session) +
        "))})()",
    );
    const expectedRoster = await evaluate(
        "snapshotRoster(getClassObj(" +
          JSON.stringify(ids.school) +
          "," +
          JSON.stringify(ids.a) +
          "))",
      ),
      repairPeersBefore = JSON.parse(
        await evaluate("(" + protectedValues.toString() + ")()"),
      ).filter((row) => row[1] !== ids.session);
    check(
      "TEACHING_PLAN_ALLOWS_LOCKED_ROSTER_REPAIR",
      await evaluate(
        "!!document.querySelector('[data-workspace-action=session-restore-roster]')&&document.querySelector('[data-workspace-action=session-restore-roster]').disabled&&EduAttendanceReminders.isEmptySession(getSessionById(currentSessionId))===false",
      ),
    );
    await click("[data-session-tab=attendance]");
    await click("[data-workspace-action=session-toggle-edit]");
    await wait(
      "document.querySelector('.session-workspace').dataset.sessionMode==='edit'",
    );
    await evaluate(
      "globalThis.__teachingOriginalConfirm=window.confirm;window.confirm=()=>true;document.querySelector('[data-workspace-action=session-restore-roster]').click()",
    );
    await wait(
      "!EduV24.test.getState().busy&&getSessionById(currentSessionId).roster.length===" +
        expectedRoster.length,
    );
    await evaluate(
      "window.confirm=globalThis.__teachingOriginalConfirm;delete globalThis.__teachingOriginalConfirm",
    );
    const repairedSnapshot = await evaluate("EduV24.snapshotInstallation()"),
      repairedSession = repairedSnapshot.stores.records.find(
        (record) =>
          record.workspace === ids.second &&
          record.logical === "session:" + ids.session,
      ).value,
      repairPeersAfter = JSON.parse(
        await evaluate("(" + protectedValues.toString() + ")()"),
      ).filter((row) => row[1] !== ids.session);
    check(
      "ROSTER_REPAIR_PRESERVES_TEACHING_AND_NO_FALSE_ATTENDANCE",
      JSON.stringify(repairedSession.roster) ===
        JSON.stringify(expectedRoster) &&
        JSON.stringify(repairedSession.teachingLog) ===
          JSON.stringify(expected) &&
        Object.keys(repairedSession.attendance).length === 0 &&
        repairedSession.scores.length === 0 &&
        JSON.stringify(repairPeersAfter) ===
          JSON.stringify(repairPeersBefore) &&
        (await evaluate(
          "EduAttendanceReminders.isEmptySession(getSessionById(currentSessionId))===false",
        )),
      {
        roster: repairedSession.roster.length,
        attendance: repairedSession.attendance,
        scores: repairedSession.scores.length,
        teachingLog: repairedSession.teachingLog,
      },
    );
  } finally {
    console.log("Session teaching previews: " + previews);
    await cdp("Emulation.setEmulatedMedia", { media: "" });
    await cdp("Emulation.clearDeviceMetricsOverride");
    await cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
    await cdp("Browser.setDownloadBehavior", { behavior: "default" });
    await evaluate(
      "(async()=>{if(globalThis.__teachingOriginalConfirm)window.confirm=globalThis.__teachingOriginalConfirm;delete globalThis.__teachingOriginalConfirm;delete globalThis.__EDU_PRINT_TEST__;document.getElementById('printRoot')?.remove();document.getElementById('printPageStyle')?.remove();const confirmBefore=window.confirm;window.confirm=()=>true;try{closeModal();}finally{window.confirm=confirmBefore;}EduV24.previewFullBackup(" +
        JSON.stringify(original) +
        ");document.getElementById('fullRestoreConfirmed').checked=true;await EduV24.restoreFullBackup();await EduV24.test.settle()})()",
    );
  }
}

module.exports = run;
if (require.main === module)
  require("./data-integrity.cjs")
    .main({ stage: "session-teaching", runExtra: run })
    .catch((error) => {
      console.error(error.stack || String(error));
      process.exitCode = 2;
    });
