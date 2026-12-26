/** Krótkie zapowiedzi przy trybach: tylko informacja, nic do kliknięcia. Całość opisuje soonPage.ts. */
export const SOON = {
  challenge: { title: 'Wyzwanie dnia', desc: 'Codziennie jeden tor, trzy próby i lista wszystkich graczy.' },
  ghosts: { title: 'Trening z duchami', desc: 'Obok jadą Twój rekord i rekordzista toru.' },
  onlineCup: { title: 'Turnieje dla 16 osób', desc: '20 biegów, baraż i finał. Wejdziesz z linku, bez konta.' },
  livery: { title: 'Malowanie motocykla', desc: 'Kolory motocykla i nowe wzory kevlaru, w Premium.' },
};

export const soonHtml = (...keys: (keyof typeof SOON)[]) =>
  `<ul class="soon" aria-label="Wkrótce">${keys
    .map((key) => `<li><b>${SOON[key].title}</b><em>Wkrótce</em><span>${SOON[key].desc}</span></li>`)
    .join('')}</ul>`;
