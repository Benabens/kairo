/**
 * Reçu du plan Pro (support durable exigé pour un contrat à distance : prix, résiliation,
 * renonciation à la rétractation, lien CGV, éditeur). HTML sur le gabarit commun des e-mails
 * (`emails/`, `lib/mail/templates.gen.ts`) + texte. Partie pure = le contenu ; l'envoi passe par
 * l'API Resend et se désactive sans RESEND_API_KEY / KAIRO_MAIL_FROM.
 */
import { CONTACT_EMAIL, EDITOR, LEGAL_PATHS } from "./legal";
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

export function subscriptionConfirmationMail(input: { site: string; interval?: BillingInterval; now?: Date }): Mail {
  const { site } = input;
  const yearly = input.interval === "yearly";
  const eur = yearly ? PRICES.yearlyEur : PRICES.monthlyEur;
  const values: Record<string, string> = {
    plan: yearly ? "Kairo Pro, annuel" : "Kairo Pro, mensuel",
    price: yearly ? `${eur} € par an` : `${eur} € par mois`,
    charged: `${eur} €`,
    next: frenchDate(nextCharge(input.now ?? new Date(), yearly ? "yearly" : "monthly")),
    billing: `Ta carte est débitée de ${eur} € aujourd'hui, puis chaque ${yearly ? "année" : "mois"} à la même date.`,
    vat: `${EDITOR.vat}.`,
    manage_url: `${site}/reglages#abonnement`,
    cgv_url: `${site}${LEGAL_PATHS.cgv}`,
    cgu_url: `${site}${LEGAL_PATHS.cgu}`,
    contact: CONTACT_EMAIL,
    editor: `${EDITOR.legalName} — ${EDITOR.address} — SIREN ${EDITOR.siren}`,
  };
  const fill = (s: string) => fillTemplate(s, values);
  const text = [
    COPY.title,
    "",
    COPY.why,
    "",
    ...COPY.facts.map(([k, v]) => `${k} : ${fill(v)}`),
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
  return { subject: COPY.subject, text, html: fill(RECEIPT_HTML) };
}

export function mailEnabled(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.KAIRO_MAIL_FROM);
}

/** Envoi par Resend ; ne lève jamais (un e-mail raté ne doit pas faire rejouer le webhook). */
export async function sendMail(to: string, mail: Mail): Promise<boolean> {
  if (!mailEnabled()) return false;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ from: process.env.KAIRO_MAIL_FROM, to, reply_to: CONTACT_EMAIL, subject: mail.subject, text: mail.text, html: mail.html }),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch {
    return false;
  }
}
