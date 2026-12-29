import { handleReportImagesPurge } from "@/server/reports/image-retention";

// Purge quotidienne des images de signalement (Q16, AD-55), déclenchée par Vercel Cron (vercel.json).
export const runtime = "nodejs";
export const maxDuration = 60;

export function GET(request: Request): Promise<Response> {
  return handleReportImagesPurge(request);
}
