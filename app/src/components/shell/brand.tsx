/**
 * Logo Kairo — lockup « maison v9 » (décision de Ben du 13/10/2026, docs/brand/LOGO.md).
 * La stèle ne change pas (carré arrondi, i-comète gravé en réserve : point, traînée,
 * fût). Le wordmark « kairo » est dessiné à la main, sans aucune police ni licence :
 * k à chevron séparé, a en un seul tuyau, i-comète = la gravure de la stèle, r en
 * tuyau, o anneau. Une seule épaisseur de trait (137,7 = 27 % de la hauteur d'x),
 * coupes nettes. Générateur : docs/brand/build_wordmark.py.
 *
 * Couleur : var(--ink) sur les pleins ET les traits → net à toute taille. Les ids SVG
 * (masque de la stèle, découpe du chevron du k) sont uniques par instance (useId) :
 * deux logos sur la même page ne se parasitent pas.
 */
import { useId } from "react";

const INK = "var(--ink)";

// Boîte du wordmark, unités du générateur : ligne de base y = 0, y vers le bas.
const WORD = { y: -759.6, w: 2492.5, h: 769.3 };
// Boîte du lockup : la stèle (795 = 1,06 × ascendante) fixe la hauteur ; 195 d'écart (0,26 × ascendante) ;
// le mot est réduit à 74 % et centré verticalement sur la stèle (boîte ligne de base → ascendante).
const LOCKUP = { y: -772.5, w: 2834.5, h: 795 };
const MARK_SCALE = 8.2812; // 795 / 96
const WORD_X = 990; // 795 + 195
const WORD_SCALE = 0.74;
const WORD_DY = -97.5; // -750 / 2 + 750 × 0,74 / 2

/** Base d'identifiant sûre pour url(#…) : useId renvoie « : » ou « « » » selon React. */
function useSvgId(): string {
  return `kairo-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Gravure du i-comète dans la stèle (masque luminance : blanc = plein, noir = creux). Coords 96 × 96. */
function SteleMask({ id }: { id: string }) {
  return (
    <mask id={id}>
      <rect width="96" height="96" fill="#fff" />
      <circle cx="48" cy="25" r="8" fill="#000" />
      <rect x="43.5" y="39" width="9" height="12" rx="4.5" fill="#000" />
      <rect x="43.5" y="57" width="9" height="22" rx="4.5" fill="#000" />
    </mask>
  );
}

/** Découpe du chevron du k : coupé net sur la hauteur d'x (510) et la ligne de base. */
function KClip({ id }: { id: string }) {
  return (
    <clipPath id={id}>
      <rect x="223.1" y="-510" width="530.4" height="510" />
    </clipPath>
  );
}

/** Les cinq lettres, dans les unités du générateur. */
function Letters({ clipId, dotClassName }: { clipId: string; dotClassName?: string }) {
  return (
    <g>
      {/* k : fût, puis chevron « < » d'un seul trait, sommet rond */}
      <rect x="63.3" y="-750" width="137.7" height="750" />
      <path
        d="M610.7,-573.8L291.9,-255L610.7,63.8"
        fill="none"
        stroke={INK}
        strokeWidth="137.7"
        strokeLinejoin="round"
        clipPath={`url(#${clipId})`}
      />
      {/* a : un seul tuyau — le fût monte, se coude en haut à droite, fait le tour de la panse */}
      <path
        d="M1109.2,0L1109.2,-255A186.1,186.1 0 0,0 923.1,-441.1L923.1,-441.1A186.1,186.1 0 0,0 737,-255A186.1,186.1 0 0,0 923.1,-68.9A186.1,186.1 0 0,0 1109.1,-261.5L1109.2,-261.5"
        fill="none"
        stroke={INK}
        strokeWidth="137.7"
        strokeLinecap="butt"
        strokeLinejoin="round"
      />
      {/* i-comète : exactement la gravure de la stèle (fût, traînée, point) */}
      <rect x="1285.8" y="-269.7" width="110.3" height="269.7" rx="55.2" />
      <rect x="1285.8" y="-490.3" width="110.3" height="147.1" rx="55.2" />
      <circle className={dotClassName} cx="1340.9" cy="-661.9" r="98.1" />
      {/* r : fût qui se coude vers la droite */}
      <path
        d="M1588.5,0L1588.5,-237.1A204,204 0 0,1 1792.5,-441.1L1843.5,-441.1"
        fill="none"
        stroke={INK}
        strokeWidth="137.7"
        strokeLinecap="butt"
      />
      {/* o : anneau */}
      <path
        fillRule="evenodd"
        d="M1922,-255a264.6,264.6 0 1,0 529.3,0a264.6,264.6 0 1,0 -529.3,0ZM2059.7,-255a126.9,126.9 0 1,0 253.9,0a126.9,126.9 0 1,0 -253.9,0Z"
      />
    </g>
  );
}

/** Lockup horizontal : stèle + « kairo ». `height` = hauteur de la stèle ; toute l'échelle en découle. */
export function KairoLockup({
  height = 22,
  className,
}: {
  height?: number;
  className?: string;
}) {
  const id = useSvgId();
  const width = round2((LOCKUP.w / LOCKUP.h) * height);
  return (
    <svg
      className={className}
      width={width}
      height={height}
      viewBox={`0 ${LOCKUP.y} ${LOCKUP.w} ${LOCKUP.h}`}
      fill={INK}
      role="img"
      aria-label="Kairo"
    >
      <defs>
        <SteleMask id={`${id}-cut`} />
        <KClip id={`${id}-k`} />
      </defs>
      <g transform={`translate(0,${LOCKUP.y}) scale(${MARK_SCALE})`}>
        <rect width="96" height="96" rx="22" fill={INK} mask={`url(#${id}-cut)`} />
      </g>
      <g transform={`translate(${WORD_X},${WORD_DY}) scale(${WORD_SCALE})`}>
        <Letters clipId={`${id}-k`} />
      </g>
    </svg>
  );
}

/**
 * Wordmark seul « kairo ». `height` = hauteur de la boîte (ascendante + dépassement du o).
 * À côté d'un KairoMark, garder les proportions du lockup : stèle 32 → écart 8 → mot 23 (boîte), centrés.
 */
export function KairoWordmark({
  height = 15,
  className,
  dotClassName,
}: {
  height?: number;
  className?: string;
  /** Classe du point du i-comète, seul (l'entrée de l'app en fait la bille de la landing). */
  dotClassName?: string;
}) {
  const id = useSvgId();
  const width = round2((WORD.w / WORD.h) * height);
  return (
    <svg
      className={className}
      width={width}
      height={height}
      viewBox={`0 ${WORD.y} ${WORD.w} ${WORD.h}`}
      fill={INK}
      role="img"
      aria-label="Kairo"
    >
      <defs>
        <KClip id={`${id}-k`} />
      </defs>
      <Letters clipId={`${id}-k`} dotClassName={dotClassName} />
    </svg>
  );
}

/** Symbole seul (stèle + i-comète gravé), carré. */
export function KairoMark({
  size = 26,
  className,
}: {
  size?: number;
  className?: string;
}) {
  const id = useSvgId();
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 96 96"
      fill={INK}
      role="img"
      aria-label="Kairo"
    >
      <defs>
        <SteleMask id={`${id}-cut`} />
      </defs>
      <rect width="96" height="96" rx="22" fill={INK} mask={`url(#${id}-cut)`} />
    </svg>
  );
}
