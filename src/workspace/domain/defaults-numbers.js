function currentYearLabel() {
  const parts = new Intl.DateTimeFormat("en-u-ca-persian", {
    year: "numeric",
    month: "numeric",
  }).formatToParts(new Date());
  const y = Number(parts.find((x) => x.type === "year").value),
    m = Number(parts.find((x) => x.type === "month").value);
  const start = m >= 7 ? y : y - 1;
  return start + "-" + (start + 1);
}

function v24DefaultDB() {
  const d = old.defaultDB();
  d.schemaVersion = 27;
  d.notHeldSessions = [];
  d.settings.academicYear = currentYearLabel();
  delete d.settings.academicTerm;
  return d;
}

function clone(value) {
  return structuredClone(value);
}

function asciiDigits(value) {
  return String(value ?? "")
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632))
    .replace(/[٫،]/g, ".")
    .trim();
}

function parseGrade(value, { maxDecimals = 6 } = {}) {
  const text = asciiDigits(value);
  if (text === "")
    return {
      ok: false,
      empty: true,
      message: "برای حذف، دکمهٔ × را بزنید.",
    };
  const truncate = maxDecimals === 2;
  const valid = truncate
    ? /^(?:\d{1,2}(?:\.\d+)?|\.\d+)$/.test(text)
    : /^(?:\d{1,2}(?:\.\d{1,6})?|\.\d{1,6})$/.test(text);
  if (!valid)
    return {
      ok: false,
      message: truncate
        ? "عدد معتبر از ۰ تا ۲۰ وارد کنید."
        : "۰ تا ۲۰ · حداکثر ۶ اعشار",
    };
  const [whole, decimals = ""] = text.split(".");
  const number = Number(text);
  if (
    number < 0 ||
    number > 20 ||
    (Number(whole) === 20 && /[1-9]/.test(decimals))
  )
    return { ok: false, message: "خارج از بازهٔ ۰ تا ۲۰" };
  if (truncate && decimals.length > 2) {
    const normalized = (whole || "0") + "." + decimals.slice(0, 2);
    return { ok: true, value: Number(normalized), normalized };
  }
  return { ok: true, value: number };
}

function fraction(value) {
  const text = String(value).toLowerCase();
  const [mantissa, exp = "0"] = text.split("e");
  const negative = mantissa.startsWith("-"),
    clean = mantissa.replace("-", ""),
    [whole, dec = ""] = clean.split(".");
  let n = BigInt(whole + dec) * (negative ? -1n : 1n),
    scale = dec.length - Number(exp);
  return scale >= 0
    ? { n, d: 10n ** BigInt(scale) }
    : { n: n * 10n ** BigInt(-scale), d: 1n };
}

function weightedKardanesh(practical, theory, { minimumTheory = 10 } = {}) {
  if (practical == null || theory == null) return { final: null, passed: null };
  const a = fraction(practical),
    b = fraction(theory),
    n = 7n * a.n * b.d + 3n * b.n * a.d,
    d = 10n * a.d * b.d;
  const minimum = fraction(minimumTheory);
  return {
    final: finiteRatio(n, d),
    passed: n >= 14n * d && b.n * minimum.d >= minimum.n * b.d,
  };
}

function finalText(result) {
  if (result.final == null) return "—";
  const text = gradeNumberText(result.final);
  if (result.exactFinal != null)
    return (
      result.exactFinal +
      (result.exactFinalBelowMinimum && Number(text) >= result.threshold
        ? " (کمتر از " + result.threshold + ")"
        : "")
    );
  if (
    result.threshold != null &&
    result.final < result.threshold &&
    Number(text) >= result.threshold
  )
    return String(result.final) + " (کمتر از " + result.threshold + ")";
  if (result.passed === false && result.final < 14 && Number(text) === 14)
    return String(result.final) + " (کمتر از ۱۴)";
  return result.quarterRoundingUnavailable && Number(text) !== result.final
    ? String(result.final)
    : text;
}
