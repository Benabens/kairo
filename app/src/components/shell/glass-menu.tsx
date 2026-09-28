"use client";

import type { ReactNode } from "react";

/**
 * GlassMenu — le menu « verre dépoli » (design-refs/app-ui/menu-verre-depoli.md),
 * SEULE exception au « pas de glass » de Kairo (décision de Ben, 28/09/2026).
 *
 * Un sélecteur de vue : une pilule sombre posée sur le décor (fond noir 35 %,
 * flou d'arrière-plan 10 px, filet blanc 10 %), des items en texte seul,
 * numérotés « 1 · Nom » — le chiffre est un raccourci clavier RÉEL, géré par
 * l'appelant (ici : SpaceGlassMenu, touches 1/2/3 hors saisie et fiche fermée).
 *
 * Rare et unique : ne pas en faire une grammaire. Tokens `--glass-*`
 * (styles/tokens.css) ; repli opaque sans backdrop-filter ; rien n'est animé
 * en mouvement réduit (transition de couleur seulement, coupée par la règle globale).
 */
export interface GlassMenuItem {
  key: string;
  label: ReactNode;
  /** Raccourci affiché avant le libellé (« 1 »), lu par les lecteurs d'écran comme « raccourci 1 ». */
  shortcut?: string;
  active?: boolean;
  onSelect: () => void;
  /** Icône optionnelle, seulement quand le libellé est masqué (≤ 640 px). */
  icon?: ReactNode;
  title?: string;
}

export function GlassMenu({
  items,
  label,
  className = "",
}: {
  items: GlassMenuItem[];
  /** Nom accessible du groupe (« Espace »). */
  label: string;
  className?: string;
}) {
  return (
    <nav className={`glass-menu${className ? ` ${className}` : ""}`} aria-label={label}>
      {items.map((it) => (
        <button
          key={it.key}
          type="button"
          className={it.active ? "active" : undefined}
          aria-pressed={it.active ? true : false}
          title={it.title}
          onClick={it.onSelect}
        >
          {it.shortcut ? (
            <span className="k">
              {it.shortcut}
              <span className="sr-only"> (raccourci {it.shortcut})</span>
              <span className="dot" aria-hidden="true">·</span>
            </span>
          ) : null}
          {it.icon}
          <span className="label">{it.label}</span>
        </button>
      ))}
    </nav>
  );
}
