// Zdjęcia i czas klatki z biegu botów (tests/ujecia.ts); sam uruchamia Vite, więc nie potrzebuje `npm run dev`.
// node scripts/ujecia.mjs <katalog> [--tor 0,2] [--jakosc high,low] [--t 14] [--ujecia gra,blisko] [--rozmiar 1280x720]
//   [--bez-pylu] [--pomiar] [--korzen <inny folder z grą>]
// Otoczenie: zakret, trybuna, tablice, daleko, film. Zbliżenia: tyl, bok, lewy, przod, silnik, kask, cien; z dopiskiem _1, _2, _3 pokazują kolejnych zawodników (kask_2).
import { mkdir, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    tor: { type: 'string', default: '0' },
    jakosc: { type: 'string', default: 'high' },
    t: { type: 'string', default: '14' },
    ujecia: { type: 'string', default: 'gra,blisko,kolo,film,daleko,krawedz,banda,luk,prosta,start,gora' },
    rozmiar: { type: 'string', default: '1280x720' },
    'bez-pylu': { type: 'boolean', default: false },
    pomiar: { type: 'boolean', default: false },
    korzen: { type: 'string', default: fileURLToPath(new URL('../', import.meta.url)) },
  },
});
const out = positionals[0] ?? 'screenshoty/ujecia';
await mkdir(out, { recursive: true });
const server = await createServer({ root: o.korzen, logLevel: 'error', server: { port: 0, hmr: false, fs: { strict: false } } });
await server.listen();
const { port } = server.httpServer.address();
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const [width, height] = o.rozmiar.split('x').map(Number);
const report = {};
const runs = o.jakosc.split(',').flatMap((jakosc) => o.tor.split(',').map((tor) => ({ jakosc, tor })));

async function run({ jakosc, tor }) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => console.log('BŁĄD', String(e)));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !m.text().includes('404') && console.log('KONSOLA', m.text()));
  // te same „losowe” tekstury i drzewa w każdym przebiegu, żeby zdjęcia dało się porównać
  await page.addInitScript(() => {
    let s = 42;
    Math.random = () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  });
  await page.goto(`http://localhost:${port}/tests/ujecia.html?tor=${tor}&jakosc=${jakosc}`);
  await page.waitForFunction(() => window.ujecia);
  await page.evaluate(() => ujecia.goTo(0.05));
  await page.waitForTimeout(1500); // modele doczytują się w tle
  const label = `${jakosc}-${tor}`;
  const build = o.pomiar && (await page.evaluate(() => ujecia.build()));
  for (const t of o.t.split(',')) {
    await page.evaluate((t) => ujecia.goTo(t), +t);
    for (const name of o.ujecia.split(',').filter(Boolean)) {
      const url = await page.evaluate(([n, d]) => ujecia.shoot(n, d), [name, !o['bez-pylu']]);
      await writeFile(`${out}/${label}-${t}-${name}.jpg`, Buffer.from(url.split(',')[1], 'base64'));
    }
  }
  if (o.pomiar) report[label] = { build, solo: await page.evaluate(() => ujecia.bench(1)), duo: await page.evaluate(() => ujecia.bench(2)), nawierzchnia: await page.evaluate(() => ujecia.fill()) };
  await page.close();
}

try {
  // zdjęcia równolegle; pomiar pojedynczo, bo przebiegi zabierałyby sobie kartę
  if (o.pomiar) for (const r of runs) await run(r);
  else await Promise.all(Array.from({ length: 4 }, async () => { for (let r; (r = runs.shift()); ) await run(r); }));
  if (o.pomiar) {
    await writeFile(`${out}/pomiar.json`, JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report));
  }
} finally {
  await browser.close();
  await server.close();
}
process.exit(0);
