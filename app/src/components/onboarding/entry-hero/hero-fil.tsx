"use client";

import { useEffect, useRef, useState } from "react";
import { KairoLockup } from "@/components/shell/brand";
import { ENTRY_PROMISE, ENTRY_STEPS, ENTRY_TITLE, stepOf, type EntryStage } from "./copy";

/**
 * A · Le fil — la scène de la landing, en léger : une lame d'acier noir traverse la page, la bille
 * dorée s'y tient en équilibre sur l'étape en cours. Les quatre temps sont des graduations de la lame.
 * Rendu serveur : une lame et une bille en CSS, immobiles. Le moteur (Canvas 2D maison, aucun
 * moteur 3D) arrive après le premier affichage, quand le navigateur est libre, et prend le relais.
 */
export function HeroFil({ stage }: { stage: EntryStage }) {
  const now = stepOf(stage);
  const sceneRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const stepsRef = useRef<HTMLOListElement>(null);
  const [live, setLive] = useState(false);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let stop: (() => void) | undefined;
    let cancelled = false;
    const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 120));
    const cancelIdle = window.cancelIdleCallback ?? window.clearTimeout;
    const handle = idle(() => {
      void import("./fil-engine").then(({ startFil }) => {
        const scene = sceneRef.current;
        const canvas = canvasRef.current;
        const rail = railRef.current;
        const steps = stepsRef.current;
        if (cancelled || !scene || !canvas || !rail || !steps) return;
        stop = startFil({ scene, canvas, rail, steps, step: now, onFirstFrame: () => setLive(true) });
      });
    });
    return () => {
      cancelled = true;
      cancelIdle(handle as number);
      stop?.();
    };
  }, [now]);

  return (
    <aside className="eh eh-fil" data-hero="a" data-live={live ? "" : undefined} aria-label="Kairo">
      <div className="eh-fil-scene" ref={sceneRef} aria-hidden="true">
        <canvas ref={canvasRef} />
      </div>
      <KairoLockup height={24} />
      <p className="eh-title">{ENTRY_TITLE}</p>
      <p className="eh-promise">{ENTRY_PROMISE}</p>
      <div className="eh-fil-rail" ref={railRef} aria-hidden="true">
        <span className="eh-fil-ball" style={{ "--eh-step": now } as React.CSSProperties} />
      </div>
      <ol className="eh-fil-steps" ref={stepsRef} aria-label="Ce qui t'attend">
        {ENTRY_STEPS.map((label, i) => (
          <li
            key={label}
            data-state={i < now ? "done" : i === now ? "now" : "next"}
            aria-current={i === now ? "step" : undefined}
          >
            <b>{i + 1}</b>
            <span>{label}</span>
          </li>
        ))}
      </ol>
    </aside>
  );
}
