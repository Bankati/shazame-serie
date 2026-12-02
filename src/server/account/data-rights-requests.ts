import "server-only";

import { cookies } from "next/headers";
import { z } from "zod";

import { ACCOUNT_TEXT } from "@/content/fr/account";
import { type Account, getCurrentAccount } from "@/server/auth/guards";
import { isAuthCookie } from "@/server/auth/cookies";
import { createSupabaseServerClient } from "@/server/auth/supabase";
import { loadSubscription } from "@/server/billing/subscriptions";
import { getBilling, isBillingConfigured } from "@/server/billing/stripe/stripe-billing";
import { getDb } from "@/server/db/client";
import { type AttemptLimiter, buildLimiter } from "@/server/http/attempt-limiter";
import { clientIp } from "@/server/http/rate-limit";
import { jsonError, jsonOk } from "@/server/http/respond";
import { isSameOrigin } from "@/server/http/same-origin";
import { log } from "@/server/log";
import { errorCode } from "@/server/log-error";
import { captureSystemEvent } from "@/server/observability/posthog-server";
import { getStorageAdmin } from "@/server/storage/admin-client";

import { type DeletionResult, deleteAccount, supabaseDeleteAuthUser, supabaseUserFileStore } from "./account-deletion";
import { type AccountExport, buildAccountExport, exportFileName } from "./data-export";
import { type ConfirmMethod, confirmIdentity, confirmMethodOf, currentAuthUser, type IdentityDeps, identityDeps, isRecentSignIn } from "./identity-check";

// Export et suppression du compte (U24). Ordre fixe (code-standards.md) : origine, limitation de débit,
// validation, session (un compte suspendu peut exporter et supprimer, architecture.md), confirmation
// d'identité, service. Réponses propres au compte : jamais en cache.

const NO_STORE = { "Cache-Control": "private, no-store" };
const { errors } = ACCOUNT_TEXT.data;

/** Demandes d'export ou de suppression par adresse IP et par heure. */
export const DATA_REQUESTS_PER_HOUR = 10;
/** Mots de passe essayés par compte et par heure (en plus des limites de Supabase Auth). */
export const PASSWORD_ATTEMPTS_PER_HOUR = 5;
export const DELETE_CONFIRMATION = "SUPPRIMER";
export const DELETED_PATH = "/compte-supprime";

let requestLimiter: AttemptLimiter | undefined;
let passwordLimiter: AttemptLimiter | undefined;

export type DataRightsDeps = {
  account: () => Promise<Account | null>;
  identity: IdentityDeps;
  requestLimiter: () => AttemptLimiter;
  passwordLimiter: () => AttemptLimiter;
  buildExport: (account: { id: string; email: string | null }, now: Date) => Promise<AccountExport | null>;
  deleteAccount: (userId: string) => Promise<DeletionResult>;
  /** Efface les cookies de session de la réponse (le compte n'existe plus). */
  endSession: () => Promise<void>;
  now?: () => Date;
};

const passwordField = z.string().max(1024).optional();
const exportSchema = z.object({ password: passwordField });
const deleteSchema = z.object({ password: passwordField, confirmation: z.literal(DELETE_CONFIRMATION) });

/** POST /api/account/export : `{ password? }` → fichier JSON en pièce jointe. */
export async function handleExport(request: Request, deps: DataRightsDeps = dataRightsDeps()): Promise<Response> {
  const gate = await openGate(request, deps, exportSchema);
  if (!gate.ok) return gate.response;
  const now = deps.now?.() ?? new Date();
  let data: AccountExport | null;
  try {
    data = await deps.buildExport({ id: gate.account.id, email: gate.account.email }, now);
  } catch (error) {
    log.error("account.export_failed", { code: errorCode(error) });
    return jsonError("UPSTREAM_ERROR", errors.export_failed, { headers: NO_STORE });
  }
  if (!data) {
    return jsonError("UNAUTHENTICATED", errors.signed_out, { headers: NO_STORE });
  }
  log.info("account.exported");
  return new Response(JSON.stringify(data, null, 2), {
    status: 200,
    headers: {
      ...NO_STORE,
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${exportFileName(now)}"`,
    },
  });
}

/** POST /api/account/delete : `{ password?, confirmation: "SUPPRIMER" }`. */
export async function handleDelete(request: Request, deps: DataRightsDeps = dataRightsDeps()): Promise<Response> {
  const gate = await openGate(request, deps, deleteSchema);
  if (!gate.ok) return gate.response;
  const result = await deps.deleteAccount(gate.account.id);
  if (!result.ok) {
    const message = result.step === "billing" ? errors.delete_billing : errors.delete_failed;
    return jsonError("UPSTREAM_ERROR", message, { headers: NO_STORE }, { step: result.step });
  }
  await deps.endSession();
  return jsonOk({ redirectTo: DELETED_PATH }, { headers: NO_STORE });
}

type Gate = { ok: true; account: Account } | { ok: false; response: Response };

async function openGate(
  request: Request,
  deps: DataRightsDeps,
  schema: typeof exportSchema | typeof deleteSchema,
): Promise<Gate> {
  const fail = (response: Response): Gate => ({ ok: false, response });
  if (!isSameOrigin(request)) {
    return fail(jsonError("FORBIDDEN", undefined, { headers: NO_STORE }));
  }
  if (!(await deps.requestLimiter().consume(`account-data:${clientIp(request.headers)}`)).ok) {
    return fail(jsonError("RATE_LIMITED", errors.rate_limited, { headers: NO_STORE }));
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail(jsonError("VALIDATION_ERROR", undefined, { headers: NO_STORE }));
  }
  const input = schema.safeParse(body);
  if (!input.success) {
    return fail(jsonError("VALIDATION_ERROR", undefined, { headers: NO_STORE }));
  }
  const account = await deps.account();
  if (!account) {
    return fail(jsonError("UNAUTHENTICATED", errors.signed_out, { headers: NO_STORE }));
  }
  const password = input.data.password ? input.data.password : null;
  if (password && !(await deps.passwordLimiter().consume(`account-password:${account.id}`)).ok) {
    return fail(jsonError("RATE_LIMITED", errors.rate_limited, { headers: NO_STORE }));
  }
  const identity = await confirmIdentity(account.id, password, deps.identity);
  if (identity.ok) return { ok: true, account };
  switch (identity.reason) {
    case "reauth_required":
      return fail(
        jsonError(
          "REAUTH_REQUIRED",
          identity.method === "password" ? errors.password_required : errors.reauth_google,
          { headers: NO_STORE },
          { method: identity.method },
        ),
      );
    case "wrong_password":
      return fail(jsonError("VALIDATION_ERROR", errors.wrong_password, { headers: NO_STORE }, { reason: "wrong_password" }));
    case "unavailable":
      return fail(jsonError("UNAUTHENTICATED", errors.signed_out, { headers: NO_STORE }));
  }
}

/** Pour la page « Mon compte » : confirmation à proposer, et connexion assez récente pour s'en passer. */
export async function loadDataRightsState(): Promise<{ method: ConfirmMethod; recentSignIn: boolean }> {
  const user = await currentAuthUser().catch(() => null);
  if (!user) return { method: "password", recentSignIn: false };
  return { method: confirmMethodOf(user), recentSignIn: isRecentSignIn(user, new Date()) };
}

// --- Dépendances réelles -------------------------------------------------------------------------------

async function endSupabaseSession(): Promise<void> {
  // Le compte n'existe plus : la révocation échoue souvent (session déjà supprimée), les cookies sont de
  // toute façon effacés ensuite.
  try {
    const supabase = await createSupabaseServerClient();
    await supabase.auth.signOut({ scope: "local" });
  } catch {
    // sans conséquence
  }
  const jar = await cookies();
  for (const { name } of jar.getAll()) {
    if (isAuthCookie(name)) jar.delete(name);
  }
}

async function deleteWithServices(userId: string): Promise<DeletionResult> {
  const storage = getStorageAdmin();
  if (!storage) {
    log.error("account.delete_failed", { step: "storage", code: "storage_not_configured" });
    return { ok: false, step: "storage" };
  }
  const db = getDb();
  const result = await deleteAccount(userId, {
    loadSubscription: (id) => loadSubscription(db, id),
    cancelSubscription: isBillingConfigured() ? (id) => getBilling().cancelSubscription(id) : null,
    files: supabaseUserFileStore(storage),
    deleteAuthUser: supabaseDeleteAuthUser(storage),
  });
  if (result.ok) await captureSystemEvent("account_deleted", {});
  return result;
}

export function dataRightsDeps(): DataRightsDeps {
  return {
    account: getCurrentAccount,
    identity: identityDeps(),
    requestLimiter: () => (requestLimiter ??= buildLimiter("account-data", DATA_REQUESTS_PER_HOUR)),
    passwordLimiter: () => (passwordLimiter ??= buildLimiter("account-password", PASSWORD_ATTEMPTS_PER_HOUR)),
    buildExport: (account, now) => buildAccountExport(getDb(), account, now),
    deleteAccount: deleteWithServices,
    endSession: endSupabaseSession,
  };
}
