"use client";

import { Crown, History, ListVideo, LogOut, UserRound } from "lucide-react";
import Link from "next/link";

import { accountInitial } from "@/client/account/account";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AUTH_TEXT } from "@/content/fr/auth";
import type { AccountSummary } from "@/schemas/account";
import { SUBSCRIPTION_PATH } from "@/shared/billing";

import { ACCOUNT_PATH, AccountBadge, HISTORY_PATH, SIGN_OUT_PATH, WATCHLIST_PATH } from "./account-menu";

// Menu déroulant du compte connecté (U04). Téléchargé seulement quand un compte est connecté (U31) : la plupart des
// visites n'en ont pas besoin.
export function AccountDropdown({ account }: { account: NonNullable<AccountSummary["account"]> }) {
  const { account: text } = AUTH_TEXT;
  const name = account.displayName || account.email || text.fallbackName;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="hidden h-11 gap-2 px-2 lg:inline-flex" aria-label={text.menuLabel(name)}>
          <AccountBadge initial={accountInitial(account)} avatarUrl={account.avatarUrl} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64 shadow-lg">
        <DropdownMenuLabel className="flex flex-col gap-1 px-2 py-2">
          <span className="text-sm text-muted-foreground">{text.signedInAs}</span>
          <span className="truncate text-sm font-medium text-foreground">{account.email ?? name}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild className="min-h-11 gap-2 text-sm">
          <Link href={ACCOUNT_PATH}>
            <UserRound className="size-4" aria-hidden="true" />
            {text.profile}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className="min-h-11 gap-2 text-sm">
          <Link href={SUBSCRIPTION_PATH}>
            <Crown className="size-4" aria-hidden="true" />
            {text.subscription}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className="min-h-11 gap-2 text-sm">
          <Link href={WATCHLIST_PATH}>
            <ListVideo className="size-4" aria-hidden="true" />
            {text.watchlist}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className="min-h-11 gap-2 text-sm">
          <Link href={HISTORY_PATH}>
            <History className="size-4" aria-hidden="true" />
            {text.history}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <form method="post" action={SIGN_OUT_PATH}>
          <DropdownMenuItem asChild className="min-h-11 w-full gap-2 text-sm">
            <button type="submit">
              <LogOut className="size-4" aria-hidden="true" />
              {text.signOut}
            </button>
          </DropdownMenuItem>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
