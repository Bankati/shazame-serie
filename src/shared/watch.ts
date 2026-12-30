/** Façons de regarder un titre (U16), dans l'ordre d'affichage. */
export const ACCESS_TYPES = ["flatrate", "free", "ads", "rent", "buy"] as const;
export type AccessType = (typeof ACCESS_TYPES)[number];
