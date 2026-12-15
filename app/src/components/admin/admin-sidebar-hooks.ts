"use client";

import { useEffect, useRef, useState } from "react";
import { anchorId, type AdminAnchor } from "@/lib/admin/nav";

/** Le temps laissé à une page pour arriver (lecture en cours, squelette) avant qu'on cesse de l'attendre. */
const PAGE_WAIT_MS = 10_000;

/**
 * L'ancre où l'on en est dans la page courante : la dernière dont le titre a passé le tiers haut de l'écran.
 * La page peut arriver après la barre (lecture en cours) : on attend ses titres, au plus `PAGE_WAIT_MS`
 * (une page ratée ne les montre jamais, l'observateur ne doit pas rester branché).
 */
export function useCurrentAnchor(anchors: readonly AdminAnchor[]): string | null {
  const [current, setCurrent] = useState<string | null>(null);
  useEffect(() => {
    if (anchors.length === 0) return;
    const ids = anchors.map(anchorId);
    let io: IntersectionObserver | null = null;
    let mo: MutationObserver | null = null;
    let giveUp: number | undefined;
    const measure = () => {
      let cur: string | null = null;
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= window.innerHeight * 0.35) cur = id;
      }
      setCurrent(cur);
    };
    const connect = () => {
      const els = ids.map((id) => document.getElementById(id)).filter((el): el is HTMLElement => el !== null);
      if (els.length < ids.length) return false;
      io = new IntersectionObserver(measure, { rootMargin: "0px 0px -65% 0px", threshold: [0, 1] });
      for (const el of els) io.observe(el);
      return true;
    };
    if (!connect()) {
      const stop = () => {
        mo?.disconnect();
        window.clearTimeout(giveUp);
      };
      mo = new MutationObserver(() => {
        if (connect()) stop();
      });
      mo.observe(document.body, { childList: true, subtree: true });
      giveUp = window.setTimeout(stop, PAGE_WAIT_MS);
    }
    return () => {
      io?.disconnect();
      mo?.disconnect();
      window.clearTimeout(giveUp);
      setCurrent(null);
    };
  }, [anchors]);
  return current;
}

/** Le focus est-il perdu (sur <body>, ou sur un élément que la page vient de retirer) ? */
function focusLost(): boolean {
  const a = document.activeElement;
  return !a || a === document.body || a === document.documentElement || !a.isConnected;
}

/**
 * Changer de section sans passer par un lien de la barre (G puis lettre, la palette, la feuille « Plus »
 * refermée) laisse le focus sur <body> : la tabulation suivante repartirait du haut du document. Ici, au
 * changement de chemin, si le focus est perdu, il va au titre de la nouvelle page (`tabindex="-1"`, le
 * lecteur d'écran l'annonce), une fois la page arrivée (pas sur le titre d'un squelette, que la page
 * remplace). Un focus que la personne a posé ailleurs (le lien de la barre suivi au clavier, un champ)
 * n'est jamais déplacé. Rien au premier rendu.
 */
export function useFocusAfterNav(pathname: string): void {
  // Le chemin déjà vu, pas un drapeau « premier rendu » : en développement, React rejoue l'effet au montage
  // (Strict Mode) et le second passage passerait pour une navigation.
  const seen = useRef(pathname);
  useEffect(() => {
    if (seen.current === pathname) return;
    seen.current = pathname;
    const wrap = document.querySelector(".adm-shell > .adm-wrap");
    if (!wrap) return;
    let done = false;
    const place = () => {
      if (done) return;
      if (!focusLost()) {
        // Jamais perdu, ou posé ailleurs entre-temps par la personne : on n'y touche plus.
        stop();
        return;
      }
      if (wrap.querySelector("[data-skeleton]")) return; // la page n'est pas encore là
      const title = wrap.querySelector<HTMLElement>("main h1");
      if (!title) return;
      if (!title.hasAttribute("tabindex")) title.setAttribute("tabindex", "-1");
      title.focus({ preventScroll: true });
      stop();
    };
    const mo = new MutationObserver(place);
    const giveUp = window.setTimeout(() => stop(), PAGE_WAIT_MS);
    function stop() {
      done = true;
      mo.disconnect();
      window.clearTimeout(giveUp);
    }
    mo.observe(wrap, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-skeleton"] });
    // La page est peut-être déjà rendue (zéro appel) : un essai tout de suite, après le rendu.
    const raf = requestAnimationFrame(place);
    return () => {
      cancelAnimationFrame(raf);
      stop();
    };
  }, [pathname]);
}
