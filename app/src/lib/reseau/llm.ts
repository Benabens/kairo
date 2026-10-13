/**
 * IA de la Capture — Gemini appelé EN DIRECT depuis la route serveur
 * (endpoint compatible OpenAI : LLM_BASE_URL / LLM_MODEL / LLM_API_KEY).
 *
 * EXCEPTION DOCUMENTÉE à la règle « Vercel n'appelle jamais d'IA »
 * (docs/LLM-ROUTING.md) : la Capture seulement, parce que la personne attend la
 * fiche à valider dans la seconde (au téléphone, en sortant d'un café). Tout le
 * reste de l'IA Kairo (notation, échéances, exigences, candidatures) reste
 * dans la file `llm_job`. La clé ne quitte jamais le serveur (variable non
 * `NEXT_PUBLIC_`, module `server-only`).
 *
 * Gemini saturé (13/10/2026 : 503 en rafale puis un appel sans réponse) : la
 * chaîne ci-dessous fait tourner plusieurs modèles, chaque appel a SON délai,
 * et ce qui échoue quand même part en file (`lib/reseau/capture-read.ts`).
 */
import "server-only";
import { logEvent } from "../log";
import { jsonFromText } from "./capture";

/** Budget total de la chaîne Gemini ; la route a `maxDuration` = 60 s, le reste sert à l'accès et au repli. */
export const CAPTURE_BUDGET_MS = 35_000;
/**
 * Délai d'UN appel. Gemini répond en 4 à 20 s ; un appel muet ne prend plus le
 * budget entier (le 13/10, il a pris les 50 s et personne d'autre n'a été interrogé).
 */
export const CAPTURE_ATTEMPT_MS = 18_000;
/** En dessous, un appel n'a plus le temps de répondre : on s'arrête. */
const MIN_ATTEMPT_MS = 4_000;
/** Tours de la chaîne et appels au plus, pour un clic. */
const MAX_ROUNDS = 3;
const MAX_ATTEMPTS = 12;
/** Recul avant le 2e puis le 3e tour (± 20 %), ou le `Retry-After` du fournisseur s'il est court. */
const BACKOFF_MS = [1_000, 2_500];
const RETRY_AFTER_MAX_MS = 5_000;
/** Borne la sortie facturée ; le JSON attendu tient largement dans ce budget. */
export const CAPTURE_MAX_OUTPUT_TOKENS = 2_000;

/**
 * Modèles STABLES nommés (documentation Google du 13/10/2026), essayés après les
 * alias `-latest` : une autre génération ne partage pas le pic de demande de la
 * dernière. Les 2.5 sont fermés aux nouveaux comptes. Un nom retiré par Google
 * (404) sort de la chaîne sans la casser ; liste remplaçable par `LLM_MODEL_STABLE`.
 */
export const STABLE_MODELS = ["gemini-3.6-flash", "gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-3.1-flash-lite"];

export function captureLlmConfigured(): boolean {
  return Boolean(process.env.LLM_BASE_URL?.trim() && process.env.LLM_API_KEY?.trim());
}

/**
 * Modèles essayés dans l'ordre : `LLM_MODEL`, `LLM_MODEL_FALLBACK`, puis les
 * modèles stables (`LLM_MODEL_STABLE`, noms séparés par des virgules).
 */
export function captureModels(): string[] {
  const primary = process.env.LLM_MODEL?.trim() || "gemini-flash-latest";
  const fallback = process.env.LLM_MODEL_FALLBACK?.trim() || "gemini-flash-lite-latest";
  const named = process.env.LLM_MODEL_STABLE?.trim();
  const stable = named ? named.split(",").map((m) => m.trim()).filter(Boolean) : STABLE_MODELS;
  return [...new Set([primary, fallback, ...stable])];
}

/** Ce que les tests remplacent : réseau, horloge, pause, délai d'abandon, hasard du recul. */
export interface CaptureLlmDeps {
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  timeout?: (ms: number) => AbortSignal;
  random?: () => number;
}

/** Clé refusée : aucun autre modèle ne répondra avec la même. */
const KEY_REFUSED = new Set([401, 403]);
/** Surcharge, quota, panne du fournisseur : le modèle garde sa place pour le tour suivant. */
const TRANSIENT = new Set([408, 429, 500, 502, 503, 504]);

/**
 * Le code d'erreur du fournisseur (« UNAVAILABLE », « NOT_FOUND »…), s'il en donne un. Jamais
 * son texte libre : un message d'erreur peut citer la requête, donc la note.
 */
function providerCode(body: string): string {
  try {
    const parsed = JSON.parse(body) as unknown;
    const node = (Array.isArray(parsed) ? parsed[0] : parsed) as { error?: { status?: unknown } } | null;
    const code = node?.error?.status;
    return typeof code === "string" && /^[A-Z_]{3,40}$/.test(code) ? code : "";
  } catch {
    return "";
  }
}

function retryAfterMs(res: Response): number {
  const seconds = Number(res.headers.get("retry-after"));
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds * 1_000, RETRY_AFTER_MAX_MS) : 0;
}

/**
 * La note → texte brut de la réponse (JSON attendu) et modèle qui a répondu.
 *
 * Tous les modèles de la chaîne, tour après tour, dans le budget : surcharge,
 * appel sans réponse, panne réseau ou réponse sans JSON → modèle suivant ; un
 * modèle que le fournisseur refuse (nom retiré, requête rejetée) sort de la
 * chaîne ; clé refusée → arrêt. Rien n'a répondu : l'erreur dit le dernier échec
 * — modèle, statut, code du fournisseur : jamais un texte libre, jamais la note.
 * Journal (`logEvent`) : `capture.gemini.skip`, `capture.gemini.key_refused`.
 */
export async function captureCompletion(
  system: string,
  note: string,
  deps: CaptureLlmDeps = {},
): Promise<{ text: string; model: string }> {
  const call = deps.fetch ?? fetch;
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const timeout = deps.timeout ?? ((ms: number) => AbortSignal.timeout(ms));
  const random = deps.random ?? Math.random;

  const base = process.env.LLM_BASE_URL!.trim().replace(/\/$/, "");
  const deadline = now() + CAPTURE_BUDGET_MS;
  let chain = captureModels();
  let last = "aucun modèle essayé";
  let attempts = 0;
  let wait = 0;

  rounds: for (let round = 0; round < MAX_ROUNDS && chain.length > 0; round++) {
    if (attempts >= MAX_ATTEMPTS) break;
    if (round > 0) {
      const pause = Math.max(BACKOFF_MS[round - 1] * (0.8 + 0.4 * random()), wait);
      if (deadline - now() - pause < MIN_ATTEMPT_MS) break;
      await sleep(pause);
      wait = 0;
    }
    for (const model of [...chain]) {
      const left = deadline - now();
      if (left < MIN_ATTEMPT_MS || attempts >= MAX_ATTEMPTS) break rounds;
      attempts++;
      let res: Response;
      try {
        res = await call(`${base}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${process.env.LLM_API_KEY!.trim()}`,
          },
          body: JSON.stringify({
            model,
            temperature: 0.1,
            max_tokens: CAPTURE_MAX_OUTPUT_TOKENS,
            messages: [
              { role: "system", content: system },
              { role: "user", content: note },
            ],
            response_format: { type: "json_object" },
          }),
          signal: timeout(Math.min(CAPTURE_ATTEMPT_MS, left)),
        });
        if (res.ok) {
          const data = (await res.json()) as { choices?: { finish_reason?: string; message?: { content?: string } }[] };
          const choice = data.choices?.[0];
          if (choice?.finish_reason === "length") {
            // Coupée par la limite de sortie : une fiche partielle n'est pas une réponse.
            last = `${model} : réponse coupée (limite de sortie)`;
            logEvent("warn", "capture.gemini.skip", { model, why: "truncated" });
            continue;
          }
          const text = choice?.message?.content ?? "";
          if (jsonFromText(text) !== null) return { text, model };
          last = `${model} : réponse sans JSON`;
          logEvent("warn", "capture.gemini.skip", { model, why: "no_json" });
          continue;
        }
      } catch (err) {
        // Délai dépassé ou réseau : ce modèle n'a rien dit, le suivant a sa chance.
        const name = err instanceof Error ? err.name : "";
        const silent = name === "TimeoutError" || name === "AbortError";
        last = `${model} : ${silent ? "sans réponse (délai dépassé)" : "réseau"}`;
        logEvent("warn", "capture.gemini.skip", { model, why: silent ? "timeout" : "network" });
        continue;
      }
      const code = providerCode(await res.text().catch(() => ""));
      last = `${model} : HTTP ${res.status}${code ? ` ${code}` : ""}`;
      if (KEY_REFUSED.has(res.status)) {
        logEvent("error", "capture.gemini.key_refused", { model, status: res.status, code });
        break rounds;
      }
      // `removed` : le fournisseur refuse ce modèle (nom retiré, requête rejetée) — à corriger dans la chaîne.
      const removed = !TRANSIENT.has(res.status);
      if (removed) chain = chain.filter((m) => m !== model);
      else wait = Math.max(wait, retryAfterMs(res));
      logEvent("warn", "capture.gemini.skip", { model, why: "http", status: res.status, code, removed });
    }
  }
  throw new Error(`LLM indisponible après ${attempts} appel(s) (${last})`);
}
