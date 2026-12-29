"use strict";

const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  { main } = require("./data-integrity.cjs");

// Synthetic data only: a current-year directory with a long unit label, large
// counts, a plain session and a session owned by the other term.
async function seedLessonSessions(withPagination = false) {
  const year = EduAcademicYear.current(),
    today = todayISO(),
    shift = (offset) => {
      const value = new Date(today + "T00:00:00Z");
      value.setUTCDate(value.getUTCDate() + offset);
      return value.toISOString().slice(0, 10);
    },
    ids = {
      first: "compact-session-first",
      second: "compact-session-second",
      school: "compact-session-school",
      classroom: "compact-session-class",
      lesson: "compact-session-lesson",
      current: "compact-session-today",
      plain: "compact-session-yesterday",
      peer: "compact-session-peer",
      module: "compact-session-module",
      unit: "compact-session-unit",
    },
    students = Array.from({ length: 150 }, (_, index) => ({
      id: "compact-session-student-" + index,
      name: "هنرجوی مصنوعی " + index,
      code: String(index + 1).padStart(3, "0"),
    })),
    moduleName = "پودمان آزمایشی طراحی و تولید محتوای چندرسانه‌ای",
    unitName =
      'واحد یادگیری با نام بلند و عبارت <b data-audit-unsafe>آزمایشی</b> & "ویژه"',
    data = EduV24.normalizeDB({
      ...defaultDB(),
      settings: {
        ...defaultDB().settings,
        academicYear: year,
        password: "",
      },
      schools: [
        {
          id: ids.school,
          name: "هنرستان مصنوعی جلسات جمع‌وجور",
          classes: [
            {
              id: ids.classroom,
              name: "کلاس مصنوعی جلسات",
              students,
              archivedStudents: [],
              lessons: [
                {
                  id: ids.lesson,
                  name: "درس مصنوعی نمایش جلسات",
                  gradeMode: "standard",
                  gradingPolicy: {
                    ...EduPolicy.defaults("modular", year),
                    confirmed: true,
                    code: "COMPACT-SESSION-TEST",
                  },
                  kardaneshScores: {},
                  poudmans: [
                    {
                      id: ids.module,
                      name: moduleName,
                      podScores: {},
                      units: [
                        {
                          id: ids.unit,
                          name: unitName,
                          unitScores: {},
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
      sessions: [],
      activeDays: [0, 1, 2, 3, 4, 5, 6],
      periods: 2,
      masterSchedule: {},
    }),
    identity = {
      schoolId: ids.school,
      classId: ids.classroom,
      lessonId: ids.lesson,
    },
    meeting = (id, date, period) => ({
      id,
      ...identity,
      date,
      period,
      roster: structuredClone(students),
      attendance: {},
      scores: [],
      poudmanId: null,
      unitId: null,
    }),
    current = meeting(ids.current, today, 1),
    fixture = {
      format: "EduManager.FullBackup",
      version: 3,
      schemaVersion: 27,
      exportedAt: new Date().toISOString(),
      activeWorkspace: ids.first,
      stores: {
        catalog: [],
        records: [],
        events: [],
        backups: [],
        undo: [],
        reports: [],
      },
      reportDrafts: {},
      gradeDrafts: [],
      snapshotNotes: [],
    },
    collect = EduWorkspaceRecords.create({
      clone: structuredClone,
    }).collectRecords;
  current.poudmanId = ids.module;
  current.unitId = ids.unit;
  for (let index = 0; index < students.length; index++)
    current.attendance[students[index].id] =
      index < 125
        ? "present"
        : index < 134
          ? "absent"
          : index < 142
            ? "late:10"
            : "leave";
  current.scores = students.slice(0, 126).map((student) => ({
    studentId: student.id,
    type: "positive",
    value: 1,
    note: "فعالیت مصنوعی",
  }));
  for (let day = 0; day < 7; day++)
    for (let period = 0; period < 2; period++)
      data.masterSchedule[`${day}-${period}-all`] = identity;
  for (const id of [ids.first]) {
    const part = structuredClone(data);
    part.sessions = [
      current,
      meeting(ids.plain, shift(-1), 0),
      meeting(ids.peer, shift(-2), 0),
    ];
    if (withPagination)
      part.sessions.push(
        meeting("compact-session-extra-today", today, 0),
        meeting("compact-session-extra-yesterday", shift(-1), 1),
        meeting("compact-session-extra-earlier", shift(-2), 1),
      );
    fixture.stores.catalog.push({
      id,
      year,
      scope: "academic-year",
      revision: 1,
      closed: false,
      createdAt: fixture.exportedAt,
      updatedAt: fixture.exportedAt,
    });
    for (const [logical, value] of collect(part))
      fixture.stores.records.push({
        key: id + "|" + logical,
        workspace: id,
        logical,
        value,
      });
  }
  ids.second = ids.first;
  closeModal();
  EduV24.previewFullBackup(fixture);
  document.getElementById("fullRestoreConfirmed").checked = true;
  await EduV24.restoreFullBackup();
  await EduV24.test.settle();
  globalThis.__compactSessionIds = ids;
  goSchool(ids.school);
  goClass(ids.classroom);
  goLesson(ids.lesson);
  return { ...ids, year, moduleName, unitName };
}

async function run({ cdp, evaluate, cases, delay }) {
  const directory = fs.mkdtempSync(
      path.join(os.tmpdir(), "edu-lesson-sessions-"),
    ),
    check = (id, pass, observed = {}) =>
      cases.push({
        id: "LESSON_SESSIONS_" + id,
        name: id,
        pass: !!pass,
        observed,
      }),
    wait = async (expression) => {
      for (let attempt = 0; attempt < 200; attempt++) {
        if (await evaluate(expression)) return;
        await delay(30);
      }
      throw Error("Lesson sessions browser wait: " + expression);
    },
    signature = () =>
      evaluate(`(async()=>{
        await EduV24.test.settle();
        const snapshot=await EduV24.snapshotInstallation();
        return JSON.stringify(snapshot.stores);
      })()`),
    navigate = () =>
      evaluate(`(()=>{
        closeModal();const ids=globalThis.__compactSessionIds;
        goSchool(ids.school);goClass(ids.classroom);goLesson(ids.lesson);
      })()`);
  await require("./browser-ready.cjs")({ cdp, evaluate, delay });
  await evaluate("document.getElementById('pwaWelcomeLater')?.click()");
  const original = await evaluate("EduV24.snapshotInstallation()");
  let originalConfirm = false;
  console.log("Compact lesson session previews: " + directory);
  try {
    const fixture = await evaluate("(" + seedLessonSessions.toString() + ")()");
    await wait(
      "document.querySelector('.session-directory')?.dataset.yearScope===" +
        JSON.stringify(fixture.year) +
        "&&document.querySelectorAll('.session-card').length===3",
    );
    const content = await evaluate(`(()=>{
      const cards=[...document.querySelectorAll('.session-directory .session-card')],
        first=cards[0],unit=first.querySelector('.session-unit');
      return {ids:cards.map(card=>{const b=card.querySelector('.session-open');return b.dataset.key||b.dataset.legacyClickArg0}),
        counts:[...first.querySelectorAll('.session-counts b')].map(b=>b.textContent),
        labels:[...first.querySelectorAll('.session-counts>span')].map(b=>b.textContent),
        unit:unit?.textContent,unsafeElements:first.querySelectorAll('[data-audit-unsafe]').length,
        today:!!first.querySelector('.session-today'),
        openNames:cards.map(card=>card.querySelector('.session-open').getAttribute('aria-label')),
        currentDeletes:cards.filter(card=>card.querySelector('.session-delete')).length,
        peerDelete:!!cards[2].querySelector('.session-delete')};
    })()`);
    check(
      "CONTENT_AND_ROUTES",
      JSON.stringify(content.ids) ===
        JSON.stringify([fixture.current, fixture.plain, fixture.peer]) &&
        JSON.stringify(content.counts) ===
          JSON.stringify(
            // The fixture has 125 on-time and 8 late pupils; late is a
            // subset of present, consistent with attendance reports.
            [125 + 8, 9, 8, 8, 126].map((n) => n.toLocaleString("fa-IR")),
          ) &&
        content.labels.every((label) => label.trim().length > 1) &&
        content.unit.includes(fixture.moduleName) &&
        content.unit.includes(fixture.unitName) &&
        content.unsafeElements === 0 &&
        content.today &&
        content.openNames.every((label) => label?.includes("ورود به جلسه")) &&
        content.currentDeletes === 3 &&
        content.peerDelete,
      content,
    );
    const before = await signature();
    for (const width of [
      320, 360, 361, 375, 376, 390, 700, 701, 768, 999, 1000, 1024, 1100, 1101,
      1440,
    ]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: width <= 700,
      });
      await cdp("Emulation.setTouchEmulationEnabled", {
        enabled: width <= 1024,
        maxTouchPoints: 5,
      });
      await delay(70);
      const layout = await evaluate(`(()=>{
        const root=document.querySelector('.session-directory'),
          header=root.querySelector('.session-list-heading'),
          box=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height}},
          inside=(a,b)=>a.left>=b.left-1&&a.right<=b.right+1&&a.top>=b.top-1&&a.bottom<=b.bottom+1,
          overlaps=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1,
          cards=[...root.querySelectorAll('.session-card')].map(card=>{
            const r=box(card),button=card.querySelector('.session-open'),deletion=card.querySelector('.session-delete'),
              bits=[...card.querySelectorAll('.session-date strong,.session-period,.session-counts>span,.session-enter-label,.session-unit')].filter(e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden'),
              b=bits.map(box),d=deletion?box(deletion):null;
            return {rect:r,unit:!!card.querySelector('.session-unit'),button:box(button),delete:d,
              piecesInside:b.every(p=>inside(p,r)),piecesOverlap:b.some((p,i)=>b.slice(i+1).some(q=>overlaps(p,q))),
              deletionOverlap:!!d&&b.some(p=>overlaps(p,d)),
              overflow:card.scrollWidth>card.clientWidth+1,
              counts:[...card.querySelectorAll('.session-counts>span')].map(el=>({rect:box(el),clipped:el.scrollWidth>el.clientWidth+1,font:parseFloat(getComputedStyle(el).fontSize)})),
              label:card.querySelector('.session-enter-label')?.textContent};
          });
        return {width:innerWidth,pageOverflow:document.documentElement.scrollWidth>innerWidth+1,
          root:box(root),header:box(header),rootOverflow:root.scrollWidth>root.clientWidth+1,cards};
      })()`);
      check(
        "COMPACT_LAYOUT_" + width,
        !layout.pageOverflow &&
          !layout.rootOverflow &&
          layout.header.height <= 105 &&
          layout.cards.length === 3 &&
          layout.cards.every(
            (card) =>
              !card.overflow &&
              card.piecesInside &&
              !card.piecesOverlap &&
              !card.deletionOverlap &&
              card.button.height >= 44 &&
              (!card.delete ||
                (card.delete.width >= 44 && card.delete.height >= 44)) &&
              card.counts.length === 5 &&
              card.counts.every(
                (count) => !count.clipped && count.font >= 10,
              ) &&
              card.label?.includes("ورود") &&
              card.rect.height <= (card.unit ? 210 : width <= 700 ? 122 : 112),
          ),
        layout,
      );
      const controls = await evaluate(`(()=>{
        const form=document.querySelector('.session-create-form'),
          period=form.elements.period, style=getComputedStyle(period),
          date=form.querySelector('[data-gregorian-target]'),
          submit=form.querySelector('button[type=submit]'),
          context=document.createElement('canvas').getContext('2d');
        context.font=style.fontSize+' '+style.fontFamily;
        return {available:period.clientWidth-parseFloat(style.paddingInlineStart)-parseFloat(style.paddingInlineEnd),
          needed:Math.max(...['زنگی تعریف نشده','زنگ ۱۲ · ثبت‌شده'].map(text=>context.measureText(text).width)),
          heights:[date,period,submit].map(element=>element.offsetHeight),
          stacked:period.getBoundingClientRect().top>=date.getBoundingClientRect().bottom,
          equalWidths:Math.abs(period.getBoundingClientRect().width-date.getBoundingClientRect().width)<=1,
          overflow:form.scrollWidth>form.clientWidth+1};
      })()`);
      check(
        "SESSION_FORM_PERIOD_SIZE_" + width,
        controls.available >= controls.needed &&
          controls.heights.every(
            (height) => height >= 44 && height === controls.heights[0],
          ) &&
          controls.stacked === width <= 375 &&
          controls.equalWidths &&
          !controls.overflow,
        controls,
      );
      if ([320, 390, 768, 1024, 1440].includes(width)) {
        const shot = await cdp("Page.captureScreenshot", { format: "png" });
        fs.writeFileSync(
          path.join(directory, `lesson-sessions-${width}.png`),
          Buffer.from(shot.data, "base64"),
        );
      }
    }
    check("RESIZING_IS_READ_ONLY", before === (await signature()));
    await evaluate(
      "document.querySelector('.session-card .session-open').click()",
    );
    await wait(
      "!!document.querySelector('#modal:not(.hidden) .session-workspace[data-session-mode=view]')&&currentSessionId===__compactSessionIds.current",
    );
    check(
      "REAL_OPEN_REMAINS_READ_ONLY",
      before === (await signature()) &&
        (await evaluate(
          "document.getElementById('sessDate').disabled&&document.getElementById('sessPeriod').disabled",
        )),
    );
    await navigate();
    await wait("document.querySelectorAll('.session-card').length===3");
    await evaluate(`(()=>{
      globalThis.__compactSessionsOriginalConfirm=window.confirm;
      globalThis.__compactSessionsConfirmations=[];
      window.confirm=message=>{__compactSessionsConfirmations.push(message);return false};
      document.querySelector('.session-card .session-delete').click();
    })()`);
    originalConfirm = true;
    await wait("globalThis.__compactSessionsConfirmations.length===1");
    check(
      "DELETE_CANCEL_PRESERVES_DATA",
      before === (await signature()) &&
        (await evaluate(
          "__compactSessionsConfirmations[0].includes('حذف این جلسه')&&document.querySelectorAll('.session-card').length===3&&document.getElementById('modal').classList.contains('hidden')",
        )),
    );
    await evaluate(`(()=>{
      window.confirm=message=>{__compactSessionsConfirmations.push(message);return true};
      document.querySelector('.session-card .session-delete').click();
    })()`);
    await wait(
      "!db.sessions.some(s=>s.id===__compactSessionIds.current)&&document.querySelectorAll('.session-card').length===2&&!EduV24.test.getState().busy",
    );
    check(
      "DELETE_TARGETS_ONE_SESSION",
      await evaluate(`(async()=>{
        const snapshot=await EduV24.snapshotInstallation(),ids=__compactSessionIds;
        return __compactSessionsConfirmations.length===2&&
          !snapshot.stores.records.some(r=>r.logical==='session:'+ids.current)&&
          snapshot.stores.records.some(r=>r.logical==='session:'+ids.plain)&&
          snapshot.stores.records.some(r=>r.logical==='session:'+ids.peer);
      })()`),
    );
    const beforePeer = await signature();
    await evaluate(
      "window.confirm=globalThis.__compactSessionsOriginalConfirm;[...document.querySelectorAll('.session-open')].find(button=>button.dataset.legacyClickArg0===__compactSessionIds.peer).click()",
    );
    await wait(
      "EduV24.getReportContext().id===__compactSessionIds.second&&currentSessionId===__compactSessionIds.peer&&!!document.querySelector('#modal:not(.hidden) .session-workspace[data-session-mode=view]')",
    );
    check(
      "OLDER_SESSION_OPEN_PRESERVES_YEAR",
      beforePeer === (await signature()),
    );
    check(
      "PREVIEWS",
      fs.readdirSync(directory).filter((name) => name.endsWith(".png"))
        .length === 5,
      { directory },
    );

    await cdp("Emulation.setDeviceMetricsOverride", {
      width: 320,
      height: 760,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await evaluate("(" + seedLessonSessions.toString() + ")(true)");
    await wait(
      "!!document.querySelector('.session-directory[data-year-scope] .session-history-pager')",
    );
    const firstPage = await evaluate(`(()=>{
      const directory=document.querySelector('.session-directory'),
        pager=directory.querySelector('.session-history-pager'),
        buttons=[...pager.querySelectorAll('button')],
        cards=[...directory.querySelectorAll('.session-open')];
      return {ids:cards.map(b=>b.dataset.legacyClickArg0),
        total:directory.querySelector('.lesson-count strong').textContent,
        status:pager.querySelector('[role=status]').textContent,
        disabled:buttons.map(b=>b.disabled),
        fits:pager.scrollWidth<=pager.clientWidth+1&&buttons.every(b=>b.offsetHeight>=44)};
    })()`);
    check(
      "FIRST_PAGE_FIVE_SESSIONS_ON_MOBILE",
      JSON.stringify(firstPage.ids) ===
        JSON.stringify([
          fixture.current,
          "compact-session-extra-today",
          "compact-session-extra-yesterday",
          fixture.plain,
          "compact-session-extra-earlier",
        ]) &&
        firstPage.total === "۶" &&
        firstPage.status === "صفحهٔ ۱ از ۲" &&
        firstPage.disabled[0] &&
        !firstPage.disabled[1] &&
        firstPage.fits,
      firstPage,
    );
    const beforePaging = await signature();
    // Closing the backup dialog schedules focus restoration after rendering.
    await evaluate(
      "new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))",
    );
    const secondPage = await evaluate(`(()=>{
      const originalForm=document.querySelector('.session-create-form');
      originalForm.elements.date.value='2026-10-12';
      document.querySelector('.session-history-pager [data-direction=next]').click();
      const directory=document.querySelector('.session-directory'),
        cards=directory.querySelectorAll('.session-open'),
        pager=directory.querySelector('.session-history-pager'),form=document.querySelector('.session-create-form');
      return { year:directory.dataset.yearScope,
        ids:[...cards].map(button=>button.dataset.legacyClickArg0),
        status:pager.querySelector('[role=status]').textContent,
        nextDisabled:pager.querySelector('[data-direction=next]').disabled,
        focus:document.activeElement?.dataset.direction,
        sameForm:form===originalForm,date:form.elements.date.value };
    })()`);
    check(
      "SECOND_PAGE_PRESERVES_FORM_AND_YEAR",
      secondPage.year === fixture.year &&
        secondPage.ids.length === 1 &&
        secondPage.ids[0] === fixture.peer &&
        secondPage.status === "صفحهٔ ۲ از ۲" &&
        secondPage.nextDisabled &&
        secondPage.focus === "previous" &&
        secondPage.sameForm &&
        secondPage.date === "2026-10-12",
      secondPage,
    );
    await evaluate(
      "document.querySelector('.session-history-pager [data-direction=previous]').click()",
    );
    check(
      "PREVIOUS_PAGE_IS_READ_ONLY",
      (await evaluate(
        "document.querySelector('.session-list').dataset.sessionPage==='0'&&document.querySelectorAll('.session-card').length===5",
      )) && beforePaging === (await signature()),
    );
    await evaluate(
      "document.querySelector('.session-history-pager [data-direction=next]').click();document.querySelector('.session-open').click()",
    );
    await wait(
      "currentSessionId===__compactSessionIds.peer&&!!document.querySelector('#modal:not(.hidden) .session-workspace')",
    );
    await evaluate("closeModal()");
    await wait(
      "document.querySelector('.session-list').dataset.sessionPage==='1'",
    );
    check("OPENS_SESSION_ON_SECOND_PAGE", beforePaging === (await signature()));
    await evaluate(
      "window.confirm=()=>true;document.querySelector('.session-list .session-delete').click()",
    );
    await wait(
      "!db.sessions.some(s=>s.id===__compactSessionIds.peer)&&!EduV24.test.getState().busy&&document.querySelector('.session-directory[data-year-scope] .lesson-count strong')?.textContent==='۵'",
    );
    check(
      "DELETING_LAST_ROW_RETURNS_TO_VALID_PAGE",
      await evaluate(
        "document.querySelector('.session-list').dataset.sessionPage==='0'&&document.querySelectorAll('.session-card').length===5&&!document.querySelector('.session-history-pager')",
      ),
    );
  } catch (error) {
    const state = await evaluate(
      "({context:EduV24.getReportContext(),status:EduV24.test.getState().status})",
    ).catch(() => null);
    console.error("Compact lesson session flow: " + (error.stack || error));
    check("FLOW_COMPLETED", false, {
      error: error.stack || error.message,
      state,
    });
  } finally {
    if (originalConfirm)
      await evaluate(
        "window.confirm=globalThis.__compactSessionsOriginalConfirm;delete globalThis.__compactSessionsOriginalConfirm;delete globalThis.__compactSessionsConfirmations",
      );
    try {
      await require("./browser-ready.cjs")({ cdp, evaluate, delay });
      await evaluate(
        `(async()=>{closeModal();EduV24.previewFullBackup(${JSON.stringify(original)});document.getElementById('fullRestoreConfirmed').checked=true;await EduV24.restoreFullBackup();delete globalThis.__compactSessionIds})()`,
      );
    } catch (error) {
      check("FIXTURE_CLEANUP", false, { error: error.stack || error.message });
    }
    await cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
    await cdp("Emulation.setDeviceMetricsOverride", {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });
  }
}

module.exports = { run };
if (require.main === module)
  main({ stage: "lesson-sessions-compact", runExtra: run }).catch((error) => {
    console.error(error.stack || error.message);
    process.exitCode = 2;
  });
