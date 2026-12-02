"use client";

import { z } from "zod";

import { errorCodeSchema } from "@/schemas/errors";

// Export et suppression du compte côté navigateur (U24). Le serveur renvoie le fichier d'export en pièce
// jointe ; la suppression renvoie l'adresse de la page de fin, ouverte par un rechargement complet (la
// session n'existe plus : en-tête, quota et liste doivent repartir de zéro).

export const DELETE_CONFIRMATION = "SUPPRIMER";

const errorResponse = z.object({
  ok: z.literal(false),
  error: z.object({
    code: errorCodeSchema,
    message: z.string(),
    details: z.object({ method: z.enum(["password", "google"]).optional() }).passthrough().optional(),
  }),
});
const deleteResponse = z.object({ ok: z.literal(true), data: z.object({ redirectTo: z.string().startsWith("/") }) });

export type DataRightsFailure = {
  message: string;
  /** Confirmation à demander : mot de passe, ou nouvelle connexion avec Google. */
  reauth: "password" | "google" | null;
};

export type DataRightsOutcome = { ok: true } | { ok: false; failure: DataRightsFailure };

async function failureOf(response: Response, fallback: string): Promise<DataRightsFailure> {
  const parsed = errorResponse.safeParse(await response.json().catch(() => null));
  if (!parsed.success) return { message: fallback, reauth: null };
  const { code, message, details } = parsed.data.error;
  return { message, reauth: code === "REAUTH_REQUIRED" ? (details?.method ?? null) : null };
}

function post(path: string, body: Record<string, string>): Promise<Response> {
  return fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    credentials: "same-origin",
  });
}

function fileNameOf(response: Response): string {
  const match = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "");
  return match?.[1] ?? "mes-donnees.json";
}

/** Demande l'export et enregistre le fichier reçu. */
export async function downloadExport(password: string, fallback: string): Promise<DataRightsOutcome> {
  let response: Response;
  try {
    response = await post("/api/account/export", password ? { password } : {});
  } catch {
    return { ok: false, failure: { message: fallback, reauth: null } };
  }
  if (!response.ok) return { ok: false, failure: await failureOf(response, fallback) };
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = fileNameOf(response);
  document.body.append(link);
  link.click();
  link.remove();
  // Laisser le temps au navigateur de lire le fichier avant de libérer l'adresse.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return { ok: true };
}

/** Supprime le compte puis quitte la page par un rechargement complet. */
export async function deleteAccount(password: string, fallback: string): Promise<DataRightsOutcome> {
  let response: Response;
  try {
    response = await post("/api/account/delete", { confirmation: DELETE_CONFIRMATION, ...(password ? { password } : {}) });
  } catch {
    return { ok: false, failure: { message: fallback, reauth: null } };
  }
  if (!response.ok) return { ok: false, failure: await failureOf(response, fallback) };
  const parsed = deleteResponse.safeParse(await response.json().catch(() => null));
  window.location.assign(parsed.success ? parsed.data.data.redirectTo : "/");
  return { ok: true };
}
