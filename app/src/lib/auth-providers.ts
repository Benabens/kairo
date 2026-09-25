/**
 * Fournisseurs de connexion activés sur le projet Supabase — lus sur
 * l'endpoint public `/auth/v1/settings` (clé anon), avec un cache court.
 *
 * Sert à afficher « Continuer avec Google » dans le bon état : tant que Ben
 * n'a pas collé ses identifiants Google dans Supabase (docs/AUTH-GOOGLE.md),
 * le bouton reste visible mais désactivé, avec un message clair — jamais
 * d'écran cassé (sans ce contrôle, Supabase répondrait un JSON brut
 * « Unsupported provider: provider is not enabled »).
 *
 *   true  → activé ; false → désactivé ; null → inconnu (endpoint injoignable) :
 *   on laisse essayer, l'action serveur revérifie et échoue proprement.
 */
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export type ProviderState = boolean | null;

export async function googleProviderEnabled(): Promise<ProviderState> {
  if (!url || !anonKey) return false;
  try {
    const res = await fetch(`${url}/auth/v1/settings`, {
      headers: { apikey: anonKey },
      next: { revalidate: 60 },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { external?: Record<string, unknown> };
    return json.external?.google === true;
  } catch {
    return null;
  }
}
