"use client";

/**
 * Deux volets : une liste à gauche, son contenu à droite, qui défile SEUL (choix de Ben du 14/12 :
 * « clic = le contenu remonte vers moi, jamais un saut de page »). Un clic amène la partie choisie en
 * haut du volet de droite ; en défilant, la liste suit la partie lue. La page, elle, ne bouge jamais.
 *
 * Une partie porte `data-pane-id` ; son entrée dans la liste, `data-pane-for`.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

/** La partie lue est celle dont le haut a passé cette ligne, sous le bord du volet. */
const READING_LINE = 40;
/** Au-delà, on arrive près du but d'un coup puis on glisse le reste : la durée ne dépend pas de la distance. */
const GLIDE_VIEWPORTS = 0.9;
/** Si `scrollend` n'arrive pas (navigateur ancien, rien à défiler). */
const RELEASE_MS = 900;

const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const reachable = (el: HTMLElement, top: number) => Math.max(0, Math.min(top, el.scrollHeight - el.clientHeight));

/** Fait glisser `el` jusqu'à `goal`, en arrivant toujours du bon côté. */
function glide(el: HTMLElement, goal: number, smooth: boolean) {
  if (!smooth || still()) return el.scrollTo({ top: goal, behavior: "instant" });
  const reach = el.clientHeight * GLIDE_VIEWPORTS;
  const gap = goal - el.scrollTop;
  if (Math.abs(gap) > reach) el.scrollTo({ top: goal - Math.sign(gap) * reach, behavior: "instant" });
  el.scrollTo({ top: goal, behavior: "smooth" });
}

export function usePanes({ first, place }: { first: string | null; /** Où le volet en était, gardé quand le bloc se referme. */ place: RefObject<number> }) {
  const pane = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(first);
  // Pendant un trajet demandé, la liste garde la partie visée au lieu de suivre celles qu'on traverse.
  const held = useRef<{ timer: number; goal: number } | null>(null);

  const follow = useCallback(() => {
    const el = pane.current;
    if (!el) return;
    place.current = el.scrollTop;
    if (held.current) return;
    let found: string | null = null;
    for (const part of el.querySelectorAll<HTMLElement>("[data-pane-id]")) {
      if (found !== null && part.offsetTop > el.scrollTop + READING_LINE) break;
      found = part.dataset.paneId ?? null;
    }
    if (found !== null) setCurrent(found);
  }, [place]);

  const release = useCallback((e?: Event) => {
    if (!held.current) return;
    // Le premier saut d'un long trajet finit aussi par un `scrollend` : on n'est pas arrivé.
    if (e?.type === "scrollend" && pane.current && Math.abs(pane.current.scrollTop - held.current.goal) > 2) return;
    window.clearTimeout(held.current.timer);
    held.current = null;
  }, []);

  useLayoutEffect(() => {
    if (pane.current && place.current) pane.current.scrollTop = place.current;
    follow();
  }, [follow, place]);

  useEffect(() => {
    const el = pane.current;
    if (!el) return;
    el.addEventListener("scroll", follow, { passive: true });
    // La personne reprend la main : la liste la suit tout de suite.
    const hands = ["scrollend", "wheel", "touchstart", "pointerdown"] as const;
    for (const name of hands) el.addEventListener(name, release, { passive: true });
    return () => {
      el.removeEventListener("scroll", follow);
      for (const name of hands) el.removeEventListener(name, release);
      release();
    };
  }, [follow, release]);

  // L'entrée courante reste visible dans la liste, sans faire défiler la page.
  useEffect(() => {
    const box = list.current;
    const item = current === null ? null : box?.querySelector<HTMLElement>(`[data-pane-for="${CSS.escape(current)}"]`);
    if (!box || !item) return;
    const top = item.offsetTop - box.scrollTop;
    const left = item.offsetLeft - box.scrollLeft;
    if (top < 0 || top + item.offsetHeight > box.clientHeight) box.scrollTop = item.offsetTop - box.clientHeight / 2 + item.offsetHeight / 2;
    if (left < 0 || left + item.offsetWidth > box.clientWidth) box.scrollTo({ left: item.offsetLeft - 12, behavior: still() ? "instant" : "smooth" });
  }, [current]);

  const hold = useCallback(
    (goal: number) => {
      release();
      held.current = { goal, timer: window.setTimeout(() => release(), RELEASE_MS) };
    },
    [release],
  );

  /** La partie `id` remonte en haut du volet. Au clavier : d'un coup, et le focus la suit. */
  const bring = useCallback(
    (id: string, by: "pointer" | "keyboard" = "pointer") => {
      const el = pane.current;
      const part = el?.querySelector<HTMLElement>(`[data-pane-id="${CSS.escape(id)}"]`);
      if (!el || !part) return;
      // `clientTop` : son filet du haut passe sous celui du volet, au lieu de le doubler.
      const goal = reachable(el, part.offsetTop + part.clientTop);
      hold(goal);
      setCurrent(id);
      glide(el, goal, by === "pointer");
      if (by === "keyboard") part.querySelector<HTMLElement>("[data-pane-title]")?.focus({ preventScroll: true });
    },
    [hold],
  );

  /** Un point précis du volet (un résultat de recherche) vient au tiers de sa hauteur, d'un coup. */
  const show = useCallback((target: HTMLElement) => {
    const el = pane.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const at = target.getBoundingClientRect();
    if (at.top >= box.top + 48 && at.bottom <= box.bottom - 48) return;
    el.scrollTo({ top: el.scrollTop + at.top - box.top - box.height / 3, behavior: "instant" });
  }, []);

  return { pane, list, current, bring, show };
}

/** Le geste d'un bouton de la liste : `detail` vaut 0 quand il vient du clavier. */
export const gesture = (e: { detail: number }): "pointer" | "keyboard" => (e.detail === 0 ? "keyboard" : "pointer");
