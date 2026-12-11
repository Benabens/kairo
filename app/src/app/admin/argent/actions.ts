"use server";

/**
 * Onglet Argent : le détail des paiements, lu chez Stripe seulement quand le pli s'ouvre. Client du
 * propriétaire exigé (même verrou que les pages) ; lecture seule.
 */
import { paymentsByMonth, type PaymentMonth } from "@/lib/admin/money";
import { ownerClient } from "@/lib/admin/server";
import { stripePayments } from "@/lib/admin/stripe-admin";
import { logEvent } from "@/lib/log";

export type PaymentsResult =
  | { state: "ok"; months: PaymentMonth[]; total: Omit<PaymentMonth, "month"> }
  | { state: "absent" }
  | { state: "error"; message: string };

export async function loadPaymentsAction(): Promise<PaymentsResult> {
  if (!(await ownerClient())) return { state: "error", message: "Accès réservé." };
  try {
    const raw = await stripePayments();
    if (!raw) return { state: "absent" };
    return { state: "ok", ...paymentsByMonth(raw.paid, raw.refunds) };
  } catch (e) {
    logEvent("warn", "admin.payments_failed", { code: (e as { code?: string }).code ?? "unknown" });
    return { state: "error", message: "Stripe n’a pas répondu. Réessaie dans un instant." };
  }
}
