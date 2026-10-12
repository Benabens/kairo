/**
 * Défi anti-robot de la page de connexion — Cloudflare Turnstile (docs/ABUSE-LIMITS.md).
 *
 * Deux réglages qui vont ENSEMBLE : la clé de site ici (`TURNSTILE_SITE_KEY`, publique par
 * nature, lue côté serveur et passée au formulaire) et, dans Supabase → Authentication →
 * Attack Protection, le CAPTCHA activé avec la clé secrète. Sans clé de site, rien ne
 * s'affiche et rien n'est envoyé : c'est l'état d'avant. L'ordre d'activation est dans
 * docs/OPENING-CHECKLIST.md (l'app d'abord, Supabase ensuite — l'inverse casse le formulaire).
 */
export function turnstileSiteKey(): string | null {
  return process.env.TURNSTILE_SITE_KEY?.trim() || null;
}
