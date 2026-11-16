/**
 * Étape « checkout » (compte SANS abonnement) : l'app le garde sur /abonnement (paywall), la page
 * montre les deux prix, « S'abonner » ouvre une page Stripe Checkout en mode LIVE (identifiant
 * `cs_live_…`) au bon montant. La sentinelle s'arrête sur la page de Stripe : aucune carte, aucun
 * paiement. La session de paiement ouverte expire seule (24 h) ; aucun client Stripe n'est créé
 * tant qu'elle n'est pas payée. Mensuel les heures paires, annuel les heures impaires.
 */

import type { Page } from "playwright";
import { normalizeVisibleText, PageWatch, renderedFrameTexts, safeUrl, shot, visibleText } from "../browser.js";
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
async function stripeTextsOnPage(page: Page, amount: number, timeoutMs = 25_000): Promise<string[]> {
  const until = Date.now() + timeoutMs;
  let texts: string[] = [];
  do {
    texts = await renderedFrameTexts(page);
    if (stripePriceShown(texts, amount)) return texts;
    await page.waitForTimeout(Math.min(250, Math.max(0, until - Date.now())));
  } while (Date.now() < until);
  return renderedFrameTexts(page);
}

export async function stripePriceShownOnPage(page: Page, amount: number, timeoutMs = 25_000): Promise<boolean> {
  return stripePriceShown(await stripeTextsOnPage(page, amount, timeoutMs), amount);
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

export type StripeInitEvidence = { amount: number; currency: string };

export function stripeInitEvidence(payload: unknown): StripeInitEvidence | null {
  if (!payload || typeof payload !== "object") return null;
  const root = payload as { currency?: unknown; total_summary?: { total?: unknown } };
  const amount = typeof root.total_summary?.total === "string" ? Number(root.total_summary.total) : root.total_summary?.total;
  if (typeof amount !== "number" || !Number.isSafeInteger(amount) || amount < 0 || typeof root.currency !== "string") return null;
  return { amount, currency: root.currency.toLowerCase() };
}

export function stripeCheckoutProof(expectedCents: number, texts: readonly string[], init: StripeInitEvidence | null) {
  const text = stripePriceShown(texts, expectedCents / 100);
  const json = init?.amount === expectedCents && init.currency === "eur";
  return { ok: text || json, source: text && json ? "texte+json" : text ? "texte" : json ? "json" : "aucune", text, init } as const;
}

export type StripeFrameSnapshot = { url: string; chars: number; lang: string; title: string; text: string };

function maskEmails(text: string): string {
  return text.replace(/[\w.!#$%&'*+/=?^`{|}~-]+@([\w-]+(?:\.[\w-]+)+)/gi, "***@$1");
}

function shortFrameUrl(raw: string): string {
  try {
    const url = new URL(/^https?:/i.test(raw) ? safeUrl(raw) : raw);
    const parts = url.pathname.split("/").filter(Boolean);
    const path = parts.slice(0, 2).join("/");
    return maskEmails(`${url.host}${path ? `/${path}` : ""}${parts.length > 2 ? "/…" : ""}`).replace(/cs_(live|test)_[^/]+/gi, "cs_$1_…");
  } catch {
    return maskEmails(raw).slice(0, 36);
  }
}

function signalExcerpts(text: string): string[] {
  const clean = maskEmails(text.replace(/\s+/g, " ").trim());
  const excerpts: string[] = [];
  let coveredUntil = -1;
  for (const match of clean.matchAll(/€|\bEUR\b|\btotal\b|payment amount/gi)) {
    if (match.index < coveredUntil) continue;
    const start = Math.max(0, match.index - 28);
    coveredUntil = match.index + 82;
    excerpts.push(clean.slice(start, coveredUntil).trim());
    if (excerpts.length === 2) break;
  }
  return excerpts;
}

/** Une ligne Railway utile, bornée et sans adresse ni identifiant de session. */
export function formatStripeDiagnostic(frames: readonly StripeFrameSnapshot[], challengeCount: number): string {
  const chunks = frames.map((frame, index) => {
    const excerpts = signalExcerpts(frame.text)
      .map((excerpt) => `«${excerpt}»`)
      .join(" ");
    const title = maskEmails(frame.title.replace(/\s+/g, " ").trim()).slice(0, 28);
    return `f${index} ${shortFrameUrl(frame.url)} ${frame.chars}c lang=${frame.lang || "-"} title=«${title}»${excerpts ? ` ${excerpts}` : ""}`;
  });
  const line = `${frames.length} frames ; challenge=${challengeCount} ; ${chunks.join(" ; ")}`;
  return line.length <= 700 ? line : `${line.slice(0, 699)}…`;
}

async function stripePageDiagnostic(page: Page): Promise<string> {
  const frames = await Promise.all(
    page.frames().map(async (frame): Promise<StripeFrameSnapshot> => {
      const [meta, parts] = await Promise.all([
        frame.evaluate(() => ({ lang: document.documentElement.lang, title: document.title })).catch(() => ({ lang: "", title: "" })),
        frame
          .locator(":visible")
          .allInnerTexts()
          .catch(() => []),
      ]);
      const text = normalizeVisibleText(parts.join("\n"));
      return { url: frame.url(), chars: text.length, lang: meta.lang, title: meta.title, text };
    }),
  );
  const challenges = frames.filter((frame) =>
    /hcaptcha|captcha|challenge/i.test(`${frame.url} ${frame.title} ${frame.text.slice(0, 200)}`),
  ).length;
  return formatStripeDiagnostic(frames, challenges);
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
    const initPromise = page
      .waitForResponse(
        (response) => {
          try {
            const url = new URL(response.url());
            return url.host === "api.stripe.com" && /^\/v1\/payment_pages\/cs_live_[^/]+\/init$/.test(url.pathname);
          } catch {
            return false;
          }
        },
        { timeout: 25_000 },
      )
      .then(async (response) => stripeInitEvidence(await response.json()))
      .catch(() => null);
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
    let init = await Promise.race([initPromise, page.waitForTimeout(5_000).then(() => null)]);
    let texts: string[];
    if (init?.amount === amount * 100 && init.currency === "eur") {
      texts = await renderedFrameTexts(page);
    } else {
      [texts, init] = await Promise.all([stripeTextsOnPage(page, amount), initPromise]);
    }
    const proof = stripeCheckoutProof(amount * 100, texts, init);
    metrics.checkout_ms = Date.now() - t;
    const initSeen = init ? `${init.amount} ${init.currency}` : "absent";
    if (!proof.ok) {
      const diagnostic = await stripePageDiagnostic(page);
      return await fail(
        `Stripe Checkout (LIVE) ne prouve pas ${interval === "monthly" ? "9,00 €" : "79,00 €"} (texte=${proof.text ? "bon" : "absent/autre"}, init=${initSeen}) ; ${diagnostic}`,
      );
    }
    return {
      id: "checkout",
      status: "ok",
      ms: Date.now() - t0,
      detail: `paywall sur /abonnement (9 € et 79 €) ; Stripe Checkout LIVE ouvert en ${(metrics.checkout_ms / 1000).toFixed(1)} s à ${interval === "monthly" ? "9,00 € par mois" : "79,00 € par an"}, preuve=${proof.source}${proof.source === "json" ? " (texte absent/autre)" : proof.text && init && (init.amount !== amount * 100 || init.currency !== "eur") ? ` (écart init=${initSeen})` : ""}, sans payer.`,
      metrics,
    };
  } finally {
    await page.close().catch(() => undefined);
  }
}
