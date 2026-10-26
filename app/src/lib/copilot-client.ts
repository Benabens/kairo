/**
 * « Ouvrir dans le copilote », côté site (navigateur). Deux temps : le lot est créé par la
 * route `/api/copilot/batches` (jeton de la session, RLS du compte), puis l'extension est
 * prévenue. Le site ne peut lui dire qu'une chose — « ce lot existe » — et l'identifiant est
 * relu côté serveur par l'extension : ni jeton ni réponse ne passent par ce message
 * (docs/COPILOT-SPEC.md § 12.1).
 */
import { ATTESTATION_TYPES, COPILOT_EXTENSION_ID, type AttestationChoice, type AttestationType, type CopilotError, type ExtensionReply, type PairedExtension } from "./copilot";

/** Où mène l'action d'un message d'échec : la fiche du Chrome Web Store, ou le guide de l'app. */
export interface OpenHelp {
  label: string;
  url: string;
}

/** `signedOut` : l'extension est là, mais pas connectée à ce compte — proposer de la connecter. */
/** `missing` : aucune extension Kairo dans ce navigateur — proposer de l'installer (`help`). */
/** `reload` : elle est installée mais ne répond pas — la recharger (`help` dit comment). */
export type OpenResult =
  /** `rulesSeeded` : ses dix règles de cases de consentement viennent d'être posées — à lui dire. */
  /** `resumed` : un remplissage vivait encore pour cette candidature — il a été rouvert, rien n'a été créé. */
  /** `generic` : Kairo ne connaît pas la plateforme de cette offre — la personne va jusqu'au formulaire et clique l'icône. */
  | { ok: true; opened: number; rulesSeeded?: true; resumed?: true; generic?: true }
  /** `inProcess` : le compte est en process dans l'entreprise (126) — la fiche pose la question, puis rappelle avec `confirmInProcess`. */
  /** `reapply` : trop tôt pour repostuler, ou une candidature par saison (150-151) — même chemin, avec `confirmReapply`. */
  | { ok: false; message: string; signedOut?: true; missing?: true; reload?: true; inProcess?: true; reapply?: true; help?: OpenHelp };


/** Ce qu'il faut pour parler à `/api/copilot/*` depuis le site : la session, et le réseau. */
export interface ApiDeps {
  /** Jeton d'accès de la session du site ; null : pas connecté. */
  token: () => Promise<string | null>;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
}

export interface OpenDeps extends ApiDeps {
  /** Message à l'extension ; null : absente, ou sans réponse après `timeoutMs`. */
  send: (extensionId: string, message: unknown, timeoutMs?: number) => Promise<ExtensionReply | null>;
  /**
   * Une extension qui accepte les messages de ce site est-elle installée dans ce navigateur ?
   * Chrome n'expose `chrome.runtime.sendMessage` à une page que dans ce cas : présente et sans
   * réponse, elle est muette (à recharger), pas absente.
   */
  present?: () => boolean;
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

/** Le guide de l'app : installer l'extension à la main tant qu'elle n'est pas sur le Chrome Web Store, la recharger, la mettre à jour. */
export const INSTALL_GUIDE = "/aide/extension";
const RELOAD_HELP: OpenHelp = { label: "Comment la recharger", url: `${INSTALL_GUIDE}#recharger` };

const NO_EXTENSION = "L'extension Kairo n'est pas installée dans ce navigateur. Installe-la, connecte-la à ton compte, puis clique à nouveau.";
const MUTE = "L'extension Kairo est installée mais ne répond pas. Recharge-la, puis clique à nouveau.";
const NOT_PAIRED = "L'extension n'est pas encore connectée à ton compte. Connecte-la, puis clique à nouveau.";
const OUTDATED_ONE = "Mets à jour l'extension Kairo : cette version ne sait pas ouvrir cette candidature.";
/** Une candidature créée à l'instant s'écrit en base en arrière-plan : essais, puis attente entre deux. */
const FRESH_TRIES = 4;
const FRESH_WAIT_MS = 500;
/** « Es-tu là ? » : réponse immédiate d'une extension vivante. Court — c'est lui qui précède tout. */
const PING_MS = 800;
/** Second essai, pour un service worker qui dormait : il se réveille sur le premier message. */
const PING_RETRY_MS = 1500;
/** Une vraie demande : l'extension relit le lot côté Kairo et ouvre un onglet. */
const REQUEST_MS = 4000;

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

/**
 * Le fichier de l'extension à charger à la main (`extension/package.mjs`, « unpacked »), là où
 * il est hébergé : une adresse https, ou un fichier servi par l'app sous `/downloads/`. Absent
 * ou autre chose : le guide n'affiche pas de lien de téléchargement.
 */
export function manualZipUrl(configured: string | undefined = process.env.NEXT_PUBLIC_KAIRO_EXTENSION_ZIP): string | undefined {
  const url = (configured ?? "").trim();
  return /^(https:\/\/[\w.-]+\/[\w./%-]+|\/downloads\/[\w.-]+)\.zip$/.test(url) ? url : undefined;
}

type ChromeRuntime = { sendMessage?: (id: string, m: unknown, cb: (r: unknown) => void) => void; lastError?: unknown };
const chromeRuntime = (): ChromeRuntime | undefined => (globalThis as { chrome?: { runtime?: ChromeRuntime } }).chrome?.runtime;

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
    send: (extensionId, message, timeoutMs = REQUEST_MS) =>
      new Promise((resolve) => {
        const runtime = chromeRuntime();
        if (!runtime?.sendMessage) return resolve(null);
        const timer = setTimeout(() => resolve(null), timeoutMs);
        try {
          runtime.sendMessage(extensionId, message, (reply) => {
            clearTimeout(timer);
            resolve(runtime.lastError || !reply ? null : (reply as ExtensionReply));
          });
        } catch {
          clearTimeout(timer);
          resolve(null);
        }
      }),
    present: () => typeof chromeRuntime()?.sendMessage === "function",
    extensionIds: extensionIds(),
    installUrl: installUrl(),
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  };
}

/** L'extension qui répond, et ce qu'elle dit d'elle au ping ; null : aucune. */
type Located = { id: string; paired: boolean | undefined; version?: string } | null;

/** Comparateur de versions : « 0.4.10 » après « 0.4.9 » ; une version illisible passe après toute autre. */
function compareVersions(a: string | undefined, b: string | undefined): number {
  const parts = (v: string | undefined): number[] | null => (v && /^\d+(\.\d+)*$/.test(v) ? v.split(".").map(Number) : null);
  const [x, y] = [parts(a), parts(b)];
  if (!x || !y) return x ? 1 : y ? -1 : 0;
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}

/** Connectée au compte d'abord, puis « ne dit pas » (version d'avant), puis pas connectée. */
const pairedRank = (paired: boolean | undefined): number => (paired === true ? 2 : paired === undefined ? 1 : 0);

/**
 * Qui est là ? TOUS les identifiants connus reçoivent « kairo:ping », avec un délai court. Deux
 * extensions dans le même navigateur (Web Store et version chargée à la main, test réel du
 * 17/10) : celle qui est connectée au compte, puis la plus récente. Sans réponse alors qu'une
 * extension est installée (`present`), un second tour plus patient : un service worker endormi
 * se réveille sur le premier message.
 */
async function locate(deps: OpenDeps): Promise<Located> {
  const best = (found: NonNullable<Located>[]): Located =>
    found.length ? found.reduce((b, x) => ((pairedRank(x.paired) - pairedRank(b.paired) || compareVersions(x.version, b.version)) > 0 ? x : b)) : null;
  let found: NonNullable<Located>[] = [];
  for (const timeoutMs of [PING_MS, PING_RETRY_MS]) {
    const replies = await Promise.all(deps.extensionIds.map(async (id) => ({ id, reply: await deps.send(id, { type: "kairo:ping" }, timeoutMs) })));
    const heard = replies.flatMap(({ id, reply }) => (reply ? [{ id, paired: reply.paired, version: reply.version }] : []));
    found = [...found.filter((f) => !heard.some((h) => h.id === f.id)), ...heard];
    // Une extension a répondu sans se dire « pas connectée » : c'est elle. Si la meilleure se dit
    // pas connectée, celle qui l'est dormait peut-être (son service worker se réveille sur le
    // premier message) : un second tour, plus patient.
    const chosen = best(found);
    if (chosen && chosen.paired !== false) return chosen;
    if (!deps.present?.() && !found.length) return null;
  }
  return best(found);
}

type OpenFailure = Extract<OpenResult, { ok: false }>;

/** Aucune extension n'a répondu au ping : absente (l'installer) ou muette (la recharger). Rien n'a été créé. */
function noExtension(deps: OpenDeps): OpenFailure {
  if (deps.present?.()) return { ok: false, reload: true, message: MUTE, help: RELOAD_HELP };
  const help = deps.installUrl ? { label: "Installer l'extension", url: deps.installUrl } : { label: "Guide d'installation", url: INSTALL_GUIDE };
  return { ok: false, missing: true, message: NO_EXTENSION, help };
}

/**
 * L'extension qui servira la demande, ou pourquoi rien ne part. Vérifié AVANT de créer quoi que
 * ce soit côté Kairo : un lot sans extension pour l'ouvrir restait orphelin en base (13/10).
 */
async function reachable(deps: OpenDeps): Promise<{ ok: true; id: string } | OpenFailure> {
  const found = await locate(deps);
  if (!found) return noExtension(deps);
  // Elle dit dès le ping qu'aucun compte ne lui est connecté : inutile de créer un lot qu'elle refusera.
  if (found.paired === false) return { ok: false, signedOut: true, message: NOT_PAIRED };
  return { ok: true, id: found.id };
}

export type ReadyResult = { ok: true; extensionId: string } | OpenFailure;

/**
 * Peut-on ouvrir une candidature dans le copilote, là, maintenant ? À demander AVANT de créer
 * quoi que ce soit — y compris la candidature d'une offre pas encore suivie : sans extension,
 * l'offre ne part pas en Wishlist pour rien (série du 13/10). L'extension trouvée se passe à
 * `openInCopilot` (`extensionId`), qui ne la réinterroge pas.
 */
export async function copilotReady(deps: OpenDeps = browserDeps()): Promise<ReadyResult> {
  if (!(await deps.token())) return { ok: false, message: SIGNED_OUT_SITE };
  const extension = await reachable(deps);
  return extension.ok ? { ok: true, extensionId: extension.id } : extension;
}

/**
 * `fresh` : la candidature vient d'être créée par ce clic (offre pas encore suivie) ; son
 * écriture en base peut ne pas être finie — « introuvable » est alors redemandé quelques fois.
 * `extensionId` : l'extension que `copilotReady` vient de trouver (pas de second ping).
 * `confirmInProcess` : la personne a confirmé une nouvelle candidature dans une entreprise où
 * elle est déjà en process (le serveur refuse sans). `confirmReapply` : elle a confirmé une
 * candidature avant la fin du délai de recandidature, ou malgré une règle de saison.
 */
export async function openInCopilot(
  applicationId: string,
  deps: OpenDeps = browserDeps(),
  { fresh = false, extensionId, confirmInProcess = false, confirmReapply = false }: { fresh?: boolean; extensionId?: string; confirmInProcess?: boolean; confirmReapply?: boolean } = {},
): Promise<OpenResult> {
  const token = await deps.token();
  if (!token) return { ok: false, message: SIGNED_OUT_SITE };
  const extension = extensionId ? { ok: true as const, id: extensionId } : await reachable(deps);
  if (!extension.ok) return extension;
  let res: Response;
  let body: ({ batchId?: string | null; rulesSeeded?: unknown; resumed?: unknown; runs?: { id?: unknown; jobRef?: unknown }[] } & Partial<CopilotError>) | null;
  for (let attempt = 1; ; attempt++) {
    try {
      res = await deps.fetch("/api/copilot/batches", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ application_ids: [applicationId], ...(confirmInProcess ? { confirm_in_process: true } : {}), ...(confirmReapply ? { confirm_reapply: true } : {}) }),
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
    if (error?.code === "company_in_process") return { ok: false, inProcess: true, message: error.message };
    if (error?.code === "reapply_too_early") return { ok: false, reapply: true, message: error.message };
    return { ok: false, message: error?.message ?? "Le remplissage n'a pas pu être créé. Réessaie dans un instant." };
  }
  const message = resumed ? { type: "kairo:run", runId: resumed } : { type: "kairo:batch", batchId: body!.batchId };
  const reply = await deps.send(extension.id, message);
  if (reply?.code === "unauthenticated") {
    return { ok: false, signedOut: true, message: "L'extension n'est pas encore connectée à ton compte. Connecte-la, puis rouvre la candidature dans le copilote." };
  }
  // Vivante au ping, muette sur la demande : une version d'avant, ou son service worker en panne.
  if (!reply) return { ok: false, reload: true, message: MUTE, help: RELOAD_HELP };
  if (!reply.ok) {
    return { ok: false, message: reply.code === "unsupported" ? OUTDATED_ONE : "L'extension n'a pas pu ouvrir la candidature. Réessaie dans un instant." };
  }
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
  | { ok: false; message: string; signedOut?: true; missing?: true; reload?: true; outdated?: true; help?: OpenHelp };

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
  const extension = await reachable(deps);
  if (!extension.ok) return extension;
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

  const reply = await deps.send(extension.id, { type: "kairo:queue", batchId: body.batchId });
  // Vivante au ping, muette (ou « je ne connais pas ») sur « enchaîne » : une version d'avant la
  // file. On ne lui demande jamais d'ouvrir le lot entier à la place.
  if (!reply || reply.code === "unsupported") {
    const help = deps.installUrl ? { label: "Mettre à jour", url: deps.installUrl } : { label: "Comment la mettre à jour", url: `${INSTALL_GUIDE}#mettre-a-jour` };
    return { ok: false, outdated: true, message: OUTDATED, help };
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

/* ------------------------------------------------------------------ */
/* Réponses retenues (décision du 13/10, migration 116)                */
/* ------------------------------------------------------------------ */

/** Une réponse que la personne a demandé de retenir, telle que Réglages la montre. */
export interface RetainedAnswer {
  /** '' : vaut pour toutes ses candidatures ; sinon l'employeur à qui elle est propre. */
  scope: string;
  question: string;
  label: string;
  /** Sa réponse, en un texte (plusieurs choix : à la suite). */
  value: string;
}

export type RetainedAnswers = { ok: true; available: boolean; answers: RetainedAnswer[] } | { ok: false; message: string };

/** Les réponses retenues du compte, la plus récente d'abord. `available` faux : cette mémoire n'existe pas encore sur ce serveur. */
export async function retainedAnswers(deps: ApiDeps = browserDeps()): Promise<RetainedAnswers> {
  const reply = await call("GET", "answers", deps, "Tes réponses retenues n'ont pas pu être lues. Recharge la page.");
  if (!reply.ok) return reply;
  const rows = Array.isArray(reply.body.answers) ? (reply.body.answers as Record<string, unknown>[]) : [];
  const answers = rows.flatMap((r): RetainedAnswer[] => {
    const value = Array.isArray(r.value) ? r.value.filter((v) => typeof v === "string").join(", ") : typeof r.value === "string" ? r.value : "";
    if (typeof r.question !== "string" || typeof r.label !== "string" || value === "") return [];
    return [{ scope: typeof r.scope === "string" ? r.scope : "", question: r.question, label: r.label, value }];
  });
  return { ok: true, available: reply.body.available !== false, answers };
}

/** Oublie une réponse retenue : la question sera reposée la prochaine fois. */
export async function forgetRetainedAnswer(answer: Pick<RetainedAnswer, "scope" | "question">, deps: ApiDeps = browserDeps()): Promise<{ ok: true } | { ok: false; message: string }> {
  const reply = await call("DELETE", "answers", deps, "Cette réponse n'a pas pu être oubliée. Réessaie dans un instant.", { scope: answer.scope, question: answer.question });
  return reply.ok ? { ok: true } : reply;
}
