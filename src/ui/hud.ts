import { speedOf } from '../sim/bike';
import type { Config } from '../sim/config';
import { lapsDone } from '../sim/laps';
import { rad } from '../sim/math';
import { raceTime, standings } from '../sim/sim';
import type { State } from '../sim/types';
import { chasers, createGaps } from './gaps';
import { dot, RIDERS } from './riders';

export function createHud() {
  const root = document.getElementById('hud')!;
  const stats = document.getElementById('stats')!;
  const order = document.getElementById('order')!;
  const speed = document.getElementById('speed')!;
  const msg = document.getElementById('msg')!;
  const bar = document.querySelector<HTMLElement>('#gauge i')!;
  const radar = document.getElementById('radar')!;
  const gaps = createGaps();
  let shownOrder = '';
  // strzałka na zawodnika, w jego kolorze
  const arrows = RIDERS.map((rider) => {
    const el = document.createElement('div');
    el.style.color = rider.color;
    radar.append(el);
    return el;
  });

  /** ▲ rywal przede mną, ▼ za mną */
  function gapText(state: State, i: number): string {
    if (i === 0) return '';
    if (state.bikes[i]!.fallen) return '✕';
    if (state.bikes[i]!.excluded) return 'W';
    const gap = gaps.to(state, i);
    return gap === null ? '' : `${gap >= 0 ? '▲' : '▼'} ${Math.abs(gap).toFixed(1)} s`;
  }

  function message(state: State): string {
    const b = state.bikes[0]!;
    if (state.phase === 'falseStart') return 'Falstart! Powtórka startu';
    if (state.phase === 'finished') return b.finishTime !== null ? 'Meta!' : 'Koniec biegu';
    if (b.finishTime !== null) return 'Meta! Czekamy na resztę · Enter: wyniki';
    if (b.excluded) return 'Wykluczenie! Przekroczona wewnętrzna linia\nEnter: wyniki · R: od nowa';
    if (b.fallen) return 'Upadek! Enter: wyniki · R: od nowa';
    if (state.phase === 'ready') return 'Przygotuj się';
    if (state.phase === 'set') return 'Czekaj na taśmę…';
    if (b.wobble > 0) return b.hitFence ? 'Uderzenie w bandę!' : 'Kontakt!';
    if (b.scrape > 0) return 'Otarcie o bandę';
    return b.throttle < 0.05 ? 'Spacja!' : '';
  }

  return {
    visible(on: boolean) {
      root.style.display = on ? 'block' : 'none';
    },
    /** `behind`: czy pokazywać strzałki (tylko w kamerze zza pleców). */
    update(state: State, cfg: Config, behind: boolean) {
      gaps.update(state);
      const near = behind && state.phase === 'racing' ? chasers(state) : [];
      arrows.forEach((el, i) => {
        const c = near.find((n) => n.rider === i);
        el.style.display = c ? 'block' : 'none';
        if (!c) return;
        const closeness = 1 - c.distance / 15;
        el.style.left = `${50 - Math.max(-1, Math.min(1, c.side / 5)) * 30}%`;
        el.style.transform = `translateX(-50%) scale(${0.7 + closeness * 0.8})`;
        el.style.opacity = `${0.55 + closeness * 0.45}`;
        el.innerHTML = `▼<span>${c.distance.toFixed(0)} m</span>`;
      });
      const b = state.bikes[0]!;
      const places = standings(state);
      const lap = Math.min(lapsDone(b) + 1, cfg.race.laps);
      const last = b.lapTimes[b.lapTimes.length - 1];
      stats.innerHTML =
        `<b>${places.indexOf(0) + 1}<small>/${state.bikes.length}</small></b>` +
        `<span>Okrążenie ${lap}/${cfg.race.laps}</span>` +
        `<span>${(b.finishTime ?? raceTime(state)).toFixed(1)} s</span>` +
        (last ? `<span>ostatnie ${last.toFixed(2)} s</span>` : '');
      const html = places
        .map((i) => `<li>${dot(i)}${RIDERS[i]!.name}<em>${gapText(state, i)}</em></li>`)
        .join('');
      if (html !== shownOrder) order.innerHTML = shownOrder = html;
      speed.innerHTML = `${(speedOf(b) * 3.6).toFixed(0)}<small> km/h</small>`;
      msg.textContent = message(state);
      // wskaźnik uślizgu: jak blisko do wywrotki
      const danger = Math.min(1, Math.abs(b.slip) / rad(cfg.fall.slipDeg));
      bar.style.width = `${danger * 100}%`;
      bar.style.background = danger > 0.9 ? '#e33' : danger > 0.75 ? '#fa0' : '#5c5';
    },
  };
}
