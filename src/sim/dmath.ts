/*
 * Funkcje trygonometryczne dające ten sam wynik co do bitu w każdej przeglądarce.
 * `Math.sin` i podobne mogą różnić się na ostatnich cyfrach; +, −, ×, ÷ i sqrt nie mogą.
 */

const HALF_PI = Math.PI / 2;
// π/2 rozbite na dwie części (Cody–Waite), żeby redukcja kąta nie gubiła cyfr
const PIO2_HI = 1.57079632673412561417;
const PIO2_LO = 6.07710050650619224932e-11;

/** Szeregi Taylora dla |r| ≤ π/4. */
function sinCore(r: number) {
  const z = r * r;
  return r - r * z * (1 / 6 - z * (1 / 120 - z * (1 / 5040 - z * (1 / 362880 - z * (1 / 39916800 - z * (1 / 6227020800 - z * (1 / 1307674368000 - z / 355687428096000)))))));
}

function cosCore(r: number) {
  const z = r * r;
  return 1 - z * (1 / 2 - z * (1 / 24 - z * (1 / 720 - z * (1 / 40320 - z * (1 / 3628800 - z * (1 / 479001600 - z * (1 / 87178291200 - z / 20922789888000)))))));
}

/** sin(x + quarter·π/2) */
function sinQuarter(x: number, quarter: number) {
  const k = Math.round(x / HALF_PI);
  const r = x - k * PIO2_HI - k * PIO2_LO;
  const q = (k + quarter) & 3; // reszta z dzielenia przez 4, także dla ujemnych
  if (q === 0) return sinCore(r);
  if (q === 1) return cosCore(r);
  if (q === 2) return -sinCore(r);
  return -cosCore(r);
}

export const sin = (x: number) => sinQuarter(x, 0);
export const cos = (x: number) => sinQuarter(x, 1);

export function atan(x: number): number {
  if (x > 1) return HALF_PI - atan(1 / x);
  if (x < -1) return -HALF_PI - atan(1 / x);
  // dwa razy połowienie kąta: |t| ≤ tan(π/16), szereg zbiega szybko
  let t = x / (1 + Math.sqrt(1 + x * x));
  t = t / (1 + Math.sqrt(1 + t * t));
  const z = t * t;
  let sum = 0;
  for (let n = 25; n >= 3; n -= 2) sum = z * ((n % 4 === 1 ? 1 : -1) / n + sum);
  return 4 * (t + t * sum);
}

export function atan2(y: number, x: number): number {
  const negative = y < 0 || (y === 0 && 1 / y < 0); // także −0
  if (x > 0) return atan(y / x);
  if (x < 0) return atan(y / x) + (negative ? -Math.PI : Math.PI);
  if (y !== 0) return negative ? -HALF_PI : HALF_PI;
  if (1 / x > 0) return y;
  return negative ? -Math.PI : Math.PI;
}

export const hypot = (x: number, y: number) => Math.sqrt(x * x + y * y);
