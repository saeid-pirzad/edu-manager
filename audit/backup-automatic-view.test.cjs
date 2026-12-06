"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function fixture() {
  const context = vm.createContext({});
  for (const key of ["document", "navigator", "localStorage", "indexedDB"])
    Object.defineProperty(context, key, {
      get() {
        throw Error("The shared view must not access " + key);
      },
    });
  vm.runInContext(
    fs.readFileSync(
      path.join(__dirname, "../src/ui/backup-automatic-view.js"),
      "utf8",
    ),
    context,
  );
  return context.EduBackupAutomaticView;
}

function assertNoNestedButtons(html) {
  let depth = 0;
  for (const [tag] of html.matchAll(/<\/?button\b[^>]*>/g)) {
    if (tag.startsWith("</")) depth--;
    else {
      assert.equal(depth, 0, "Native buttons must be siblings, not nested");
      depth++;
    }
    assert.ok(depth >= 0);
  }
  assert.equal(depth, 0);
}

test("automatic backup view exposes a frozen presentation-only API", () => {
  const view = fixture();
  assert.deepEqual(Object.keys(view), [
    "html",
    "summaryHtml",
    "noticeHtml",
    "compactHtml",
    "accessHtml",
  ]);
  assert.equal(Object.isFrozen(view), true);
  assert.doesNotThrow(() => view.html());
  assert.doesNotThrow(() => view.compactHtml());
  assert.doesNotThrow(() => view.accessHtml());
});

for (const [scope, label, purpose] of [
  ["school", "مدرسه", "اطلاعات مدرسه"],
  ["bank", "بانک سؤال", "بانک سؤال و آزمون‌ها"],
])
  for (const state of [
    "inactive",
    "active",
    "busy",
    "permission",
    "paused",
    "error",
    "unsupported",
  ])
    test(`home ${scope} bullet opens scoped backup settings without file metadata or permission actions: ${state}`, () => {
      const options = Object.freeze({
        scope,
        label,
        purpose,
        state,
        name: "private-filename.json",
        savedAt: "2026-11-17T12:34:56.789Z",
        size: 1250,
      });
      const html = fixture().compactHtml(options);
      assert.match(html, /^<button\b[^>]*type="button"/);
      assert.match(html, /class="welcome-storage-indicator"/);
      assert.ok(html.includes('data-scope="' + scope + '"'));
      assert.ok(html.includes('data-state="' + state + '"'));
      assert.match(html, /data-workspace-action="backups"/);
      assert.ok(html.includes('data-backup-scope="' + scope + '"'));
      assert.match(html, /data-storage-control="open"/);
      assert.ok(html.includes('data-active="' + (state === "active") + '"'));
      assert.doesNotMatch(
        html,
        /welcome-storage-(?:item|strip|arrow|permission|size)|data-file-access-action/,
      );
      assertNoNestedButtons(html);
      assert.ok(
        html.includes(
          scope === "bank"
            ? "پشتیبان بانک سؤال و آزمون‌ها"
            : "پشتیبان اطلاعات مدرسه",
        ),
      );
      assert.match(html, /aria-label="[^"]+"/);
      const aria = html.match(/aria-label="([^"]+)"/)[1],
        fullState = html.match(/title="([^"]+)"/)[1];
      assert.ok(aria.includes(purpose));
      assert.ok(aria.includes(fullState));
      assert.doesNotMatch(
        html,
        /private-filename|2026-11-17|<time|schools-file-name/,
      );
      const buttons = [...html.matchAll(/<button[^>]*>/g)].map(
        (match) => match[0],
      );
      assert.equal(buttons.length, 1);
      assert.ok(buttons.every((button) => button.includes('type="button"')));
      assert.ok(!buttons[0].includes(" disabled"));
      assert.equal(options.state, state);
      assert.equal(options.size, 1250);
    });

for (const scope of ["school", "bank"])
  for (const state of [
    "inactive",
    "active",
    "busy",
    "permission",
    "paused",
    "error",
    "unsupported",
  ])
    test(`access dialog ${scope} action requests permission only for an actual requestable need: ${state}`, () => {
      for (const canRequest of [false, true])
        for (const supported of [false, true]) {
          const html = fixture().accessHtml({
            files: [
              Object.freeze({
                scope,
                purpose:
                  scope === "school" ? "اطلاعات مدرسه" : "بانک سؤال و آزمون‌ها",
                name: "private-filename.json",
                savedAt: "2026-11-17T12:34:56.789Z",
                state,
                canRequest,
                supported,
              }),
            ],
          });
          const buttons = [...html.matchAll(/<button[^>]*>/g)].map(
              (match) => match[0],
            ),
            permission = buttons.find((button) =>
              button.includes('class="file-access-permission"'),
            ),
            expectedEnabled = state === "permission" && canRequest && supported;
          assert.equal(Boolean(permission), expectedEnabled);
          assert.equal(
            buttons.length,
            supported && ["active", "busy"].includes(state) ? 1 : 2,
          );
          assert.ok(
            html.includes(
              'data-state="' + (supported ? state : "unsupported") + '"',
            ),
          );
          if (permission) {
            assert.match(permission, /data-file-access-action="permission"/);
            assert.ok(permission.includes('data-scope="' + scope + '"'));
            assert.doesNotMatch(permission, /\sdisabled(?:\s|>|=)/);
            assert.match(permission, /type="button"/);
            assert.match(permission, /aria-label="[^"]+"/);
          }
          assert.match(html, /data-file-access-action="settings"/);
          assertNoNestedButtons(html);
        }
    });

test("shared access content keeps approvals independent and recovery settings available during a file operation", () => {
  const view = fixture(),
    files = Object.freeze([
      Object.freeze({
        scope: "school",
        purpose: "اطلاعات مدرسه",
        name: "school<script>.json",
        state: "permission",
        canRequest: true,
        supported: true,
        message: "check <file>",
      }),
      Object.freeze({
        scope: "bank",
        purpose: "بانک سؤال و آزمون‌ها",
        name: "bank<&.json",
        state: "permission",
        canRequest: true,
        supported: true,
      }),
    ]);
  for (const busy of [false, true])
    for (const navigating of [false, true]) {
      const html = view.accessHtml({
          files,
          busy,
          navigating,
          error: "error <img src=x>",
        }),
        buttons = [...html.matchAll(/<button[^>]*>/g)].map(([tag]) => tag),
        permission = buttons.filter((tag) =>
          tag.includes('data-file-access-action="permission"'),
        );
      assert.equal(permission.length, 2);
      assert.match(html, />تأیید مجوز مدرسه<\/button>/);
      assert.match(html, />تأیید مجوز بانک سؤال<\/button>/);
      assert.equal(buttons.length, 3);
      for (const scope of ["school", "bank"])
        assert.equal(
          permission.filter((tag) => tag.includes('data-scope="' + scope + '"'))
            .length,
          1,
        );
      assert.ok(buttons.every((tag) => tag.includes('type="button"')));
      assert.ok(
        buttons.every(
          (tag) =>
            /\sdisabled(?:\s|>|=)/.test(tag) ===
            (tag.includes('data-file-access-action="permission"')
              ? busy || navigating
              : navigating),
        ),
      );
      assert.ok(html.includes('aria-busy="' + (busy || navigating) + '"'));
      assert.match(html, /id="fileAccessTitle"/);
      assert.match(html, /id="fileAccessDescription"/);
      assert.match(html, /school&lt;script&gt;.json/);
      assert.match(html, /bank&lt;&amp;.json/);
      assert.match(html, /check &lt;file&gt;/);
      assert.match(html, /error &lt;img src=x&gt;/);
      assert.doesNotMatch(html, /<script>|<img|<file>|onclick=|<form/);
      assertNoNestedButtons(html);
    }
});

for (const invalid of [
  { name: "", savedAt: "2026-11-17T12:34:56.789Z" },
  { name: "school.json", savedAt: undefined },
  { name: "school.json", savedAt: "not-a-date" },
])
  test(
    "compact active status never claims a verified file without name and valid saved date: " +
      JSON.stringify(invalid),
    () => {
      const view = fixture(),
        options = {
          scope: "school",
          label: "مدرسه",
          purpose: "اطلاعات مدرسه",
          state: "active",
          ...invalid,
        };
      for (const html of [
        view.compactHtml(options),
        view.summaryHtml({ ...options, detailed: true }),
        view.accessHtml({ files: [options] }),
      ]) {
        assert.doesNotMatch(html, /data-state="active"/);
        assert.ok(
          html.includes(
            'data-state="' + (invalid.name ? "paused" : "inactive") + '"',
          ),
        );
      }
    },
  );

test("unsupported status overrides an otherwise verified connection in every presentation", () => {
  const view = fixture(),
    options = Object.freeze({
      state: "active",
      name: "school.json",
      savedAt: "2026-11-17T12:34:56.789Z",
      supported: false,
    });
  for (const html of [
    view.compactHtml(options),
    view.summaryHtml({ ...options, detailed: true }),
    view.accessHtml({ files: [options] }),
  ]) {
    assert.match(html, /data-state="unsupported"/);
    assert.doesNotMatch(
      html,
      /data-state="active"|data-file-access-action="permission"/,
    );
  }
});

for (const [size, scale, unit] of [
  [0, 0, "بایت"],
  [999, 999, "بایت"],
  [1000, 1, "کیلوبایت"],
  [1250, 1.25, "کیلوبایت"],
  [1000000, 1, "مگابایت"],
  [1500000, 1.5, "مگابایت"],
])
  test(`compact and detailed file sizes use actual bytes with Persian decimal SI formatting: ${size}`, () => {
    const view = fixture(),
      options = {
        name: "school.json",
        savedAt: "2026-11-17T12:34:56.789Z",
        state: "active",
        size,
      },
      compact = view.compactHtml(options),
      detailed = view.summaryHtml({ ...options, detailed: true }),
      access = view.accessHtml({ files: [options] }),
      amount = new Intl.NumberFormat("fa-IR", {
        maximumFractionDigits: 1,
      }).format(scale);
    assert.doesNotMatch(
      compact,
      /welcome-storage-size|کیلوبایت|مگابایت|بایت|data-size-bytes/,
    );
    assert.match(detailed, /<dd\b[^>]*class="backup-file-size"/);
    for (const html of [detailed, access]) {
      assert.match(html, /حجم فایل/);
      assert.ok(html.includes('data-size-bytes="' + size + '"'));
      assert.ok(html.includes(amount + " " + unit));
    }
  });

for (const size of [undefined, null, -1, 1.5, NaN, Infinity, "1250"])
  test(`unknown or invalid file size is not displayed as a fabricated zero: ${String(size)}`, () => {
    const view = fixture();
    for (const html of [
      view.compactHtml({ name: "school.json", size }),
      view.summaryHtml({ name: "school.json", size, detailed: true }),
      view.accessHtml({ files: [{ name: "school.json", size }] }),
    ]) {
      assert.doesNotMatch(html, /data-size-bytes=|(?:۰|0) بایت/);
    }
  });

test("detailed file metadata escapes the filename and honestly describes unavailable full paths", () => {
  const html = fixture().summaryHtml({
    detailed: true,
    name: 'file<script>&".json',
    size: 1500,
    path: "C:/not-a-browser-provided-path",
  });
  assert.match(html, /file&lt;script&gt;&amp;&quot;\.json/);
  assert.match(html, /مسیر کامل در مرورگر در دسترس نیست\./);
  assert.doesNotMatch(html, /<script>|C:\/not-a-browser-provided-path/);
});

test("compact status escapes labels and accessible text without exposing the full filename", () => {
  const attack = '"><script>bad()</script>&',
    html = fixture().compactHtml({
      label: attack,
      purpose: attack,
      name: "private-filename.json",
      scope: attack,
      state: "error",
    });
  assert.match(html, /&quot;&gt;&lt;script&gt;bad\(\)&lt;\/script&gt;&amp;/);
  assert.match(html, /data-scope="school"/);
  assert.match(html, /data-backup-scope="school"/);
  assert.doesNotMatch(html, /<script>|private-filename|onclick=|onerror=/);
});

test("a disconnected summary never labels a supplied size as a selected file", () => {
  const view = fixture();
  assert.doesNotMatch(
    view.summaryHtml({ detailed: true, size: 1500 }),
    /data-size-bytes=|۱٫۵ کیلوبایت/,
  );
  assert.match(view.compactHtml({ size: 1500 }), /data-state="inactive"/);
  assert.doesNotMatch(
    view.compactHtml({ size: 1500 }),
    /کیلوبایت|data-size-bytes/,
  );
});

test("automatic backup view preserves the school disclosure and action layout", () => {
  const html = fixture().html();
  assert.match(html, /^<details class="backup-automatic">/);
  assert.match(
    html,
    /<summary><span>ذخیره خودکار<\/span><small>اختیاری<\/small><\/summary>/,
  );
  assert.match(
    html,
    /<p>اطلاعات فعلی برنامه در فایل انتخابی ذخیره می‌شود؛ برای بازکردن اطلاعات یک فایل، «بازیابی و ادامه کار» را بزنید\.<\/p>/,
  );
  assert.match(html, /class="backup-file-summary"/);
  assert.match(html, /class="single-file-notice backup-automatic-notice"/);
  assert.match(html, /class="backup-automatic-fallback" hidden/);
  assert.match(html, /class="row backup-automatic-actions"/);
  assert.deepEqual(
    [...html.matchAll(/data-backup-file-action="([^"]+)"/g)].map(
      (match) => match[1],
    ),
    ["choose", "save", "stop"],
  );
  assert.deepEqual(
    [...html.matchAll(/<button[^>]*>([^<]+)<\/button>/g)].map(
      (match) => match[1],
    ),
    ["انتخاب فایل برای ذخیره", "ذخیره اکنون", "قطع اتصال"],
  );
  assert.equal((html.match(/<button type="button"/g) || []).length, 3);
  assert.doesNotMatch(html, /ui-button|<svg|ui-button-label/);
});

test("automatic backup summary always exposes the current detailed metadata without obsolete banner markup", () => {
  const html = fixture().summaryHtml();
  assert.match(html, /class="backup-connection" data-state="inactive"/);
  assert.match(html, /class="backup-file-details"/);
  assert.match(html, /<dt>نام فایل<\/dt><dd>انتخاب نشده/);
  assert.doesNotMatch(
    html,
    /schools-file-meta|schools-file-summary|data-size-bytes|<time/,
  );
});

test("automatic backup summary escapes filenames and preserves their direction", () => {
  const view = fixture(),
    options = {
      name: 'file<svg onload="bad()">&\'.json',
      needsReview: true,
    },
    html = view.summaryHtml(options),
    access = view.accessHtml({ files: [options] });
  assert.match(html, /<bdi class="schools-file-name" dir="auto" title="/);
  assert.match(access, /نام فایل/);
  assert.match(access, /<bdi class="file-access-name" dir="auto"/);
  for (const content of [html, access]) {
    assert.match(
      content,
      /file&lt;svg onload=&quot;bad\(\)&quot;&gt;&amp;&#39;\.json/,
    );
    assert.doesNotMatch(content, /<svg|onload="|<time/);
  }
  assert.match(html, /data-state="paused"/);
  assert.match(html, /هنوز ذخیره نشده/);
});

test("automatic backup summary uses one shared Persian date and time formatter", () => {
  const savedAt = "2026-11-17T12:34:56.789Z";
  const expected = new Date(savedAt).toLocaleString("fa-IR-u-ca-persian", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  const view = fixture(),
    options = { name: "MySchool.json", savedAt },
    html = view.summaryHtml(options),
    access = view.accessHtml({ files: [options] });
  for (const content of [html, access]) {
    assert.ok(content.includes(expected));
    assert.match(content, /آخرین ذخیرهٔ موفق/);
    assert.match(content, /<time datetime="2026-11-17T12:34:56.789Z">/);
    assert.doesNotMatch(content, /هنوز ذخیره نشده|نیاز به بررسی/);
  }
  assert.match(
    html,
    /<dt>آخرین ذخیرهٔ موفق<\/dt><dd><time datetime="2026-11-17T12:34:56.789Z">/,
  );
  assert.match(html, /<\/time><\/dd>/);
});

for (const savedAt of ["not-a-date", Infinity, Symbol("invalid date")])
  test(
    "automatic backup summary safely ignores invalid saved dates: " +
      String(savedAt),
    () => {
      const view = fixture(),
        options = { name: "bank.json", savedAt };
      for (const html of [
        view.summaryHtml(options),
        view.accessHtml({ files: [options] }),
      ]) {
        assert.match(html, /هنوز ذخیره نشده/);
        assert.doesNotMatch(html, /<time|Invalid Date/);
      }
    },
  );

test("automatic backup notices always use the shared purpose-file-message structure", () => {
  const html = fixture().noticeHtml({
    purpose: "اطلاعات مدرسه",
    name: "MySchool.json",
    message: "نیاز به بررسی",
  });
  assert.equal(
    html,
    '<span class="single-file-message" role="status"><strong class="backup-file-purpose">اطلاعات مدرسه</strong><bdi class="backup-notice-filename" dir="ltr">MySchool.json</bdi><span class="backup-file-detail">نیاز به بررسی</span></span>',
  );
  assert.doesNotMatch(fixture().noticeHtml(), /backup-notice-filename/);
});

test("automatic backup notices are status-only and scoped approval belongs to the access dialog", () => {
  const view = fixture(),
    options = {
      purpose: "بانک سؤال و آزمون‌ها",
      name: "Classyar-QuestionBank.json",
      message: "مجوز لازم است.",
      scope: "bank",
      state: "permission",
      canRequest: true,
      permission: {
        attributes: { "data-qb-backup-action": "permission" },
        ariaLabel: "اجازه مجدد برای فایل بانک سؤال: Classyar-QuestionBank.json",
      },
    };
  const notice = view.noticeHtml(options),
    dialog = view.accessHtml({ files: [options] });
  assert.match(notice, /مجوز لازم است/);
  assert.doesNotMatch(
    notice,
    /<button|single-file-permission-action|data-qb-backup-action/,
  );
  assert.match(
    dialog,
    /class="file-access-permission"[^>]*data-file-access-action="permission"[^>]*data-scope="bank"/,
  );
  assert.match(dialog, /aria-label="تأیید مجوز فایل · بانک سؤال و آزمون‌ها"/);
});

test("native access labels escape file purposes without accepting obsolete adapter permission attributes", () => {
  const html = fixture().accessHtml({
    files: [
      {
        scope: "school",
        name: "school.json",
        state: "permission",
        canRequest: true,
        purpose: 'مدرسه "<img>',
        permission: { attributes: { onclick: "bad()" } },
      },
    ],
  });
  assert.match(html, /aria-label="تأیید مجوز فایل · مدرسه &quot;&lt;img&gt;"/);
  assert.doesNotMatch(html, /onclick|<img|single-file-permission-action/);
});

test("automatic backup renderer escapes all text, ids, aliases, and action attributes", () => {
  const attack = "\"><img src=x onerror=bad()>&'";
  const html = fixture().html({
    purpose: attack,
    name: attack,
    message: attack,
    className: attack,
    ids: { summary: attack, status: attack, fallback: attack },
    aliases: {
      summary: attack,
      status: attack,
      actions: attack,
      choose: attack,
      save: attack,
      stop: attack,
      fallback: attack,
    },
    actions: { choose: { "data-test": attack, title: attack } },
    permission: {
      attributes: { "data-test": attack },
      ariaLabel: attack,
    },
  });
  assert.doesNotMatch(html, /<img|<script|src=x onerror=bad\(\)>/);
  assert.match(html, /&quot;&gt;&lt;img/);
  assert.match(html, /&amp;&#39;/);
});

test("automatic backup action maps cannot inject scripts or replace control semantics", () => {
  const attributes = {
    onclick: "bad()",
    onfocus: "bad()",
    style: "position:fixed",
    href: "javascript:bad()",
    type: "submit",
    class: "malicious",
    'bad" onclick': "bad()",
    "data-null": null,
    "data-undefined": undefined,
    "data-false": false,
    "data-value": 0,
    "aria-label": "safe",
    "data-qb-backup-action": "choose",
  };
  const html = fixture().html({
    actions: { choose: attributes },
    permission: { attributes },
  });
  assert.doesNotMatch(
    html,
    /onclick|onfocus|style=|href=|type="submit"|malicious|data-(?:null|undefined|false)/,
  );
  assert.match(html, /data-value="0"/);
  assert.match(html, /data-qb-backup-action="choose"/);
  assert.equal((html.match(/type="button"/g) || []).length, 3);
});

test("automatic backup disclosure supports adapter ids and compatibility hooks without a new view", () => {
  const html = fixture().html({
    open: true,
    noticeHidden: true,
    fallback: true,
    className: "qb-backup-automatic",
    ids: {
      summary: "bankSummary",
      status: "bankStatus",
      fallback: "bankFallback",
    },
    aliases: { actions: "qb-file-actions", choose: "qb-file-choose" },
    actions: { choose: { "data-qb-backup-action": "choose" } },
  });
  assert.match(
    html,
    /^<details class="backup-automatic qb-backup-automatic" open>/,
  );
  assert.match(html, /class="backup-file-summary" id="bankSummary"/);
  assert.match(html, /id="bankStatus" data-backup-file-status hidden/);
  assert.match(html, /id="bankFallback"><p>/);
  assert.match(html, /class="row backup-automatic-actions qb-file-actions"/);
  assert.match(html, /class="qb-file-choose" data-backup-file-action="choose"/);
});

test("automatic backup controls keep the same labels during permission and busy states", () => {
  const html = fixture().html({
    permission: { attributes: { "data-qb-backup-action": "permission" } },
    disabled: { choose: true, save: true, stop: true },
  });
  assert.match(
    html,
    /data-backup-file-action="choose"[^>]* disabled>انتخاب فایل/,
  );
  assert.match(
    html,
    /data-backup-file-action="save"[^>]* disabled>ذخیره اکنون/,
  );
  assert.match(html, /data-backup-file-action="stop"[^>]* disabled>قطع اتصال/);
  assert.equal((html.match(/>اجازه مجدد<\/button>/g) || []).length, 0);
  assert.equal((html.match(/type="button"/g) || []).length, 3);
});

test("automatic backup unsupported state keeps the original simple school fallback", () => {
  const html = fixture().html({
    supported: false,
    name: "bank.json",
    ids: { status: "bankStatus" },
    message: "This must not replace the shared unsupported guidance.",
    fallback: true,
    permission: { attributes: { "data-qb-backup-action": "permission" } },
  });
  assert.match(
    html,
    /<p role="status" id="bankStatus" data-backup-file-status>ذخیرهٔ خودکار در این مرورگر/,
  );
  assert.match(
    html,
    /از «دریافت فایل» استفاده کنید\.<\/p><div class="backup-file-summary"/,
  );
  assert.equal((html.match(/ disabled>/g) || []).length, 3);
  assert.doesNotMatch(
    html,
    /فایل را یک‌بار|single-file-notice|backup-automatic-fallback|اجازه مجدد<\/button>/,
  );
});

test("automatic backup school and bank adapters produce identical normalized markup for every display state", () => {
  const view = fixture();
  const normalize = (html) =>
    html
      .replaceAll("اطلاعات مدرسه", "SCOPE")
      .replaceAll("بانک سؤال و آزمون‌ها", "SCOPE")
      .replaceAll("MySchool.json", "FILE")
      .replaceAll("Classyar-QuestionBank.json", "FILE")
      .replaceAll("data-workspace-action", "data-backup-action")
      .replaceAll("data-qb-backup-action", "data-backup-action");
  for (const state of [
    { name: "inactive", connected: false },
    { name: "active", connected: true, noticeHidden: true },
    { name: "permission", connected: true, permission: true, open: true },
    { name: "paused", connected: true, needsReview: true, open: true },
    { name: "error", connected: true, fallback: true, open: true },
    {
      name: "busy",
      connected: true,
      disabled: { choose: true, save: true, stop: true },
    },
    { name: "unsupported", supported: false },
  ]) {
    const adapter = (bank) => ({
      ...state,
      purpose: bank ? "بانک سؤال و آزمون‌ها" : "اطلاعات مدرسه",
      name: state.connected
        ? bank
          ? "Classyar-QuestionBank.json"
          : "MySchool.json"
        : "",
      message: state.name,
      savedAt: state.connected ? "2026-11-17T12:34:00.000Z" : "",
      actions: Object.fromEntries(
        ["choose", "save", "stop"].map((key) => [
          key,
          { [bank ? "data-qb-backup-action" : "data-workspace-action"]: key },
        ]),
      ),
      permission: state.permission
        ? {
            attributes: {
              [bank ? "data-qb-backup-action" : "data-workspace-action"]:
                "permission",
            },
          }
        : null,
    });
    assert.equal(
      normalize(view.html(adapter(false))),
      normalize(view.html(adapter(true))),
      state.name,
    );
  }
});
