import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { SubscriptionStatus } from "@/server/billing/billing-provider";
import { log } from "@/server/log";
import { errorCode } from "@/server/log-error";

// Suppression du compte (U24, AD-26, CDC 13.4). Effacement immédiat : l'utilisateur Auth est supprimé et la
// cascade `auth.users` → `profiles` → données efface tout ; les signalements restent, anonymisés (`user_id`
// à null). Stockage et abonnement ne sont pas touchés par la cascade : ils sont traités avant, dans cet ordre.
//
// 1. Abonnement en cours résilié chez le prestataire. En cas d'échec, rien n'est supprimé : un compte effacé
//    ne doit jamais rester facturé.
// 2. Fichiers du compte supprimés (`avatars/<id>/`, `exports/<id>/`).
// 3. Utilisateur Auth supprimé.
// Chaque étape peut être rejouée : après un échec, le compte reste utilisable et l'utilisateur peut réessayer.

/** Buckets dont les fichiers sont rangés sous `<id du compte>/` (architecture.md, Storage Model). */
export const USER_FILE_BUCKETS = ["avatars", "exports"] as const;
export type UserFileBucket = (typeof USER_FILE_BUCKETS)[number];

/** Statuts pour lesquels le prestataire peut encore facturer. */
const BILLABLE_STATUSES = new Set<SubscriptionStatus>(["active", "past_due"]);

export type UserFileStore = {
  list(bucket: UserFileBucket, folder: string): Promise<string[]>;
  remove(bucket: UserFileBucket, paths: string[]): Promise<void>;
};

export type DeletionDeps = {
  loadSubscription: (userId: string) => Promise<{ providerSubscriptionId: string; status: SubscriptionStatus } | null>;
  /** null : paiement non configuré (aucun abonnement ne peut alors être en cours chez le prestataire). */
  cancelSubscription: ((subscriptionId: string) => Promise<void>) | null;
  files: UserFileStore;
  deleteAuthUser: (userId: string) => Promise<void>;
};

export type DeletionStep = "billing" | "storage" | "auth";
export type DeletionResult = { ok: true } | { ok: false; step: DeletionStep };

export async function deleteAccount(userId: string, deps: DeletionDeps): Promise<DeletionResult> {
  // 1. Abonnement.
  try {
    const subscription = await deps.loadSubscription(userId);
    if (subscription && BILLABLE_STATUSES.has(subscription.status)) {
      if (!deps.cancelSubscription) {
        log.error("account.delete_failed", { step: "billing", code: "billing_not_configured" });
        return { ok: false, step: "billing" };
      }
      await deps.cancelSubscription(subscription.providerSubscriptionId);
    }
  } catch (error) {
    log.error("account.delete_failed", { step: "billing", code: errorCode(error) });
    return { ok: false, step: "billing" };
  }

  // 2. Fichiers.
  try {
    for (const bucket of USER_FILE_BUCKETS) {
      const paths = await deps.files.list(bucket, userId);
      if (paths.length > 0) await deps.files.remove(bucket, paths);
    }
  } catch (error) {
    log.error("account.delete_failed", { step: "storage", code: errorCode(error) });
    return { ok: false, step: "storage" };
  }

  // 3. Utilisateur Auth, puis cascade SQL.
  try {
    await deps.deleteAuthUser(userId);
  } catch (error) {
    log.error("account.delete_failed", { step: "auth", code: errorCode(error) });
    return { ok: false, step: "auth" };
  }

  log.info("account.deleted");
  return { ok: true };
}

// --- Implémentation Supabase ---------------------------------------------------------------------------

/** Nombre de fichiers listés par appel ; un compte n'en a que quelques-uns (photo, exports). */
const LIST_PAGE_SIZE = 100;

export function supabaseUserFileStore(client: SupabaseClient): UserFileStore {
  return {
    async list(bucket, folder) {
      const paths: string[] = [];
      for (let offset = 0; ; offset += LIST_PAGE_SIZE) {
        const { data, error } = await client.storage.from(bucket).list(folder, { limit: LIST_PAGE_SIZE, offset });
        if (error) throw new Error(`storage_list_failed:${bucket}`);
        paths.push(...data.map((item) => `${folder}/${item.name}`));
        if (data.length < LIST_PAGE_SIZE) return paths;
      }
    },
    async remove(bucket, paths) {
      const { error } = await client.storage.from(bucket).remove(paths);
      if (error) throw new Error(`storage_remove_failed:${bucket}`);
    },
  };
}

export function supabaseDeleteAuthUser(client: SupabaseClient): (userId: string) => Promise<void> {
  return async (userId) => {
    const { error } = await client.auth.admin.deleteUser(userId);
    // Déjà supprimé (second essai après une réponse perdue) : le résultat attendu est atteint.
    if (error && error.status !== 404) throw new Error(`auth_delete_failed:${error.code ?? error.status ?? "unknown"}`);
  };
}
