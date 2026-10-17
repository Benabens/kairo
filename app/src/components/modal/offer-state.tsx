"use client";

/**
 * Fiche : ce que Kairo sait de l'état de l'offre en dehors d'elle (test réel du 17/10).
 *
 * - Annonce retirée (passe de nuit, migration 125) : un bandeau dit quand et pourquoi ; le
 *   copilote ne la prépare plus (la fiche retire son bouton, le serveur refuse).
 * - « En process » dans l'entreprise (126) : saisi à la main ici ; l'Inbox le montre sur les
 *   offres de l'entreprise, la file « À envoyer » les garde hors du lot, et le copilote demande
 *   confirmation avant d'y préparer une nouvelle candidature.
 */
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";
import { fetchOfferExpiry } from "@/lib/data-actions";
import { confirmQuestion, IN_PROCESS_BADGE, processLine, processOf, type CompanyProcess } from "@/lib/company-process";
import { expiryHeadline, expiryWhy, type OfferExpiry } from "@/lib/offer-health";
import { useAppState, useAppStore } from "@/lib/store";

/** L'expiration de l'offre, lue à l'ouverture de la fiche ; `undefined` tant qu'elle n'est pas lue. */
export function useOfferExpiry(opportunityId: string | null): OfferExpiry | null | undefined {
  const [found, setFound] = useState<{ id: string; expiry: OfferExpiry | null } | null>(null);
  useEffect(() => {
    if (!opportunityId) return;
    let live = true;
    void fetchOfferExpiry(opportunityId).then(
      (expiry) => { if (live) setFound({ id: opportunityId, expiry }); },
      () => { if (live) setFound({ id: opportunityId, expiry: null }); },
    );
    return () => { live = false; };
  }, [opportunityId]);
  return found && found.id === opportunityId ? found.expiry : undefined;
}

export function RetiredNotice({ expiry }: { expiry: OfferExpiry }) {
  return (
    <div className="m-sect offer-retired" role="status">
      <h3>
        <span className="state-badge retired">Retirée</span> {expiryHeadline(expiry)}
      </h3>
      <p>{expiryWhy(expiry)}{expiry.evidence ? <span className="dim"> Vu : {expiry.evidence}.</span> : null}</p>
      <p className="dim">Kairo l&apos;a sortie de ton Inbox et de la file « À envoyer ». Elle reste ici et au Pipeline.</p>
    </div>
  );
}

/** Le process en cours dans l'entreprise de cette offre, d'après la liste du compte. */
export function useCompanyProcess(company: string | null | undefined): CompanyProcess | null {
  const state = useAppState();
  return processOf(company, state.companyProcesses);
}

const today = (): string => new Date().toISOString().slice(0, 10);

/**
 * La ligne « En process chez X depuis le … » et son formulaire. `editRequest` : compteur que
 * le menu « Plus » incrémente pour ouvrir le formulaire (un second clic le rouvre).
 */
export function CompanyProcessLine({ company, editRequest }: { company: string; editRequest: number }) {
  const store = useAppStore();
  const process = useCompanyProcess(company);
  const [editing, setEditing] = useState(false);
  const [since, setSince] = useState(today());
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const sinceId = useId();
  const noteId = useId();

  useEffect(() => {
    if (editRequest === 0) return;
    setSince(process?.since ?? today());
    setNote(process?.note ?? "");
    setEditing(true);
  }, [editRequest]); // eslint-disable-line react-hooks/exhaustive-deps

  async function save(): Promise<void> {
    if (busy) return;
    setBusy(true);
    const error = await store.saveCompanyProcess(process?.company ?? company, since || null, note.trim() || null);
    setBusy(false);
    if (error) return void toast.error(error);
    setEditing(false);
    toast.success(`${process?.company ?? company} · en process, noté. Le copilote te demandera confirmation avant d'y préparer une candidature.`);
  }

  async function remove(): Promise<void> {
    if (!process || busy) return;
    setBusy(true);
    const error = await store.removeCompanyProcess(process.id);
    setBusy(false);
    if (error) return void toast.error(error);
    toast(`${process.company} · plus en process`);
  }

  if (editing) {
    return (
      <form className="m-sect process-form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <h3>En process chez {process?.company ?? company}</h3>
        <div className="process-fields">
          <label htmlFor={sinceId}>Depuis le</label>
          <input id={sinceId} className="field-in" type="date" value={since} max={today()} onChange={(e) => setSince(e.target.value)} required />
          <label htmlFor={noteId}>Note <span className="dim">(facultatif)</span></label>
          <input id={noteId} className="field-in" type="text" maxLength={500} value={note} placeholder="OA reçu, entretien le 24/10…" onChange={(e) => setNote(e.target.value)} />
        </div>
        <div className="process-acts">
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>Enregistrer</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(false)}>Annuler</button>
        </div>
      </form>
    );
  }
  if (!process) return null;
  return (
    <div className="process-line">
      <span className="state-badge process">{IN_PROCESS_BADGE}</span>
      <span className="process-text">{processLine(process).replace(/^En process /, "")}</span>
      <button type="button" className="tlink-btn" onClick={() => { setSince(process.since); setNote(process.note ?? ""); setEditing(true); }}>Modifier</button>
      <button type="button" className="tlink-btn" onClick={() => void remove()} disabled={busy}>Retirer</button>
    </div>
  );
}

/** La question avant que le copilote prépare une candidature dans une entreprise en process. */
export function ProcessConfirm({ process, message, onConfirm, onCancel }: {
  process: CompanyProcess | null;
  /** Le refus du serveur, quand c'est lui qui a vu le process (liste de la fiche pas à jour). */
  message?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="process-confirm" role="alert">
      <p>{process ? confirmQuestion(process) : message}</p>
      {process?.note ? <p className="dim">{process.note}</p> : null}
      <div className="process-acts">
        <button type="button" className="btn btn-primary btn-sm" onClick={onConfirm}>Préparer quand même</button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>Annuler</button>
      </div>
    </div>
  );
}
