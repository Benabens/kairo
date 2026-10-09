/**
 * Confirmation de commande du plan Pro (support durable exigé pour un contrat à
 * distance : prix, essai, résiliation, renonciation à la rétractation, lien CGV).
 * Partie pure = le texte ; l'envoi passe par l'API Resend et se désactive sans
 * RESEND_API_KEY / KAIRO_MAIL_FROM (posées par Ben, chantier exploitation).
 */
import { CONTACT_EMAIL, EDITOR, LEGAL_PATHS } from "./legal";
import { PRICES, type BillingInterval } from "./plans";

export interface Mail {
  subject: string;
  text: string;
}

export function subscriptionConfirmationMail(input: { site: string; interval?: BillingInterval }): Mail {
  const { site } = input;
  const yearly = input.interval === "yearly";
  const price = yearly ? `${PRICES.yearlyEur} € par an` : `${PRICES.monthlyEur} € par mois`;
  const billing = yearly
    ? `Ta carte est débitée de ${PRICES.yearlyEur} € aujourd'hui, puis chaque année à la même date.`
    : `Ta carte est débitée de ${PRICES.monthlyEur} € aujourd'hui, puis chaque mois à la même date.`;
  return {
    subject: "Kairo Pro — confirmation de ton abonnement",
    text: [
      "Bonjour,",
      "",
      "Ton abonnement Kairo Pro est actif.",
      "",
      billing,
      `Prix : ${price}. ${EDITOR.vat}.`,
      "",
      `Résilier : à tout moment, depuis ${site}/reglages (Abonnement → Gérer l'abonnement). Le Pro reste ouvert jusqu'à la fin de la période payée.`,
      "",
      "Rétractation : sur la page de paiement, tu as accepté les conditions générales, demandé que le service commence tout de suite et reconnu renoncer à ton droit de rétractation de 14 jours.",
      "",
      `Conditions générales de vente : ${site}${LEGAL_PATHS.cgv}`,
      `Conditions d'utilisation : ${site}${LEGAL_PATHS.cgu}`,
      "",
      `Une question, une réclamation : ${CONTACT_EMAIL}`,
      "",
      `${EDITOR.legalName} — ${EDITOR.address} — SIREN ${EDITOR.siren}`,
    ].join("\n"),
  };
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
      body: JSON.stringify({ from: process.env.KAIRO_MAIL_FROM, to, reply_to: CONTACT_EMAIL, subject: mail.subject, text: mail.text }),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch {
    return false;
  }
}
