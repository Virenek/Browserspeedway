import GUI from 'lil-gui';
import { defaultConfig, type Config } from '../sim/config';
import { TRACKS } from '../sim/tracks';

/** Panel strojenia: zmienia obiekt konfiguracji na żywo. */
export function createPanel(cfg: Config, onTrackChange: () => void, volume: Record<string, number>, onTune: () => void) {
  const gui = new GUI({ title: 'Strojenie (klawisz P)' });
  const add = <T extends object>(folder: GUI, obj: T, key: keyof T & string, min: number, max: number, name: string) =>
    folder.add(obj as Record<string, number>, key, min, max).name(name);

  const turn = gui.addFolder('Skręt');
  add(turn, cfg.turn, 'inRate', 1, 8, 'pogłębianie');
  add(turn, cfg.turn, 'softDepth', 0.3, 1, 'próg zwolnienia');
  add(turn, cfg.turn, 'slowRate', 0, 0.3, 'dalsze pogłębianie');
  add(turn, cfg.turn, 'outRate', 1, 8, 'prostowanie');
  add(turn, cfg.turn, 'counterRate', 0.5, 10, 'kontra →');
  add(turn, cfg.turn, 'maxRight', 0, 1, 'maks. w prawo');
  add(turn, cfg.handling, 'maxSlipDeg', 30, 80, 'maks. uślizg °');
  add(turn, cfg.handling, 'slipResponse', 1, 12, 'reakcja uślizgu');
  add(turn, cfg.handling, 'yawResponse', 2, 25, 'reakcja obrotu');

  add(turn, cfg.turn, 'tap', 0, 1, 'siła stuknięcia');
  add(turn, cfg.wheels, 'tiltRate', 1, 10, 'pochylanie przy stukaniu');
  add(turn, cfg.wheels, 'drop', 0.4, 1.2, 'gaz zarzuca tyłem');
  add(turn, cfg.wheels, 'hands', 8, 40, 'szybkość kontry');
  add(turn, cfg.wheels, 'inertia', 0.08, 0.4, 'bezwładność obrotu');

  const drive = gui.addFolder('Silnik i przyczepność').close();
  add(drive, cfg.engine, 'powerPerMass', 80, 400, 'moc / masa');
  add(drive, cfg.engine, 'maxAccel', 4, 20, 'maks. przysp.');
  add(drive, cfg.engine, 'lag', 0.01, 0.5, 'bezwładność gazu');
  add(drive, cfg.tyre, 'mu', 0.6, 2.2, 'przyczepność');
  add(drive, cfg.tyre, 'peakSlipDeg', 10, 90, 'uślizg szczytowy °');
  add(drive, cfg.tyre, 'scrub', 0, 1, 'hamowanie ślizgiem');
  add(drive, cfg.drag, 'air', 0.002, 0.02, 'opór powietrza');

  const fall = gui.addFolder('Upadek').close();
  add(fall, cfg.fall, 'slipDeg', 30, 90, 'próg uślizgu °');
  add(fall, cfg.fall, 'slipTime', 0.05, 1, 'czas nad progiem s');
  add(fall, cfg.fall, 'leanDeg', 45, 80, 'próg pochylenia °');
  add(fall, cfg.fall, 'fenceSpeed', 3, 30, 'uderzenie w bandę m/s');
  add(fall, cfg.fall, 'grassDepth', 0.3, 10, 'wjazd w trawę m');

  const rivals = gui.addFolder('Rywale i kontakt').close();
  add(rivals, cfg.collision, 'fallSpeed', 2, 15, 'upadek od zderzenia m/s');
  add(rivals, cfg.collision, 'wobbleSpeed', 0.2, 6, 'zachwianie od m/s');
  add(rivals, cfg.collision, 'wobbleKick', 0, 0.8, 'siła zachwiania');
  add(rivals, cfg.collision, 'radius', 0.3, 0.8, 'szerokość kontaktu');
  add(rivals, cfg.ai, 'horizon', 0.8, 2.5, 'przewidywanie AI s');

  const fence = gui.addFolder('Banda').close();
  add(fence, cfg.fence, 'touchSpeed', 0.5, 6, 'uderzenie od m/s');
  add(fence, cfg.fence, 'scrapeDecel', 0, 12, 'tarcie o bandę');
  add(fence, cfg.fence, 'gasOff', 0, 0.6, 'bez gazu po dotknięciu s');
  add(fence, cfg.fence, 'hitSlow', 0, 0.8, 'strata prędkości');

  const track = gui.addFolder('Tor').close();
  add(track, cfg.track, 'straightWidth', 8, 18, 'szer. prostej').onFinishChange(onTrackChange);
  add(track, cfg.track, 'bendWidth', 10, 22, 'szer. łuku').onFinishChange(onTrackChange);

  const sound = gui.addFolder('Dźwięk (M wycisza)').close();
  for (const name of Object.keys(volume)) add(sound, volume, name, 0, 1.5, name);

  gui.add({ kopiuj: () => navigator.clipboard.writeText(JSON.stringify(cfg, null, 2)) }, 'kopiuj').name('Kopiuj ustawienia');
  gui.add(
    {
      reset: () => {
        const fresh = defaultConfig();
        const level = cfg.ai.level;
        // reset dotyczy strojenia, nie wybranego toru
        Object.assign(fresh.track, TRACKS.find((t) => t.dims.venue === cfg.track.venue)!.dims);
        for (const key of Object.keys(fresh) as (keyof Config)[]) Object.assign(cfg[key], fresh[key]);
        cfg.ai.level = level;
        gui.controllersRecursive().forEach((c) => c.updateDisplay());
        onTune();
        onTrackChange();
      },
    },
    'reset',
  ).name('Przywróć domyślne');

  // głośność nie zmienia fizyki; wszystko inne czyni trwający bieg nierankingowym
  gui.onChange(({ object }) => {
    if (object !== volume) onTune();
  });

  gui.hide(); // panel pojawia się po naciśnięciu P

  // strzałki na suwaku nie mogą zmieniać wartości w trakcie jazdy
  addEventListener('keydown', (e) => {
    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight' || e.code === 'Space') (document.activeElement as HTMLElement | null)?.blur();
    if (e.code === 'KeyP') gui.show(gui._hidden);
  }, { capture: true });
}
