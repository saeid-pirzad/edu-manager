"use strict";

function finiteRatio(n, d) {
  if (d === 0n) throw Error("مخرج محاسبه نمره صفر است.");
  if (n === 0n) return 0;
  const negative = n < 0n !== d < 0n;
  n = n < 0n ? -n : n;
  d = d < 0n ? -d : d;
  let exponent = n.toString().length - d.toString().length;
  if (
    exponent >= 0
      ? n < d * 10n ** BigInt(exponent)
      : n * 10n ** BigInt(-exponent) < d
  )
    exponent--;
  const scale = 20 - exponent;
  const numerator = scale >= 0 ? n * 10n ** BigInt(scale) : n;
  const denominator = scale >= 0 ? d : d * 10n ** BigInt(-scale);
  const significant = (numerator + denominator / 2n) / denominator;
  const result = Number(
    (negative ? "-" : "") + significant.toString() + "e" + String(-scale),
  );
  if (!Number.isFinite(result))
    throw Error("نتیجه محاسبه نمره خارج از دامنه معتبر است.");
  return result;
}
function reduceGradeFraction(n, d) {
  let a = n < 0n ? -n : n,
    b = d;
  while (b) {
    const remainder = a % b;
    a = b;
    b = remainder;
  }
  return { n: n / (a || 1n), d: d / (a || 1n) };
}
function practicalForWeightedFinal(final, theory, weight) {
  return {
    n:
      final.n * 100n * weight.d * theory.d -
      final.d * (100n * weight.d - weight.n) * theory.n,
    d: final.d * weight.n * theory.d,
  };
}
function gradeWorkbookNumber(value) {
  // Excel retains 15 significant digits. The grade style shows up to 15 decimals.
  return Number(Number(value.toPrecision(15)).toFixed(15));
}

function gradeNumberText(value) {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}
