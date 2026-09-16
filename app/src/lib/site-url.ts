/**
 * URL publique du site — base des URLs absolues : Open Graph (`metadataBase`)
 * et redirection du magic link quand l'en-tête Origin manque.
 *
 * Priorité :
 *  1. `NEXT_PUBLIC_SITE_URL` — domaine custom, à poser soi-même (cf. DEPLOY.md) ;
 *  2. `VERCEL_PROJECT_PRODUCTION_URL` — domaine de production exposé par Vercel
 *     (stable, public) ;
 *  3. `VERCEL_URL` — URL unique du déploiement (previews, souvent derrière le
 *     SSO Vercel : dernier recours) ;
 *  4. localhost en dev.
 * Les variables Vercel sont fournies sans schéma → `https://` ajouté.
 */
export function siteUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, "");
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL ?? process.env.VERCEL_URL;
  if (vercel) return `https://${vercel}`;
  return "http://localhost:3000";
}
