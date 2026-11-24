"use client";

/**
 * Le cache des écrans, côté shell (chantier fluidité, tour 2) : il se vide à chaque écriture du
 * compte (lib/screen-cache.ts), et se remplit à l'approche d'un lien.
 *
 * Précharger un écran entier quand on s'apprête à l'ouvrir : pointeur
 * posé sur un lien de navigation (barre latérale, onglets : tout lien d'un `<nav>`), focus clavier,
 * ou appui. Next ne précharge d'un écran dynamique que son squelette ; ici on lit l'écran complet,
 * gardé 30 s (`staleTimes`, vidé par toute écriture : lib/screen-cache.ts), et le clic l'affiche
 * sans attendre le serveur.
 *
 * Passer sur un lien ne suffit pas : il faut s'y poser `INTENT_MS`, pour ne pas lire chaque écran
 * que le pointeur traverse. Un écran déjà préchargé n'est pas relu (Next garde l'entrée).
 */
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { PrefetchKind } from "next/dist/client/components/router-reducer/router-reducer-types";
import { modifiedClick } from "@/lib/click";
import { watchAccountWrites } from "@/lib/screen-cache";

/** Le temps posé sur un lien avant de lire son écran : un passage ne coûte rien, une intention oui. */
const INTENT_MS = 80;

/** L'écran d'un lien de navigation interne vers une autre page, ou null. */
function intentTarget(el: EventTarget | null): string | null {
  const a = (el as Element | null)?.closest?.("nav a[href]");
  if (!(a instanceof HTMLAnchorElement) || (a.target && a.target !== "_self") || a.hasAttribute("download")) return null;
  const url = new URL(a.href, window.location.href);
  if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return null;
  return `${url.pathname}${url.search}`;
}

export function ScreenCache() {
  const router = useRouter();

  useEffect(() => watchAccountWrites(process.env.NEXT_PUBLIC_SUPABASE_URL), []);

  useEffect(() => {
    let timer: number | undefined;
    let aimed: string | null = null;
    const prefetch = (href: string) => router.prefetch(href, { kind: PrefetchKind.FULL });
    // Pointeur ou focus posé : lu après `INTENT_MS` s'il y est encore (d'un enfant du lien à
    // l'autre, l'attente continue).
    function aim(href: string | null) {
      if (href === aimed) return;
      aimed = href;
      window.clearTimeout(timer);
      if (href) timer = window.setTimeout(() => prefetch(href), INTENT_MS);
    }

    function onPointerOver(e: PointerEvent) {
      if (e.pointerType !== "touch") aim(intentTarget(e.target));
    }
    // Appui (doigt compris) : la page part au relâchement, autant commencer à la lire maintenant.
    function onPointerDown(e: PointerEvent) {
      const href = intentTarget(e.target);
      if (href && !modifiedClick(e)) prefetch(href);
    }
    function onFocusIn(e: FocusEvent) {
      aim(intentTarget(e.target));
    }

    document.addEventListener("pointerover", onPointerOver, { passive: true });
    document.addEventListener("pointerdown", onPointerDown, { passive: true, capture: true });
    document.addEventListener("focusin", onFocusIn);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointerover", onPointerOver);
      document.removeEventListener("pointerdown", onPointerDown, { capture: true });
      document.removeEventListener("focusin", onFocusIn);
    };
  }, [router]);

  return null;
}
