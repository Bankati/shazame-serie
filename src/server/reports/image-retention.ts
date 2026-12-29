import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { and, asc, inArray, lt, or, sql } from "drizzle-orm";

import { type Database, getDb, withQueryTimeout } from "@/server/db/client";
import { reports } from "@/server/db/schema";
import { runCron } from "@/server/http/cron-handler";
import { getStorageAdmin } from "@/server/storage/admin-client";

import { REPORTS_BUCKET } from "./reports";

// Conservation des images de signalement (U30, Q16, AD-55) : supprimées après la revue ; gardées 12 mois au
// plus après le signalement si elles sont au jeu de test ou si la revue n'a pas eu lieu. Le signalement reste.

export const REPORT_IMAGES_RETENTION = "12 months";
const BATCH = 100;

/** Supprime les fichiers donnés ; lève une erreur en cas d'échec. Un fichier déjà absent n'est pas un échec. */
export type RemoveReportImages = (paths: string[]) => Promise<void>;

/**
 * Fichiers d'abord, chemins en base ensuite : si le stockage échoue, les chemins restent et le passage
 * suivant recommence. Renvoie le nombre de signalements et d'images traités.
 */
export async function purgeReportImages(db: Database, remove: RemoveReportImages): Promise<{ reports: number; images: number }> {
  const total = { reports: 0, images: 0 };
  for (;;) {
    const rows = await withQueryTimeout(db, (tx) =>
      tx
        .select({ id: reports.id, paths: reports.storagePaths })
        .from(reports)
        .where(
          and(
            sql`cardinality(${reports.storagePaths}) > 0`,
            or(
              inArray(reports.status, ["reviewed", "rejected"]),
              lt(reports.createdAt, sql`now() - ${REPORT_IMAGES_RETENTION}::interval`),
            ),
          ),
        )
        .orderBy(asc(reports.createdAt))
        .limit(BATCH),
    );
    if (rows.length === 0) return total;

    const paths = rows.flatMap((row) => row.paths);
    await remove(paths);
    await withQueryTimeout(db, (tx) =>
      tx.update(reports).set({ storagePaths: [] }).where(inArray(reports.id, rows.map((row) => row.id))),
    );
    total.reports += rows.length;
    total.images += paths.length;
    if (rows.length < BATCH) return total;
  }
}

export function supabaseRemoveReportImages(client: SupabaseClient): RemoveReportImages {
  return async (paths) => {
    const { error } = await client.storage.from(REPORTS_BUCKET).remove(paths);
    if (error) throw new Error("report_images_remove_failed");
  };
}

async function purgeWithStorage(): Promise<{ reports: number; images: number }> {
  const client = getStorageAdmin();
  // Sans stockage, l'échec doit se voir : des images consenties resteraient au-delà de leur durée.
  if (!client) throw new Error("storage_not_configured");
  return purgeReportImages(getDb(), supabaseRemoveReportImages(client));
}

/** GET /api/cron/purge-report-images (Vercel Cron, chaque jour). */
export function handleReportImagesPurge(request: Request, purge = purgeWithStorage): Promise<Response> {
  return runCron(request, { done: "report.images_purged", failed: "report.images_purge_failed" }, purge);
}
