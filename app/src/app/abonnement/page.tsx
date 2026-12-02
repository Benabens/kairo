import { GmailRevoke } from "@/components/mail/gmail-connect";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AccountExportButton } from "@/components/billing/account-export-button";
import { DeleteAccountSection } from "@/components/settings/delete-account-section";
import { LegalFooter } from "@/components/legal/legal-footer";
import { EntryFrame } from "@/components/onboarding/entry";
import { checkoutClosedReason } from "@/lib/billing-server";
import { billingIdentity, subscriptionOf } from "@/lib/billing-session";
import { serverHasAccess } from "@/lib/data-server";
import { CONTACT_EMAIL, LEGAL_PATHS } from "@/lib/legal";
import { LIMITS } from "@/lib/plans";
import { paywallView, type PaywallInput } from "@/lib/paywall-view";
import { supabaseConfigured } from "@/lib/supabase-env";
import { createServerSupabase } from "@/lib/supabase-server";
import { PaywallActions } from "./paywall-actions";

export const metadata: Metadata = { title: "Abonnement" };
export const dynamic = "force-dynamic";

const CONTACT_MAIL = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent("Mon compte Kairo")}`;

/**
 * Sans Supabase (mode fixtures : captures, CI) : la page s'affiche sur un compte d'exemple,
 * dans l'état demandé par `?etat=` — jamais en production, où Supabase est configuré.
 */
const DEMO: Record<string, Partial<PaywallInput>> = {
  nouveau: {},
  ouvert: { closed: false },
  fini: { status: "canceled", hasCustomer: true },
  impaye: { status: "unpaid", hasCustomer: true },
  retour: { billing: "success" },
  annule: { billing: "cancel" },
  ferme: { checkoutOpen: false },
};

/**
 * Page d'abonnement (hors shell) — là où le paywall envoie un compte connecté sans abonnement
 * en cours (lib/paywall.ts), et où mène « S'abonner » depuis Réglages. Une seule offre, Kairo
 * Pro ; le paiement est la page Stripe (case CGV et renonciation à la rétractation). Restent
 * ouverts ici, abonné ou non : l'export des données, la déconnexion, la suppression du compte,
 * l'aide et les pages légales.
 */
export default async function SubscribePage({ searchParams }: { searchParams: Promise<{ billing?: string; etat?: string }> }) {
  const { billing, etat } = await searchParams;
  const back = billing === "success" || billing === "cancel" ? billing : null;

  let input: PaywallInput;
  let email: string;
  if (!supabaseConfigured) {
    input = { status: "none", hasCustomer: false, closed: true, billing: back, checkoutOpen: true, ...DEMO[etat ?? "nouveau"] };
    email = "toi@exemple.fr";
  } else {
    const sb = await createServerSupabase();
    const me = await billingIdentity(sb);
    if (!me) redirect("/login");
    // Le propriétaire n'a pas d'abonnement Kairo ; un abonné en cours n'a rien à acheter ici.
    if (me.owner) redirect("/reglages#abonnement");
    const [sub, access] = await Promise.all([subscriptionOf(sb, me.userId), serverHasAccess()]);
    // Retour de Stripe, paiement passé : l'accueil le confirme (« Ton abonnement Kairo Pro est actif »).
    if (sub.subscribed) redirect(back === "success" ? "/bienvenue?abonnement=actif" : "/");
    input = {
      status: sub.status,
      hasCustomer: Boolean(sub.stripeCustomerId),
      closed: !access,
      billing: back,
      checkoutOpen: checkoutClosedReason() === null,
    };
    email = me.email;
  }
  const view = paywallView(input);

  return (
    <EntryFrame stage="paywall">
      <main className="login-wrap">
        <div className="login-card panel paywall">
          <div>
            <h1>{view.title}</h1>
            <p className="login-lede">{view.lede}</p>
            {view.note ? <p className="paywall-note">{view.note}</p> : null}
          </div>
          {view.notice ? (
            <p className={`login-msg ${view.action === "closed" ? "error" : "ok"}`} role="status">{view.notice}</p>
          ) : null}
          <PaywallActions action={view.action} />
          {view.action === "checkout" || view.action === "closed" ? (
            <>
              <p className="paywall-quota">
                Chaque jour, {LIMITS.llm_scores_per_day} offres notées par l&apos;IA&nbsp;; chaque mois,{" "}
                {LIMITS.apply_dossiers_per_month} dossiers de candidature préparés par l&apos;IA. Le pipeline, les relances et le Réseau sont sans limite.
              </p>
              <p className="login-hint">
                La page de paiement te demande d&apos;accepter les <Link href={LEGAL_PATHS.cgv}>CGV</Link> et les{" "}
                <Link href={LEGAL_PATHS.cgu}>conditions d&apos;utilisation</Link>&nbsp;: le service démarre tout de suite, tu renonces donc au
                délai de rétractation de 14 jours. L&apos;abonnement se renouvelle automatiquement chaque mois ou chaque année, selon
                la formule, jusqu&apos;à ce que tu le résilies : tu peux le faire à tout moment, l&apos;accès reste ouvert jusqu&apos;à la
                fin de la période payée.
              </p>
            </>
          ) : null}
          {view.backToApp ? (
            <p className="login-hint">
              <Link href="/">Retour à Kairo</Link>
            </p>
          ) : null}
          <section className="paywall-account" aria-labelledby="paywall-account-title">
            <h2 id="paywall-account-title">Ton compte</h2>
            <p>
              Connecté avec <b>{email}</b>
            </p>
            <div className="paywall-actions">
              <AccountExportButton />
              <a className="btn btn-ghost" href="/auth/signout">Se déconnecter</a>
            </div>
            <GmailRevoke />
            <p>Une question&nbsp;: écris à <a href={CONTACT_MAIL}>{CONTACT_EMAIL}</a>.</p>
          </section>
          <DeleteAccountSection />
          <LegalFooter entry />
        </div>
      </main>
    </EntryFrame>
  );
}
