"use client";

/**
 * Fiche contact — ce que ce contact est pour toi, et ses Personnes liées (migration 145,
 * Réseau › Chemins du 20/10/2026). Dit par toi seul : rien n'est déduit d'un nom, d'un lieu
 * ou d'une note. Sans la 145 (`tieAvailable` faux), le sélecteur se tait et les Personnes
 * liées restent en lecture.
 */
import { useState } from "react";
import { LINK_LABELS, TIE_LABELS } from "@/lib/reseau/labels";
import { selectContact, useNetworkState, useNetworkStore } from "@/lib/reseau/store";
import type { Contact, ContactDetail, LinkKind, TieKind } from "@/lib/reseau/types";
import { LINK_KINDS, TIE_KINDS } from "@/lib/reseau/types";
import { Icon, Section } from "./ui";

/** « Pour toi » dans la colonne méta : famille, ami·e proche… — ou « connu·e de nom ». */
export function TieProp({ c, detail }: { c: Contact; detail: ContactDetail | undefined }) {
  const store = useNetworkStore();
  const tie = detail?.tie ?? null;
  const [label, setLabel] = useState(tie?.label ?? "");
  const [seen, setSeen] = useState(tie?.label ?? "");
  // La fiche relue (autre onglet, autre action) remplace ce qui était affiché.
  if ((tie?.label ?? "") !== seen) {
    setSeen(tie?.label ?? "");
    setLabel(tie?.label ?? "");
  }
  if (!detail || detail.tieAvailable === false) return null;

  function setKind(kind: TieKind | null) {
    void store.setTie(c.id, kind, kind ? label.trim() || null : null);
  }

  return (
    <div className="m-prop">
      <label htmlFor={`tie-${c.id}`}>Pour toi</label>
      <span className="val r-tie-row">
        <select id={`tie-${c.id}`} className="field-in r-tie-select" value={tie?.kind ?? ""} onChange={(e) => setKind((e.target.value || null) as TieKind | null)}>
          <option value="">Non précisé</option>
          {TIE_KINDS.map((k) => (
            <option key={k} value={k}>
              {k === "de_nom" ? "Connu·e de nom seulement" : TIE_LABELS[k].charAt(0).toUpperCase() + TIE_LABELS[k].slice(1)}
            </option>
          ))}
        </select>
        {tie && tie.kind !== "de_nom" ? (
          <input
            className="field-in r-tie-label"
            aria-label="En tes mots (facultatif)"
            placeholder="sœur, coloc de L3…"
            maxLength={60}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            onBlur={() => {
              if (label.trim() !== (tie.label ?? "")) void store.setTie(c.id, tie.kind, label.trim() || null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            }}
          />
        ) : null}
      </span>
    </div>
  );
}

/** Personnes liées : lire, typer, ajouter, retirer. */
export function RelatedSection({ c, detail }: { c: Contact; detail: ContactDetail }) {
  const store = useNetworkStore();
  const net = useNetworkState();
  const editable = detail.tieAvailable !== false;
  const [adding, setAdding] = useState(false);
  const linked = new Set(detail.related.map((r) => r.personId));
  const candidates = net.contacts.filter((x) => x.id !== c.id && !linked.has(x.id)).sort((a, b) => a.name.localeCompare(b.name, "fr"));
  const [other, setOther] = useState("");
  const [kind, setKind] = useState<LinkKind | "">("");
  const [how, setHow] = useState("");
  const [busy, setBusy] = useState(false);

  if (detail.related.length === 0 && !editable) return null;

  async function add() {
    // Rien de présélectionné : un lien entre deux personnes n'existe que si tu le choisis.
    const target = other;
    if (!target) return;
    setBusy(true);
    const r = await store.addPersonLink(c.id, target, kind || null, how.trim() || null);
    setBusy(false);
    if (r.ok) {
      setAdding(false);
      setOther("");
      setKind("");
      setHow("");
    }
  }

  return (
    <Section
      title="Personnes liées"
      id="r-related"
      action={
        editable && !adding && candidates.length > 0 ? (
          <button type="button" className="r-linkbtn" onClick={() => setAdding(true)}>
            Lier un contact
          </button>
        ) : null
      }
    >
      {detail.related.length === 0 && !adding ? (
        <p className="block-empty">Personne pour l&apos;instant : un lien écrit ici (sa sœur, un collègue) ouvre des chemins vers ses entreprises.</p>
      ) : null}
      <ul className="r-related">
        {detail.related.map((r) => (
          <li key={r.linkId}>
            <button type="button" className="r-linkbtn" onClick={() => store.openContact(r.personId)}>
              {selectContact(net, r.personId)?.name ?? r.name}
            </button>
            {editable ? (
              <select
                className="field-in r-linkkind"
                aria-label={`Type du lien avec ${r.name}`}
                value={r.kind ?? ""}
                onChange={(e) => void store.updatePersonLink(c.id, r.personId, r.linkId, (e.target.value || null) as LinkKind | null, r.how)}
              >
                <option value="">À préciser</option>
                {LINK_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {LINK_LABELS[k]}
                  </option>
                ))}
              </select>
            ) : null}
            {r.how ? <span className="r-hint">{r.how}</span> : null}
            {editable ? (
              <button type="button" className="iconbtn r-x" aria-label={`Retirer le lien avec ${r.name}`} onClick={() => void store.removePersonLink(c.id, r.personId, r.linkId)}>
                <Icon name="close" size={12} />
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {adding ? (
        <form
          className="r-form"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <div className="r-grid">
            <label className="r-field">
              <span>Contact</span>
              <select className="field-in" value={other} onChange={(e) => setOther(e.target.value)}>
                <option value="">Choisir un contact…</option>
                {candidates.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="r-field">
              <span>Lien</span>
              <select className="field-in" value={kind} onChange={(e) => setKind(e.target.value as LinkKind | "")}>
                <option value="">À préciser</option>
                {LINK_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {LINK_LABELS[k]}
                  </option>
                ))}
              </select>
            </label>
            <label className="r-field r-span2">
              <span>En tes mots (facultatif, lu dans les deux sens)</span>
              <input className="field-in" maxLength={120} placeholder="cousins, même équipe chez Optiver…" value={how} onChange={(e) => setHow(e.target.value)} />
            </label>
          </div>
          <div className="c-draft-acts">
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !other}>
              Lier
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAdding(false)}>
              Annuler
            </button>
          </div>
        </form>
      ) : null}
    </Section>
  );
}
