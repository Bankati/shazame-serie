"use client";

import { Lock, ScanSearch, Sparkles, Tv } from "lucide-react";
import { useEffect, useRef } from "react";

import { MOTION_OK, useDemoLoop, useMediaQuery, whenIdle } from "@/client/motion/use-demo-loop";
import { IdentifyLauncher } from "@/components/identify/identify-launcher";
import { TwoTone } from "@/components/layout/two-tone";
import { HOME_TEXT } from "@/content/fr/home";
import { cn } from "@/lib/utils";

import { DEMO_FALLBACK, DemoPhone, type DemoTitle } from "./demo-phone";
import { MotionToggle } from "./motion-toggle";

const FINE_POINTER = "(prefers-reduced-motion: no-preference) and (pointer: fine) and (min-width: 1024px)";

// Premier écran (U43, AD-48) : à gauche la promesse et le lanceur d'identification (visible sans défiler sur
// mobile), à droite un téléphone qui rejoue une identification en boucle, entouré de trois pastilles sur grand
// écran. Le téléphone s'incline vers la souris sur ordinateur. « Moins d'animations » : tout reste immobile,
// résultat affiché.
export function Hero({ demoTitle = DEMO_FALLBACK }: { demoTitle?: DemoTitle }) {
  const { hero, demo } = HOME_TEXT;
  const scope = useRef<HTMLElement>(null);
  const tilt = useRef<HTMLDivElement>(null);
  const finePointer = useMediaQuery(FINE_POINTER);

  useDemoLoop(scope, useMediaQuery(MOTION_OK));

  useEffect(() => {
    const target = tilt.current;
    if (!finePointer || !target) return;
    let stop = () => {};
    let active = true;
    const cancel = whenIdle(() => {
      import("./demo-motion")
        .then(({ startTilt }) => {
          if (active) stop = startTilt(target);
        })
        .catch(() => {});
    });
    return () => {
      active = false;
      cancel();
      stop();
    };
  }, [finePointer]);

  // Pastilles sur grand écran seulement : sur mobile, elles masqueraient l'écran du téléphone.
  const badge =
    "absolute z-10 hidden animate-in duration-700 fade-in fill-mode-backwards zoom-in-75 delay-700 lg:block";

  // Entrées en CSS (U31) : elles commencent dès l'affichage, sans attendre le JavaScript. Le titre et le texte
  // glissent sans fondu : ils restent lisibles, et comptés, dès la première image.
  const enter = "animate-in duration-700 ease-out slide-in-from-bottom-6 fill-mode-backwards";

  return (
    <section ref={scope} id="identifier" aria-labelledby="hero-title" className="relative scroll-mt-16 overflow-hidden">
      {/* Halos de couleur de la marque, décoratifs */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <span className="absolute -top-32 -right-24 size-96 rounded-full bg-inverse/15 blur-3xl" />
        <span className="absolute top-1/2 -left-32 size-80 rounded-full bg-brand/10 blur-3xl" />
      </div>
      <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 pt-8 pb-16 sm:px-6 md:pt-16 lg:grid-cols-2 lg:gap-8 lg:pb-24">
        <div className="flex min-w-0 flex-col gap-5">
          <p
            className={cn(
              enter,
              "inline-flex w-fit items-center gap-2 rounded-full bg-brand-subtle px-3 py-1 text-sm font-medium text-brand-subtle-foreground fade-in",
            )}
          >
            <Sparkles className="size-4" aria-hidden="true" />
            {hero.eyebrow}
          </p>
          <h1 id="hero-title" className={cn(enter, "font-display text-display-lg font-extrabold md:text-display-xl")}>
            <TwoTone text={hero.title} highlight={hero.highlight} />
          </h1>
          <p className={cn(enter, "max-w-prose text-base text-muted-foreground md:text-lg")}>{hero.subtitle}</p>
          <div className={cn(enter, "delay-200 fade-in")}>
            <IdentifyLauncher />
          </div>
        </div>

        <div className="relative flex flex-col items-center gap-4 py-6 perspective-distant">
          <div className="relative animate-in duration-1000 ease-out fade-in fill-mode-backwards slide-in-from-bottom-20 spin-in-6 delay-200">
            <div ref={tilt}>
              <DemoPhone title={demoTitle} />
            </div>
            <Badge className={cn(badge, "top-0 -left-44")} icon={Lock} {...demo.badges.privacy} />
            <Badge className={cn(badge, "top-1/2 -right-48")} icon={ScanSearch} {...demo.badges.modes} />
            <Badge className={cn(badge, "bottom-8 -left-40")} icon={Tv} {...demo.badges.sheet} />
          </div>
          <MotionToggle />
        </div>
      </div>
    </section>
  );
}

function Badge({
  className,
  icon: Icon,
  title,
  text,
}: {
  className: string;
  icon: typeof Lock;
  title: string;
  text: string;
}) {
  return (
    <div aria-hidden="true" className={className}>
      <div className="flex animate-badge-float items-center gap-3 rounded-xl border border-border bg-card/90 p-3 shadow-lg backdrop-blur-md">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-subtle">
          <Icon className="size-5 text-brand-strong" />
        </span>
        <span className="flex flex-col">
          <span className="text-sm font-semibold text-foreground">{title}</span>
          <span className="text-xs text-muted-foreground">{text}</span>
        </span>
      </div>
    </div>
  );
}
