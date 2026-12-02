import "server-only";

import { createClient } from "@supabase/supabase-js";

import { createSupabaseServerClient } from "@/server/auth/supabase";
import { env } from "@/server/env";
import { log } from "@/server/log";

// Confirmation d'identité avant l'export et la suppression du compte (U24, code-standards.md : « session
// récente ou confirmation »). Accepté : une connexion de moins de 10 minutes (relue chez Supabase, jamais
// dans le jeton) ou le mot de passe du compte saisi à nouveau. Pas de confirmation par email avant U23.

export const RECENT_SIGN_IN_MS = 10 * 60 * 1000;

/** Utilisateur Auth tel que Supabase le renvoie (`auth.getUser()`), réduit à ce qui sert ici. */
export type AuthUserFacts = {
  id: string;
  email: string | null;
  lastSignInAt: Date | null;
  /** Le compte a une identité email + mot de passe (sinon : Google seulement). */
  hasPassword: boolean;
};

export type ConfirmMethod = "password" | "google";

export type IdentityDeps = {
  currentUser: () => Promise<AuthUserFacts | null>;
  /** Vérifie le mot de passe sans toucher aux cookies de la session ; renvoie l'identifiant du compte. */
  verifyPassword: (email: string, password: string) => Promise<{ ok: true; userId: string } | { ok: false; reason: "invalid" | "unavailable" }>;
  now?: () => Date;
};

export type IdentityResult =
  | { ok: true }
  | { ok: false; reason: "reauth_required"; method: ConfirmMethod }
  | { ok: false; reason: "wrong_password" | "unavailable" };

export function confirmMethodOf(user: Pick<AuthUserFacts, "hasPassword">): ConfirmMethod {
  return user.hasPassword ? "password" : "google";
}

export function isRecentSignIn(user: Pick<AuthUserFacts, "lastSignInAt">, now: Date): boolean {
  if (!user.lastSignInAt) return false;
  const age = now.getTime() - user.lastSignInAt.getTime();
  return age >= 0 && age <= RECENT_SIGN_IN_MS;
}

/**
 * Identité du compte `accountId` (issu de la session vérifiée) confirmée ? Le mot de passe, s'il est fourni,
 * doit ouvrir **ce** compte : un mot de passe valide d'un autre compte est refusé.
 */
export async function confirmIdentity(accountId: string, password: string | null, deps: IdentityDeps): Promise<IdentityResult> {
  const user = await deps.currentUser();
  if (!user || user.id !== accountId) {
    return { ok: false, reason: "unavailable" };
  }
  if (password) {
    if (!user.hasPassword || !user.email) {
      return { ok: false, reason: "reauth_required", method: "google" };
    }
    const checked = await deps.verifyPassword(user.email, password);
    if (!checked.ok) {
      return { ok: false, reason: checked.reason === "invalid" ? "wrong_password" : "unavailable" };
    }
    return checked.userId === accountId ? { ok: true } : { ok: false, reason: "wrong_password" };
  }
  if (isRecentSignIn(user, deps.now?.() ?? new Date())) {
    return { ok: true };
  }
  return { ok: false, reason: "reauth_required", method: confirmMethodOf(user) };
}

// --- Implémentation Supabase ---------------------------------------------------------------------------

type IdentityLike = { provider?: string };

export function toAuthUserFacts(user: {
  id: string;
  email?: string | null;
  last_sign_in_at?: string | null;
  identities?: IdentityLike[] | null;
}): AuthUserFacts {
  const lastSignIn = user.last_sign_in_at ? new Date(user.last_sign_in_at) : null;
  return {
    id: user.id,
    email: user.email ?? null,
    lastSignInAt: lastSignIn && !Number.isNaN(lastSignIn.getTime()) ? lastSignIn : null,
    hasPassword: (user.identities ?? []).some((identity) => identity.provider === "email"),
  };
}

/** Utilisateur relu chez Supabase (`getUser()` : appel au serveur Auth, AD-34), jamais depuis le seul jeton. */
export async function currentAuthUser(): Promise<AuthUserFacts | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    if (error) log.warn("account.identity_lookup_failed", { code: error.code ?? "unknown" });
    return null;
  }
  return toAuthUserFacts(data.user);
}

/**
 * Mot de passe vérifié par un client Supabase sans cookie : la session du navigateur reste inchangée. La
 * session ouverte pour la vérification est aussitôt fermée.
 */
export async function verifyPasswordWithSupabase(
  email: string,
  password: string,
): Promise<{ ok: true; userId: string } | { ok: false; reason: "invalid" | "unavailable" }> {
  if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
    return { ok: false, reason: "unavailable" };
  }
  const client = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.user) {
    if (error?.code === "invalid_credentials") return { ok: false, reason: "invalid" };
    log.warn("account.password_check_failed", { code: error?.code ?? "no_user" });
    return { ok: false, reason: "unavailable" };
  }
  const { error: signOutError } = await client.auth.signOut({ scope: "local" });
  if (signOutError) log.warn("account.password_check_signout_failed", { code: signOutError.code ?? "unknown" });
  return { ok: true, userId: data.user.id };
}

export function identityDeps(): IdentityDeps {
  return { currentUser: currentAuthUser, verifyPassword: verifyPasswordWithSupabase };
}
