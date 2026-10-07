/**
 * Dessin des marques : couleurs et feuille de style de la racine fantôme (spec § 9.3,
 * « lisible par tous »). Couleurs de Kairo (`app/src/styles/tokens.css`) figées en sRGB : la
 * page hôte n'a pas nos variables.
 *
 * Tout liseré a DEUX tons accolés dont le contraste mutuel dépasse 9:1. Pour un fond de
 * luminance quelconque, l'un des deux fait donc au moins 3:1 contre lui (3 × 3 = 9) : le
 * liseré se voit sur une page claire, sombre, ou sur une image — sans connaître le fond.
 */
export const NIGHT = "#0a0b0e"; // --bg-app
export const INK = "#edeef2"; // --ink
export const AMBER = "#ecad59"; // --warn : le seul signal, pour « à vérifier » et « à toi »

/** Ce que le liseré, l'étiquette et la bulle occupent AUTOUR de l'ancre (px). */
export const RING = 4;
export const TAG_HEIGHT = 18;
/** Borne de la largeur d'une étiquette, et son retrait depuis le coin du champ. */
export const TAG_MAX = 100;
export const TAG_INSET = 10;

/** Bornes de la bulle : une ligne quand la page a la largeur, deux sinon. */
export const TIP_MAX = 440;
export const TIP_HEIGHT = 52;
export const TIP_GAP = RING + 3;

export const LABELS = { check: "À VÉRIFIER", failed: "À TOI" } as const;
export const TIP = "Proposé par Kairo, pas encore relu. Clique pour voir d'où ça vient.";

const FONT = `ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;

/**
 * L'état ne repose jamais sur la couleur seule : épaisseur (2 px / 4 px), trait plein ou
 * tirets, étiquette, coche. Aucune animation, aucun clic capté — `!important` partout où une
 * règle plus précise pourrait les rétablir par erreur.
 */
export const SHEET = `
* { box-sizing: border-box; pointer-events: none !important; transition: none !important; animation: none !important; forced-color-adjust: none; }
.m { position: absolute; margin: 0; }
.m[hidden] { display: none; }
.m[data-state="sure"], .m[data-state="reviewed"] { box-shadow: 0 0 0 1px ${INK}, 0 0 0 2px ${NIGHT}; }
.m[data-state="check"], .m[data-state="failed"] { box-shadow: 0 0 0 ${RING}px ${NIGHT}; outline: 2px solid ${AMBER}; outline-offset: 1px; }
.m[data-state="failed"] { outline-style: dashed; }
.tag {
  position: absolute; z-index: 1; bottom: 100%; display: none; height: ${TAG_HEIGHT}px; max-width: ${TAG_MAX}px; padding: 0 6px; overflow: hidden;
  border: 1px solid ${NIGHT}; border-radius: 4px; background: ${AMBER}; color: ${NIGHT};
  font: 600 11px/16px ${FONT}; letter-spacing: 0.06em; white-space: nowrap;
}
.m[data-tag="below"] .tag { top: 100%; bottom: auto; }
.m[data-state="check"] .tag, .m[data-state="failed"] .tag { display: block; }
.m[data-state="reviewed"] .tag { display: grid; place-items: center; width: ${TAG_HEIGHT}px; padding: 0; border-color: ${INK}; background: ${NIGHT}; }
.tip {
  position: absolute; z-index: 2; top: calc(100% + ${TIP_GAP}px); display: none; width: max-content; padding: 6px 9px;
  border: 1px solid ${INK}; border-radius: 6px; background: ${NIGHT}; color: ${INK};
  font: 500 12px/16px ${FONT}; letter-spacing: 0; white-space: normal;
}
.m[data-tag="below"] .tip { top: calc(100% + ${TAG_HEIGHT + 3}px); }
.m[data-tip="above"] .tip { top: auto; bottom: calc(100% + ${TAG_HEIGHT + 3}px); }
.m[data-tag="below"][data-tip="above"] .tip { bottom: calc(100% + ${TIP_GAP}px); }
.m[data-open] .tip { display: block; }
.tag svg { width: 12px; height: 12px; fill: none; stroke: ${INK}; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
`;
