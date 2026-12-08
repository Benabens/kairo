"use client";

import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import type { ComponentType, ReactNode } from "react";
import { heroOf, type EntryStage, type Hero } from "./copy";

// Chaque direction est son propre morceau de JS, et sa scène un autre, chargé après l'affichage :
// la page sans `?hero=` n'en charge aucun.
const DIRECTIONS: Record<Hero, ComponentType<{ stage: EntryStage }>> = {
  e: dynamic(() => import("./hero-heure").then((m) => m.HeroHeure)),
  f: dynamic(() => import("./hero-point").then((m) => m.HeroPoint)),
  g: dynamic(() => import("./hero-fenetres").then((m) => m.HeroFenetres)),
  h: dynamic(() => import("./hero-tri").then((m) => m.HeroTri)),
};

/** Côté gauche de l'entrée : la promesse habituelle, ou la direction demandée par `?hero=`. */
export function EntryHeroSwitch({ stage, aside }: { stage: EntryStage; aside: ReactNode }) {
  const hero = heroOf(useSearchParams().get("hero"));
  if (!hero) return aside;
  const Direction = DIRECTIONS[hero];
  return <Direction stage={stage} />;
}
