"use client";

/**
 * Corriger le découpage proposé par les règles avant de l'enregistrer : le type de chaque
 * ligne, recoller une ligne à celle du dessus, en supprimer. Les puces se rangent d'elles-mêmes
 * sous l'entrée qui les précède dans la même rubrique. L'en-tête n'est jamais enregistré.
 */
import { useId, useMemo, useState } from "react";
import { Icon } from "@/components/ui/icons";
import type { DraftKind, DraftLine } from "@/lib/cv/split";

export const KIND_LABEL: Record<DraftKind, string> = {
  header: "En-tête",
  education: "Formation",
  experience: "Expérience",
  bullet: "Puce",
  project: "Projet",
  skills: "Compétences",
  activity: "Activité",
};
const KINDS = Object.keys(KIND_LABEL) as DraftKind[];

/** Chaque puce sous l'entrée qui la précède dans sa rubrique ; une entrée n'a pas de parent. */
function reparent(lines: DraftLine[]): DraftLine[] {
  let entry: DraftLine | null = null;
  return lines.map((l) => {
    if (l.kind === "header") return { ...l, parentKey: null };
    if (l.kind !== "bullet") {
      entry = l.kind === "skills" ? null : l;
      return { ...l, parentKey: null };
    }
    const parent: DraftLine | null = entry && entry.section === l.section ? entry : null;
    return { ...l, parentKey: parent ? parent.key : null };
  });
}

export function SplitEditor({
  initial,
  keepsSheets,
  saving,
  onSave,
  onCancel,
}: {
  initial: DraftLine[];
  keepsSheets: boolean;
  saving: boolean;
  onSave: (lines: DraftLine[]) => void;
  onCancel: () => void;
}) {
  const [lines, setLines] = useState<DraftLine[]>(() => reparent(initial));
  const uid = useId();
  const kept = useMemo(() => lines.filter((l) => l.kind !== "header" && l.text.trim()).length, [lines]);
  const update = (next: DraftLine[]) => setLines(reparent(next));

  const setKind = (i: number, kind: DraftKind) => update(lines.map((l, j) => (j === i ? { ...l, kind } : l)));
  const setText = (i: number, text: string) => setLines(lines.map((l, j) => (j === i ? { ...l, text } : l)));
  const remove = (i: number) => update(lines.filter((_, j) => j !== i));
  const mergeUp = (i: number) => {
    const prev = lines[i - 1];
    const cur = lines[i];
    const glue = prev.kind === "bullet" || prev.kind === "skills" ? " " : "\n";
    update(lines.flatMap((l, j) => (j === i - 1 ? [{ ...l, text: `${l.text}${glue}${cur.text}` }] : j === i ? [] : [l])));
  };

  let section: string | null = null;
  return (
    <section className="dcard cv-split" aria-labelledby={`${uid}-t`}>
      <header className="dcard-head">
        <h2 id={`${uid}-t`}>Corrige le découpage</h2>
        <span className="dcard-hint">{kept} lignes à préparer</span>
      </header>
      <div className="cv-split-help">
        <p>
          Une ligne, c&apos;est ce que tu racontes d&apos;un bloc en entretien. Recolle une puce coupée en deux, change le type d&apos;une ligne, supprime ce qui n&apos;en est pas une. L&apos;en-tête (nom, coordonnées) n&apos;est jamais enregistré.
        </p>
        {keepsSheets ? (
          <p>Tes fiches sont gardées : une ligne retrouvée garde la sienne, une ligne préparée qui n&apos;est plus dans ton CV passe « hors du CV actuel ».</p>
        ) : null}
      </div>
      <ol className="cv-split-list">
        {lines.map((l, i) => {
          const title = l.section !== section ? l.section : null;
          section = l.section;
          return (
            <li key={l.key} className={`cv-split-row${l.kind === "bullet" ? " is-bullet" : ""}${l.kind === "header" ? " is-header" : ""}`}>
              {title ? <p className="cv-split-section">{title}</p> : null}
              <div className="cv-split-line">
                <select
                  className="field-in cv-split-kind"
                  value={l.kind}
                  aria-label={`Type de la ligne ${i + 1}`}
                  onChange={(e) => setKind(i, e.currentTarget.value as DraftKind)}
                >
                  {KINDS.map((k) => (
                    <option key={k} value={k}>
                      {KIND_LABEL[k]}
                    </option>
                  ))}
                </select>
                <textarea
                  className="field-in cv-split-text"
                  value={l.text}
                  rows={Math.min(4, Math.max(1, Math.ceil(l.text.length / 90) + (l.text.match(/\n/g)?.length ?? 0)))}
                  aria-label={`Texte de la ligne ${i + 1}`}
                  onChange={(e) => setText(i, e.currentTarget.value)}
                />
                <div className="cv-split-acts">
                  <button type="button" className="iconbtn" disabled={i === 0} onClick={() => mergeUp(i)} aria-label={`Recoller la ligne ${i + 1} à la ligne du dessus`} title="Recoller à la ligne du dessus">
                    <Icon name="arrow" size={15} className="cv-up" />
                  </button>
                  <button type="button" className="iconbtn cv-danger" onClick={() => remove(i)} aria-label={`Supprimer la ligne ${i + 1}`} title="Supprimer la ligne">
                    <Icon name="x" size={15} />
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      <footer className="cv-split-foot">
        <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={saving}>
          Annuler
        </button>
        <button type="button" className="btn btn-primary" onClick={() => onSave(lines)} disabled={saving || kept === 0}>
          {saving ? "Enregistrement…" : "Enregistrer le découpage"}
        </button>
      </footer>
    </section>
  );
}
