"use client";

/**
 * État d'attente du shell, rendu à la place de l'app quand ses données n'ont pas pu être lues alors
 * que la session est valide — on recharge seul, sans purge ni redirection :
 * - `clock_skew` : Supabase refuse encore un jeton FRAIS (« JWT issued at future », décalage
 *   d'horloge Auth ↔ PostgREST) après ~15 s de réessais serveur ; recharge jusqu'à ce que
 *   l'horloge de PostgREST ait rattrapé le jeton ;
 * - `busy` : la base a dépassé son délai deux fois de suite (QA du 27/10) ; trois rechargements
 *   automatiques au plus, puis un bouton (recharger en boucle une base saturée l'achèverait).
 */
import { useEffect, useState } from "react";

const RELOAD_AFTER_MS = { clock_skew: 4000, busy: 3000 } as const;
const BUSY_AUTO_RELOADS = 3;
const KEY = { clock_skew: "kairo-skew-wait", busy: "kairo-busy-wait" } as const;
/** Au-delà, une nouvelle attente repart de zéro (le compteur vit dans l'onglet). */
const BUSY_FORGET_MS = 2 * 60_000;

type Reason = keyof typeof RELOAD_AFTER_MS;

function readTries(reason: Reason): number {
  try {
    const raw = sessionStorage.getItem(KEY[reason]) ?? "";
    if (reason === "clock_skew") return Number(raw || "0");
    const [n, at] = raw.split(":").map(Number);
    return Number.isFinite(n) && Date.now() - (at || 0) < BUSY_FORGET_MS ? n : 0;
  } catch {
    return 0;
  }
}

function writeTries(reason: Reason, n: number) {
  try {
    sessionStorage.setItem(KEY[reason], reason === "clock_skew" ? String(n) : `${n}:${Date.now()}`);
  } catch {
    /* stockage indisponible : on recharge quand même */
  }
}

export function ShellWait({ reason }: { reason: Reason }) {
  const [tries, setTries] = useState(0);
  const stopped = reason === "busy" && tries >= BUSY_AUTO_RELOADS;

  useEffect(() => {
    const n = readTries(reason);
    setTries(n);
    if (reason === "busy" && n >= BUSY_AUTO_RELOADS) return;
    const t = setTimeout(() => {
      writeTries(reason, n + 1);
      window.location.reload();
    }, RELOAD_AFTER_MS[reason]);
    return () => clearTimeout(t);
  }, [reason]);

  if (reason === "busy") {
    return (
      <main className="login-wrap" aria-busy={!stopped}>
        <div className="login-card panel" role="status">
          <h1>{stopped ? "Kairo ne répond pas encore" : "Kairo met du temps à répondre…"}</h1>
          <p className="login-lede">
            {stopped
              ? "La base de données reste saturée. Réessaie dans une minute : tes données ne risquent rien."
              : "La base de données se réveille. La page se recharge d'elle-même dans quelques secondes — rien à faire."}
          </p>
          {stopped ? (
            <button
              className="btn btn-primary btn-block"
              type="button"
              onClick={() => {
                writeTries(reason, 0);
                window.location.reload();
              }}
            >
              Recharger
            </button>
          ) : null}
        </div>
      </main>
    );
  }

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
