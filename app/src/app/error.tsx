"use client";

import { useEffect } from "react";
import Link from "next/link";
import { KairoMark } from "@/components/shell/brand";
import { reportClientError } from "@/lib/client-error";

/**
 * Frontière d'erreur globale (App Router) — client component obligatoire.
 * Sobre, aux couleurs Kairo, avec réessai (reset) et retour à l'accueil.
 */
export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Trace côté client pour diagnostic (pas de PII dans le message).
    console.error(error);
    reportClientError(error);
  }, [error]);

  return (
    <main className="status-wrap">
      <div className="status-card">
        <KairoMark className="status-mark" size={40} />
        <span className="status-code mono">Erreur</span>
        <h1>Quelque chose a lâché</h1>
        <p className="status-lede">
          Une erreur inattendue est survenue. Tu peux réessayer — si ça persiste,
          recharge la page ou relance un scan depuis la barre du haut.
        </p>
        <div className="status-actions">
          <button className="btn btn-primary" onClick={() => reset()}>
            Réessayer
          </button>
          <Link className="btn btn-ghost" href="/">
            Retour à Aujourd&apos;hui
          </Link>
        </div>
      </div>
    </main>
  );
}
