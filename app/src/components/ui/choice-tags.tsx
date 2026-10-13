"use client";

import { useState } from "react";
import type { Choice } from "@/lib/feasibility";

export interface ChoiceGroup {
  /** Titre du groupe d'options ; absent = options à plat. */
  label?: string;
  choices: readonly Choice[];
}

/**
 * Plusieurs choix dans une liste FERMÉE (pays, langues) : ceux qui sont faits en
 * étiquettes ; pour en ajouter un, une liste native puis le bouton « Ajouter ». Native à
 * dessein : recherche au clavier, roue du téléphone, lecteur d'écran — rien à réinventer
 * pour 250 pays. Le bouton, parce qu'une liste native dit « changé » à chaque option
 * parcourue (flèches du clavier sous Windows, roue d'iOS) : choisir n'est pas encore ajouter.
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
  what,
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
  /** Première option de la liste : « Choisir un pays… ». */
  placeholder: string;
  /** Ce qu'on ajoute, avec son article : « un pays sans visa » (noms de la liste et du bouton). */
  what: string;
  max: number;
  name?: string;
  id?: string;
  describedBy?: string;
}) {
  const [draft, setDraft] = useState("");
  const full = value.length >= max;
  const option = (choice: Choice) => (
    <option key={choice.code} value={choice.code} disabled={value.includes(choice.code)}>
      {choice.label}
    </option>
  );
  const add = () => {
    if (!draft || value.includes(draft)) return;
    onAdd(draft);
    setDraft("");
  };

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
      <div className="choice-add">
        <select
          id={id}
          className="field-in"
          aria-label={`Choisir ${what}`}
          aria-describedby={describedBy}
          value={draft}
          disabled={full}
          onChange={(e) => setDraft(e.target.value)}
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
        <button type="button" className="btn btn-ghost" aria-label={`Ajouter ${what}`} disabled={!draft || full} onClick={add}>
          Ajouter
        </button>
      </div>
    </div>
  );
}
