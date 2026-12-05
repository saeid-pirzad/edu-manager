"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");

async function seedTeachingFixture() {
  const fixture = await EduV24.snapshotInstallation(),
    ids = { ...globalThis.__reportSurfaceIds },
    row = fixture.stores.records.find(
      (record) =>
        record.workspace === ids.second &&
        record.logical.startsWith("session:") &&
        record.value.classId === ids.a,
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
      );
  await require("./browser-ready.cjs")(env);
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
    const submitTopic = async (value) => {
        await evaluate(
          "(()=>{const form=document.querySelector('.session-teaching-topic-form');form.elements.title.value=" +
            JSON.stringify(value) +
            ";form.elements.title.dispatchEvent(new Event('input',{bubbles:true}));form.requestSubmit()})()",
        );
      },
      submitNote = async (value) => {
        await evaluate(
          "(()=>{const form=document.querySelector('.session-teaching-note-form');form.elements.note.value=" +
            JSON.stringify(value) +
            ";form.elements.note.dispatchEvent(new Event('input',{bubbles:true}));form.requestSubmit()})()",
        );
      };
    await submitTopic("TOPIC_A");
    await wait(
      "EduTeachingLog.read(getSessionById(currentSessionId)).topics.length===1&&!EduV24.test.getState().busy",
    );
    await submitTopic("TOPIC_TO_DELETE");
    await wait(
      "EduTeachingLog.read(getSessionById(currentSessionId)).topics.length===2&&!EduV24.test.getState().busy",
    );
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
    await click("[data-teaching-topic-toggle]");
    await wait(
      "EduTeachingLog.read(getSessionById(currentSessionId)).topics[0].done===true&&!EduV24.test.getState().busy",
    );
    await evaluate(
      "globalThis.__teachingOriginalConfirm=window.confirm;window.confirm=()=>true;document.querySelectorAll('[data-teaching-topic-delete]')[1].click()",
    );
    await wait(
      "EduTeachingLog.read(getSessionById(currentSessionId)).topics.length===1&&!EduV24.test.getState().busy",
    );
    await evaluate(
      "window.confirm=globalThis.__teachingOriginalConfirm;delete globalThis.__teachingOriginalConfirm",
    );
    await submitNote(note);
    await wait(
      "EduTeachingLog.read(getSessionById(currentSessionId)).note===" +
        JSON.stringify(note) +
        "&&!EduV24.test.getState().busy",
    );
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
      const fieldParity = await evaluate(`(()=>{
        const geometry=selector=>{const el=document.querySelector(selector),style=getComputedStyle(el);return {height:el.getBoundingClientRect().height,font:parseFloat(style.fontSize),radius:parseFloat(style.borderRadius)};};
        showSessionPanel('activity');const activityInput=geometry('.session-entry-form [name=value]'),activityButton=geometry('.session-entry-form button[type=submit]');showSessionPanel('teaching');const teachingInput=geometry('.session-teaching-topic-form [name=title]'),teachingButton=geometry('.session-teaching-topic-form button[type=submit]');
        return {activityInput,activityButton,teachingInput,teachingButton};
      })()`);
      check(
        "EDITOR_COMPACT_FIELD_GEOMETRY_" + width,
        Math.abs(fieldParity.teachingInput.height - 44) <= 0.5 &&
          Math.abs(fieldParity.teachingButton.height - 44) <= 0.5 &&
          Math.abs(
            fieldParity.teachingInput.height -
              fieldParity.teachingButton.height,
          ) <= 0.5 &&
          fieldParity.teachingInput.font >= 16,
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
        return {editing:!!form.dataset.topicId,cancelVisible:buttons.length===2,fits:body.scrollWidth<=body.clientWidth+1&&form.scrollWidth<=form.clientWidth+1&&[...form.querySelectorAll('label,button')].every(node=>node.scrollWidth<=node.clientWidth+1),compactField:Math.abs(input.getBoundingClientRect().height-44)<=0.5,touchTargets:buttons.every(button=>{const box=button.getBoundingClientRect();return box.height>=44&&box.height<=44.5&&box.width>=44;}),labelsFit:buttons.every(button=>button.scrollWidth<=button.clientWidth+1)};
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
      "(()=>{const report=document.querySelector('#teachingReportOutput .teaching-report');return {allLessons:report.textContent.includes('PRIVATE_OTHER_LESSON')&&report.textContent.includes('HISTORY_LESSON_TOPIC'),currentTerm:report.textContent.includes('ترم دوم')&&!report.textContent.includes('PRIVATE_OTHER_TERM'),currentYear:!report.textContent.includes('PRIVATE_OTHER_YEAR'),noScores:!report.textContent.includes('PRIVATE_GRADE_NOTE'),explicitScope:document.querySelectorAll('.teaching-report-session').length===3};})()",
    );
    check(
      "REPORT_DEFAULT_ALL_LESSONS_SELECTED_TERM_ONLY",
      Object.values(defaultReport).every(Boolean),
      defaultReport,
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
        "document.querySelector('.teaching-report').textContent.includes('HISTORY_LESSON_TOPIC')&&!document.querySelector('.teaching-report').textContent.includes('TOPIC_EDITED')&&document.querySelectorAll('.teaching-report-session').length===1",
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
        "),history:report.textContent.includes('HISTORY_LESSON_TOPIC')&&report.textContent.includes('HISTORY_LESSON_NOTE'),scoped:!report.textContent.includes('PRIVATE_'),escaped:!report.querySelector('img,script')&&!globalThis.__teachingXss,noStudentData:db.schools.flatMap(school=>school.classes.flatMap(classroom=>classroom.students)).every(student=>!report.textContent.includes(student.name)),currentTerm:report.textContent.includes('ترم دوم')};})()",
    );
    check(
      "REPORT_SCOPE_PRIVACY_ESCAPING",
      Object.values(report).every(Boolean),
      report,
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
        return {sameRow:buttons.length===2&&bounds.every(box=>Math.abs(box.top-bounds[0].top)<=1),touchTargets:bounds.every(box=>box.height>=44),compactActions:bounds.every(box=>box.height<=88),captionHidden,bodyCellsReadable:bodyCellStyles.length>0&&bodyCellStyles.every(style=>style.backgroundColor!==headingStyle.backgroundColor&&style.color!==headingStyle.color)};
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
    }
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
      "globalThis.__EDU_PRINT_TEST__=true;document.querySelector('.teaching-report [data-workspace-action=print]').click()",
    );
    await wait("!!document.querySelector('#printRoot .teaching-report')");
    await evaluate(
      "delete globalThis.__EDU_PRINT_TEST__;addEventListener('beforeprint',()=>{const report=document.querySelector('#printRoot .teaching-report');globalThis.__teachingNativePrint=!!report&&!report.querySelector('input,textarea,select,button,form')&&!report.textContent.includes('PRIVATE_');},{once:true})",
    );
    await cdp("Emulation.setEmulatedMedia", { media: "print" });
    const print = await evaluate(
      "(()=>{const report=document.querySelector('#printRoot .teaching-report');return {whitePaper:getComputedStyle(document.body).backgroundColor==='rgb(255, 255, 255)',noInputs:!document.querySelector('#printRoot input,#printRoot textarea,#printRoot select,#printRoot button,#printRoot form'),allContent:report.textContent.includes(" +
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
        "document.querySelectorAll('.teaching-report-table tbody tr').length===81&&document.querySelector('.teaching-report').textContent.includes('STRESS_TOPIC_80')&&document.querySelector('.teaching-report').textContent.includes(" +
          JSON.stringify(stressEnd) +
          ")",
      ),
    );
    await evaluate(
      "globalThis.__EDU_PRINT_TEST__=true;document.querySelector('.teaching-report [data-workspace-action=print]').click()",
    );
    await wait("!!document.querySelector('#printRoot .teaching-report')");
    await evaluate("delete globalThis.__EDU_PRINT_TEST__");
    await cdp("Emulation.setEmulatedMedia", { media: "print" });
    const stressPrint = await evaluate(
      "(()=>{const root=document.querySelector('#printRoot .teaching-report'),rows=[...root.querySelectorAll('.teaching-report-table tbody tr')];return {whitePaper:getComputedStyle(document.body).backgroundColor==='rgb(255, 255, 255)',rows:rows.length,visibleRows:rows.every(row=>getComputedStyle(row).display==='table-row'&&row.getBoundingClientRect().height>0),finalTopic:root.textContent.includes('STRESS_TOPIC_80'),finalNote:root.textContent.includes(" +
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
