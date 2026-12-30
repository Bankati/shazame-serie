import "server-only";

import { eventProfile, type ProductEvents, trackEvent, type TrackEvent } from "@/server/observability/product-events";
import type { QuotaIdentity } from "@/server/quota/quota";

import type { IdentifyDeps, IdentifyOutcome } from "./identify";
import type { IdentificationRecord } from "./persist";

type Persist = IdentifyDeps["persist"];
type Result = ProductEvents["identification_result"];

/**
 * Encadre une identification, quel que soit son mode, par ses deux événements (U29). Le coût et la source sont
 * repris de l'enregistrement en base ; une exception inattendue compte comme un échec, puis poursuit son chemin.
 */
export async function withIdentificationEvents(
  context: { identity: QuotaIdentity; mode: IdentificationRecord["inputKind"]; persist: Persist },
  run: (persist: Persist) => Promise<IdentifyOutcome>,
  track: TrackEvent = trackEvent,
): Promise<IdentifyOutcome> {
  const base = { mode: context.mode, profile: eventProfile(context.identity) };
  const startedAt = performance.now();
  const seen: { record?: IdentificationRecord } = {};

  const trackResult = (outcome: string) =>
    track("identification_result", {
      ...base,
      outcome,
      ...recordProperties(seen.record),
      duration_ms: Math.round(performance.now() - startedAt),
    });

  track("identification_started", base);
  try {
    const outcome = await run((record) => {
      seen.record = record;
      return context.persist(record);
    });
    trackResult(outcomeName(outcome));
    return outcome;
  } catch (error) {
    trackResult("failed");
    throw error;
  }
}

function recordProperties(record: IdentificationRecord | undefined): Pick<Result, "source" | "counted" | "cost_micro_eur"> {
  return record
    ? { source: record.source, counted: record.counted, cost_micro_eur: record.costMicroEur }
    : { source: "none", counted: false, cost_micro_eur: 0 };
}

function outcomeName(outcome: IdentifyOutcome): string {
  if (outcome.ok) {
    return outcome.response.main ? "shown" : "low_confidence";
  }
  return outcome.code === "UPSTREAM_ERROR" ? "failed" : outcome.code.toLowerCase();
}
