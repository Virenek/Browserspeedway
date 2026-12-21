/** Ekran Profil. Natywny <dialog> na cały ekran: Esc i fokus działają same. */
import type { Account } from '../account/account';
import { DEFAULT_SUIT, NICK, PATTERNS, type Profile } from '../account/profile';
import type { Suit } from './riders';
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

const SHIRT = 'M70 20 L100 8 Q120 28 140 8 L170 20 L230 70 L200 116 L178 100 L178 250 L62 250 L62 100 L40 116 L10 70 Z';
const PAINT: Record<Suit['pattern'], string> = {
  chevron: 'M62 90 L120 136 L178 90 L178 124 L120 170 L62 124 Z',
  sleeves: 'M10 70 L70 20 L62 100 L40 116 Z M230 70 L170 20 L178 100 L200 116 Z',
  halves: 'M120 0 H240 V260 H120 Z',
  stripes: 'M80 0 H104 V260 H80 Z M136 0 H160 V260 H136 Z',
};

/** Poglądowy rysunek kevlaru; w grze wzór maluje render/livery.ts. */
const previewHtml = (nick: string, suit: Suit) => `<svg width="240" height="260" viewBox="0 0 240 260" role="img" aria-label="Podgląd kevlaru">
    <clipPath id="shirt"><path d="${SHIRT}"/></clipPath>
    <path d="${SHIRT}" fill="${escape(suit.main)}"/>
    <path d="${PAINT[suit.pattern] ?? ''}" fill="${escape(suit.accent)}" clip-path="url(#shirt)"/>
    <text x="120" y="222" text-anchor="middle" font-family="Anton,Impact,sans-serif" font-size="56" fill="#fff" stroke="#141210" stroke-width="3" paint-order="stroke">${Number(suit.number) || ''}</text>
  </svg><span>${escape(nick)}</span>`;

const screen = (body: string) => `<form>
  <button type="button" class="back" data-close>‹ Wstecz (Esc)</button>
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
      <div class="preview">${previewHtml(nick, suit)}</div>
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

  dialog.addEventListener('input', () => {
    const preview = dialog.querySelector('.preview');
    if (!preview) return;
    const data = new FormData(dialog.querySelector('form')!);
    const text = (name: string) => String(data.get(name));
    preview.innerHTML = previewHtml(text('nick'), {
      main: text('main'),
      accent: text('accent'),
      pattern: text('pattern') as Suit['pattern'],
      number: Number(text('number')),
    });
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
      dialog.innerHTML = accountHtml(account);
      dialog.showModal();
    },
  };
}
