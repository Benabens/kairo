"use client";

import { useRef } from "react";
import { KairoLockup } from "@/components/shell/brand";
import { Backdrop, useBackdrop } from "./backdrop";
import { ENTRY_PROMISE_MATIN, ENTRY_STEPS, stepOf, type EntryStage } from "./copy";

/**
 * Direction 3 (famille Raycast) : page noire, le titre et la carte au centre, et derrière eux de
 * grands faisceaux de lumière en diagonale, grainés sur les bords, qui respirent lentement
 * (scene-faisceaux.ts, plein écran, chargé après l'affichage).
 */
export function HeroFaisceaux({ stage }: { stage: EntryStage }) {
  const copy = useRef<HTMLDivElement>(null);
  const { canvas, live } = useBackdrop(() => import("./scene-faisceaux").then((m) => m.startFaisceaux), copy);
  const now = stepOf(stage);
  return (
    <div className="eh eh-faisceaux" data-hero="3" data-live={live ? "" : undefined}>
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
