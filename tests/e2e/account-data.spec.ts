import { readFile } from "node:fs/promises";

import { expect, test } from "@playwright/test";

// Critère de fin de U24 : inscription → export (fichier JSON téléchargé) → suppression → page de fin, et
// la connexion est ensuite refusée. Contre Supabase local, emails lus dans Mailpit (projet « compte »).
const MAILPIT_URL = process.env.MAILPIT_URL;

test.skip(!MAILPIT_URL, "Supabase local et Mailpit requis (MAILPIT_URL)");

const PASSWORD = "motdepasse-e2e";
const SERVER = { timeout: 30_000 };

type MailpitSearch = { messages: { ID: string; Subject: string }[] };

async function confirmationLink(to: string): Promise<string> {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const search = (await (await fetch(`${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`)).json()) as MailpitSearch;
    const message = search.messages.find((candidate) => candidate.Subject.includes("Confirmez votre adresse"));
    if (message) {
      const { HTML } = (await (await fetch(`${MAILPIT_URL}/api/v1/message/${message.ID}`)).json()) as { HTML: string };
      const href = HTML.match(/href="([^"]+token_hash=[^"]+)"/)?.[1];
      if (href) return href.replaceAll("&amp;", "&");
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("Aucun email de confirmation reçu");
}

test.beforeEach(async ({ page }) => {
  await page.route(/posthog/, (route) => route.abort());
});

test("export de mes données puis suppression définitive du compte", async ({ page }) => {
  test.setTimeout(150_000);
  const email = `e2e-data-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;

  await page.goto("/inscription");
  await page.getByLabel("Adresse email").fill(email);
  await page.getByLabel("Mot de passe", { exact: true }).fill(PASSWORD);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  await expect(page.getByRole("status")).toContainText("Vérifiez votre boîte mail", SERVER);
  await page.goto(await confirmationLink(email));
  await expect(page).toHaveURL(/\/bienvenue$/, SERVER);

  // Export : mauvais mot de passe refusé, puis fichier téléchargé.
  await page.goto("/compte");
  const data = page.getByRole("region", { name: "Vos données" });
  await data.getByRole("button", { name: "Exporter mes données" }).click();
  await data.getByLabel("Mot de passe", { exact: true }).fill("pas-le-bon");
  await data.getByRole("button", { name: "Télécharger le fichier" }).click();
  await expect(data.getByRole("alert")).toContainText("Mot de passe incorrect", SERVER);

  await data.getByLabel("Mot de passe", { exact: true }).fill(PASSWORD);
  const [download] = await Promise.all([
    page.waitForEvent("download", SERVER),
    data.getByRole("button", { name: "Télécharger le fichier" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^mes-donnees-\d{4}-\d{2}-\d{2}\.json$/);
  const exported = JSON.parse(await readFile(await download.path(), "utf8")) as {
    account: { email: string };
    consents: { kind: string }[];
    watchlist: unknown[];
  };
  expect(exported.account.email).toBe(email);
  expect(exported.consents.map((consent) => consent.kind).sort()).toEqual(["privacy", "terms"]);
  expect(exported.watchlist).toEqual([]);
  await expect(data.getByRole("status")).toContainText("Votre fichier a été téléchargé");

  // Suppression : la case est obligatoire.
  await data.getByRole("button", { name: "Supprimer mon compte" }).click();
  await data.getByLabel("Mot de passe", { exact: true }).fill(PASSWORD);
  await data.getByRole("button", { name: "Supprimer définitivement" }).click();
  await expect(data.getByRole("alert")).toContainText("Cochez la case");
  await data.getByRole("checkbox").check();
  await data.getByRole("button", { name: "Supprimer définitivement" }).click();
  await expect(page).toHaveURL(/\/compte-supprime$/, SERVER);
  await expect(page.getByRole("heading", { name: "Votre compte est supprimé" })).toBeVisible();

  // Plus de session, et le compte n'existe plus.
  await page.goto("/compte");
  await expect(page).toHaveURL(/\/connexion/, SERVER);
  await page.goto("/connexion");
  await page.getByLabel("Adresse email").fill(email);
  await page.getByLabel("Mot de passe", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Se connecter", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Adresse email ou mot de passe incorrect", SERVER);
});
