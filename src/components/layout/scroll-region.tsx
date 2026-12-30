import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * Zone à défilement horizontal (tableau, distribution) : atteignable et défilable au clavier, nommée pour les
 * lecteurs d'écran (WCAG 2.1.1). `relative` : garde les textes `sr-only` dans la zone, sinon la page déborde.
 */
export function ScrollRegion({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div
      role="group"
      aria-label={label}
      tabIndex={0}
      className={cn("relative overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring", className)}
    >
      {children}
    </div>
  );
}
