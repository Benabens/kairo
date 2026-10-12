/**
 * Géométrie d'une marque : de la mesure d'une ancre à ce qui se dessine. Fonctions pures —
 * tout ce qui lit la page est lu AVANT, en une fois, par l'appelant ; rien n'est remesuré ici
 * (la largeur de l'étiquette et de la bulle est bornée, pas lue : ce serait relire la page
 * après l'avoir écrite).
 */
import { RING, TAG_HEIGHT, TAG_INSET, TAG_MAX, TIP_GAP, TIP_HEIGHT, TIP_MAX } from "./sheet";

/** Rectangle en coordonnées du document. */
export interface Box { left: number; top: number; right: number; bottom: number }

/** Ce que toutes les marques d'un passage ont en commun. */
export interface Scene {
  width: number;
  height: number;
  /** Boutons de la page : rien ne se dessine jamais par-dessus (spec § 9.5). */
  buttons: Box[];
}

/** Où et comment dessiner une marque. Les décalages sont relatifs à la boîte, posée sur l'ancre. */
export interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
  radius: string;
  /** Étiquette au-dessus du champ, ou dessous ; calée sur un bord de la boîte, à tant de px (l'autre : null). */
  below: boolean;
  left: number | null;
  right: number | null;
  /** Bulle : montrée ou non ; sous le champ, ou au-dessus ; calée comme l'étiquette. */
  open: boolean;
  tipAbove: boolean;
  tipLeft: number | null;
  tipRight: number | null;
  tipMax: number;
  /** Ce qui reste visible de la marque : `none`, ou un tracé qui évite les boutons et ce qu'un conteneur rogne. */
  clip: string;
}

/** Marge gardée entre une plaque et le bord de la page. */
const EDGE = 8;

const round = (n: number): number => Math.round(n * 100) / 100;
const meets = (a: Box, b: Box): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const within = (a: Box, b: Box): boolean => a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom;
const free = (box: Box, scene: Scene): boolean => box.top >= 0 && box.bottom <= scene.height && !scene.buttons.some((b) => meets(box, b));

/** Une plaque large de `max` au plus, calée sur un bord de l'ancre (en retrait de `inset`), toujours dans la page. */
function across(a: Box, max: number, inset: number, onRight: boolean, scene: Scene): { left: number | null; right: number | null; from: number; to: number } {
  if (onRight && a.right - inset >= max) {
    const right = Math.max(inset, a.right - scene.width);
    return { left: null, right, from: a.right - right - max, to: a.right - right };
  }
  const left = Math.min(Math.max(-RING, -a.left), scene.width - max - a.left);
  return { left, right: null, from: a.left + left, to: a.left + left + max };
}

/**
 * L'étiquette est posée SUR le bord du champ, à l'extérieur : elle ne masque jamais la valeur.
 * En haut à droite, en retrait du coin ; sur un champ étroit, à gauche ; dessous quand le haut
 * de la page n'a pas la place ou qu'un bouton s'y trouve. La bulle se tient sous le champ
 * (sous l'étiquette si elle y est), au-dessus quand le bas est pris.
 */
export function frameOf(a: Box, radius: string, open: boolean, scene: Scene, visible: Box | null): Frame {
  const tag = across(a, TAG_MAX, TAG_INSET, a.right - a.left >= TAG_MAX + 2 * TAG_INSET, scene);
  const above = { left: tag.from, right: tag.to, top: a.top - TAG_HEIGHT, bottom: a.top };
  const under = { left: tag.from, right: tag.to, top: a.bottom, bottom: a.bottom + TAG_HEIGHT };
  const below = !free(above, scene) && (free(under, scene) || above.top < 0);

  const tipMax = Math.min(TIP_MAX, scene.width - 2 * EDGE);
  const tip = across(a, tipMax, -RING, true, scene);
  const down = a.bottom + (below ? TAG_HEIGHT + 3 : TIP_GAP);
  const up = a.top - (below ? TIP_GAP : TAG_HEIGHT + 3);
  const tipAbove =
    !free({ left: tip.from, right: tip.to, top: down, bottom: down + TIP_HEIGHT }, scene) &&
    free({ left: tip.from, right: tip.to, top: up - TIP_HEIGHT, bottom: up }, scene);

  return {
    x: round(a.left), y: round(a.top), width: round(a.right - a.left), height: round(a.bottom - a.top), radius,
    below, left: tag.left, right: tag.right, open, tipAbove, tipLeft: tip.left, tipRight: tip.right, tipMax,
    clip: clipOf(a, scene, visible),
  };
}

/** Tout ce qu'une marque peut peindre autour de son ancre : liseré, étiquette, bulle. */
function reach(a: Box): Box {
  const y = TAG_HEIGHT + 3 + TIP_HEIGHT;
  return { left: a.left - TIP_MAX, top: a.top - y, right: a.right + TIP_MAX, bottom: a.bottom + y };
}

/**
 * Le tracé de ce qui reste peint, relatif à la boîte : la zone visible, trouée à l'endroit de
 * chaque bouton (remplissage pair-impair). Le calque passe au-dessus de toute la page ; sans
 * ce trou, une marque glisserait par-dessus un bouton collé en bas de la fenêtre.
 */
function clipOf(a: Box, scene: Scene, visible: Box | null): string {
  const all = reach(a);
  const outer = visible ? { left: Math.max(all.left, visible.left), top: Math.max(all.top, visible.top), right: Math.min(all.right, visible.right), bottom: Math.min(all.bottom, visible.bottom) } : all;
  const near = scene.buttons.filter((b) => meets(b, outer));
  // Un trou dans un trou se rebouche (pair-impair) : seul le plus grand compte.
  const holes = near.filter((b, i) => !near.some((o, j) => j !== i && within(b, o) && (j < i || !within(o, b))));
  if (!visible && holes.length === 0) return "none";
  if (outer.right <= outer.left || outer.bottom <= outer.top) return "inset(50%)";
  const path = [outer, ...holes].map((b) => `M${round(b.left - a.left)} ${round(b.top - a.top)}H${round(b.right - a.left)}V${round(b.bottom - a.top)}H${round(b.left - a.left)}Z`).join("");
  return `path(evenodd, "${path}")`;
}
