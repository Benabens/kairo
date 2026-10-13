"use client";

import { useId, useState } from "react";
import { UK_CLASSES, UK_CLASS_LABELS, percentPoints, percentTable, ukTable, ukThresholds, withTable, type GradeTable, type UkClass } from "@/lib/apply-profile";

/**
 * Réglages › Profil candidat › Notes : les tables de conversion de la personne (série du 13/10,
 * point 18). Kairo ne convertit jamais une moyenne en mention britannique ni en pourcentage :
 * il lit la table qu'elle écrit ici, ou lui pose la question. Rien n'est proposé d'avance —
 * aucun seuil, aucun barème d'école.
 *
 * Une table s'enregistre à la sortie d'un champ, dès qu'elle est complète et cohérente ; vidée,
 * elle est retirée. Les autres tables du profil ne sont pas touchées.
 */
const PERCENT_ROWS = 3;

const shown = (value: number | null | undefined): string => (value === null || value === undefined ? "" : String(value));
/** « 5,25 » comme « 5.25 » ; vide ou illisible : rien. */
function read(text: string): number | null {
  const raw = text.trim().replace(",", ".");
  const n = raw === "" ? NaN : Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function GradeTables({ tables, onChange }: { tables: GradeTable[]; onChange: (tables: GradeTable[]) => void }) {
  const [uk, setUk] = useState<Record<UkClass, string>>(() => {
    const saved = ukThresholds(tables);
    return Object.fromEntries(UK_CLASSES.map((mention) => [mention, shown(saved[mention])])) as Record<UkClass, string>;
  });
  const [percent, setPercent] = useState<[string, string][]>(() => {
    const saved = percentPoints(tables);
    return Array.from({ length: Math.max(PERCENT_ROWS, saved.length) }, (_, i) => [shown(saved[i]?.[0]), shown(saved[i]?.[1])] as [string, string]);
  });
  const [ukError, setUkError] = useState<string | null>(null);
  const [percentError, setPercentError] = useState<string | null>(null);
  const ids = useId();

  function commitUk(): void {
    const empty = UK_CLASSES.every((mention) => uk[mention].trim() === "");
    const table = empty ? null : ukTable(Object.fromEntries(UK_CLASSES.map((mention) => [mention, read(uk[mention])])) as Record<UkClass, number | null>);
    if (!empty && !table) return setUkError("Il faut au moins deux seuils, qui décroissent de First à Third.");
    setUkError(null);
    if (JSON.stringify(table?.points ?? null) !== JSON.stringify(tables.find((t) => t.to === "uk")?.points ?? null)) onChange(withTable(tables, "uk", table));
  }

  function commitPercent(): void {
    const empty = percent.every(([from, to]) => from.trim() === "" && to.trim() === "");
    const table = empty ? null : percentTable(percent.map(([from, to]) => [read(from), read(to)]));
    if (!empty && !table) return setPercentError("Il faut au moins deux lignes complètes : des moyennes différentes, un pourcentage entre 0 et 100.");
    setPercentError(null);
    if (JSON.stringify(table?.points ?? null) !== JSON.stringify(tables.find((t) => t.to === 100)?.points ?? null)) onChange(withTable(tables, 100, table));
  }

  return (
    <div className="gt">
      <fieldset className="gt-block">
        <legend>Mentions britanniques : à partir de quelle moyenne</legend>
        <div className="gt-uk">
          {UK_CLASSES.map((mention) => (
            <div className="ap-cell" key={mention}>
              <label htmlFor={`${ids}-${mention}`}>{UK_CLASS_LABELS[mention]}</label>
              <input
                id={`${ids}-${mention}`}
                className="field-in"
                inputMode="decimal"
                value={uk[mention]}
                aria-invalid={ukError ? true : undefined}
                aria-describedby={ukError ? `${ids}-uk-error` : undefined}
                onChange={(e) => setUk({ ...uk, [mention]: e.target.value })}
                onBlur={commitUk}
              />
            </div>
          ))}
        </div>
        {ukError ? <p className="ap-error" id={`${ids}-uk-error`} role="alert">{ukError}</p> : null}
      </fieldset>
      <fieldset className="gt-block">
        <legend>Pourcentage : ce que vaut une moyenne</legend>
        <div className="gt-percent">
          {percent.map(([from, to], row) => (
            <div className="gt-line" key={row}>
              <div className="ap-cell">
                <label htmlFor={`${ids}-from-${row}`}>Moyenne</label>
                <input
                  id={`${ids}-from-${row}`}
                  className="field-in"
                  inputMode="decimal"
                  value={from}
                  aria-invalid={percentError ? true : undefined}
                  aria-describedby={percentError ? `${ids}-percent-error` : undefined}
                  onChange={(e) => setPercent(percent.map((line, i) => (i === row ? [e.target.value, line[1]] : line)))}
                  onBlur={commitPercent}
                />
              </div>
              <div className="ap-cell">
                <label htmlFor={`${ids}-to-${row}`}>Pourcentage</label>
                <input
                  id={`${ids}-to-${row}`}
                  className="field-in"
                  inputMode="decimal"
                  value={to}
                  aria-invalid={percentError ? true : undefined}
                  aria-describedby={percentError ? `${ids}-percent-error` : undefined}
                  onChange={(e) => setPercent(percent.map((line, i) => (i === row ? [line[0], e.target.value] : line)))}
                  onBlur={commitPercent}
                />
              </div>
            </div>
          ))}
        </div>
        {percentError ? <p className="ap-error" id={`${ids}-percent-error`} role="alert">{percentError}</p> : null}
      </fieldset>
    </div>
  );
}
