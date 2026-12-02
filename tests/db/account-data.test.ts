import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { deleteAccount, supabaseDeleteAuthUser, supabaseUserFileStore } from "@/server/account/account-deletion";
import { buildAccountExport } from "@/server/account/data-export";
import { ensureAccount } from "@/server/auth/profile";
import { applyBillingEvent, loadSubscription } from "@/server/billing/subscriptions";
import { getDb } from "@/server/db/client";

import { adminSql, secretClient } from "./helpers";

// Critère de fin de U24 côté base : l'export ne contient que les données du compte ; après la suppression,
// plus aucune ligne ni aucun fichier du compte, le signalement reste anonymisé, et le webhook envoyé ensuite
// par le prestataire est ignoré.
const sql = adminSql();
const db = getDb();
const admin = secretClient();
const PREFIX = `test-account-data-${Date.now()}`;
const users: string[] = [];
let alice = "";
let bruno = "";

async function createAccount(label: string): Promise<string> {
  const { data, error } = await admin.auth.admin.createUser({
    email: `${PREFIX}-${label}@example.com`,
    password: "motdepasse-test",
    email_confirm: true,
  });
  if (error || !data.user) throw error ?? new Error("utilisateur non créé");
  await ensureAccount(db, { userId: data.user.id, displayName: label });
  users.push(data.user.id);
  return data.user.id;
}

async function seed(userId: string, tmdbId: number): Promise<string> {
  const [identification] = await sql<{ id: string }[]>`
    insert into public.identifications (user_id, fingerprint, tmdb_id, media_type, confidence, counted, source, outcome)
    values (${userId}, ${`${PREFIX}-${userId}`}, ${tmdbId}, 'movie', 91, true, 'ai', 'shown')
    returning id`;
  await sql`insert into public.watchlist_items (user_id, tmdb_id, media_type) values (${userId}, ${tmdbId}, 'movie')`;
  await sql`
    insert into public.reports (identification_id, user_id, proposed_tmdb_id, proposed_media_type)
    values (${identification!.id}, ${userId}, ${tmdbId + 1}, 'movie')`;
  return identification!.id;
}

const countOf = async (table: string, userId: string) =>
  Number((await sql.unsafe(`select count(*)::int as n from public.${table} where user_id = $1`, [userId]))[0]?.n);

beforeAll(async () => {
  alice = await createAccount("alice");
  bruno = await createAccount("bruno");
  await seed(alice, 101);
  await seed(bruno, 202);
  await sql`
    insert into public.subscriptions (user_id, provider, provider_customer_id, provider_subscription_id, plan, status, current_period_end)
    values (${alice}, 'stripe', ${`${PREFIX}-cus`}, ${`${PREFIX}-sub`}, 'monthly', 'active', now() + interval '20 days')`;
  const { error } = await admin.storage.from("avatars").upload(`${alice}/photo.webp`, Buffer.from("RIFF0000WEBP"), { contentType: "image/webp" });
  if (error) throw error;
});

afterAll(async () => {
  await sql`delete from public.reports where proposed_tmdb_id in (102, 203) and user_id is null`;
  await sql`delete from public.billing_events where provider_event_id like ${`${PREFIX}%`}`;
  for (const id of users) await admin.auth.admin.deleteUser(id);
  await sql.end();
});

describe("export", () => {
  it("ne contient que les données du compte demandé", async () => {
    const data = await buildAccountExport(db, { id: alice, email: "alice@example.com" }, new Date("2026-12-02T10:00:00Z"));
    expect(data?.account).toMatchObject({ id: alice, email: "alice@example.com", displayName: "alice", hasAvatar: false });
    expect(data?.watchlist).toEqual([expect.objectContaining({ tmdbId: 101, type: "movie" })]);
    expect(data?.identifications).toEqual([
      expect.objectContaining({ title: { tmdbId: 101, type: "movie" }, confidence: 91, counted: true, fromCache: false, mode: "clip" }),
    ]);
    expect(data?.reports).toEqual([expect.objectContaining({ proposedTitle: { tmdbId: 102, type: "movie" }, imagesKept: 0 })]);
    expect(data?.subscription).toMatchObject({ plan: "monthly", status: "active" });
    expect(data?.consents.map((consent) => consent.kind).sort()).toEqual(["privacy", "terms"]);
    expect(JSON.stringify(data)).not.toContain(bruno);
    expect(JSON.stringify(data)).not.toContain(`${PREFIX}-cus`);
  });

  it("profil absent : null", async () => {
    expect(await buildAccountExport(db, { id: "00000000-0000-4000-8000-00000000dead", email: null })).toBeNull();
  });
});

describe("suppression", () => {
  it("résilie l'abonnement, efface fichiers et données, garde le signalement anonymisé", async () => {
    const cancelled: string[] = [];
    const result = await deleteAccount(alice, {
      loadSubscription: (id) => loadSubscription(db, id),
      cancelSubscription: async (id) => {
        cancelled.push(id);
      },
      files: supabaseUserFileStore(admin),
      deleteAuthUser: supabaseDeleteAuthUser(admin),
    });
    expect(result).toEqual({ ok: true });
    expect(cancelled).toEqual([`${PREFIX}-sub`]);

    for (const table of ["consents", "identifications", "watchlist_items", "subscriptions", "data_exports", "reports"]) {
      expect(await countOf(table, alice), table).toBe(0);
    }
    expect((await sql`select 1 from public.profiles where id = ${alice}`).length).toBe(0);
    expect((await sql`select 1 from auth.users where id = ${alice}`).length).toBe(0);
    const { data: files } = await admin.storage.from("avatars").list(alice);
    expect(files ?? []).toEqual([]);

    const kept = await sql`select user_id, identification_id from public.reports where proposed_tmdb_id = 102`;
    expect(kept).toEqual([{ user_id: null, identification_id: null }]);

    // L'autre compte est intact.
    expect(await countOf("watchlist_items", bruno)).toBe(1);
    expect(await countOf("identifications", bruno)).toBe(1);
  });

  it("le webhook envoyé après la suppression est noté et ignoré", async () => {
    const outcome = await applyBillingEvent(
      db,
      { id: `${PREFIX}-evt-deleted`, type: "customer.subscription.deleted", subscriptionId: `${PREFIX}-sub` },
      {
        providerSubscriptionId: `${PREFIX}-sub`,
        providerCustomerId: `${PREFIX}-cus`,
        userId: alice,
        plan: "monthly",
        status: "canceled",
        currentPeriodEnd: new Date(),
        cancelAtPeriodEnd: false,
      },
      "stripe",
    );
    expect(outcome).toBe("ignored");
    expect(await countOf("subscriptions", alice)).toBe(0);
    expect((await sql`select 1 from public.billing_events where provider_event_id = ${`${PREFIX}-evt-deleted`}`).length).toBe(1);
  });

  it("rejouer la suppression d'un utilisateur Auth déjà supprimé ne lève pas d'erreur", async () => {
    await expect(supabaseDeleteAuthUser(admin)(alice)).resolves.toBeUndefined();
  });
});
