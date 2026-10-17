/**
 * Capture — la chaîne Gemini devant une panne (`lib/reseau/llm.ts`).
 *
 * Incident du 13/10/2026 (journal Vercel, 16:32) : `gemini-flash-latest` 503, `-lite-latest` 503,
 * `-latest` 503, puis un appel resté sans réponse — son délai était TOUT le budget restant, et
 * son abandon sortait de la boucle : plus aucun modèle interrogé, « L'IA n'a pas répondu ».
 *
 * Aucun réseau ni attente réelle : `fetch`, l'horloge, la pause et le délai sont des doublures.
 * `npm test`.
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { beforeEach, describe, it } from "node:test";

// `server-only` : marqueur du bundler de Next, neutralisé hors de lui (voir copilot-routes.test.mts).
const require = createRequire(import.meta.url);
const marker = require.resolve("server-only");
require.cache[marker] = { id: marker, filename: marker, loaded: true, exports: {} } as unknown as NodeJS.Module;

const { captureCompletion, captureModels, CAPTURE_BUDGET_MS, CAPTURE_ATTEMPT_MS } = await import("../reseau/llm");

type Step = { status: number; body?: unknown; ms?: number; retryAfter?: string } | "hang" | "network";

const ANSWER = '{"first_name":"Lina","last_name":"Moreau"}';
const ok = (content: string = ANSWER, ms = 900): Step => ({ status: 200, body: { choices: [{ message: { content } }] }, ms });
const overloaded = (retryAfter?: string): Step => ({
  status: 503,
  body: [{ error: { code: 503, message: "This model is currently experiencing high demand.", status: "UNAVAILABLE" } }],
  ms: 300,
  retryAfter,
});

/** Un Gemini scripté : chaque appel prend la réponse suivante (ou celle de son modèle) et avance l'horloge. */
function gemini(script: Step[] | ((model: string, call: number) => Step)) {
  let clock = 1_000_000;
  let lastTimeout = 0;
  const calls: { model: string; at: number; timeout: number }[] = [];
  const pauses: number[] = [];
  const deps = {
    now: () => clock,
    sleep: async (ms: number) => {
      pauses.push(ms);
      clock += ms;
    },
    random: () => 0.5,
    timeout: (ms: number) => {
      lastTimeout = ms;
      return new AbortController().signal;
    },
    fetch: (async (_url: unknown, init?: RequestInit) => {
      const model = (JSON.parse(String(init?.body)) as { model: string }).model;
      const step = typeof script === "function" ? script(model, calls.length) : script[calls.length];
      calls.push({ model, at: clock - 1_000_000, timeout: lastTimeout });
      if (step === undefined) throw new Error(`appel ${calls.length} non prévu par le test (${model})`);
      if (step === "hang") {
        clock += lastTimeout;
        throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
      }
      if (step === "network") {
        clock += 50;
        throw new TypeError("fetch failed");
      }
      clock += step.ms ?? 300;
      return new Response(JSON.stringify(step.body ?? {}), {
        status: step.status,
        headers: step.retryAfter ? { "retry-after": step.retryAfter } : {},
      });
    }) as typeof fetch,
  };
  return { deps, calls, pauses, elapsed: () => clock - 1_000_000 };
}

beforeEach(() => {
  // Le journal de la route (modèle, statut — jamais la note) n'a pas à remplir la sortie des tests.
  console.warn = () => {};
  console.error = () => {};
  process.env.LLM_BASE_URL = "https://gemini.test/v1beta/openai/";
  process.env.LLM_API_KEY = "clé-de-test";
  delete process.env.LLM_MODEL;
  delete process.env.LLM_MODEL_FALLBACK;
  delete process.env.LLM_MODEL_STABLE;
});

describe("Gemini saturé : la Capture interroge la suite de la chaîne", () => {
  it("journal du 13/10 — 503, 503, 503, un appel sans réponse : le modèle suivant répond", async () => {
    const g = gemini([overloaded(), overloaded(), overloaded(), "hang", ok()]);
    const out = await captureCompletion("système", "note", g.deps);
    assert.equal(out.text, ANSWER);
    assert.equal(g.calls.length, 5);
    // L'appel muet est coupé à son propre délai, pas au budget entier (50 s le 13/10).
    assert.equal(g.calls[3].timeout, CAPTURE_ATTEMPT_MS);
    assert.ok(g.elapsed() < CAPTURE_BUDGET_MS, `${g.elapsed()} ms`);
  });
});

describe("Gemini saturé : la chaîne reste bornée", () => {
  it("tout répond 503 : douze appels au plus, un recul entre deux tours, puis l'échec est dit — dans le budget", async () => {
    const g = gemini(() => overloaded());
    await assert.rejects(captureCompletion("système", "note", g.deps), /LLM indisponible après 12 appel\(s\) \(gemini-3\.1-flash-lite : HTTP 503 UNAVAILABLE\)$/);
    assert.equal(g.calls.length, 12);
    // Six modèles, deux tours : aucune pause avant un tour qui n'aura pas lieu.
    assert.deepEqual(g.pauses, [1_000]);
    assert.ok(g.elapsed() < CAPTURE_BUDGET_MS, `${g.elapsed()} ms`);
  });

  it("le fournisseur demande d'attendre (Retry-After) : attente suivie, jamais plus de 5 s", async () => {
    const g = gemini((_model, call) => (call < 6 ? overloaded(call === 0 ? "2" : call === 1 ? "120" : undefined) : ok()));
    await captureCompletion("système", "note", g.deps);
    assert.deepEqual(g.pauses, [5_000]);
  });

  it("deux appels sans réponse d'affilée : le budget est épuisé, pas dépassé", async () => {
    const g = gemini(() => "hang");
    await assert.rejects(captureCompletion("système", "note", g.deps), /sans réponse \(délai dépassé\)/);
    assert.deepEqual(g.calls.map((c) => c.timeout), [CAPTURE_ATTEMPT_MS, CAPTURE_BUDGET_MS - CAPTURE_ATTEMPT_MS]);
    assert.ok(g.elapsed() <= CAPTURE_BUDGET_MS, `${g.elapsed()} ms`);
  });

  it("panne réseau sur un modèle : le suivant répond", async () => {
    const g = gemini(["network", ok()]);
    const out = await captureCompletion("système", "note", g.deps);
    assert.equal(out.model, "gemini-flash-lite-latest");
  });

  it("une réponse coupée par la limite de sortie n'est pas une réponse : modèle suivant", async () => {
    const cut: Step = { status: 200, body: { choices: [{ finish_reason: "length", message: { content: '{"first_name":"Lina"}' } }] } };
    const g = gemini([cut, ok()]);
    const out = await captureCompletion("système", "note", g.deps);
    assert.deepEqual([out.model, out.text], ["gemini-flash-lite-latest", ANSWER]);
  });

  it("un 200 sans JSON n'est pas une réponse : modèle suivant", async () => {
    const g = gemini([ok("Désolé, je ne peux pas."), ok(""), ok()]);
    const out = await captureCompletion("système", "note", g.deps);
    assert.deepEqual([out.model, out.text], ["gemini-3.6-flash", ANSWER]);
  });
});

describe("la chaîne des modèles", () => {
  it("après les alias -latest, des modèles stables nommés", () => {
    const models = captureModels();
    assert.deepEqual(models.slice(0, 2), ["gemini-flash-latest", "gemini-flash-lite-latest"]);
    const named = models.slice(2);
    assert.ok(named.length >= 2, "au moins deux modèles stables");
    for (const m of named) assert.match(m, /^gemini-\d+(\.\d+)?-flash(-lite)?$/, m);
  });

  it("chaîne courte : un troisième tour, après un recul plus long", async () => {
    process.env.LLM_MODEL_STABLE = "gemini-3.6-flash";
    const g = gemini(() => overloaded());
    await assert.rejects(captureCompletion("système", "note", g.deps));
    assert.equal(g.calls.length, 9);
    assert.deepEqual(g.pauses, [1_000, 2_500]);
  });

  it("réglable sans toucher au code : LLM_MODEL, LLM_MODEL_FALLBACK, LLM_MODEL_STABLE (sans doublon)", () => {
    process.env.LLM_MODEL = "modele-a";
    process.env.LLM_MODEL_FALLBACK = "modele-b";
    process.env.LLM_MODEL_STABLE = " modele-c , modele-a,, modele-d ";
    assert.deepEqual(captureModels(), ["modele-a", "modele-b", "modele-c", "modele-d"]);
  });

  it("un modèle retiré par le fournisseur (404) sort de la chaîne sans la casser, et n'est pas redemandé", async () => {
    const g = gemini((model) => (model === "gemini-3.6-flash" ? { status: 404, body: { error: { message: "model not found" } } } : overloaded()));
    await assert.rejects(captureCompletion("système", "note", g.deps));
    assert.equal(g.calls.filter((c) => c.model === "gemini-3.6-flash").length, 1);
    assert.ok(g.calls.filter((c) => c.model === "gemini-3.5-flash-lite").length >= 2);
  });

  it("clé refusée (401) : arrêt immédiat, aucun autre modèle ne répondrait", async () => {
    const g = gemini([{ status: 401, body: { error: { message: "API key not valid" } } }]);
    await assert.rejects(captureCompletion("système", "note", g.deps), /HTTP 401/);
    assert.equal(g.calls.length, 1);
  });

  it("ni la note, ni la clé, ni le texte libre du fournisseur ne sont dans l'erreur ou le journal", async () => {
    // Un fournisseur peut citer la requête dans son message d'erreur : seul son code est gardé.
    const echo = { status: 400, body: { error: { message: "Invalid value: Lina Moreau, 06 12 34 56 78", status: "INVALID_ARGUMENT" } } };
    const g = gemini(() => echo);
    const logged: string[] = [];
    console.warn = console.error = (...args: unknown[]) => void logged.push(args.join(" "));
    const err = await captureCompletion("système", "Lina Moreau, 06 12 34 56 78", g.deps).catch((e: Error) => e);
    assert.ok(err instanceof Error);
    assert.match(err.message, /HTTP 400 INVALID_ARGUMENT/);
    assert.ok(logged.length > 0, "chaque modèle écarté est journalisé");
    for (const text of [err.message, ...logged]) assert.doesNotMatch(text, /Lina|Moreau|06 12|clé-de-test|Invalid value/);
    assert.match(logged[0], /"event":"capture\.gemini\.skip".*"removed":true/);
  });
});
