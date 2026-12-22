/** Przyciski na torze (wariant B): strzałka pod każdym kciukiem, START na środku, u góry widok i menu. */

export interface TouchInput {
  hold(side: 'left' | 'right', down: boolean): void;
  start(): void;
  started(): boolean;
}

export interface TouchView {
  /** w biegu jednego gracza; inaczej przycisków nie ma */
  show: boolean;
  online: boolean;
  /** mój bieg się skończył */
  done: boolean;
  /** można od razu przejść do wyników */
  results: boolean;
}

const icon = (body: string, size: number) =>
  `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

const HTML = `
  <button class="arrow left" data-hold="left" aria-label="Skręt w lewo">${icon('<path d="M16 4 5 12l11 8z" fill="currentColor"/>', 40)}</button>
  <button class="arrow right" data-hold="right" aria-label="Skręt w prawo">${icon('<path d="M8 4l11 8-11 8z" fill="currentColor"/>', 40)}</button>
  <div class="top">
    <button data-camera aria-label="Widok" title="Widok">${icon('<path d="M3 7h12v10H3zM15 11l6-3v8l-6-3"/>', 22)}</button>
    <button data-menu aria-label="Menu" title="Menu">${icon('<path d="M4 6h16M4 12h16M4 18h16"/>', 22)}</button>
  </div>
  <button class="go" data-start>START</button>
  <button class="go" data-results>Wyniki</button>`;

export function createTouch(input: TouchInput, on: { menu(): void; camera(): void; results(): void }) {
  const root = document.createElement('div');
  root.id = 'touch';
  root.innerHTML = HTML;
  document.body.append(root);
  const part = (name: string) => root.querySelector<HTMLElement>(name)!;
  const go = part('[data-start]');
  const results = part('[data-results]');
  const menu = part('[data-menu]');
  const menuIcon = menu.innerHTML;
  const hud = document.getElementById('hud')!;
  let online = false;
  let asked = 0; // licznik czasu na drugie stuknięcie w Menu

  const calm = () => {
    clearTimeout(asked);
    asked = 0;
    menu.innerHTML = menuIcon;
  };
  const release = () => {
    input.hold('left', false);
    input.hold('right', false);
  };

  for (const button of root.querySelectorAll<HTMLElement>('[data-hold]')) {
    const side = button.dataset.hold as 'left' | 'right';
    button.addEventListener('pointerdown', (e) => {
      input.hold(side, true);
      button.setPointerCapture(e.pointerId);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
      button.addEventListener(type, () => input.hold(side, false));
  }
  // gaz od dotknięcia, nie od puszczenia palca
  go.addEventListener('pointerdown', () => input.start());
  results.addEventListener('click', on.results);
  part('[data-camera]').addEventListener('click', on.camera);
  menu.addEventListener('click', () => {
    // w pokoju wyjście w trakcie biegu jest nieodwracalne: drugie stuknięcie potwierdza
    if (online && !asked) {
      menu.textContent = 'Wyjść?';
      asked = window.setTimeout(calm, 2500);
      return;
    }
    calm();
    on.menu();
  });
  root.addEventListener('contextmenu', (e) => e.preventDefault());

  return {
    update(v: TouchView) {
      online = v.online;
      if (root.classList.contains('on') !== v.show) {
        root.classList.toggle('on', v.show);
        if (!v.show) {
          release(); // schowany przycisk może nie dostać puszczenia palca
          calm();
        }
      }
      const waiting = v.show && !v.done && !input.started();
      go.hidden = !waiting;
      results.hidden = !v.results;
      // pod STARTEM nie ma miejsca na prędkość i uślizg
      hud.classList.toggle('prestart', waiting || v.results);
    },
  };
}
