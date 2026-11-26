"use client";

/**
 * La navigation en cours, dite tout de suite (chantier fluidité, 24/11/2026) : le lien de la barre
 * latérale s'allume dès l'appui et, si la page suivante tarde à s'afficher au-delà de
 * `--t-progress-delay` (lien pas encore préchargé), un trait fin progresse en tête du contenu. Il se
 * ferme quand l'adresse a changé. Le squelette de `app/(shell)/loading.tsx` reste : sans lui, le
 * routeur de Next 15.5 laisse des navigations en suspens (mesuré : 5 sur 24 bloquées sans, 0 avec —
 * docs/fluidite/RAPPORT.md).
 *
 * La navigation part au relâchement, comme partout (WCAG 2.5.2) : l'appui allume le lien, un appui
 * relâché ailleurs ou glissé l'éteint, rien n'est parti.
 */
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { modifiedClick } from "@/lib/click";
import { noteNavigation } from "@/lib/screen-cache";

let target: string | null = null;
const listeners = new Set<() => void>();

function setTarget(next: string | null): void {
  if (target === next) return;
  target = next;
  noteNavigation(next !== null);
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

/**
 * L'adresse (chemin + requête) d'un lien interne vers une AUTRE page, ou null : autre site, ancre,
 * même adresse, nouvel onglet, lien qui change l'adresse sur place (`data-in-place` : la fiche
 * d'offre, un filtre de l'Entraînement). Un onglet `?type=` de la même page est une autre page.
 */
export function pageTarget(a: HTMLAnchorElement): string | null {
  if ((a.target && a.target !== "_self") || a.hasAttribute("download") || a.hasAttribute("data-in-place")) return null;
  const url = new URL(a.href, window.location.href);
  const to = `${url.pathname}${url.search}`;
  if (url.origin !== window.location.origin || to === `${window.location.pathname}${window.location.search}`) return null;
  return to;
}

/**
 * Allumer le lien à l'appui (souris ou stylet, bouton principal, sans touche) : il répond au moment
 * où on le presse. Le clic, au relâchement, navigue comme d'habitude ; relâché hors du lien, ou
 * glissé, il n'y a pas de clic : le lien s'éteint.
 */
export function onPressLight(e: React.PointerEvent<HTMLAnchorElement>): void {
  if (e.pointerType === "touch" || modifiedClick(e)) return;
  const a = e.currentTarget;
  const to = pageTarget(a);
  if (!to) return;
  setTarget(to);
  const settle = (ev: Event) => {
    for (const type of SETTLE) window.removeEventListener(type, settle, true);
    const onLink = ev.type === "pointerup" && ev.target instanceof Node && a.contains(ev.target);
    if (!onLink && target === to) setTarget(null);
  };
  for (const type of SETTLE) window.addEventListener(type, settle, true);
}
const SETTLE = ["pointerup", "pointercancel", "dragstart"] as const;

type Bar = "idle" | "run" | "done";
const GIVE_UP_MS = 10_000;

/** `--t-progress-delay` (tokens.css), en millisecondes : en deçà, le trait n'a pas été montré. */
function showDelay(): number {
  const v = getComputedStyle(document.documentElement).getPropertyValue("--t-progress-delay");
  return Number.parseFloat(v) || 0;
}

/** Le trait de progression, en tête du contenu ; et l'écoute des clics de lien de toute l'app. */
export function NavPending() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const pending = usePendingTarget();
  const [bar, setBar] = useState<Bar>("idle");
  const startedAt = useRef(0);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Un clic sur un lien vers une autre page : retenu avant que Next ne le traite (phase de capture).
    function onClick(e: MouseEvent) {
      if (modifiedClick(e)) return;
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (!(a instanceof HTMLAnchorElement)) return;
      const to = pageTarget(a);
      if (to) setTarget(to);
    }
    // Un appui hors de tout lien : un clic de lien annulé par son propre geste (rien n'est parti) ne
    // laisse pas le trait courir jusqu'à l'abandon.
    function onPointerDown(e: PointerEvent) {
      if (!(e.target as Element | null)?.closest?.("a[href]")) setTarget(null);
    }
    document.addEventListener("click", onClick, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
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
    // Fini avant d'avoir été montré : rien à fermer. Sinon il se complète depuis là où il en est,
    // puis s'efface (CSS `nav-done`).
    const el = barRef.current;
    if (el) {
      const now = getComputedStyle(el, "::before");
      el.style.setProperty("--bar-from-scale", String(now.transform === "none" ? 0 : new DOMMatrixReadOnly(now.transform).a));
      el.style.setProperty("--bar-from-opacity", now.opacity);
    }
    setBar((b) => (b === "run" && performance.now() - startedAt.current >= showDelay() ? "done" : "idle"));
  }, [pending]);

  return (
    <div
      ref={barRef}
      className="nav-progress"
      data-state={bar}
      aria-hidden="true"
      onAnimationEnd={(e) => {
        if (e.animationName === "nav-done") setBar("idle");
      }}
    />
  );
}
