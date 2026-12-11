"use client";

/**
 * Supprimer le compte (Réglages › Compte, et la page d'abonnement) : on retape l'adresse du compte
 * pour confirmer — la même règle côté serveur (lib/account-delete.ts, `confirmationMatches`).
 * La procédure (abonnement résilié, carte, fichiers, données, e-mail de confirmation) est dans
 * lib/account-delete-server.ts ; ici, seulement le geste et ce qu'il entraîne.
 */
import { useId, useRef, useState } from "react";
import { AccountExportButton } from "@/components/billing/account-export-button";

const sameAddress = (typed: string, email: string) => typed.trim().toLowerCase() === email.trim().toLowerCase();

/** `compact` (page d'abonnement, labo entree-hero) : fermée, la section n'est qu'un lien. */
export function DeleteAccountSection({ email, compact = false }: { email: string | null; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const ready = Boolean(email) && sameAddress(typed, email ?? "");

  function start() {
    setOpen(true);
    // Le champ prend le focus à l'ouverture : on enchaîne au clavier.
    requestAnimationFrame(() => input.current?.focus());
  }

  function keep() {
    setOpen(false);
    setTyped("");
    setError(null);
  }

  async function remove(e: React.FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    const res = await fetch("/api/account/delete", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirmation: typed }),
    }).catch(() => null);
    const json = (await res?.json().catch(() => ({}))) as { error?: string } | undefined;
    if (!res?.ok) {
      setError(json?.error ?? "Kairo ne répond pas : rien n'a été supprimé. Vérifie ta connexion, puis réessaie.");
      setBusy(false);
      return;
    }
    window.location.assign("/login?compte=supprime");
  }

  if (compact && !open) {
    return (
      <button type="button" className="paywall-link" onClick={start}>
        Supprimer le compte…
      </button>
    );
  }

  return (
    <section className="set-sect" aria-labelledby="delete-account-title">
      <h2 id="delete-account-title">Supprimer le compte</h2>
      {!open ? (
        <div className="set-field">
          <div className="lab">
            <b>Suppression définitive</b>
            <span>Ton abonnement est résilié et tout ce que tu as mis dans Kairo est effacé.</span>
          </div>
          <p className="set-static">
            <button type="button" className="btn btn-ghost" onClick={start}>Supprimer mon compte…</button>
          </p>
        </div>
      ) : (
        <form className="set-danger" onSubmit={remove} aria-describedby={hintId}>
          <div id={hintId} className="set-danger-text">
            <p><b>Supprimer ton compte efface tout, sans retour possible.</b></p>
            <ul>
              <li>Ton abonnement est résilié tout de suite, sans prélèvement de plus ni remboursement de la période en cours.</li>
              <li>Tes candidatures, ton Réseau, tes documents et la connexion à Gmail sont effacés.</li>
              <li>Tu reçois un e-mail qui confirme la suppression.</li>
            </ul>
            <p>Pour en garder une copie, exporte tes données avant.</p>
          </div>
          <p><AccountExportButton /></p>
          <label htmlFor="delete-confirm">
            Pour confirmer, écris l&apos;adresse de ton compte{email ? <> : <b className="set-danger-mail">{email}</b></> : null}
          </label>
          <input
            ref={input}
            id="delete-confirm"
            className="field-in"
            type="email"
            inputMode="email"
            value={typed}
            onChange={(ev) => setTyped(ev.target.value)}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            placeholder={email ?? "ton adresse"}
            disabled={busy}
            aria-invalid={error ? true : undefined}
          />
          {error ? <p className="login-msg error" role="alert">{error}</p> : null}
          <div className="set-actions">
            <button type="button" className="btn btn-ghost" onClick={keep} disabled={busy}>Garder mon compte</button>
            <button type="submit" className="btn btn-danger" disabled={busy || !ready} aria-busy={busy}>
              {busy ? "Suppression…" : "Supprimer définitivement"}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
