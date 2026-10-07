/**
 * « Ouvrir dans le copilote », côté site (navigateur). Deux temps : le lot est créé par la
 * route `/api/copilot/batches` (jeton de la session, RLS du compte), puis l'extension est
 * prévenue. Le site ne peut lui dire qu'une chose — « ce lot existe » — et l'identifiant est
 * relu côté serveur par l'extension : ni jeton ni réponse ne passent par ce message
 * (docs/COPILOT-SPEC.md § 12.1).
 */
import { COPILOT_EXTENSION_ID, type CopilotError } from "./copilot";

export type OpenResult = { ok: true; opened: number } | { ok: false; message: string };

export interface OpenDeps {
  /** Jeton d'accès de la session du site ; null : pas connecté. */
  token: () => Promise<string | null>;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  /** Message à l'extension ; null : absente, ou elle ne répond pas. */
  send: (extensionId: string, message: unknown) => Promise<{ ok?: boolean; opened?: number } | null>;
  extensionId: string;
}

const NO_EXTENSION =
  "Le remplissage est prêt, mais l'extension Kairo ne répond pas. Installe-la ou recharge-la, puis ouvre son panneau : il propose de le reprendre.";

function browserDeps(): OpenDeps {
  return {
    token: async () => {
      const { getSupabase } = await import("./supabase");
      return (await getSupabase().auth.getSession()).data.session?.access_token ?? null;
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
            resolve(runtime.lastError || !reply ? null : (reply as { ok?: boolean; opened?: number }));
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
  if (!token) return { ok: false, message: "Reconnecte-toi à Kairo, puis réessaie." };
  let res: Response;
  try {
    res = await deps.fetch("/api/copilot/batches", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ application_ids: [applicationId] }),
    });
  } catch {
    return { ok: false, message: "Kairo est injoignable. Vérifie ta connexion, puis réessaie." };
  }
  const body = (await res.json().catch(() => null)) as ({ batchId?: string } & Partial<CopilotError>) | null;
  if (!res.ok || !body?.batchId) {
    const error = body?.error;
    if (error?.code === "already_running") return { ok: false, message: `${error.message} Reprends-le depuis le panneau du copilote.` };
    return { ok: false, message: error?.message ?? "Le remplissage n'a pas pu être créé. Réessaie dans un instant." };
  }
  const reply = await deps.send(deps.extensionId, { type: "kairo:batch", batchId: body.batchId });
  if (!reply?.ok) return { ok: false, message: NO_EXTENSION };
  return { ok: true, opened: reply.opened ?? 0 };
}
