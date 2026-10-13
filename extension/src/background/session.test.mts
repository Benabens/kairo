import assert from "node:assert/strict";
import { test } from "node:test";
import { createSession, type Tokens, type TokenStore } from "./session.ts";

function memory(initial: Partial<Tokens> & { email?: string } = {}): TokenStore & { state: Partial<Tokens> & { email?: string } } {
  const self = {
    state: { ...initial },
    read: async () => ({ ...self.state }),
    write: async (t: Tokens, email?: string) => { self.state = { ...t, email: email ?? self.state.email }; },
    clear: async () => { self.state = {}; },
  };
  return self;
}

const NOW = 1_800_000_000_000;
const fresh = (n: number): Tokens => ({ access_token: `access-${n}`, refresh_token: `refresh-${n}`, expires_at: NOW / 1000 + 3600 });

test("un jeton encore valide est rendu sans appel réseau", async () => {
  let calls = 0;
  const s = createSession(memory(fresh(1)), async () => { calls += 1; return fresh(2); }, () => NOW);
  assert.equal(await s.accessToken(), "access-1");
  assert.equal(calls, 0);
});

test("un jeton expiré (ou presque) est échangé, et le nouveau gardé", async () => {
  const store = memory({ ...fresh(1), expires_at: NOW / 1000 + 30, email: "ada@example.org" });
  const s = createSession(store, async (r) => (r === "refresh-1" ? fresh(2) : null), () => NOW);
  assert.equal(await s.accessToken(), "access-2");
  assert.equal(store.state.refresh_token, "refresh-2");
  assert.equal(await s.email(), "ada@example.org");
});

test("deux appels simultanés ne consomment le jeton de rafraîchissement qu'une fois", async () => {
  let calls = 0;
  const store = memory({ ...fresh(1), expires_at: 0 });
  const s = createSession(store, async () => { calls += 1; await new Promise((r) => setTimeout(r, 5)); return fresh(2); }, () => NOW);
  assert.deepEqual(await Promise.all([s.accessToken(), s.accessToken(), s.accessToken()]), ["access-2", "access-2", "access-2"]);
  assert.equal(calls, 1);
});

test("rafraîchissement refusé : la session est effacée, il faut se reconnecter", async () => {
  const store = memory({ ...fresh(1), expires_at: 0 });
  const s = createSession(store, async () => null, () => NOW);
  assert.equal(await s.accessToken(), null);
  assert.deepEqual(store.state, {});
});

test("sans session : null, sans appel", async () => {
  const s = createSession(memory(), async () => { throw new Error("jamais appelé"); }, () => NOW);
  assert.equal(await s.accessToken(), null);
});

test("jeton refusé par Kairo alors qu'il n'a pas expiré : un échange forcé en donne un neuf", async () => {
  const store = memory({ ...fresh(1), email: "ada@example.org" });
  const s = createSession(store, async (r) => (r === "refresh-1" ? fresh(2) : null), () => NOW);
  assert.equal(await s.forceRefresh(), "access-2");
  assert.equal(await s.accessToken(), "access-2");
  assert.equal(await s.email(), "ada@example.org");
});

test("session fermée côté Kairo : l'échange forcé échoue, et plus rien n'est gardé", async () => {
  const store = memory(fresh(1));
  const s = createSession(store, async () => null, () => NOW);
  assert.equal(await s.forceRefresh(), null);
  assert.deepEqual(store.state, {});
  assert.equal(await s.accessToken(), null);
});

test("un échange forcé et un appel ordinaire en même temps ne consomment le jeton qu'une fois", async () => {
  let calls = 0;
  const store = memory({ ...fresh(1), expires_at: 0 });
  const s = createSession(store, async () => { calls += 1; await new Promise((r) => setTimeout(r, 5)); return fresh(2); }, () => NOW);
  assert.deepEqual(await Promise.all([s.forceRefresh(), s.accessToken()]), ["access-2", "access-2"]);
  assert.equal(calls, 1);
});

test("« connectée » : un jeton de rafraîchissement suffit (au réveil de Chrome, le jeton d'accès n'est plus là) — sans appel réseau", async () => {
  let calls = 0;
  const refresh = async (): Promise<Tokens | null> => { calls += 1; return null; };
  assert.equal(await createSession(memory({ refresh_token: "refresh-1" }), refresh, () => NOW).paired(), true);
  assert.equal(await createSession(memory(fresh(1)), refresh, () => NOW).paired(), true);
  assert.equal(await createSession(memory(), refresh, () => NOW).paired(), false);
  assert.equal(calls, 0);
});

test("une panne de réseau pendant l'échange n'est pas une déconnexion : l'erreur remonte, rien n'est effacé", async () => {
  const store = memory({ refresh_token: "refresh-1", email: "ada@example.org" });
  const s = createSession(store, async () => { throw new TypeError("Failed to fetch"); }, () => NOW);
  await assert.rejects(() => s.accessToken(), /Failed to fetch/);
  assert.equal(store.state.refresh_token, "refresh-1");
  // L'échange suivant repart de zéro : l'échec n'est pas gardé en mémoire.
  await assert.rejects(() => s.accessToken(), /Failed to fetch/);
});
