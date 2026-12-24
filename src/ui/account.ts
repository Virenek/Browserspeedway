/** Ekran Profil. Natywny <dialog> na cały ekran: Esc i fokus działają same. */
import type { Account } from '../account/account';
import { DEFAULT_SUIT, NICK, PATTERNS, type Profile } from '../account/profile';
import { createPreview } from '../render/preview';
import { RIDERS, type Suit } from './riders';
import './account.css';
import { escape } from './escape';
import { soonHtml } from './soon';

interface Actions {
  signIn(): Promise<void>;
  signOut(): Promise<void>;
  saveProfile(p: Profile): Promise<string | null>;
  deleteAccount(): Promise<string | null>;
}

const COUNTRIES = ['PL', 'AT', 'AU', 'CA', 'CH', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GB', 'HR', 'HU', 'IE', 'IT', 'LT', 'LV', 'NL', 'NO', 'NZ', 'RO', 'RU', 'SE', 'SI', 'SK', 'UA', 'US'];

const screen = (body: string) => `<form>
  <button type="button" class="back" data-close>‹ Wstecz <span class="key">(Esc)</span></button>
  <div class="panel"><h2 class="yellow">Profil</h2>${body}
    <a class="privacy" href="prywatnosc.html" target="_blank">Polityka prywatności</a></div>
</form>`;

/** Gość (null) widzi tylko zaproszenie do logowania. */
export function accountHtml(a: Account | null) {
  if (!a)
    return screen(`<p>Zaloguj się, żeby ustawić nick, kraj i kevlar. Turniej zapisze się na koncie.</p>
      <button type="button" class="google" data-signin>Zaloguj przez Google</button>
      <p>Grać można też bez logowania.</p>
      ${soonHtml('livery')}`);
  const suit = a.profile?.suit ?? DEFAULT_SUIT;
  const names = new Intl.DisplayNames(['pl'], { type: 'region' });
  const countries = COUNTRIES.map(
    (c) => `<option value="${c}"${c === (a.profile ? a.profile.country : 'PL') ? ' selected' : ''}>${names.of(c)}</option>`,
  ).join('');
  const patterns = PATTERNS.map(
    ([value, label]) => `<option value="${value}"${value === suit.pattern ? ' selected' : ''}>${label}</option>`,
  ).join('');
  // Status Premium chwilowo ukryty (Etap 5); dane w a.premiumUntil zostają
  const nick = a.profile?.nick ?? '';
  return screen(`<div class="profile">
      <div class="fields">
        <label class="field-row">Nick <input name="nick" required minlength="3" maxlength="16" value="${escape(nick)}" autocomplete="off"></label>
        <label class="field-row">Kraj <select name="country"><option value="">–</option>${countries}</select></label>
        <label class="field-row">Numer <input type="number" name="number" required min="1" max="99" value="${suit.number}"></label>
        <div class="field-row">Kevlar <span class="colors"><input type="color" name="main" aria-label="Kolor główny" value="${suit.main}"><input type="color" name="accent" aria-label="Kolor dodatków" value="${suit.accent}"></span></div>
        <label class="field-row">Wzór <select name="pattern">${patterns}</select></label>
        <output></output>
        <button class="primary">Zapisz</button>
      </div>
      <div class="preview">
        <canvas role="img" aria-label="Twój zawodnik i motocykl; przeciągnij, żeby obrócić"></canvas>
        <span class="who">${escape(nick)}</span>
        <small>Przeciągnij, żeby obrócić. Kask i plastron mają kolor pola startowego.</small>
      </div>
    </div>
    ${soonHtml('livery')}
    <div class="account-foot"><span>${escape(a.email)}</span>
      <span><button type="button" data-signout>Wyloguj</button> <button type="button" class="link" data-delete>Usuń konto</button></span>
    </div>`);
}

export function createAccountDialog(actions: Actions) {
  const dialog = document.createElement('dialog');
  dialog.className = 'page';
  document.body.append(dialog);
  // pisanie w polach nie może sterować grą
  dialog.addEventListener('keydown', (e) => e.stopPropagation());

  const say = (text: string) => (dialog.querySelector('output')!.textContent = text);

  let preview: ReturnType<typeof createPreview> | null = null;
  let repaint: ReturnType<typeof setTimeout> | undefined;

  /** To, co teraz w formularzu, na modelu; kask jak na polu 1. */
  const paint = () => {
    const form = dialog.querySelector('form');
    if (!preview || !form) return;
    const data = new FormData(form);
    const text = (name: string) => String(data.get(name));
    dialog.querySelector('.who')!.textContent = text('nick');
    preview.show({
      color: RIDERS[0]!.color,
      suit: {
        main: text('main'),
        accent: text('accent'),
        pattern: text('pattern') as Suit['pattern'],
        number: Math.round(Number(text('number'))) || 0,
      },
    });
  };

  // przeciąganie po palecie kolorów sypie zdarzeniami: model budujemy po chwili spokoju
  dialog.addEventListener('input', () => {
    clearTimeout(repaint);
    repaint = setTimeout(paint, 120);
  });

  const drop = () => {
    clearTimeout(repaint);
    preview?.dispose();
    preview = null;
  };
  // zdarzenie close przychodzi z opóźnieniem: nie może zwolnić podglądu otwartego już ponownie
  dialog.addEventListener('close', () => {
    if (!dialog.open) drop();
  });

  dialog.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = new FormData(e.target as HTMLFormElement);
    const text = (name: string) => String(data.get(name)).trim();
    const nick = text('nick');
    if (!NICK.test(nick)) return say('Nick: 3–16 znaków (litery, cyfry, spacja, _ . -).');
    say('Zapisuję…');
    const error = await actions.saveProfile({
      nick,
      country: text('country') || null,
      suit: {
        main: text('main'),
        accent: text('accent'),
        pattern: text('pattern') as Profile['suit']['pattern'],
        number: Math.round(Number(text('number'))),
      },
    });
    say(error ?? 'Zapisane.');
  });

  dialog.addEventListener('click', async (e) => {
    const button = (e.target as HTMLElement).closest('button');
    if (!button) return;
    if ('close' in button.dataset) dialog.close();
    else if ('signin' in button.dataset) await actions.signIn();
    else if ('signout' in button.dataset) {
      await actions.signOut();
      dialog.close();
    } else if ('delete' in button.dataset) {
      // drugie kliknięcie potwierdza
      if (!('sure' in button.dataset)) {
        button.dataset.sure = '';
        button.textContent = 'Usunąć na zawsze? Kliknij jeszcze raz';
        return;
      }
      const error = await actions.deleteAccount();
      if (error) say(error);
      else dialog.close();
    }
  });

  return {
    open(account: Account | null) {
      drop();
      dialog.innerHTML = accountHtml(account);
      dialog.showModal();
      const canvas = dialog.querySelector('canvas');
      if (!canvas) return;
      preview = createPreview(canvas);
      paint();
    },
  };
}
