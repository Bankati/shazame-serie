import { handleSpendConsolidation } from "@/server/ai/spend-consolidation";

// Consolidation quotidienne de la dépense IA (RG5), déclenchée par Vercel Cron (vercel.json).
export const runtime = "nodejs";
export const maxDuration = 60;

export function GET(request: Request): Promise<Response> {
  return handleSpendConsolidation(request);
}
