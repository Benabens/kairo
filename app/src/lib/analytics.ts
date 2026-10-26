/**
 * Mesure d'audience (Vercel Web Analytics) : sans cookie ni identifiant persistant, servie en
 * même origine sous `INSIGHTS`, donc couverte par `script-src 'self'` et `connect-src 'self'`, et
 * hors de la garde d'auth (matcher de middleware.ts).
 *
 * Chemin fixe, pas celui que Vercel tire au build (« Resilient Intake » de @vercel/analytics 2) :
 * celui-ci est servi par Vercel avant le middleware (vérifié en prod le 18/10 : 200 sans session),
 * alors qu'un chemin inconnu d'avance ne se vérifie qu'une fois déployé — s'il passait par la garde
 * d'auth, la page de connexion et les pages légales, où arrive la landing, ne seraient pas comptées.
 * Contrepartie : un bloqueur qui filtre ce chemin n'est pas compté. La landing
 * (mockups/landing/v6/src/head.html) sert le même chemin.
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
