import "server-only";

import { env } from "@/server/env";
import { log } from "@/server/log";

import { isAuthorizedCron } from "./cron-auth";
import { jsonError, jsonOk } from "./respond";

// Traitement commun des routes `/api/cron/*` (U30) : secret vérifié avant tout, résultat chiffré journalisé,
// échec en 500 pour qu'il soit visible dans Vercel. Chaque tâche doit pouvoir être rejouée sans dommage.

export type CronResult = Record<string, number | string | boolean>;

export async function runCron(
  request: Request,
  events: { done: string; failed: string },
  task: () => Promise<CronResult>,
): Promise<Response> {
  if (!isAuthorizedCron(request.headers.get("authorization"), env.CRON_SECRET)) {
    return jsonError("UNAUTHENTICATED");
  }
  try {
    const result = await task();
    log.info(events.done, result);
    return jsonOk(result);
  } catch {
    log.error(events.failed);
    return jsonError("INTERNAL_ERROR");
  }
}
