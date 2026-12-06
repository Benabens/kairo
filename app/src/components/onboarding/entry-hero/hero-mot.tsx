import { KairoWordmark } from "@/components/shell/brand";
import { ENTRY_PROMISE, ENTRY_TITLE, type EntryStage } from "./copy";
import { GoldDefs } from "./gold";
import { HeroSteps } from "./steps";

// Unités du générateur du wordmark (docs/brand/build_wordmark.py) : ligne de base 0, y vers le bas.
const VIEWBOX = "0 -759.6 2492.5 769.3";
const X_HEIGHT = 510;
const ASCENDER = 750;
const DOT = { cx: 1340.9, cy: -661.9, r: 98.1 };

/**
 * C · Le mot — la fin de la landing reprise au début de l'app : « kairo » en très grand, la bille
 * dorée pour point du i, et le tracé du dessin (ligne de base, hauteur d'x, trait) en légende.
 * Aucun JS : SVG et CSS, la bille tombe une fois sur son i.
 */
export function HeroMot({ stage }: { stage: EntryStage }) {
  return (
    <aside className="eh eh-mot" data-hero="c" aria-label="Kairo">
      <GoldDefs />
      <div className="eh-mot-word">
        <KairoWordmark height={180} className="eh-mot-svg" dotClassName="eh-gold-dot" />
        <svg className="eh-mot-grid" viewBox={VIEWBOX} aria-hidden="true" focusable="false">
          <line x1="-4000" x2="6000" y1="0" y2="0" />
          <line x1="-4000" x2="6000" y1={-X_HEIGHT} y2={-X_HEIGHT} />
          <line x1="-4000" x2="6000" y1={-ASCENDER} y2={-ASCENDER} />
          <circle className="eh-mot-orbit" cx={DOT.cx} cy={DOT.cy} r={DOT.r * 1.9} />
        </svg>
        <ul className="eh-mot-notes" aria-hidden="true">
          <li style={{ top: `${((759.6 - ASCENDER) / 769.3) * 100}%` }}>ascendante 750</li>
          <li style={{ top: `${((759.6 - X_HEIGHT) / 769.3) * 100}%` }}>hauteur d&apos;x 510</li>
          <li style={{ top: `${(759.6 / 769.3) * 100}%` }}>ligne de base · trait 137,7 = 27&nbsp;%</li>
        </ul>
      </div>
      <p className="eh-title">{ENTRY_TITLE}</p>
      <p className="eh-promise">{ENTRY_PROMISE}</p>
      <HeroSteps stage={stage} className="eh-steps-row" />
    </aside>
  );
}
