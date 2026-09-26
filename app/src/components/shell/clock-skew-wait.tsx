"use client";

/**
 * État d'attente rendu quand Supabase refuse encore un jeton FRAIS (« JWT
 * issued at future », décalage d'horloge Auth ↔ PostgREST) après ~15 s de
 * réessais serveur. La session est valide : on recharge seul, sans purge ni
 * redirection, jusqu'à ce que l'horloge de PostgREST ait rattrapé le jeton.
 */
import { useEffect, useState } from "react";

const RELOAD_AFTER_MS = 4000;

export function ClockSkewWait() {
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let n = 0;
    try {
      n = Number(sessionStorage.getItem("kairo-skew-wait") ?? "0");
    } catch {
      /* stockage indisponible : on recharge quand même */
    }
    setTries(n);
    const t = setTimeout(() => {
      try {
        sessionStorage.setItem("kairo-skew-wait", String(n + 1));
      } catch {
        /* idem */
      }
      window.location.reload();
    }, RELOAD_AFTER_MS);
    return () => clearTimeout(t);
  }, []);

  return (
    <main className="login-wrap" aria-busy="true">
      <div className="login-card panel" role="status">
        <h1>Connexion en cours…</h1>
        <p className="login-lede">
          Supabase synchronise ta session (horloge en léger décalage). La page se recharge
          d&apos;elle-même dans quelques secondes — rien à faire.
          {tries >= 3 ? " Si ça dure, recharge à la main dans une minute : ta session est conservée." : ""}
        </p>
      </div>
    </main>
  );
}
