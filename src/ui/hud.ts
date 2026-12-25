import { isOut } from '../sim/bike';
import type { Config } from '../sim/config';
import { lapsDone } from '../sim/laps';
import { rad } from '../sim/math';
import { raceTime, standings } from '../sim/sim';
import type { State } from '../sim/types';
import { createDial } from './dial';
import { chasers, createGaps } from './gaps';
import { dot, RIDERS, type Look } from './riders';
import { outText, stopText } from './verdict';

const PANE = `<div class="box stats"></div><ol class="box order"></ol><div class="dial"></div>
<div class="msg"></div><div class="radar"></div><div class="gauge"><i></i></div>`;

/** Jeden HUD na cały ekran albo po jednym na każdą połowę. */
export function createHud() {
  const root = document.getElementById('hud')!;
  let panes: ReturnType<typeof createPane>[] = [];
  /** kto siedzi na którym motocyklu i co grozi po falstarcie */
  const heat: Heat = { cast: RIDERS, falseStart: REPEAT, online: false };

  return {
    cast(cast: Look[], falseStart = REPEAT) {
      Object.assign(heat, { cast, falseStart });
    },
    online(on: boolean) {
      heat.online = on;
    },
    visible(on: boolean) {
      root.style.display = on ? 'block' : 'none';
    },
    split(players: number) {
      if (panes.length === players) return;
      root.replaceChildren();
      root.classList.toggle('split', players > 1);
      panes = Array.from({ length: players }, (_, me) => createPane(root, me, players, heat));
    },
    update(state: State, cfg: Config) {
      for (const pane of panes) pane.update(state, cfg);
    },
  };
}

const REPEAT = 'Powtórka startu';

/** Tablica z komunikatem: pierwsza linia to tytuł, reszta drobniej; pusty tekst ją chowa. */
function board(msg: HTMLElement, text: string) {
  if (!text) return msg.replaceChildren();
  const [title, ...rest] = text.split('\n');
  const el = document.createElement('div');
  el.className = 'board';
  el.append(line('b', title!), ...rest.map((r) => line('span', r)));
  msg.replaceChildren(el);
}

function line(tag: string, text: string) {
  const el = document.createElement(tag);
  el.textContent = text; // nicki przychodzą z sieci
  return el;
}

interface Heat {
  cast: Look[];
  falseStart: string;
  online: boolean;
}

/** HUD zawodnika `me`. */
function createPane(parent: HTMLElement, me: number, players: number, heat: Heat) {
  const root = document.createElement('div');
  root.className = 'pane';
  root.innerHTML = PANE;
  parent.append(root);
  const part = (name: string) => root.querySelector<HTMLElement>(name)!;
  const stats = part('.stats');
  const order = part('.order');
  const dial = createDial(part('.dial'));
  const msg = part('.msg');
  const bar = part('.gauge i');
  const radar = part('.radar');
  const gaps = createGaps();
  let shownOrder = '';
  let shownMsg = '';
  // lewy gracz w split screenie ma W, pozostali spację
  const left = players > 1 && me === 0;
  // na dotyku zamiast klawiszy są przyciski z src/ui/touch.ts
  const touching = () => players === 1 && document.documentElement.classList.contains('touch');
  // strzałka na zawodnika, w jego kolorze
  const arrows = RIDERS.map(() => {
    const el = document.createElement('div');
    radar.append(el);
    return el;
  });

  /** ▲ rywal przede mną, ▼ za mną */
  function gapText(state: State, i: number): string {
    if (i === me) return '';
    if (state.bikes[i]!.excluded) return 'W';
    if (state.bikes[i]!.fallen) return '✕';
    if (state.bikes[i]!.absent) return '–';
    const gap = gaps.to(state, i, me);
    return gap === null ? '' : `${gap >= 0 ? '▲' : '▼'} ${Math.abs(gap).toFixed(1)} s`;
  }

  function message(state: State): string {
    const b = state.bikes[me]!;
    // wyniki od razu dopiero wtedy, gdy żaden gracz już nie jedzie
    const allDone = state.bikes.slice(0, players).every((o) => isOut(o) || o.finishTime !== null);
    const startKey = touching() ? 'START' : left ? 'W' : 'Spacja';
    const skip = allDone && !touching() && !heat.online ? '\nEnter: wyniki · R: od nowa' : '';
    // online po swoim upadku ogląda się resztę; C przełącza kamerę
    const watch = `\nCzekamy na resztę${touching() ? '' : ' · C: kamera'}`;
    const name = (i: number) => (i === me ? 'Ty' : heat.cast[i]!.name);
    if (state.phase === 'falseStart') return `Falstart: ${name(state.offender!)}\n${heat.falseStart}`;
    if (state.stop) return stopText(state.stop.incident, name);
    if (state.phase === 'finished') return b.finishTime !== null ? 'Meta!' : 'Koniec biegu';
    const ruled = outText(me, b, state.incidents, name);
    if (ruled) return `${ruled}${heat.online ? (touching() ? '' : '\nC: kamera') : skip}`;
    if (heat.online) {
      // online nie ma Enter ani R w trakcie biegu: powtórkę po decyzji sędziego zaczyna gospodarz
      if (b.excluded) return `Wykluczenie!\nPrzekroczona wewnętrzna linia${touching() ? '' : ' · C: kamera'}`;
      if (b.fallen) return `Upadek!${watch}`;
    }
    if (b.finishTime !== null) return `Meta!${skip || (allDone && touching() ? '' : ' Czekamy na resztę')}`;
    if (b.excluded) return `Wykluczenie!\nPrzekroczona wewnętrzna linia${skip && skip.replace('\n', ' · ')}`;
    if (b.fallen) return `Upadek!${skip}`;
    const keys = players > 1 ? `\n${startKey}: start · ${left ? 'A D' : '← →'}: skręt` : '';
    if (state.phase === 'ready') return `Pod taśmą${keys}`;
    if (state.phase === 'set') return `Przygotuj się, czekaj na taśmę…${keys}`;
    if (b.wobble > 0) return b.hitFence ? 'Uderzenie w bandę!' : 'Kontakt!';
    if (b.scrape > 0) return 'Otarcie o bandę';
    return b.throttle < 0.05 ? `${startKey}!` : '';
  }

  return {
    update(state: State, cfg: Config) {
      gaps.update(state);
      const near = state.phase === 'racing' ? chasers(state, 15, me) : [];
      arrows.forEach((el, i) => {
        const c = near.find((n) => n.rider === i);
        el.style.display = c ? 'block' : 'none';
        if (!c) return;
        el.style.color = heat.cast[i]!.color;
        const closeness = 1 - c.distance / 15;
        el.style.left = `${50 - Math.max(-1, Math.min(1, c.side / 5)) * 30}%`;
        el.style.transform = `translateX(-50%) scale(${0.7 + closeness * 0.8})`;
        el.style.opacity = `${0.55 + closeness * 0.45}`;
        el.innerHTML = `▼<span>${c.distance.toFixed(0)} m</span>`;
      });
      const b = state.bikes[me]!;
      const places = standings(state);
      const lap = Math.min(lapsDone(b) + 1, cfg.race.laps);
      const last = b.lapTimes[b.lapTimes.length - 1];
      stats.innerHTML =
        `<b>${places.indexOf(me) + 1}<small>/${state.bikes.length}</small></b>` +
        `<span>Okrążenie ${lap}/${cfg.race.laps}</span>` +
        `<span>${(b.finishTime ?? raceTime(state)).toFixed(1)} s</span>` +
        (last ? `<span>ostatnie ${last.toFixed(2)} s</span>` : '');
      const html = places
        .map((i) => `<li>${dot(heat.cast[i]!.color)}${heat.cast[i]!.name}${i === me ? ' (Ty)' : ''}<em>${gapText(state, i)}</em></li>`)
        .join('');
      if (html !== shownOrder) order.innerHTML = shownOrder = html;
      dial.update(b, state.phase);
      const text = message(state);
      if (text !== shownMsg) board(msg, (shownMsg = text));
      // wskaźnik uślizgu: jak blisko do wywrotki
      const danger = Math.min(1, Math.abs(b.slip) / rad(cfg.fall.slipDeg));
      bar.style.width = `${danger * 100}%`;
      bar.style.background = danger > 0.9 ? '#e33' : danger > 0.75 ? '#fa0' : '#5c5';
    },
  };
}
