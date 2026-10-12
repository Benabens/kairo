/**
 * « Ouvrir dans le copilote », côté site (navigateur). Deux temps : le lot est créé par la
 * route `/api/copilot/batches` (jeton de la session, RLS du compte), puis l'extension est
 * prévenue. Le site ne peut lui dire qu'une chose — « ce lot existe » — et l'identifiant est
 * relu côté serveur par l'extension : ni jeton ni réponse ne passent par ce message
 * (docs/COPILOT-SPEC.md § 12.1).
 */
import { ATTESTATION_TYPES, COPILOT_EXTENSION_ID, type AttestationChoice, type AttestationType, type CopilotError, type PairedExtension } from "./copilot";

/** `signedOut` : l'extension est là, mais pas connectée à ce compte — proposer de la connecter. */
/** `missing` : aucune extension Kairo ne répond dans ce navigateur — proposer de l'installer (`installUrl`). */
export type OpenResult =
  /** `rulesSeeded` : ses dix règles de cases de consentement viennent d'être posées — à lui dire. */
  /** `resumed` : un remplissage vivait encore pour cette candidature — il a été rouvert, rien n'a été créé. */
  /** `generic` : Kairo ne connaît pas la plateforme de cette offre — la personne va jusqu'au formulaire et clique l'icône. */
  | { ok: true; opened: number; rulesSeeded?: true; resumed?: true; generic?: true }
  | { ok: false; message: string; signedOut?: true; missing?: true; installUrl?: string };

/** Ce qu'il faut pour parler à `/api/copilot/*` depuis le site : la session, et le réseau. */
export interface ApiDeps {
  /** Jeton d'accès de la session du site ; null : pas connecté. */
  token: () => Promise<string | null>;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
}

export interface OpenDeps extends ApiDeps {
  /** Message à l'extension ; null : absente, ou elle ne répond pas. */
  send: (extensionId: string, message: unknown) => Promise<{ ok?: boolean; opened?: number; code?: string } | null>;
  /** Les identifiants sous lesquels l'extension peut être installée, du plus probable au moins. */
  extensionIds: string[];
  /** Où l'installer (fiche du Chrome Web Store) ; absent : pas encore publiée. */
  installUrl?: string;
  wait: (ms: number) => Promise<void>;
}

const SIGNED_OUT_SITE = "Reconnecte-toi à Kairo, puis réessaie.";
const UNREACHABLE = "Kairo est injoignable. Vérifie ta connexion, puis réessaie.";

/** Ses règles de cases viennent d'être écrites (première ouverture) : un réglage qu'on n'a pas vu n'est pas un choix. */
export const RULES_SEEDED_NOTE = "Tes règles de cases de consentement sont sur « cocher pour moi », accusés de lecture compris. Change un type dans Réglages › Copilote.";

const NO_EXTENSION = "Ta candidature est prête, il manque l'extension Kairo dans ce navigateur. Installe-la, connecte-la, puis clique à nouveau.";
/** Une candidature créée à l'instant s'écrit en base en arrière-plan : essais, puis attente entre deux. */
const FRESH_TRIES = 4;
const FRESH_WAIT_MS = 500;

/**
 * Les identifiants de l'extension : ceux de `NEXT_PUBLIC_KAIRO_EXTENSION_ID` (version du Chrome
 * Web Store ; plusieurs séparés par une virgule), puis celui de la version chargée à la main.
 */
export function extensionIds(configured: string | undefined = process.env.NEXT_PUBLIC_KAIRO_EXTENSION_ID): string[] {
  const listed = (configured ?? "").split(",").map((id) => id.trim()).filter((id) => /^[a-p]{32}$/.test(id));
  return [...new Set([...listed, COPILOT_EXTENSION_ID])];
}

/** La fiche du Chrome Web Store, si elle est configurée et que c'en est bien une. */
export function installUrl(configured: string | undefined = process.env.NEXT_PUBLIC_KAIRO_EXTENSION_URL): string | undefined {
  return configured && /^https:\/\/chromewebstore\.google\.com\/detail\/[\w./-]+$/.test(configured.trim()) ? configured.trim() : undefined;
}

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
    extensionIds: extensionIds(),
    installUrl: installUrl(),
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  };
}

/**
 * `fresh` : la candidature vient d'être créée par ce clic (offre pas encore suivie) ; son
 * écriture en base peut ne pas être finie — « introuvable » est alors redemandé quelques fois.
 */
export async function openInCopilot(applicationId: string, deps: OpenDeps = browserDeps(), { fresh = false }: { fresh?: boolean } = {}): Promise<OpenResult> {
  const token = await deps.token();
  if (!token) return { ok: false, message: SIGNED_OUT_SITE };
  let res: Response;
  let body: ({ batchId?: string | null; rulesSeeded?: unknown; resumed?: unknown; runs?: { id?: unknown; jobRef?: unknown }[] } & Partial<CopilotError>) | null;
  for (let attempt = 1; ; attempt++) {
    try {
      res = await deps.fetch("/api/copilot/batches", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ application_ids: [applicationId] }),
      });
    } catch {
      return { ok: false, message: UNREACHABLE };
    }
    body = (await res.json().catch(() => null)) as typeof body;
    if (!(fresh && res.status === 404 && attempt < FRESH_TRIES)) break;
    await deps.wait(FRESH_WAIT_MS);
  }
  // Un remplissage vit encore pour cette candidature : le serveur le rend, l'extension le rouvre.
  const resumed = res.ok && body?.resumed === true && typeof body.runs?.[0]?.id === "string" ? body.runs[0].id : null;
  if (!res.ok || (!body?.batchId && !resumed)) {
    const error = body?.error;
    if (error?.code === "already_running") return { ok: false, message: `${error.message} Reprends-le depuis le panneau du copilote.` };
    return { ok: false, message: error?.message ?? "Le remplissage n'a pas pu être créé. Réessaie dans un instant." };
  }
  const message = resumed ? { type: "kairo:run", runId: resumed } : { type: "kairo:batch", batchId: body!.batchId };
  // L'extension installée répond sous SON identifiant (Web Store ou chargée à la main) : le premier qui répond.
  let reply: Awaited<ReturnType<OpenDeps["send"]>> = null;
  for (const id of deps.extensionIds) {
    reply = await deps.send(id, message);
    if (reply) break;
  }
  if (reply?.code === "unauthenticated") {
    return { ok: false, signedOut: true, message: "L'extension n'est pas encore connectée à ton compte. Connecte-la, puis rouvre la candidature dans le copilote." };
  }
  if (!reply?.ok) return { ok: false, missing: true, message: NO_EXTENSION, ...(deps.installUrl ? { installUrl: deps.installUrl } : {}) };
  return {
    ok: true,
    opened: reply.opened ?? 0,
    ...(body!.rulesSeeded === true ? { rulesSeeded: true as const } : {}),
    ...(resumed ? { resumed: true as const } : {}),
    ...(body!.runs?.[0] && body!.runs[0].jobRef === null ? { generic: true as const } : {}),
  };
}

/* ------------------------------------------------------------------ */
/* La file « À envoyer » : un lot, une candidature à la fois           */
/* ------------------------------------------------------------------ */

/** `outdated` : l'extension installée ne sait pas enchaîner — la mettre à jour (jamais « tout ouvrir »). */
export type QueueResult =
  | { ok: true; queued: number; rulesSeeded?: true }
  | { ok: false; message: string; signedOut?: true; missing?: true; outdated?: true; installUrl?: string };

const QUEUE_LABEL = "À envoyer";
const OUTDATED = "Mets à jour l'extension Kairo pour enchaîner tes candidatures : cette version les ouvrirait toutes à la fois.";
const NOTHING_TO_OPEN = "Ces candidatures n'ont aucune adresse que le copilote puisse ouvrir. Ouvre leur annonce depuis la fiche.";

/**
 * Enchaîne ces candidatures, dans cet ordre : UN lot côté Kairo, puis l'extension en ouvre une
 * à la fois — la suivante vient sur le geste de la personne, dans son panneau. Le site ne dit
 * à l'extension qu'une chose : « enchaîne ce lot ».
 */
export async function openQueue(applicationIds: string[], deps: OpenDeps = browserDeps()): Promise<QueueResult> {
  if (applicationIds.length === 0) return { ok: false, message: "Aucune candidature à enchaîner." };
  // Une seule : comme depuis sa fiche (un remplissage encore vivant est repris tel quel).
  if (applicationIds.length === 1) {
    const one = await openInCopilot(applicationIds[0], deps);
    return one.ok ? { ok: true, queued: 1, ...(one.rulesSeeded ? { rulesSeeded: true as const } : {}) } : one;
  }
  const token = await deps.token();
  if (!token) return { ok: false, message: SIGNED_OUT_SITE };
  let res: Response;
  try {
    res = await deps.fetch("/api/copilot/batches", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ application_ids: applicationIds, label: QUEUE_LABEL }),
    });
  } catch {
    return { ok: false, message: UNREACHABLE };
  }
  const body = (await res.json().catch(() => null)) as ({ batchId?: string | null; rulesSeeded?: unknown } & Partial<CopilotError>) | null;
  if (!res.ok || !body?.batchId) return { ok: false, message: body?.error?.message ?? "La file n'a pas pu être créée. Réessaie dans un instant." };

  type QueueReply = { ok?: boolean; opened?: number; queued?: number; code?: string } | null;
  let reply: QueueReply = null;
  for (const id of deps.extensionIds) {
    reply = (await deps.send(id, { type: "kairo:queue", batchId: body.batchId })) as QueueReply;
    if (reply) break;
  }
  if (!reply) {
    // Muette sur « enchaîne » mais vivante : une version d'avant la file. On ne lui demande
    // jamais d'ouvrir le lot entier à la place.
    for (const id of deps.extensionIds) {
      if ((await deps.send(id, { type: "kairo:ping" }))?.ok) return { ok: false, outdated: true, message: OUTDATED, ...(deps.installUrl ? { installUrl: deps.installUrl } : {}) };
    }
    return { ok: false, missing: true, message: NO_EXTENSION, ...(deps.installUrl ? { installUrl: deps.installUrl } : {}) };
  }
  if (reply.code === "unauthenticated") {
    return { ok: false, signedOut: true, message: "L'extension n'est pas encore connectée à ton compte. Connecte-la, puis relance la file." };
  }
  if (!reply.ok) return { ok: false, message: "L'extension n'a pas pu ouvrir la file. Réessaie dans un instant." };
  if (!reply.queued) return { ok: false, message: NOTHING_TO_OPEN };
  return { ok: true, queued: reply.queued, ...(body.rulesSeeded === true ? { rulesSeeded: true as const } : {}) };
}

/* ------------------------------------------------------------------ */
/* Connecter l'extension depuis Kairo (appairage, migration 087)       */
/* ------------------------------------------------------------------ */

/** Un appel à `/api/copilot/*` avec la session du site : le corps JSON, ou un message. */
async function call(method: "GET" | "POST" | "PUT" | "DELETE", path: string, deps: ApiDeps, fallback: string, payload?: unknown): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; message: string }> {
  const token = await deps.token();
  if (!token) return { ok: false, message: SIGNED_OUT_SITE };
  let res: Response;
  try {
    res = await deps.fetch(`/api/copilot/${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(payload === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    });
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
  const reply = await call("POST", "auth/pairing", deps, fallback);
  if (!reply.ok) return reply;
  const { code, expiresAt } = reply.body;
  return typeof code === "string" && typeof expiresAt === "string" ? { ok: true, code, expiresAt } : { ok: false, message: fallback };
}

/** Les extensions connectées à ce compte ; null : on ne sait pas (panne, session perdue). */
export async function connectedExtensions(deps: ApiDeps = browserDeps()): Promise<PairedExtension[] | null> {
  const reply = await call("GET", "auth/pairings", deps, "");
  if (!reply.ok || !Array.isArray(reply.body.extensions)) return null;
  return (reply.body.extensions as Partial<PairedExtension>[]).filter((e): e is PairedExtension => typeof e?.id === "string" && typeof e.connectedAt === "string");
}

/** Déconnecte une extension : sa session est fermée, elle redemandera un code. */
export async function disconnectExtension(id: string, deps: ApiDeps = browserDeps()): Promise<{ ok: true } | { ok: false; message: string }> {
  const reply = await call("DELETE", `auth/pairings/${encodeURIComponent(id)}`, deps, "L'extension n'a pas pu être déconnectée. Réessaie dans un instant.");
  return reply.ok ? { ok: true } : reply;
}

/* ------------------------------------------------------------------ */
/* Cases de consentement : les règles de la personne (spec § 7.5, 083) */
/* ------------------------------------------------------------------ */

export type ConsentRules = { ok: true; choices: Record<AttestationType, AttestationChoice>; seeded: boolean } | { ok: false; message: string };

/**
 * Le choix de la personne pour chacun des dix types. `seeded` : ses règles viennent d'être
 * posées (première ouverture du propriétaire) — à lui montrer. Ce qui manque ou ne se lit pas
 * vaut « me demander » : jamais un accord.
 */
export async function consentRules(deps: ApiDeps = browserDeps()): Promise<ConsentRules> {
  const reply = await call("GET", "attestations", deps, "Tes règles n'ont pas pu être lues. Recharge la page.");
  if (!reply.ok) return reply;
  const given = (reply.body.choices ?? {}) as Record<string, unknown>;
  const choices = Object.fromEntries(
    ATTESTATION_TYPES.map((type): [AttestationType, AttestationChoice] => [type, given[type] === "check" || given[type] === "leave" ? given[type] : "ask"]),
  ) as Record<AttestationType, AttestationChoice>;
  return { ok: true, choices, seeded: reply.body.seeded === true };
}

/** Change la règle d'un type : « cocher pour moi », « me demander » ou « laisser décochée ». */
export async function setConsentRule(type: AttestationType, choice: AttestationChoice, deps: ApiDeps = browserDeps()): Promise<{ ok: true } | { ok: false; message: string }> {
  const reply = await call("PUT", `attestations/${encodeURIComponent(type)}`, deps, "Ce réglage n'a pas pu être enregistré. Réessaie dans un instant.", { choice });
  return reply.ok ? { ok: true } : reply;
}
