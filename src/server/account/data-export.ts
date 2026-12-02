import "server-only";

import { asc, desc, eq, sql } from "drizzle-orm";

import { type Database, withQueryTimeout } from "@/server/db/client";
import { consents, identifications, profiles, reports, subscriptions, watchlistItems } from "@/server/db/schema";

// Export des données du compte (U24, RG15, CDC 13.4 : droits d'accès et de portabilité). Toutes les requêtes
// sont limitées au compte de la session (invariant 7). Les titres sont donnés par leur identifiant TMDB :
// aucun titre n'est copié en base (conservation TMDB limitée), la fiche se retrouve par cet identifiant.
//
// Exclus, parce qu'ils ne décrivent pas la personne ou relèvent du fonctionnement interne : empreintes des
// extraits, coûts et modèle d'IA, identifiants du prestataire de paiement (les factures sont chez Stripe).

export const EXPORT_FORMAT_VERSION = 1;

type TitleRef = { tmdbId: number; type: "movie" | "tv" };

export type AccountExport = {
  format: { version: number; generatedAt: string; notes: string[] };
  account: { id: string; email: string | null; displayName: string | null; hasAvatar: boolean; role: string; status: string; createdAt: string };
  consents: { kind: string; version: string; granted: boolean; at: string }[];
  identifications: {
    at: string;
    mode: string;
    outcome: string;
    fromCache: boolean;
    counted: boolean;
    title: TitleRef | null;
    confidence: number | null;
    alternatives: (TitleRef & { confidence: number })[];
  }[];
  watchlist: (TitleRef & { addedAt: string })[];
  reports: { at: string; status: string; proposedTitle: TitleRef | null; correctedTitle: TitleRef | null; imagesConsent: boolean; imagesKept: number }[];
  subscription: { plan: string; status: string; currentPeriodEnd: string; cancelAtPeriodEnd: boolean } | null;
};

export const EXPORT_NOTES = [
  "Fichier d'export de vos données (RGPD, droits d'accès et de portabilité).",
  "Les titres sont désignés par leur identifiant TMDB : https://www.themoviedb.org/movie/<tmdbId> pour un film (type movie), https://www.themoviedb.org/tv/<tmdbId> pour une série (type tv).",
  "Les extraits vidéo et les images envoyés pour une identification ne sont jamais conservés : ils ne figurent donc pas ici.",
  "Les factures de l'abonnement restent consultables dans votre espace de paiement Stripe.",
];

function titleRef(tmdbId: number | null, type: "movie" | "tv" | null): TitleRef | null {
  return tmdbId !== null && type !== null ? { tmdbId, type } : null;
}

const iso = (date: Date) => date.toISOString();

/** Construit l'export ; null si le profil n'existe plus. */
export async function buildAccountExport(
  db: Database,
  account: { id: string; email: string | null },
  now: Date = new Date(),
): Promise<AccountExport | null> {
  const userId = account.id;
  return withQueryTimeout(db, async (tx) => {
    const [profile] = await tx
      .select({
        displayName: profiles.displayName,
        avatarPath: profiles.avatarPath,
        role: profiles.role,
        status: profiles.status,
        createdAt: profiles.createdAt,
      })
      .from(profiles)
      .where(eq(profiles.id, userId))
      .limit(1);
    if (!profile) return null;

    const consentRows = await tx
      .select({ kind: consents.kind, version: consents.version, granted: consents.granted, at: consents.createdAt })
      .from(consents)
      .where(eq(consents.userId, userId))
      .orderBy(asc(consents.createdAt));

    const identificationRows = await tx
      .select({
        at: identifications.createdAt,
        mode: identifications.inputKind,
        outcome: identifications.outcome,
        source: identifications.source,
        counted: identifications.counted,
        tmdbId: identifications.tmdbId,
        mediaType: identifications.mediaType,
        confidence: identifications.confidence,
        alternatives: identifications.alternatives,
      })
      .from(identifications)
      .where(eq(identifications.userId, userId))
      .orderBy(desc(identifications.createdAt));

    const watchlistRows = await tx
      .select({ tmdbId: watchlistItems.tmdbId, mediaType: watchlistItems.mediaType, addedAt: watchlistItems.addedAt })
      .from(watchlistItems)
      .where(eq(watchlistItems.userId, userId))
      .orderBy(desc(watchlistItems.addedAt));

    const reportRows = await tx
      .select({
        at: reports.createdAt,
        status: reports.status,
        proposedTmdbId: reports.proposedTmdbId,
        proposedMediaType: reports.proposedMediaType,
        correctedTmdbId: reports.correctedTmdbId,
        correctedMediaType: reports.correctedMediaType,
        imagesConsent: reports.imagesConsent,
        imagesKept: sql<number>`cardinality(${reports.storagePaths})`.mapWith(Number),
      })
      .from(reports)
      .where(eq(reports.userId, userId))
      .orderBy(desc(reports.createdAt));

    const [subscription] = await tx
      .select({
        plan: subscriptions.plan,
        status: subscriptions.status,
        currentPeriodEnd: subscriptions.currentPeriodEnd,
        cancelAtPeriodEnd: subscriptions.cancelAtPeriodEnd,
      })
      .from(subscriptions)
      .where(eq(subscriptions.userId, userId))
      .limit(1);

    return {
      format: { version: EXPORT_FORMAT_VERSION, generatedAt: iso(now), notes: EXPORT_NOTES },
      account: {
        id: userId,
        email: account.email,
        displayName: profile.displayName,
        hasAvatar: profile.avatarPath !== null,
        role: profile.role,
        status: profile.status,
        createdAt: iso(profile.createdAt),
      },
      consents: consentRows.map((row) => ({ kind: row.kind, version: row.version, granted: row.granted, at: iso(row.at) })),
      identifications: identificationRows.map((row) => ({
        at: iso(row.at),
        mode: row.mode,
        outcome: row.outcome,
        fromCache: row.source === "cache",
        counted: row.counted,
        title: titleRef(row.tmdbId, row.mediaType),
        confidence: row.confidence,
        alternatives: row.alternatives.map((alt) => ({ tmdbId: alt.tmdbId, type: alt.mediaType, confidence: alt.confidence })),
      })),
      watchlist: watchlistRows.map((row) => ({ tmdbId: row.tmdbId, type: row.mediaType, addedAt: iso(row.addedAt) })),
      reports: reportRows.map((row) => ({
        at: iso(row.at),
        status: row.status,
        proposedTitle: titleRef(row.proposedTmdbId, row.proposedMediaType),
        correctedTitle: titleRef(row.correctedTmdbId, row.correctedMediaType),
        imagesConsent: row.imagesConsent,
        imagesKept: row.imagesKept,
      })),
      subscription: subscription
        ? {
            plan: subscription.plan,
            status: subscription.status,
            currentPeriodEnd: iso(subscription.currentPeriodEnd),
            cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
          }
        : null,
    };
  });
}

/** Nom du fichier téléchargé (date de Paris inutile ici : la date UTC suffit à distinguer deux exports). */
export function exportFileName(now: Date): string {
  return `mes-donnees-${now.toISOString().slice(0, 10)}.json`;
}
