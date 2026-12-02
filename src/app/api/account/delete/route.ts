import { handleDelete } from "@/server/account/data-rights-requests";

// Suppression du compte connecté (U24, AD-26) : effacement immédiat après confirmation d'identité.
export const runtime = "nodejs";

export function POST(request: Request): Promise<Response> {
  return handleDelete(request);
}
