"use client";

import { useId, useState, type KeyboardEvent } from "react";
import { Icon } from "@/components/ui/icons";
import {
  FAMILIES,
  TARGETS_MAX,
  TIER_LABEL,
  addTarget,
  isListed,
  moveTarget,
  removeTarget,
  savePayload,
  setTier,
  toggleFirm,
  type CompanyTarget,
  type TargetTier,
} from "@/lib/targets";

const TIERS: readonly TargetTier[] = [1, 2];
const EMPTY: Record<TargetTier, string> = {
  1: "Aucune entreprise de rêve. Passe une cible en rêve pour qu'elle monte encore plus.",
  2: "Aucune cible.",
};

/**
 * La liste d'entreprises cibles d'un compte (migration 175), en deux niveaux ordonnés. Contrôlé
 * (`value` / `onChange`) : Réglages enregistre à chaque changement, l'accueil envoie la liste
 * avec le formulaire (`name` : champ caché, en JSON). Rien n'est coché d'office.
 */
export function TargetsPicker({
  value,
  onChange,
  name,
  disabled = false,
  inputId,
  describedBy,
}: {
  value: readonly CompanyTarget[];
  onChange: (next: CompanyTarget[]) => void;
  name?: string;
  disabled?: boolean;
  /** Le champ d'ajout porte le libellé d'un formulaire englobant (accueil) : son id et son aide. */
  inputId?: string;
  describedBy?: string;
}) {
  const id = useId();
  const addId = inputId ?? `${id}-add`;
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const full = value.length >= TARGETS_MAX;

  function add() {
    const res = addTarget(value, draft);
    if (res.error) {
      setError(res.error);
      return;
    }
    setError(null);
    setDraft("");
    onChange(res.list);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    // Entrée dans un champ vide : laisser le formulaire englobant s'envoyer (accueil).
    if (e.key !== "Enter" || !draft.trim()) return;
    e.preventDefault();
    add();
  }

  return (
    <div className="tgt">
      {name ? <input type="hidden" name={name} value={JSON.stringify(savePayload(value))} /> : null}

      {TIERS.map((tier) => {
        const rows = value.filter((t) => t.tier === tier);
        return (
          <div className="tgt-group" key={tier}>
            <h3 className="tgt-title" id={`${id}-t${tier}`}>
              {TIER_LABEL[tier]}
              <span className="set-count">{rows.length}</span>
            </h3>
            {rows.length === 0 ? (
              <p className="tgt-empty">{EMPTY[tier]}</p>
            ) : (
              <ol className="tgt-list" aria-labelledby={`${id}-t${tier}`}>
                {rows.map((t, i) => (
                  <li className="tgt-row" key={t.company}>
                    <span className="tgt-rank">{i + 1}</span>
                    <span className="tgt-name">
                      {t.company}
                      {t.names.length > 1 ? <span className="tgt-aka"> · aussi {t.names.slice(1).join(", ")}</span> : null}
                    </span>
                    <span className="tgt-ctl">
                      <span className="tgt-levels">
                        <span className="seg tgt-seg" role="group" aria-label={`Niveau de ${t.company}`}>
                          {TIERS.map((level) => (
                            <button
                              key={level}
                              type="button"
                              className={t.tier === level ? "on" : undefined}
                              aria-pressed={t.tier === level}
                              disabled={disabled}
                              onClick={() => onChange(setTier(value, t.company, level))}
                            >
                              {TIER_LABEL[level]}
                            </button>
                          ))}
                        </span>
                        <span className="tgt-tools">
                          <button
                            type="button"
                            className="iconbtn tgt-up"
                            aria-label={`Monter ${t.company}`}
                            disabled={disabled || i === 0}
                            onClick={() => onChange(moveTarget(value, t.company, -1))}
                          >
                            <Icon name="chevron" size={15} />
                          </button>
                          <button
                            type="button"
                            className="iconbtn"
                            aria-label={`Descendre ${t.company}`}
                            disabled={disabled || i === rows.length - 1}
                            onClick={() => onChange(moveTarget(value, t.company, 1))}
                          >
                            <Icon name="chevron" size={15} />
                          </button>
                        </span>
                      </span>
                      <button
                        type="button"
                        className="iconbtn tgt-remove"
                        aria-label={`Retirer ${t.company}`}
                        disabled={disabled}
                        onClick={() => onChange(removeTarget(value, t.company))}
                      >
                        <Icon name="x" size={14} />
                      </button>
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        );
      })}

      <div className="tgt-add">
        {inputId ? (
          <span className="tgt-title">Ajouter une entreprise</span>
        ) : (
          <label className="tgt-title" htmlFor={addId}>
            Ajouter une entreprise
          </label>
        )}
        <div className="choice-add">
          <input
            id={addId}
            className="field-in"
            value={draft}
            disabled={disabled || full}
            placeholder={full ? `${TARGETS_MAX} entreprises au plus` : "Nom exact, ex. Goldman Sachs"}
            aria-describedby={[describedBy, `${id}-add-help`, error ? `${id}-add-err` : ""].filter(Boolean).join(" ")}
            aria-invalid={error ? true : undefined}
            onChange={(e) => {
              setDraft(e.target.value);
              if (error) setError(null);
            }}
            onKeyDown={onKeyDown}
            autoComplete="off"
            enterKeyHint="done"
          />
          <button type="button" className="btn btn-ghost" disabled={disabled || full || !draft.trim()} onClick={add}>
            Ajouter
          </button>
        </div>
        {error ? (
          <p className="tgt-err" id={`${id}-add-err`} role="alert">
            {error}
          </p>
        ) : null}
        <p className="tgt-help" id={`${id}-add-help`}>
          Le nom tel qu&apos;il apparaît dans les offres ; elle entre en cible. Une entreprise qui porte plusieurs noms : réunis-les
          sur son organisation, dans le Réseau.
        </p>
      </div>

      <div className="tgt-suggest">
        <h3 className="tgt-title">Suggestions</h3>
        <p className="tgt-help">Coche celles que tu vises : elles entrent en cible.</p>
        {FAMILIES.map((family) => (
          <div className="tgt-family" role="group" aria-labelledby={`${id}-${family.key}`} key={family.key}>
            <span className="tgt-family-label" id={`${id}-${family.key}`}>
              {family.label}
            </span>
            <div className="taglist">
              {family.firms.map((firm) => {
                const on = isListed(value, firm);
                return (
                  <button
                    key={firm.name}
                    type="button"
                    className={`tgt-chip${on ? " on" : ""}`}
                    aria-pressed={on}
                    disabled={disabled || (!on && full)}
                    onClick={() => onChange(toggleFirm(value, firm))}
                  >
                    {on ? <Icon name="check" size={12} strokeWidth={2.2} /> : null}
                    {firm.name}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
