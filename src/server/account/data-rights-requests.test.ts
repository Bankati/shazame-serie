import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ACCOUNT_TEXT } from "@/content/fr/account";
import type { Account } from "@/server/auth/guards";
import { createMemoryLimiter } from "@/server/http/attempt-limiter";

import type { AccountExport } from "./data-export";
import { type DataRightsDeps, handleDelete, handleExport, PASSWORD_ATTEMPTS_PER_HOUR } from "./data-rights-requests";
import type { AuthUserFacts } from "./identity-check";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));

const ACCOUNT: Account = { id: "8b1f3c1e-0000-4000-8000-000000000001", email: "a@example.com", displayName: "Ana", role: "user", status: "active" };
const HEADERS = { origin: "https://site.example", host: "site.example", "content-type": "application/json" };
const NOW = new Date("2026-12-02T10:00:00Z");
const errors = ACCOUNT_TEXT.data.errors;

const EXPORT = { format: { version: 1, generatedAt: NOW.toISOString(), notes: [] }, account: { id: ACCOUNT.id } } as unknown as AccountExport;

function deps(overrides: Partial<DataRightsDeps> = {}, user: Partial<AuthUserFacts> = {}) {
  const verifyPassword = vi.fn(async (_email: string, password: string) =>
    password === "bon-mot-de-passe" ? { ok: true as const, userId: ACCOUNT.id } : { ok: false as const, reason: "invalid" as const },
  );
  const d = {
    account: async () => ACCOUNT,
    identity: {
      currentUser: async () => ({
        id: ACCOUNT.id,
        email: ACCOUNT.email,
        lastSignInAt: new Date("2026-11-01T00:00:00Z"),
        hasPassword: true,
        ...user,
      }),
      verifyPassword,
      now: () => NOW,
    },
    requestLimiter: () => createMemoryLimiter(1_000, 60_000),
    passwordLimiter: () => createMemoryLimiter(1_000, 60_000),
    buildExport: vi.fn(async () => EXPORT),
    deleteAccount: vi.fn(async () => ({ ok: true as const })),
    endSession: vi.fn(async () => {}),
    now: () => NOW,
    ...overrides,
  };
  return { d, verifyPassword };
}

function post(path: string, body: unknown, headers: Record<string, string> = HEADERS): Request {
  return new Request(`https://site.example${path}`, { method: "POST", headers, body: JSON.stringify(body) });
}
const exportRequest = (body: unknown = { password: "bon-mot-de-passe" }, headers?: Record<string, string>) =>
  post("/api/account/export", body, headers);
const deleteRequest = (body: unknown = { password: "bon-mot-de-passe", confirmation: "SUPPRIMER" }) => post("/api/account/delete", body);

beforeEach(() => {
  for (const method of ["error", "info", "log", "warn"] as const) vi.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("POST /api/account/export", () => {
  it("renvoie le fichier JSON du compte de la session en pièce jointe, jamais en cache", async () => {
    const { d } = deps();
    const response = await handleExport(exportRequest(), d);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="mes-donnees-2026-12-02.json"');
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual(EXPORT);
    expect(d.buildExport).toHaveBeenCalledWith({ id: ACCOUNT.id, email: ACCOUNT.email }, NOW);
  });

  it("refuse une autre origine, avant toute lecture", async () => {
    const { d } = deps();
    const response = await handleExport(exportRequest(undefined, { ...HEADERS, origin: "https://pirate.example" }), d);
    expect(response.status).toBe(403);
    expect(d.buildExport).not.toHaveBeenCalled();
  });

  it("demande le mot de passe si la connexion est ancienne", async () => {
    const { d } = deps();
    const response = await handleExport(exportRequest({}), d);
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      error: { code: "REAUTH_REQUIRED", message: errors.password_required, details: { method: "password" } },
    });
    expect(d.buildExport).not.toHaveBeenCalled();
  });

  it("demande Google pour un compte sans mot de passe", async () => {
    const { d } = deps({}, { hasPassword: false });
    const response = await handleExport(exportRequest({}), d);
    expect(await response.json()).toMatchObject({ error: { code: "REAUTH_REQUIRED", details: { method: "google" } } });
  });

  it("accepte une connexion récente sans mot de passe", async () => {
    const { d, verifyPassword } = deps({}, { lastSignInAt: new Date(NOW.getTime() - 60_000), hasPassword: false });
    expect((await handleExport(exportRequest({}), d)).status).toBe(200);
    expect(verifyPassword).not.toHaveBeenCalled();
  });

  it("refuse un mauvais mot de passe, puis limite les essais par compte", async () => {
    const limiter = createMemoryLimiter(PASSWORD_ATTEMPTS_PER_HOUR, 60 * 60 * 1000);
    const { d } = deps({ passwordLimiter: () => limiter });
    for (let attempt = 0; attempt < PASSWORD_ATTEMPTS_PER_HOUR; attempt++) {
      const response = await handleExport(exportRequest({ password: "faux" }), d);
      expect(await response.json()).toMatchObject({ error: { code: "VALIDATION_ERROR", message: errors.wrong_password } });
    }
    const blocked = await handleExport(exportRequest(), d);
    expect(blocked.status).toBe(429);
    expect(d.buildExport).not.toHaveBeenCalled();
  });

  it("visiteur : 401 ; compte suspendu : export permis", async () => {
    expect((await handleExport(exportRequest(), deps({ account: async () => null }).d)).status).toBe(401);
    const suspended = deps({ account: async () => ({ ...ACCOUNT, status: "suspended" as const }) }).d;
    expect((await handleExport(exportRequest(), suspended)).status).toBe(200);
  });

  it("base en panne : erreur sans détail", async () => {
    const { d } = deps({ buildExport: vi.fn(async () => Promise.reject(new Error("db"))) });
    const response = await handleExport(exportRequest(), d);
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ error: { message: errors.export_failed } });
  });
});

describe("POST /api/account/delete", () => {
  it("supprime le compte de la session, efface la session et renvoie la page de fin", async () => {
    const { d } = deps();
    const response = await handleDelete(deleteRequest(), d);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, data: { redirectTo: "/compte-supprime" } });
    expect(d.deleteAccount).toHaveBeenCalledWith(ACCOUNT.id);
    expect(d.endSession).toHaveBeenCalled();
  });

  it("exige la confirmation écrite SUPPRIMER", async () => {
    const { d } = deps();
    expect((await handleDelete(deleteRequest({ password: "bon-mot-de-passe" }), d)).status).toBe(400);
    expect((await handleDelete(deleteRequest({ password: "bon-mot-de-passe", confirmation: "oui" }), d)).status).toBe(400);
    expect(d.deleteAccount).not.toHaveBeenCalled();
  });

  it("mauvais mot de passe : rien n'est supprimé", async () => {
    const { d } = deps();
    expect((await handleDelete(deleteRequest({ password: "faux", confirmation: "SUPPRIMER" }), d)).status).toBe(400);
    expect(d.deleteAccount).not.toHaveBeenCalled();
    expect(d.endSession).not.toHaveBeenCalled();
  });

  it("résiliation en échec : message dédié, session conservée", async () => {
    const { d } = deps({ deleteAccount: vi.fn(async () => ({ ok: false as const, step: "billing" as const })) });
    const response = await handleDelete(deleteRequest(), d);
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ error: { message: errors.delete_billing, details: { step: "billing" } } });
    expect(d.endSession).not.toHaveBeenCalled();
  });
});
