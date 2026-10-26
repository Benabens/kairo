"use client";

import { Analytics as VercelAnalytics } from "@vercel/analytics/next";
import { INSIGHTS, scrubPageview } from "@/lib/analytics";

/**
 * Mesure d'audience, posée une fois dans le layout racine (lib/analytics.ts). Composant client parce
 * que `beforeSend` est une fonction. Rien hors production : le paquet y chargerait son script de
 * mise au point depuis va.vercel-scripts.com, que la CSP refuse (next.config.ts) — elle reste telle quelle.
 */
export function Analytics() {
  if (process.env.NODE_ENV !== "production") return null;
  return <VercelAnalytics scriptSrc={`${INSIGHTS}/script.js`} viewEndpoint={`${INSIGHTS}/view`} beforeSend={scrubPageview} />;
}
