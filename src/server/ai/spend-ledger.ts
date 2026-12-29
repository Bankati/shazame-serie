import "server-only";

import { sql } from "drizzle-orm";

import { type Database, withQueryTimeout } from "@/server/db/client";
import { aiSpendDaily } from "@/server/db/schema";

// Miroir durable du compteur Redis (architecture.md) : dépense et nombre d'appels par jour, pour le tableau de bord.

export async function recordAiSpend(db: Database, day: string, costMicroEur: number): Promise<void> {
  await withQueryTimeout(db, (tx) =>
    tx
      .insert(aiSpendDaily)
      .values({ day, totalMicroEur: costMicroEur, calls: 1 })
      .onConflictDoUpdate({
        target: aiSpendDaily.day,
        set: {
          totalMicroEur: sql`${aiSpendDaily.totalMicroEur} + ${costMicroEur}`,
          calls: sql`${aiSpendDaily.calls} + 1`,
        },
      }),
  );
}

/**
 * Relève la dépense d'un jour clos au montant compté par Redis, sans jamais la baisser : peut être rejouée.
 * Le compteur peut contenir une réservation jamais ajustée (coût maximal) : le total est alors une borne haute.
 * Le nombre d'appels, inconnu de Redis, n'est pas modifié. Renvoie vrai si le total a changé.
 */
export async function consolidateAiSpend(db: Database, day: string, countedMicroEur: number): Promise<boolean> {
  const changed = await withQueryTimeout(db, (tx) =>
    tx
      .insert(aiSpendDaily)
      .values({ day, totalMicroEur: countedMicroEur, calls: 0 })
      .onConflictDoUpdate({
        target: aiSpendDaily.day,
        set: { totalMicroEur: countedMicroEur },
        setWhere: sql`${aiSpendDaily.totalMicroEur} < ${countedMicroEur}`,
      })
      .returning({ day: aiSpendDaily.day }),
  );
  return changed.length > 0;
}
