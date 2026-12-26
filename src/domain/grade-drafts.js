"use strict";

// Select the newest generation before interpreting its content. Empty newest
// rows are tombstones; unsupported content must never revive an older value.
globalThis.EduGradeDrafts = (() => {
  const activeInputs = new WeakMap();
  const isEditing = (item) => activeInputs.has(item);

  function holdEdit(item, input) {
    activeInputs.set(item, input);
  }
  function finishEdit(item, input) {
    if (item && activeInputs.get(item) === input) activeInputs.delete(item);
  }
  function copyForStorage(items) {
    return Array.from(items, (item) =>
      isEditing(item) ? { ...item, review: true } : item,
    );
  }

  function ownerKey(key) {
    if (
      typeof key !== "string" ||
      !/^Edu24\.drafts\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/.test(
        key,
      )
    )
      return null;
    const parts = key.split("."),
      owner = parts.slice(0, 4).join("."),
      source = /^from-([A-Za-z0-9_-]{1,120})$/.exec(parts.at(-1));
    // Early annual conversions appended provenance after the document token.
    // Those independent sources are not successive generations of one tab.
    return parts.length > 4 &&
      source &&
      !["__proto__", "prototype", "constructor"].includes(source[1]) &&
      !Object.getOwnPropertyNames(Object.prototype).includes(source[1])
      ? owner + "." + parts.at(-1)
      : owner;
  }
  function invalidDraft(message) {
    return Object.assign(
      Error(
        message +
          " برای حفظ ورودی‌ها، پیش‌نویس را اصلاح کنید یا نسخهٔ خام را برای بررسی دریافت کنید.",
      ),
      { code: "GRADE_DRAFT_INVALID" },
    );
  }
  function isSupportedGradeDraft(item) {
    if (
      item === null ||
      typeof item !== "object" ||
      Array.isArray(item) ||
      !["k", "u", "pod", "unit"].includes(item.kind) ||
      typeof item.value !== "string"
    )
      return false;
    // Older draft rows can omit context. Validate declared context without
    // interpreting or discarding unfinished text, which must stay recoverable.
    const validId = (value) =>
      typeof value === "string" &&
      /^[A-Za-z0-9_-]{1,120}$/.test(value) &&
      !["__proto__", "prototype", "constructor"].includes(value) &&
      !Object.getOwnPropertyNames(Object.prototype).includes(value);
    for (const key of ["classId", "lid", "sid"])
      if (item[key] !== undefined && !validId(item[key])) return false;
    for (const key of ["pid", "uid"])
      if (item[key] !== undefined && item[key] !== "" && !validId(item[key]))
        return false;
    if (
      item.field !== undefined &&
      !(
        item.kind === "k"
          ? [
              "practical",
              "theory",
              "midtermPractical",
              "midtermTheory",
              ...[1, 2, 3, 4].flatMap((n) => [
                "assessment" + n + "Practical",
                "assessment" + n + "Theory",
              ]),
            ]
          : item.kind === "u"
            ? ["m", "p"]
            : ["m", "c"]
      ).includes(item.field)
    )
      return false;
    for (const key of ["remove", "review"])
      if (item[key] !== undefined && typeof item[key] !== "boolean")
        return false;
    return true;
  }
  function assertEntries(entries) {
    if (!Array.isArray(entries))
      throw invalidDraft("فهرست ورودی‌های پیش‌نویس نمره معتبر نیست.");
    if (!entries.every(isSupportedGradeDraft))
      throw invalidDraft(
        "نوع یا مقدار یکی از ورودی‌های پیش‌نویس نمره پشتیبانی نمی‌شود؛ هیچ ورودی کنار گذاشته نشد.",
      );
    return entries;
  }
  function portableGradeDrafts(rows, periods, storedRows = []) {
    const ids = new Set(periods.map((p) => p.id)),
      byKey = new Map();
    const add = (key, raw) => {
      if (typeof key !== "string") return;
      const parts = key.split(".");
      if (parts[0] !== "Edu24" || parts[1] !== "drafts" || !ids.has(parts[2]))
        return;
      const match = key.match(
        /^Edu24\.drafts\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)(?:\.[A-Za-z0-9_-]+)*$/,
      );
      if (!match) throw invalidDraft("کلید پیش‌نویس نمره معتبر نیست.");
      if (!Array.isArray(raw) && (!raw || typeof raw !== "object"))
        throw invalidDraft("ساختار پیش‌نویس نمره معتبر نیست.");
      const row = {
        key,
        workspace: match[1],
        generation: Array.isArray(raw) ? 0 : Number(raw.generation ?? 0),
        entries: Array.isArray(raw) ? raw : raw.entries,
        updatedAt: Array.isArray(raw) ? "" : (raw.updatedAt ?? ""),
      };
      if (
        !Number.isSafeInteger(row.generation) ||
        row.generation < 0 ||
        typeof row.updatedAt !== "string"
      )
        throw invalidDraft("نسخه یا زمان پیش‌نویس نمره معتبر نیست.");
      const old = byKey.get(key);
      if (
        !old ||
        row.generation > old.generation ||
        (row.generation === old.generation && row.updatedAt > old.updatedAt)
      )
        byKey.set(key, row);
    };
    for (const row of rows) add(row?.key, row);
    for (const row of storedRows) add(row?.key, row?.value);
    const byTab = new Map();
    for (const row of byKey.values()) {
      const tab = ownerKey(row.key),
        old = byTab.get(tab);
      if (
        !old ||
        row.generation > old.generation ||
        (row.generation === old.generation && row.updatedAt > old.updatedAt)
      )
        byTab.set(tab, row);
    }
    const selected = [...byTab.values()];
    for (const row of selected) assertEntries(row.entries);
    return selected.filter((row) => row.entries.length);
  }
  return Object.freeze({
    holdEdit,
    finishEdit,
    isEditing,
    copyForStorage,
    ownerKey,
    isSupportedGradeDraft,
    assertEntries,
    portableGradeDrafts,
  });
})();
