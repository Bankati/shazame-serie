import "server-only";

import { previousParisDay } from "@/lib/paris-time";
import { getRedis } from "@/server/cache/redis";
import { getDb } from "@/server/db/client";
import { runCron } from "@/server/http/cron-handler";

import { spendKey } from "./spend-guard";
import { consolidateAiSpend } from "./spend-ledger";
import { createRedisSpendStore } from "./spend-store";

// Consolidation de la dépense IA (U30) : `recordAiSpend` écrit « au mieux » après chaque appel, une panne de
// base peut donc laisser un manque. Chaque nuit, la journée close est relevée au compteur Redis s'il est plus haut.

export type ConsolidationDeps = {
  /** Dépense comptée par Redis ce jour-là, en micro-euros (0 si aucune). */
  counted: (day: string) => Promise<number>;
  consolidate: (day: string, countedMicroEur: number) => Promise<boolean>;
  now: () => Date;
};

function consolidationDeps(): ConsolidationDeps {
  return {
    counted: (day) => {
      const redis = getRedis();
      if (!redis) throw new Error("redis_not_configured");
      return createRedisSpendStore(redis).spent(spendKey(day));
    },
    consolidate: (day, counted) => consolidateAiSpend(getDb(), day, counted),
    now: () => new Date(),
  };
}

/** GET /api/cron/consolidate-ai-spend (Vercel Cron, chaque jour). */
export function handleSpendConsolidation(request: Request, deps: ConsolidationDeps = consolidationDeps()): Promise<Response> {
  return runCron(request, { done: "ai.spend_consolidated", failed: "ai.spend_consolidation_failed" }, async () => {
    const day = previousParisDay(deps.now());
    const counted = await deps.counted(day);
    return { day, corrected: counted > 0 && (await deps.consolidate(day, counted)) };
  });
}
