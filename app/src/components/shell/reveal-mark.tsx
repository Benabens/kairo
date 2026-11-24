"use client";

import { useLayoutEffect, useRef } from "react";

/**
 * Posé dans le squelette de chargement (`app/(shell)/loading.tsx`) : quand la page le remplace, son
 * conteneur le sait (`data-revealed` sur `.page-transition`) et la page arrive en fondu au lieu de
 * surgir (globals.css). Une page déjà prête (préchargée) n'a pas de squelette : seule l'entrée de
 * page joue, jamais deux fondus l'un sur l'autre. Le nettoyage d'un effet de mise en page passe
 * avant le premier affichage de la page : le fondu part de la première image.
 */
export function RevealMark() {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const box = ref.current?.closest<HTMLElement>(".page-transition");
    return () => {
      if (box) box.dataset.revealed = "";
    };
  }, []);
  return <span ref={ref} hidden />;
}
