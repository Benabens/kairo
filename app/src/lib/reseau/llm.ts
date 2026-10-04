/**
 * IA de la Capture — Gemini appelé EN DIRECT depuis la route serveur
 * (endpoint compatible OpenAI : LLM_BASE_URL / LLM_MODEL / LLM_API_KEY).
 *
 * EXCEPTION DOCUMENTÉE à la règle « Vercel n'appelle jamais d'IA »
 * (docs/LLM-ROUTING.md) : la Capture seulement, parce que Ben attend la fiche
 * à valider dans la seconde (au téléphone, en sortant d'un café). Tout le
 * reste de l'IA Kairo (notation, échéances, exigences, candidatures) reste
 * dans la file `llm_job` exécutée par le Mac. La clé ne quitte jamais le
 * serveur (variable non `NEXT_PUBLIC_`, module `server-only`).
 */
import "server-only";

/** Budget total de l'extraction (la route a maxDuration = 60 s). */
export const CAPTURE_BUDGET_MS = 50_000;
/** Borne la sortie facturée ; le JSON attendu tient largement dans ce budget. */
export const CAPTURE_MAX_OUTPUT_TOKENS = 2_000;

export function captureLlmConfigured(): boolean {
  return Boolean(process.env.LLM_BASE_URL?.trim() && process.env.LLM_API_KEY?.trim());
}

/**
 * Modèles essayés dans l'ordre : `LLM_MODEL`, puis `LLM_MODEL_FALLBACK`
 * (défaut `gemini-flash-lite-latest`). Mesuré le 28/09 : `gemini-flash-latest`
 * renvoyait 503 « high demand » par vagues ; les 2.5 sont fermés aux nouveaux comptes.
 */
export function captureModels(): string[] {
  const primary = process.env.LLM_MODEL?.trim() || "gemini-flash-latest";
  const fallback = process.env.LLM_MODEL_FALLBACK?.trim() || "gemini-flash-lite-latest";
  return [...new Set([primary, fallback])];
}

/** Surcharge ou quota : le modèle suivant a sa chance. Toute autre erreur remonte. */
const RETRYABLE = new Set([429, 500, 502, 503, 504]);

/** Un appel chat/completions → texte brut de la réponse (JSON attendu) et modèle qui a répondu. */
export async function captureCompletion(system: string, note: string): Promise<{ text: string; model: string }> {
  const base = process.env.LLM_BASE_URL!.trim().replace(/\/$/, "");
  const deadline = Date.now() + CAPTURE_BUDGET_MS;
  let last = "aucun modèle essayé";
  // Pics de demande « généralement temporaires » : on fait tourner les modèles, avec un
  // court recul entre deux tours, tant que le budget le permet (3 tours au plus).
  const models = captureModels();
  const attempts = [...models, ...models, ...models];
  for (let i = 0; i < attempts.length; i++) {
    const model = attempts[i];
    if (i > 0 && i % models.length === 0) await new Promise((r) => setTimeout(r, 1_500 * (i / models.length)));
    const left = deadline - Date.now();
    if (left < 4_000) break;
    const res = await fetch(`${base}/chat/completions`, {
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
      signal: AbortSignal.timeout(left),
    });
    if (res.ok) {
      const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      return { text: data.choices?.[0]?.message?.content ?? "", model };
    }
    const detail = (await res.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 160);
    last = `${model} : HTTP ${res.status}${detail ? ` — ${detail}` : ""}`;
    if (!RETRYABLE.has(res.status)) break;
    console.warn(`[capture] ${last} — modèle suivant`);
  }
  throw new Error(`LLM indisponible (${last})`);
}
