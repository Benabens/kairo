/**
 * « Ouvrir dans le copilote », côté site (navigateur). Deux temps : le lot est créé par la
 * route `/api/copilot/batches` (jeton de la session, RLS du compte), puis l'extension est
 * prévenue. Le site ne peut lui dire qu'une chose — « ce lot existe » — et l'identifiant est
 * relu côté serveur par l'extension : ni jeton ni réponse ne passent par ce message
 * (docs/COPILOT-SPEC.md § 12.1).
 */
import { COPILOT_EXTENSION_ID, type CopilotError, type PairedExtension } from "./copilot";

/** `signedOut` : l'extension est là, mais pas connectée à ce compte — proposer de la connecter. */
export type OpenResult = { ok: true; opened: number } | { ok: false; message: string; signedOut?: true };

/** Ce qu'il faut pour parler à `/api/copilot/*` depuis le site : la session, et le réseau. */
export interface ApiDeps {
  /** Jeton d'accès de la session du site ; null : pas connecté. */
  token: () => Promise<string | null>;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
}

export interface OpenDeps extends ApiDeps {
  /** Message à l'extension ; null : absente, ou elle ne répond pas. */
  send: (extensionId: string, message: unknown) => Promise<{ ok?: boolean; opened?: number; code?: string } | null>;
  extensionId: string;
}

const SIGNED_OUT_SITE = "Reconnecte-toi à Kairo, puis réessaie.";
const UNREACHABLE = "Kairo est injoignable. Vérifie ta connexion, puis réessaie.";

const NO_EXTENSION =
  "Le remplissage est prêt, mais l'extension Kairo ne répond pas. Installe-la ou recharge-la, puis ouvre son panneau : il propose de le reprendre.";

function browserDeps(): OpenDeps {
  return {
    token: async () => {
      // Sans Supabase (mode démo) ou session illisible : pas connecté — jamais une exception.
      try {
        const { getSupabase } = await import("./supabase");
        return (await getSupabase().auth.getSession()).data.session?.access_token ?? null;
      } catch {
        return null;
      }
    },
    fetch: (url, init) => fetch(url, init),
    send: (extensionId, message) =>
      new Promise((resolve) => {
        const runtime = (globalThis as { chrome?: { runtime?: { sendMessage?: (id: string, m: unknown, cb: (r: unknown) => void) => void; lastError?: unknown } } }).chrome?.runtime;
        if (!runtime?.sendMessage) return resolve(null);
        const timer = setTimeout(() => resolve(null), 4000);
        try {
          runtime.sendMessage(extensionId, message, (reply) => {
            clearTimeout(timer);
            resolve(runtime.lastError || !reply ? null : (reply as { ok?: boolean; opened?: number; code?: string }));
          });
        } catch {
          clearTimeout(timer);
          resolve(null);
        }
      }),
    extensionId: process.env.NEXT_PUBLIC_KAIRO_EXTENSION_ID || COPILOT_EXTENSION_ID,
  };
}

export async function openInCopilot(applicationId: string, deps: OpenDeps = browserDeps()): Promise<OpenResult> {
  const token = await deps.token();
  if (!token) return { ok: false, message: SIGNED_OUT_SITE };
  let res: Response;
  try {
    res = await deps.fetch("/api/copilot/batches", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ application_ids: [applicationId] }),
    });
  } catch {
    return { ok: false, message: UNREACHABLE };
  }
  const body = (await res.json().catch(() => null)) as ({ batchId?: string } & Partial<CopilotError>) | null;
  if (!res.ok || !body?.batchId) {
    const error = body?.error;
    if (error?.code === "already_running") return { ok: false, message: `${error.message} Reprends-le depuis le panneau du copilote.` };
    return { ok: false, message: error?.message ?? "Le remplissage n'a pas pu être créé. Réessaie dans un instant." };
  }
  const reply = await deps.send(deps.extensionId, { type: "kairo:batch", batchId: body.batchId });
  if (reply?.code === "unauthenticated") {
    return { ok: false, signedOut: true, message: "L'extension n'est pas encore connectée à ton compte. Connecte-la, puis rouvre la candidature dans le copilote." };
  }
  if (!reply?.ok) return { ok: false, message: NO_EXTENSION };
  return { ok: true, opened: reply.opened ?? 0 };
}

/* ------------------------------------------------------------------ */
/* Connecter l'extension depuis Kairo (appairage, migration 087)       */
/* ------------------------------------------------------------------ */

/** Un appel à `/api/copilot/auth/*` avec la session du site : le corps JSON, ou un message. */
async function call(method: "GET" | "POST" | "DELETE", path: string, deps: ApiDeps, fallback: string): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; message: string }> {
  const token = await deps.token();
  if (!token) return { ok: false, message: SIGNED_OUT_SITE };
  let res: Response;
  try {
    res = await deps.fetch(`/api/copilot/auth/${path}`, { method, headers: { Authorization: `Bearer ${token}` } });
  } catch {
    return { ok: false, message: UNREACHABLE };
  }
  const body = (await res.json().catch(() => null)) as (Record<string, unknown> & Partial<CopilotError>) | null;
  if (!res.ok || !body) return { ok: false, message: body?.error?.message ?? fallback };
  return { ok: true, body };
}

export type CodeResult = { ok: true; code: string; expiresAt: string } | { ok: false; message: string };

/** « Connecter l'extension » : le code à taper dans son panneau (montré une fois, cinq minutes). */
export async function requestPairingCode(deps: ApiDeps = browserDeps()): Promise<CodeResult> {
  const fallback = "Le code n'a pas pu être créé. Réessaie dans un instant.";
  const reply = await call("POST", "pairing", deps, fallback);
  if (!reply.ok) return reply;
  const { code, expiresAt } = reply.body;
  return typeof code === "string" && typeof expiresAt === "string" ? { ok: true, code, expiresAt } : { ok: false, message: fallback };
}

/** Les extensions connectées à ce compte ; null : on ne sait pas (panne, session perdue). */
export async function connectedExtensions(deps: ApiDeps = browserDeps()): Promise<PairedExtension[] | null> {
  const reply = await call("GET", "pairings", deps, "");
  if (!reply.ok || !Array.isArray(reply.body.extensions)) return null;
  return (reply.body.extensions as Partial<PairedExtension>[]).filter((e): e is PairedExtension => typeof e?.id === "string" && typeof e.connectedAt === "string");
}

/** Déconnecte une extension : sa session est fermée, elle redemandera un code. */
export async function disconnectExtension(id: string, deps: ApiDeps = browserDeps()): Promise<{ ok: true } | { ok: false; message: string }> {
  const reply = await call("DELETE", `pairings/${encodeURIComponent(id)}`, deps, "L'extension n'a pas pu être déconnectée. Réessaie dans un instant.");
  return reply.ok ? { ok: true } : reply;
}
