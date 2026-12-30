"use client";

import { type RefObject, useEffect, useRef, useSyncExternalStore } from "react";

import type { DemoMotion } from "@/components/home/demo-motion";

import { useMotionPaused } from "./pause";

export const MOTION_OK = "(prefers-reduced-motion: no-preference)";

/** Requête média suivie en direct ; `false` pendant le rendu serveur. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

const IDLE_TIMEOUT_MS = 2_000;

/** Attend que le navigateur soit au repos : les animations ne retardent ni l'affichage ni les premiers clics. */
export function whenIdle(run: () => void): () => void {
  if ("requestIdleCallback" in window) {
    const id = window.requestIdleCallback(run, { timeout: IDLE_TIMEOUT_MS });
    return () => window.cancelIdleCallback(id);
  }
  const id = setTimeout(run, 200);
  return () => clearTimeout(id);
}

/**
 * Joue la démonstration du téléphone placé dans `scope` tant que `enabled` est vrai. GSAP n'est téléchargé que
 * lorsque le téléphone entre dans l'écran ; un échec de chargement laisse l'image fixe du résultat.
 */
export function useDemoLoop(scope: RefObject<HTMLElement | null>, enabled: boolean): void {
  const paused = useMotionPaused();
  const pausedRef = useRef(paused);
  const motion = useRef<DemoMotion | null>(null);

  useEffect(() => {
    pausedRef.current = paused;
    motion.current?.setPaused(paused);
  }, [paused]);

  useEffect(() => {
    const element = scope.current;
    if (!enabled || !element) return;
    let active = true;
    let cancelIdle = () => {};
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        observer.disconnect();
        cancelIdle = whenIdle(() => {
          import("@/components/home/demo-motion")
            .then(({ startDemoLoop }) => {
              if (!active) return;
              motion.current = startDemoLoop(element, { delay: 1.2 });
              motion.current.setPaused(pausedRef.current);
            })
            .catch(() => {});
        });
      },
      { threshold: 0.2 },
    );
    observer.observe(element.querySelector(".demo-phone") ?? element);
    return () => {
      active = false;
      cancelIdle();
      observer.disconnect();
      motion.current?.stop();
      motion.current = null;
    };
  }, [scope, enabled]);
}
