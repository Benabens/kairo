"use client";

import { useEffect, useRef, useState } from "react";
import { KairoLockup } from "@/components/shell/brand";
import { Backdrop, useBackdrop } from "./backdrop";
import { ENTRY_TITLE, PASSES, hhmm, localMinutes, type EntryStage } from "./copy";
import { HeroSteps } from "./steps";

/**
 * G · Les fenêtres — chaque matin, Kairo lit les pages carrières à ta place : une ville avant le jour
 * dont les fenêtres s'allument et s'éteignent comme des pages lues ; quelques-unes, d'une lumière
 * froide, restent allumées. L'heure affichée est la vraie (kairo-scan), à l'heure de la personne.
 */
export function HeroFenetres({ stage }: { stage: EntryStage }) {
  const copy = useRef<HTMLDivElement>(null);
  const [lecture, setLecture] = useState<string | null>(null);
  useEffect(() => setLecture(hhmm(localMinutes(PASSES.lecture))), []);
  const { canvas, live } = useBackdrop(() => import("./scene-fenetres").then((m) => m.startFenetres), copy);
  return (
    <aside className="eh eh-fenetres" data-hero="g" data-live={live ? "" : undefined} aria-label="Kairo">
      <Backdrop canvas={canvas} />
      <KairoLockup height={24} />
      <div className="eh-fenetres-copy" ref={copy}>
        <p className="eh-title">{ENTRY_TITLE}</p>
        <p className="eh-promise">
          Chaque matin à <b>{lecture ?? "  :  "}</b>, Kairo lit les pages
          carrières à ta place et ne garde allumées que les offres qui te ressemblent. Rien ne part sans toi.
        </p>
        <HeroSteps stage={stage} className="eh-steps-row" />
      </div>
    </aside>
  );
}
