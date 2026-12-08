"use client";

import { useRef } from "react";
import { KairoLockup } from "@/components/shell/brand";
import { Backdrop, useBackdrop } from "./backdrop";
import { ENTRY_PROMISE_MATIN, ENTRY_TITLE, type EntryStage } from "./copy";
import { HeroSteps } from "./steps";

/**
 * H · Le tri — des intitulés de stage de toutes les langues passent sous la phrase et se défont en
 * poussière ; la poussière remonte se poser dans « Le bon stage, au bon moment. », qui s'éclaire.
 * Beaucoup d'annonces, une seule phrase qui compte. Canvas 2D, chargé après l'affichage, fini en ~20 s.
 */
export function HeroTri({ stage }: { stage: EntryStage }) {
  const copy = useRef<HTMLDivElement>(null);
  const slot = useRef<HTMLParagraphElement>(null);
  const title = useRef<HTMLParagraphElement>(null);
  const { canvas, live } = useBackdrop(
    () =>
      import("./scene-tri").then((m) => (args) => m.startTri({ ...args, slot: () => slot.current, title: () => title.current })),
    copy,
  );
  return (
    <aside className="eh eh-tri" data-hero="h" data-live={live ? "" : undefined} aria-label="Kairo">
      <Backdrop canvas={canvas} />
      <KairoLockup height={24} />
      <div className="eh-tri-copy" ref={copy}>
        <p className="eh-title" ref={title}>
          {ENTRY_TITLE}
        </p>
        {/* La case où passent les intitulés : dessinés par le canevas, absents pour les lecteurs d'écran. */}
        <p className="eh-tri-slot" ref={slot} aria-hidden="true" />
        <p className="eh-promise">{ENTRY_PROMISE_MATIN}</p>
        <HeroSteps stage={stage} className="eh-steps-row" />
      </div>
    </aside>
  );
}
