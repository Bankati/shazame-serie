import { describe, expect, it, vi } from "vitest";

import { type AuthUserFacts, confirmIdentity, type IdentityDeps, isRecentSignIn, RECENT_SIGN_IN_MS, toAuthUserFacts } from "./identity-check";

const ID = "8b1f3c1e-0000-4000-8000-000000000001";
const NOW = new Date("2026-12-02T10:00:00Z");
const OLD = new Date(NOW.getTime() - RECENT_SIGN_IN_MS - 1);
const RECENT = new Date(NOW.getTime() - 60_000);

function deps(user: Partial<AuthUserFacts> | null, verify: IdentityDeps["verifyPassword"] = vi.fn(async () => ({ ok: true as const, userId: ID }))): IdentityDeps {
  return {
    currentUser: async () => (user ? { id: ID, email: "a@example.com", lastSignInAt: OLD, hasPassword: true, ...user } : null),
    verifyPassword: verify,
    now: () => NOW,
  };
}

describe("confirmIdentity", () => {
  it("accepte une connexion de moins de 10 minutes sans mot de passe", async () => {
    expect(await confirmIdentity(ID, null, deps({ lastSignInAt: RECENT }))).toEqual({ ok: true });
    expect(await confirmIdentity(ID, null, deps({ lastSignInAt: RECENT, hasPassword: false }))).toEqual({ ok: true });
  });

  it("demande le mot de passe, ou Google pour un compte sans mot de passe, si la connexion est ancienne", async () => {
    expect(await confirmIdentity(ID, null, deps({}))).toEqual({ ok: false, reason: "reauth_required", method: "password" });
    expect(await confirmIdentity(ID, null, deps({ hasPassword: false }))).toEqual({ ok: false, reason: "reauth_required", method: "google" });
  });

  it("vérifie le mot de passe du compte de la session", async () => {
    const verify = vi.fn(async () => ({ ok: true as const, userId: ID }));
    expect(await confirmIdentity(ID, "secret-123", deps({}, verify))).toEqual({ ok: true });
    expect(verify).toHaveBeenCalledWith("a@example.com", "secret-123");
  });

  it("refuse un mauvais mot de passe, et un mot de passe qui ouvre un autre compte", async () => {
    expect(await confirmIdentity(ID, "faux", deps({}, async () => ({ ok: false, reason: "invalid" })))).toEqual({ ok: false, reason: "wrong_password" });
    expect(await confirmIdentity(ID, "x", deps({}, async () => ({ ok: true, userId: "autre" })))).toEqual({ ok: false, reason: "wrong_password" });
  });

  it("refuse si l'utilisateur Auth n'est pas celui de la session", async () => {
    expect(await confirmIdentity(ID, null, deps({ id: "autre", lastSignInAt: RECENT }))).toEqual({ ok: false, reason: "unavailable" });
    expect(await confirmIdentity(ID, null, deps(null))).toEqual({ ok: false, reason: "unavailable" });
  });

  it("un compte Google qui envoie un mot de passe est renvoyé vers Google", async () => {
    expect(await confirmIdentity(ID, "x", deps({ hasPassword: false }))).toEqual({ ok: false, reason: "reauth_required", method: "google" });
  });
});

describe("isRecentSignIn et toAuthUserFacts", () => {
  it("une date future ou absente n'est pas une connexion récente", () => {
    expect(isRecentSignIn({ lastSignInAt: null }, NOW)).toBe(false);
    expect(isRecentSignIn({ lastSignInAt: new Date(NOW.getTime() + 60_000) }, NOW)).toBe(false);
  });

  it("déduit le mot de passe des identités", () => {
    expect(toAuthUserFacts({ id: ID, identities: [{ provider: "google" }] }).hasPassword).toBe(false);
    expect(toAuthUserFacts({ id: ID, identities: [{ provider: "google" }, { provider: "email" }], last_sign_in_at: "2026-12-02T09:59:00Z" })).toMatchObject({
      hasPassword: true,
      lastSignInAt: new Date("2026-12-02T09:59:00Z"),
    });
    expect(toAuthUserFacts({ id: ID, last_sign_in_at: "pas une date" }).lastSignInAt).toBeNull();
  });
});
