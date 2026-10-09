/**
 * Adresse principale : quand Kairo change de domaine (kairo-career.vercel.app →
 * app.kairocareer.app), les anciennes adresses REDIRIGENT (308) vers la nouvelle au lieu de
 * servir une deuxième copie du site (sessions séparées, liens partagés qui divergent).
 *
 * Ne redirige que les hôtes listés dans `KAIRO_LEGACY_HOSTS` : une preview Vercel ou
 * localhost ne bougent pas. Ne redirige que la NAVIGATION (GET / HEAD) hors `/api` et
 * `/auth` : un webhook Stripe encore branché sur l'ancienne adresse et un lien de
 * connexion déjà envoyé (son cookie PKCE est lié à l'hôte) doivent aboutir là où ils
 * ont été émis.
 */
export function legacyHosts(raw: string | undefined = process.env.KAIRO_LEGACY_HOSTS): string[] {
  return (raw ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

export function canonicalRedirect(input: {
  host: string | null;
  method: string;
  pathname: string;
  search: string;
  siteUrl: string;
  legacy: string[];
}): string | null {
  const host = (input.host ?? "").toLowerCase();
  if (!host || !input.legacy.includes(host)) return null;
  if (input.method !== "GET" && input.method !== "HEAD") return null;
  if (/^\/(api|auth)(\/|$)/.test(input.pathname)) return null;
  let target: URL;
  try {
    target = new URL(input.siteUrl);
  } catch {
    return null;
  }
  // Garde-fou : jamais de boucle si l'adresse principale est elle-même listée.
  if (target.host.toLowerCase() === host || target.protocol !== "https:") return null;
  return `${target.origin}${input.pathname}${input.search}`;
}
