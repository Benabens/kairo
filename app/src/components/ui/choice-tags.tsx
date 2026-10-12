"use client";

import type { Choice } from "@/lib/feasibility";

export interface ChoiceGroup {
  /** Titre du groupe d'options ; absent = options à plat. */
  label?: string;
  choices: readonly Choice[];
}

/**
 * Plusieurs choix dans une liste FERMÉE (pays, langues) : ceux qui sont faits en
 * étiquettes, une liste native pour en ajouter un. Native à dessein : recherche au
 * clavier, roue du téléphone, lecteur d'écran — rien à réinventer pour 250 pays.
 *
 * Contrôlé (`value` / `onAdd` / `onRemove`). `name` : chaque choix part aussi dans un champ
 * caché du formulaire (accueil d'un nouveau compte, envoyé d'un bloc).
 */
export function ChoiceTags({
  value,
  groups,
  labelOf,
  onAdd,
  onRemove,
  placeholder,
  ariaLabel,
  max,
  name,
  id,
  describedBy,
}: {
  value: readonly string[];
  groups: readonly ChoiceGroup[];
  labelOf: (code: string) => string;
  onAdd: (code: string) => void;
  onRemove: (code: string) => void;
  /** Première option de la liste : « Ajouter un pays… ». */
  placeholder: string;
  ariaLabel: string;
  max: number;
  name?: string;
  id?: string;
  describedBy?: string;
}) {
  const full = value.length >= max;
  const option = (choice: Choice) => (
    <option key={choice.code} value={choice.code} disabled={value.includes(choice.code)}>
      {choice.label}
    </option>
  );

  return (
    <div className="choice-tags">
      {value.length > 0 ? (
        <ul className="taglist" aria-label="Déjà ajoutés">
          {value.map((code) => (
            <li className="tag" key={code}>
              {labelOf(code)}
              <button type="button" onClick={() => onRemove(code)} aria-label={`Retirer ${labelOf(code)}`}>
                <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
              {name ? <input type="hidden" name={name} value={code} /> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {/* Toujours revenue à sa première option : choisir, c'est ajouter. */}
      <select
        id={id}
        className="field-in"
        aria-label={ariaLabel}
        aria-describedby={describedBy}
        value=""
        disabled={full}
        onChange={(e) => {
          if (e.target.value) onAdd(e.target.value);
        }}
      >
        <option value="">{full ? `${max} au plus` : placeholder}</option>
        {groups.map((group) =>
          group.label ? (
            <optgroup key={group.label} label={group.label}>
              {group.choices.map(option)}
            </optgroup>
          ) : (
            group.choices.map(option)
          ),
        )}
      </select>
    </div>
  );
}
