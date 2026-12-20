import { describe, expect, it } from 'vitest';
import { defaultConfig } from '../src/sim/config';
import { createState, step } from '../src/sim/sim';
import { trackLength } from '../src/sim/track';
import { selectTrack, TRACKS } from '../src/sim/tracks';

describe('tory', () => {
  it('Motoarena ma 325 m', () => {
    const cfg = defaultConfig();
    selectTrack(cfg, 1);
    expect(trackLength(cfg)).toBeCloseTo(325, 0);
  });

  it('długość toru zgadza się z opisem w menu', () => {
    for (let t = 0; t < TRACKS.length; t++) {
      const cfg = defaultConfig();
      selectTrack(cfg, t);
      expect(Math.abs(trackLength(cfg) - parseInt(TRACKS[t]!.desc))).toBeLessThan(1);
    }
  });

  TRACKS.forEach((track, t) => {
    it(`rywale przejeżdżają bieg: ${track.name}`, () => {
      for (const level of [0, 1, 2]) {
        const cfg = defaultConfig();
        selectTrack(cfg, t);
        cfg.ai.level = level;
        let finished = 0;
        let fallen = 0;
        for (let seed = 1; seed <= 4; seed++) {
          const state = createState(cfg, seed, { autopilot: true });
          while (state.phase !== 'finished') step(state, [], cfg);
          for (const b of state.bikes) {
            if (b.finishTime !== null) finished++;
            if (b.fallen) fallen++;
          }
        }
        console.log(track.name, 'poziom', level, 'na mecie', finished, '/ 16, upadki', fallen);
        expect(finished).toBeGreaterThanOrEqual(13);
      }
    }, 300_000);
  });
});
