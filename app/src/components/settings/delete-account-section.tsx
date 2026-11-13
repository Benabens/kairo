"use client";

import { useState } from "react";
import { AccountExportButton } from "@/components/billing/account-export-button";

export function DeleteAccountSection() {
  const [open, setOpen] = useState(false);
  const [word, setWord] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/account/delete", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirmation: word }) }).catch(() => null);
    const json = (await res?.json().catch(() => ({}))) as { error?: string } | undefined;
    if (!res?.ok) {
      setError(json?.error ?? "La suppression n'a pas abouti.");
      setBusy(false);
      return;
    }
    window.location.assign("/login?compte=supprime");
  }

  return (
    <section className="set-sect" aria-labelledby="delete-account-title">
      <h2 id="delete-account-title">Supprimer le compte</h2>
      {!open ? (
        <button type="button" className="btn btn-ghost" onClick={() => setOpen(true)}>Supprimer mon compte</button>
      ) : (
        <div className="set-danger">
          <p>Cette action résilie ton abonnement et efface définitivement ton compte et ses données. Exporte-les d&apos;abord si tu veux en garder une copie.</p>
          <AccountExportButton />
          <label htmlFor="delete-confirm">Écris <b>SUPPRIMER</b> pour confirmer</label>
          <input id="delete-confirm" className="field-in" value={word} onChange={(e) => setWord(e.target.value)} autoComplete="off" />
          {error ? <p className="login-msg error" role="alert">{error}</p> : null}
          <div className="set-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)} disabled={busy}>Garder mon compte</button>
            <button type="button" className="btn btn-danger" onClick={remove} disabled={busy || word !== "SUPPRIMER"}>{busy ? "Suppression…" : "Supprimer définitivement"}</button>
          </div>
        </div>
      )}
    </section>
  );
}
