/**
 * Mesure d'audience (Vercel Web Analytics) : sans cookie ni identifiant persistant, servie en
 * même origine sous `INSIGHTS`, donc couverte par `script-src 'self'` et `connect-src 'self'`, et
 * hors de la garde d'auth (matcher de middleware.ts).
 *
 * Chemin fixe, pas celui que Vercel tire au build (« Resilient Intake » de @vercel/analytics 2) :
 * un chemin inconnu d'avance passerait par le middleware, qui renvoie vers /login un visiteur sans
 * session — la page de connexion et les pages légales, où arrive la landing, ne seraient pas comptées.
 * La landing (mockups/landing/v6/src/head.html) sert le même chemin.
 *
 * Rien de personnel ne part : l'adresse de la page est envoyée sans ses paramètres ni son ancre,
 * comme pour le suivi d'erreurs (error-tracking.ts) — sans cela `/capture?text=…` (le partage vers
 * la Capture, share_target de manifest.ts) ou `/login?error=…` partiraient tels quels. Le script ne
 * joint jamais un référent de la même origine.
 */
import type { BeforeSendEvent } from "@vercel/analytics";

export const INSIGHTS = "/_vercel/insights";

export function scrubPageview(event: BeforeSendEvent): BeforeSendEvent {
  return { ...event, url: event.url.split(/[?#]/)[0] };
}
