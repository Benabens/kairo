"use client";

/**
 * Pipeline › « En process » (test réel du 17/10, #38) : les entreprises où la personne est déjà
 * en process (OA, entretiens, candidature faite hors Kairo) — les voir, en ajouter une (même
 * sans offre dans Kairo), en retirer une. La fiche d'une offre dit la même chose pour son
 * entreprise (Plus › Je suis en process chez …). Rapprochement : `company_process_list`
 * (nom exact + alias explicites du Réseau), jamais par ressemblance.
 */
import { useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { toast } from "sonner";
import { useClickOutside } from "@/components/reseau/ui";
import { localToday as today, processSummary } from "@/lib/company-process";
import { useAppState, useAppStore } from "@/lib/store";

export function ProcessMenu() {
  const state = useAppState();
  const store = useAppStore();
  const list = state.companyProcesses;
  const [open, setOpen] = useState(false);
  const [company, setCompany] = useState("");
  const [since, setSince] = useState(today());
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const ids = { company: useId(), since: useId(), note: useId(), panel: useId() };
  useClickOutside(ref, () => setOpen(false), open);

  function onKey(e: ReactKeyboardEvent<HTMLDivElement>): void {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    setOpen(false);
    triggerRef.current?.focus();
  }

  async function add(): Promise<void> {
    const name = company.trim();
    if (!name || busy) return;
    setBusy(true);
    const error = await store.saveCompanyProcess(name, since || null, note.trim() || null);
    setBusy(false);
    if (error) return void toast.error(error);
    setCompany("");
    setNote("");
    setSince(today());
    toast.success(`${name} · en process, noté. Le copilote te demandera confirmation avant d'y préparer une candidature.`);
  }

  async function remove(id: string, name: string): Promise<void> {
    const error = await store.removeCompanyProcess(id);
    if (error) toast.error(error);
    else toast(`${name} · plus en process`);
  }

  return (
    <div className="dd" ref={ref} onKeyDown={onKey}>
      <button
        ref={triggerRef}
        type="button"
        className={`filter${list.length > 0 ? " on" : ""}`}
        aria-expanded={open}
        aria-controls={ids.panel}
        onClick={() => setOpen((v) => !v)}
      >
        En process <i>{list.length}</i>
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open ? (
        <div id={ids.panel} className="menu r-menu r-menu-right process-menu" role="dialog" aria-label="Entreprises où tu es en process">
          {list.length === 0 ? (
            <p className="process-empty">
              Aucune entreprise. Ajoute celles où tu passes déjà un OA ou des entretiens : Kairo le montrera sur leurs offres et
              te demandera confirmation avant d&apos;y préparer une candidature.
            </p>
          ) : (
            <ul className="process-list">
              {list.map((p) => (
                <li key={p.id}>
                  <span className="process-text">{processSummary(p)}</span>
                  <button type="button" className="tlink-btn" onClick={() => void remove(p.id, p.company)} aria-label={`Retirer ${p.company}`}>
                    Retirer
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form className="process-add" onSubmit={(e) => { e.preventDefault(); void add(); }}>
            <label htmlFor={ids.company}>Entreprise</label>
            <input id={ids.company} className="field-in" type="text" maxLength={200} value={company} placeholder="Qube Research & Technologies" onChange={(e) => setCompany(e.target.value)} required />
            <label htmlFor={ids.since}>Depuis le</label>
            <input id={ids.since} className="field-in" type="date" value={since} max={today()} onChange={(e) => setSince(e.target.value)} required />
            <label htmlFor={ids.note}>Note <span className="dim">(facultatif)</span></label>
            <input id={ids.note} className="field-in" type="text" maxLength={500} value={note} placeholder="OA reçu, entretien le 24/10…" onChange={(e) => setNote(e.target.value)} />
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !company.trim()}>Ajouter</button>
          </form>
          <p className="process-help dim">Écris le nom comme ses offres l&apos;écrivent. Deux noms pour la même entreprise (« QRT ») : lie-les dans le Réseau.</p>
        </div>
      ) : null}
    </div>
  );
}
