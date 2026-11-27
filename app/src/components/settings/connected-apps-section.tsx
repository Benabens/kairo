"use client";

/**
 * Réglages › Applications connectées : les clients OAuth autorisés à lire le compte par le serveur
 * MCP de Kairo (Claude, ChatGPT, un éditeur…), et « Révoquer » (deux temps : le bouton demande
 * confirmation). Révoquer est toujours permis, abonnement ou non. Dessous : « Laisser l'assistant
 * écrire sans me demander » (`mcp_preference`, lib/mcp-preference.ts), masqué tant que la table
 * n'existe pas.
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import type { McpPreferenceState } from "@/lib/mcp-preference";
import { revokeConnectedAppAction, setMcpConfirmWritesAction } from "@/lib/oauth-grants-actions";
import { read } from "@/lib/read";
import type { ConnectedApp, ConnectedAppsState } from "@/lib/oauth-consent";
import { useTakePreload } from "./preload";
import { MCP_PAGE_URL_FR } from "@/lib/mcp/page";

function fmtDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("fr-CH", { day: "numeric", month: "long", year: "numeric" });
}

export function ConnectedAppsSection() {
  const [state, setState] = useState<ConnectedAppsState | null>(null);
  const takePreload = useTakePreload("apps");
  const load = () => {
    setState(null);
    (takePreload() ?? read("connected-apps")).then(setState, () => setState({ ok: false, error: "Liste des applications illisible pour l'instant." }));
  };
  useEffect(load, [takePreload]);

  return (
    <section className="set-sect" id="applications" aria-labelledby="apps-title">
      <h2 id="apps-title">Applications connectées</h2>
      <p className="set-intro">
        Les applications que tu as autorisées à accéder à ton compte par le serveur MCP de Kairo. Elles lisent ton compte à ta demande,
        le modifient selon le réglage ci-dessous et n&apos;envoient jamais de candidature.{" "}
        <Link className="tlink-btn" href={MCP_PAGE_URL_FR}>
          Connecter un assistant
        </Link>
      </p>
      {state === null ? (
        <p className="dim" role="status">
          Chargement…
        </p>
      ) : !state.ok ? (
        <p className="login-msg error" role="alert">
          {state.error}{" "}
          <button type="button" className="tlink-btn" onClick={load}>
            Réessayer
          </button>
        </p>
      ) : state.apps.length === 0 ? (
        <p className="block-empty">Aucune application connectée. Quand tu autorises un assistant (Claude, ChatGPT, ton éditeur…), il apparaît ici.</p>
      ) : (
        <ul className="apps-list">
          {state.apps.map((app) => (
            <AppRow key={app.clientId} app={app} onRevoked={() => setState({ ok: true, apps: state.apps.filter((a) => a.clientId !== app.clientId) })} />
          ))}
        </ul>
      )}
      <WritesPreference />
    </section>
  );
}

/**
 * L'interrupteur montre l'inverse de la colonne : allumé = `confirm_writes` faux. Changement
 * optimiste, rétabli si l'écriture échoue ; table absente = rien à montrer.
 */
function WritesPreference() {
  const [pref, setPref] = useState<McpPreferenceState | null>(null);
  const [busy, setBusy] = useState(false);
  const takePreload = useTakePreload("mcp");
  useEffect(() => {
    let live = true;
    (takePreload() ?? read("mcp-preference")).then(
      (p) => live && setPref(p),
      () => live && setPref({ kind: "error" }),
    );
    return () => {
      live = false;
    };
  }, [takePreload]);
  if (pref === null || pref.kind === "missing") return null;

  const autonomous = pref.kind === "ok" && !pref.confirmWrites;
  const toggle = async (next: boolean) => {
    if (pref.kind !== "ok" || busy) return;
    const before = pref;
    setPref({ kind: "ok", confirmWrites: !next });
    setBusy(true);
    const r = await setMcpConfirmWritesAction(!next).catch(() => ({ ok: false as const, error: "Réglage non enregistré. Réessaie dans un instant.", missing: false }));
    setBusy(false);
    if (r.ok) {
      toast(next ? "L'assistant écrit désormais sans te demander." : "L'assistant te demandera de confirmer chaque modification.");
    } else if (r.missing) {
      setPref({ kind: "missing" });
    } else {
      setPref(before);
      toast(r.error);
    }
  };

  return (
    <section className="set-sect" aria-labelledby="apps-writes-title">
      <h2 id="apps-writes-title">Modifications par l&apos;assistant</h2>
      <Switch
        label="Laisser l'assistant écrire sans me demander à chaque fois"
        hint="La plupart de ses modifications restent annulables 7 jours : demande-lui d'annuler. Il n'envoie jamais de candidature ni de message."
        checked={autonomous}
        disabled={pref.kind !== "ok" || busy}
        onChange={(e) => toggle(e.currentTarget.checked)}
      />
      {pref.kind === "error" ? (
        <p className="dim" role="status">
          Réglage illisible pour l&apos;instant. Recharge la page dans un instant.
        </p>
      ) : null}
    </section>
  );
}

function AppRow({ app, onRevoked }: { app: ConnectedApp; onRevoked: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const revoke = async () => {
    setBusy(true);
    const r = await revokeConnectedAppAction(app.clientId).catch(() => ({ ok: false as const, error: "Révocation impossible pour l'instant." }));
    setBusy(false);
    if (r.ok) {
      toast(`Accès de ${app.name} retiré.`);
      onRevoked();
    } else {
      toast(r.error);
      setConfirming(false);
    }
  };
  const since = fmtDate(app.grantedAt);
  return (
    <li className="apps-row">
      {app.logo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="consent-logo" src={app.logo} alt="" width={30} height={30} referrerPolicy="no-referrer" />
      ) : (
        <span className="consent-logo consent-initial" aria-hidden="true">
          {app.initial}
        </span>
      )}
      <div className="apps-row-text">
        <b>{app.name}</b>
        <span>
          {since ? `Autorisée le ${since}` : "Autorisée"}
          {app.site ? ` · ${app.site}` : ""}
        </span>
        {confirming ? <span>Elle perd l&apos;accès tout de suite ; un jeton déjà émis expire au plus tard dans l&apos;heure.</span> : null}
      </div>
      <div className="apps-row-acts">
        {confirming ? (
          <>
            <button type="button" className="btn btn-sm btn-ghost" disabled={busy} onClick={() => setConfirming(false)}>
              Garder
            </button>
            <button type="button" className="btn btn-sm btn-ghost iv-danger" disabled={busy} onClick={revoke}>
              {busy ? "Révocation…" : `Révoquer ${app.name}`}
            </button>
          </>
        ) : (
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirming(true)} aria-label={`Révoquer l'accès de ${app.name}`}>
            Révoquer
          </button>
        )}
      </div>
    </li>
  );
}
