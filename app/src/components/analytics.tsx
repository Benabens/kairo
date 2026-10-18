"use client";

import { Analytics as VercelAnalytics } from "@vercel/analytics/next";
import { scrubPageview } from "@/lib/analytics";

/**
 * Mesure d'audience, posée une fois dans le layout racine (lib/analytics.ts). Composant client parce
 * que `beforeSend` est une fonction. Rien en développement : le paquet y chargerait son script de
 * mise au point depuis va.vercel-scripts.com, que la CSP refuse (next.config.ts) — elle reste telle quelle.
 */
export function Analytics() {
  if (process.env.NODE_ENV === "development") return null;
  return <VercelAnalytics beforeSend={scrubPageview} />;
}
