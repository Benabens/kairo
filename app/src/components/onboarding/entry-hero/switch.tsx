"use client";

import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import type { ComponentType, ReactNode } from "react";
import { heroOf, type EntryStage, type Hero } from "./copy";

// Chaque direction est son propre morceau de JS : la page sans `?hero=` n'en charge aucune.
const DIRECTIONS: Record<Hero, ComponentType<{ stage: EntryStage }>> = {
  a: dynamic(() => import("./hero-fil").then((m) => m.HeroFil)),
  b: dynamic(() => import("./hero-flux").then((m) => m.HeroFlux)),
  c: dynamic(() => import("./hero-mot").then((m) => m.HeroMot)),
  d: dynamic(() => import("./hero-regle").then((m) => m.HeroRegle)),
};

/** Côté gauche de l'entrée : la promesse habituelle, ou la direction demandée par `?hero=`. */
export function EntryHeroSwitch({ stage, aside }: { stage: EntryStage; aside: ReactNode }) {
  const hero = heroOf(useSearchParams().get("hero"));
  if (!hero) return aside;
  const Direction = DIRECTIONS[hero];
  return <Direction stage={stage} />;
}
