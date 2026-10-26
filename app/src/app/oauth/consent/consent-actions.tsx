"use client";

/**
 * Boutons Autoriser / Refuser : l'action serveur rend l'adresse du client, on y navigue. Désactivés
 * jusqu'à l'hydratation (un POST natif vers une adresse tierce serait bloqué par la CSP), puis
 * pendant l'envoi ; une seule réponse par demande.
 */
import { useEffect, useState, useTransition } from "react";
import { decideConsentAction } from "./actions";

export function ConsentActions({ authorizationId, canApprove, clientName }: { authorizationId: string; canApprove: boolean; clientName: string }) {
  const [ready, setReady] = useState(false);
  const [pending, start] = useTransition();
  const [chosen, setChosen] = useState<"approve" | "deny" | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setReady(true), []);

  const decide = (decision: "approve" | "deny") => {
    setError(null);
    setChosen(decision);
    start(async () => {
      const r = await decideConsentAction(authorizationId, decision);
      if (r.ok) {
        window.location.assign(r.url);
        return;
      }
      setChosen(null);
      setError(r.error);
    });
  };

  const busy = !ready || pending || chosen !== null;
  return (
    <div className="consent-actions">
      {error ? (
        <p className="login-msg error" role="alert">
          {error}
        </p>
      ) : null}
      {chosen && !error ? (
        <p className="login-msg ok" role="status">
          {chosen === "approve" ? `Accès autorisé : retour vers ${clientName}…` : `Accès refusé : retour vers ${clientName}…`}
        </p>
      ) : null}
      <div className="paywall-actions">
        {canApprove ? (
          <button type="button" className="btn btn-primary consent-cta" disabled={busy} onClick={() => decide("approve")}>
            Autoriser l&apos;accès
          </button>
        ) : null}
        <button type="button" className="btn btn-ghost consent-cta" disabled={busy} onClick={() => decide("deny")}>
          Refuser
        </button>
      </div>
    </div>
  );
}
