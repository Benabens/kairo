/**
 * Où se pose l'étiquette d'une marque (test réel du 13/10, point 24) : jamais sur ce que la page
 * montre. Les cas sont des mises en page relevées sur de vrais formulaires — champ de 600 px
 * sous son libellé dans une colonne centrée (Greenhouse), même champ dans une fenêtre de
 * téléphone, texte d'aide sous une liste (Monzo), deux champs côte à côte.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { frameOf, tagBox, type Box, type Scene } from "./place.ts";
import { TAG_HEIGHT, TAG_MAX } from "./sheet.ts";

const box = (left: number, top: number, width: number, height: number): Box => ({ left, top, right: left + width, bottom: top + height });
const meets = (a: Box, b: Box): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const scene = (width: number, shown: Box[] = [], buttons: Box[] = []): Scene => ({ width, height: 3000, buttons, shown });

/** Un champ de 600 × 40 dans une page de 1280 px, et la dernière ligne de son libellé, qui court jusqu'à son bord droit. */
const FIELD = box(340, 500, 600, 40);
const LONG_LABEL = box(340, 476, 600, 18);
const HELP_BELOW = box(340, 546, 600, 18);

/** La boîte de l'étiquette dans la page ; null : aucune n'est posée. */
function tagOf(a: Box, s: Scene, visible: Box | null = null, width = TAG_MAX): Box | null {
  const f = frameOf(a, "6px", false, s, visible, width);
  return f.tag && tagBox(a, f.tag);
}

test("libellé long au-dessus du champ : l'étiquette se pose à droite du champ, pas sur la fin de la phrase", () => {
  const tag = tagOf(FIELD, scene(1280, [LONG_LABEL]));
  assert.ok(tag, "une étiquette est posée");
  assert.equal(meets(tag, LONG_LABEL), false);
  // À droite : collée au bord du champ, à sa hauteur.
  assert.equal(tag.left, FIELD.right);
  assert.ok(tag.top >= FIELD.top && tag.bottom <= FIELD.bottom, JSON.stringify(tag));
});

test("même sans rien autour, la place préférée est à droite du champ", () => {
  const tag = tagOf(FIELD, scene(1280));
  assert.equal(tag?.left, FIELD.right);
});

test("pas de place à droite (fenêtre étroite) : sous le champ, calée à droite", () => {
  const narrow = box(16, 500, 358, 40);
  const label = box(16, 476, 358, 18);
  const tag = tagOf(narrow, scene(390, [label]));
  assert.ok(tag);
  assert.equal(tag.top, narrow.bottom);
  assert.ok(tag.right <= narrow.right && tag.right > narrow.right - 20, JSON.stringify(tag));
  assert.ok(tag.left >= 0 && tag.right <= 390);
});

test("un autre champ à droite (deux colonnes) : l'étiquette ne passe pas dessus", () => {
  const first = box(340, 500, 290, 40);
  const second = box(650, 500, 290, 40);
  const tag = tagOf(first, scene(1280, [second]));
  assert.ok(tag);
  assert.equal(meets(tag, second), false);
  assert.equal(tag.top, first.bottom);
});

test("texte d'aide sous le champ, fenêtre étroite, libellé court : au-dessus, là où le libellé ne va pas", () => {
  const narrow = box(16, 500, 358, 40);
  const short = box(16, 476, 120, 18);
  const help = box(16, 546, 358, 18);
  const tag = tagOf(narrow, scene(390, [short, help]));
  assert.ok(tag);
  assert.equal(tag.bottom, narrow.top);
  assert.equal(meets(tag, short), false);
});

test("du texte au-dessus à droite et dessous à droite, rien à gauche : l'étiquette passe à gauche", () => {
  const narrow = box(16, 500, 358, 40);
  const tag = tagOf(narrow, scene(390, [box(200, 476, 174, 18), box(200, 546, 174, 18)]));
  assert.ok(tag);
  assert.ok(tag.right <= 200, JSON.stringify(tag));
});

test("aucune place sans recouvrir un texte : pas d'étiquette — le liseré reste seul", () => {
  const narrow = box(16, 500, 358, 40);
  const s = scene(390, [box(16, 476, 358, 18), box(16, 546, 358, 18)]);
  assert.equal(tagOf(narrow, s), null);
  // La boîte, elle, est toujours sur le champ.
  const f = frameOf(narrow, "6px", false, s, null, TAG_MAX);
  assert.deepEqual([f.x, f.y, f.width, f.height], [16, 500, 358, 40]);
});

test("la coche d'un champ relu est petite : elle trouve sa place là où une étiquette n'en a pas", () => {
  // Même champ, mêmes textes, mais 30 px libres à droite du libellé et de l'aide : trop peu pour
  // « À VÉRIFIER » (100 px), assez pour la coche (18 px) — « relu » ne se confond pas avec « sûr ».
  const narrow = box(16, 500, 358, 40);
  const s = scene(390, [box(16, 476, 320, 18), box(16, 546, 320, 18)]);
  assert.equal(tagOf(narrow, s), null);
  const tick = tagOf(narrow, s, null, TAG_HEIGHT);
  assert.ok(tick);
  assert.equal(tick.right - tick.left, TAG_HEIGHT);
  assert.ok(tick.left >= 338 && tick.right <= 390, JSON.stringify(tick));
});

test("une étiquette ne frôle pas un texte : 2 px de marge au moins", () => {
  // Un texte à 1 px sous l'emplacement de droite : trop près, l'étiquette va ailleurs.
  const side = tagOf(FIELD, scene(1280))!;
  const close = box(side.left + 10, side.bottom + 1, 60, 16);
  const tag = tagOf(FIELD, scene(1280, [close]));
  assert.ok(tag);
  assert.notEqual(tag.left, FIELD.right);
});

test("ce qui est DANS le champ, ou ce qui le contient, ne compte pas : seul ce qui est autour gêne", () => {
  const inside = box(350, 510, 200, 18); // la valeur d'une liste, le texte d'un libellé-ancre
  const behind = box(0, 0, 1280, 3000); // un décor qui couvre toute la page
  assert.equal(tagOf(FIELD, scene(1280, [inside, behind]))?.left, FIELD.right);
});

test("jamais sur un bouton, jamais hors de la page", () => {
  const button = box(FIELD.right + 4, FIELD.top, 120, 40);
  const tag = tagOf(FIELD, scene(1280, [], [button]));
  assert.ok(tag);
  assert.equal(meets(tag, button), false);
  // Champ collé en haut à droite de la page : ni à droite, ni au-dessus.
  const corner = box(1160, 0, 120, 30);
  const placed = tagOf(corner, scene(1280));
  assert.ok(placed);
  assert.ok(placed.top >= 0 && placed.right <= 1280 && placed.left >= 0, JSON.stringify(placed));
  assert.equal(placed.top, corner.bottom);
});

test("un bouton DANS le champ (flèche d'une liste, paire Oui / Non) ne chasse pas l'étiquette : elle est dehors", () => {
  // Liste d'Ashby : un bouton-flèche de 48 px au bord droit du champ, relevé avec 1 px autour comme tout bouton.
  const arrow = box(FIELD.right - 48 - 1, FIELD.top - 1, 50, 42);
  assert.equal(tagOf(FIELD, scene(1280, [], [arrow]))?.left, FIELD.right);
  // Paire Oui / Non : le champ n'est fait que de deux boutons.
  const pair = box(340, 500, 124, 44);
  const [yes, no] = [box(339, 499, 64, 46), box(401, 499, 64, 46)];
  const tag = tagOf(pair, scene(1280, [], [yes, no]));
  assert.equal(tag?.left, pair.right);
});

test("dans un conteneur à défilement : l'étiquette ne se pose pas là où il la rognerait de côté", () => {
  const panel = box(330, 400, 620, 300); // le conteneur ne laisse voir que 10 px à droite du champ
  const tag = tagOf(FIELD, scene(1280), panel);
  assert.ok(tag);
  assert.ok(tag.left >= panel.left && tag.right <= panel.right, JSON.stringify(tag));
});

test("une marque sans étiquette (champ sûr) n'en réserve aucune", () => {
  assert.equal(frameOf(FIELD, "6px", false, scene(1280), null, null).tag, null);
});

test("la boîte de l'étiquette est bornée : 18 px de haut, 100 px de large au plus", () => {
  const tag = tagOf(FIELD, scene(1280))!;
  assert.equal(tag.bottom - tag.top, TAG_HEIGHT);
  assert.equal(tag.right - tag.left, TAG_MAX);
});

test("la bulle se tient sous le champ — sous l'étiquette quand elle y est —, au-dessus quand le bas est pris", () => {
  const beside = frameOf(FIELD, "6px", true, scene(1280), null, TAG_MAX);
  assert.deepEqual([beside.tip.above, beside.tip.gap], [false, 7]);
  const narrow = box(16, 500, 358, 40);
  const under = frameOf(narrow, "6px", true, scene(390), null, TAG_MAX);
  assert.deepEqual([under.tip.above, under.tip.gap], [false, TAG_HEIGHT + 3]);
  // Un bouton sous le champ : la bulle passe au-dessus.
  const blocked = frameOf(FIELD, "6px", true, scene(1280, [], [box(340, 545, 600, 60)]), null, TAG_MAX);
  assert.equal(blocked.tip.above, true);
});

test("texte d'aide sous une liste (Monzo) : l'étiquette ne se pose pas dessus", () => {
  const tag = tagOf(FIELD, scene(1280, [LONG_LABEL, HELP_BELOW]));
  assert.ok(tag);
  assert.equal(meets(tag, HELP_BELOW), false);
  assert.equal(meets(tag, LONG_LABEL), false);
});
