import { gsap } from "gsap";

import { addDemoSequence } from "./demo-timeline";

// Animations GSAP de l'accueil, chargées par `import()` après l'affichage (U31) : 53 Ko compressés de moins au
// premier chargement. Chaque fonction limite ses sélecteurs à `scope` et renvoie de quoi l'arrêter.

export type DemoMotion = { setPaused: (paused: boolean) => void; stop: () => void };

/**
 * Boucle du téléphone de démonstration. Elle part du résultat, déjà affiché par le serveur : aucun saut. Elle ne
 * tourne que si le téléphone est à l'écran, pour ne pas occuper le processeur (ni la batterie) en vain.
 */
export function startDemoLoop(scope: HTMLElement, { delay = 0 }: { delay?: number } = {}): DemoMotion {
  let paused = false;
  let visible = false;
  let loop: gsap.core.Timeline | undefined;
  const context = gsap.context(() => {
    loop = addDemoSequence(gsap.timeline({ repeat: -1, delay, paused: true })).seek("result");
  }, scope);
  const update = () => void (visible && !paused ? loop?.play() : loop?.pause());
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry?.isIntersecting ?? false;
    update();
  });
  observer.observe(scope.querySelector(".demo-phone") ?? scope);

  return {
    setPaused: (next) => {
      paused = next;
      update();
    },
    stop: () => {
      observer.disconnect();
      context.revert();
    },
  };
}

/** Le téléphone s'incline vers la souris (ordinateur). */
export function startTilt(target: HTMLElement): () => void {
  const rotateY = gsap.quickTo(target, "rotationY", { duration: 1, ease: "power3.out" });
  const rotateX = gsap.quickTo(target, "rotationX", { duration: 1, ease: "power3.out" });
  const onMove = (event: PointerEvent) => {
    rotateY((event.clientX / window.innerWidth - 0.5) * 16);
    rotateX(-(event.clientY / window.innerHeight - 0.5) * 12);
  };
  window.addEventListener("pointermove", onMove);
  return () => {
    window.removeEventListener("pointermove", onMove);
    gsap.killTweensOf(target);
    gsap.set(target, { clearProps: "transform" });
  };
}
