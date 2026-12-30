import { z } from "zod";

import { accountSummarySchema } from "@/schemas/account";
import { errorCodeSchema } from "@/schemas/errors";
import { identifyResponseSchema, quotaInfoSchema } from "@/schemas/identify";
import { linkRejectionSchema } from "@/schemas/link";
import { catalogSearchResponseSchema } from "@/schemas/report";
import { watchAvailabilitySchema } from "@/schemas/watch";
import { watchlistChangeSchema, watchlistStateSchema } from "@/schemas/watchlist";

// Validation des réponses de l'API dans le navigateur. À charger seulement par `import()`, au moment de l'appel
// (U31) : zod pèse 30 Ko compressés et n'a pas à retarder l'affichage de chaque page.

const success = <T extends z.ZodType>(data: T) => z.object({ ok: z.literal(true), data });

export const accountResponse = success(accountSummarySchema);
export const quotaResponse = success(quotaInfoSchema);
export const watchResponse = success(watchAvailabilitySchema);
export const catalogSearchResponse = success(catalogSearchResponseSchema);
export const identifyResponse = success(identifyResponseSchema);
export const watchlistStateResponse = success(watchlistStateSchema);
export const watchlistChangeResponse = success(watchlistChangeSchema);

export const errorResponse = z.object({ ok: z.literal(false), error: z.object({ code: errorCodeSchema }) });

export const identifyErrorResponse = z.object({
  ok: z.literal(false),
  error: z.object({
    code: errorCodeSchema,
    details: z.object({ quota: quotaInfoSchema.optional(), reason: linkRejectionSchema.optional() }).optional(),
  }),
});
