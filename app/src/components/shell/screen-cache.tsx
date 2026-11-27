"use client";

/**
 * Le cache des écrans, côté navigateur (chantier fluidité, tour 2) : il se vide à chaque écriture du
 * compte (lib/screen-cache.ts), et se remplit à l'approche d'un lien. Monté par le layout racine :
 * les écritures faites hors du shell (Capture rapide, accueil) le vident aussi.
 *
 * Précharger un écran entier quand on s'apprête à l'ouvrir. Next ne précharge d'un écran dynamique
 * que son squelette ; ici on lit l'écran complet, gardé 30 s (`staleTimes`, vidé par toute écriture),
 * et le clic l'affiche sans attendre le serveur.
 * - Pointeur posé `INTENT_MS` ou focus clavier sur un lien de navigation (barre latérale, onglets :
 *   tout lien d'un `<nav>`). Passer dessus ne suffit pas, pour ne pas lire chaque écran traversé.
 * - Appui sur n'importe quel lien vers une autre page : elle part au relâchement, autant la lire
 *   dès maintenant. Les autres liens (rangées d'une liste, liens du contenu) ne se lisent pas au
 *   survol : chaque rangée survolée coûterait un écran complet à la base.
 * Un écran déjà préchargé n'est pas relu (Next garde l'entrée).
 */
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { PrefetchKind } from "next/dist/client/components/router-reducer/router-reducer-types";
import { modifiedClick } from "@/lib/click";
import { watchAccountWrites } from "@/lib/screen-cache";
import { pageTarget } from "./nav-pending";

/** Le temps posé sur un lien avant de lire son écran : un passage ne coûte rien, une intention oui. */
const INTENT_MS = 80;

/** L'écran d'un lien interne vers une autre page (d'un `<nav>` seulement, si `navOnly`), ou null. */
function linkTarget(el: EventTarget | null, navOnly: boolean): string | null {
  const a = (el as Element | null)?.closest?.(navOnly ? "nav a[href]" : "a[href]");
  return a instanceof HTMLAnchorElement ? pageTarget(a) : null;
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
      if (e.pointerType !== "touch") aim(linkTarget(e.target, true));
    }
    // Appui (doigt compris) : la page part au relâchement.
    function onPointerDown(e: PointerEvent) {
      const href = linkTarget(e.target, false);
      if (href && !modifiedClick(e)) prefetch(href);
    }
    function onFocusIn(e: FocusEvent) {
      aim(linkTarget(e.target, true));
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
