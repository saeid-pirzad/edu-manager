"use strict";
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { setup } = require("./daily-session-browser.cjs");
const { main } = require("./data-integrity.cjs");

main({
  stage: "session-history-pagination",
  runExtra: async (env) => {
    const { evaluate, cdp, cases } = env;
    const directory = fs.mkdtempSync(
      path.join(os.tmpdir(), "edu-history-pages-"),
    );
    const check = (name, result) => {
      cases.push({ name, pass: result === true, observed: result });
      if (result !== true) throw Error(name + ": " + JSON.stringify(result));
    };
    await require("./browser-ready.cjs")(env);
    try {
      await evaluate(`(${setup.toString()})()`);
      await evaluate(`(async()=>{
        const audit=globalThis.__dailySessionAudit,seed=structuredClone(db.sessions[0]);
        const range=EduAcademicYear.range(db.settings.academicYear);
        const offset=(audit.day-getDayIdxFromDate(range.start)+7)%7;
        for(let week=0,added=0;added<17;week++){
          const date=new Date(Date.parse(range.start+'T12:00:00Z')+(offset+week*7)*86400000).toISOString().slice(0,10);
          if(date===seed.date)continue;
          db.sessions.push({...structuredClone(seed),id:'history-'+(++added),date});
        }
        db.sessions.push({...structuredClone(seed),id:'other-period',period:1});
        await saveDB();await EduV24.test.settle();
        audit.expected=JSON.stringify(db.sessions.filter(s=>s.classId===audit.ids.classroom&&s.period===0&&getDayIdxFromDate(s.date)===audit.day).sort((a,b)=>b.date.localeCompare(a.date)).map(s=>s.id));
        audit.oldest=JSON.parse(audit.expected).at(-1);
        audit.before=JSON.stringify(db.sessions);
      })()`);
      for (const width of [320, 390, 768, 1280]) {
        await cdp("Emulation.setDeviceMetricsOverride", {
          width,
          height: 900,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await evaluate(
          `(()=>{closeModal();goMaster();clickMasterCell(__dailySessionAudit.day,0);})()`,
        );
        check(
          "history initial page is compact with navigation and no horizontal overflow " +
            width,
          await evaluate(`(()=>{
          const section=document.querySelector('.session-setup-history'),pager=section.querySelector('.session-history-pager'),modal=document.getElementById('modalBody');
          const selected=getComputedStyle(pager.querySelector('[aria-current="page"]'));
          return section.querySelectorAll('.session-setup-recent-item').length===3&&section.dataset.historyPage==='0'&&
            selected.backgroundColor==='rgb(195, 68, 67)'&&selected.color==='rgb(255, 255, 255)'&&selected.borderRadius==='5px'&&
            pager.querySelector('[aria-label="قبلی"]').disabled&&pager.querySelector('[aria-current="page"]').getAttribute('aria-label')==='صفحه ۱'&&
            pager.scrollWidth<=pager.clientWidth+1&&modal.scrollWidth<=modal.clientWidth+1&&[...pager.querySelectorAll('button')].every(b=>b.getBoundingClientRect().height>=44);
        })()`),
        );
        check(
          "history forms a distinct compact list with row separators rather than input-like boxes " +
            width,
          await evaluate(`(()=>{
          const section=document.querySelector('.session-setup-history'),header=section.querySelector('header'),title=header.querySelector('h4'),badge=header.querySelector('span');
          const rect=e=>e.getBoundingClientRect(),style=e=>getComputedStyle(e),blue=color=>{const values=color.match(/[\\d.]+/g)?.slice(0,3).map(Number)||[];return values.length===3&&values[2]-values[0]>=20};
          const titleBox=rect(title),badgeBox=rect(badge),rows=[...section.querySelectorAll('.session-setup-recent-item')];
          const list=section.querySelector('.session-setup-recent'),field=document.getElementById('sessNewLesson');
          return style(title).color===style(badge).color&&blue(style(badge).color)&&style(badge).backgroundColor!=='rgba(0, 0, 0, 0)'&&style(badge).boxShadow==='none'&&style(badge).backgroundImage==='none'&&
            style(header).backgroundColor!==style(field).backgroundColor&&style(list).backgroundColor!==style(field).backgroundColor&&
            titleBox.left>=badgeBox.right+7&&rect(header).height<=44&&style(title).fontSize==='13px'&&style(badge).fontSize==='11px'&&
            rows.every((row,index)=>{
              const box=rect(row),copy=row.querySelector('.session-setup-recent-copy'),date=copy.querySelector('strong'),meta=copy.querySelector('small'),arrow=row.querySelector('.session-setup-recent-arrow'),cs=style(row);
              return box.height>=44&&box.height<=64&&
                ['Right','Bottom','Left'].every(side=>cs['border'+side+'Width']==='0px')&&cs.borderTopWidth===(index?'1px':'0px')&&
                cs.boxShadow==='none'&&cs.backgroundImage==='none'&&['::before','::after'].every(pseudo=>{const ps=getComputedStyle(row,pseudo);return ['none','normal'].includes(ps.content)||ps.display==='none'})&&
                blue(style(date).color)&&blue(style(arrow).color)&&style(arrow).boxShadow==='none'&&style(arrow).backgroundImage==='none'&&
                style(date).color!==style(meta).color&&style(date).fontSize==='12px'&&style(meta).fontSize==='10px'&&
                rect(copy).left>=rect(arrow).right+7&&rect(copy).right<=box.right-3&&
                rect(arrow.querySelector('svg')).width===18&&rect(arrow.querySelector('svg')).height===18&&
                row.scrollWidth<=row.clientWidth+1&&(!index||Math.abs(box.top-rect(rows[index-1]).bottom)<=1);
            });
        })()`),
        );
        check(
          "all 18 dates remain reachable and ordered without changing the form or stored session data " +
            width,
          await evaluate(`(()=>{
          const date=document.getElementById('sessNewDate');date.value='2026-11-18';
          const form=()=>['sessNewClass','sessNewLesson','sessNewDate'].map(id=>document.getElementById(id).value).join('|');
          const before=form(),seen=[];let count=0;
          while(count++<10){
            const section=document.querySelector('.session-setup-history');
            seen.push(...[...section.querySelectorAll('.session-setup-recent-item')].map(b=>b.getAttribute('data-legacy-click-arg0')));
            const next=section.querySelector('[aria-label="بعدی"]');if(next.disabled)break;next.click();
          }
          const section=document.querySelector('.session-setup-history');
          return JSON.stringify(seen)===__dailySessionAudit.expected&&new Set(seen).size===18&&section.dataset.historyPage==='5'&&
            section.querySelectorAll('.session-setup-recent-item').length===3&&form()===before&&JSON.stringify(db.sessions)===__dailySessionAudit.before;
        })()`),
        );
        await evaluate(
          `document.querySelector('.session-setup-history').scrollIntoView({block:'end'});`,
        );
        const shot = await cdp("Page.captureScreenshot", { format: "png" });
        fs.writeFileSync(
          path.join(directory, "history-" + width + ".png"),
          Buffer.from(shot.data, "base64"),
        );
        check(
          "page numbers navigate directly and clamp invalid targets " + width,
          await evaluate(`(()=>{
          renderSessionSetupHistory(0);
          document.querySelector('.session-history-pages [aria-label="صفحه ۲"]').click();
          const second=document.querySelector('.session-setup-history').dataset.historyPage==='1';
          renderSessionSetupHistory(1000);const last=document.querySelector('.session-setup-history').dataset.historyPage==='5';
          renderSessionSetupHistory(-1000);return second&&last&&document.querySelector('.session-setup-history').dataset.historyPage==='0';
        })()`),
        );
      }
      check(
        "sessions beyond the former 15-item limit open their original read-only record",
        await evaluate(`(()=>{
        renderSessionSetupHistory(5);
        [...document.querySelectorAll('.session-setup-recent-item')].find(b=>b.getAttribute('data-legacy-click-arg0')===__dailySessionAudit.oldest).click();
        return currentSessionId===__dailySessionAudit.oldest&&!!document.querySelector('.session-workspace [data-session-edit-control]');
      })()`),
      );
      await evaluate(
        `(()=>{closeModal();goMaster();clickMasterCell(__dailySessionAudit.day,1);})()`,
      );
      check(
        "single page history has no unnecessary pager",
        await evaluate(
          `document.querySelectorAll('.session-setup-recent-item').length===1&&!document.querySelector('.session-history-pager')`,
        ),
      );
    } finally {
      await evaluate(
        `(async()=>{const a=globalThis.__dailySessionAudit;if(a)await a.restore(a.original);delete globalThis.__dailySessionAudit;})()`,
      );
      console.log("History pagination audit images: " + directory);
    }
  },
});
