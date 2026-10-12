"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PairedExtension } from "@/lib/copilot";
import { connectedExtensions, disconnectExtension, requestPairingCode } from "@/lib/copilot-client";
import { formatDateShort } from "@/lib/format";

/**
 * « Connecter l'extension » : l'appairage de l'extension du copilote depuis Kairo, où la
 * personne est déjà connectée (décision du 09/10). Kairo affiche un code à usage unique,
 * valable cinq minutes ; elle le tape dans le panneau de l'extension. Le code n'est montré
 * qu'ici, une fois : la base n'en garde que l'empreinte (migration 087).
 *
 * Utilisé dans Réglages › Copilote et dans la fiche (« Plus » › « Connecter l'extension »).
 */
export function PairExtension() {
  /** undefined : en cours de lecture ; null : on ne sait pas (panne) — jamais « aucune » à tort. */
  const [extensions, setExtensions] = useState<PairedExtension[] | null | undefined>(undefined);
  const [code, setCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [expired, setExpired] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  /** Les extensions déjà connectées quand le code a été demandé : une de plus = c'est fait. */
  const known = useRef<Set<string>>(new Set());

  const refresh = useCallback(async () => {
    const list = await connectedExtensions();
    setExtensions(list);
    return list;
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Tant qu'un code est affiché : l'extension vient-elle de se connecter ? Et le code expire.
  useEffect(() => {
    if (!code) return;
    const poll = setInterval(() => {
      void connectedExtensions().then((list) => {
        if (!list?.some((e) => !known.current.has(e.id))) return;
        setExtensions(list);
        setCode(null);
        setStatus("Extension connectée. Rouvre ta candidature dans le copilote.");
      });
    }, 3000);
    const end = setTimeout(() => setExpired(true), Math.max(0, new Date(code.expiresAt).getTime() - Date.now()));
    return () => {
      clearInterval(poll);
      clearTimeout(end);
    };
  }, [code]);

  async function request() {
    setBusy(true);
    setError(null);
    setStatus(null);
    known.current = new Set(((await refresh()) ?? []).map((e) => e.id));
    const reply = await requestPairingCode();
    setBusy(false);
    if (!reply.ok) return setError(reply.message);
    setExpired(false);
    setCode({ code: reply.code, expiresAt: reply.expiresAt });
  }

  async function disconnect(id: string) {
    setError(null);
    const reply = await disconnectExtension(id);
    if (!reply.ok) return setError(reply.message);
    setStatus("Extension déconnectée. Elle redemandera un code.");
    void refresh();
  }

  const until = code ? new Date(code.expiresAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) : "";

  return (
    <div className="pair">
      {extensions === undefined ? (
        <p className="block-empty" role="status">Lecture des extensions connectées…</p>
      ) : extensions === null ? (
        <p className="block-empty" role="status">L&apos;état de l&apos;extension n&apos;a pas pu être lu. Recharge la page.</p>
      ) : extensions.length === 0 ? (
        <p className="block-empty">Aucune extension connectée à ce compte.</p>
      ) : (
        <div className="runs">
          {extensions.map((e) => (
            <div className="run-row" data-tone="ok" key={e.id}>
              <span className="when">{formatDateShort(e.connectedAt)}</span>
              <span className="what">Extension connectée</span>
              <span className="trig">
                <button type="button" className="tlink-btn" onClick={() => void disconnect(e.id)}>Déconnecter</button>
              </span>
            </div>
          ))}
        </div>
      )}

      {status ? <p className="login-msg ok" role="status">{status}</p> : null}

      {code ? (
        <div className="pair-code">
          <p className="pair-lab" id="pair-code-label">Code à taper dans le panneau de l&apos;extension</p>
          <output className="pair-digits" aria-labelledby="pair-code-label" aria-live="polite">{code.code}</output>
          <p className="pair-note">
            {expired ? "Ce code a expiré." : `Valable jusqu'à ${until}, pour une seule connexion.`}
          </p>
          <button type="button" className="btn btn-ghost" onClick={() => void request()} disabled={busy}>Nouveau code</button>
        </div>
      ) : (
        <button type="button" className="btn btn-primary" onClick={() => void request()} disabled={busy}>Connecter l&apos;extension</button>
      )}

      {error ? <p className="login-msg error" role="alert">{error}</p> : null}
    </div>
  );
}
