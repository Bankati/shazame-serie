// Bornes et état des formulaires, partagés par le navigateur et le serveur. Sans zod : ce fichier est chargé par
// les formulaires de chaque page (U31) ; les schémas de src/schemas s'appuient dessus.

export const PASSWORD_MIN = 8;
// Supabase (bcrypt) ignore tout au-delà de 72 octets : on refuse plutôt que de tronquer en silence.
export const PASSWORD_MAX = 72;
export const EMAIL_MAX = 254;

/** Description d'un titre (U35). */
export const DESCRIPTION_MIN_LENGTH = 10;
export const DESCRIPTION_MAX_LENGTH = 500;

/**
 * État renvoyé par une Server Action de formulaire (useActionState). `redirect` : le navigateur part vers
 * la page cible et recharge le compte et le quota de l'en-tête (src/client/account/session.ts).
 */
export type FormState =
  | { status: "idle" }
  | { status: "redirect"; to: string }
  | { status: "success"; message: string }
  | { status: "error"; message: string; fields?: Partial<Record<string, string>>; email?: string };

export const IDLE_FORM: FormState = { status: "idle" };
