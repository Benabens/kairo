/**
 * Le dégradé de la bille dorée de la landing (Kairos sur le fil), posé une fois dans la page :
 * un `fill: url(#eh-gold)` en CSS le retrouve. C'est un objet éclairé, pas une décoration : reflet
 * en haut à gauche, ombre propre en bas à droite.
 */
export function GoldDefs() {
  return (
    <svg width="0" height="0" aria-hidden="true" focusable="false" style={{ position: "absolute" }}>
      <defs>
        <radialGradient id="eh-gold" cx="0.36" cy="0.32" r="0.72">
          <stop offset="0" style={{ stopColor: "var(--eh-gold-hi)" }} />
          <stop offset="0.38" style={{ stopColor: "var(--eh-gold)" }} />
          <stop offset="1" style={{ stopColor: "var(--eh-gold-lo)" }} />
        </radialGradient>
      </defs>
    </svg>
  );
}
