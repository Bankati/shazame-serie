import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, type Page, test } from "@playwright/test";
import type axe from "axe-core";

// Garde-fous d'accessibilité (U31) : règles WCAG A et AA d'axe-core dans les deux thèmes, aucun débordement à
// 320 px (WCAG 1.4.10) ni 360 px, parcours au clavier. axe ne voit qu'une partie des critères : le lecteur d'écran se teste à la main.
const AXE_SOURCE = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const POSTER = readFileSync(path.join(__dirname, "fixtures", "poster.jpg"));
const RESET_AT = "2026-12-30T23:00:00.000Z";
const PAGES = ["/", "/identifier", "/titre/film/9001-orbite-silencieuse", "/tarifs", "/calendrier", "/connexion", "/inscription", "/conditions"];
const WIDTHS = [320, 360];
const RULES = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

test.use({ bypassCSP: true });

async function prepare(page: Page) {
  await page.route(/posthog/, (route) => route.abort());
  await page.route("https://image.tmdb.org/**", (route) => route.fulfill({ body: POSTER, contentType: "image/jpeg" }));
  await page.route("**/api/quota", (route) =>
    route.fulfill({ json: { ok: true, data: { limit: 3, remaining: 3, resetAt: RESET_AT } } }),
  );
}

async function violations(page: Page) {
  // Toute la page est parcourue : les sections révélées au défilement doivent être visibles pour être contrôlées.
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 600) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  });
  await page.evaluate(AXE_SOURCE);
  return page.evaluate(async (rules) => {
    const { axe: runner } = window as unknown as { axe: typeof axe };
    const result = await runner.run(document, { runOnly: rules });
    return result.violations.map(({ id, nodes }) => `${id} : ${nodes.map((node) => node.target.join(" ")).join(", ")}`);
  }, RULES);
}

for (const theme of ["light", "dark"]) {
  test(`aucune violation axe ni débordement, thème ${theme}`, async ({ page }) => {
    test.setTimeout(90_000);
    await prepare(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript((value) => localStorage.setItem("theme", value), theme);
    for (const url of PAGES) {
      await page.goto(url);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.locator("html")).toHaveClass(new RegExp(theme));
      expect.soft(await violations(page), url).toEqual([]);
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 800 });
        expect.soft(await page.evaluate(() => document.documentElement.scrollWidth), `${url} à ${width} px`).toBeLessThanOrEqual(width);
      }
    }
  });
}

test("clavier : lien d'évitement, puis description, résultat et retour sans souris", async ({ page }) => {
  await prepare(page);
  await page.route("**/api/identify/description", (route) =>
    route.fulfill({
      json: {
        ok: true,
        data: {
          decision: "show",
          source: "ai",
          main: { tmdbId: 137, mediaType: "movie", title: "Un jour sans fin", year: 1993, posterPath: "/g.jpg", confidence: 92 },
          alternatives: [],
          quota: { limit: 3, remaining: 2, resetAt: RESET_AT },
        },
      },
    }),
  );
  await page.goto("/identifier?mode=description");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Aller au contenu" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#contenu$/);

  const field = page.getByLabel("Décrire le film ou la série");
  await field.focus();
  await page.keyboard.type("Un homme revit sans cesse la même journée");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Identifier", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");

  // La fenêtre du résultat prend le focus et le garde ; Échap la ferme.
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Un jour sans fin" })).toBeVisible({ timeout: 30_000 });
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("accueil : les animations se mettent en pause et repartent au clavier (WCAG 2.2.2)", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  const pause = page.getByRole("button", { name: "Mettre les animations en pause" }).first();
  await pause.scrollIntoViewIfNeeded();
  const phone = page.locator(".demo-phone").first();
  const frame = () => phone.evaluate((element) => [...element.querySelectorAll<HTMLElement>("*")].map((node) => node.style.cssText).join("|"));
  // La démonstration tourne (GSAP, chargé après l'affichage)…
  const first = await frame();
  await expect.poll(frame, { timeout: 15_000 }).not.toBe(first);
  // … s'arrête…
  await pause.focus();
  await page.keyboard.press("Enter");
  const play = page.getByRole("button", { name: "Relancer les animations" }).first();
  await expect(play).toBeFocused();
  const stopped = await frame();
  await page.waitForTimeout(3_000);
  expect(await frame()).toBe(stopped);
  // … et repart.
  await page.keyboard.press("Enter");
  await expect.poll(frame, { timeout: 15_000 }).not.toBe(stopped);
});
