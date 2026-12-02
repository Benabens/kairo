"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  RESEARCH_ANCHOR,
  RESEARCH_KINDS,
  RESEARCH_KIND_LABELS,
  RESEARCH_MAX,
  RESEARCH_STATUSES,
  RESEARCH_STATUS_LABELS,
  emptyResearchItem,
  namesFromText,
  namesToText,
  webLink,
  type ResearchItem,
  type ResearchKind,
  type ResearchStatus,
} from "@/lib/apply-profile";

/**
 * Réglages › Profil candidat › Recherche et publications (brief du 26/10) : ses travaux, que le
 * dossier de candidature cite quand un formulaire demande ses publications, un lien arXiv ou son expérience de
 * recherche — chacun avec son statut, rien d'ajouté (scraper/apply/research.py).
 *
 * Un travail se lit en une ligne ; un double-clic (ou « Modifier ») l'ouvre. Il s'enregistre au
 * bouton, avec le reste du profil ; retiré, il peut revenir d'un clic (« Annuler »).
 */
const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

/** « 2026-07 » → « juillet 2026 » ; « 2026 » tel quel. */
function shownDate(date: string): string {
  const [y, m] = date.split("-");
  return m ? `${MONTHS[Number(m) - 1]} ${y}` : y;
}

/** Ce que la ligne dit d'un travail, sous son titre : type, lieu, date, statut. */
function meta(item: ResearchItem): string {
  return [RESEARCH_KIND_LABELS[item.kind], item.venue, item.date ? shownDate(item.date) : "", item.status ? RESEARCH_STATUS_LABELS[item.status] : "Statut non renseigné"]
    .filter(Boolean)
    .join(" · ");
}

const ordinal = (n: number): string => (n === 1 ? "1re" : `${n}e`);

export function ResearchList({ items, onChange }: { items: ResearchItem[]; onChange: (items: ResearchItem[]) => void }) {
  // L'index du travail ouvert, "new" pour un ajout, null : aucun.
  const [editing, setEditing] = useState<number | "new" | null>(null);
  // « Annuler » arrive plus tard (toast) : il lit la liste et le rappel d'alors, pas ceux du retrait.
  const latest = useRef({ items, onChange });
  useEffect(() => {
    latest.current = { items, onChange };
  });

  function save(item: ResearchItem): void {
    onChange(editing === "new" ? [...items, item] : items.map((it, i) => (i === editing ? item : it)));
    setEditing(null);
  }
  function remove(index: number): void {
    const removed = items[index];
    onChange(items.filter((_, i) => i !== index));
    setEditing(null);
    const restore = () => {
      const now = latest.current.items;
      latest.current.onChange([...now.slice(0, index), removed, ...now.slice(index)]);
      // Un travail ouvert depuis reste le même : son index suit le retour de celui-ci.
      setEditing((e) => (typeof e === "number" && e >= index ? e + 1 : e));
    };
    toast("Travail retiré.", { action: { label: "Annuler", onClick: restore } });
  }

  return (
    <div className="rs" id={RESEARCH_ANCHOR}>
      {items.length === 0 && editing !== "new" ? (
        <p className="rs-empty">Aucun travail pour l&apos;instant. Quand un formulaire demandera tes publications, Kairo te laissera répondre.</p>
      ) : null}
      {items.length > 0 ? (
        <ul className="rs-list">
          {items.map((item, i) =>
            editing === i ? (
              <li key={i} className="rs-item rs-open">
                <Editor initial={item} onSave={save} onCancel={() => setEditing(null)} />
              </li>
            ) : (
              <li key={i} className="rs-item" onDoubleClick={() => setEditing(i)}>
                <div className="rs-main">
                  <b className="rs-title">{item.title}</b>
                  <span className="rs-meta">{meta(item)}</span>
                  {item.authors.length > 0 ? (
                    <span className="rs-authors">
                      {item.authors.join(", ")}
                      {item.position ? ` — ${ordinal(item.position)} position` : ""}
                    </span>
                  ) : null}
                </div>
                <div className="rs-actions">
                  <button className="btn btn-sm btn-subtle" type="button" aria-label={`Modifier « ${item.title} »`} onClick={() => setEditing(i)}>
                    Modifier
                  </button>
                  <button className="btn btn-sm btn-subtle" type="button" aria-label={`Retirer « ${item.title} »`} onClick={() => remove(i)}>
                    Retirer
                  </button>
                </div>
              </li>
            ),
          )}
        </ul>
      ) : null}
      {editing === "new" ? (
        <div className="rs-item rs-open">
          <Editor initial={emptyResearchItem()} onSave={save} onCancel={() => setEditing(null)} />
        </div>
      ) : items.length < RESEARCH_MAX ? (
        <button className="btn btn-sm btn-ghost" type="button" onClick={() => setEditing("new")}>
          Ajouter un travail
        </button>
      ) : (
        <p className="rs-empty">{RESEARCH_MAX} travaux au plus : retires-en un pour en ajouter un autre.</p>
      )}
    </div>
  );
}

function Editor({ initial, onSave, onCancel }: { initial: ResearchItem; onSave: (item: ResearchItem) => void; onCancel: () => void }) {
  const ids = useId();
  const [item, setItem] = useState(initial);
  const [authors, setAuthors] = useState(namesToText(initial.authors));
  const [link, setLink] = useState(initial.link);
  const [error, setError] = useState<string | null>(null);
  const title = useRef<HTMLInputElement>(null);
  useEffect(() => title.current?.focus(), []);

  const names = namesFromText(authors);
  function submit(e: FormEvent): void {
    e.preventDefault();
    if (!item.title.trim()) return setError("Donne au moins un titre.");
    const cleanLink = webLink(link);
    if (link.trim() && !cleanLink) return setError("Ce lien n'est pas une adresse web (https://…).");
    onSave({
      ...item,
      title: item.title.trim(),
      venue: item.venue.trim(),
      supervisor: item.supervisor.trim(),
      authors: names,
      position: item.position !== null && item.position <= names.length ? item.position : null,
      link: cleanLink,
    });
  }

  const set = <K extends keyof ResearchItem>(key: K, value: ResearchItem[K]) => setItem({ ...item, [key]: value });
  return (
    <form className="rs-form" noValidate onSubmit={submit} onKeyDown={(e) => e.key === "Escape" && onCancel()} aria-label={initial.title ? `Modifier « ${initial.title} »` : "Nouveau travail"}>
      <div className="ap-grid">
        <div className="ap-cell">
          <label htmlFor={`${ids}-kind`}>Type</label>
          <select id={`${ids}-kind`} className="field-in ap-select" value={item.kind} onChange={(e) => set("kind", e.target.value as ResearchKind)}>
            {RESEARCH_KINDS.map((k) => (
              <option key={k} value={k}>
                {RESEARCH_KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </div>
        <div className="ap-cell">
          <label htmlFor={`${ids}-status`}>Statut</label>
          <select id={`${ids}-status`} className="field-in ap-select" value={item.status} onChange={(e) => set("status", e.target.value as ResearchStatus | "")}>
            <option value="">Non renseigné</option>
            {RESEARCH_STATUSES.map((st) => (
              <option key={st} value={st}>
                {RESEARCH_STATUS_LABELS[st]}
              </option>
            ))}
          </select>
        </div>
        <div className="ap-cell ap-cell-wide">
          <label htmlFor={`${ids}-title`}>Titre</label>
          <input
            ref={title}
            id={`${ids}-title`}
            className="field-in"
            value={item.title}
            maxLength={300}
            aria-invalid={error && !item.title.trim() ? true : undefined}
            aria-describedby={error ? `${ids}-error` : undefined}
            onChange={(e) => set("title", e.target.value)}
          />
        </div>
        <div className="ap-cell ap-cell-wide">
          <label htmlFor={`${ids}-authors`}>Auteurs, dans l&apos;ordre de la publication</label>
          <input id={`${ids}-authors`} className="field-in" value={authors} spellCheck={false} placeholder="Ada Martin, Bo Chen" onChange={(e) => setAuthors(e.target.value)} />
        </div>
        <div className="ap-cell">
          <label htmlFor={`${ids}-position`}>Ta place parmi les auteurs</label>
          <select
            id={`${ids}-position`}
            className="field-in ap-select"
            value={item.position === null || item.position > names.length ? "" : String(item.position)}
            disabled={names.length === 0}
            onChange={(e) => set("position", e.target.value === "" ? null : Number(e.target.value))}
          >
            <option value="">Non renseignée</option>
            {names.map((name, i) => (
              <option key={`${i}-${name}`} value={String(i + 1)}>
                {ordinal(i + 1)} ({name})
              </option>
            ))}
          </select>
        </div>
        <div className="ap-cell">
          <label htmlFor={`${ids}-venue`}>Où : conférence, revue, labo</label>
          <input id={`${ids}-venue`} className="field-in" value={item.venue} maxLength={160} placeholder="NeurIPS 2026" onChange={(e) => set("venue", e.target.value)} />
        </div>
        <div className="ap-cell">
          <label htmlFor={`${ids}-date`}>Date</label>
          <input id={`${ids}-date`} className="field-in" type="month" value={item.date.length === 7 ? item.date : ""} onChange={(e) => set("date", e.target.value)} />
        </div>
        <div className="ap-cell">
          <label htmlFor={`${ids}-link`}>Lien : arXiv, DOI, PDF, dépôt</label>
          <input
            id={`${ids}-link`}
            className="field-in"
            type="url"
            inputMode="url"
            value={link}
            spellCheck={false}
            placeholder="https://arxiv.org/abs/…"
            aria-invalid={error && link.trim() && !webLink(link) ? true : undefined}
            aria-describedby={error ? `${ids}-error` : undefined}
            onChange={(e) => setLink(e.target.value)}
          />
        </div>
        <div className="ap-cell">
          <label htmlFor={`${ids}-supervisor`}>Encadrant·e (facultatif)</label>
          <input id={`${ids}-supervisor`} className="field-in" value={item.supervisor} maxLength={100} onChange={(e) => set("supervisor", e.target.value)} />
        </div>
      </div>
      {error ? (
        <p className="ap-error" id={`${ids}-error`} role="alert">
          {error}
        </p>
      ) : null}
      <div className="rs-buttons">
        <button className="btn btn-sm btn-primary" type="submit">
          Enregistrer
        </button>
        <button className="btn btn-sm btn-subtle" type="button" onClick={onCancel}>
          Annuler
        </button>
      </div>
    </form>
  );
}
