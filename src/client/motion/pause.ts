"use client";

import { useSyncExternalStore } from "react";

// Pause des animations décoratives demandée par la personne (WCAG 2.2.2) : partagée par le téléphone du hero, la
// démonstration des étapes et la pellicule (par l'attribut `data-pause-motion`, voir globals.css).

let paused = false;
const listeners = new Set<() => void>();

export function toggleMotionPaused(): void {
  paused = !paused;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useMotionPaused(): boolean {
  return useSyncExternalStore(subscribe, () => paused, () => false);
}
