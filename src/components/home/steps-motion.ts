import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

import { addDemoSequence } from "./demo-timeline";

gsap.registerPlugin(ScrollTrigger);

// Étape mise en avant à chaque moment de la démonstration (étiquettes de demo-timeline.ts).
const STEP_LABELS = [["clip"], ["extract", "analyse"], ["result"]] as const;

/** Section « Comment ça marche » sur ordinateur : épinglée, l'animation suit le défilement (chargée à part, U31). */
export function startPinnedSteps(scope: HTMLElement): () => void {
  const context = gsap.context(() => {
    const timeline = gsap.timeline({
      scrollTrigger: { trigger: ".how-stage", start: "top top", end: "+=150%", pin: true, scrub: 1, anticipatePin: 1 },
    });
    timeline.fromTo(".how-card", { scale: 0.9, y: 60 }, { scale: 1, y: 0, duration: 1, ease: "power2.out" });
    timeline.set(".how-step", { opacity: 0.45 });
    addDemoSequence(timeline, { hold: 0.6 });
    STEP_LABELS.forEach((labels, index) => {
      labels.forEach((label) => {
        timeline.to(".how-step", { opacity: 0.45, duration: 0.2 }, label);
        timeline.to(`.how-step-${index}`, { opacity: 1, duration: 0.2 }, label);
      });
    });
  }, scope);
  return () => context.revert();
}
