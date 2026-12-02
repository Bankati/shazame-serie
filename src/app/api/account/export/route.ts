import { handleExport } from "@/server/account/data-rights-requests";

// Export des données du compte connecté (U24, RG15) : fichier JSON téléchargé après confirmation d'identité.
export const runtime = "nodejs";

export function POST(request: Request): Promise<Response> {
  return handleExport(request);
}
