/**
 * Étape « checkout » (compte SANS abonnement) : l'app le garde sur /abonnement (paywall), la page
 * montre les deux prix, « S'abonner » ouvre une page Stripe Checkout en mode LIVE (identifiant
 * `cs_live_…`) au bon montant. La sentinelle s'arrête sur la page de Stripe : aucune carte, aucun
 * paiement. La session de paiement ouverte expire seule (24 h) ; aucun client Stripe n'est créé
 * tant qu'elle n'est pas payée. Mensuel les heures paires, annuel les heures impaires.
 */

import type { Page } from "playwright";
import { PageWatch, renderedFrameTexts, safeUrl, shot, visibleText } from "../browser.js";
import type { RunContext } from "../context.js";
import type { StepResult } from "../types.js";

export const PRICES = {
  monthly: { radio: /mensuel/i, page: /\b9\s€/, stripe: stripeAmount(9) },
  yearly: { radio: /annuel/i, page: /\b79\s€/, stripe: stripeAmount(79) },
};

/** Stripe localise le montant : `79,00 €`, `€79.00` ou `79,00 EUR`. */
export function stripeAmount(amount: number): RegExp {
  return new RegExp(`(?<![\\d.,])(?:(?:€|EUR)\\s*${amount}(?:[.,]00)?|${amount}(?:[.,]00)?\\s*(?:€|EUR))(?![\\d.,])`, "i");
}

/** Attend le total réellement rendu, frames et shadow DOM compris. */
export async function stripePriceShownOnPage(page: Page, amount: number, timeoutMs = 25_000): Promise<boolean> {
  const until = Date.now() + timeoutMs;
  do {
    if (stripePriceShown(await renderedFrameTexts(page), amount)) return true;
    await page.waitForTimeout(Math.min(250, Math.max(0, until - Date.now())));
  } while (Date.now() < until);
  return stripePriceShown(await renderedFrameTexts(page), amount);
}

export function stripePriceShown(texts: readonly string[], amount: number): boolean {
  const expected = stripeAmount(amount);
  const amountLabel = /(?:total(?:\s+(?:dû|a payer|à payer))?(?:\s+(?:aujourd'hui|aujourd’hui|due))?|total due today|payment amount)/gi;
  return texts.some((text) => {
    const normalized = text.replace(/\s+/g, " ");
    for (const label of normalized.matchAll(amountLabel)) {
      if (expected.test(normalized.slice(label.index, label.index + 160))) return true;
    }
    return false;
  });
}

/** Court relevé exploitable dans Railway, sans donnée de contact. */
export function stripePageDiagnostic(texts: readonly string[], frameCount = texts.length): string {
  const normalized = texts.map((text) => text.replace(/\s+/g, " ").trim()).filter(Boolean);
  const joined = normalized.join(" | ").replace(/[\w.!#$%&'*+/=?^`{|}~-]+@([\w-]+(?:\.[\w-]+)+)/gi, "***@$1");
  const signal = /€|EUR|total/i.exec(joined);
  const start = signal ? Math.max(0, signal.index - 40) : 0;
  const excerpt = joined.slice(start, start + 120).trim();
  return `${frameCount} frames ; vu : « ${excerpt || "aucun texte rendu"} »`;
}

export async function checkout(run: RunContext): Promise<StepResult> {
  const { cfg } = run;
  const t0 = Date.now();
  const ctx = await run.session("libre");
  const page = await ctx.newPage();
  const watch = new PageWatch(page, [new URL(cfg.appUrl).host], cfg.consoleIgnore);
  const interval = run.now.getUTCHours() % 2 === 0 ? "monthly" : "yearly";
  const want = PRICES[interval];
  const metrics: Record<string, number> = {};
  const fail = async (detail: string): Promise<StepResult> => ({
    id: "checkout",
    status: "fail",
    ms: Date.now() - t0,
    detail,
    metrics,
    screenshot: await shot(page),
    url: safeUrl(page.url()),
  });
  try {
    let t = Date.now();
    await page.goto(`${cfg.appUrl}/`, { waitUntil: "load" });
    metrics.paywall_ms = Date.now() - t;
    const path = new URL(page.url()).pathname;
    if (path.startsWith("/login")) return await fail("le compte sans abonnement n'est plus connecté");
    if (path !== "/abonnement")
      return await fail(`le compte SANS abonnement entre dans l'app (${path}) au lieu d'être gardé sur /abonnement : paywall ouvert ?`);
    const text = await visibleText(page);
    for (const [name, p] of Object.entries(PRICES)) {
      if (!p.page.test(text))
        return await fail(`la page Abonnement n'affiche pas le prix ${name === "monthly" ? "mensuel (9 €)" : "annuel (79 €)"}`);
    }
    await page.locator("label.paywall-plan", { hasText: want.radio }).first().click();
    const cta = page.getByRole("button", { name: /s'abonner/i });
    if (await cta.isDisabled()) return await fail("le bouton « S'abonner » est désactivé (paiement fermé ?)");
    t = Date.now();
    await Promise.all([page.waitForURL((u) => u.host === "checkout.stripe.com", { timeout: 30_000 }), cta.click()]).catch(() => undefined);
    const stripeUrl = new URL(page.url());
    if (stripeUrl.host !== "checkout.stripe.com") {
      const said = await page
        .locator(".login-msg.error")
        .first()
        .textContent({ timeout: 1000 })
        .catch(() => null);
      return await fail(
        `« S'abonner » n'ouvre pas Stripe Checkout en 30 s${said ? ` : « ${said.trim()} »` : ""}${watch.serverErrors.length ? ` (${watch.serverErrors[0]})` : ""}`,
      );
    }
    if (stripeUrl.pathname.includes("cs_test_"))
      return await fail("Stripe Checkout s'ouvre en mode TEST (cs_test_…) : la prod n'encaisserait rien");
    if (!stripeUrl.pathname.includes("cs_live_")) return await fail(`page Stripe inattendue (${stripeUrl.pathname.slice(0, 40)}…)`);
    await page.waitForFunction(() => document.readyState === "complete", undefined, { timeout: 25_000 }).catch(() => undefined);
    const amount = interval === "monthly" ? 9 : 79;
    const priceShown = await stripePriceShownOnPage(page, amount);
    metrics.checkout_ms = Date.now() - t;
    if (!priceShown) {
      const diagnostic = stripePageDiagnostic(await renderedFrameTexts(page), page.frames().length);
      return await fail(`Stripe Checkout (LIVE) ne montre pas ${interval === "monthly" ? "9,00 €" : "79,00 €"} ; ${diagnostic}`);
    }
    return {
      id: "checkout",
      status: "ok",
      ms: Date.now() - t0,
      detail: `paywall sur /abonnement (9 € et 79 €) ; Stripe Checkout LIVE ouvert en ${(metrics.checkout_ms / 1000).toFixed(1)} s à ${interval === "monthly" ? "9,00 € par mois" : "79,00 € par an"}, sans payer.`,
      metrics,
    };
  } finally {
    await page.close().catch(() => undefined);
  }
}
