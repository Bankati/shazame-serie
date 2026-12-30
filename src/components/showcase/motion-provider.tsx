"use client";

import { LazyMotion, MotionConfig } from "motion/react";

const loadFeatures = () => import("./motion-features").then((module) => module.default);

// Animations du site (Motion, AD-36) : chargement allégé (`LazyMotion` + `domAnimation`, composants `m.*`
// uniquement grâce à `strict`, moteur téléchargé à part depuis U31) et respect du réglage « réduire les animations » du système.
export function MotionProvider({ children }: { children: React.ReactNode }) {
  return (
    <LazyMotion features={loadFeatures} strict>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  );
}
