"use client";

import { Pause, Play } from "lucide-react";

import { toggleMotionPaused, useMotionPaused } from "@/client/motion/pause";
import { PAUSE_ATTRIBUTE } from "@/components/decor/pause-motion";
import { Button } from "@/components/ui/button";
import { HOME_TEXT } from "@/content/fr/home";
import { cn } from "@/lib/utils";

/** Met en pause ou relance toutes les animations en boucle de l'accueil. Inutile avec « moins d'animations ». */
export function MotionToggle({ className }: { className?: string }) {
  const paused = useMotionPaused();
  const { motion } = HOME_TEXT.demo;
  const Icon = paused ? Play : Pause;
  return (
    <Button
      type="button"
      variant="ghost"
      onClick={toggleMotionPaused}
      className={cn("h-11 gap-2 px-4 text-sm motion-reduce:hidden", className)}
      {...(paused ? { [PAUSE_ATTRIBUTE]: "" } : {})}
    >
      <Icon className="size-4" aria-hidden="true" />
      {paused ? motion.play : motion.pause}
    </Button>
  );
}
