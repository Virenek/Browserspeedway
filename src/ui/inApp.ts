/**
 * Przeglądarka wbudowana w Facebooka, Messengera albo Instagrama. Ekran zwykle zostaje w niej w pionie, więc gracza
 * trzeba wyprowadzić do Chrome'a albo Safari. Zwraca róg (zawsze prawy), w którym jest menu z trzema kropkami;
 * null to zwykła przeglądarka.
 */
export function inAppMenu(agent: string): 'top' | 'bottom' | null {
  if (!/FBAN|FBAV|FB_IAB|Instagram/.test(agent)) return null;
  return /Messenger(Lite)?ForiOS/.test(agent) ? 'bottom' : 'top';
}
