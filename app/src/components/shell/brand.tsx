/**
 * Logo Kairo — logo FINAL validé (lockup n°16).
 * Stèle pleine à coins arrondis avec le « i-comète » gravé en réserve (masque :
 * point + traînée + fût), et le wordmark « kairo » entièrement vectorisé — le
 * « i » du mot est lui aussi une comète (point + traînée + fût), en écho à la
 * stèle. Aucune dépendance de police (contours). Couleur pilotée par les tokens
 * (currentColor / var(--ink)) → net à toute taille, y compris 20px en sidebar.
 */

// Découpe du i-comète dans la stèle (masque luminance : blanc = plein, noir = creux).
function SteleMask({ id }: { id: string }) {
  return (
    <defs>
      <mask id={id}>
        <rect width="96" height="96" fill="#fff" />
        <circle cx="48" cy="25" r="8" fill="#000" />
        <rect x="43.5" y="39" width="9" height="12" rx="4.5" fill="#000" />
        <rect x="43.5" y="57" width="9" height="22" rx="4.5" fill="#000" />
      </mask>
    </defs>
  );
}

// Wordmark « kairo » vectorisé (le « i » du mot = comète). Coords viewBox lockup.
const WORD_KA =
  "M7.48 0L2.60 0L2.60-28.92L7.48-28.92L7.48-12.08L15.04-21.04L20.76-21.04L13.72-12.88L21.16 0L15.56 0L10.60-9.32L7.48-6.32L7.48 0ZM28.72 0.48L28.72 0.48Q27.84 0.48 26.70 0.26Q25.56 0.04 24.50-0.56Q23.44-1.16 22.76-2.34Q22.08-3.52 22.08-5.44L22.08-5.44Q22.08-8.32 23.76-9.90Q25.44-11.48 28.40-12.12Q31.36-12.76 35.20-12.76L35.20-12.76L35.20-14.48Q35.20-15.84 34.54-16.76Q33.88-17.68 31.68-17.68L31.68-17.68Q29.44-17.68 28.66-16.92Q27.88-16.16 27.88-15.36L27.88-15.36L27.88-14.80L23.16-14.80Q23.12-15 23.12-15.20Q23.12-15.40 23.12-15.68L23.12-15.68Q23.12-18.40 25.48-19.96Q27.84-21.52 31.64-21.52L31.64-21.52Q35.92-21.52 38-19.76Q40.08-18 40.08-14.84L40.08-14.84L40.08-4.92Q40.08-4.16 40.52-3.84Q40.96-3.52 41.48-3.52L41.48-3.52L42.76-3.52L42.76-0.16Q42.36 0 41.60 0.22Q40.84 0.44 39.72 0.44L39.72 0.44Q38.16 0.44 37.10-0.32Q36.04-1.08 35.68-2.40L35.68-2.40L35.44-2.40Q34.40-1.12 32.80-0.32Q31.20 0.48 28.72 0.48ZM30.20-3.52L30.20-3.52Q32.60-3.52 33.90-4.88Q35.20-6.24 35.20-8.44L35.20-8.44L35.20-9.40Q33-9.40 31.14-9.12Q29.28-8.84 28.18-8.08Q27.08-7.32 27.08-5.92L27.08-5.92Q27.08-4.80 27.86-4.16Q28.64-3.52 30.20-3.52Z";
const WORD_RO =
  "M7.48 0L2.60 0L2.60-21.04L6.68-21.04L7.08-17.72L7.36-17.72Q7.92-19.24 9.02-20.38Q10.12-21.52 12.08-21.52L12.08-21.52Q12.72-21.52 13.26-21.40Q13.80-21.28 14.08-21.16L14.08-21.16L14.08-16.56L12.60-16.56Q7.48-16.56 7.48-10.84L7.48-10.84L7.48 0ZM26.04 0.48L26.04 0.48Q20.88 0.48 18.26-2.18Q15.64-4.84 15.64-10.52L15.64-10.52Q15.64-16.20 18.26-18.86Q20.88-21.52 26.04-21.52L26.04-21.52Q31.24-21.52 33.84-18.86Q36.44-16.20 36.44-10.52L36.44-10.52Q36.44-4.84 33.84-2.18Q31.24 0.48 26.04 0.48ZM26.04-3.52L26.04-3.52Q28.92-3.52 30.16-5.18Q31.40-6.84 31.40-10.24L31.40-10.24L31.40-10.80Q31.40-14.16 30.16-15.84Q28.92-17.52 26.04-17.52L26.04-17.52Q23.16-17.52 21.92-15.84Q20.68-14.16 20.68-10.80L20.68-10.80L20.68-10.24Q20.68-6.84 21.92-5.18Q23.16-3.52 26.04-3.52Z";

// Contenu du wordmark (ka + i-comète + ro), à placer dans un <g fill> teinté.
function Wordmark() {
  return (
    <g>
      <path transform="translate(68,36)" d={WORD_KA} />
      <circle cx="119.98" cy="9" r="4" />
      <rect x="117.46" y="16" width="5" height="6" rx="2.5" />
      <rect x="117.46" y="25" width="5" height="11" rx="2.5" />
      <path transform="translate(128.97,36)" d={WORD_RO} />
    </g>
  );
}

/** Lockup horizontal : stèle + « kairo ». `height` pilote toute l'échelle. */
export function KairoLockup({
  height = 22,
  className,
}: {
  height?: number;
  className?: string;
}) {
  const width = (215 / 94) * height;
  return (
    <svg
      className={className}
      width={width}
      height={height}
      viewBox="0 0 215 94"
      fill="var(--ink)"
      role="img"
      aria-label="Kairo"
    >
      <SteleMask id="kairo-lockup-cut" />
      <g transform="translate(24,24)">
        <g transform="scale(0.4792)">
          <rect width="96" height="96" rx="22" fill="var(--ink)" mask="url(#kairo-lockup-cut)" />
        </g>
        <Wordmark />
      </g>
    </svg>
  );
}

/** Wordmark seul « kairo » (contours) — pour la sidebar repliée. */
export function KairoWordmark({
  height = 15,
  className,
}: {
  height?: number;
  className?: string;
}) {
  const width = (110 / 36) * height;
  return (
    <svg
      className={className}
      width={width}
      height={height}
      viewBox="66 0 110 42"
      fill="var(--ink)"
      role="img"
      aria-label="Kairo"
    >
      <g transform="translate(0,0)">
        <Wordmark />
      </g>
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
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 96 96"
      fill="var(--ink)"
      role="img"
      aria-label="Kairo"
    >
      <SteleMask id="kairo-mark-cut" />
      <rect width="96" height="96" rx="22" fill="var(--ink)" mask="url(#kairo-mark-cut)" />
    </svg>
  );
}
