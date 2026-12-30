"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { useAccount } from "@/client/account/account";
import { Button } from "@/components/ui/button";
import { AUTH_TEXT } from "@/content/fr/auth";

const AccountDropdown = dynamic(() => import("./account-dropdown").then((module) => module.AccountDropdown), { ssr: false });

/** Déconnexion : formulaire HTML vers POST /auth/deconnexion, puis rechargement complet de l'accueil. */
export const SIGN_OUT_PATH = "/auth/deconnexion";
export const HISTORY_PATH = "/historique";
export const WATCHLIST_PATH = "/ma-liste";
export const ACCOUNT_PATH = "/compte";

// Compte dans l'en-tête (desktop) : « Se connecter », ou pastille + menu avec la déconnexion (U04).
// Sur mobile, les mêmes entrées sont dans le menu (MobileNav).
export function AccountMenu() {
  const state = useAccount();
  const pathname = usePathname();
  const { account: text } = AUTH_TEXT;

  if (state.status === "loading") {
    return null;
  }
  if (!state.account) {
    return (
      <Button asChild variant="ghost" className="hidden h-11 px-3 text-sm lg:inline-flex">
        {/* Link : ouvre la connexion en fenêtre par-dessus la page (U41), retour à la page ensuite. */}
        <Link href={`/connexion?suite=${encodeURIComponent(pathname)}`}>{text.signIn}</Link>
      </Button>
    );
  }

  return <AccountDropdown account={state.account} />;
}

export function AccountBadge({ initial, avatarUrl }: { initial: string; avatarUrl?: string | null }) {
  if (avatarUrl) {
    // Photo du bucket privé (lien signé), déjà réduite à 256 px par le serveur : pas d'optimiseur.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={avatarUrl} alt="" aria-hidden="true" className="size-9 rounded-full object-cover ring-1 ring-border" />;
  }
  return (
    <span
      aria-hidden="true"
      className="flex size-9 items-center justify-center rounded-full bg-brand text-sm font-bold text-primary-foreground"
    >
      {initial}
    </span>
  );
}
