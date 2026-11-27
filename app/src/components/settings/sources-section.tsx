"use client";

/**
 * Réglages → « Entreprises suivies » (migration 095, docs/SOURCES.md).
 * Le compte colle l'adresse d'une page carrière ; la demande part en file et le worker la
 * vérifie au prochain scan (plateforme reconnue, la source répond). Aucune adresse n'est
 * lue depuis le navigateur ni depuis Vercel. Tant que la migration n'est pas appliquée, la
 * section ne s'affiche pas.
 */
import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { followCompany, unfollowCompany } from "@/lib/data-actions";
import { careersUrl, sourceRows, type SourcesState } from "@/lib/sources";
import { useTakePreload } from "./preload";
import { read } from "@/lib/read";

export function SourcesSection() {
  const [state, setState] = useState<SourcesState | null>(null);
  const [failed, setFailed] = useState(false);
  const [url, setUrl] = useState("");
  const [company, setCompany] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const urlId = useId();
  const companyId = useId();
  const errorId = useId();

  const takePreload = useTakePreload("sources");
  const load = useCallback(() => {
    setFailed(false);
    void (takePreload() ?? read("sources")).then(setState).catch(() => setFailed(true));
  }, [takePreload]);
  useEffect(load, [load]);

  if (failed) {
    return (
      <section className="set-sect" aria-labelledby="src-title">
        <h2 id="src-title">Entreprises suivies</h2>
        <p className="login-msg error" role="alert">
          Entreprises suivies illisibles pour l&apos;instant.{" "}
          <button type="button" className="tlink-btn" onClick={load}>Réessayer</button>
        </p>
      </section>
    );
  }
  if (!state) {
    return (
      <section className="set-sect" aria-labelledby="src-title" aria-busy="true">
        <h2 id="src-title">Entreprises suivies</h2>
        <p className="sr-only" role="status">Chargement des entreprises suivies…</p>
        <div className="sk sk-line" aria-hidden="true" style={{ width: "40%", height: 14 }} />
      </section>
    );
  }
  if (!state.available) return null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const checked = careersUrl(url);
    if (!checked.ok) {
      setError(checked.error);
      return;
    }
    setError(null);
    setBusy(true);
    const result = await followCompany(checked.url, company);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setUrl("");
    setCompany("");
    toast("Demande enregistrée : la page sera vérifiée au prochain scan.");
    load();
  };

  const unfollow = async (registryId: string, name: string) => {
    const result = await unfollowCompany(registryId);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast(`${name} n'est plus suivie.`);
    load();
  };

  const rows = sourceRows(state);

  return (
    <section className="set-sect" aria-labelledby="src-title">
      <h2 id="src-title">Entreprises suivies</h2>
      <p className="set-intro">
        Colle l&apos;adresse de la page carrière d&apos;une entreprise. Kairo reconnaît sa plateforme
        (Workday, Eightfold, Greenhouse…), vérifie qu&apos;elle répond, puis collecte ses offres à
        chaque scan.
      </p>
      <form className="src-form" onSubmit={(event) => void submit(event)} noValidate>
        <div className="ap-cell">
          <label htmlFor={companyId}>Entreprise (facultatif)</label>
          <input
            id={companyId}
            className="field-in"
            value={company}
            maxLength={120}
            autoComplete="organization"
            onChange={(event) => setCompany(event.target.value)}
          />
        </div>
        <div className="ap-cell">
          <label htmlFor={urlId}>Adresse de sa page carrière</label>
          <input
            id={urlId}
            className="field-in"
            type="url"
            inputMode="url"
            value={url}
            placeholder="https://"
            spellCheck={false}
            autoComplete="off"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            onChange={(event) => {
              setUrl(event.target.value);
              if (error) setError(null);
            }}
          />
        </div>
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !url.trim()}>
          {busy ? "Envoi…" : "Suivre"}
        </button>
      </form>
      {error ? (
        <p id={errorId} className="login-msg error" role="alert">{error}</p>
      ) : null}
      {rows.length === 0 ? (
        <p className="block-empty">Aucune entreprise suivie pour l&apos;instant.</p>
      ) : (
        <div className="runs" aria-live="polite">
          {rows.map((row) => (
            <div
              className="run-row src-row"
              data-tone={row.tone === "active" || row.tone === "error" ? row.tone : undefined}
              key={row.key}
            >
              <span className="when" title={row.title}>{row.title}</span>
              <span className="what">{row.detail}</span>
              <span className="trig">
                {row.meta}
                {row.registryId ? (
                  <button
                    type="button"
                    className="tlink-btn"
                    aria-label={`Ne plus suivre ${row.title}`}
                    onClick={() => void unfollow(row.registryId as string, row.title)}
                  >
                    Ne plus suivre
                  </button>
                ) : null}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
