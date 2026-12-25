import { defaultConfig, type Config } from './config';
import { TRACKS, type Venue } from './tracks';

/** Podbij po każdej zmianie kodu, która zmienia wynik biegu (pilnuje tego tests/golden.test.ts). */
export const SIM_VERSION = 4;

/** Konfiguracja, na której jedzie się biegi rankingowe. */
export function raceConfig(venue: Venue, level: number): Config {
  const cfg = defaultConfig();
  const track = TRACKS.find((t) => t.dims.venue === venue);
  if (!track) throw new Error(`nieznany tor ${venue}`);
  Object.assign(cfg.track, track.dims);
  cfg.ai.level = level;
  return cfg;
}

/** JSON z kluczami w stałej kolejności, żeby hash nie zależał od sposobu złożenia obiektu. */
const canonical = (v: unknown): string =>
  typeof v !== 'object' || v === null
    ? JSON.stringify(v)
    : Array.isArray(v)
      ? `[${v.map(canonical).join(',')}]`
      : `{${Object.keys(v)
          .sort()
          .map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`)
          .join(',')}}`;

/** FNV-1a: wykrywa różnicę, nie zabezpiecza przed fałszerstwem. */
export function hash(value: unknown): string {
  let h = 0x811c9dc5;
  for (const char of canonical(value)) h = Math.imul(h ^ char.charCodeAt(0), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
}

export const configHash = (cfg: Config) => hash(cfg);

export const isRanked = (cfg: Config) => configHash(cfg) === configHash(raceConfig(cfg.track.venue, cfg.ai.level));
