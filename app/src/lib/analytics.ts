/**
 * Mesure d'audience (Vercel Web Analytics) : sans cookie ni identifiant persistant, servie en
 * même origine (`/_vercel/insights/*`), donc couverte par `script-src 'self'` et `connect-src 'self'`.
 *
 * Rien de personnel ne part : l'adresse de la page est envoyée sans ses paramètres ni son ancre,
 * comme pour le suivi d'erreurs (error-tracking.ts) — sans cela `/capture?text=…` (le partage vers
 * la Capture, share_target de manifest.ts) ou `/login?error=…` partiraient tels quels.
 */
import type { BeforeSendEvent } from "@vercel/analytics";

export function scrubPageview(event: BeforeSendEvent): BeforeSendEvent {
  return { ...event, url: event.url.split(/[?#]/)[0] };
}
