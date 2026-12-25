/** Telefon: klasy na <html>, pełny ekran, wygaszanie, „Obróć telefon” i podpowiedź dla iPhone'a. */
import { inAppMenu } from './inApp';

// w `npm run dev` adres z ?dotyk udaje telefon także w oknie komputera
const forced = import.meta.env.DEV && new URLSearchParams(location.search).has('dotyk');

/** Palec jako główny wskaźnik: menu i ekrany telefonu. */
export const phone = forced || matchMedia('(pointer: coarse)').matches;

const portrait = matchMedia('(orientation: portrait)');
export const rotated = () => phone && portrait.matches;

const IPHONE_KEY = 'zuzel.iphone';
/**
 * Po tych stuknięciach Android dostaje pełny ekran. Już od kafla w menu: Chrome pokazuje wtedy na dole komunikat,
 * który nie może zasłonić STARTU.
 */
const PLAY = '[data-tile], [data-command="go"], [data-key="start"], [data-code], button[value="join"], button[value="create"]';

export function setupDevice() {
  const html = document.documentElement;
  // klasa `touch` pokazuje przyciski na torze i chowa podpowiedzi klawiszy
  if (phone) {
    html.classList.add('phone', 'touch');
    fullscreenOnPlay();
    keepAwake();
    rotateScreen();
    iphoneHint();
  } else {
    // laptop z dotykiem: przyciski po pierwszym dotknięciu
    const touched = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      html.classList.add('touch');
      removeEventListener('pointerdown', touched, true);
    };
    addEventListener('pointerdown', touched, true);
  }
}

function fullscreenOnPlay() {
  document.addEventListener(
    'click',
    (e) => {
      const el = document.documentElement;
      // iPhone nie ma pełnego ekranu dla stron
      if (document.fullscreenElement || !el.requestFullscreen || !(e.target as Element).closest(PLAY)) return;
      const orientation = screen.orientation as ScreenOrientation & { lock?(o: string): Promise<void> };
      el.requestFullscreen({ navigationUI: 'hide' })
        .then(() => orientation.lock?.('landscape'))
        .catch(() => {});
    },
    true,
  );
}

function keepAwake() {
  const lock = () => {
    if (!document.hidden) navigator.wakeLock?.request('screen').catch(() => {});
  };
  document.addEventListener('visibilitychange', lock);
  addEventListener('pointerup', lock, { once: true }); // część przeglądarek chce najpierw dotknięcia
  lock();
}

function rotateScreen() {
  const el = document.createElement('div');
  el.id = 'rotate';
  const corner = inAppMenu(navigator.userAgent);
  if (corner) el.className = `in-app ${corner}`;
  el.innerHTML = corner ? leaveAppHtml(corner) : `<svg aria-hidden="true" width="110" height="110" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3h6a1 1 0 0 1 1 1v6M10 21H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1M11 14h10v6H11zM17 4a5 5 0 0 1 3 4M21 6l-1 2-2-1"/></svg>
    <h2>Obróć telefon</h2><p>W Żużel gra się w poziomie.</p>`;
  document.body.append(el);
}

/** W aplikacji Facebooka obrót zwykle nic nie daje: strzałka do trzech kropek i dwa kroki do zwykłej przeglądarki. */
function leaveAppHtml(corner: 'top' | 'bottom') {
  const iphone = /iPhone|iPod|iPad/.test(navigator.userAgent);
  // na iPhonie miejsce menu zależy od wersji aplikacji, więc tekst podaje też drugi róg
  const other = !iphone ? '' : corner === 'top' ? ' (czasem na dole)' : ' (czasem na górze)';
  return `<svg class="to-menu" aria-hidden="true" width="72" height="72" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 21C5 13 11 7 20 4M12 3l8 1-3 8"/></svg>
    <h2>Otwórz w przeglądarce</h2>
    <p>Tutaj ekran zostaje w pionie, a w Żużel gra się w poziomie.</p>
    <ol>
      <li>Stuknij <b>${iphone ? '⋯' : '⋮'}</b> w prawym ${corner === 'top' ? 'górnym' : 'dolnym'} rogu${other}.</li>
      <li>Wybierz <b>Otwórz w przeglądarce</b> albo <b>Otwórz w ${iphone ? 'Safari' : 'Chrome'}</b>.</li>
    </ol>
    <p>Ekran obraca się także tutaj? Obróć telefon i graj.</p>`;
}

/** Raz na telefon: w karcie Safari nie ma pełnego ekranu, jest tylko z ikony na ekranie początkowym. */
function iphoneHint() {
  const standalone =
    matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone;
  // w aplikacji Facebooka nie ma paska Safari, o którym mówi podpowiedź
  if (standalone || !/iPhone|iPod/.test(navigator.userAgent) || inAppMenu(navigator.userAgent)) return;
  try {
    if (localStorage.getItem(IPHONE_KEY)) return;
  } catch {
    return; // tryb prywatny: nie ma gdzie zapamiętać
  }
  const el = document.createElement('div');
  el.id = 'iphone';
  el.innerHTML = `<div role="dialog" aria-label="Pełny ekran na iPhonie">
    <h2>Pełny ekran na iPhonie</h2>
    <p>1. Stuknij <b>Udostępnij</b> na pasku Safari.<br>2. Wybierz <b>Do ekranu początkowego</b>.<br>3. Uruchamiaj grę z nowej ikony.</p>
    <button class="ok">Rozumiem</button><button>Gram bez tego</button>
  </div>`;
  el.addEventListener('click', (e) => {
    if (!(e.target as Element).closest('button')) return;
    localStorage.setItem(IPHONE_KEY, '1');
    el.remove();
  });
  document.body.append(el);
}
