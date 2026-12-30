import { gzipSync } from "node:zlib";

import { expect, test } from "@playwright/test";

// Budget du cahier des charges (17) : moins de 300 Ko de JavaScript compressé au premier chargement. Compté sur
// les scripts présents dans le HTML ; PostHog et GSAP, chargés après l'affichage, n'en font pas partie (U31).
const BUDGET_KB = 300;
const PAGES = ["/", "/identifier", "/titre/film/9001-orbite-silencieuse", "/tarifs", "/calendrier", "/connexion", "/ma-liste"];

for (const url of PAGES) {
  test(`budget JavaScript : ${url}`, async ({ request }) => {
    const html = await (await request.get(url)).text();
    const scripts = [...html.matchAll(/<script\b[^>]*>/g)]
      .map(([tag]) => tag)
      .filter((tag) => !/nomodule/i.test(tag))
      .map((tag) => /src="([^"]+\.js[^"]*)"/.exec(tag)?.[1])
      .filter((src): src is string => Boolean(src));
    expect(scripts.length).toBeGreaterThan(0);
    const sizes = await Promise.all([...new Set(scripts)].map(async (src) => gzipSync(await (await request.get(src)).body()).length));
    const total = Math.round(sizes.reduce((sum, size) => sum + size, 0) / 1024);
    expect(total, `${total} Ko pour ${url}`).toBeLessThan(BUDGET_KB);
  });
}
