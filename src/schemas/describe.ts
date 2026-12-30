import { z } from "zod";

import { DESCRIPTION_MAX_LENGTH, DESCRIPTION_MIN_LENGTH } from "@/shared/form-state";

// Contrat de POST /api/identify/description (U35), partagé par le serveur (validation) et le navigateur (champ).
export const describeRequestSchema = z.object({
  text: z.string().trim().min(DESCRIPTION_MIN_LENGTH).max(DESCRIPTION_MAX_LENGTH),
});

export type DescribeRequest = z.infer<typeof describeRequestSchema>;
