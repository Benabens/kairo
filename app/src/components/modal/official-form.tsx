"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { AGGREGATOR_LABELS, aggregatorOf, PLATFORM_LABELS, platformOfOffer } from "@/lib/ats";
import { saveOfficialForm, type OfficialFormState } from "@/lib/data-actions";
import { officialUrlProblem, webSearchUrl } from "@/lib/official-form";
import type { Application, Opportunity } from "@/lib/types";
import { read } from "@/lib/read";

/** Une adresse, dite courte : son hôte et le début de son chemin. */
function shortUrl(url: string): string {
  try {
    const u = new URL(url);
    const path = u.pathname.length > 38 ? `${u.pathname.slice(0, 36)}…` : u.pathname;
    return `${u.hostname}${path === "/" ? "" : path}`;
  } catch {
    return url;
  }
}

/**
 * Fiche d'une offre vue sur un agrégateur (LinkedIn, Indeed) : où candidater pour de bon.
 * Le copilote ne lit ni n'écrit rien sur un agrégateur, et Kairo ne le lit jamais par robot :
 * l'adresse officielle vient du catalogue (la même annonce, tenue d'une page carrière) ou de la
 * personne — elle choisit parmi les annonces de l'employeur, ou colle l'adresse
 * (`lib/official-form.ts`, migration 112). Rien à montrer : rien n'est rendu.
 */
export function OfficialForm({ opp, app }: { opp: Opportunity; app: Application }) {
  const [state, setState] = useState<OfficialFormState | null>(null);
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const urlId = useId();
  const errorId = useId();

  useEffect(() => {
    let live = true;
    setState(null);
    void read("official-form", app.id, opp.id).then((s) => { if (live) setState(s); }, () => undefined);
    return () => { live = false; };
  }, [app.id, opp.id]);

  const aggregator = aggregatorOf(opp.url);
  if (!state || !aggregator) return null;
  const from = AGGREGATOR_LABELS[aggregator];

  async function save(next: string | null): Promise<void> {
    if (busy) return;
    const problem = next === null ? null : officialUrlProblem(next);
    if (problem) return setError(problem);
    setBusy(true);
    const result = await saveOfficialForm(app.id, next);
    setBusy(false);
    if (!result.ok) return setError(result.error);
    setError(null);
    setUrl("");
    setState((s) => (s ? { ...s, chosen: next === null ? null : next.trim() } : s));
    toast.success(next === null ? `${opp.company} · adresse retirée.` : `${opp.company} · le copilote ouvrira cette page de candidature.`);
  }

  function submit(event: FormEvent): void {
    event.preventDefault();
    void save(url);
  }

  const platform = state.kept ? PLATFORM_LABELS[platformOfOffer(state.kept) ?? "generic"] : null;

  return (
    <div className="m-sect official" id="formulaire-officiel">
      <h3>Formulaire officiel</h3>
      {state.chosen ? (
        <>
          <p>Le copilote ouvrira cette page à la place de l&apos;annonce {from} :</p>
          <p className="official-url">
            <a className="tlink-btn" href={state.chosen} target="_blank" rel="noopener noreferrer">{shortUrl(state.chosen)}</a>
            <button type="button" className="tlink-btn" onClick={() => void save(null)} disabled={busy}>Retirer</button>
          </p>
        </>
      ) : state.kept ? (
        <p>
          Kairo connaît cette annonce sur le site de l&apos;employeur ({platform}) : c&apos;est{" "}
          <a className="tlink-btn" href={state.kept.url} target="_blank" rel="noopener noreferrer">cette page</a> que le copilote ouvrira.
          Ce n&apos;est pas la bonne ? Indique la tienne ci-dessous.
        </p>
      ) : (
        <p>
          Cette offre vient de {from}, où le copilote ne remplit rien. Indique la page de candidature
          de l&apos;employeur : il l&apos;ouvrira à la place.
        </p>
      )}

      {!state.chosen && state.candidates.length > 0 ? (
        <>
          <p className="official-hint">Annonces de {opp.company} sur son site. Choisis la tienne :</p>
          <ul className="official-list">
            {state.candidates.map((c) => (
              <li key={c.id}>
                <button type="button" className="official-row" onClick={() => void save(c.url ?? "")} disabled={busy}>
                  <span className="t">{c.title}</span>
                  <span className="loc">{c.location ?? ""}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {!state.chosen ? (
        <>
          <form className="src-form official-form" onSubmit={submit} noValidate>
            <div className="ap-cell">
              <label htmlFor={urlId}>Adresse de la page de candidature</label>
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
            <button type="submit" className="btn btn-ghost btn-sm" disabled={busy || !url.trim()}>
              {busy ? "Enregistrement…" : "Enregistrer"}
            </button>
          </form>
          {error ? <p id={errorId} className="login-msg error" role="alert">{error}</p> : null}
          <p className="official-hint">
            Tu ne l&apos;as pas sous la main ?{" "}
            <a className="tlink-btn" href={webSearchUrl(opp)} target="_blank" rel="noopener noreferrer">Chercher l&apos;annonce sur le web</a>
          </p>
        </>
      ) : null}
    </div>
  );
}
