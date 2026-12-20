/**
 * Program 20 biegów dla 16 numerów startowych: każdy jedzie 5 razy i z każdym spotyka się raz.
 * To płaszczyzna afiniczna rzędu 4 (5 serii po 4 biegi). W biegu miejsce w tablicy = pole startowe.
 */

/** mnożenie w GF(4) */
const MUL = [
  [0, 0, 0, 0],
  [0, 1, 2, 3],
  [0, 2, 3, 1],
  [0, 3, 1, 2],
];
const FOUR = [0, 1, 2, 3];

function lines(): number[][] {
  const series = [FOUR.map((x) => FOUR.map((y) => x * 4 + y))];
  for (const slope of FOUR) series.push(FOUR.map((shift) => FOUR.map((x) => x * 4 + (MUL[slope]![x]! ^ shift))));
  return series.flat();
}

const permutations = (items: number[]): number[][] =>
  items.length < 2 ? [items] : items.flatMap((head, i) => permutations(items.filter((_, j) => j !== i)).map((p) => [head, ...p]));

/** Ustawia zawodników na polach tak, by każdy startował z każdego co najmniej raz. */
function balanceGates(heats: number[][]): number[][] {
  const count = Array.from({ length: 16 }, () => [0, 0, 0, 0]);
  const add = (heat: number[], n: number) => heat.forEach((rider, gate) => (count[rider]![gate]! += n));
  const cost = (heat: number[]) => heat.reduce((sum, rider, gate) => sum + 2 * count[rider]![gate]! + 1, 0);
  heats.forEach((h) => add(h, 1));
  for (let changed = true; changed; ) {
    changed = false;
    heats.forEach((heat, i) => {
      add(heat, -1);
      let best = heat;
      for (const p of permutations(heat)) if (cost(p) < cost(best)) best = p;
      changed ||= best !== heat;
      heats[i] = best;
      add(best, 1);
    });
  }
  return heats;
}

export const PROGRAM = balanceGates(lines());
