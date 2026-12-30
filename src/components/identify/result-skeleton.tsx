import { Skeleton } from "@/components/ui/skeleton";

/** Squelette aux dimensions finales pendant l'analyse (pas de saut de mise en page). Séparé du résultat, téléchargé plus tard (U31). */
export function IdentificationResultSkeleton() {
  return (
    <div className="flex gap-4" aria-hidden="true">
      <Skeleton className="h-36 w-24 shrink-0 rounded-poster" />
      <div className="flex flex-1 flex-col gap-2">
        <Skeleton className="h-7 w-3/4" />
        <Skeleton className="h-4 w-1/3" />
        <Skeleton className="h-7 w-40" />
      </div>
    </div>
  );
}
