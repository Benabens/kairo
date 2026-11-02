"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Le bouton de `/auth/confirm` : un formulaire HTML ordinaire (POST vers /auth/verify, marche sans
 * JS), envoyé UNE fois. Un double clic posterait deux fois le même jeton à usage unique : le second
 * envoi tomberait sur « déjà utilisé » et la page l'afficherait à la place de la connexion réussie.
 */
export function ConfirmForm({ fields }: { fields: Record<string, string> }) {
  const sent = useRef(false);
  const [busy, setBusy] = useState(false);

  // Retour arrière depuis la page suivante (cache du navigateur) : le bouton redevient utilisable.
  useEffect(() => {
    const reset = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      sent.current = false;
      setBusy(false);
    };
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  return (
    <form
      method="post"
      action="/auth/verify"
      className="login-form"
      onSubmit={(e) => {
        if (sent.current) {
          e.preventDefault();
          return;
        }
        sent.current = true;
        setBusy(true);
      }}
    >
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <button className="btn btn-primary btn-block" type="submit" autoFocus aria-disabled={busy || undefined}>
        {busy ? "Connexion…" : "Se connecter"}
      </button>
    </form>
  );
}
