import type { Metadata } from "next";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { ACCOUNT_TEXT } from "@/content/fr/account";

export const metadata: Metadata = { title: ACCOUNT_TEXT.deleted.metaTitle, robots: { index: false } };

// Après la suppression du compte (U24) : tient lieu d'email de confirmation jusqu'à U23 (Mailer).
export default function AccountDeletedPage() {
  const text = ACCOUNT_TEXT.deleted;
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-10 sm:px-6 md:py-16">
      <h1 className="font-display text-display font-bold md:text-display-lg">{text.title}</h1>
      <p className="text-base text-muted-foreground md:text-lg">{text.body}</p>
      <p className="text-base text-muted-foreground">{text.reports}</p>
      <Button asChild className="h-11 w-full px-5 text-base hover:bg-primary-hover sm:w-fit">
        <Link href="/">{text.home}</Link>
      </Button>
    </div>
  );
}
