import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Session utilisateur persistée en local par `login.ts` (jamais le compte propriétaire via
 * service_role — un vrai refresh token Supabase, comme la session cookie de l'app).
 */
export interface StoredSession {
  accessToken: string;
  refreshToken: string;
}

export function readSession(file: string): StoredSession | null {
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as Partial<StoredSession>;
    if (typeof raw.accessToken === "string" && typeof raw.refreshToken === "string") {
      return { accessToken: raw.accessToken, refreshToken: raw.refreshToken };
    }
    return null;
  } catch {
    return null;
  }
}

/** Écrit la session avec des permissions restreintes (0600) : ce fichier vaut un mot de passe. */
export function writeSession(file: string, session: StoredSession): void {
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, JSON.stringify(session, null, 2), { mode: 0o600 });
}
