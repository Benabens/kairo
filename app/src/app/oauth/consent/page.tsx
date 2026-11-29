import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LegalFooter } from "@/components/legal/legal-footer";
import { KairoLockup } from "@/components/shell/brand";
import {
  CONSENT_NO_ACCESS,
  MCP_CAN,
  MCP_CANNOT,
  consentAccess,
  describeRedirect,
  loadConsent,
  parseAuthorizationId,
  recognizedClient,
  type ConsentView,
} from "@/lib/oauth-consent";
import { PAYWALL_PATH } from "@/lib/paywall";
import { supabaseConfigured } from "@/lib/supabase-env";
import { createServerSupabase } from "@/lib/supabase-server";
import { ConsentActions } from "./consent-actions";
import { MCP_PAGE_URL_FR } from "@/lib/mcp/page";

export const metadata: Metadata = { title: "Autoriser une application", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** Sans Supabase (mode fixtures : captures, CI) : une demande d'exemple, jamais en production. */
const DEMO: ConsentView = {
  authorizationId: "demo",
  client: { id: "demo", name: "Claude Code", initial: "C", logo: null, site: "claude.com" },
  redirect: describeRedirect("http://localhost:53682/callback"),
  scopes: [],
  email: "toi@exemple.fr",
};

/**
 * Consentement OAuth (hors shell, comme /abonnement) : Supabase Auth y renvoie la personne quand un
 * client MCP demande l'accès à son compte (« Authorization Path » du serveur OAuth). La connexion
 * est exigée par le middleware (retour ici après la connexion, cookie `kairo_oauth_return`).
 */
export default async function ConsentPage({ searchParams }: { searchParams: Promise<{ authorization_id?: string | string[]; etat?: string }> }) {
  const { authorization_id, etat } = await searchParams;

  if (!supabaseConfigured) {
    return <ConsentCard view={DEMO} canApprove={etat !== "sans-abonnement"} />;
  }

  const id = parseAuthorizationId(authorization_id);
  if (!id) {
    return (
      <Problem
        title="Demande d'accès incomplète"
        message="Il manque l'identifiant de la demande. Relance la connexion depuis ton application (ton assistant ou ton éditeur)."
      />
    );
  }

  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getClaims().catch(() => ({ data: null }));
  if (!auth?.claims?.sub) redirect("/login");

  // Accès vérifié AVANT de lire la demande : sans abonnement, pas de redirection automatique
  // vers le client même s'il avait déjà été autorisé.
  const access = await consentAccess(sb);
  const loaded = await loadConsent(sb, id);
  if (loaded.kind === "error") return <Problem title="Demande d'accès introuvable" message={loaded.message} />;
  if (loaded.kind === "redirect") {
    if (access) redirect(loaded.url);
    return <Problem title="Abonnement requis" message={CONSENT_NO_ACCESS} subscribe />;
  }
  return <ConsentCard view={loaded.view} canApprove={access} />;
}

function ConsentCard({ view, canApprove }: { view: ConsentView; canApprove: boolean }) {
  const { client, redirect: back } = view;
  const recognized = recognizedClient(back.full);
  return (
    <main className="login-wrap">
      <div className="login-card panel paywall consent">
        <KairoLockup height={28} />
        <div>
          <h1>Autoriser {client.name} à accéder à ton compte Kairo&nbsp;?</h1>
          <p className="login-lede">
            {client.name} passera par le serveur MCP de Kairo. Tu peux retirer cet accès à tout moment dans Réglages › Applications connectées.
          </p>
        </div>

        <section className="consent-client" aria-label="Application">
          {client.logo ? (
            // Logo déclaré par l'application (https seulement) ; aucune donnée du compte n'y part.
            // eslint-disable-next-line @next/next/no-img-element
            <img className="consent-logo" src={client.logo} alt="" width={36} height={36} referrerPolicy="no-referrer" />
          ) : (
            <span className="consent-logo consent-initial" aria-hidden="true">
              {client.initial}
            </span>
          )}
          <div className="consent-client-text">
            <b>{client.name}</b>
            {recognized ? (
              <span className="consent-badge" title="Adresse de retour officielle, vérifiée par Kairo">
                Application reconnue · {recognized}
              </span>
            ) : (
              <span className="consent-badge is-unverified">Application non vérifiée</span>
            )}
            {client.site ? <span>Site déclaré : {client.site}</span> : null}
            <span>
              Retour vers <b>{back.where}</b>
              {back.local ? " : une application installée sur cet appareil" : null}
            </span>
            <code className="consent-uri">{back.full}</code>
          </div>
        </section>

        {back.insecure ? (
          <p className="login-msg error" role="note">
            L&apos;adresse de retour n&apos;est pas chiffrée (http). N&apos;autorise que si tu sais exactement quelle application tu connectes.
          </p>
        ) : null}

        <section className="consent-rights" aria-labelledby="consent-can">
          <h2 id="consent-can">Ce qu&apos;elle pourra faire</h2>
          <ul>
            {MCP_CAN.map((t) => (
              <li key={t}>{t}</li>
            ))}
            {view.scopes.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          <h2>Ce qu&apos;elle ne pourra jamais faire</h2>
          <ul className="consent-never">
            {MCP_CANNOT.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </section>

        <p className="login-hint">
          Le nom, le logo et le site sont déclarés par l&apos;application elle-même. Vérifie l&apos;adresse de retour : c&apos;est là que Kairo enverra
          l&apos;autorisation. Tu n&apos;as rien lancé&nbsp;? Refuse. <a href={MCP_PAGE_URL_FR} target="_blank" rel="noopener">Comment marche la connexion d&apos;un assistant</a>
        </p>

        {!canApprove ? (
          <p className="login-msg error" role="status">
            {CONSENT_NO_ACCESS} <Link href={PAYWALL_PATH}>Voir l&apos;abonnement</Link>
          </p>
        ) : null}

        <ConsentActions authorizationId={view.authorizationId} canApprove={canApprove} clientName={client.name} />

        {view.email ? (
          <p className="login-hint">
            Connecté avec <b>{view.email}</b> · <a href="/auth/signout">Changer de compte</a>
          </p>
        ) : null}
        <LegalFooter />
      </div>
    </main>
  );
}

function Problem({ title, message, subscribe = false }: { title: string; message: string; subscribe?: boolean }) {
  return (
    <main className="login-wrap">
      <div className="login-card panel paywall consent">
        <KairoLockup height={28} />
        <div>
          <h1>{title}</h1>
          <p className="login-lede">{message}</p>
        </div>
        <p className="login-hint">
          {subscribe ? (
            <>
              <Link href={PAYWALL_PATH}>Voir l&apos;abonnement</Link> ·{" "}
            </>
          ) : null}
          <Link href="/">Retour à Kairo</Link>
        </p>
        <LegalFooter />
      </div>
    </main>
  );
}
