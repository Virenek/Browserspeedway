// Zapisuje wzorcowe przejazdy do tests/golden.json.
import fs from 'node:fs';
import { createServer } from 'vite';

const OUT = new URL('../tests/golden.json', import.meta.url);
const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
try {
  const { makeGolden } = await server.ssrLoadModule('/tests/golden.ts');
  const next = makeGolden();
  const old = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : null;
  const hashes = (g) => g.runs.map((r) => r.hash + r.record.config).join();
  if (old && old.sim === next.sim && hashes(old) !== hashes(next)) {
    throw new Error('Wyniki się zmieniły, a SIM_VERSION nie. Podbij wersję w src/sim/version.ts.');
  }
  fs.writeFileSync(OUT, JSON.stringify(next) + '\n');
  console.log(`zapisane: ${next.runs.length} przejazdów, wersja ${next.sim}`);
} finally {
  await server.close();
}
