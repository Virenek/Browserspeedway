/** Okno konta. Natywny <dialog>: Esc i fokus działają same. */
import type { Account } from '../account/account';
import { DEFAULT_SUIT, NICK, PATTERNS, type Profile } from '../account/profile';
import './account.css';
import { escape } from './escape';

interface Actions {
  signOut(): Promise<void>;
  saveProfile(p: Profile): Promise<string | null>;
  deleteAccount(): Promise<string | null>;
}

const COUNTRIES = ['PL', 'AT', 'AU', 'CA', 'CH', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GB', 'HR', 'HU', 'IE', 'IT', 'LT', 'LV', 'NL', 'NO', 'NZ', 'RO', 'RU', 'SE', 'SI', 'SK', 'UA', 'US'];

export function accountHtml(a: Account) {
  const suit = a.profile?.suit ?? DEFAULT_SUIT;
  const names = new Intl.DisplayNames(['pl'], { type: 'region' });
  const countries = COUNTRIES.map(
    (c) => `<option value="${c}"${c === (a.profile ? a.profile.country : 'PL') ? ' selected' : ''}>${names.of(c)}</option>`,
  ).join('');
  const patterns = PATTERNS.map(
    ([value, label]) => `<option value="${value}"${value === suit.pattern ? ' selected' : ''}>${label}</option>`,
  ).join('');
  const premium = a.premiumUntil ? `do ${new Date(a.premiumUntil).toLocaleDateString('pl')}` : 'brak';
  return `<form>
    <h2>Konto</h2>
    <p>${escape(a.email)} · Premium: ${premium}</p>
    <label>Nick <input name="nick" required minlength="3" maxlength="16" value="${escape(a.profile?.nick ?? '')}" autocomplete="off"></label>
    <label>Kraj <select name="country"><option value="">–</option>${countries}</select></label>
    <label>Kevlar <input type="color" name="main" value="${suit.main}"></label>
    <label>Dodatki <input type="color" name="accent" value="${suit.accent}"></label>
    <label>Wzór <select name="pattern">${patterns}</select></label>
    <label>Numer <input type="number" name="number" required min="1" max="99" value="${suit.number}"></label>
    <output></output>
    <div class="row">
      <button class="main">Zapisz</button>
      <button type="button" data-close>Zamknij</button>
    </div>
    <div class="row">
      <button type="button" data-signout>Wyloguj</button>
      <button type="button" data-delete>Usuń konto</button>
    </div>
  </form>`;
}

export function createAccountDialog(actions: Actions) {
  const dialog = document.createElement('dialog');
  dialog.className = 'account';
  document.body.append(dialog);
  // pisanie w polach nie może sterować grą
  dialog.addEventListener('keydown', (e) => e.stopPropagation());

  const say = (text: string) => (dialog.querySelector('output')!.textContent = text);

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
    open(account: Account) {
      dialog.innerHTML = accountHtml(account);
      dialog.showModal();
    },
  };
}
