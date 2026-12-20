import { createAudio } from '../audio/audio';
import { createKeyboard, type Command } from '../input/keyboard';
import { isOut } from '../sim/bike';
import { createView } from '../render/scene';
import { defaultConfig } from '../sim/config';
import { createState, DT, step } from '../sim/sim';
import { selectTrack } from '../sim/tracks';
import type { State } from '../sim/types';
import { createHud } from '../ui/hud';
import { createPanel } from '../ui/panel';
import { createScreens } from '../ui/screens';

const FALSE_START_PAUSE = 2.5; // s
const RESULTS_DELAY = 1.5; // s od końca biegu do tabeli

/** Procedura startowa i bieg to fazy symulacji wewnątrz stanu 'heat'. */
type Mode = 'menu' | 'heat' | 'results';

/** Pętla ze stałym krokiem: symulacja 120 Hz, rysowanie tak często, jak pozwala ekran. */
export function startGame() {
  const cfg = defaultConfig();
  const view = createView(cfg);
  const hud = createHud();
  const audio = createAudio();

  let mode: Mode = 'menu';
  let players = 1; // 2 = split screen
  let state: State;
  let prev: State;
  let seed = Date.now() | 0; // ziarno wybiera gra, symulacja sama nic nie losuje
  let lineup = seed; // pola startowe i rywale: zmieniają się dopiero w nowym biegu
  let waited = 0; // czas w fazie, po której gra sama przechodzi dalej

  const restart = () => {
    seed = (seed + 1) | 0;
    state = createState(cfg, seed, { lineup, players });
    prev = structuredClone(state);
    waited = 0;
    controls.reset();
    view.reset();
  };

  const enter = (next: Mode) => {
    mode = next;
    hud.visible(next === 'heat');
    hud.split(players);
    if (next === 'menu') screens.menu();
    else if (next === 'results') screens.results(state, players);
    else screens.hide();
  };

  /** Po upadku lub mecie nie trzeba oglądać reszty: dolicz bieg od razu. */
  const finishNow = () => {
    while (state.phase === 'racing') step(state, [], cfg); // gracze już nie jadą
    prev = structuredClone(state);
    enter('results');
  };

  function command(c: Command) {
    if (c === 'camera') return view.toggleCamera();
    if (typeof c === 'object' && 'track' in c) {
      if (mode !== 'menu') return;
      selectTrack(cfg, c.track);
      view.rebuildTrack();
      screens.setTrack(c.track);
      return restart();
    }
    if (typeof c === 'object') {
      if (mode === 'heat') return; // poziom wybiera się przed biegiem
      screens.setLevel(c.level);
      if (mode === 'menu') return;
      restart();
      return enter('menu');
    }
    if (c === 'menu') {
      restart();
      return enter('menu');
    }
    if (c === 'reset') {
      if (mode === 'menu') return;
      restart();
      return enter('heat');
    }
    if (mode === 'menu') {
      if (!screens.canStart()) return;
      const chosen = screens.selection();
      players = chosen.players;
      cfg.ai.level = chosen.level;
      restart(); // to samo ziarno obsady, więc pola zostają te, które już widać
      return enter('heat');
    }
    if (mode === 'results') {
      lineup = (lineup + 1) | 0;
      restart();
      return enter('heat');
    }
    const done = state.bikes.slice(0, players).every((b) => isOut(b) || b.finishTime !== null);
    if (state.phase === 'finished' || (state.phase === 'racing' && done)) finishNow();
  }

  const controls = createKeyboard(command);
  const screens = createScreens(command, audio, cfg.ai.level);
  createPanel(cfg, () => view.rebuildTrack(), audio.volume);
  restart();
  enter('menu');

  let last = performance.now();
  let pending = 0;
  const frame = (now: number) => {
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    pending += dt;
    while (pending >= DT) {
      pending -= DT;
      if (mode === 'menu') {
        controls.reset(); // spacja w menu nie może dać falstartu
        continue;
      }
      prev = structuredClone(state);
      step(state, controls.forPlayers(players).map((c) => c.sample()), cfg);
      if (state.phase === 'falseStart' && (waited += DT) > FALSE_START_PAUSE) restart();
      else if (mode === 'heat' && state.phase === 'finished' && (waited += DT) > RESULTS_DELAY) enter('results');
    }
    const views = mode === 'menu' ? 1 : players;
    view.draw(prev, state, pending / DT, dt, views);
    audio.update(mode === 'heat', state, view.listeners(views));
    if (mode === 'heat') hud.update(state, cfg, !view.fromStand());
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
