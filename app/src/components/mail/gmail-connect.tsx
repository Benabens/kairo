"use client";

/**
 * « Connecter Gmail » (migration 177, docs/MAIL-CONNECT.md) : Courrier, Réglages et l'accueil.
 * Pour tous les comptes, le propriétaire compris. L'écran de Google « application non validée »
 * est annoncé AVANT de partir chez Google, avec quoi cliquer. Lecture seule ; Kairo ne garde
 * jamais le corps d'un e-mail ; « Déconnecter » révoque chez Google et efface le jeton.
 */
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Icon } from "@/components/ui/icons";
import { backfillLine, gmailFull, type GmailState } from "@/lib/mail-gmail";
import { disconnectGmailAction, fetchGmailState, gmailConnectedAction } from "@/lib/mail-actions";

export const GMAIL_START = "/api/mail/google/start";

/** Ce que Google montre tant qu'il n'a pas vérifié Kairo, et quoi cliquer. */
export function GmailConsentSteps() {
  return (
    <div className="gmail-steps" role="note">
      <p>
        Google va te demander l&apos;accès à Gmail <b>en lecture seule</b>. Tant qu&apos;il n&apos;a pas fini de vérifier Kairo, il affiche
        d&apos;abord « Google n&apos;a pas validé cette application » :
      </p>
      <ol>
        <li>clique « Paramètres avancés », puis « Accéder à Kairo (non sécurisé) » ;</li>
        <li>coche « Afficher vos e-mails et vos paramètres » ;</li>
        <li>clique « Continuer ».</li>
      </ol>
      <p className="dim">
        Kairo ne lit que les e-mails de recrutement (plateformes, employeurs, objets qui parlent d&apos;une candidature), ne garde jamais le corps
        d&apos;un e-mail et n&apos;écrit rien dans ta boîte. Tu déconnectes quand tu veux.
      </p>
    </div>
  );
}

export function GmailConnect({ state, line }: { state: GmailState; line?: string | null }) {
  const [box, setBox] = useState(state.box);
  const [asking, setAsking] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  // Le rattrapage avance pendant qu'on regarde : sa progression est relue chaque minute, tant
  // qu'il n'est pas fini et que la page est visible.
  const following = !!box && !box.backfillDoneAt;
  useEffect(() => {
    if (!following) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      fetchGmailState().then(
        (s) => s.box && setBox(s.box),
        () => undefined,
      );
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [following]);

  if (!state.available || !state.configured) {
    return <p className="dim">La connexion Gmail n&apos;est pas encore ouverte. En attendant, l&apos;adresse de suivi fait le même travail.</p>;
  }

  async function disconnect() {
    setBusy(true);
    try {
      const r = await disconnectGmailAction();
      if (!r.ok) {
        toast.error(`Impossible de déconnecter : ${r.error}`);
        return;
      }
      setBox(null);
      setConfirming(false);
      toast.success("Gmail déconnecté : l'accès est retiré chez Google dans les minutes qui suivent, le jeton est effacé.");
    } catch {
      toast.error("Impossible de déconnecter : recharge la page puis réessaie.");
    } finally {
      setBusy(false);
    }
  }

  if (box && asking) {
    // Reconnecter : la même annonce de l'écran Google qu'à la première connexion.
    return (
      <div className="gmail-box">
        <GmailConsentSteps />
        <div className="mail-acts">
          <a className="btn btn-primary btn-sm" href={GMAIL_START}>
            Continuer vers Google
          </a>
          <button type="button" className="btn btn-subtle btn-sm" onClick={() => setAsking(false)}>
            Plus tard
          </button>
        </div>
      </div>
    );
  }

  if (box) {
    return (
      <div className="gmail-box">
        <p>
          Connectée{box.address ? (
            <>
              {" : "}
              <b>{box.address}</b>
            </>
          ) : null}
          , en lecture seule, toutes les 15 minutes.
        </p>
        {line ? <p className="dim">{line}</p> : null}
        <p className="dim">{backfillLine(box)}</p>
        {box.error ? <p className="mail-why">{box.error}</p> : null}
        <div className="mail-acts">
          {box.error ? (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setAsking(true)}>
              Reconnecter Gmail
            </button>
          ) : null}
          {confirming ? (
            <>
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void disconnect()}>
                Déconnecter et retirer l&apos;accès
              </button>
              <button type="button" className="btn btn-subtle btn-sm" onClick={() => setConfirming(false)}>
                Garder
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-subtle btn-sm" onClick={() => setConfirming(true)}>
              Déconnecter
            </button>
          )}
        </div>
        {confirming ? (
          <p className="dim">Kairo ne lira plus ta boîte. Ton courrier et tes candidatures restent.</p>
        ) : null}
      </div>
    );
  }

  if (gmailFull(state)) {
    return (
      <p className="dim">
        La connexion Gmail est complète pour l&apos;instant ({state.slots?.cap} boîtes, la limite de Google tant qu&apos;il n&apos;a pas vérifié
        Kairo). L&apos;adresse de suivi fait le même travail.
      </p>
    );
  }

  return (
    <div className="gmail-box">
      <p>Kairo lit ta boîte en lecture seule, retrouve les candidatures envoyées depuis le 1er juillet et suit les réponses.</p>
      {asking ? (
        <>
          <GmailConsentSteps />
          <div className="mail-acts">
            <a className="btn btn-primary btn-sm" href={GMAIL_START}>
              Continuer vers Google
            </a>
            <button type="button" className="btn btn-subtle btn-sm" onClick={() => setAsking(false)}>
              Plus tard
            </button>
          </div>
        </>
      ) : (
        <div className="mail-acts">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setAsking(true)}>
            <Icon name="mail" size={14} />
            Connecter Gmail
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Page d'abonnement : sans abonnement, rien n'est lu, mais une boîte encore connectée se déconnecte
 * toujours (le paywall cache Courrier, pas ce droit-là).
 */
export function GmailRevoke() {
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    gmailConnectedAction().then(
      (c) => live && setConnected(c),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);
  if (!connected) return null;
  async function revoke() {
    setBusy(true);
    try {
      const r = await disconnectGmailAction();
      if (r.ok) {
        setConnected(false);
        toast.success("Gmail déconnecté : l'accès est retiré chez Google dans les minutes qui suivent, le jeton est effacé.");
      } else toast.error(`Impossible de déconnecter : ${r.error}`);
    } finally {
      setBusy(false);
    }
  }
  return (
    <p>
      Ta boîte Gmail est encore connectée à Kairo (rien n&apos;y est lu sans abonnement).{" "}
      <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void revoke()}>
        Déconnecter Gmail
      </button>
    </p>
  );
}
