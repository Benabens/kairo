"use client";

import { AppApercu } from "./app-apercu";
import { HeroPanneau } from "./hero-panneau";
import type { EntryStage } from "./copy";

/** Direction 4 : la mise en page de la 1, et dans le panneau l'écran « Aujourd'hui » de l'app. */
export function HeroApp({ stage }: { stage: EntryStage }) {
  return (
    <HeroPanneau stage={stage} hero="4" tone="sombre">
      <AppApercu />
    </HeroPanneau>
  );
}
