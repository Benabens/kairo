"use client";

import { useRef } from "react";
import { KairoLockup } from "@/components/shell/brand";
import { Backdrop, useBackdrop } from "./backdrop";
import { ENTRY_PROMISE_MATIN, ENTRY_TITLE, type EntryStage } from "./copy";
import { HeroSteps } from "./steps";

/**
 * F · La mise au point — le marché des stages est un bruit ; Kairo fait la mise au point. Le fond
 * est une trame grossière qui coule ; autour de la carte et sous ta souris, la trame s'affine et le
 * bruit se range en lignes nettes, comme ta file. WebGL2, chargé après l'affichage.
 */
export function HeroPoint({ stage }: { stage: EntryStage }) {
  const copy = useRef<HTMLDivElement>(null);
  const { canvas, live } = useBackdrop(() => import("./scene-point").then((m) => m.startPoint), copy);
  return (
    <aside className="eh eh-point" data-hero="f" data-live={live ? "" : undefined} aria-label="Kairo">
      <Backdrop canvas={canvas} className="eh-canvas-crisp" />
      <KairoLockup height={24} />
      <div className="eh-point-copy" ref={copy}>
        <p className="eh-title">{ENTRY_TITLE}</p>
        <p className="eh-promise">{ENTRY_PROMISE_MATIN}</p>
        <p className="eh-point-legend" aria-hidden="true">
          <span data-k="bruit">le marché</span>
          <span data-k="net">ta file</span>
        </p>
        <HeroSteps stage={stage} className="eh-steps-row" />
      </div>
    </aside>
  );
}
