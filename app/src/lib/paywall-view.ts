/**
 * Ce que dit la page d'abonnement (`/abonnement`) selon où en est le compte — partie PURE,
 * testée. Une seule offre (Kairo Pro, 9 € par mois ou 79 € par an), aucun essai.
 */
import { LIVE_SUBSCRIPTION_STATUSES } from "./paywall";
import { PRICES } from "./plans";

/** L'annuel ramené au mois, pour comparer (« 6,58 »). */
export const yearlyPerMonth = (PRICES.yearlyEur / 12).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export interface PaywallInput {
  /** Statut Stripe de la ligne `subscription` (`none` : jamais abonné). */
  status: string;
  hasCustomer: boolean;
  /** Le paywall ferme Kairo à ce compte (sinon la page se visite depuis Réglages). */
  closed: boolean;
  /** Retour de la page de paiement Stripe. */
  billing: "success" | "cancel" | null;
  /** Un nouvel abonnement peut être souscrit (lib/billing.ts, `billingClosedReason`). */
  checkoutOpen: boolean;
  /** Accès suspendu par l'exploitant (migration 241) : rien à acheter, les données restent. */
  blocked?: boolean;
}

export interface PaywallView {
  kind: "subscribe" | "ended" | "payment_issue" | "confirming" | "suspended";
  title: string;
  lede: string;
  /** Phrase secondaire, sous le chapeau. */
  note: string | null;
  /** Message d'état (retour de paiement, paiement fermé). */
  notice: string | null;
  /** Ce que propose le bouton principal. */
  action: "checkout" | "portal" | "closed" | "none" | "contact";
  /** Kairo reste ouvert à ce compte : un lien d'y retourner. */
  backToApp: boolean;
}

export function paywallView(input: PaywallInput): PaywallView {
  const cancelled = input.billing === "cancel" ? "Paiement annulé\u00a0: rien n'a été prélevé." : null;
  const view = (v: Omit<PaywallView, "notice" | "backToApp"> & { notice?: string | null }): PaywallView => ({
    ...v,
    notice: v.notice ?? cancelled,
    backToApp: !input.closed,
  });

  if (input.blocked) {
    // Un abonnement en cours reste gérable (le résilier, surtout) : la suspension ne touche pas Stripe.
    const live = input.hasCustomer && LIVE_SUBSCRIPTION_STATUSES.includes(input.status);
    return {
      kind: "suspended",
      title: "Ton accès est suspendu",
      lede: "Kairo ne s'ouvre plus pour ce compte pour l'instant. Tes données sont conservées et tu peux les exporter ci-dessous.",
      note: live ? "Ton abonnement continue tant que tu ne le résilies pas : tu peux le gérer ou le résilier dans le portail de paiement." : null,
      notice: null,
      action: live ? "portal" : "contact",
      backToApp: false,
    };
  }
  if (input.billing === "success") {
    return view({
      kind: "confirming",
      title: "Paiement reçu",
      lede: "Ton abonnement s'active\u00a0: Kairo s'ouvre dans quelques secondes.",
      note: null,
      action: "none",
    });
  }
  if (input.hasCustomer && LIVE_SUBSCRIPTION_STATUSES.includes(input.status)) {
    return view({
      kind: "payment_issue",
      title: "Ton paiement n'est pas passé",
      lede: "Mets à jour ta carte dans le portail de paiement\u00a0: Kairo se rouvre dès que le paiement passe. Tes données sont conservées.",
      note: null,
      action: "portal",
    });
  }
  const action = input.checkoutOpen ? "checkout" : "closed";
  const notice = input.checkoutOpen ? cancelled : "Le paiement n'est pas encore ouvert. Reviens un peu plus tard.";
  // Un premier paiement abandonné (3-D Secure) laisse un abonnement « incomplete_expired » : ce
  // compte n'a jamais été abonné, ce n'est pas une fin d'abonnement.
  if (input.status !== "none" && input.status !== "incomplete_expired") {
    return view({
      kind: "ended",
      title: "Ton abonnement a pris fin",
      lede: "Tes données sont conservées. Réabonne-toi pour retrouver Kairo tel que tu l'as laissé.",
      note: null,
      notice,
      action,
    });
  }
  return view({
    kind: "subscribe",
    title: input.closed ? "Abonne-toi pour entrer dans Kairo" : "Passe à Kairo Pro",
    lede: input.closed
      ? "Kairo trouve les stages qui te correspondent, prépare tes candidatures et suit ton réseau. Sans engagement\u00a0: tu résilies quand tu veux."
      : "L'IA de Kairo est réservée aux abonnés\u00a0: les notes des offres, l'éligibilité, les dossiers de candidature et la Capture.",
    note: input.closed && input.status !== "none" ? "Tes candidatures, ton Réseau et tes réglages sont conservés. Tu les retrouves dès ton abonnement." : null,
    notice,
    action,
  });
}
