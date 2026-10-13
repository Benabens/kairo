/**
 * Session de l'extension (spec § 12.1) : la sienne, pas celle du site. Jeton d'accès en
 * mémoire de session (`chrome.storage.session`, jamais sur disque), jeton de rafraîchissement
 * dans `chrome.storage.local`. Rafraîchi à chaque réveil et avant chaque appel — pas par une
 * minuterie, qui ne survivrait pas à l'arrêt du service worker.
 *
 * Module PUR côté logique : le stockage et le réseau sont passés en paramètre.
 */
export interface Tokens {
  access_token: string;
  refresh_token: string;
  /** Secondes depuis l'époque. */
  expires_at: number;
}

export interface TokenStore {
  read(): Promise<Partial<Tokens> & { email?: string }>;
  write(tokens: Tokens, email?: string): Promise<void>;
  clear(): Promise<void>;
}

export type Refresh = (refreshToken: string) => Promise<Tokens | null>;

/** Marge avant l'expiration : un jeton qui meurt pendant l'appel ne sert à rien. */
const MARGIN_S = 90;

export function createSession(store: TokenStore, refresh: Refresh, now: () => number = () => Date.now()) {
  // Un jeton de rafraîchissement ne sert qu'UNE fois : deux appels simultanés partagent le même échange.
  let pending: Promise<string | null> | null = null;

  async function exchange(refreshToken: string): Promise<string | null> {
    const next = await refresh(refreshToken);
    if (!next) {
      await store.clear();
      return null;
    }
    await store.write(next);
    return next.access_token;
  }

  function renew(refreshToken: string | undefined): Promise<string | null> {
    if (!refreshToken) return Promise.resolve(null);
    pending ??= exchange(refreshToken).finally(() => {
      pending = null;
    });
    return pending;
  }

  return {
    /** Jeton d'accès valide, ou null : il faut se connecter. */
    async accessToken(): Promise<string | null> {
      const t = await store.read();
      if (t.access_token && t.expires_at && t.expires_at - MARGIN_S > now() / 1000) return t.access_token;
      return renew(t.refresh_token);
    },
    /**
     * Kairo a refusé un jeton qui n'avait pas expiré : un échange, tout de suite. null : la
     * session n'existe plus (fermée depuis l'app) — plus rien n'est gardé.
     */
    async forceRefresh(): Promise<string | null> {
      return renew((await store.read()).refresh_token);
    },
    /**
     * Une session est-elle gardée ici ? Sans appel réseau : c'est ce que le ping du site demande,
     * et il doit répondre tout de suite. (Kairo peut l'avoir fermée depuis : le prochain appel le dira.)
     */
    async paired(): Promise<boolean> {
      const t = await store.read();
      return Boolean(t.refresh_token || t.access_token);
    },
    async signIn(tokens: Tokens, email: string): Promise<void> {
      await store.write(tokens, email);
    },
    async signOut(): Promise<void> {
      await store.clear();
    },
    async email(): Promise<string | null> {
      return (await store.read()).email ?? null;
    },
  };
}

export type Session = ReturnType<typeof createSession>;
