"use strict";
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  { main } = require("./data-integrity.cjs"),
  { settleThemePaint } = require("./theme-browser.cjs");

async function seedReminders() {
  const year = EduAcademicYear.current(),
    now = todayISO(),
    shift = (offset) => {
      const value = new Date(now + "T00:00:00Z");
      value.setUTCDate(value.getUTCDate() + offset);
      return value.toISOString().slice(0, 10);
    },
    date = shift(-1),
    prior = shift(-2),
    students = [
      { id: "reminder-student-a", name: "هنرجوی آزمایشی اول", code: "001" },
      { id: "reminder-student-b", name: "هنرجوی آزمایشی دوم", code: "002" },
    ],
    data = EduV24.normalizeDB({
      ...defaultDB(),
      settings: {
        ...defaultDB().settings,
        academicYear: year,
        academicTerm: "اول",
        password: "",
      },
      schools: [
        {
          id: "reminder-school",
          name: "هنرستان آزمایشی پیگیری",
          classes: [
            {
              id: "reminder-class",
              name: "یازدهم تصویرسازی آزمایشی",
              students,
              archivedStudents: [],
              lessons: [
                {
                  id: "reminder-lesson",
                  name: "درس آزمایشی رایانه و تصویرسازی",
                  gradeMode: "kardanesh",
                  gradingPolicy: {
                    ...EduPolicy.defaults("dual", year),
                    confirmed: true,
                    code: "REMINDER-TEST",
                  },
                  poudmans: [],
                  kardaneshScores: {},
                },
              ],
            },
          ],
        },
      ],
      activeDays: [0, 1, 2, 3, 4, 5, 6],
      periods: 2,
      sessions: [],
      masterSchedule: {},
    }),
    identity = {
      schoolId: "reminder-school",
      classId: "reminder-class",
      lessonId: "reminder-lesson",
    },
    makeSession = (id, when, period, attendance) => ({
      id,
      ...identity,
      date: when,
      period,
      roster: structuredClone(students),
      attendance,
      scores: [],
      poudmanId: null,
      unitId: null,
    }),
    seed = {
      format: "EduManager.FullBackup",
      version: 2,
      schemaVersion: 26,
      exportedAt: new Date().toISOString(),
      activeWorkspace: "reminder-first",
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
    },
    collect = EduWorkspaceRecords.create({
      clone: structuredClone,
    }).collectRecords;
  for (let day = 0; day < 7; day++)
    for (let bell = 0; bell < 2; bell++)
      data.masterSchedule[`${day}-${bell}-all`] = identity;
  for (const [id, kind, label] of [
    ["reminder-first", "first", "اول"],
    ["reminder-second", "second", "دوم"],
  ]) {
    const part = structuredClone(data);
    part.settings.academicTerm = label;
    part.sessions =
      kind === "first"
        ? [
            makeSession("reminder-incomplete", date, 1, {
              "reminder-student-a": "late:5",
            }),
          ]
        : [
            makeSession("reminder-complete-peer", prior, 0, {
              "reminder-student-a": "present",
              "reminder-student-b": "leave",
            }),
          ];
    seed.stores.catalog.push({
      id,
      year,
      term: label,
      termKind: kind,
      revision: 1,
      closed: false,
      createdAt: seed.exportedAt,
      updatedAt: seed.exportedAt,
    });
    for (const [logical, value] of collect(part))
      seed.stores.records.push({
        key: id + "|" + logical,
        workspace: id,
        logical,
        value,
      });
  }
  closeModal();
  EduV24.previewFullBackup(seed);
  document.getElementById("fullRestoreConfirmed").checked = true;
  await EduV24.restoreFullBackup();
  globalThis.__attendanceFixture = {
    date,
    prior,
    key: [date, 0, identity.schoolId, identity.classId, identity.lessonId].join(
      "|",
    ),
  };
  goSchools();
  return globalThis.__attendanceFixture;
}

function inspectFieldFocusRing(element) {
  const shadow = getComputedStyle(element).boxShadow,
    color = shadow.match(/^rgba?\(([^)]+)\)/)?.[1],
    channels = color?.split(",") || [],
    alpha = !color ? 0 : channels.length === 4 ? Number(channels[3]) : 1,
    lengths = shadow
      .replace(/^rgba?\([^)]+\)\s*/, "")
      .split(/\s+/)
      .map(parseFloat),
    spread = lengths[3] || 0;
  return { shadow, alpha, spread, visible: alpha > 0 && spread >= 3 };
}

function inspectHistoryPageCards() {
  const root = document.querySelector(".attendance-followup-page"),
    panel = root.querySelector(".attendance-followup-panel"),
    rect = (element) => {
      const r = element.getBoundingClientRect();
      return {
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
      };
    },
    inside = (part, box) =>
      part.left >= box.left - 1 &&
      part.right <= box.right + 1 &&
      part.top >= box.top - 1 &&
      part.bottom <= box.bottom + 1,
    overlaps = (a, b) =>
      Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
      Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1,
    rows = [...panel.querySelectorAll(".attendance-reminder-history-item")].map(
      (row) => {
        const box = rect(row),
          style = getComputedStyle(row),
          parts = [
            ...row.querySelectorAll(
              ".attendance-reminder-history-meta,.attendance-reminder-history-identity,.attendance-reminder-school,.attendance-reminder-history-reason,.attendance-reminder-history-actions",
            ),
          ],
          boxes = parts.map(rect),
          buttons = [...row.querySelectorAll("button")];
        return {
          box,
          inside:
            inside(box, rect(panel)) &&
            boxes.every((part) => inside(part, box)),
          overlap: boxes.some((part, index) =>
            boxes.slice(index + 1).some((other) => overlaps(part, other)),
          ),
          clipped: parts.some(
            (part) => part.scrollWidth > part.clientWidth + 1,
          ),
          border: [
            style.borderTopWidth,
            style.borderRightWidth,
            style.borderBottomWidth,
            style.borderLeftWidth,
          ],
          backgrounds: style.backgroundColor,
          reason: !!row.querySelector(
            ".attendance-reminder-history-reason .attendance-cancellation-reason",
          ),
          buttons: buttons.map((button) => ({
            height: rect(button).height,
            inside: inside(rect(button), box),
            disabled: button.disabled,
            clipped: button.scrollWidth > button.clientWidth + 1,
            label: button.textContent.trim(),
            aria: button.getAttribute("aria-label"),
            action: button.dataset.workspaceAction,
            key: button.dataset.key,
            workspace: button.dataset.workspace,
          })),
        };
      },
    ),
    scrollable = [
      panel,
      ...panel.querySelectorAll(
        ".attendance-reminder-history-groups,.attendance-reminder-scroll,.attendance-reminder-items,.attendance-reminder-history-day",
      ),
    ];
  return {
    width: innerWidth,
    overflow:
      document.documentElement.scrollWidth > innerWidth + 1 ||
      root.scrollWidth > root.clientWidth + 1,
    nestedScroll: scrollable.some((element) =>
      ["auto", "scroll"].includes(getComputedStyle(element).overflowY),
    ),
    pending: panel.querySelectorAll(".attendance-reminder-item").length,
    rows,
  };
}

async function run({ cdp, evaluate, cases, delay }) {
  const directory = fs.mkdtempSync(
      path.join(os.tmpdir(), "edu-attendance-reminders-"),
    ),
    reminderViewSource = fs.readFileSync(
      path.join(__dirname, "../src/workspace/sessions/reminder-view.js"),
      "utf8",
    ),
    check = (id, pass, observed) =>
      cases.push({
        id: "ATTENDANCE_REMINDER_" + id,
        name: id,
        pass: !!pass,
        observed,
      }),
    call = (fn) => evaluate("(" + fn.toString() + ")()"),
    wait = async (expression) => {
      for (let attempt = 0; attempt < 150; attempt++) {
        if (await evaluate(expression)) return;
        await delay(30);
      }
      throw Error("Attendance reminder browser wait: " + expression);
    },
    click = (token) =>
      evaluate(
        `document.querySelector('[data-workspace-action="${token}"]').click()`,
      ),
    signature = () =>
      evaluate(`(async()=>{
        const backup=await EduV24.snapshotInstallation();
        return JSON.stringify({data:db,stores:backup.stores,reportDrafts:backup.reportDrafts,gradeDrafts:backup.gradeDrafts});
      })()`),
    checkHistoryPageCards = async (id, expected) => {
      const layout = await call(inspectHistoryPageCards);
      check(
        id,
        !layout.overflow &&
          !layout.nestedScroll &&
          layout.pending === 0 &&
          layout.rows.length === expected &&
          layout.rows.every(
            (row) =>
              row.inside &&
              !row.overlap &&
              !row.clipped &&
              row.reason &&
              row.box.height <= (layout.width <= 600 ? 220 : 160) &&
              row.border.every((width) => width === "1px") &&
              Math.abs(row.box.width - layout.rows[0].box.width) <= 1 &&
              row.backgrounds === layout.rows[0].backgrounds &&
              row.buttons.length === 2 &&
              row.buttons.every(
                (button) =>
                  !button.disabled &&
                  button.inside &&
                  !button.clipped &&
                  button.height >= 44 &&
                  button.key &&
                  button.workspace &&
                  button.aria &&
                  (button.action === "attendance-reminder-reason-edit"
                    ? button.label === "اصلاح علت"
                    : button.label === "بازگرداندن"),
              ),
          ),
        layout,
      );
    },
    setCancellation = (reason = "exam", detail = "") =>
      evaluate(`(()=>{
        const reason=document.getElementById('attendanceCancellationReason'),
          detail=document.getElementById('attendanceCancellationDetail');
        reason.value=${JSON.stringify(reason)};reason.dispatchEvent(new Event('change',{bubbles:true}));
        detail.value=${JSON.stringify(detail)};detail.dispatchEvent(new Event('input',{bubbles:true}));
      })()`),
    reviewLayouts = async (kind) => {
      const before = await signature();
      for (const width of [320, 390, 768, 1024, 1440]) {
        await cdp("Emulation.setDeviceMetricsOverride", {
          width,
          height: 1000,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await delay(100);
        const layout = await evaluate(`(()=>{
          const root=document.querySelector('#modal:not(.hidden) .attendance-reminder-dialog'),
            shell=root.closest('.modal-dialog'),title=document.getElementById('modalTitle'),
            rect=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height}},
            inside=(a,b)=>a.left>=b.left-1&&a.right<=b.right+1&&a.top>=b.top-1&&a.bottom<=b.bottom+1,
            overlaps=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1,
            box=rect(root),shellBox=rect(shell),summary=root.querySelector('.attendance-reminder-summary'),
            meta=summary.querySelector('.attendance-reminder-summary-meta'),
            cards=[...root.querySelectorAll('.attendance-reminder-choice,.attendance-reminder-not-held')],
            buttons=[...root.querySelectorAll('button')].filter(b=>b.getClientRects().length),
            cardLayout=cards.map(card=>{const r=rect(card),parts=[...card.children].filter(e=>e.getClientRects().length).map(rect);return {rect:r,
              inside:parts.every(p=>inside(p,r)),overlap:parts.some((p,i)=>parts.slice(i+1).some(q=>overlaps(p,q))),
              clipped:card.scrollWidth>card.clientWidth+1}}),
            record=root.querySelector('[data-workspace-action=attendance-reminder-record]'),
            notHeld=root.querySelector('[data-workspace-action=attendance-reminder-not-held]'),
            reason=root.querySelector('#attendanceCancellationReason'),detail=root.querySelector('#attendanceCancellationDetail');
          return {width:innerWidth,kind:root.classList.contains('is-${kind}'),
            pageOverflow:document.documentElement.scrollWidth>innerWidth+1,
            modalOverflow:shell.scrollWidth>shell.clientWidth+1,
            rootInside:box.left>=shellBox.left-1&&box.right<=shellBox.right+1,
            title:{text:title.textContent,rect:rect(title),visible:rect(title).height>0&&inside(rect(title),shellBox)},
            summaryMeta:!!meta&&inside(rect(meta),rect(summary)),
            buttons:buttons.map(b=>({action:b.dataset.workspaceAction,rect:rect(b),enabled:!b.disabled,
              inside:inside(rect(b),box),clipped:b.scrollWidth>b.clientWidth+1,
              decorations:b.querySelectorAll('svg,.control-icon').length,
              pseudo:['::before','::after'].map(p=>getComputedStyle(b,p).content)})),
            cards:cardLayout,cardCount:cards.length,
            choiceStacked:cards.length===2&&cardLayout[0].rect.bottom<=cardLayout[1].rect.top+1,
            choiceSideBySide:cards.length===2&&Math.abs(cardLayout[0].rect.top-cardLayout[1].rect.top)<2&&
              !overlaps(cardLayout[0].rect,cardLayout[1].rect),
            hasRecord:!!record,hasNotHeld:!!notHeld,
            cancellationControls:[reason,detail].filter(Boolean).map(e=>({id:e.id,inside:inside(rect(e),box),
              clipped:e.scrollWidth>e.clientWidth+1,height:rect(e).height,label:!!e.labels?.length})),
            reasonRequired:!!reason?.required,detailLimit:detail?.maxLength};
        })()`);
        check(
          "REVIEW_" + kind.toUpperCase() + "_LAYOUT_" + width,
          layout.kind &&
            !layout.pageOverflow &&
            !layout.modalOverflow &&
            layout.rootInside &&
            layout.title.visible &&
            layout.title.text.trim().length > 0 &&
            layout.summaryMeta &&
            layout.hasRecord &&
            layout.hasNotHeld === ["missing", "empty"].includes(kind) &&
            layout.buttons.length >= 2 &&
            layout.buttons.every(
              (b) =>
                b.enabled &&
                b.inside &&
                !b.clipped &&
                b.rect.height >= 44 &&
                (b.action === "close" ||
                  (b.decorations === 0 &&
                    b.pseudo.every((value) =>
                      ["none", "normal", '""'].includes(value),
                    ))),
            ) &&
            layout.cards.every((c) => c.inside && !c.overlap && !c.clipped) &&
            (!["missing", "empty"].includes(kind) ||
              (layout.cardCount === 2 &&
                (width <= 600
                  ? layout.choiceStacked
                  : layout.choiceSideBySide))),
          layout,
        );
        check(
          "REVIEW_" + kind.toUpperCase() + "_CANCELLATION_CONTROLS_" + width,
          ["missing", "empty"].includes(kind)
            ? layout.cancellationControls.length === 2 &&
                layout.reasonRequired &&
                layout.detailLimit === 500 &&
                layout.cancellationControls.every(
                  (control) =>
                    control.inside &&
                    !control.clipped &&
                    control.label &&
                    control.height >= 40,
                )
            : layout.cancellationControls.length === 0,
          layout.cancellationControls,
        );
        await evaluate(
          "document.querySelector('.attendance-reminder-dialog [data-workspace-action=attendance-reminder-record]').focus({preventScroll:true})",
        );
        const expectedFocus = await evaluate(`(()=>{
          const elements=modalFocusableElements(),index=elements.indexOf(document.activeElement);
          const next=elements[index+1];return next?.id||next?.dataset.workspaceAction;
        })()`);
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
        // Inspect the native focus ring after its finite CSS transition.
        await evaluate("(" + settleThemePaint.toString() + ")()");
        const focus = await evaluate(`(()=>{
          const button=document.activeElement,style=getComputedStyle(button);
          return {action:button.id||button.dataset.workspaceAction,inside:!!button.closest('.attendance-reminder-dialog'),
            visible:button.getClientRects().length>0,focusVisible:button.matches(':focus-visible'),
            outline:style.outlineStyle,outlineWidth:parseFloat(style.outlineWidth),
            isField:['SELECT','TEXTAREA'].includes(button.tagName),ring:(${inspectFieldFocusRing.toString()})(button)};
        })()`);
        check(
          "REVIEW_" + kind.toUpperCase() + "_KEYBOARD_" + width,
          focus.action === expectedFocus &&
            focus.inside &&
            focus.visible &&
            focus.focusVisible &&
            ((focus.outline !== "none" && focus.outlineWidth >= 2) ||
              (focus.isField && focus.ring.visible)),
          { expectedFocus, ...focus },
        );
        if (["missing", "empty"].includes(kind)) {
          await evaluate(
            "document.getElementById('attendanceCancellationDetail').focus({preventScroll:true})",
          );
          for (const type of ["keyDown", "keyUp"])
            await cdp("Input.dispatchKeyEvent", {
              type,
              key: "Tab",
              code: "Tab",
              windowsVirtualKeyCode: 9,
            });
          const notHeldFocus = await evaluate(`(()=>{
            const button=document.activeElement,style=getComputedStyle(button);
            return {action:button.dataset.workspaceAction,inside:!!button.closest('.attendance-reminder-dialog'),
              visible:button.getClientRects().length>0,focusVisible:button.matches(':focus-visible'),
              outline:style.outlineStyle,width:parseFloat(style.outlineWidth)};
          })()`);
          check(
            "REVIEW_" +
              kind.toUpperCase() +
              "_NOT_HELD_BUTTON_KEYBOARD_" +
              width,
            notHeldFocus.action === "attendance-reminder-not-held" &&
              notHeldFocus.inside &&
              notHeldFocus.visible &&
              notHeldFocus.focusVisible &&
              notHeldFocus.outline !== "none" &&
              notHeldFocus.width >= 2,
            notHeldFocus,
          );
        }
        const shot = await cdp("Page.captureScreenshot", { format: "png" });
        fs.writeFileSync(
          path.join(directory, `review-${kind}-${width}.png`),
          Buffer.from(shot.data, "base64"),
        );
      }
      check(
        "REVIEW_" + kind.toUpperCase() + "_NO_WRITES",
        before === (await signature()),
      );
    },
    historyLayouts = async () => {
      const before = await signature();
      for (const width of [320, 390, 768, 1024, 1440]) {
        await cdp("Emulation.setDeviceMetricsOverride", {
          width,
          height: 1000,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await delay(100);
        const layout = await evaluate(`(()=>{
          const root=document.querySelector('#modal:not(.hidden) .attendance-reminder-history'),
            shell=root.closest('.modal-dialog'),title=document.getElementById('modalTitle'),
            rect=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height}},
            inside=(a,b)=>a.left>=b.left-1&&a.right<=b.right+1&&a.top>=b.top-1&&a.bottom<=b.bottom+1,
            overlaps=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1,
            box=rect(root),shellBox=rect(shell),heading=root.querySelector('.attendance-reminder-history-heading'),
            count=root.querySelector('.attendance-reminder-history-count'),
            buttons=[...root.querySelectorAll('button')].filter(b=>b.getClientRects().length),
            rows=[...root.querySelectorAll('.attendance-reminder-history-item')].map(row=>{
              const details=row.querySelector('.attendance-reminder-history-details'),
                meta=row.querySelector('.attendance-reminder-history-meta'),
                identity=row.querySelector('.attendance-reminder-history-identity'),
                school=row.querySelector('.attendance-reminder-school'),
                lesson=row.querySelector('.attendance-reminder-lesson'),
                action=row.querySelector('.attendance-reminder-history-restore'),
                edit=row.querySelector('[data-workspace-action=attendance-reminder-reason-edit]'),
                actions=row.querySelector('.attendance-reminder-history-actions'),
                reason=row.querySelector('.attendance-cancellation-reason'),
                detail=row.querySelector('.attendance-cancellation-detail'),
                rowBox=rect(row),contents=details&&getComputedStyle(details).display==='contents',
                parts=(contents?[meta,identity,school,reason,detail,actions]:[details,actions]).filter(Boolean).map(rect),
                detailParts=[meta,identity,school,reason,detail].filter(Boolean).map(rect),
                clipped=[row,details,meta,identity,school,lesson,action,actions,edit,reason,detail].filter(Boolean).some(e=>e.scrollWidth>e.clientWidth+1);
              return {height:rowBox.height,hasParts:!!details&&!!meta&&!!identity&&!!school&&!!lesson&&!!action&&!!edit&&!!actions&&!!reason&&!!detail,
                inside:parts.every(p=>inside(p,rowBox))&&detailParts.every(p=>inside(p,contents?rowBox:rect(details))),
                overlap:parts.some((p,i)=>parts.slice(i+1).some(q=>overlaps(p,q)))||
                  detailParts.some((p,i)=>detailParts.slice(i+1).some(q=>overlaps(p,q))),
                clipped,hasStatus:meta.textContent.includes('برگزار نشده'),hasUndo:!!action.querySelector('svg'),
                target:{id:action.dataset.key,workspace:action.dataset.workspace,mutating:action.dataset.mutating},
                editTarget:{id:edit?.dataset.key,workspace:edit?.dataset.workspace,mutating:edit?.dataset.mutating},
                reason:reason?.dataset.reason,detail:detail?.textContent,
                identityText:identity.textContent,schoolText:school.textContent};
            }),marker=db.notHeldSessions[0];
          return {width:innerWidth,pageOverflow:document.documentElement.scrollWidth>innerWidth+1,
            modalOverflow:shell.scrollWidth>shell.clientWidth+1,rootInside:inside(box,shellBox),
            titleVisible:rect(title).height>0&&inside(rect(title),shellBox),
            headingInside:!!heading&&inside(rect(heading),box),
            count:count?.textContent.trim(),expectedCount:db.notHeldSessions.length.toLocaleString('fa-IR'),
            expectedId:marker.id||marker.key,expectedWorkspace:EduV24.test.getState().workspace.id,
            rows,buttons:buttons.map(b=>({height:rect(b).height,inside:inside(rect(b),box),
              enabled:!b.disabled,clipped:b.scrollWidth>b.clientWidth+1}))};
        })()`);
        check(
          "HISTORY_LAYOUT_" + width,
          !layout.pageOverflow &&
            !layout.modalOverflow &&
            layout.rootInside &&
            layout.titleVisible &&
            layout.headingInside &&
            layout.count?.includes(layout.expectedCount) &&
            layout.rows.length === 1 &&
            layout.rows.every(
              (row) =>
                row.hasParts &&
                row.inside &&
                !row.overlap &&
                !row.clipped &&
                row.hasStatus &&
                row.hasUndo &&
                row.height <= (width <= 600 ? 220 : 160) &&
                row.target.id === layout.expectedId &&
                row.target.workspace === layout.expectedWorkspace &&
                row.target.mutating === "1" &&
                row.editTarget.id === layout.expectedId &&
                row.editTarget.workspace === layout.expectedWorkspace &&
                row.editTarget.mutating === "1" &&
                row.reason === "exam" &&
                row.detail === "امتحان پایان نوبت" &&
                row.identityText.includes("یازدهم تصویرسازی آزمایشی") &&
                row.identityText.includes("درس آزمایشی رایانه و تصویرسازی") &&
                row.schoolText.includes("هنرستان آزمایشی پیگیری"),
            ) &&
            layout.buttons.length === 3 &&
            layout.buttons.every(
              (button) =>
                button.enabled &&
                button.inside &&
                !button.clipped &&
                button.height >= 44,
            ),
          layout,
        );
        await evaluate(
          "document.querySelector('.attendance-reminder-history [data-workspace-action=attendance-reminder-restore]').focus({preventScroll:true})",
        );
        const expectedFocus = await evaluate(`(()=>{
          const elements=modalFocusableElements(),index=elements.indexOf(document.activeElement);
          const next=elements[index+1];return next?.id||next?.dataset.workspaceAction;
        })()`);
        for (const type of ["keyDown", "keyUp"])
          await cdp("Input.dispatchKeyEvent", {
            type,
            key: "Tab",
            code: "Tab",
            windowsVirtualKeyCode: 9,
          });
        const focus = await evaluate(`(()=>{
          const button=document.activeElement,style=getComputedStyle(button);
          return {action:button.id||button.dataset.workspaceAction,inside:!!button.closest('.attendance-reminder-history'),
            visible:button.getClientRects().length>0,focusVisible:button.matches(':focus-visible'),
            outline:style.outlineStyle,outlineWidth:parseFloat(style.outlineWidth)};
        })()`);
        check(
          "HISTORY_KEYBOARD_" + width,
          focus.action === expectedFocus &&
            focus.inside &&
            focus.visible &&
            focus.focusVisible &&
            focus.outline !== "none" &&
            focus.outlineWidth >= 2,
          { expectedFocus, ...focus },
        );
        const shot = await cdp("Page.captureScreenshot", { format: "png" });
        fs.writeFileSync(
          path.join(directory, `history-${width}.png`),
          Buffer.from(shot.data, "base64"),
        );
      }
      check("HISTORY_VIEW_NO_WRITES", before === (await signature()));
    },
    reasonEditorLayouts = async () => {
      const before = await signature();
      for (const width of [320, 390, 1440]) {
        await cdp("Emulation.setDeviceMetricsOverride", {
          width,
          height: 1000,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await delay(100);
        const layout = await evaluate(`(()=>{
          const root=document.querySelector('#modal:not(.hidden) .attendance-cancellation-editor'),
            shell=root.closest('.modal-dialog'),rect=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height}},
            box=rect(root),inside=(a,b)=>a.left>=b.left-1&&a.right<=b.right+1&&a.top>=b.top-1&&a.bottom<=b.bottom+1,
            fields=[...root.querySelectorAll('select,textarea')],buttons=[...root.querySelectorAll('button')];
          return {pageOverflow:document.documentElement.scrollWidth>innerWidth+1,modalOverflow:shell.scrollWidth>shell.clientWidth+1,
            fields:fields.map(e=>({id:e.id,inside:inside(rect(e),box),clipped:e.scrollWidth>e.clientWidth+1,
              labelled:!!e.labels?.length,height:rect(e).height,value:e.value})),
            buttons:buttons.map(e=>({inside:inside(rect(e),box),clipped:e.scrollWidth>e.clientWidth+1,height:rect(e).height,action:e.dataset.workspaceAction})),
            reasonRequired:document.getElementById('attendanceCancellationReason').required,
            detailLimit:document.getElementById('attendanceCancellationDetail').maxLength};
        })()`);
        check(
          "REASON_EDITOR_LAYOUT_" + width,
          !layout.pageOverflow &&
            !layout.modalOverflow &&
            layout.reasonRequired &&
            layout.detailLimit === 500 &&
            layout.fields.length === 2 &&
            layout.fields.every(
              (e) => e.inside && !e.clipped && e.labelled && e.height >= 44,
            ) &&
            layout.fields[0].value === "exam" &&
            layout.fields[1].value === "امتحان پایان نوبت" &&
            layout.buttons.length === 2 &&
            layout.buttons.every(
              (e) => e.inside && !e.clipped && e.height >= 44,
            ) &&
            layout.buttons.some(
              (e) => e.action === "attendance-reminder-reason-save",
            ),
          layout,
        );
        await evaluate(
          "document.getElementById('attendanceCancellationReason').focus({preventScroll:true})",
        );
        for (const type of ["keyDown", "keyUp"])
          await cdp("Input.dispatchKeyEvent", {
            type,
            key: "Tab",
            code: "Tab",
            windowsVirtualKeyCode: 9,
          });
        await evaluate("(" + settleThemePaint.toString() + ")()");
        const focus =
          await evaluate(`(()=>{const e=document.activeElement,s=getComputedStyle(e);return {id:e.id,visible:e.getClientRects().length>0,
          focusVisible:e.matches(':focus-visible'),outline:s.outlineStyle,width:parseFloat(s.outlineWidth),ring:(${inspectFieldFocusRing.toString()})(e)}})()`);
        check(
          "REASON_EDITOR_KEYBOARD_" + width,
          focus.id === "attendanceCancellationDetail" &&
            focus.visible &&
            focus.focusVisible &&
            ((focus.outline !== "none" && focus.width >= 2) ||
              focus.ring.visible),
          focus,
        );
        const shot = await cdp("Page.captureScreenshot", { format: "png" });
        fs.writeFileSync(
          path.join(directory, `reason-editor-${width}.png`),
          Buffer.from(shot.data, "base64"),
        );
      }
      check("REASON_EDITOR_VIEW_NO_WRITES", before === (await signature()));
    },
    tabLayouts = async () => {
      const before = await signature();
      for (const scenario of [
        { name: "BOTH", pending: 4, history: 1 },
        { name: "STRESS", pending: 1000, history: 1000, tab: "not-held" },
        { name: "PENDING_ONLY", pending: 1000, history: 0 },
        { name: "HISTORY_ONLY", pending: 0, history: 1000, tab: "not-held" },
      ]) {
        await evaluate(`(()=>{
          const source=${JSON.stringify(reminderViewSource)},
            render=new Function('workspace','esc','faDate','EduIcons','model','tab',
              source+'\\nreturn renderAttendanceReminders(model,{tab});'),
            items=Array.from({length:1000},(_,index)=>({
              key:'tab-layout-'+index,id:'history-layout-'+index,date:${JSON.stringify(fixture.date)},period:0,kind:'missing',
              sourcePeriodId:EduV24.test.getState().workspace.id,reason:'exam',reasonDetail:'امتحان پایان نوبت',
              schoolName:'هنرستان آزمایشی',className:'کلاس آزمایشی',lessonName:'درس آزمایشی'}));
          document.getElementById('attendanceReminderRegion').innerHTML=render(
            EduV24.test.getState().workspace,esc,faDate,EduIcons,
            {start:${JSON.stringify(fixture.prior)},end:${JSON.stringify(fixture.date)},
              items:items.slice(0,${scenario.pending}),notHeld:items.slice(0,${scenario.history})},${JSON.stringify(scenario.tab || "pending")});
        })()`);
        for (const width of [320, 360, 390, 768, 1024, 1280]) {
          await cdp("Emulation.setDeviceMetricsOverride", {
            width,
            height: 1000,
            deviceScaleFactor: 1,
            mobile: false,
          });
          await evaluate("scrollTo(0,0)");
          await delay(80);
          const layout = await evaluate(`(()=>{
            const root=document.getElementById('attendanceReminderRegion'),
              tabs=root.querySelector('.attendance-followup-tabs'),
              rect=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height}},
              box=rect(tabs),buttons=[...tabs.querySelectorAll('button')].map(button=>{
                const r=rect(button),label=button.querySelector('span'),count=button.querySelector('bdi');
                return {tab:button.dataset.attendanceFollowupTab,label:label?.textContent.trim(),
                  count:count?.textContent.trim(),pressed:button.getAttribute('aria-pressed'),
                  enabled:!button.disabled,rect:r,clipped:button.scrollWidth>button.clientWidth+1,
                  inside:r.left>=box.left-1&&r.right<=box.right+1&&r.top>=box.top-1&&r.bottom<=box.bottom+1,
                  controlled:button.getAttribute('aria-controls')==='attendanceFollowupPanel'};
              });
            return {overflow:document.documentElement.scrollWidth>innerWidth+1,
              rootOverflow:root.scrollWidth>root.clientWidth+1,buttons,
              sameRow:Math.abs(buttons[0].rect.top-buttons[1].rect.top)<1,
              noOverlap:buttons[0].rect.right<=buttons[1].rect.left+1||buttons[1].rect.right<=buttons[0].rect.left+1,
              rows:root.querySelectorAll('.attendance-reminder-item').length,
              historyRows:root.querySelectorAll('.attendance-reminder-history-item').length,
              modal:!document.getElementById('modal').classList.contains('hidden')};
          })()`);
          check(
            "TABS_" + scenario.name + "_" + width,
            !layout.overflow &&
              !layout.rootOverflow &&
              !layout.modal &&
              layout.sameRow &&
              layout.noOverlap &&
              layout.rows ===
                (scenario.tab === "not-held"
                  ? 0
                  : Math.min(10, scenario.pending)) &&
              layout.historyRows ===
                (scenario.tab === "not-held"
                  ? Math.min(10, scenario.history)
                  : 0) &&
              layout.buttons.length === 2 &&
              layout.buttons.every(
                (button, index) =>
                  button.enabled &&
                  button.inside &&
                  !button.clipped &&
                  button.controlled &&
                  button.rect.height >= 44 &&
                  button.tab === (index === 0 ? "pending" : "not-held") &&
                  button.label ===
                    (index === 0 ? "نیازمند رسیدگی" : "برگزارنشده‌ها") &&
                  button.pressed ===
                    String(
                      (index === 0 ? "pending" : "not-held") ===
                        (scenario.tab || "pending"),
                    ) &&
                  button.count ===
                    (index === 0
                      ? scenario.pending
                      : scenario.history
                    ).toLocaleString("fa-IR"),
              ),
            layout,
          );
          if (scenario.tab === "not-held")
            await checkHistoryPageCards(
              "COMPACT_HISTORY_STRESS_" + scenario.name + "_" + width,
              10,
            );
          await evaluate(
            "document.querySelector('[data-attendance-followup-tab=pending]').focus({preventScroll:true})",
          );
          for (const type of ["keyDown", "keyUp"])
            await cdp("Input.dispatchKeyEvent", {
              type,
              key: "Tab",
              code: "Tab",
              windowsVirtualKeyCode: 9,
            });
          const focus = await evaluate(`(()=>{
            const button=document.activeElement,style=getComputedStyle(button);
            return {tab:button.dataset.attendanceFollowupTab,visible:button.getClientRects().length>0,
              focusVisible:button.matches(':focus-visible'),outline:style.outlineStyle,width:parseFloat(style.outlineWidth)};
          })()`);
          check(
            "TABS_KEYBOARD_" + scenario.name + "_" + width,
            focus.tab === "not-held" &&
              focus.visible &&
              focus.focusVisible &&
              focus.outline !== "none" &&
              focus.width >= 2,
            focus,
          );
          const shot = await cdp("Page.captureScreenshot", { format: "png" });
          fs.writeFileSync(
            path.join(
              directory,
              `tabs-${scenario.name.toLowerCase()}-${width}.png`,
            ),
            Buffer.from(shot.data, "base64"),
          );
        }
      }
      await evaluate("__attendanceGoFollowup()");
      await wait(
        "!!document.querySelector('[data-attendance-followup-tab=not-held]')",
      );
      check("TABS_LAYOUT_NO_WRITES", before === (await signature()));
    },
    orderedHistoryProbe = async () => {
      const before = await signature(),
        expectedKeys = [
          "newest-bell-one-class-a",
          "newest-bell-one-class-b",
          "newest-bell-two",
          "newest-bell-three",
          "newest-bell-eleven",
          "middle-bell-one",
          "middle-bell-two",
          "oldest-bell-one",
        ];
      // Render the exact production view source with synthetic read-only input.
      // No test export, extra persisted marker, or live database edit is needed.
      await evaluate(`(()=>{
        const source=${JSON.stringify(reminderViewSource)},
          render=new Function('workspace','esc','faDate','EduIcons','markers','page',
            source+'\\nreturn renderNotHeldRemindersHtml(markers,page);'),
          active=EduV24.test.getState().workspace.id,
          marker=(id,date,period,className='کلاس آزمایشی الف')=>({id,date,period,className,
            schoolName:'هنرستان آزمایشی پیگیری تاریخ',lessonName:'درس آزمایشی رایانه و تصویرسازی',
            sourcePeriodId:id==='middle-bell-two'?'synthetic-peer':active});
        globalThis.__attendanceHistoryProbeRows=[
          marker('middle-bell-two','2026-11-04',1),
          marker('newest-bell-eleven','2026-11-05',10),
          marker('newest-bell-one-class-b','2026-11-05',0,'کلاس آزمایشی ب'),
          marker('oldest-bell-one','2026-11-03',0),
          marker('newest-bell-three','2026-11-05',2),
          marker('middle-bell-one','2026-11-04',0),
          marker('newest-bell-two','2026-11-05',1),
          marker('newest-bell-one-class-a','2026-11-05',0),
        ];
        globalThis.__attendanceHistoryProbeRender=(rows,page=0)=>render(
          EduV24.test.getState().workspace,esc,faDate,EduIcons,rows,page);
        showModal('جلسات برگزارنشده',__attendanceHistoryProbeRender(__attendanceHistoryProbeRows));
      })()`);
      try {
        const initial = await evaluate(`(()=>{
          const rows=__attendanceHistoryProbeRows,before=JSON.stringify(rows),
            first=__attendanceHistoryProbeRender(rows),
            second=__attendanceHistoryProbeRender([...rows].reverse()),
            third=__attendanceHistoryProbeRender([...rows.slice(3),...rows.slice(0,3)]);
          return {same:first===second&&first===third,unchanged:JSON.stringify(rows)===before};
        })()`);
        check(
          "HISTORY_SHUFFLED_INPUT_DETERMINISTIC",
          initial.same && initial.unchanged,
          initial,
        );
        for (const width of [320, 390, 768, 1024, 1440]) {
          await cdp("Emulation.setDeviceMetricsOverride", {
            width,
            height: 1000,
            deviceScaleFactor: 1,
            mobile: false,
          });
          await delay(100);
          const layout = await evaluate(`(()=>{
            const root=document.querySelector('#modal:not(.hidden) .attendance-reminder-history'),
              shell=root.closest('.modal-dialog'),
              rect=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom}},
              inside=(a,b)=>a.left>=b.left-1&&a.right<=b.right+1&&a.top>=b.top-1&&a.bottom<=b.bottom+1,
              groups=[...root.querySelectorAll('.attendance-reminder-history-day')],
              keys=[...root.querySelectorAll('[data-workspace-action=attendance-reminder-restore]')].map(b=>b.dataset.key);
            return {width:innerWidth,
              overflow:document.documentElement.scrollWidth>innerWidth+1||shell.scrollWidth>shell.clientWidth+1,
              keys,groups:groups.map(group=>{
                const title=group.querySelector('.attendance-reminder-history-day-title'),
                  time=title?.querySelector('time'),rows=[...group.querySelectorAll('.attendance-reminder-history-item')],
                  groupBox=rect(group),headerBox=title&&rect(title);
                return {date:group.dataset.date,count:rows.length,
                  dateMatches:!!time&&time.dateTime===group.dataset.date&&time.textContent===faDate(group.dataset.date),
                  structure:!!group.querySelector(':scope > ul.attendance-reminder-items'),
                  inside:!!headerBox&&inside(headerBox,groupBox)&&rows.every(row=>inside(rect(row),groupBox)),
                  headerBeforeRows:!!headerBox&&rows.every(row=>rect(row).top>=headerBox.bottom-1),
                  clipped:[group,title,...rows].filter(Boolean).some(e=>e.scrollWidth>e.clientWidth+1),
                  bellOnly:rows.every(row=>/^زنگ [۰-۹]+$/.test(row.querySelector('.attendance-reminder-date').textContent.trim()))};
              }),
              targets:[...root.querySelectorAll('[data-workspace-action=attendance-reminder-restore]')].map(button=>({
                id:button.dataset.key,workspace:button.dataset.workspace,mutating:button.dataset.mutating,
                enabled:!button.disabled,actual:__attendanceHistoryProbeRows.find(row=>row.id===button.dataset.key)?.sourcePeriodId})),
              active:EduV24.test.getState().workspace.id};
          })()`);
          check(
            "HISTORY_DATE_GROUP_LAYOUT_" + width,
            !layout.overflow &&
              JSON.stringify(layout.keys) === JSON.stringify(expectedKeys) &&
              JSON.stringify(layout.groups.map((group) => group.date)) ===
                JSON.stringify(["2026-11-05", "2026-11-04", "2026-11-03"]) &&
              JSON.stringify(layout.groups.map((group) => group.count)) ===
                JSON.stringify([5, 2, 1]) &&
              layout.groups.every(
                (group) =>
                  group.dateMatches &&
                  group.structure &&
                  group.inside &&
                  group.headerBeforeRows &&
                  !group.clipped &&
                  group.bellOnly,
              ) &&
              layout.targets.every(
                (target) =>
                  target.enabled &&
                  target.workspace === target.actual &&
                  (target.workspace === layout.active
                    ? target.mutating === "1"
                    : target.mutating === undefined),
              ),
            layout,
          );
          const shot = await cdp("Page.captureScreenshot", { format: "png" });
          fs.writeFileSync(
            path.join(directory, `history-grouped-${width}.png`),
            Buffer.from(shot.data, "base64"),
          );
        }
        const pagination = await evaluate(`(()=>{
          const rows=Array.from({length:105},(_,index)=>({...__attendanceHistoryProbeRows[0],
            id:'boundary-'+String(index).padStart(3,'0'),period:0,
            className:'کلاس '+String(index).padStart(3,'0'),
            date:index<45?'2026-11-06':index<55?'2026-11-05':'2026-11-04'})).reverse(),
            before=JSON.stringify(rows),pages=Array.from({length:11},(_,page)=>{
              showModal('جلسات برگزارنشده',__attendanceHistoryProbeRender(rows,page));
              const root=document.querySelector('.attendance-reminder-history');
              return {dates:[...root.querySelectorAll('.attendance-reminder-history-day')].map(group=>group.dataset.date),
                keys:[...root.querySelectorAll('[data-workspace-action=attendance-reminder-restore]')].map(button=>button.dataset.key)};
            });
          return {pages,unchanged:JSON.stringify(rows)===before};
        })()`);
        check(
          "HISTORY_DATE_GROUP_PAGE_BOUNDARY",
          pagination.unchanged &&
            JSON.stringify(pagination.pages.map((page) => page.keys.length)) ===
              JSON.stringify([...Array(10).fill(10), 5]) &&
            JSON.stringify(
              [
                pagination.pages[0],
                pagination.pages[4],
                pagination.pages[5],
                pagination.pages[10],
              ].map((page) => page.dates),
            ) ===
              JSON.stringify([
                ["2026-11-06"],
                ["2026-11-06", "2026-11-05"],
                ["2026-11-05", "2026-11-04"],
                ["2026-11-04"],
              ]) &&
            JSON.stringify(pagination.pages.flatMap((page) => page.keys)) ===
              JSON.stringify(
                Array.from(
                  { length: 105 },
                  (_, index) => "boundary-" + String(index).padStart(3, "0"),
                ),
              ),
          pagination,
        );
      } finally {
        await evaluate(`(()=>{
          closeModal();delete globalThis.__attendanceHistoryProbeRows;
          delete globalThis.__attendanceHistoryProbeRender;
        })()`);
      }
      check("HISTORY_GROUPING_NO_WRITES", before === (await signature()));
    };
  console.log("Attendance reminder previews: " + directory);
  await require("./browser-ready.cjs")({ cdp, evaluate, delay });
  const original = await evaluate("EduV24.snapshotInstallation()");
  const fixture = await call(seedReminders);
  const navigationSource = `(()=>{
    globalThis.__attendanceGoFollowup=async()=>{
      closeModal();goSchools();
      for(let attempt=0;attempt<150;attempt++){
        const bell=document.getElementById('attendanceReminderBell');
        if(bell?.dataset.state==='ready'&&!bell.disabled){bell.click();break;}
        await new Promise(resolve=>setTimeout(resolve,30));
      }
      for(let attempt=0;attempt<150;attempt++){
        if(document.querySelector('.attendance-followup-page .attendance-followup-content'))return;
        await new Promise(resolve=>setTimeout(resolve,30));
      }
      throw Error('Follow-up route was not ready');
    };
    globalThis.__attendanceLegacyList=notHeld=>{
      goSchools();
      const button=document.createElement('button');
      button.dataset.workspaceAction=notHeld?'attendance-reminders-not-held':'attendance-reminders-all';
      document.getElementById('app').append(button);button.click();button.remove();
    };
  })()`;
  await cdp("Page.addScriptToEvaluateOnNewDocument", {
    source: navigationSource,
  });
  await evaluate(navigationSource);
  try {
    await wait(
      "document.getElementById('attendanceReminderBell')?.dataset.state==='ready'",
    );
    const navigationBefore = await signature();
    const expectedPending = await evaluate(
      "(async()=>{const parts=EduV24.validateFullBackup(await EduV24.snapshotInstallation()).map(part=>({period:part.period,data:part.data})),workspace=EduV24.test.getState().workspace;return EduAttendanceReminders.build(db,{year:workspace.year,today:todayISO(),workspaceId:workspace.id,parts}).items.length})()",
    );
    for (const width of [320, 390, 768, 1024, 1440]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await cdp("Emulation.setEmulatedMedia", {
        features: [{ name: "prefers-reduced-motion", value: "no-preference" }],
      });
      await evaluate("scrollTo(0,0)");
      await delay(80);
      const home = await evaluate(`(()=>{
        const bell=document.getElementById('attendanceReminderBell'),hero=document.querySelector('.schools-welcome'),
          r=bell.getBoundingClientRect(),h=hero.getBoundingClientRect(),badge=bell.querySelector('bdi'),b=badge.getBoundingClientRect(),
          icon=bell.querySelector('.attendance-reminder-bell-icon');
        return {state:bell.dataset.state,pending:bell.dataset.pending,count:badge.textContent,
          label:bell.getAttribute('aria-label'),inside:bell.parentElement===hero&&r.left>=h.left&&r.right<=h.right&&r.top>=h.top&&r.bottom<=h.bottom,
          topLeft:r.left<h.left+h.width/2&&r.top<h.top+h.height/2,leftGap:r.left-h.left,topGap:r.top-h.top,
          size:r.width>=44&&r.height>=44,badgeVisible:b.width>0&&b.height>0&&b.left>=h.left&&b.right<=h.right,
          overflow:document.documentElement.scrollWidth>innerWidth+1,rows:document.querySelectorAll('#attendanceReminderRegion,.attendance-reminder-item').length,
          animation:getComputedStyle(icon).animationName,iterations:getComputedStyle(icon).animationIterationCount};
      })()`);
      check(
        "HOME_BELL_" + width,
        home.state === "ready" &&
          home.pending === "true" &&
          home.count ===
            (expectedPending > 99
              ? "۹۹+"
              : expectedPending.toLocaleString("fa-IR")) &&
          home.label.includes(expectedPending.toLocaleString("fa-IR")) &&
          home.inside &&
          home.topLeft &&
          Math.abs(home.leftGap - (width <= 600 ? 13 : 17)) <= 1 &&
          Math.abs(home.topGap - (width <= 600 ? 13 : 17)) <= 1 &&
          home.size &&
          home.badgeVisible &&
          !home.overflow &&
          home.rows === 0 &&
          home.animation === "attendance-followup-ring" &&
          home.iterations === "infinite",
        home,
      );
      await cdp("Emulation.setEmulatedMedia", {
        features: [{ name: "prefers-reduced-motion", value: "reduce" }],
      });
      check(
        "HOME_REDUCED_MOTION_" + width,
        await evaluate(
          "getComputedStyle(document.querySelector('.attendance-reminder-bell-icon')).animationName==='none'",
        ),
      );
      const shot = await cdp("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(
        path.join(directory, `home-bell-${width}.png`),
        Buffer.from(shot.data, "base64"),
      );
    }
    await cdp("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "no-preference" }],
    });
    const zero = await evaluate(`(()=>{
      const bell=document.getElementById('attendanceReminderBell');
      const render=new Function('button','model','workspace','esc','faDate','EduIcons',${JSON.stringify(reminderViewSource)}+'\\npaintAttendanceReminderBell(button,{model});');
      render(bell,{items:[],notHeld:[{id:'synthetic-history-only'}]},EduV24.test.getState().workspace,esc,faDate,EduIcons);
      return {text:bell.querySelector('bdi').textContent,pending:bell.dataset.pending,
        label:bell.getAttribute('aria-label'),animation:getComputedStyle(bell.querySelector('.attendance-reminder-bell-icon')).animationName};
    })()`);
    check(
      "HOME_ZERO_EXCLUDES_NOT_HELD",
      zero.text === "۰" &&
        zero.pending === "false" &&
        zero.label.includes("موردی برای رسیدگی نیست") &&
        zero.animation === "none",
      zero,
    );
    await evaluate("goSchools()");
    await wait(
      "document.getElementById('attendanceReminderBell')?.dataset.state==='ready'",
    );
    await click("attendance-reminders-open");
    await wait(
      "!!document.querySelector('#attendanceReminderRegion .attendance-reminders')",
    );
    const initial = await evaluate(`({
      placement: state.view==='attendance-reminders'&&!!document.querySelector('.attendance-followup-page #attendanceReminderRegion')&&!document.querySelector('.schools-welcome'),
      count: document.querySelectorAll('#attendanceReminderRegion .attendance-reminder-item').length,
      incomplete: !!document.querySelector('#attendanceReminderRegion .is-incomplete'),
      selected: [...document.querySelectorAll('#attendanceReminderRegion [data-key]')].some(b=>b.dataset.key===__attendanceFixture.key),
      peerDuplicated: [...document.querySelectorAll('#attendanceReminderRegion [data-key]')].some(b=>b.dataset.key.startsWith(__attendanceFixture.prior+'|0|')),
      range:document.querySelector('.attendance-reminder-range').textContent
    })`);
    check(
      "PLACEMENT_AND_YEAR_SCOPE",
      initial.placement &&
        initial.count === Math.min(10, expectedPending) &&
        initial.incomplete &&
        initial.selected &&
        !initial.peerDuplicated &&
        initial.range.includes("فعلی"),
      initial,
    );
    await click("attendance-reminders-home");
    await wait(
      "document.getElementById('attendanceReminderBell')?.dataset.state==='ready'",
    );
    const backFocus = await evaluate(
      "({view:state.view,focus:document.activeElement?.id,disabled:document.getElementById('attendanceReminderBell')?.disabled,region:!!document.getElementById('attendanceReminderRegion')})",
    );
    check(
      "BACK_HOME_FOCUS_NO_WRITES",
      backFocus.view === "schools" &&
        backFocus.focus === "attendanceReminderBell" &&
        !backFocus.disabled &&
        !backFocus.region &&
        navigationBefore === (await signature()),
      backFocus,
    );
    await evaluate("document.getElementById('attendanceReminderBell').focus()");
    for (const type of ["keyDown", "keyUp"])
      await cdp("Input.dispatchKeyEvent", {
        type,
        key: "Enter",
        code: "Enter",
        windowsVirtualKeyCode: 13,
        ...(type === "keyDown" ? { text: "\r", unmodifiedText: "\r" } : {}),
      });
    await wait(
      "!!document.querySelector('.attendance-followup-page #attendanceReminderRegion .attendance-reminder-item')",
    );
    check(
      "KEYBOARD_OPEN_FOCUSES_PAGE",
      (await evaluate(
        "document.activeElement.id==='attendanceFollowupTitle'&&document.getElementById('modal').classList.contains('hidden')",
      )) && navigationBefore === (await signature()),
    );
    for (const width of [320, 390, 768, 1024, 1440]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await evaluate("scrollTo(0,0)");
      await delay(80);
      const layout = await evaluate(`(()=>{
        const region=document.getElementById('attendanceReminderRegion'),box=region.getBoundingClientRect(),heading=document.querySelector('.attendance-followup-heading').getBoundingClientRect(),
          rect=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height}},
          inside=(a,b)=>a.left>=b.left-1&&a.right<=b.right+1&&a.top>=b.top-1&&a.bottom<=b.bottom+1,
          overlaps=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1,
          rows=[...region.querySelectorAll('.attendance-reminder-open')].map(button=>{
            const r=rect(button),identity=button.querySelector('.attendance-reminder-identity'),
              status=button.querySelector('.attendance-reminder-status'),meta=button.querySelector('.attendance-reminder-meta'),
              parts=[identity,status,meta].filter(Boolean).map(rect),
              content=[...button.querySelectorAll('.attendance-reminder-identity,.attendance-reminder-status,.attendance-reminder-meta,.attendance-reminder-date,.attendance-reminder-school')];
            return {height:r.height,hasCompactParts:!!identity&&!!status&&!!meta,
              inside:parts.every(p=>inside(p,r)),overlap:parts.some((p,i)=>parts.slice(i+1).some(q=>overlaps(p,q))),
              clipped:content.some(e=>e.scrollWidth>e.clientWidth+1),
              decorations:button.querySelectorAll('svg,.control-icon,.attendance-reminder-arrow').length,
              pseudo:['::before','::after'].map(p=>getComputedStyle(button,p).content)};
          });
        return {width:innerWidth,overflow:document.documentElement.scrollWidth>innerWidth+1,
          afterHeading:box.top>=heading.bottom-1,noNestedScroll:getComputedStyle(region.querySelector('.attendance-reminder-items')).overflowY!=='auto',
          top:box.top,bottom:box.bottom,height:box.height,visibility:getComputedStyle(region).visibility,
          inside:[...region.querySelectorAll('button')].every(b=>{const r=b.getBoundingClientRect();return r.left>=box.left-1&&r.right<=box.right+1&&r.height>=44}),
          grid:getComputedStyle(region.querySelector('.attendance-reminder-open')).display,
          headingDecoration:!!region.querySelector('.attendance-reminders-symbol'),rows};
      })()`);
      check(
        "LAYOUT_" + width,
        !layout.overflow &&
          layout.inside &&
          layout.grid === "grid" &&
          layout.height > 100 &&
          layout.visibility === "visible" &&
          layout.afterHeading &&
          layout.noNestedScroll &&
          !layout.headingDecoration &&
          layout.rows.length === Math.min(10, expectedPending) &&
          layout.rows.every(
            (row) =>
              row.hasCompactParts &&
              row.inside &&
              !row.overlap &&
              !row.clipped &&
              row.height >= 44 &&
              row.height <= (width < 700 ? 110 : 80) &&
              row.decorations === 0 &&
              row.pseudo.every((value) =>
                ["none", "normal", '""'].includes(value),
              ),
          ),
        layout,
      );
      const shot = await cdp("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(
        path.join(directory, `followup-${width}.png`),
        Buffer.from(shot.data, "base64"),
      );
    }
    const firstPendingPage = await evaluate(
      "[...document.querySelectorAll('#attendanceReminderRegion .attendance-reminder-open')].map(button=>button.dataset.key)",
    );
    await evaluate(
      "document.querySelector('#attendanceReminderRegion [data-workspace-action=attendance-reminders-page][data-page=\"1\"]').click()",
    );
    await wait(
      "document.querySelector('#attendanceReminderRegion .attendance-reminder-pagination')?.textContent.includes('صفحهٔ ۲')",
    );
    const secondPendingPage = await evaluate(
      "[...document.querySelectorAll('#attendanceReminderRegion .attendance-reminder-open')].map(button=>button.dataset.key)",
    );
    check(
      "PAGE_PAGINATION_NO_DROPPED_OR_DUPLICATED_ROWS",
      firstPendingPage.length === 10 &&
        secondPendingPage.length === Math.min(10, expectedPending - 10) &&
        !secondPendingPage.some((key) => firstPendingPage.includes(key)) &&
        navigationBefore === (await signature()),
      { first: firstPendingPage.length, second: secondPendingPage.length },
    );
    await evaluate(
      "document.querySelector('#attendanceReminderRegion [data-workspace-action=attendance-reminders-page][data-page=\"0\"]').click()",
    );
    await wait(
      "document.querySelector('#attendanceReminderRegion .attendance-reminder-pagination')?.textContent.includes('صفحهٔ ۱')",
    );
    check(
      "PAGE_PAGINATION_BACK_PRESERVES_ORDER",
      JSON.stringify(firstPendingPage) ===
        (await evaluate(
          "JSON.stringify([...document.querySelectorAll('#attendanceReminderRegion .attendance-reminder-open')].map(button=>button.dataset.key))",
        )),
    );
    await evaluate(
      "[...document.querySelectorAll('#attendanceReminderRegion [data-key]')].find(b=>b.dataset.key===__attendanceFixture.key).click()",
    );
    await wait(
      "!!document.querySelector('#modal:not(.hidden) .attendance-reminder-dialog')",
    );
    check(
      "MISSING_CHOICES",
      await evaluate(
        "!!document.querySelector('[data-workspace-action=attendance-reminder-record]')&&!!document.querySelector('[data-workspace-action=attendance-reminder-not-held]')",
      ),
    );
    await reviewLayouts("missing");
    const beforeReasonValidation = await signature();
    await click("attendance-reminder-not-held");
    await wait(
      "!EduV24.test.getState().busy&&!!document.getElementById('operationError')?.textContent",
    );
    check(
      "MISSING_REASON_CANNOT_DISMISS_OR_WRITE",
      beforeReasonValidation === (await signature()) &&
        (await evaluate(
          "!!document.querySelector('#modal:not(.hidden) .attendance-reminder-dialog.is-missing')&&db.notHeldSessions.length===0",
        )),
    );
    await setCancellation("other");
    await click("attendance-reminder-not-held");
    await wait(
      "!EduV24.test.getState().busy&&!!document.getElementById('operationError')?.textContent",
    );
    check(
      "OTHER_REQUIRES_EXPLANATION_WITHOUT_WRITING",
      beforeReasonValidation === (await signature()),
    );
    await setCancellation("other", "x".repeat(501));
    await click("attendance-reminder-not-held");
    await wait(
      "!EduV24.test.getState().busy&&!!document.getElementById('operationError')?.textContent",
    );
    check(
      "OVERSIZE_REASON_DETAIL_CANNOT_WRITE",
      beforeReasonValidation === (await signature()),
    );
    await setCancellation("exam", "امتحان پایان نوبت");
    await click("attendance-reminder-not-held");
    await wait(
      "EduV24.test.getState().db.notHeldSessions.length===1&&!EduV24.test.getState().busy&&document.getElementById('modal').classList.contains('hidden')",
    );
    const marked = await evaluate(
      "(async()=>{const durable=EduV24.validateFullBackup(await EduV24.snapshotInstallation()).find(p=>p.period.id==='reminder-first').data.notHeldSessions;return {sessions:db.sessions.length,markers:db.notHeldSessions.length,backup:durable.length,reason:db.notHeldSessions[0].reason,detail:db.notHeldSessions[0].reasonDetail,durableReason:durable[0].reason,durableDetail:durable[0].reasonDetail}})()",
    );
    check(
      "NOT_HELD_DURABLE_NO_FAKE_SESSION",
      marked.sessions === 1 &&
        marked.markers === 1 &&
        marked.backup === 1 &&
        marked.reason === "exam" &&
        marked.durableReason === "exam" &&
        marked.detail === "امتحان پایان نوبت" &&
        marked.durableDetail === marked.detail,
      marked,
    );
    await require("./browser-ready.cjs")({ cdp, evaluate, delay });
    await evaluate("__attendanceGoFollowup()");
    await wait(
      "!!document.querySelector('[data-attendance-followup-tab=not-held]')",
    );
    const durable = await evaluate(
      "({markers:db.notHeldSessions.length,sessions:db.sessions.length,reason:db.notHeldSessions[0].reason,detail:db.notHeldSessions[0].reasonDetail,missing:!!document.querySelector('#attendanceReminderRegion .attendance-reminder-open[data-key=\"'+db.notHeldSessions[0].date+'|0|reminder-school|reminder-class|reminder-lesson\"]')})",
    );
    check(
      "RELOAD",
      durable.markers === 1 &&
        durable.sessions === 1 &&
        !durable.missing &&
        durable.reason === "exam" &&
        durable.detail === "امتحان پایان نوبت",
      durable,
    );
    const historyPageBefore = await signature();
    await evaluate(
      "document.querySelector('[data-attendance-followup-tab=not-held]').click()",
    );
    await wait(
      "!!document.querySelector('.attendance-followup-panel .attendance-reminder-history-item')",
    );
    check(
      "HISTORY_TAB_IN_PAGE_NO_MODAL",
      (await evaluate(`(()=>{
      const root=document.querySelector('.attendance-followup-page');
      return state.view==='attendance-reminders'&&document.getElementById('modal').classList.contains('hidden')&&
        root.querySelector('[data-attendance-followup-tab=not-held]').getAttribute('aria-pressed')==='true'&&
        root.querySelectorAll('.attendance-reminder-history-item').length===1&&
        !root.querySelector('.attendance-reminder-item')&&root.textContent.includes('امتحان پایان نوبت');
    })()`)) && historyPageBefore === (await signature()),
    );
    for (const width of [320, 390, 768, 1024, 1440]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await evaluate("scrollTo(0,0)");
      await delay(80);
      await checkHistoryPageCards("COMPACT_HISTORY_REAL_" + width, 1);
      const shot = await cdp("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(
        path.join(directory, `history-page-${width}.png`),
        Buffer.from(shot.data, "base64"),
      );
    }
    check(
      "COMPACT_HISTORY_VIEW_NO_WRITES",
      historyPageBefore === (await signature()),
    );
    await click("attendance-reminder-reason-edit");
    await wait(
      "!!document.querySelector('#modal:not(.hidden) .attendance-cancellation-editor')",
    );
    await setCancellation("other", "تغییر آزمایشی که لغو می‌شود");
    await click("close");
    await wait(
      "document.getElementById('modal').classList.contains('hidden')&&!!document.querySelector('.attendance-followup-panel .attendance-reminder-history-item')",
    );
    check(
      "PAGE_REASON_CANCEL_RETURNS_HISTORY_WITHOUT_WRITES",
      historyPageBefore === (await signature()) &&
        (await evaluate(
          "document.querySelector('[data-attendance-followup-tab=not-held]').getAttribute('aria-pressed')==='true'",
        )),
    );
    await evaluate(
      "document.querySelector('[data-attendance-followup-tab=pending]').click()",
    );
    await wait(
      "!!document.querySelector('.attendance-followup-panel .attendance-reminder-item')",
    );
    check(
      "PENDING_TAB_RESTORES_NO_WRITES",
      (await evaluate(
        "!document.querySelector('.attendance-followup-panel .attendance-reminder-history-item')",
      )) && historyPageBefore === (await signature()),
    );
    await evaluate(
      "document.querySelector('[data-attendance-followup-tab=not-held]').click()",
    );
    await wait(
      "!!document.querySelector('.attendance-followup-panel .attendance-reminder-history-item')",
    );
    const pageReasonBefore = await evaluate("structuredClone(db)");
    await click("attendance-reminder-reason-edit");
    await wait(
      "!!document.querySelector('#modal:not(.hidden) .attendance-cancellation-editor')",
    );
    await setCancellation("official_holiday", "تعطیلی رسمی آزمایشی");
    await click("attendance-reminder-reason-save");
    await wait(
      "document.getElementById('modal').classList.contains('hidden')&&document.querySelector('.attendance-followup-panel .attendance-cancellation-reason')?.dataset.reason==='official_holiday'",
    );
    check(
      "PAGE_REASON_SAVE_ONLY_SELECTED_MARKER_DURABLE",
      await evaluate(`(async()=>{
      const expected=${JSON.stringify(pageReasonBefore)};expected.notHeldSessions[0].reason='official_holiday';expected.notHeldSessions[0].reasonDetail='تعطیلی رسمی آزمایشی';
      const durable=EduV24.validateFullBackup(await EduV24.snapshotInstallation()).find(part=>part.period.id==='reminder-first').data;
      return JSON.stringify(db)===JSON.stringify(expected)&&JSON.stringify(durable)===JSON.stringify(db)&&
        document.querySelector('[data-attendance-followup-tab=not-held]').getAttribute('aria-pressed')==='true';
    })()`),
    );
    await click("attendance-reminder-reason-edit");
    await wait(
      "!!document.querySelector('#modal:not(.hidden) .attendance-cancellation-editor')",
    );
    await setCancellation("exam", "امتحان پایان نوبت");
    await click("attendance-reminder-reason-save");
    await wait(
      "document.getElementById('modal').classList.contains('hidden')&&document.querySelector('.attendance-followup-panel .attendance-cancellation-reason')?.dataset.reason==='exam'",
    );
    check(
      "PAGE_REASON_RESTORE_ORIGINAL_VALUES",
      await evaluate(
        `JSON.stringify(db)===${JSON.stringify(JSON.stringify(pageReasonBefore))}`,
      ),
    );
    await evaluate(
      "document.querySelector('[data-attendance-followup-tab=pending]').click()",
    );
    await wait(
      "!!document.querySelector('.attendance-followup-panel .attendance-reminder-item')",
    );
    await tabLayouts();
    await orderedHistoryProbe();
    await evaluate("__attendanceLegacyList(true)");
    await wait(
      "!!document.querySelector('[data-workspace-action=attendance-reminder-restore]')",
    );
    await historyLayouts();
    const beforeReasonEdit = await evaluate("JSON.stringify(db)"),
      originalMarker = await evaluate("structuredClone(db.notHeldSessions[0])");
    await click("attendance-reminder-reason-edit");
    await wait(
      "!!document.querySelector('#modal:not(.hidden) .attendance-cancellation-editor')",
    );
    check(
      "OPEN_REASON_EDITOR_IS_READ_ONLY",
      beforeReasonEdit === (await evaluate("JSON.stringify(db)")),
    );
    await reasonEditorLayouts();
    await setCancellation("");
    await click("attendance-reminder-reason-save");
    await wait(
      "!EduV24.test.getState().busy&&!!document.getElementById('operationError')?.textContent",
    );
    check(
      "REASON_EDIT_VALIDATION_PRESERVES_DATA",
      beforeReasonEdit === (await evaluate("JSON.stringify(db)")),
    );
    const editedDetail =
      'علت خاص آزمایشی <img src=x onerror="bad()"> & بدون غیبت';
    await setCancellation("other", editedDetail);
    await click("attendance-reminder-reason-save");
    await wait(
      "!EduV24.test.getState().busy&&!!document.querySelector('#modal:not(.hidden) .attendance-reminder-history')",
    );
    const reasonEdit = await evaluate(`(async()=>{
      const before=JSON.parse(${JSON.stringify(beforeReasonEdit)}),marker=db.notHeldSessions[0],
        expected={...before,notHeldSessions:before.notHeldSessions.map(row=>row.id===${JSON.stringify(originalMarker.id)}?{...row,reason:'other',reasonDetail:${JSON.stringify(editedDetail)}}:row)},
        durable=EduV24.validateFullBackup(await EduV24.snapshotInstallation()).find(p=>p.period.id==='reminder-first').data,
        row=document.querySelector('.attendance-reminder-history-item');
      return {exact:JSON.stringify(db)===JSON.stringify(expected),durable:JSON.stringify(durable)===JSON.stringify(db),
        id:marker.id,recordedAt:marker.recordedAt,reason:row.querySelector('.attendance-cancellation-reason')?.dataset.reason,
        text:row.querySelector('.attendance-cancellation-detail')?.textContent,noInjection:!row.querySelector('img,script')};
    })()`);
    check(
      "EDIT_REASON_UPDATES_ONLY_SELECTED_MARKER_DURABLY_AND_ESCAPES_DETAIL",
      reasonEdit.exact &&
        reasonEdit.durable &&
        reasonEdit.id === originalMarker.id &&
        reasonEdit.recordedAt === originalMarker.recordedAt &&
        reasonEdit.reason === "other" &&
        reasonEdit.text === editedDetail &&
        reasonEdit.noInjection,
      reasonEdit,
    );
    await click("attendance-reminder-restore");
    await wait(
      "db.notHeldSessions.length===0&&!EduV24.test.getState().busy&&!!document.querySelector('.attendance-reminder-history .attendance-reminders-empty')",
    );
    const emptyHistory = await evaluate(`(()=>{
      const root=document.querySelector('#modal:not(.hidden) .attendance-reminder-history'),
        empty=root.querySelector('.attendance-reminder-history-empty.attendance-reminders-empty'),
        count=root.querySelector('.attendance-reminder-history-count');
      return {visible:!!empty&&empty.getClientRects().length>0,
        count:count?.textContent.trim(),hasTitle:!!empty?.querySelector('strong,h4'),
        noRestore:!root.querySelector('[data-workspace-action=attendance-reminder-restore]'),
        sessions:db.sessions.length,markers:db.notHeldSessions.length};
    })()`);
    check(
      "HISTORY_EMPTY_AFTER_RESTORE",
      emptyHistory.visible &&
        emptyHistory.count?.includes("۰") &&
        emptyHistory.hasTitle &&
        emptyHistory.noRestore &&
        emptyHistory.sessions === 1 &&
        emptyHistory.markers === 0,
      emptyHistory,
    );
    await evaluate("closeModal();__attendanceGoFollowup()");
    await wait(
      "!!document.querySelector('#attendanceReminderRegion .is-missing')",
    );
    check(
      "RESTORE_REMINDER",
      await evaluate("db.sessions.length===1&&db.notHeldSessions.length===0"),
    );
    const beforeFailure = await evaluate("JSON.stringify(db.sessions)");
    await evaluate(
      "document.querySelector('#attendanceReminderRegion .is-missing button').click()",
    );
    await wait(
      "!!document.querySelector('#modal:not(.hidden) .attendance-reminder-dialog')",
    );
    await evaluate("EduV24.test.failNextWrite()");
    await setCancellation("official_holiday", "تعطیلی رسمی آزمایشی");
    await click("attendance-reminder-not-held");
    await wait(
      "!EduV24.test.getState().busy&&!!document.getElementById('operationError')?.textContent",
    );
    check(
      "FAILED_WRITE_PRESERVES_DATA",
      (await evaluate("db.notHeldSessions.length===0")) &&
        (await evaluate("JSON.stringify(db.sessions)")) === beforeFailure,
    );
    await evaluate("closeModal();__attendanceGoFollowup()");
    await wait(
      "!!document.querySelector('#attendanceReminderRegion .is-missing button')",
    );
    await evaluate(
      "document.querySelector('#attendanceReminderRegion .is-missing button').click()",
    );
    await wait(
      "!!document.querySelector('#modal:not(.hidden) .attendance-reminder-dialog')",
    );
    check("REVIEW_RECOVERS_AFTER_FAILED_WRITE", true);
    await evaluate("closeModal()");
    await wait(
      "!!document.querySelector('#attendanceReminderRegion .is-incomplete button')",
    );
    await evaluate(
      "document.querySelector('#attendanceReminderRegion .is-incomplete button').click()",
    );
    await wait(
      "!!document.querySelector('#modal:not(.hidden) .attendance-reminder-dialog')",
    );
    check(
      "INCOMPLETE_NO_DESTRUCTIVE_CHOICE",
      await evaluate(
        "!document.querySelector('[data-workspace-action=attendance-reminder-not-held]')",
      ),
    );
    await reviewLayouts("incomplete");
    await click("attendance-reminder-record");
    await wait(
      "!!document.querySelector('.session-workspace[data-session-id=reminder-incomplete]')",
    );
    check(
      "EXISTING_SESSION_REMAINS_READ_ONLY",
      await evaluate(
        "!!document.querySelector('.session-workspace [data-workspace-action=session-toggle-edit]')&&!document.querySelector('.session-workspace .att-btns .present:not(:disabled)')",
      ),
    );
    await evaluate(
      "document.querySelector('[data-workspace-action=session-toggle-edit]').click()",
    );
    await evaluate(
      "document.querySelector('.att-btns[data-sid=reminder-student-b] .present').click()",
    );
    await wait(
      "db.sessions.find(s=>s.id==='reminder-incomplete').attendance['reminder-student-b']==='present'&&!EduV24.test.getState().busy",
    );
    await evaluate("closeModal();__attendanceGoFollowup()");
    await wait(
      "!!document.querySelector('#attendanceReminderRegion .attendance-reminders')&&!document.querySelector('#attendanceReminderRegion .is-incomplete')",
    );
    check(
      "COMPLETE_EXISTING",
      await evaluate(
        "db.sessions.length===1&&db.sessions[0].attendance['reminder-student-a']==='late:5'",
      ),
    );
    await evaluate(
      "document.querySelector('#attendanceReminderRegion .is-missing button').click()",
    );
    await wait(
      "!!document.querySelector('#modal:not(.hidden) .attendance-reminder-dialog')",
    );
    await click("attendance-reminder-record");
    await wait(
      "!!document.querySelector('.session-workspace')&&db.sessions.length===2&&!EduV24.test.getState().busy",
    );
    const created = await evaluate(
      '({count:db.sessions.length,unknown:db.sessions.find(s=>s.id!=="reminder-incomplete").attendance,roster:db.sessions.find(s=>s.id!=="reminder-incomplete").roster.length})',
    );
    check(
      "RECORD_MISSING_EXACT_SESSION",
      created.count === 2 &&
        created.roster === 2 &&
        Object.keys(created.unknown).length === 0,
      created,
    );
    await evaluate(`(()=>{
      const session=db.sessions.find(s=>s.id!=='reminder-incomplete');
      globalThis.__emptyReminderAudit={id:session.id,
        key:[session.date,session.period,session.schoolId,session.classId,session.lessonId].join('|'),
        session:structuredClone(session),originalConfirm:window.confirm,confirmations:[]};
    })()`);
    await evaluate("closeModal();__attendanceGoFollowup()");
    await wait(
      "!![...document.querySelectorAll('#attendanceReminderRegion .is-empty [data-key]')].find(b=>b.dataset.key===__emptyReminderAudit.key)",
    );
    const empty = await evaluate(`(()=>{
      const button=[...document.querySelectorAll('#attendanceReminderRegion .is-empty [data-key]')]
        .find(b=>b.dataset.key===__emptyReminderAudit.key);
      return {label:button.querySelector('.attendance-reminder-status').textContent,
        empty:db.sessions.find(s=>s.id===__emptyReminderAudit.id),markers:db.notHeldSessions.length};
    })()`);
    check(
      "OPENED_UNRECORDED_SESSION_IS_EMPTY_NOT_INCOMPLETE",
      empty.label.includes("ثبت شروع نشده") &&
        Object.keys(empty.empty.attendance).length === 0 &&
        empty.empty.scores.length === 0 &&
        empty.markers === 0,
      empty,
    );
    // A reminder owned by the other term must navigate to a fresh owner
    // dialog. The route itself may not silently remove a peer session.
    await evaluate(`(async()=>{
      __emptyReminderAudit.peerBefore=JSON.stringify((await EduV24.snapshotInstallation()).stores);
      await EduV24.switchPeriod('reminder-second');await __attendanceGoFollowup();
      window.confirm=message=>{__emptyReminderAudit.confirmations.push(String(message));return false};
    })()`);
    await wait(
      "!![...document.querySelectorAll('#attendanceReminderRegion .is-empty [data-key]')].find(b=>b.dataset.key===__emptyReminderAudit.key)",
    );
    await evaluate(
      "[...document.querySelectorAll('#attendanceReminderRegion .is-empty [data-key]')].find(b=>b.dataset.key===__emptyReminderAudit.key).click()",
    );
    await wait(
      "!!document.querySelector('#modal:not(.hidden) .attendance-reminder-dialog.is-empty [data-workspace-action=attendance-reminder-not-held]')",
    );
    await click("attendance-reminder-not-held");
    await wait(
      "EduV24.test.getState().workspace.id==='reminder-first'&&EduV24.getReportContext().ready&&!EduV24.test.getState().busy&&!!document.querySelector('#modal:not(.hidden) .attendance-reminder-dialog.is-empty [data-workspace-action=attendance-reminder-not-held][data-mutating=\"1\"]')",
    );
    const routed = await evaluate(`(async()=>({
      unchanged:__emptyReminderAudit.peerBefore===JSON.stringify((await EduV24.snapshotInstallation()).stores),
      confirmations:__emptyReminderAudit.confirmations.length,
      existing:JSON.stringify(db.sessions.find(s=>s.id===__emptyReminderAudit.id))===JSON.stringify(__emptyReminderAudit.session),
      markers:db.notHeldSessions.length,owner:EduV24.test.getState().workspace.id
    }))()`);
    check(
      "EMPTY_PEER_NAVIGATES_OWNER_WITHOUT_WRITING_OR_CONFIRMING",
      routed.unchanged &&
        routed.confirmations === 0 &&
        routed.existing &&
        routed.markers === 0 &&
        routed.owner === "reminder-first",
      routed,
    );
    await reviewLayouts("empty");
    await setCancellation("official_holiday", "تعطیلی رسمی آزمایشی");
    const beforeCancel = await signature();
    await click("attendance-reminder-not-held");
    await wait(
      "__emptyReminderAudit.confirmations.length===1&&!EduV24.test.getState().busy",
    );
    const canceled = await evaluate(`({
      confirmations:__emptyReminderAudit.confirmations,
      dialog:!!document.querySelector('#modal:not(.hidden) .attendance-reminder-dialog.is-empty'),
      existing:!!db.sessions.find(s=>s.id===__emptyReminderAudit.id),markers:db.notHeldSessions.length
    })`);
    check(
      "EMPTY_CONVERSION_CANCEL_IS_EXACT_NO_OP",
      beforeCancel === (await signature()) &&
        canceled.dialog &&
        canceled.existing &&
        canceled.markers === 0 &&
        canceled.confirmations.length === 1 &&
        canceled.confirmations[0].length > 30,
      canceled,
    );
    await evaluate(`(()=>{
      __emptyReminderAudit.before=structuredClone(db);
      window.confirm=message=>{__emptyReminderAudit.confirmations.push(String(message));return true};
      EduV24.test.failNextWrite();
    })()`);
    await click("attendance-reminder-not-held");
    await wait(
      "!EduV24.test.getState().busy&&!!document.getElementById('operationError')?.textContent",
    );
    const failedEmpty = await evaluate(`(async()=>{
      const durable=EduV24.validateFullBackup(await EduV24.snapshotInstallation()).find(p=>p.period.id==='reminder-first').data;
      return {same:JSON.stringify(db)===JSON.stringify(__emptyReminderAudit.before),
        durableSame:JSON.stringify(durable)===JSON.stringify(__emptyReminderAudit.before),
        existing:!!db.sessions.find(s=>s.id===__emptyReminderAudit.id),markers:db.notHeldSessions.length};
    })()`);
    check(
      "EMPTY_FAILED_ATOMIC_WRITE_PRESERVES_SESSION_AND_NO_MARKER",
      failedEmpty.same &&
        failedEmpty.durableSame &&
        failedEmpty.existing &&
        failedEmpty.markers === 0,
      failedEmpty,
    );
    await evaluate("closeModal();__attendanceGoFollowup()");
    await wait(
      "!![...document.querySelectorAll('#attendanceReminderRegion .is-empty [data-key]')].find(b=>b.dataset.key===__emptyReminderAudit.key)",
    );
    await evaluate(
      "[...document.querySelectorAll('#attendanceReminderRegion .is-empty [data-key]')].find(b=>b.dataset.key===__emptyReminderAudit.key).click()",
    );
    await wait(
      "!!document.querySelector('#modal:not(.hidden) .attendance-reminder-dialog.is-empty')",
    );
    await setCancellation("official_holiday", "تعطیلی رسمی آزمایشی");
    await click("attendance-reminder-not-held");
    await wait(
      "!db.sessions.some(s=>s.id===__emptyReminderAudit.id)&&db.notHeldSessions.length===1&&!EduV24.test.getState().busy&&document.getElementById('modal').classList.contains('hidden')",
    );
    const converted = await evaluate(`(async()=>{
      const marker=db.notHeldSessions[0],prior=__emptyReminderAudit.before,
        expected={...prior,sessions:prior.sessions.filter(s=>s.id!==__emptyReminderAudit.id),notHeldSessions:[marker]},
        old=__emptyReminderAudit.session,
        options={mode:'daily',date:old.date,schoolId:old.schoolId,classId:old.classId,audience:'management',detailLevel:'full'},
        report=EduReportModel.build(db,options,{generatedAt:new Date().toISOString()}),
        before=EduReportModel.build(prior,options,{generatedAt:new Date().toISOString()}),
        backup=await EduV24.snapshotInstallation(),
        durable=EduV24.validateFullBackup(backup).find(p=>p.period.id==='reminder-first').data;
      __emptyReminderAudit.converted=structuredClone(db);__emptyReminderAudit.backup=backup;
      return {onlyExpected:JSON.stringify(db)===JSON.stringify(expected),
        durableSame:JSON.stringify(durable)===JSON.stringify(db),
        markerExact:['date','period','schoolId','classId','lessonId'].every(k=>marker[k]===old[k]),
        reasonExact:marker.reason==='official_holiday'&&marker.reasonDetail==='تعطیلی رسمی آزمایشی',
        count:db.sessions.length,markers:db.notHeldSessions.length,
        reportCount:report.summary.sessions,beforeReportCount:before.summary.sessions,
        absence:report.summary.absent,beforeAbsence:before.summary.absent,
        noFake:db.sessions.every(s=>JSON.stringify(s)===JSON.stringify(prior.sessions.find(old=>old.id===s.id)))};
    })()`);
    check(
      "EMPTY_RETRY_CONVERTS_EXACTLY_ONE_SESSION_TO_MARKER",
      converted.onlyExpected &&
        converted.durableSame &&
        converted.markerExact &&
        converted.reasonExact &&
        converted.count === 1 &&
        converted.markers === 1 &&
        converted.noFake &&
        converted.reportCount === converted.beforeReportCount - 1 &&
        converted.absence === converted.beforeAbsence,
      converted,
    );
    const convertedBackup = await evaluate("__emptyReminderAudit.backup");
    const convertedDB = await evaluate(
      "JSON.stringify(__emptyReminderAudit.converted)",
    );
    await require("./browser-ready.cjs")({ cdp, evaluate, delay });
    check(
      "EMPTY_CONVERSION_RELOAD_DURABLE",
      convertedDB === (await evaluate("JSON.stringify(db)")),
    );
    await evaluate(`(async()=>{
      EduV24.previewFullBackup(${JSON.stringify(convertedBackup)});
      document.getElementById('fullRestoreConfirmed').checked=true;
      await EduV24.restoreFullBackup();await __attendanceGoFollowup();
    })()`);
    check(
      "EMPTY_CONVERSION_BACKUP_RESTORE_ROUNDTRIP",
      convertedDB === (await evaluate("JSON.stringify(db)")),
    );
    await wait(
      "!!document.querySelector('[data-attendance-followup-tab=not-held]')",
    );
    await evaluate(
      "document.querySelector('[data-attendance-followup-tab=not-held]').click()",
    );
    await wait(
      "!!document.querySelector('[data-workspace-action=attendance-reminder-restore]')",
    );
    await click("attendance-reminder-restore");
    await wait(
      "db.notHeldSessions.length===0&&!EduV24.test.getState().busy&&!!document.querySelector('.attendance-followup-panel .attendance-followup-empty')&&document.getElementById('modal').classList.contains('hidden')",
    );
    check(
      "PAGE_HISTORY_RESTORE_RETURNS_PENDING_WITHOUT_REVIVING_EMPTY_SESSION",
      await evaluate(
        "state.view==='attendance-reminders'&&db.sessions.length===1&&db.sessions[0].id==='reminder-incomplete'&&document.querySelector('[data-attendance-followup-tab=not-held]').getAttribute('aria-pressed')==='true'",
      ),
    );
    await evaluate("closeModal();__attendanceGoFollowup()");
    await wait(
      "!!document.querySelector('#attendanceReminderRegion .is-missing button')",
    );
    check(
      "EMPTY_MARKER_RESTORE_RETURNS_MISSING_NOT_OLD_SESSION",
      await evaluate(
        "db.sessions.length===1&&db.sessions[0].id==='reminder-incomplete'&&db.notHeldSessions.length===0&&!document.querySelector('#attendanceReminderRegion .is-empty')",
      ),
    );
    // A zero-valued activity is real recorded data, even when no attendance
    // has been entered. It must never be offered as an empty session.
    await evaluate(
      "document.querySelector('#attendanceReminderRegion .is-missing button').click()",
    );
    await wait(
      "!!document.querySelector('#modal:not(.hidden) .attendance-reminder-dialog.is-missing')",
    );
    await click("attendance-reminder-record");
    await wait(
      "!!document.querySelector('.session-workspace[data-session-mode=edit]')&&db.sessions.length===2&&!EduV24.test.getState().busy",
    );
    await evaluate(`(()=>{
      const root=document.querySelector('.session-workspace');
      globalThis.__activityReminderId=root.dataset.sessionId;
      showSessionPanel('activity');const form=root.querySelector('.session-entry-form');
      form.elements.studentId.value='reminder-student-a';form.elements.type.value='positive';
      form.elements.value.value='0';form.elements.note.value='Synthetic zero is meaningful';form.requestSubmit();
    })()`);
    await wait(
      "db.sessions.find(s=>s.id===__activityReminderId)?.scores.length===1&&!EduV24.test.getState().busy",
    );
    await evaluate("closeModal();__attendanceGoFollowup()");
    await wait(
      "!!document.querySelector('#attendanceReminderRegion .is-incomplete button')",
    );
    await evaluate(
      "document.querySelector('#attendanceReminderRegion .is-incomplete button').click()",
    );
    await wait(
      "!!document.querySelector('#modal:not(.hidden) .attendance-reminder-dialog.is-incomplete')",
    );
    check(
      "ZERO_ACTIVITY_IS_INCOMPLETE_AND_NOT_DESTRUCTIVELY_MARKABLE",
      await evaluate(`(()=>{
        const session=db.sessions.find(s=>s.id===__activityReminderId);
        return !document.querySelector('[data-workspace-action=attendance-reminder-not-held]')&&
          session.scores.length===1&&session.scores[0].value===0&&
          Object.keys(session.attendance).length===0&&db.notHeldSessions.length===0;
      })()`),
    );
    await evaluate("closeModal();__attendanceGoFollowup()");
    await wait(
      "!!document.querySelector('#attendanceReminderRegion .attendance-followup-content')",
    );
    await evaluate("__attendanceLegacyList(false)");
    await wait("!!document.querySelector('.attendance-reminder-list-dialog')");
    for (const [width, height] of [
      [320, 640],
      [390, 844],
      [768, 600],
      [1440, 900],
      [740, 360],
    ]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: width < 700,
      });
      await delay(100);
      check(
        `PENDING_LIST_FITS_${width}_${height}`,
        await evaluate(`(()=>{
        const root=document.querySelector('.attendance-reminder-list-dialog'),
          shell=root.closest('.modal-dialog').getBoundingClientRect(),
          body=root.closest('.modal-body'),
          list=root.querySelector('.attendance-reminder-scroll'),
          close=root.querySelector('[data-workspace-action=close]').getBoundingClientRect();
        return shell.left>=0&&shell.right<=innerWidth&&shell.top>=0&&shell.bottom<=innerHeight+1&&
          body.scrollHeight<=body.clientHeight+1&&root.scrollWidth<=root.clientWidth+1&&
          close.bottom<=shell.bottom&&close.height>=44&&list.clientHeight>40&&
          [...root.querySelectorAll('.attendance-reminder-item')].every(row=>
            parseFloat(getComputedStyle(row).borderInlineStartWidth)===0);
      })()`),
      );
      const shot = await cdp("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(
        path.join(directory, `pending-list-${width}-${height}.png`),
        Buffer.from(shot.data, "base64"),
      );
    }
    check(
      "BOUNDED_FULL_LIST",
      await evaluate(
        "document.querySelectorAll('.attendance-reminder-list-dialog .attendance-reminder-item').length===10",
      ),
    );
  } catch (error) {
    console.error(
      "Attendance reminder browser primary failure: " +
        (error.stack || String(error)),
    );
    throw error;
  } finally {
    if (!(await evaluate("!!globalThis.EduV24?.getReportContext?.().ready")))
      await require("./browser-ready.cjs")({ cdp, evaluate, delay });
    await evaluate(`(async()=>{
      if(globalThis.__emptyReminderAudit?.originalConfirm)
        window.confirm=__emptyReminderAudit.originalConfirm;
      delete globalThis.__emptyReminderAudit;delete globalThis.__activityReminderId;
      delete globalThis.__attendanceGoFollowup;delete globalThis.__attendanceLegacyList;
      closeModal();EduV24.previewFullBackup(${JSON.stringify(original)});
      document.getElementById('fullRestoreConfirmed').checked=true;
      await EduV24.restoreFullBackup();
    })()`);
  }
  check(
    "PREVIEWS",
    fs.readdirSync(directory).filter((name) => name.endsWith(".png")).length ===
      72,
    { directory, fixture },
  );
}

module.exports = { run, seedReminders };
if (require.main === module)
  main({
    stage: "attendance-reminders",
    runExtra: run,
  }).catch((error) => {
    console.error(error.stack || String(error));
    process.exitCode = 2;
  });
