/** Medal, puchary i gwiazdka Premium jako rysunki SVG. Ozdoby obok podpisu, więc ukryte dla czytników. */
const DARK = '#141210';

export const medalSvg = (h: number) =>
  `<svg aria-hidden="true" width="${h * 0.75}" height="${h}" viewBox="0 0 48 64"><path d="M8 0h12l8 24H16z" fill="#b91f1f"/><path d="M40 0H28l-8 24h12z" fill="#f3f1ea"/><circle cx="24" cy="42" r="20" fill="#f7d000"/><circle cx="24" cy="42" r="15.5" fill="none" stroke="${DARK}" stroke-width="2"/><text x="24" y="50" text-anchor="middle" font-family="Anton, Impact, sans-serif" font-size="22" fill="${DARK}">1</text></svg>`;

/** Złoty z gwiazdą albo srebrny Puchar Par w barwach dwóch kasków. */
export const cupSvg = (pairs: boolean, h: number) => {
  const color = pairs ? '#c9ced6' : '#f7d000';
  const mark = pairs
    ? '<path d="M13.2 13H29v9H13.2z" fill="#b91f1f"/><path d="M29 13h15.8v9H29z" fill="#1d55bd"/>'
    : `<path d="M29 9l3 6.4 7 .9-5.1 4.8 1.3 7L29 24.7l-6.2 3.4 1.3-7-5.1-4.8 7-.9z" fill="${DARK}"/>`;
  return `<svg aria-hidden="true" width="${h * 0.9}" height="${h}" viewBox="0 0 58 64"><path d="M14 9H5v7c0 9 6 14 13 15M44 9h9v7c0 9-6 14-13 15" fill="none" stroke="${color}" stroke-width="4.5"/><path d="M13 3h32v17c0 12-6 19-16 19S13 32 13 20z" fill="${color}"/>${mark}<path d="M26 38h6v10h-6zM19 47h20v5H19z" fill="${color}"/><path d="M14 52h30v10H14z" fill="#f3f1ea"/></svg>`;
};

export const starSvg = (h: number) =>
  `<svg aria-hidden="true" width="${h}" height="${h}" viewBox="0 0 16 16"><path d="M8 .8l2.2 4.6 5 .7-3.6 3.5.9 5L8 12.2l-4.5 2.4.9-5L.8 6.1l5-.7z" fill="#f7d000"/></svg>`;
