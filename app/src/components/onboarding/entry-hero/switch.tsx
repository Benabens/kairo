"use client";

import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { bgOf, panelOf, type EntryStage } from "./copy";

// Chaque mise en page est son propre morceau de JS, et sa scène ou son contenu un autre : la page
// sans paramètre n'en charge aucun.
const Verre = dynamic(() => import("./hero-verre").then((m) => m.HeroVerre));
const Abo = dynamic(() => import("./hero-abo").then((m) => m.HeroAbo));

/**
 * Côté gauche de l'entrée : la promesse habituelle, ou l'option du labo. `?bg=` ne vaut que pour
 * la connexion, `?panel=` que pour l'abonnement.
 */
export function EntryHeroSwitch({ stage, aside }: { stage: EntryStage; aside: ReactNode }) {
  const params = useSearchParams();
  if (stage === "login") {
    const bg = bgOf(params.get("bg"));
    return bg ? <Verre stage={stage} bg={bg} /> : aside;
  }
  const panel = panelOf(params.get("panel"));
  return panel ? <Abo stage={stage} panel={panel} /> : aside;
}
