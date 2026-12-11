"use client";

import { useRef, type ReactNode } from "react";
import { KairoLockup } from "@/components/shell/brand";
import { Backdrop, useBackdrop } from "./backdrop";
import { ENTRY_PROMISE_MATIN, ENTRY_STEPS, stepOf, type EntryStage, type Hero } from "./copy";
import type { Tone } from "./scene-fluide";

/**
 * Famille Handhold (directions 1, 2 et 4) : le formulaire, sobre, à gauche ; à droite un grand
 * panneau arrondi où coule un dégradé fluide grainé (scene-fluide.ts). Le titre est posé sur la
 * matière. La carte de l'app reste la même, aplatie sur la page. Le shader arrive après
 * l'affichage ; d'ici là, un dégradé CSS de la même famille tient la place.
 */
export function HeroPanneau({ stage, hero, tone, children }: { stage: EntryStage; hero: Hero; tone: Tone; children?: ReactNode }) {
  const copy = useRef<HTMLDivElement>(null);
  const { canvas, live } = useBackdrop(
    () => import("./scene-fluide").then((m) => (args) => m.startFluide({ ...args, tone })),
    copy,
  );
  const now = stepOf(stage);
  return (
    <div
      className={`eh eh-panneau eh-${tone}${children ? " eh-avec-app" : ""}`}
      data-hero={hero}
      data-live={live ? "" : undefined}
    >
      <header className="eh-head">
        <KairoLockup height={22} />
        <p className="eh-step">
          Étape {now + 1} sur {ENTRY_STEPS.length}
          <span aria-hidden="true"> · </span>
          {ENTRY_STEPS[now]}
        </p>
      </header>
      <section className="eh-panel" aria-label="Kairo">
        <Backdrop canvas={canvas} />
        <div className="eh-panel-copy" ref={copy}>
          <p className="eh-title">
            Le bon stage,
            <br />
            au bon moment.
          </p>
          {children ? null : (
            <p className="eh-promise">{ENTRY_PROMISE_MATIN}</p>
          )}
        </div>
        {children}
      </section>
    </div>
  );
}

export function HeroSombre({ stage }: { stage: EntryStage }) {
  return <HeroPanneau stage={stage} hero="1" tone="sombre" />;
}

export function HeroClair({ stage }: { stage: EntryStage }) {
  return <HeroPanneau stage={stage} hero="2" tone="clair" />;
}
