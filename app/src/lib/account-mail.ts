/**
 * E-mails du compte et de l'abonnement (chantier compte-legal, 05/12/2026) sur le gabarit commun
 * « Nuit » (`emails/`, `lib/mail/templates.gen.ts`) : bienvenue, reçu de renouvellement, paiement
 * refusé, résiliation programmée, abonnement terminé, compte supprimé.
 *
 * Partie PURE (testée sans réseau) : `billingMailFor` dit quel e-mail un événement Stripe appelle
 * (null = aucun), `accountMail` le rend en HTML + texte. L'envoi passe par `sendMail`
 * (lib/billing-mail.ts), qui ne lève jamais. Le webhook n'envoie qu'à la PREMIÈRE application d'un
 * événement (`billing_event`) : Stripe peut rejouer, la personne ne reçoit qu'un e-mail.
 */
import type Stripe from "stripe";
import type { Mail } from "./billing-mail";
import { CONTACT_EMAIL, EDITOR, editorLine } from "./legal";
import { fillTemplate } from "./mail/fill";
import {
  ACCOUNT_COPY,
  CANCEL_SCHEDULED_HTML,
  DELETED_HTML,
  ENDED_HTML,
  INVOICE_HTML,
  PAYMENT_FAILED_HTML,
  WELCOME_HTML,
} from "./mail/templates.gen";

export type AccountMailKind = keyof typeof ACCOUNT_COPY;

const HTML: Record<AccountMailKind, string> = {
  welcome: WELCOME_HTML,
  invoice: INVOICE_HTML,
  paymentFailed: PAYMENT_FAILED_HTML,
  cancelScheduled: CANCEL_SCHEDULED_HTML,
  ended: ENDED_HTML,
  deleted: DELETED_HTML,
};

/** Commentaire de résiliation posé par la suppression du compte : l'e-mail « terminé » ne part pas. */
export const ACCOUNT_DELETED_COMMENT = "kairo:account-deleted";

/** Chemin (dans l'app) qui ouvre le portail Stripe sur la mise à jour de la carte. */
export const CARD_UPDATE_PATH = "/abonnement/carte";

const frenchDate = (ts: number) =>
  new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(ts * 1000));

/** « 9 € », « 4,50 € » : montant Stripe en centimes. */
const euros = (cents: number) =>
  `${(cents / 100).toLocaleString("fr-FR", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })} €`;

/** Valeurs communes à tous les e-mails : pied légal, contact. */
function common(): Record<string, string> {
  return { contact: CONTACT_EMAIL, editor: editorLine(), vat: EDITOR.vat };
}

/** Rend un e-mail : HTML (valeurs échappées par fillTemplate) + texte. Une valeur manquante lève (contrat de `fill.ts`). */
export function accountMail(kind: AccountMailKind, input: Record<string, string>): Mail {
  const copy = ACCOUNT_COPY[kind];
  const values = { ...common(), ...input };
  const plain = (s: string) => s.replace(/\{\{(\w+)\}\}/g, (_, k: string) => values[k] ?? "");
  const button = copy.cta && copy.url ? [`${copy.cta} : ${values[copy.url] ?? ""}`, ""] : [];
  const text = [
    plain(copy.title),
    "",
    plain(copy.why),
    "",
    ...(copy.facts.length ? [...copy.facts.map(([k, v]) => `${k} : ${plain(v)}`), ""] : []),
    plain(copy.detail),
    "",
    ...button,
    plain(copy.footer),
  ].join("\n");
  return { subject: plain(copy.subject), text, html: fillTemplate(HTML[kind], values) };
}

/** Ce qu'un événement Stripe demande d'envoyer. `to` null : l'adresse se lit sur le client Stripe. */
export interface BillingMail {
  kind: AccountMailKind;
  to: string | null;
  customerId: string | null;
  values: Record<string, string>;
}

const idOf = (ref: string | { id: string } | null | undefined): string | null => (!ref ? null : typeof ref === "string" ? ref : ref.id);

const planOf = (interval: string | null | undefined) => (interval === "year" ? "Kairo Pro, annuel" : "Kairo Pro, mensuel");

/**
 * Événement Stripe (déjà reconnu comme étant de Kairo par `applyStripeEvent`) → e-mail à envoyer.
 *  - renouvellement payé (`subscription_cycle`, montant > 0) → reçu ; le premier paiement a déjà le
 *    reçu de la commande (checkout) ;
 *  - paiement refusé → UN e-mail, au premier essai (Stripe relance plusieurs fois) ;
 *  - résiliation programmée (le drapeau ou la date de fin vient d'apparaître) → « s'arrête le … » ;
 *  - abonnement supprimé → « terminé », sauf quand c'est la suppression du compte qui l'arrête.
 */
export function billingMailFor(event: Stripe.Event, site: string): BillingMail | null {
  switch (event.type) {
    case "invoice.paid": {
      const inv = event.data.object;
      if (inv.billing_reason !== "subscription_cycle" || !(inv.amount_paid > 0)) return null;
      const line = inv.lines?.data?.[0] as (Stripe.InvoiceLineItem & { price?: { recurring?: { interval?: string } } }) | undefined;
      const paidAt = inv.status_transitions?.paid_at ?? inv.created;
      return {
        kind: "invoice",
        to: inv.customer_email ?? null,
        customerId: idOf(inv.customer),
        values: {
          plan: planOf(line?.price?.recurring?.interval),
          charged: euros(inv.amount_paid),
          date: frenchDate(paidAt),
          next: line?.period?.end ? frenchDate(line.period.end) : "dans Réglages › Compte & abonnement",
          invoice_url: inv.hosted_invoice_url ?? `${site}/reglages#abonnement`,
        },
      };
    }
    case "invoice.payment_failed": {
      const inv = event.data.object;
      if ((inv.attempt_count ?? 1) > 1) return null;
      return {
        kind: "paymentFailed",
        to: inv.customer_email ?? null,
        customerId: idOf(inv.customer),
        values: { charged: euros(inv.amount_due), card_url: `${site}${CARD_UPDATE_PATH}` },
      };
    }
    case "customer.subscription.updated": {
      const sub = event.data.object;
      const before = (event.data.previous_attributes ?? {}) as Partial<Stripe.Subscription>;
      const flagged = "cancel_at_period_end" in before && before.cancel_at_period_end === false && sub.cancel_at_period_end;
      const dated = "cancel_at" in before && before.cancel_at == null && sub.cancel_at != null;
      if (!flagged && !dated) return null;
      const end = sub.cancel_at ?? sub.items?.data?.[0]?.current_period_end ?? null;
      return {
        kind: "cancelScheduled",
        to: null,
        customerId: idOf(sub.customer),
        values: { end: end ? frenchDate(end) : "la fin de ta période payée", manage_url: `${site}/reglages#abonnement` },
      };
    }
    case "customer.subscription.deleted": {
      const sub = event.data.object;
      if (sub.cancellation_details?.comment === ACCOUNT_DELETED_COMMENT) return null;
      const end = sub.ended_at ?? sub.canceled_at ?? null;
      return {
        kind: "ended",
        to: null,
        customerId: idOf(sub.customer),
        values: { end: end ? frenchDate(end) : "aujourd'hui", subscribe_url: `${site}/abonnement` },
      };
    }
    default:
      return null;
  }
}

/** La date du jour, en toutes lettres (e-mail « compte supprimé »). */
export const todayFrench = (now = new Date()) => frenchDate(Math.floor(now.getTime() / 1000));
