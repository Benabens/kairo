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

export const CAPTURE_TIMEOUT_MS = 45_000;

export function captureLlmConfigured(): boolean {
  return Boolean(process.env.LLM_BASE_URL?.trim() && process.env.LLM_API_KEY?.trim());
}

/** Un appel chat/completions → texte brut de la réponse (JSON attendu). */
export async function captureCompletion(system: string, note: string): Promise<string> {
  const base = process.env.LLM_BASE_URL!.trim().replace(/\/$/, "");
  const model = process.env.LLM_MODEL?.trim() || "gemini-flash-latest";
  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.LLM_API_KEY!.trim()}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      messages: [
        { role: "system", content: system },
        { role: "user", content: note },
      ],
      response_format: { type: "json_object" },
    }),
    signal: AbortSignal.timeout(CAPTURE_TIMEOUT_MS),
  });
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 200);
    throw new Error(`LLM HTTP ${res.status}${detail ? ` — ${detail}` : ""}`);
  }
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  return data.choices?.[0]?.message?.content ?? "";
}
