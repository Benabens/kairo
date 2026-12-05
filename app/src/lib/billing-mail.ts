/**
 * Reçu du plan Pro (support durable exigé pour un contrat à distance : prix, résiliation,
 * renonciation à la rétractation, lien CGV, éditeur). HTML sur le gabarit commun des e-mails
 * (`emails/`, `lib/mail/templates.gen.ts`) + texte. Partie pure = le contenu ; l'envoi passe par
 * l'API Resend et se désactive sans RESEND_API_KEY / KAIRO_MAIL_FROM.
 */
import { CONTACT_EMAIL, EDITOR, editorLine, LEGAL_PATHS } from "./legal";
import { fillTemplate } from "./mail/fill";
import { RECEIPT_COPY as COPY, RECEIPT_HTML } from "./mail/templates.gen";
import { PRICES, type BillingInterval } from "./plans";

export interface Mail {
  subject: string;
  text: string;
  html?: string;
}

/** Prochain débit : même jour du mois (ou de l'année), ramené au dernier jour d'un mois plus court — comme Stripe. */
export function nextCharge(from: Date, interval: BillingInterval): Date {
  const months = interval === "yearly" ? 12 : 1;
  const y = from.getUTCFullYear();
  const m = from.getUTCMonth() + months;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(from.getUTCDate(), last)));
}

const frenchDate = (d: Date) => new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(d);

/** « 9 € », « 4,50 € » : montant Stripe en centimes. */
const euros = (cents: number) =>
  `${(cents / 100).toLocaleString("fr-FR", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })} €`;

/**
 * `paidCents` : ce que Stripe a réellement encaissé (`amount_total` de la session Checkout). Un code
 * promo ou un essai le fait différer du prix de la formule : le reçu dit alors le vrai montant et ne
 * calcule pas de prochaine échéance (Stripe la connaît, Réglages l'affiche) — un reçu « fait foi ».
 */
export function subscriptionConfirmationMail(input: {
  site: string;
  interval?: BillingInterval;
  now?: Date;
  paidCents?: number | null;
}): Mail {
  const { site } = input;
  const interval: BillingInterval = input.interval === "yearly" ? "yearly" : "monthly";
  const yearly = interval === "yearly";
  const eur = yearly ? PRICES.yearlyEur : PRICES.monthlyEur;
  const every = yearly ? "année" : "mois";
  const paid = input.paidCents ?? eur * 100;
  const full = paid === eur * 100;
  const values: Record<string, string> = {
    plan: yearly ? "Kairo Pro, annuel" : "Kairo Pro, mensuel",
    price: yearly ? `${eur} € par an` : `${eur} € par mois`,
    charged: euros(paid),
    next: full ? frenchDate(nextCharge(input.now ?? new Date(), interval)) : "dans Réglages › Compte & abonnement",
    billing: full
      ? `Ta carte est débitée de ${eur} € aujourd'hui, puis chaque ${every} à la même date.`
      : `Ta carte est débitée de ${euros(paid)} aujourd'hui (réduction appliquée), puis du prix de la formule chaque ${every}, une fois la réduction terminée.`,
    vat: `${EDITOR.vat}.`,
    manage_url: `${site}/reglages#abonnement`,
    cgv_url: `${site}${LEGAL_PATHS.cgv}`,
    cgu_url: `${site}${LEGAL_PATHS.cgu}`,
    contact: CONTACT_EMAIL,
    editor: editorLine(),
  };
  // Le texte n'est pas du HTML : valeurs telles quelles (fillTemplate les échappe pour le HTML).
  const plain = (s: string) => s.replace(/\{\{(\w+)\}\}/g, (_, k: string) => values[k] ?? "");
  const text = [
    COPY.title,
    "",
    COPY.why,
    "",
    ...COPY.facts.map(([k, v]) => `${k} : ${plain(v)}`),
    "",
    `${values.billing} ${values.vat}`,
    "",
    `${COPY.cta} : ${values.manage_url}`,
    "",
    COPY.legalTitle,
    COPY.cancel,
    COPY.withdrawal,
    `${COPY.cgv} : ${values.cgv_url}`,
    `${COPY.cgu} : ${values.cgu_url}`,
    `${COPY.contact}${CONTACT_EMAIL}`,
    "",
    values.editor,
  ].join("\n");
  return { subject: COPY.subject, text, html: fillTemplate(RECEIPT_HTML, values) };
}

export function mailEnabled(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.KAIRO_MAIL_FROM);
}

/** Envoi par Resend ; ne lève jamais (un e-mail raté ne doit pas faire rejouer le webhook). */
export async function sendMail(to: string, mail: Mail, opts: { replyTo?: string | null } = {}): Promise<boolean> {
  if (!mailEnabled()) return false;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ from: process.env.KAIRO_MAIL_FROM, to, reply_to: opts.replyTo ?? CONTACT_EMAIL, subject: mail.subject, text: mail.text, html: mail.html }),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch {
    return false;
  }
}
