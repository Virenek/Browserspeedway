/**
 * Scalanie zapisu z przeglądarki (`local`) z zapisem na koncie (`remote`).
 * `base` to stan przy ostatniej zgodzie obu stron; dzięki niemu wiadomo, która strona się zmieniła.
 * Wszystko jako napisy ze `stable`, null = brak zapisu.
 */
export type Action = 'same' | 'upload' | 'download' | 'ask';

export function merge(local: string | null, remote: string | null, base: string | null): Action {
  if (local === remote) return 'same';
  if (local === base) return 'download';
  if (remote === base) return 'upload';
  // konto puste, a tu coś jest (albo odwrotnie): nic nie ginie, jeśli weźmiemy to, co istnieje
  if (remote === null) return 'upload';
  if (local === null) return 'download';
  return 'ask';
}

/** JSON z kluczami w stałej kolejności, bo jsonb w bazie ją zmienia. */
export const stable = (value: unknown): string =>
  JSON.stringify(value, (_, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  );
