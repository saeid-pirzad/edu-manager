"use strict";
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
async function run(env) {
  const { evaluate, cdp, cases } = env;
  await require("./browser-ready.cjs")(env);
  await evaluate(
    "(" + require("./report-surface-layout.cjs").setup.toString() + ")()",
  );
  await evaluate(
    "globalThis.__showStudentReport=" +
      require("./student-report-browser.cjs").showStudentReport.toString(),
  );
  const previews = fs.mkdtempSync(
    path.join(os.tmpdir(), "edu-parent-performance-"),
  );
  try {
    await evaluate(`(async () => {
      const fixture = await EduV24.snapshotInstallation();
      const selected = __reportSurfaceIds.a + '_student_1';
      for (const record of fixture.stores.records) {
        if (!record.logical.startsWith('session:') || record.value.classId !== __reportSurfaceIds.a) continue;
        record.value.scores.push(
          { studentId: selected, type: 'mostamar', value: 0, note: 'نمره صفر واقعی برای بررسی تفاوت صفر و ثبت‌نشده' },
          { studentId: selected, type: 'payani', value: 13.25, note: 'PERFORMANCE_PAYANI نمره پایانی ثبت‌شده در جلسه' },
          { studentId: selected, type: 'positive', value: 0.25, note: 'PERFORMANCE_POSITIVE تمرین عملی شبکه' },
          { studentId: selected, type: 'positive', value: 0.1, note: 'همکاری در اجرای تمرین عملی و توضیح گام‌های عیب‌یابی شبکه برای هم‌گروهی‌ها' },
          { studentId: selected, type: 'negative', value: 0.5, note: 'PERFORMANCE_NEGATIVE تأخیر در تحویل تمرین' },
          { studentId: selected, type: 'negative', value: 0.2, note: 'پیگیری تکمیل مستندات تمرین عملی' },
          { studentId: selected, type: 'activity', value: 3, note: 'PERFORMANCE_ACTIVITY اجرای دستور ping 192.168.1.1 و تحلیل نتیجه' },
          { studentId: selected, type: 'homework', value: 0, note: 'PERFORMANCE_HOMEWORK تکلیف ثبت شده؛ صفر به معنی فقدان ثبت نیست' },
          { studentId: __reportSurfaceIds.a + '_student_2', type: 'positive', value: 19, note: 'PRIVATE_PERFORMANCE_NOTE' }
        );
      }
      EduV24.previewFullBackup(fixture);
      document.getElementById('fullRestoreConfirmed').checked = true;
      await EduV24.restoreFullBackup();
      await EduV24.test.settle();
    })()`);
    for (const mode of ["daily", "annual"]) {
      const generated = await evaluate(`(async () => {
        const m = await __showStudentReport({schoolId:__reportSurfaceIds.school,classId:__reportSurfaceIds.a,studentId:__reportSurfaceIds.a+'_student_1',...('${mode}'==='daily'?{from:'2026-11-02',to:'2026-11-02'}:{})});
        const doc = document.querySelector('.student-report-document');
        const profile = doc.querySelector('.report-parent-performance');
        const records = m.sessions.flatMap(s => s.participants.flatMap(p => p.scores));
        const profileRecords = m.parentPerformance?.lessons.flatMap(l => l.records) || [];
        const number = node => Number((node?.textContent || '').replace(/[۰-۹]/g, digit => '۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)).replace(/[٠-٩]/g, digit => '٠١٢٣٤٥٦٧٨٩'.indexOf(digit)).replace(/٫/g, '.').replace(/−/g, '-').replace(/[^0-9.+-]/g, ''));
        const multiple = '${mode}' === 'annual' ? 2 : 1;
        const lesson = profile?.querySelector('.report-performance-lesson');
        const disclosure = doc.querySelector('details[data-student-section="attendance"]');
        const gradeDisclosure = doc.querySelector('details.periodic-karnameh');
        const gradePager = gradeDisclosure?.querySelector('.periodic-karnameh-pagination');
        const detailsClosed = !!disclosure && !disclosure.open;
        disclosure.querySelector(':scope > summary').click();
        const rows = [...disclosure.querySelectorAll('.student-attendance-table tbody tr')];
        const sessionsShown = disclosure.open && disclosure.querySelectorAll('[data-attendance-record]').length === m.sessions.length && rows.every(row => row.getBoundingClientRect().height > 0);
        disclosure.querySelector(':scope > summary').click();
        return {
          full: m.detailLevel === 'full' && m.studentReport === true && m.audience === 'parent',
          overview: !!doc.querySelector('.report-parent-performance'),
          detailsClosed,
          detailsToggle: sessionsShown && !disclosure.open,
          allActivities: profile.querySelectorAll('.report-performance-evidence tbody tr').length === records.length && !disclosure.querySelector('.report-session-scores'),
          allSessions: disclosure.querySelectorAll('[data-attendance-record]').length === m.sessions.length && rows.length === new Set(m.sessions.map(s=>JSON.stringify([s.date,s.lessonId]))).size && !doc.querySelector('.report-session-disclosure,.periodic-session'),
          weekdayColumn: disclosure.querySelector('.student-attendance-table thead th')?.textContent === 'روز' && [...disclosure.querySelectorAll('[data-attendance-date]')].every(body => body.querySelectorAll('.student-attendance-weekday').length === 1 && body.querySelector('.student-attendance-weekday').rowSpan === body.rows.length),
          noPeer: !doc.textContent.includes('سیدمحمدحسین دانش‌آموز نمونه') && !doc.textContent.includes('علی هنرجوی آزمایشی') && !doc.textContent.includes('PRIVATE_PERFORMANCE_NOTE') && !JSON.stringify(m).includes('PRIVATE_PERFORMANCE_NOTE'),
          onlySelected: m.sessions.every(s => s.participants.every(p => p.studentId === m.student.id)),
          profileLessons: !!m.parentPerformance && profile.querySelectorAll('.report-performance-lesson').length === m.parentPerformance.lessons.length && m.parentPerformance.lessons.length === 1,
          evidenceRows: profile.querySelectorAll('.report-performance-record').length === records.length && profileRecords.length === records.length && records.length === 9 * multiple,
          oneUnifiedEvidenceTable: !profile.querySelector('.report-performance-grade-types') && profile.querySelectorAll('table').length === m.parentPerformance.lessons.filter(course => course.records.length).length && [...profile.querySelectorAll('.report-performance-record')].every((row,index) => row.closest('table').classList.contains('report-performance-evidence') && row.querySelector('[data-performance-type]').dataset.performanceType === profileRecords[index].type && number(row.querySelector('td strong bdi')) === profileRecords[index].value && row.textContent.includes(profileRecords[index].note || '')) && ['classGrade','mostamar','payani','positive','negative','homework','activity'].every(type => !!profile.querySelector('.report-performance-evidence [data-performance-type="'+type+'"]')),
          positiveSum: Math.abs(number(lesson?.querySelector('[data-performance-field="positive"]')) - 0.35 * multiple) < 1e-9,
          negativeSum: Math.abs(Math.abs(number(lesson?.querySelector('[data-performance-field="negative"]'))) - 0.7 * multiple) < 1e-9,
          activitySum: number(lesson?.querySelector('[data-performance-field="activity"]')) === 3 * multiple,
          homeworkZero: !!lesson?.querySelector('[data-performance-field="homework"]') && number(lesson.querySelector('[data-performance-field="homework"]')) === 0,
          classGradeTotal: number(lesson?.querySelector('[data-performance-field="grade-total"]')) === 17 * multiple && Math.abs(m.parentPerformance.lessons[0].grades.average - (17+13.25)/3) < 1e-12,
          fiveSummaryCards: JSON.stringify([...lesson.querySelectorAll('[data-performance-metric]')].map(card => card.dataset.performanceMetric)) === JSON.stringify(['activity','homework','positive','negative','grades']) && ['فعالیت‌ها','تکلیف‌ها','مثبت‌ها','منفی‌ها','نمرهٔ کلاسی'].every(label => lesson.querySelector('.report-performance-overview').textContent.includes(label)),
          clearPresence: number(lesson?.querySelector('[data-performance-field="present"]')) === multiple && !!lesson?.querySelector('.report-performance-presence-bar') && lesson.querySelector('.report-performance-presence').textContent.includes('از') && !/[٪%]/.test(lesson.querySelector('.report-performance-presence').textContent) && lesson.querySelectorAll('.report-performance-exceptions [data-performance-attendance]').length === 0 && lesson.querySelector('.report-performance-exceptions').textContent.includes('بدون غیبت ثبت‌شده'),
          evidenceNotes: ['PERFORMANCE_POSITIVE', 'PERFORMANCE_NEGATIVE', 'PERFORMANCE_ACTIVITY', 'PERFORMANCE_HOMEWORK', 'PERFORMANCE_PAYANI', 'نمره صفر واقعی'].every(note => profile.textContent.includes(note)),
          conciseProfile: !profile.querySelector('.report-performance-observations,.report-performance-metrics,.report-performance-facts,[data-performance-field="average"],[data-performance-field="net"]') && profile.querySelectorAll('.report-performance-method').length === 1 && profile.querySelector('.report-performance-method').textContent.length < 200 && [...profile.querySelectorAll('.report-performance-lesson')].every(course => !!course.querySelector('.report-performance-overview') && !!course.querySelector('.report-performance-presence') && !/کمترین|بیشترین|آخرین/.test(course.querySelector('.report-performance-overview').textContent)),
          noGuessedGrade: !profile.querySelector('[data-performance-field="suggested"],[data-performance-field="suggested-grade"],[data-performance-field="final"]') && !Object.hasOwn(m.parentPerformance, 'suggestedGrade') && !Object.hasOwn(m.parentPerformance, 'finalGrade'),
          grades: m.annualGrades.length > 0,
          gradeDisclosureClosed: !!gradeDisclosure && !gradeDisclosure.open && gradeDisclosure.querySelector(':scope > summary strong')?.textContent === 'کارنامهٔ نمرات' && gradeDisclosure.querySelector('.periodic-karnameh-body').getBoundingClientRect().height === 0,
          oneGradeSheet: gradeDisclosure?.querySelectorAll('.karnameh-student-sheet').length === 1 && gradeDisclosure.querySelector('.karnameh-student-sheet').dataset.studentId === m.student.id,
          noNestedGradePager: !gradePager && !!document.querySelector('.student-report-pagination [role="status"][aria-live="polite"]'),
          sharedKarnameh: !!doc.querySelector('.periodic-karnameh .karnameh-student-sheet .karnameh-assessment-table'),
          oldGradeCardsRemoved: !doc.querySelector('.annual-grades,.assessment-student'),
          onlyOfficialGradePrint: doc.querySelectorAll('.periodic-karnameh .karnameh-report-actions button').length===1 && !!doc.querySelector('.periodic-karnameh .karnameh-report-actions [data-workspace-action="print"]') && !doc.querySelector('.periodic-karnameh .karnameh-student-pagination'),
          embeddedLegendHidden: [...doc.querySelectorAll('.periodic-karnameh .karnameh-sheet-note')].every(note => getComputedStyle(note).display === 'none'),
        };
      })()`);
      cases.push({
        id: "PARENT_COMPLETE_" + mode,
        name: "Complete isolated parent performance: " + mode,
        pass: Object.values(generated).every(Boolean),
        observed: generated,
      });
      await evaluate(
        "document.querySelector('[data-student-section=performance]').open=true",
      );
      for (const width of [320, 360, 390, 430, 700, 768, 1024, 1280]) {
        await cdp("Emulation.setDeviceMetricsOverride", {
          width,
          height: 1000,
          deviceScaleFactor: 1,
          mobile: width < 1000,
        });
        const fits = await evaluate(`(() => {
          const doc = document.querySelector('.periodic-document');
          const disclosure = doc.querySelector('details[data-student-section="attendance"]');
          const toggle = disclosure.querySelector(':scope > summary');
          disclosure.open = true;
          const centered = [...disclosure.querySelectorAll('.student-attendance-table th,.student-attendance-table td')].every(cell => getComputedStyle(cell).textAlign === 'center');
          const fits = toggle.getBoundingClientRect().height >= 52 && toggle.getBoundingClientRect().height <= 84 && getComputedStyle(toggle).backgroundColor !== 'rgba(0, 0, 0, 0)' && parseFloat(getComputedStyle(toggle).borderTopWidth) === 1 && document.documentElement.scrollWidth <= innerWidth + 1 && [doc, toggle, ...doc.querySelectorAll('.student-attendance-table,.student-attendance-table td,.student-attendance-table th,.report-parent-performance,.report-performance-lesson,.report-performance-overview,[data-performance-metric],.report-performance-evidence,.report-performance-evidence td,.report-performance-evidence th')].every(n => n.scrollWidth <= n.clientWidth + 1);
          disclosure.open = false;
          return fits && centered;
        })()`);
        cases.push({
          id: "PARENT_LAYOUT_" + mode + "_" + width,
          name: "Parent performance fits " + mode + " at " + width,
          pass: fits,
        });
        if (mode === "daily" && [320, 390, 768].includes(width)) {
          await evaluate(
            "(() => { const attendance = document.querySelector('[data-student-section=attendance]'); attendance.open=true; attendance.scrollIntoView({block:'start'}); window.scrollBy(0,-(document.querySelector('.topbar')?.getBoundingClientRect().height||64)-12); })()",
          );
          const attendanceShot = await cdp("Page.captureScreenshot", {
            format: "png",
          });
          fs.writeFileSync(
            path.join(previews, "attendance-" + width + ".png"),
            Buffer.from(attendanceShot.data, "base64"),
          );
          await evaluate(
            "document.querySelector('[data-student-section=attendance]').open=false",
          );
        }
        const compactTables = await evaluate(`(() => {
          const profile = document.querySelector('.report-parent-performance');
          const tables = [...profile.querySelectorAll('table')];
          return tables.length === 1 && !profile.querySelector('.report-performance-grade-types') && tables.every(table => table.classList.contains('report-performance-evidence') && table.dataset.mobileLayout === 'compact' && getComputedStyle(table).display === 'table' && getComputedStyle(table.tHead).display === 'table-header-group' && [...table.tBodies].every(body => getComputedStyle(body).display === 'table-row-group' && [...body.rows].every(row => getComputedStyle(row).display === 'table-row')));
        })()`);
        cases.push({
          id: "PARENT_COMPACT_TABLES_" + mode + "_" + width,
          name:
            "All grades and activities share one compact evidence table at " +
            width,
          pass: compactTables,
        });
        const cardSizes = await evaluate(`(() => {
          const cards = [...document.querySelectorAll('.report-parent-performance [data-performance-metric]')];
          const mobile = innerWidth <= 700;
          const compact = !mobile && innerWidth <= 1100;
          const labels = {activity:['فعالیت‌ها','فعالیت'],homework:['تکلیف‌ها','تکلیف'],positive:['مثبت‌ها','مثبت'],negative:['منفی‌ها','منفی'],grades:['نمرهٔ کلاسی','نمره']};
          const measurements = cards.map(card => {
            const style=getComputedStyle(card),bounds=card.getBoundingClientRect(),dt=card.querySelector('dt'),caption=card.querySelector('small');
            return {kind:card.dataset.performanceMetric,top:bounds.top,width:bounds.width,height:bounds.height,minHeight:parseFloat(style.minHeight),padding:parseFloat(style.paddingTop),label:parseFloat(getComputedStyle(dt).fontSize),visibleLabel:dt.innerText.trim(),accessibleLabel:card.getAttribute('aria-label')||dt.getAttribute('aria-label')||'',value:parseFloat(getComputedStyle(card.querySelector('dd')).fontSize),caption:parseFloat(getComputedStyle(caption).fontSize),captionHidden:getComputedStyle(caption).display==='none',fits:card.scrollWidth<=card.clientWidth+1&&card.scrollHeight<=card.clientHeight+1};
          });
          const oneEqualRow=measurements.every(card=>Math.abs(card.top-measurements[0].top)<=1&&Math.abs(card.width-measurements[0].width)<=1);
          return {mobile,compact,oneEqualRow,measurements,correct:cards.length===5&&(!mobile||oneEqualRow)&&measurements.every(card=>card.fits&&(mobile ? card.minHeight===46&&card.padding<=3&&card.label<=10&&card.value<=16&&card.height<=52&&card.captionHidden&&card.visibleLabel===labels[card.kind][1]&&card.accessibleLabel.includes(card.kind==='grades'?'جمع نمره‌های کلاسی':'جمع امتیاز '+labels[card.kind][0]) : compact ? card.minHeight===60&&card.padding<=5&&card.label<=10.5&&card.value<=18&&card.caption<=9&&card.height<=76&&!card.captionHidden&&card.visibleLabel===labels[card.kind][0] : card.minHeight>=84&&card.value===22&&!card.captionHidden&&card.visibleLabel===labels[card.kind][0]))};
        })()`);
        cases.push({
          id: "PARENT_CARD_SIZING_" + mode + "_" + width,
          name:
            "Five mobile cards share one row while tablet/desktop sizing and labels remain intact at " +
            width,
          pass: cardSizes.correct,
          observed: cardSizes,
        });
        const reportGap = await evaluate(`(() => {
          const disclosure = document.querySelector('.periodic-document details[data-student-section="attendance"]');
          const title = document.querySelector('.periodic-karnameh > summary');
          const gap = title.getBoundingClientRect().top - disclosure.getBoundingClientRect().bottom;
          return { closed: !disclosure.open, gap, separated: gap >= 16 };
        })()`);
        cases.push({
          id: "PARENT_KARNAMEH_GAP_" + mode + "_" + width,
          name:
            "Closed session details leave clear space before karnameh at " +
            width,
          pass: reportGap.closed && reportGap.separated,
          observed: reportGap,
        });
        const tableAndExports = await evaluate(`(() => {
          const doc = document.querySelector('.periodic-document');
          const gradeDisclosure = doc.querySelector('details.periodic-karnameh');
          gradeDisclosure.querySelector(':scope > summary').click();
          const tables = [...doc.querySelectorAll('table')].filter(table => table.getBoundingClientRect().height > 0);
          const cells = tables.flatMap(table => [...(table.tBodies[table.tBodies.length - 1]?.rows || [])].slice(-1).flatMap(row => [...row.cells]).filter(cell => cell.getBoundingClientRect().height > 0));
          const missingBorders = cells.filter(cell => { const style = getComputedStyle(cell); return parseFloat(style.borderBottomWidth) < 1 || style.borderBottomStyle === 'none' || style.borderBottomColor === 'rgba(0, 0, 0, 0)'; }).map(cell => ({ text: cell.textContent.slice(0, 60), border: getComputedStyle(cell).borderBottom }));
          const actions = [...doc.querySelectorAll('.periodic-export-actions button')];
          const result = { tables: tables.length, cells: cells.length, missingBorders, bordersComplete: gradeDisclosure.open && tables.length >= 2 && !!doc.querySelector('.periodic-karnameh .karnameh-assessment-table') && cells.length > 0 && missingBorders.length === 0, exportsMinimal: actions.length === 3 && !doc.querySelector('.periodic-export-actions [data-legacy-click="reports-periodic-document:1"],.periodic-export-actions [data-legacy-click="reports-periodic-document:2"]') && !actions.some(button => /فایل متن|JSON/.test(button.textContent)) };
          gradeDisclosure.querySelector(':scope > summary').click();
          return { ...result, gradeDisclosureClosed: !gradeDisclosure.open };
        })()`);
        cases.push({
          id: "PARENT_TABLE_BORDERS_EXPORTS_" + mode + "_" + width,
          name:
            "Report tables retain final-row rules and only print/Excel actions at " +
            width,
          pass:
            tableAndExports.bordersComplete &&
            tableAndExports.exportsMinimal &&
            tableAndExports.gradeDisclosureClosed,
          observed: tableAndExports,
        });
        if (mode === "annual") {
          const annualStatus = await evaluate(`(() => {
            const strip = document.querySelector('.student-report-range');
            const model = EduStudentReports.getLast();
            return { noSourceNote: !document.querySelector('#studentReportSourceStatus,.student-report-range-note'), annualOwner: model.gradePeriods.length===1&&model.gradePeriods[0].id===EduV24.getReportContext().id, fits: !!strip && strip.scrollWidth <= strip.clientWidth + 1, errorsRetained: document.querySelector('#studentReportError')?.getAttribute('role')==='alert' };
          })()`);
          cases.push({
            id: "PARENT_ANNUAL_STATUS_" + width,
            name:
              "Student report preserves both source terms without redundant explanatory text at " +
              width,
            pass: Object.values(annualStatus).every(Boolean),
            observed: annualStatus,
          });
        }
        await evaluate(
          "document.querySelector('.report-parent-performance').scrollIntoView({block:'start'}); window.scrollBy(0, -(document.querySelector('.topbar')?.getBoundingClientRect().height || 64) - 12)",
        );
        const shot = await cdp("Page.captureScreenshot", { format: "png" });
        fs.writeFileSync(
          path.join(previews, mode + "-" + width + ".png"),
          Buffer.from(shot.data, "base64"),
        );
        await evaluate(
          "document.querySelector('.periodic-karnameh > summary').click();document.querySelector('.periodic-karnameh').scrollIntoView({block:'start'})",
        );
        const gradeShot = await cdp("Page.captureScreenshot", {
          format: "png",
        });
        fs.writeFileSync(
          path.join(previews, mode + "-grades-" + width + ".png"),
          Buffer.from(gradeShot.data, "base64"),
        );
        await evaluate(
          "document.querySelector('.periodic-karnameh > summary').click()",
        );
        if (width === 390 || width === 1280) {
          const printed = await evaluate(`(async () => {
            const source = document.querySelector('.report-parent-performance');
            const signature = node => JSON.stringify([...node.querySelectorAll('.report-performance-record')].map(row => row.textContent));
            const evidence = signature(source);
            const summary = node => JSON.stringify([...node.querySelectorAll('[data-performance-metric]')].map(card => [card.dataset.performanceMetric,card.textContent]));
            const summaryEvidence = summary(source);
            globalThis.__EDU_PRINT_TEST__ = true;
            try {
              if (!await EduStudentReports.output('print')) throw Error('Parent performance print preparation failed');
            } finally {
              delete globalThis.__EDU_PRINT_TEST__;
            }
            const copy = document.querySelector('#printRoot .report-parent-performance');
            const unifiedEvidence = !copy.querySelector('.report-performance-grade-types') && copy.querySelectorAll('table').length === EduStudentReports.getLast().parentPerformance.lessons.filter(lesson=>lesson.records.length).length;
            const printRoot = document.getElementById('printRoot');
            const expandedSessions = printRoot.querySelectorAll('.student-attendance-table [data-attendance-record]').length === EduStudentReports.getLast().sessions.length && !printRoot.querySelector('.student-attendance-months') && [...printRoot.querySelectorAll('[data-attendance-month]')].every(body => body.dataset.monthVisible === 'true');
            const expandedDetails = !!printRoot.querySelector('[data-student-section="attendance"][data-print-expanded="true"]') && !printRoot.querySelector('details[data-student-section="attendance"], .report-session-disclosure');
            window.addEventListener('beforeprint', () => {
              const printable = document.querySelector('#printRoot .report-parent-performance');
              globalThis.__parentProfilePrinted = !!printable && signature(printable) === evidence && summary(printable) === summaryEvidence;
            }, { once: true });
            return { unifiedEvidence, sameEvidence: !!copy && signature(copy) === evidence, sameSummary: !!copy && summary(copy) === summaryEvidence, noPeer: !copy?.textContent.includes('PRIVATE_PERFORMANCE_NOTE'), sourcePreserved: signature(document.querySelector('#karnamehTabOutput .report-parent-performance')) === evidence, expandedSessions, expandedDetails, liveDetailsClosed: [...document.querySelectorAll('#karnamehTabOutput details[data-student-section="attendance"],#karnamehTabOutput details.periodic-karnameh')].every(details => !details.open) };
          })()`);
          await cdp("Emulation.setEmulatedMedia", { media: "print" });
          const attendancePrint = await evaluate(`(() => {
            const root = document.getElementById('printRoot');
            const icons = [...root.querySelectorAll('.student-report-icon svg')];
            const bodies = [...root.querySelectorAll('.student-attendance-table tbody')];
            const labels = [...root.querySelectorAll('.student-attendance-label')];
            return {
              iconsSized: icons.length === 2 && icons.every(icon => icon.getBoundingClientRect().width <= 20 && icon.getBoundingClientRect().height <= 20),
              headingsCompact: [...root.querySelectorAll('.student-report-toggle')].every(heading => heading.getBoundingClientRect().height < 60),
              allMonthsVisible: bodies.length > 0 && bodies.every(body => getComputedStyle(body).display === 'table-row-group' && body.getBoundingClientRect().height > 0),
              fullStatuses: labels.length > 0 && labels.every(label => getComputedStyle(label).display !== 'none'),
              noPager: !root.querySelector('.student-attendance-months')
            };
          })()`);
          cases.push({
            id: "PARENT_ATTENDANCE_PDF_" + mode + "_" + width,
            name: "PDF retains every attendance month with compact icons and full status labels",
            pass: Object.values(attendancePrint).every(Boolean),
            observed: attendancePrint,
          });
          const printLayout = await evaluate(`(() => {
            const profile = document.querySelector('#printRoot .report-parent-performance');
            const fullLabels={activity:'فعالیت‌ها',homework:'تکلیف‌ها',positive:'مثبت‌ها',negative:'منفی‌ها',grades:'نمرهٔ کلاسی'};
            const fullLabelsAndCaptions=[...profile.querySelectorAll('[data-performance-metric]')].every(card=>card.querySelector('dt').innerText.trim()===fullLabels[card.dataset.performanceMetric]&&getComputedStyle(card.querySelector('small')).display!=='none'&&card.querySelector('small').getBoundingClientRect().height>0);
            const rows = [...profile.querySelectorAll('.report-performance-record')];
            const lastCells = [...document.querySelectorAll('#printRoot .periodic-document table')].flatMap(table => [...(table.tBodies[table.tBodies.length - 1]?.rows || [])].slice(-1).flatMap(row => [...row.cells]).filter(cell => cell.getBoundingClientRect().height > 0));
            const bottomBorders = lastCells.length > 0 && lastCells.every(cell => { const style = getComputedStyle(cell); return parseFloat(style.borderBottomWidth) >= 1 && style.borderBottomStyle !== 'none' && style.borderBottomColor !== 'rgba(0, 0, 0, 0)'; });
            return { fullLabelsAndCaptions, bottomBorders, visible: rows.every(row => getComputedStyle(row).visibility === 'visible' && getComputedStyle(row).display !== 'none' && row.getBoundingClientRect().height > 0), captionsHidden: [...profile.querySelectorAll('caption')].every(caption => getComputedStyle(caption).display === 'none'), embeddedLegendHidden: [...document.querySelectorAll('#printRoot .periodic-karnameh .karnameh-sheet-note')].every(note => getComputedStyle(note).display === 'none'), fits: [profile, ...profile.querySelectorAll('.report-performance-lesson,.report-performance-overview,[data-performance-metric],.report-performance-evidence,td,th')].every(n => n.scrollWidth <= n.clientWidth + 1), noTruncation: [profile, ...profile.querySelectorAll('.report-performance-lesson,.report-performance-overview,[data-performance-metric],.report-performance-evidence,.report-performance-record,td,th')].every(n => !['hidden','clip','scroll','auto'].includes(getComputedStyle(n).overflowY) || n.scrollHeight <= n.clientHeight + 1) };
          })()`);
          const pdf = await cdp("Page.printToPDF", {
            printBackground: true,
            preferCSSPageSize: true,
            displayHeaderFooter: false,
          });
          const pdfBytes = Buffer.from(pdf.data, "base64");
          const authorizedPrint = await evaluate(
            "(() => { const printed = globalThis.__parentProfilePrinted === true; delete globalThis.__parentProfilePrinted; return printed; })()",
          );
          fs.writeFileSync(
            path.join(previews, mode + "-performance-" + width + ".pdf"),
            pdfBytes,
          );
          cases.push({
            id: "PARENT_PROFILE_PRINT_" + mode + "_" + width,
            name:
              "Parent performance evidence is complete and printable at " +
              width,
            pass:
              Object.values(printed).every(Boolean) &&
              Object.values(printLayout).every(Boolean) &&
              authorizedPrint &&
              pdfBytes.subarray(0, 5).toString() === "%PDF-" &&
              pdfBytes.length > 1000,
            observed: {
              ...printed,
              ...printLayout,
              authorizedPrint,
              pdfBytes: pdfBytes.length,
            },
          });
          await cdp("Emulation.setEmulatedMedia", { media: "" });
          await evaluate(
            "document.getElementById('printRoot')?.remove();document.querySelector('[data-student-section=performance]').open=true",
          );
        }
      }
    }
    const gradeChecks = await evaluate(`(async () => {
      document.querySelector('.periodic-karnameh > summary').click();
      const report = document.querySelector('.periodic-karnameh .karnameh-student-sheet');
      const signature = node => JSON.stringify([...node.querySelectorAll('.karnameh-sheet-score')].map(cell => [cell.dataset.karnamehField, cell.dataset.gradeComplete, cell.textContent]));
      const embedded = signature(report);
      report.querySelector('[data-karnameh-stage="second-final"]').click();
      for (let i=0; i<40 && report.querySelector('[data-karnameh-stage="second-final"]').getAttribute('aria-pressed') !== 'true'; i++) await new Promise(r=>setTimeout(r,25));
      const switched = report.querySelector('[data-karnameh-stage="second-final"]').getAttribute('aria-pressed') === 'true';
      globalThis.__EDU_PRINT_TEST__=true;
      try { if(!await EduStudentReports.output('print')) throw Error('Student grade print failed'); }
      finally { delete globalThis.__EDU_PRINT_TEST__; }
      const printed = document.querySelector('#printRoot .karnameh-student-sheet');
      const printComplete = signature(printed) === embedded && [...printed.querySelectorAll('[data-karnameh-group]')].every(cell => cell.style.display !== 'none');
      document.getElementById('printRoot').remove();
      EduPeriodicReports.selectScope(__reportSurfaceIds.school,__reportSurfaceIds.a);
      setReportTab('annual');
      if(!await EduPeriodicReports.generate())throw Error('Management grade parity report failed');
      const management=document.querySelector('#periodicReportOutput .periodic-karnameh .karnameh-student-sheet');
      const matchesManagement=!!management&&management.dataset.studentId===__reportSurfaceIds.a+'_student_1'&&signature(management)===embedded;
      await __showStudentReport({schoolId:__reportSurfaceIds.school,classId:__reportSurfaceIds.a,studentId:__reportSurfaceIds.a+'_student_1'});
      document.querySelector('[data-student-section=performance]').open=true;
      const standalone = document.querySelector('#karnamehTabOutput .karnameh-student-sheet');
      const legend = standalone?.querySelector('.karnameh-sheet-note');
      return { switched, printComplete, matchesManagement, matchesStandalone: !!standalone && signature(standalone) === embedded, embeddedLegendHidden: !!legend && getComputedStyle(legend).display === 'none' };
    })()`);
    cases.push({
      id: "PARENT_KARNAMEH_PARITY",
      name: "Student grades match management grades, switch stage and print all stages",
      pass: Object.values(gradeChecks).every(Boolean),
      observed: gradeChecks,
    });
    await evaluate(`(async () => {
      globalThis.__parentSingleLessonFixture = await EduV24.snapshotInstallation();
      const fixture = structuredClone(__parentSingleLessonFixture);
      const lessonId = __reportSurfaceIds.a + '_second_lesson';
      for (const record of fixture.stores.records) {
        if (record.logical !== 'class:' + __reportSurfaceIds.a) continue;
        const lesson = structuredClone(record.value.lessons[0]);
        lesson.id = lessonId;
        lesson.name = 'راه‌اندازی سرویس‌های شبکه و نگهداری رایانه‌های هنرستان';
        record.value.lessons.push(lesson);
      }
      for (const record of fixture.stores.records.filter(record => record.logical.startsWith('session:') && record.value.classId === __reportSurfaceIds.a)) {
        const extra = structuredClone(record);
        extra.value.id += '_second_lesson';
        extra.value.lessonId = lessonId;
        extra.value.period=2;
        extra.logical = 'session:' + extra.value.id;
        extra.key = extra.workspace + '|' + extra.logical;
        for (const score of extra.value.scores) if (score.type === 'classGrade') score.value = 19;
        fixture.stores.records.push(extra);
      }
      for(const row of fixture.stores.records)if(row.logical==='meta')row.value.periods=Math.max(row.value.periods,3);
      closeModal();
      EduV24.previewFullBackup(fixture);
      document.getElementById('fullRestoreConfirmed').checked = true;
      await EduV24.restoreFullBackup();
      await EduV24.test.settle();
      await __showStudentReport({schoolId:__reportSurfaceIds.school,classId:__reportSurfaceIds.a,studentId:__reportSurfaceIds.a+'_student_1'});
      document.querySelector('[data-student-section=performance]').open=true;
    })()`);
    try {
      for (const width of [320, 390, 768, 1024, 1280]) {
        await cdp("Emulation.setDeviceMetricsOverride", {
          width,
          height: 1000,
          deviceScaleFactor: 1,
          mobile: width < 1000,
        });
        const separated = await evaluate(`(() => {
          const model = EduStudentReports.getLast();
          const lessons = [...document.querySelectorAll('.report-parent-performance .report-performance-lesson')];
          const boxes = lessons.map(node => node.getBoundingClientRect());
          const gap = boxes[1]?.top - boxes[0]?.bottom;
          const number = node => Number((node?.textContent || '').replace(/[۰-۹]/g, digit => '۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)).replace(/٫/g, '.').replace(/[^0-9.+-]/g, ''));
          return {
            twoLessons: lessons.length === 2 && model.parentPerformance.lessons.length === 2,
            independentSums: lessons.every((node,index) => number(node.querySelector('[data-performance-field="grade-total"]')) === model.parentPerformance.lessons[index].grades.byType.find(type => type.type === 'classGrade').sum) && lessons.every(node => number(node.querySelector('[data-performance-field="grade-total"]')) > 20),
            exactlyFiveEach: lessons.every(node => node.querySelectorAll('[data-performance-metric]').length === 5),
            singleEvidenceEach: lessons.every((node,index)=>node.querySelectorAll('table').length===1 && !!node.querySelector('table.report-performance-evidence') && !node.querySelector('.report-performance-grade-types') && node.querySelectorAll('.report-performance-record').length===model.parentPerformance.lessons[index].records.length),
            boundedContainers: lessons.every(node => { const style=getComputedStyle(node); return parseFloat(style.borderTopWidth)>=1 && style.borderTopStyle!=='none' && style.backgroundColor!=='rgba(0, 0, 0, 0)'; }),
            separated: gap >= 16,
            gap,
            fits: document.documentElement.scrollWidth <= innerWidth+1 && lessons.every(node => [node,...node.querySelectorAll('.report-performance-overview,[data-performance-metric],td,th')].every(item => item.scrollWidth <= item.clientWidth+1)),
            private: !document.querySelector('.report-parent-performance').textContent.includes('PRIVATE_PERFORMANCE_NOTE')
          };
        })()`);
        cases.push({
          id: "PARENT_MULTIPLE_LESSON_CARDS_" + width,
          name:
            "Two distinct lesson containers retain five independent factual sum cards at " +
            width,
          pass: Object.entries(separated)
            .filter(([key]) => key !== "gap")
            .every(([, value]) => value === true),
          observed: separated,
        });
        if (width === 390 || width === 1280) {
          await evaluate(
            "document.querySelectorAll('.report-parent-performance .report-performance-lesson')[1].scrollIntoView({block:'start'}); window.scrollBy(0,-(document.querySelector('.topbar')?.getBoundingClientRect().height||64)-40)",
          );
          const screenshot = await cdp("Page.captureScreenshot", {
            format: "png",
          });
          fs.writeFileSync(
            path.join(previews, "annual-two-lessons-" + width + ".png"),
            Buffer.from(screenshot.data, "base64"),
          );
        }
      }
    } finally {
      await evaluate(`(async()=>{
        closeModal();
        EduV24.previewFullBackup(__parentSingleLessonFixture);
        document.getElementById('fullRestoreConfirmed').checked=true;
        await EduV24.restoreFullBackup();
        await EduV24.test.settle();
        delete globalThis.__parentSingleLessonFixture;
      })()`);
    }
    const missingTerm = await evaluate(`(async () => {
      const fixture = await EduV24.snapshotInstallation();
      const owner=EduV24.getReportContext().id;
      fixture.activeWorkspace=owner;
      fixture.stores.records=fixture.stores.records.filter(row=>!row.logical.startsWith('session:')||row.value.date!=='2026-11-02');
      for(const row of fixture.stores.records)if(row.logical.startsWith('class:'))for(const lesson of row.value.lessons)if(lesson.assessmentScores){lesson.assessmentScores['assessment-3']={};lesson.assessmentScores['assessment-4']={};}
      fixture.gradeDrafts = [];
      fixture.reportDrafts = {};
      fixture.snapshotNotes = [];
      closeModal();
      EduV24.previewFullBackup(fixture);
      document.getElementById('fullRestoreConfirmed').checked = true;
      await EduV24.restoreFullBackup();
      await EduV24.test.settle();
      const generated=await __showStudentReport({schoolId:__reportSurfaceIds.school,classId:__reportSurfaceIds.a,studentId:__reportSurfaceIds.a+'_student_1'});
      const sourceStatus = { noSourceNote: !document.querySelector('#studentReportSourceStatus,.student-report-range-note'), errorsRetained: document.querySelector('#studentReportError')?.getAttribute('role') === 'alert' };
      const honestPartialYear = !!generated && generated.gradePeriods.length === 1 && generated.gradePeriods[0].id === owner && generated.sessions.every(session => session.sourcePeriodId === owner) && generated.parentPerformance.lessons[0].records.length === 9 && generated.annualGrades.length > 0 && generated.annualGrades.every(grade => grade.complete !== true);
      return { ...sourceStatus, honestPartialYear };
    })()`);
    cases.push({
      id: "PARENT_ANNUAL_MISSING_ASSESSMENTS",
      name: "Student report preserves honest partial-year results without redundant source notes",
      pass: Object.values(missingTerm).every(Boolean),
      observed: missingTerm,
    });
    for (const width of [390, 1280]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: width < 1000,
      });
      const missingStatusFits = await evaluate(`(() => {
        const strip = document.querySelector('.student-report-range');
        strip.scrollIntoView({block:'start'});
        window.scrollBy(0, -(document.querySelector('.topbar')?.getBoundingClientRect().height || 64) - 12);
        return !document.querySelector('#studentReportSourceStatus,.student-report-range-note') && strip.scrollWidth <= strip.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1;
      })()`);
      cases.push({
        id: "PARENT_MISSING_TERM_STATUS_LAYOUT_" + width,
        name:
          "Partial-year report controls fit without redundant source notes at " +
          width,
        pass: missingStatusFits,
      });
      const screenshot = await cdp("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(
        path.join(previews, "annual-missing-term-" + width + ".png"),
        Buffer.from(screenshot.data, "base64"),
      );
    }
    await evaluate(`(async () => {
      const fixture=await EduV24.snapshotInstallation(),selected=__reportSurfaceIds.a+'_student_1';
      for(const record of fixture.stores.records){
        if(!record.logical.startsWith('session:')||record.value.classId!==__reportSurfaceIds.a)continue;
        record.value.scores=record.value.scores.filter(score=>score.studentId!==selected);
        for(const [type,value]of[['classGrade',0.000001],['positive',0.000001],['negative',0.000002],['activity',19.123456],['homework',0]])
          record.value.scores.push({studentId:selected,type,value,note:'PRECISION_'+type});
      }
      EduV24.previewFullBackup(fixture);
      document.getElementById('fullRestoreConfirmed').checked=true;
      await EduV24.restoreFullBackup();await EduV24.test.settle();
      await __showStudentReport({schoolId:__reportSurfaceIds.school,classId:__reportSurfaceIds.a,studentId:selected});
      document.querySelector('[data-student-section=performance]').open=true;
    })()`);
    for (const width of [320, 360, 390, 430, 700]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: true,
      });
      const precision = await evaluate(`(() => {
        const profile=document.querySelector('.report-parent-performance'),cards=[...profile.querySelectorAll('[data-performance-metric]')],boxes=cards.map(card=>card.getBoundingClientRect());
        const expected={activity:'۱۹٫۱۲۳۴۵۶',homework:'۰',positive:'۰٫۰۰۰۰۰۱',negative:'۰٫۰۰۰۰۰۲','grade-total':'۰٫۰۰۰۰۰۱'};
        return {oneEqualRow:cards.length===5&&boxes.every(box=>Math.abs(box.top-boxes[0].top)<=1&&Math.abs(box.width-boxes[0].width)<=1),exactValues:Object.entries(expected).every(([field,value])=>profile.querySelector('[data-performance-field="'+field+'"]').textContent===value),allVisible:cards.every(card=>card.scrollWidth<=card.clientWidth+1&&card.scrollHeight<=card.clientHeight+1&&getComputedStyle(card.querySelector('dd')).visibility==='visible'),documentFits:document.documentElement.scrollWidth<=innerWidth+1,sourceAmounts:EduStudentReports.getLast().parentPerformance.lessons[0].positive.sum===0.000001&&EduStudentReports.getLast().parentPerformance.lessons[0].activity.sum===19.123456};
      })()`);
      cases.push({
        id: "PARENT_ONE_ROW_PRECISE_VALUES_" + width,
        name:
          "A single phone row retains tiny and long decimal sums without truncation at " +
          width,
        pass: Object.values(precision).every((value) => value === true),
        observed: precision,
      });
      if (width === 320 || width === 390) {
        await evaluate(
          "document.querySelector('.report-parent-performance').scrollIntoView({block:'start'});window.scrollBy(0,-(document.querySelector('.topbar')?.getBoundingClientRect().height||64)-12)",
        );
        const screenshot = await cdp("Page.captureScreenshot", {
          format: "png",
        });
        fs.writeFileSync(
          path.join(previews, "annual-precise-cards-" + width + ".png"),
          Buffer.from(screenshot.data, "base64"),
        );
      }
    }
    const emptyOverview = await evaluate(`(async () => {
      const fixture = await EduV24.snapshotInstallation();
      const selected = __reportSurfaceIds.a + '_student_1';
      for (const record of fixture.stores.records) {
        if (!record.logical.startsWith('session:') || record.value.classId !== __reportSurfaceIds.a) continue;
        record.value.scores = record.value.scores.filter(score => score.studentId !== selected);
        record.value.attendance[selected] = 'late:10';
      }
      EduV24.previewFullBackup(fixture);
      document.getElementById('fullRestoreConfirmed').checked = true;
      await EduV24.restoreFullBackup();
      await EduV24.test.settle();
      const model=await __showStudentReport({schoolId:__reportSurfaceIds.school,classId:__reportSurfaceIds.a,studentId:selected});
      document.querySelector('[data-student-section=performance]').open=true;
      const profile = document.querySelector('.report-parent-performance');
      const overview = profile.querySelector('.report-performance-overview');
      const metrics = [...overview.querySelectorAll('[data-performance-metric]')];
      const exceptions = profile.querySelector('.report-performance-exceptions');
      return {
        emptyModel: model.parentPerformance.lessons[0].grades.average === null && model.parentPerformance.lessons[0].records.length === 0,
        clearEmptyCards: metrics.length === 5 && metrics.every(card => card.textContent.includes('ثبت نشده')),
        noSyntheticPointValues: !overview.querySelector('[data-performance-field="activity"],[data-performance-field="homework"],[data-performance-field="positive"],[data-performance-field="negative"],[data-performance-field="grade-total"],[data-performance-field="average"],[data-performance-field="net"]'),
        noRecordPlaceholder: !/۰ ثبت|صفر ثبت|ثبت عددی ندارد|[—–]/.test(overview.textContent),
        noFakeEvidence: profile.querySelectorAll('.report-performance-record').length === 0,
        lateIsPresent: model.parentPerformance.lessons[0].attendance.present === 0 && model.parentPerformance.lessons[0].attendance.late === 1 && profile.querySelector('[data-performance-field="present"]').textContent.includes('۱'),
        onlyNonzeroException: exceptions.querySelectorAll('[data-performance-attendance]').length === 1 && !!exceptions.querySelector('[data-performance-attendance="late"]') && !exceptions.querySelector('[data-performance-attendance="present"],[data-performance-attendance="absent"],[data-performance-attendance="leave"],[data-performance-attendance="unknown"]')
      };
    })()`);
    cases.push({
      id: "PARENT_EMPTY_OVERVIEW_LATE_ATTENDANCE",
      name: "Empty lesson records show a natural empty state while a late learner is still counted as present",
      pass: Object.values(emptyOverview).every(Boolean),
      observed: emptyOverview,
    });
    for (const width of [320, 360, 390, 430, 700, 768, 1024, 1280]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: width < 1000,
      });
      const fits = await evaluate(`(() => {
        const profile = document.querySelector('.report-parent-performance');
        const cards=[...profile.querySelectorAll('[data-performance-metric]')],boxes=cards.map(card=>card.getBoundingClientRect());
        const oneEqualRow=innerWidth>700||(cards.length===5&&boxes.every(box=>Math.abs(box.top-boxes[0].top)<=1&&Math.abs(box.width-boxes[0].width)<=1));
        return oneEqualRow && document.documentElement.scrollWidth <= innerWidth + 1 && [profile, ...profile.querySelectorAll('.report-performance-overview,[data-performance-metric],.report-performance-presence,.report-performance-exceptions')].every(node => node.scrollWidth <= node.clientWidth + 1&&node.scrollHeight<=node.clientHeight+1);
      })()`);
      cases.push({
        id: "PARENT_EMPTY_OVERVIEW_LAYOUT_" + width,
        name: "Natural empty lesson overview remains readable at " + width,
        pass: fits,
      });
      if (width === 390 || width === 1280) {
        await evaluate(
          "document.querySelector('.report-parent-performance').scrollIntoView({block:'start'}); window.scrollBy(0, -(document.querySelector('.topbar')?.getBoundingClientRect().height || 64) - 12)",
        );
        const screenshot = await cdp("Page.captureScreenshot", {
          format: "png",
        });
        fs.writeFileSync(
          path.join(previews, "annual-empty-records-" + width + ".png"),
          Buffer.from(screenshot.data, "base64"),
        );
      }
    }
  } finally {
    console.log("Parent performance previews: " + previews);
    await evaluate(
      "delete globalThis.__showStudentReport;globalThis.__reportSurfaceCleanup?.()",
    );
    await cdp("Emulation.setEmulatedMedia", { media: "" });
    await cdp("Emulation.clearDeviceMetricsOverride");
  }
}
module.exports = run;
if (require.main === module)
  require("./data-integrity.cjs")
    .main({ stage: "parent-performance", runExtra: run })
    .catch((error) => {
      console.error(error);
      process.exitCode = 2;
    });
