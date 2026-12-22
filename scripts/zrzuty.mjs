// Zrzuty i pomiar rysowania klatki w prawdziwej przeglądarce (wymaga `npm run dev`).
// node scripts/zrzuty.mjs <katalog> [jakość: low|medium|high|auto]
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const out = process.argv[2] ?? 'screenshoty/teraz';
const quality = process.argv[3] ?? 'high';
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors = [];
page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));
await page.addInitScript((q) => localStorage.setItem('zuzel.quality', q), quality);

const report = {};
const shot = async (name) => {
  await page.screenshot({ path: `${out}/${name}.png` });
};
/** Czas rysowania jednej klatki razem z pracą karty (readPixels czeka, aż skończy). */
const bench = (players) =>
  page.evaluate((players) => {
    const { renderer, redraw } = window.grafika;
    const gl = renderer.getContext();
    const px = new Uint8Array(4);
    const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    for (let i = 0; i < 10; i++) redraw(players);
    sync();
    const n = 120;
    const t = performance.now();
    for (let i = 0; i < n; i++) redraw(players);
    sync();
    const ms = (performance.now() - t) / n;
    renderer.info.autoReset = false;
    renderer.info.reset();
    redraw(players);
    const { calls, triangles } = renderer.info.render;
    renderer.info.autoReset = true;
    return { ms: +ms.toFixed(2), calls, triangles };
  }, players);

const pin = (at, to) => page.evaluate(([a, t]) => window.grafika.pin(a, t), [at, to]);
const text = (s) => page.evaluate((s) => document.querySelector(s)?.innerText.trim(), s);

async function race(mode, track) {
  await page.goto('http://localhost:5173', { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.grafika).catch(() => { throw new Error('Gra nie wstała: ' + errors.join(' | ')); });
  if (mode === 'duo') await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowUp'); // zapamiętany tor nie ma znaczenia
  for (let i = 0; i < track; i++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1200);
}
async function go(duo) {
  for (let i = 0; i < 150 && (await text('#hud .msg')) !== 'Spacja!'; i++) await page.waitForTimeout(50);
  await page.waitForTimeout(80);
  await page.keyboard.press('Space');
  if (duo) await page.keyboard.press('KeyW');
}

await race('solo', 0);
await shot('1-start');
report.start = await bench(1);
await go(false);
await page.waitForTimeout(2300);
await page.keyboard.down('ArrowLeft');
await page.waitForTimeout(900);
await shot('2-luk');
await page.keyboard.up('ArrowLeft');
report.luk = await bench(1);

// widoki z przypiętej kamery: maszyna startowa, murawa, trybuny
await race('solo', 0);
await pin([9, 3, 40], [-1, 1.5, 32]);
await page.waitForTimeout(600);
await shot('3-tasma');
await pin([20, 7, 0], [-25, 0, 8]);
await page.waitForTimeout(400);
await shot('4-murawa');
await pin([-10, 9, -5], [30, 3, 55]);
await page.waitForTimeout(400);
await shot('5-trybuny');
// pojazdy z bliska
await race('solo', 0);
const spot = await page.evaluate(() => {
  const found = {};
  window.grafika.scene.updateMatrixWorld(true);
  window.grafika.scene.traverse((o) => o.name && ['traktor', 'karetka'].includes(o.name) && (found[o.name] = o.position.toArray()));
  return found;
});
for (const [name, [x, , z]] of Object.entries(spot)) {
  await pin([x + 6, 3.2, z + 6.5], [x - 0.3, 1.2, z]);
  await page.waitForTimeout(400);
  await shot(`8-${name}`);
}
await pin(null);

await race('duo', 0);
await go(true);
await page.waitForTimeout(2500);
await shot('6-we-dwoch');
report.weDwoch = await bench(2);

for (const [i, name] of [[1, 'torun'], [2, 'rybnik'], [3, 'leszno'], [4, 'wroclaw']]) {
  await race('solo', i);
  await go(false);
  await page.waitForTimeout(2000);
  await shot(`7-${name}`);
  report[name] = await bench(1);
}
report.errors = [...new Set(errors)].slice(0, 10);
report.gpu = await page.evaluate(() => {
  const gl = window.grafika.renderer.getContext();
  const e = gl.getExtension('WEBGL_debug_renderer_info');
  return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?';
});
await writeFile(`${out}/pomiar.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 1));
await browser.close();
