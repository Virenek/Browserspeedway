/** Lokalny przekaźnik do testów. Osobno i bez typów, bo wrangler wciąga typy Node do całego projektu. */
import { unstable_startWorker } from 'wrangler';

/** RELAY_URL=wss://online.speedwaygame.pl sprawdza zamiast tego wdrożony przekaźnik. */
export async function startRelay() {
  if (process.env.RELAY_URL) return { url: process.env.RELAY_URL, stop: async () => {} };
  const worker = await unstable_startWorker({
    config: 'relay/wrangler.jsonc',
    dev: { server: { port: 0 }, inspector: false, persist: false, logLevel: 'error', watch: false },
  });
  await worker.ready;
  return { url: (await worker.url).origin.replace('http', 'ws'), stop: () => worker.dispose() };
}
