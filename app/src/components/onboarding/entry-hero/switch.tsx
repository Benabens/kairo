"use client";

import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import type { ComponentType, ReactNode } from "react";
import { heroOf, type EntryStage, type Hero } from "./copy";

// Chaque direction est son propre morceau de JS, et sa scène un autre, chargé après l'affichage :
// la page sans `?hero=` n'en charge aucun.
const DIRECTIONS: Record<Hero, ComponentType<{ stage: EntryStage }>> = {
  1: dynamic(() => import("./hero-panneau").then((m) => m.HeroSombre)),
  2: dynamic(() => import("./hero-panneau").then((m) => m.HeroClair)),
  3: dynamic(() => import("./hero-faisceaux").then((m) => m.HeroFaisceaux)),
  4: dynamic(() => import("./hero-app").then((m) => m.HeroApp)),
};

/** Côté gauche de l'entrée : la promesse habituelle, ou la direction demandée par `?hero=`. */
export function EntryHeroSwitch({ stage, aside }: { stage: EntryStage; aside: ReactNode }) {
  const hero = heroOf(useSearchParams().get("hero"));
  if (!hero) return aside;
  const Direction = DIRECTIONS[hero];
  return <Direction stage={stage} />;
}
