"use client";

import { useEffect, useRef } from "react";
import { VerreFrame } from "./frame";

/**
 * Option 4 : l'emplacement d'un visuel que Ben génère (prompts : docs/plans/entree-hero-prompts-visuels.md).
 * Pour le poser : déposer le ou les fichiers dans `app/public/entree/`, puis remplir cette ligne, par exemple
 * `{ image: "/entree/visuel.webp", video: "/entree/visuel.mp4" }`. L'image seule suffit ; avec une vidéo, elle
 * sert d'attente, et de visuel en mouvement réduit.
 */
const VISUEL: { image?: string; video?: string } = {};

export function HeroVisuel() {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) video.current?.play().catch(() => {});
  }, []);
  const empty = !VISUEL.image && !VISUEL.video;
  return (
    <VerreFrame bg="4">
      <div className="eh-full eh-slot" data-empty={empty ? "" : undefined}>
        {VISUEL.video ? (
          <video ref={video} src={VISUEL.video} poster={VISUEL.image} muted loop playsInline preload="metadata" aria-hidden="true" />
        ) : VISUEL.image ? (
          // eslint-disable-next-line @next/next/no-img-element -- fichier local déjà à la bonne taille
          <img src={VISUEL.image} alt="" fetchPriority="high" decoding="async" />
        ) : (
          <p className="eh-slot-note">
            <b>Emplacement du visuel, en attente</b>
            <span>Image WebP 2560 × 1600, ou vidéo de 6 s en boucle</span>
          </p>
        )}
      </div>
    </VerreFrame>
  );
}
