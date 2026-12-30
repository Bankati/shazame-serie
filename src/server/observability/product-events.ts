import "server-only";

import { after } from "next/server";

import { log } from "@/server/log";
import type { QuotaIdentity } from "@/server/quota/quota";

import { captureSystemEvent, isPostHogConfigured } from "./posthog-server";

// Événements métier (U29, CDC 16) : identification, résultat, ajout à la liste, passage Premium. Envoyés par
// le serveur, après la réponse (`after`, exécuté jusqu'au bout par Vercel) : l'utilisateur n'attend jamais PostHog.
// Invariants 9 et 10 : ni compte, ni visiteur, ni titre, ni texte saisi, ni lien ; seulement les valeurs ci-dessous.

export type EventProfile = "visitor" | "free" | "premium";

export type ProductEvents = {
  identification_started: { mode: string; profile: EventProfile };
  identification_result: {
    mode: string;
    profile: EventProfile;
    /** shown, low_confidence, failed, ou motif de refus (quota_exceeded, ai_paused, link_not_found, link_no_clues). */
    outcome: string;
    /** ai, cache, ou none quand rien n'a été analysé. */
    source: "ai" | "cache" | "none";
    counted: boolean;
    cost_micro_eur: number;
    /** Durée totale côté serveur, vue par l'utilisateur. */
    duration_ms: number;
  };
  watchlist_added: { media_type: "movie" | "tv"; profile: EventProfile };
  premium_started: { billing_plan: "monthly" | "yearly" };
};

export type TrackEvent = <E extends keyof ProductEvents>(event: E, properties: ProductEvents[E]) => void;

/** Programme l'envoi d'un événement métier. Ne lève jamais et n'attend rien ; sans clé PostHog, ne fait rien. */
export const trackEvent: TrackEvent = (event, properties) => {
  if (!isPostHogConfigured()) {
    return;
  }
  // Heure de l'action, pas celle de l'envoi : début et résultat d'une identification partent ensemble.
  const at = new Date();
  try {
    after(() => captureSystemEvent(event, properties, at));
  } catch {
    // `after` lève hors d'une requête : la mesure d'usage ne doit jamais faire échouer l'action.
    log.warn("observability.event_not_scheduled", { name: event });
  }
};

export function eventProfile(identity: QuotaIdentity): EventProfile {
  return identity.kind === "visitor" ? "visitor" : identity.plan;
}
