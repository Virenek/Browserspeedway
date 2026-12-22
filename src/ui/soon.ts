/** Zapowiedzi funkcji: tylko informacja, nic do kliknięcia (Etap 5 doda blokady). */
export const SOON = {
  ranking: { title: 'Ranking i rekordy torów', desc: 'Twój czas na tle innych graczy.' },
  ghost: { title: 'Duch rekordzisty i znajomych', desc: 'Ściganie z zapisem najlepszego przejazdu.' },
  onlineCup: { title: 'Turniej indywidualny', desc: '16 zawodników, 20 biegów i finał, ze znajomymi.' },
  livery: { title: 'Dodatkowe malowania', desc: 'Więcej wzorów kevlaru i motocykla.' },
};

export const soonHtml = (...keys: (keyof typeof SOON)[]) =>
  `<ul class="soon" aria-label="Wkrótce">${keys
    .map((key) => `<li><b>${SOON[key].title}</b><em>Wkrótce</em><span>${SOON[key].desc}</span></li>`)
    .join('')}</ul>`;
