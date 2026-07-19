/**
 * Logo Kairo — « La Stèle pleine » : carré arrondi plein (dégradé périwinkle)
 * avec le i-comète gravé EN RÉSERVE (creux sombre = --bg-app). Le wordmark
 * « kaıro » (i sans point) est en contours Clash Display Semibold.
 *
 * Couleurs pilotées par les tokens du design system → le logo reste solidaire
 * de la palette (l'app est en dark uniquement). Rendu vectoriel : net à toute
 * taille, y compris à 20px dans la sidebar.
 */

// « kaıro » en contours Clash Display Semibold (dotless i), coords viewBox lockup.
const WORDMARK =
  "M141.2 70.04H129.2V16.44H141.2V44.84H150.32L160.56 29.96H174.8L160.16 49.32L174.56 70.04H160.4L150.4 55.56H141.2ZM189.2 70.84Q182.72 70.84 179.04 68Q175.36 65.16 175.36 60.12Q175.36 51 188.32 49.64L205.52 47.88V46.36Q205.52 42.52 203.6 41.12Q201.68 39.72 196.8 39.72Q192.16 39.72 190.2 41.12Q188.24 42.52 188.24 45.88V46.2H176.16V45.96Q176.16 38.44 182 33.8Q187.84 29.16 197.68 29.16Q207.44 29.16 212.4 33.8Q217.36 38.44 217.36 46.52V70.04H206.16V60.84H205.52Q204.08 65.56 199.92 68.2Q195.76 70.84 189.2 70.84ZM187.44 59.32Q187.44 62.36 192.64 62.36Q198.96 62.36 202.12 60.64Q205.28 58.92 205.52 54.76L191.6 56.36Q187.44 56.68 187.44 59.32ZM235.36 70.04H223.36V30.04H235.36ZM253.68 70.04H241.68V29.96H252.8V40.6H253.52Q254.4 35.4 257.8 32.28Q261.2 29.16 266.96 29.16Q273.36 29.16 276.48 33Q279.6 36.84 279.6 43.16V49.8H267.6V45.64Q267.6 42.28 266.08 40.8Q264.56 39.32 260.96 39.32Q257.04 39.32 255.36 41.16Q253.68 43 253.68 46.84ZM281.6 50.04Q281.6 40.52 287.88 34.84Q294.16 29.16 304.48 29.16Q314.8 29.16 321.08 34.84Q327.36 40.52 327.36 50.04Q327.36 59.48 321.08 65.16Q314.8 70.84 304.48 70.84Q294.16 70.84 287.88 65.16Q281.6 59.48 281.6 50.04ZM304.48 39.72Q298.48 39.72 296 42.16Q293.52 44.6 293.52 50.04Q293.52 55.4 296 57.8Q298.48 60.2 304.48 60.2Q310.48 60.2 312.96 57.8Q315.44 55.4 315.44 50.04Q315.44 44.68 312.92 42.2Q310.4 39.72 304.48 39.72Z";

// i-comète gravé en réserve (partagé stèle + lockup).
function Comet() {
  return (
    <g fill="var(--bg-app)">
      <rect x="32.75" y="53" width="12.5" height="26.5" rx="6.25" />
      <rect x="42" y="35" width="17" height="10.5" rx="5.25" transform="rotate(-48 50.5 40.25)" />
      <circle cx="62" cy="27.5" r="7.9" />
    </g>
  );
}

function SteleGradient({ id }: { id: string }) {
  return (
    <defs>
      <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="var(--accent-bright)" />
        <stop offset="1" stopColor="var(--accent-solid)" />
      </linearGradient>
    </defs>
  );
}

/** Lockup horizontal : stèle + « kaıro ». `height` pilote toute l'échelle. */
export function KairoLockup({
  height = 22,
  className,
}: {
  height?: number;
  className?: string;
}) {
  const width = (339.4 / 100) * height;
  return (
    <svg
      className={className}
      width={width}
      height={height}
      viewBox="0 0 339.4 100"
      fill="none"
      role="img"
      aria-label="Kairo"
    >
      <SteleGradient id="kairo-lockup-stele" />
      <rect width="100" height="100" rx="23" fill="url(#kairo-lockup-stele)" />
      <Comet />
      <path d={WORDMARK} fill="var(--ink)" />
    </svg>
  );
}

/** Wordmark seul « kaıro » (contours), sans stèle — pour la sidebar repliable. */
export function KairoWordmark({
  height = 15,
  className,
}: {
  height?: number;
  className?: string;
}) {
  const width = (198.2 / 54.4) * height;
  return (
    <svg
      className={className}
      width={width}
      height={height}
      viewBox="129.2 16.4 198.2 54.4"
      fill="none"
      role="img"
      aria-label="Kairo"
    >
      <path d={WORDMARK} fill="var(--ink)" />
    </svg>
  );
}

/** Symbole seul (stèle + i-comète), carré. */
export function KairoMark({
  size = 26,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      role="img"
      aria-label="Kairo"
    >
      <SteleGradient id="kairo-mark-stele" />
      <rect width="100" height="100" rx="23" fill="url(#kairo-mark-stele)" />
      <Comet />
    </svg>
  );
}
