// Odtwarza wzorcowe przejazdy w Chromium, Firefoksie i WebKicie. Wymaga: npx playwright install
import { chromium, firefox, webkit } from 'playwright';
import { createServer } from 'vite';

const server = await createServer({ server: { port: 5199 } });
await server.listen();
let failed = false;
try {
  for (const type of [chromium, firefox, webkit]) {
    const browser = await type.launch();
    try {
      const page = await browser.newPage();
      await page.goto(`${server.resolvedUrls.local[0]}tests/golden.html`);
      const problems = await page.evaluate(async () => {
        const { check } = await import('/tests/golden.ts');
        return check((await import('/tests/golden.json')).default);
      });
      console.log(`${type.name()} ${browser.version()}: ${problems.length ? problems.join('; ') : 'zgodne'}`);
      failed ||= problems.length > 0;
    } finally {
      await browser.close();
    }
  }
} finally {
  await server.close();
}
process.exit(failed ? 1 : 0);
