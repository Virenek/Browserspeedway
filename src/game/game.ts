import { createAccount, type Account } from '../account/account';
import { trackHeat, trackVisit, type GameMode } from '../account/analytics';
import { ENABLED } from '../account/config';
import { createAudio } from '../audio/audio';
import { createBots } from '../competition/bots';
import { heatResult, setupHeat, type Setup } from '../competition/heat';
import { clearTournament, loadTournament, saveTournament } from '../competition/storage';
import {
  createTournament,
  heatAt,
  nextHeat,
  playerRides,
  record,
  rivalHeats,
  type Heat,
  type Result,
  type Tournament,
  interrupt,
  useRerun,
} from '../competition/tournament';
import { createKeyboard, type Command } from '../input/keyboard';
import { createMatch, makeRerun, makeStart, ridesIn, type Match, type StartMsg } from '../online/match';
import { isOver } from '../online/teams';
import { isOut } from '../sim/bike';
import { CHOICES, loadChoice, saveChoice } from '../render/quality';
import { createView } from '../render/scene';
import { defaultConfig } from '../sim/config';
import { createRecorder, type Recorder } from '../sim/replay';
import { firstRun, rerunOf } from '../sim/referee';
import { DT } from '../sim/sim';
import { selectTrack } from '../sim/tracks';
import type { Incident, Referee, State } from '../sim/types';
import { createAccountDialog } from '../ui/account';
import { createSoonDialog } from '../ui/soonPage';
import { rotated } from '../ui/device';
import { createHud } from '../ui/hud';
import { createRoomDialog, matchAfter, onlineResultsHtml } from '../ui/room';
import { RIDERS, type Look } from '../ui/riders';
import { createScreens } from '../ui/screens';
import { stopText } from '../ui/verdict';
import { createTouch } from '../ui/touch';
import { heatHtml, tournamentHtml } from '../ui/tournament';

const FALSE_START_PAUSE = 2.5; // s
const RESULTS_DELAY = 1.5; // s od końca biegu do tabeli
const WATCH_DELAY = 2; // s od upadku online do kamery widza
const STOP_DELAY = 1.2; // s od upadku do planszy z powtórką: tyle widać sam upadek
/** Panel strojenia tylko w `npm run dev` albo w buildzie z VITE_DEV_PANEL=1; inaczej nie trafia do paczki. */
const DEV_PANEL = import.meta.env.DEV || import.meta.env.VITE_DEV_PANEL === '1';
const WARNING = 'Powtórka startu\nNastępny falstart to wykluczenie';

/**
 * Procedura startowa i bieg to fazy symulacji wewnątrz stanu 'heat'.
 * 'computing' i 'table' są tylko w turnieju: biegi bez gracza i ekran między biegami.
 * 'stopped': bieg wstrzymany po upadku, gracz wybiera powtórkę.
 */
type Mode = 'menu' | 'heat' | 'stopped' | 'results' | 'computing' | 'table';

/** Pętla ze stałym krokiem: symulacja 120 Hz, rysowanie tak często, jak pozwala ekran. */
export function startGame() {
  const cfg = defaultConfig();
  const view = createView(cfg);
  const hud = createHud();
  const audio = createAudio();

  let mode: Mode = 'menu';
  let players = 1; // 2 = split screen
  let recorder: Recorder; // nagrywa bieg, który stoi pod taśmą albo trwa
  let state: State;
  let prev: State;
  let seed = Date.now() | 0; // ziarno wybiera gra, symulacja sama nic nie losuje
  let lineup = seed; // pola startowe i rywale: zmieniają się dopiero w nowym biegu
  let track = 0; // indeks w TRACKS
  let waited = 0; // czas w fazie, po której gra sama przechodzi dalej
  /** po czym bieg staje: 'referee' decyzja sędziego, 'own' własny upadek, po którym można jechać od nowa */
  let halt: 'referee' | 'own' | null = null;
  let halted = 0; // s od tego upadku

  let tour: Tournament | null = null;
  /** bieg turniejowy, który stoi pod taśmą albo trwa */
  let current: { heat: Heat; setup: Setup } | null = null;
  const bots = createBots(cfg); // liczy biegi bez gracza

  /** `referee`: powtórka tego samego biegu na zasadach sędziego; bez tego bieg jest nowy. W turnieju pamięta je turniej. */
  const restart = (referee: Referee = firstRun()) => {
    seed = (seed + 1) | 0;
    if (tour && current) {
      current.setup = setupHeat(tour, current.heat, cfg);
      recorder = createRecorder(cfg, current.setup.seed, current.setup.options);
      current.setup.state = recorder.state;
    } else recorder = createRecorder(cfg, seed, { lineup, players, referee });
    state = recorder.state;
    prev = structuredClone(state);
    waited = 0;
    halt = null;
    halted = 0;
    controls.reset();
    view.reset();
  };

  const gameMode = (): GameMode => (online ? (online.msg.team ? 'mecz' : 'online') : tour ? 'turniej' : players > 1 ? 'split' : 'single');

  const enter = (next: Mode) => {
    if (next === 'results' && (mode === 'heat' || mode === 'stopped')) trackHeat('finish', gameMode(), track, online?.msg.slots.length);
    mode = next;
    hud.visible(next === 'heat');
    hud.split(players);
    if (next === 'menu') {
      screens.menu();
      void accounts.sync(); // zaległe scalanie zapisu czeka na menu
    }
    else if (next === 'results') showResults();
    else if (next === 'stopped') {
      prev = structuredClone(state);
      const name = (i: number) => (i === 0 && players === 1 ? 'Ty' : (current?.setup.cast ?? RIDERS)[i]!.name);
      screens.stopped(state.stop ? { verdict: stopText(state.stop.incident, name) } : tour ? 'tournament' : 'own');
    }
    else if (next === 'heat') screens.hide();
  };

  const showResults = () => {
    if (online) return screens.page(
      onlineResultsHtml(online.session.result, online.msg.slots.map((s) => s.nick), online.me, online.isHost, online.msg.team),
    );
    if (!tour || !current) return screens.results(state, players);
    showHeat(heatResult(current.setup, current.heat));
  };

  /** Zapisuje wynik biegu i go pokazuje. */
  const showHeat = (result: Result) => {
    record(tour!, result);
    saveTournament(tour!);
    screens.page(heatHtml(current!.heat.title, result));
    startRivals(tour!); // liczą się, gdy gracz ogląda wyniki, więc potem czeka krócej albo wcale
  };

  const startRivals = (t: Tournament) => {
    for (const heat of rivalHeats(t)) void bots.run(t, heat);
  };

  const setTrack = (next: number) => {
    track = next;
    selectTrack(cfg, track);
    view.rebuildTrack();
    screens.setTrack(track);
  };

  /** Stawia pod taśmą obsadę biegu turniejowego. */
  const lineUp = (heat: Heat) => {
    current = { heat, setup: setupHeat(tour!, heat, cfg) };
    view.setCast(current.setup.cast);
    hud.cast(current.setup.cast, WARNING);
    restart();
  };

  const leaveTournament = () => {
    bots.stop();
    tour = current = null;
    view.setCast(RIDERS);
    hud.cast(RIDERS);
  };

  /** Dopisuje po kolei wyniki biegów bez gracza i po każdym odświeża tabelę. */
  const openTable = () => {
    const t = tour!;
    const heat = nextHeat(t);
    if (heat && !playerRides(heat)) {
      enter('computing');
      screens.page(tournamentHtml(t, true));
      startRivals(t);
      void bots.run(t, heat).then((result) => {
        record(t, result);
        saveTournament(t);
        openTable();
      });
      return;
    }
    // wyjście z gry tuż po drugim falstarcie nie cofa wykluczenia
    if (heat && t.falseStarts > 1) {
      lineUp(heat);
      return excludePlayer();
    }
    // po finale w tle zostaje jego obsada
    lineUp(heat ?? heatAt(t, t.results.length - 1)!);
    enter('table');
    screens.page(tournamentHtml(t));
  };

  const openTournament = (level: number, track: number) => {
    tour = loadTournament() ?? createTournament(seed, level, track);
    saveTournament(tour);
    cfg.ai.level = tour.level;
    setTrack(tour.track);
    openTable();
  };

  /** Drugi falstart w biegu: gracz wykluczony, rywale jadą bez niego. */
  const excludePlayer = () => {
    const t = tour!;
    enter('computing');
    screens.page(tournamentHtml(t, true));
    void bots.run(t, current!.heat, true).then((result) => {
      mode = 'results';
      showHeat(result);
    });
  };

  /** Po upadku lub mecie nie trzeba oglądać reszty: dolicz bieg od razu. */
  const finishNow = () => {
    while (state.phase === 'racing') recorder.step([]); // gracze już nie jadą
    prev = structuredClone(state);
    enter('results');
  };

  /** Czy bieg ma stanąć. Własny upadek w turnieju można powtórzyć raz; po faulu i wykluczeniu nie ma czego powtarzać. */
  const haltAfterStep = () => {
    if (state.stop) return state.phase === 'stopped' ? 'referee' : null;
    const mine = state.bikes.slice(0, players);
    const down = mine.some((b) => b.fallen && !b.excluded && !b.absent && b.placed === null) && mine.every((b) => isOut(b) || b.finishTime !== null);
    return down && !tour?.rerunUsed ? 'own' : null;
  };

  const repeat = () => {
    restart(rerunOf(state));
    enter('heat');
  };

  /** Komendy na planszy po upadku. */
  const stoppedCommand = (c: Command) => {
    if (c === 'results' && halt === 'own') return finishNow();
    // w turnieju Enter przyjmuje upadek, żeby odruchowe wciśnięcie nie zużyło jedynej powtórki
    if (c === 'go' && halt === 'own' && tour) return finishNow();
    if (c !== 'go' && c !== 'reset') return;
    if (halt === 'own' && tour) {
      if (!useRerun(tour)) return;
      saveTournament(tour);
    }
    repeat();
  };

  // ---- wyścig online w pokoju: rollback; własny motocykl jest w widoku zawsze pierwszy ----
  let online: Match | null = null;
  let order: number[] = []; // numer w widoku -> numer w symulacji
  let runNo = 0;
  let netWait = 0;
  let noticeUntil = 0;
  let outFor = 0; // s od mojego upadku albo wykluczenia online
  const netInfo = document.createElement('div');
  netInfo.id = 'net';
  document.body.append(netInfo);
  const notice = (text: string) => {
    if (netInfo.textContent === text) return;
    const board = document.createElement('div');
    board.className = 'board';
    board.textContent = text;
    netInfo.replaceChildren(...(text ? [board] : []));
  };
  const say = (text: string, ms = 5000) => {
    notice(text);
    noticeUntil = performance.now() + ms;
  };
  /** Stan w kolejności widoku: kamera, HUD i dźwięk zawsze śledzą motocykl pierwszy. */
  const seen = (s: State): State => {
    if (!online) return s;
    const at = (i: number | null) => (i === null ? null : order.indexOf(i));
    const ruling = (i: Incident): Incident => ({ ...i, rider: at(i.rider)!, by: at(i.by) });
    return {
      ...s,
      bikes: order.map((i) => s.bikes[i]!),
      drivers: order.map((i) => s.drivers[i]!),
      offender: at(s.offender),
      incidents: s.incidents.map(ruling),
      stop: s.stop && { ...s.stop, incident: ruling(s.stop.incident) },
    };
  };

  const startOnline = (msg: StartMsg) => {
    const lobby = rooms.lobby();
    if (!lobby) return;
    if (!ridesIn(msg, lobby.state.me)) return;
    online?.stop();
    // tor i poziom gospodarza przed utworzeniem biegu: z nich liczą się pola startowe i boty
    cfg.ai.level = msg.level;
    setTrack(msg.track);
    const m = createMatch(lobby, msg, cfg)!;
    online = m;
    runNo = msg.run;
    players = 1;
    order = [m.me, ...Array.from({ length: msg.max }, (_, i) => i).filter((i) => i !== m.me)];
    // w meczu kask i kevlar idą za miejscem w drużynie, nie za numerem motocykla
    const looks: Look[] = Array.from({ length: msg.max }, (_, i) => {
      const look = RIDERS[msg.team?.positions[i] ?? i]!;
      return { ...look, name: msg.slots[i]?.nick ?? look.name };
    });
    const cast = order.map((i) => looks[i]!);
    view.setCast(cast);
    hud.cast(cast, 'Powtórka startu');
    hud.online(true);
    state = m.session.state;
    prev = structuredClone(state);
    waited = 0;
    netWait = 0;
    controls.reset();
    view.reset();
    rooms.hide();
    enter('heat');
  };

  /** Gospodarz: nowy bieg w tym samym pokoju albo powtórka tego, który przerwał falstart lub sędzia. */
  function hostStart(again = false) {
    const lobby = rooms.lobby();
    if (!lobby) return;
    const next = Date.now() | 0;
    const msg = again && online ? makeRerun(lobby, online.msg, online.session.state, runNo + 1, next) : makeStart(lobby, runNo + 1, next);
    lobby.send(msg);
    startOnline(msg);
  }

  function leaveOnline(message = '') {
    online?.stop();
    online = null;
    rooms.leave();
    hud.online(false);
    view.setCast(RIDERS);
    hud.cast(RIDERS);
    restart();
    enter('menu');
    if (message) say(message);
  }

  /** Wypadliśmy z biegu, ale nie z pokoju. */
  function backToRoom(message: string) {
    online?.stop();
    online = null;
    hud.online(false);
    view.setCast(RIDERS);
    hud.cast(RIDERS);
    restart();
    enter('menu');
    rooms.show();
    say(message);
  }

  /** Jeden krok symulacji online. */
  const stepOnline = () => {
    const m = online!;
    const s = m.session;
    prev = structuredClone(s.state);
    const moved = m.tick(controls.forPlayers(1)[0]!.sample());
    state = s.state;
    if (state.phase === 'racing' && prev.phase !== 'racing') trackHeat('start', gameMode(), track, m.msg.slots.length);
    netWait = !moved && s.waiting() ? netWait + DT : 0;
    const gone = m.watch();
    if (gone === 'hostGone') return leaveOnline('Gospodarz wyszedł. Wyścig przerwany.');
    if (gone === 'dropped') return backToRoom('Brak łączności. Bieg pojechał bez Ciebie.');
    s.conclude(20); // gdy nikt z ludzi już nie jedzie, nie czekamy na boty
    if (!s.confirmed()) {
      waited = 0;
      return;
    }
    if (s.result.phase === 'finished' && mode === 'heat' && (waited += DT) > RESULTS_DELAY) {
      // wynik meczu trzyma gospodarz w ustawieniach pokoju
      if (m.isHost && m.msg.team) rooms.lobby()?.configure({ match: matchAfter(s.result, m.msg.team) });
      enter('results');
    }
    else if ((s.state.phase === 'falseStart' || s.state.phase === 'stopped') && (waited += DT) > FALSE_START_PAUSE && m.isHost) hostStart(true);
  };

  function command(c: Command) {
    if (c === 'camera') return view.watching() ? view.nextCamera() : undefined;
    if (online) {
      if (c === 'menu') return leaveOnline();
      if (mode !== 'results' || (c !== 'go' && c !== 'reset')) return;
      const { msg, isHost } = online;
      screens.hide();
      if (c === 'go' && isHost && msg.team && !isOver(matchAfter(online.session.result, msg.team))) hostStart();
      else rooms.show();
      return;
    }
    if (mode === 'stopped' && c !== 'menu') return stoppedCommand(c);
    if (typeof c === 'object' && 'track' in c) {
      if (mode !== 'menu') return;
      setTrack(c.track);
      return restart();
    }
    if (typeof c === 'object') {
      if (mode === 'heat' || tour) return; // poziom wybiera się przed biegiem i turniejem
      screens.setLevel(c.level);
      if (mode === 'menu') return;
      restart();
      return enter('menu');
    }
    if (c === 'abandon') {
      if (!tour) return;
      clearTournament();
      leaveTournament();
      restart();
      return enter('menu');
    }
    if (c === 'menu') {
      if (mode === 'menu') return screens.back();
      // w turnieju rozstrzygniętego wyniku nie kasuje się wyjściem: Esc najpierw go zapisuje i pokazuje
      if (tour && !state.stop && (mode === 'heat' || mode === 'stopped')) {
        const me = state.bikes[0]!;
        if (state.phase === 'finished' || (state.phase === 'racing' && (isOut(me) || me.finishTime !== null))) return finishNow();
      }
      leaveTournament();
      restart();
      return enter('menu');
    }
    if (c === 'reset') {
      if (mode === 'menu' || tour) return; // w turnieju biegu się nie powtarza
      restart();
      return enter('heat');
    }
    if (mode === 'menu') {
      const chosen = screens.go();
      if (!chosen) return;
      players = chosen.players;
      cfg.ai.level = chosen.level;
      if (chosen.tournament) return openTournament(chosen.level, chosen.track);
      restart(); // to samo ziarno obsady, więc pola zostają te, które już widać
      return enter('heat');
    }
    if (c !== 'go' || mode === 'computing') return;
    if (mode === 'table') {
      if (nextHeat(tour!)) enter('heat');
      return;
    }
    if (mode === 'results') {
      if (tour) return openTable();
      lineup = (lineup + 1) | 0;
      restart();
      return enter('heat');
    }
    if (state.stop) return;
    if (halt) return enter('stopped'); // Enter nie przeskakuje planszy
    const done = state.bikes.slice(0, players).every((b) => isOut(b) || b.finishTime !== null);
    if (state.phase === 'finished' || (state.phase === 'racing' && done)) finishNow();
  }

  const controls = createKeyboard(command);
  const touch = createTouch(controls.touch, {
    menu: () => command('menu'),
    results: () => command('go'),
    camera: () => view.nextCamera(),
  });
  let signedIn: Account | null = null;
  const screens = createScreens(command, audio, cfg.ai.level, {
    online: () => rooms.open(),
    profile: () => profile.open(signedIn),
    soon: () => soon.open(),
  }, {
    chosen: CHOICES.indexOf(loadChoice()),
    choose(index) {
      const choice = CHOICES[index]!;
      saveChoice(choice);
      view.setQuality(choice);
    },
  });
  const accounts = createAccount({
    idle: () => mode === 'menu',
    onChange(account) {
      signedIn = account;
      screens.setAccount(account ? (account.profile?.nick ?? 'Konto') : null);
      // nowy kevlar: zbudowane modele trzeba zrobić od nowa
      view.setCast(current?.setup.cast ?? RIDERS);
    },
  });
  const profile = createAccountDialog(accounts);
  const soon = createSoonDialog();
  const rooms = createRoomDialog(
    () => signedIn?.profile?.nick,
    () => ({ track, level: cfg.ai.level }),
    {
      onLobby: (lobby) =>
        lobby.onMessage((m) => {
          if (m?.t === 'start') startOnline(m as StartMsg);
        }),
      onStart: () => hostStart(),
      onLeave: () => {
        if (online) leaveOnline();
      },
    },
  );
  if (ENABLED) screens.setAccount(null);
  trackVisit();
  if (DEV_PANEL)
    void import('../ui/panel').then(({ createPanel }) =>
      createPanel(cfg, () => view.rebuildTrack(), audio.volume, () => recorder.taint()),
    );
  if (import.meta.env.DEV)
    Object.assign(window, {
      netDebug: () =>
        online && {
          step: online.session.step,
          phase: online.session.state.phase,
          resim: online.session.resimulated,
          confirmed: online.session.confirmed(),
          waiting: online.session.waiting(),
          me: online.me,
          dist: online.session.state.bikes.map((b) => Math.round(b.distance * 100) / 100),
        },
    });
  // zrzuty i pomiar płynności: scripts/zrzuty.mjs
  if (import.meta.env.DEV) Object.assign(window, { grafika: view.debug });
  // stan biegu do sprawdzania w konsoli, np. decyzji sędziego
  if (import.meta.env.DEV) Object.assign(window, { stanBiegu: () => state });
  // podgląd zapisu przejazdu w konsoli
  if (import.meta.env.DEV) Object.assign(window, { zapisPrzejazdu: () => recorder.record() });
  restart();
  enter('menu');
  rooms.resume();

  let last = performance.now();
  let pending = 0;
  /** Kroki symulacji należne od ostatniego razu; zwraca upływ czasu w s. */
  const advance = (now: number) => {
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    pending += dt;
    while (pending >= DT) {
      pending -= DT;
      // telefon w pionie: bieg czeka (w pokoju inni jadą dalej)
      if (!online && rotated()) continue;
      if (online && mode !== 'menu') {
        stepOnline();
        continue;
      }
      // po wykluczeniu wynik jest z workera, a bieg w tle stoi: puszczony od nowa zapisałby się drugi raz
      const excluded = mode === 'results' && state.phase !== 'finished';
      if (mode === 'menu' || mode === 'table' || mode === 'computing' || mode === 'stopped' || excluded) {
        controls.reset(); // spacja poza biegiem nie może dać falstartu
        continue;
      }
      prev = structuredClone(state);
      const before = state.phase;
      recorder.step(controls.forPlayers(players).map((c) => c.sample()));
      if (state.phase === 'racing' && before !== 'racing') trackHeat('start', gameMode(), track);
      // falstart liczy się od razu, więc Esc go nie kasuje
      if (tour && state.phase === 'falseStart' && before !== 'falseStart') {
        tour.falseStarts += 1;
        saveTournament(tour);
        hud.cast(current!.setup.cast, tour.falseStarts > 1 ? 'Wykluczenie' : WARNING);
      }
      // także decyzji sędziego nie cofa wyjście z gry
      if (tour && state.stop && !prev.stop) {
        interrupt(tour, state.stop.rerun);
        saveTournament(tour);
      }
      if (state.phase === 'falseStart' && (waited += DT) > FALSE_START_PAUSE) {
        if (tour && tour.falseStarts > 1) excludePlayer();
        else restart(rerunOf(state));
      } else if (mode === 'heat' && (halt = haltAfterStep())) {
        if (halt === 'referee' || (halted += DT) > STOP_DELAY) enter('stopped');
      } else if (mode === 'heat' && state.phase === 'finished' && (waited += DT) > RESULTS_DELAY) enter('results');
    }
    if (online) state = online.session.state; // rollback może podmienić obiekt stanu
    return dt;
  };

  // Przeglądarka nie rysuje karty w tle, a inni w pokoju czekają na nasze paczki: bieg online
  // liczy wtedy zegar z workera, którego tak nie dławi.
  new Worker(new URL('../online/ticker.worker.ts', import.meta.url), { type: 'module' }).onmessage = () => {
    if (online && document.hidden) advance(performance.now());
  };

  const frame = (now: number) => {
    const dt = advance(now);
    if (online && netWait > 0.4) notice('Czekam na innych graczy…');
    else if (performance.now() > noticeUntil) notice('');
    // online po upadku oglądamy resztę wyścigu; chwila zwłoki, żeby zobaczyć sam upadek
    const mine = seen(state).bikes[0]!;
    outFor = online && mode === 'heat' && isOut(mine) && !state.stop ? outFor + dt : 0;
    view.watch(outFor > WATCH_DELAY || (outFor > 0 && mine.absent)); // kto nie jedzie w powtórce, ogląda ją od początku
    const views = mode === 'menu' ? 1 : players;
    view.draw(seen(prev), seen(state), pending / DT, dt, views);
    // po biegu (tabela wyników) zostaje stadion, w menu i między biegami turnieju jest cisza
    audio.update(mode === 'heat', mode !== 'heat' && mode !== 'results' && mode !== 'stopped', seen(state), view.listeners(views));
    if (mode === 'heat') hud.update(seen(state), cfg);
    const me = seen(state).bikes[0]!;
    const done = state.phase === 'finished' || isOut(me) || me.finishTime !== null;
    touch.update({ show: mode === 'heat' && players === 1, online: !!online, done, results: done && !online && !halt && !state.stop });
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
