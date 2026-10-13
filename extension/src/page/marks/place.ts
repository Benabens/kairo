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
  /**
   * Ce que la page MONTRE autour des champs : lignes de texte, contrôles, autres champs marqués,
   * étiquettes déjà posées. Une étiquette ne le recouvre jamais (test réel du 13/10, point 24 :
   * posée sur la fin d'un libellé long, on ne lisait plus la question).
   */
  shown: Box[];
}

/** Une étiquette : où elle se tient, son haut, et le bord de la boîte sur lequel elle est calée, à tant de px (l'autre : null). */
export interface Tag {
  at: "beside" | "under" | "over";
  top: number;
  left: number | null;
  right: number | null;
  /** La largeur qu'elle peut prendre au plus (une étiquette de texte, ou la coche) : bornée, pas lue. */
  width: number;
}

/** Où et comment dessiner une marque. Les décalages sont relatifs à la boîte, posée sur l'ancre. */
export interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
  radius: string;
  /** null : marque sans étiquette, ou aucune place où la poser sans rien recouvrir — le liseré reste seul. */
  tag: Tag | null;
  /** Bulle : montrée ou non ; sous le champ ou au-dessus, à `gap` px de son bord ; calée comme une étiquette. */
  open: boolean;
  tip: { above: boolean; gap: number; left: number | null; right: number | null; max: number };
  /** Ce qui reste visible de la marque : `none`, ou un tracé qui évite les boutons et ce qu'un conteneur rogne. */
  clip: string;
}

/** Marge gardée entre une plaque et le bord de la page. */
const EDGE = 8;
/** Marge gardée entre une étiquette et ce que la page montre : elle ne le frôle pas non plus. */
const PAD = 2;
/** À droite d'un champ haut (zone de texte, groupe de cases), l'étiquette se tient à hauteur de sa première ligne. */
const BESIDE_DROP = 11;

const round = (n: number): number => Math.round(n * 100) / 100;
export const meets = (a: Box, b: Box): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
/** Ce que deux rectangles ont en commun — vide (droite ≤ gauche, bas ≤ haut) s'ils ne se touchent pas. */
export const shared = (a: Box, b: Box): Box => ({ left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) });
/** Un rectangle agrandi de `by` px sur chaque bord. */
const grown = (b: Box, by: number): Box => ({ left: b.left - by, top: b.top - by, right: b.right + by, bottom: b.bottom + by });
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
 * Les places d'une étiquette, de la préférée à la dernière. Toutes sont HORS du champ, collées à
 * son bord — elle ne masque jamais la valeur : à droite du champ, à sa hauteur ; dessous (calée
 * à droite, puis à gauche) ; dessus (de même).
 */
function spots(a: Box, scene: Scene, max: number): Tag[] {
  const [width, height] = [a.right - a.left, a.bottom - a.top];
  const edges = [across(a, max, TAG_INSET, width >= max + 2 * TAG_INSET, scene), across(a, max, TAG_INSET, false, scene)];
  const along = (at: "under" | "over", top: number): Tag[] => edges.map((e) => ({ at, top, left: e.left, right: e.right, width: max }));
  return [{ at: "beside", top: Math.min((height - TAG_HEIGHT) / 2, BESIDE_DROP), left: width, right: null, width: max }, ...along("under", height), ...along("over", -TAG_HEIGHT)];
}

/** La place qu'une étiquette occupe dans la page — sa largeur est bornée, pas lue. */
export function tagBox(a: Box, tag: Tag): Box {
  const left = tag.left !== null ? a.left + tag.left : a.right - (tag.right ?? 0) - tag.width;
  return { left, top: a.top + tag.top, right: left + tag.width, bottom: a.top + tag.top + TAG_HEIGHT };
}

/** Tout ce qu'une étiquette peut occuper autour de son ancre, marge comprise : ce qui est plus loin ne la gêne jamais. */
export function tagReach(a: Box): Box {
  return { left: a.left - TAG_MAX - PAD, top: a.top - TAG_HEIGHT - PAD, right: a.right + TAG_MAX + PAD, bottom: a.bottom + TAG_HEIGHT + PAD };
}

/**
 * La première place où l'étiquette ne recouvre RIEN : ni un bouton, ni ce que la page montre
 * (à `PAD` px près), ni le dehors de la page ; et pas là où un conteneur à défilement la
 * rognerait de côté. Ce qui est dans le champ, ou ce qui le contient (un décor), n'est pas
 * « autour » de lui. Aucune place : pas d'étiquette — mieux vaut le liseré seul qu'une question illisible.
 */
function tagOf(a: Box, scene: Scene, visible: Box | null, max: number): Tag | null {
  const around = scene.shown.filter((b) => !within(b, a) && !within(a, b));
  // Un bouton du champ lui-même (la flèche d'une liste, une paire Oui / Non) est relevé avec son
  // pixel de garde, arrondi au pixel entier : il dépasse du champ de 2 px au plus. L'étiquette,
  // dehors, ne le touche pas pour autant.
  const own = grown(a, 2);
  const buttons = scene.buttons.filter((b) => !within(b, own));
  return spots(a, scene, max).find((tag) => {
    const box = tagBox(a, tag);
    if (box.left < 0 || box.right > scene.width || box.top < 0 || box.bottom > scene.height) return false;
    if (visible && (box.left < visible.left || box.right > visible.right)) return false;
    const kept = grown(box, PAD);
    return !buttons.some((b) => meets(box, b)) && !around.some((b) => meets(kept, b));
  }) ?? null;
}

/**
 * De la mesure d'une ancre à ce qui se dessine. `tagWidth` : la largeur que peut prendre ce que
 * la marque montre à côté du champ — `TAG_MAX` pour « À VÉRIFIER » et « À TOI », `TAG_HEIGHT`
 * pour la coche d'un champ relu (carrée), null quand elle ne montre rien. La bulle se tient sous
 * le champ (sous l'étiquette si elle y est), au-dessus quand le bas est pris.
 */
export function frameOf(a: Box, radius: string, open: boolean, scene: Scene, visible: Box | null, tagWidth: number | null): Frame {
  const tag = tagWidth === null ? null : tagOf(a, scene, visible, tagWidth);

  const tipMax = Math.min(TIP_MAX, scene.width - 2 * EDGE);
  const tip = across(a, tipMax, -RING, true, scene);
  const down = tag?.at === "under" ? TAG_HEIGHT + 3 : TIP_GAP;
  const up = tag?.at === "over" ? TAG_HEIGHT + 3 : TIP_GAP;
  const above =
    !free({ left: tip.from, right: tip.to, top: a.bottom + down, bottom: a.bottom + down + TIP_HEIGHT }, scene) &&
    free({ left: tip.from, right: tip.to, top: a.top - up - TIP_HEIGHT, bottom: a.top - up }, scene);

  return {
    x: round(a.left), y: round(a.top), width: round(a.right - a.left), height: round(a.bottom - a.top), radius,
    tag, open, tip: { above, gap: above ? up : down, left: tip.left, right: tip.right, max: tipMax },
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
  const outer = visible ? shared(all, visible) : all;
  const near = scene.buttons.filter((b) => meets(b, outer));
  // Un trou dans un trou se rebouche (pair-impair) : seul le plus grand compte.
  const holes = near.filter((b, i) => !near.some((o, j) => j !== i && within(b, o) && (j < i || !within(o, b))));
  if (!visible && holes.length === 0) return "none";
  if (outer.right <= outer.left || outer.bottom <= outer.top) return "inset(50%)";
  const path = [outer, ...holes].map((b) => `M${round(b.left - a.left)} ${round(b.top - a.top)}H${round(b.right - a.left)}V${round(b.bottom - a.top)}H${round(b.left - a.left)}Z`).join("");
  return `path(evenodd, "${path}")`;
}
