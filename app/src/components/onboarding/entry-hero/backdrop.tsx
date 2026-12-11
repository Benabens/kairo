"use client";

import { useEffect, useRef, useState, type RefObject } from "react";

/** Ce que reçoit chaque scène (fonds de la connexion) ; elle renvoie son arrêt, ou null si elle ne peut pas tourner. */
export type SceneArgs = {
  canvas: HTMLCanvasElement;
  card: () => Element | null;
  text: () => Element | null;
  still: boolean;
  onFirstFrame: () => void;
};
export type Scene = (args: SceneArgs) => (() => void) | null;

function whenIdle(run: () => void): () => void {
  const w = window as Window & {
    requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  if (w.requestIdleCallback) {
    const id = w.requestIdleCallback(run, { timeout: 600 });
    return () => w.cancelIdleCallback?.(id);
  }
  const id = window.setTimeout(run, 120);
  return () => window.clearTimeout(id);
}

/**
 * Le fond d'une direction : le canevas est posé tout de suite (vide, le fond CSS tient la place),
 * la scène n'est chargée qu'une fois la page affichée et la carte utilisable. `live` passe à vrai
 * à la première image dessinée, pour un fondu sans saut.
 */
export function useBackdrop(load: () => Promise<Scene>, text: RefObject<HTMLElement | null>) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [live, setLive] = useState(false);
  useEffect(() => {
    let stop: (() => void) | null = null;
    let cancelled = false;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const cancelIdle = whenIdle(() => {
      load()
        .then((scene) => {
          if (cancelled || !canvas.current) return;
          stop = scene({
            canvas: canvas.current,
            card: () => document.querySelector(".onb-entry .login-card"),
            text: () => text.current,
            still,
            onFirstFrame: () => setLive(true),
          });
        })
        .catch(() => {}); // morceau introuvable (nouveau déploiement) : le fond CSS suffit
    });
    return () => {
      cancelled = true;
      cancelIdle();
      stop?.();
    };
    // La scène se charge une fois par montage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return { canvas, live };
}

export function Backdrop({ canvas, className }: { canvas: RefObject<HTMLCanvasElement | null>; className?: string }) {
  return <canvas ref={canvas} className={`eh-canvas ${className ?? ""}`} aria-hidden="true" />;
}
