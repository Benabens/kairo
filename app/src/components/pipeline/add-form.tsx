"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { SPACE_LABELS } from "@/lib/constants";
import { useAppStore } from "@/lib/store";
import type { ApplicationStatus, Space } from "@/lib/types";

/**
 * Ajout manuel : une annonce vue ailleurs (cooptation, mail, site carrière)
 * entre directement dans l'étape choisie. L'offre naît côté serveur (source
 * « Ajout manuel », pas encore scorée — le prochain rattrapage la notera) ;
 * si le scraper la connaît déjà, c'est cette annonce-là qui est suivie.
 */
export function AddCardForm({
  label,
  status,
  space,
  onClose,
}: {
  label: string;
  status: ApplicationStatus;
  space: Space;
  onClose: () => void;
}) {
  const store = useAppStore();
  const [title, setTitle] = useState("");
  const [company, setCompany] = useState("");
  const [url, setUrl] = useState("");
  const [location, setLocation] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const firstRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    firstRef.current?.focus();
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;
    if (!title.trim() || !company.trim()) {
      setError("Titre et entreprise obligatoires.");
      return;
    }
    setPending(true);
    setError(null);
    try {
      const opp = await store.addManual({ title, company, url, location, space, status });
      toast(`${opp.company} · ajouté dans ${label}`, {
        action: { label: "Ouvrir", onClick: () => store.openDrawer(opp.id) },
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setPending(false);
    }
  }

  return (
    <form
      className="col-addform"
      onSubmit={submit}
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}
      aria-label={`Ajouter une candidature dans ${label}`}
    >
      {/* Le placeholder n'est pas un libellé : chaque champ porte son aria-label. */}
      <input ref={firstRef} className="field-in" aria-label="Intitulé du poste (obligatoire)" placeholder="Intitulé du poste *" value={title} onChange={(e) => setTitle(e.target.value)} required aria-invalid={error ? true : undefined} aria-describedby={error ? "col-add-err" : undefined} />
      <input className="field-in" aria-label="Entreprise (obligatoire)" placeholder="Entreprise *" value={company} onChange={(e) => setCompany(e.target.value)} required aria-invalid={error ? true : undefined} aria-describedby={error ? "col-add-err" : undefined} />
      <input className="field-in" aria-label="Lien de l'annonce" placeholder="Lien de l'annonce" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} />
      <input className="field-in" aria-label="Lieu (ou Remote)" placeholder="Lieu (ou Remote)" value={location} onChange={(e) => setLocation(e.target.value)} />
      {error ? <p className="err" role="alert" id="col-add-err">{error}</p> : null}
      <p className="hint">Dans {SPACE_LABELS[space]}. Offre pas encore notée : elle le sera au prochain rattrapage.</p>
      <div className="row">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} disabled={pending}>Annuler</button>
        <button type="submit" className="btn btn-primary btn-sm" disabled={pending}>{pending ? "Ajout…" : "Ajouter la candidature"}</button>
      </div>
    </form>
  );
}
