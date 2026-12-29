import "server-only";

import { getDb } from "@/server/db/client";
import { runCron } from "@/server/http/cron-handler";

import { purgeOldIdentifications } from "./history";

// GET /api/cron/purge-identifications (Vercel Cron, chaque jour) : RG11, historique conservé 2 ans.
export function handlePurgeRequest(request: Request, purge = () => purgeOldIdentifications(getDb())): Promise<Response> {
  return runCron(request, { done: "history.purged", failed: "history.purge_failed" }, async () => ({ deleted: await purge() }));
}
