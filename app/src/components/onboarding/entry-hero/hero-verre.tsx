"use client";

import { useRef } from "react";
import { KairoLockup } from "@/components/shell/brand";
import { Backdrop, useBackdrop, type Scene } from "./backdrop";
import { ENTRY_PROMISE_MATIN, ENTRY_STEPS, stepOf, type Bg, type EntryStage } from "./copy";

// Une scène par fond, chacune son morceau de JS, chargé après l'affichage.
const SCENES: Record<Bg, () => Promise<Scene>> = {
  1: () => import("./scene-lame").then((m) => m.startLame),
  2: () => import("./scene-prisme").then((m) => m.startPrisme),
  3: () => import("./scene-aurore").then((m) => m.startAurore),
  4: () => import("./scene-filets").then((m) => m.startFilets),
  5: () => import("./scene-cannele").then((m) => m.startCannele),
};

/**
 * Connexion, round 4 : la carte en verre à gauche, le titre à droite, et un fond plein écran qui
 * change seul (`?bg=1..5`). La carte s'affiche tout de suite ; le fond arrive après, en fondu, sur
 * un aplat de la même nuit.
 */
export function HeroVerre({ stage, bg }: { stage: EntryStage; bg: Bg }) {
  const copy = useRef<HTMLDivElement>(null);
  const { canvas, live } = useBackdrop(SCENES[bg], copy);
  const now = stepOf(stage);
  return (
    <div className="eh eh-verre" data-bg={bg} data-live={live ? "" : undefined}>
      <Backdrop canvas={canvas} className="eh-canvas-page" />
      <header className="eh-head">
        <KairoLockup height={22} />
        <p className="eh-step">
          Étape {now + 1} sur {ENTRY_STEPS.length}
          <span aria-hidden="true"> · </span>
          {ENTRY_STEPS[now]}
        </p>
      </header>
      <div className="eh-copy" ref={copy}>
        <p className="eh-title">
          Le bon stage,
          <br />
          au bon moment.
        </p>
        <p className="eh-promise">{ENTRY_PROMISE_MATIN}</p>
      </div>
    </div>
  );
}
