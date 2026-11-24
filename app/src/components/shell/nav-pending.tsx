"use client";

/**
 * La navigation en cours, dite tout de suite (chantier fluidité, 24/11/2026) : le lien de la barre
 * latérale s'allume à l'appui et, si la page suivante tarde à s'afficher au-delà de 150 ms (lien
 * pas encore préchargé), un trait fin progresse en tête du contenu. Il se ferme quand l'adresse a
 * changé. Le squelette de `app/(shell)/loading.tsx` reste : sans lui, le routeur de Next 15.5 laisse
 * des navigations en suspens (mesuré : 5 sur 24 bloquées sans, 0 avec — docs/fluidite/RAPPORT.md).
 *
 * La barre latérale navigue dès l'appui de la souris (comme une liste de sources sur Mac) :
 * `usePressNav`. Ailleurs, le lien navigue au clic comme avant ; seul son retour est plus tôt.
 */
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

let target: string | null = null;
const listeners = new Set<() => void>();

function setTarget(next: string | null): void {
  if (target === next) return;
  target = next;
  for (const l of listeners) l();
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** L'adresse (chemin + requête) vers laquelle on navigue, ou null. */
export function usePendingTarget(): string | null {
  return useSyncExternalStore(subscribe, () => target, () => null);
}

function modified(e: MouseEvent | React.MouseEvent | React.PointerEvent): boolean {
  return e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;
}

/** L'adresse d'un lien interne vers une AUTRE page, ou null (autre site, ancre, même page, nouvel onglet). */
function pageTarget(a: HTMLAnchorElement): string | null {
  if ((a.target && a.target !== "_self") || a.hasAttribute("download")) return null;
  const url = new URL(a.href, window.location.href);
  if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return null;
  return `${url.pathname}${url.search}`;
}

/**
 * Naviguer à l'appui (souris, bouton principal, sans touche) : ~100 ms gagnées sur chaque clic, et
 * le lien répond au moment où on le presse. Le clic qui suit ne renavigue pas. Au doigt, au clavier
 * ou avec une touche (nouvel onglet), le lien garde son comportement.
 */
export function usePressNav(href: string): {
  onPointerDown: (e: React.PointerEvent<HTMLAnchorElement>) => void;
  onClick: (e: React.MouseEvent<HTMLAnchorElement>) => void;
} {
  const router = useRouter();
  const pressedAt = useRef(0);
  return {
    onPointerDown(e) {
      if (e.pointerType !== "mouse" || modified(e)) return;
      const to = pageTarget(e.currentTarget);
      if (!to) return;
      pressedAt.current = e.timeStamp;
      setTarget(to);
      router.push(href);
    },
    onClick(e) {
      // Le relâchement du même appui : la navigation est déjà partie.
      if (pressedAt.current && e.timeStamp - pressedAt.current < 1500) {
        pressedAt.current = 0;
        e.preventDefault();
      }
    },
  };
}

type Bar = "idle" | "run" | "done";
const SHOW_AFTER_MS = 150;
const GIVE_UP_MS = 10_000;

/** Le trait de progression, en tête du contenu ; et l'écoute des clics de lien de toute l'app. */
export function NavPending() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const pending = usePendingTarget();
  const [bar, setBar] = useState<Bar>("idle");
  const startedAt = useRef(0);

  // Un clic sur un lien vers une autre page : retenu avant que Next ne le traite (phase de capture).
  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (modified(e)) return;
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (!(a instanceof HTMLAnchorElement)) return;
      const to = pageTarget(a);
      if (!to) return;
      setTarget(to);
      // Un lien qui ouvre une fenêtre sur place (fiche d'offre) réécrit l'adresse lui-même, aussitôt :
      // ce n'est pas une navigation, rien à attendre.
      requestAnimationFrame(() => {
        if (`${window.location.pathname}${window.location.search}` === to) setTarget(null);
      });
    }
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  // L'adresse a changé : arrivé.
  useEffect(() => setTarget(null), [pathname, search]);

  useEffect(() => {
    if (pending) {
      startedAt.current = performance.now();
      setBar("run");
      const t = window.setTimeout(() => setTarget(null), GIVE_UP_MS);
      return () => window.clearTimeout(t);
    }
    // Fini avant d'avoir été montré : rien à fermer.
    if (performance.now() - startedAt.current < SHOW_AFTER_MS) {
      setBar("idle");
      return;
    }
    setBar((b) => (b === "run" ? "done" : b));
    const t = window.setTimeout(() => setBar("idle"), 220);
    return () => window.clearTimeout(t);
  }, [pending]);

  return <div className="nav-progress" data-state={bar} aria-hidden="true" />;
}
