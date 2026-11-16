/**
 * Consentement OAuth du serveur MCP (lib/oauth-consent.ts) : identifiants et retour après la
 * connexion (pas de redirection ouverte), ce que la page dit du client, la décision (accès revérifié,
 * refus toujours permis, adresse de retour sûre) et les applications connectées. Faux client
 * Supabase : aucun réseau.
 */
import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

const {
  CONSENT_EXPIRED,
  CONSENT_NO_ACCESS,
  CONSENT_UNAVAILABLE,
  MCP_CAN,
  MCP_CANNOT,
  afterLoginPath,
  clientName,
  consentAccess,
  consentPath,
  consentReturnPath,
  recognizedClient,
  decideConsent,
  describeRedirect,
  describeScopes,
  listConnectedApps,
  loadConsent,
  parseAuthorizationId,
  parseDecision,
  revokeConnectedApp,
  safeLogo,
  safeRedirectUrl,
} = await import("../oauth-consent");
const { paywallExempt } = await import("../paywall");

type Res<T> = { data: T | null; error: { message: string; status?: number } | null };

function fakeSb(opts: {
  access?: Res<unknown> | (() => never);
  details?: Res<unknown>;
  approve?: Res<{ redirect_url: string }>;
  deny?: Res<{ redirect_url: string }>;
  grants?: Res<unknown[]>;
  revoke?: Res<object>;
} = {}) {
  const calls: string[] = [];
  const sb = {
    rpc: async (name: string) => {
      calls.push(`rpc:${name}`);
      if (typeof opts.access === "function") opts.access();
      return opts.access ?? { data: true, error: null };
    },
    auth: {
      oauth: {
        getAuthorizationDetails: async (id: string) => {
          calls.push(`details:${id}`);
          return opts.details ?? { data: null, error: { message: "not found", status: 404 } };
        },
        approveAuthorization: async (id: string, o?: { skipBrowserRedirect?: boolean }) => {
          calls.push(`approve:${id}:${o?.skipBrowserRedirect}`);
          return opts.approve ?? { data: { redirect_url: "http://localhost:53682/callback?code=abc&state=s" }, error: null };
        },
        denyAuthorization: async (id: string, o?: { skipBrowserRedirect?: boolean }) => {
          calls.push(`deny:${id}:${o?.skipBrowserRedirect}`);
          return opts.deny ?? { data: { redirect_url: "http://localhost:53682/callback?error=access_denied&state=s" }, error: null };
        },
        listGrants: async () => {
          calls.push("grants");
          return opts.grants ?? { data: [], error: null };
        },
        revokeGrant: async (o: { clientId: string }) => {
          calls.push(`revoke:${o.clientId}`);
          return opts.revoke ?? { data: {}, error: null };
        },
      },
    },
  };
  return { sb: sb as never, calls };
}

const DETAILS = {
  authorization_id: "auth-123",
  redirect_uri: "http://localhost:53682/callback",
  client: { id: "9f0c1e1a-3b8e-4f7a-9d55-0c8f2b6a1e11", name: "Claude‮ Code\n", uri: "https://claude.com", logo_uri: "http://evil.example/logo.png" },
  user: { id: "u", email: "ben@exemple.fr" },
  scope: "openid email openid custom:x",
};

describe("consentement OAuth : adresses", () => {
  it("identifiant d'autorisation : caractères sûrs seulement", () => {
    assert.equal(parseAuthorizationId("abc-DEF_1.2~3"), "abc-DEF_1.2~3");
    assert.equal(parseAuthorizationId(["x1", "x2"]), "x1");
    for (const bad of ["", "a b", "../x", "x?y", "<script>", "a".repeat(201), undefined, 42]) {
      assert.equal(parseAuthorizationId(bad), null, String(bad));
    }
    assert.equal(consentPath("abc"), "/oauth/consent?authorization_id=abc");
  });

  it("retour après la connexion : le consentement seulement, jamais une redirection ouverte", () => {
    assert.equal(consentReturnPath("/oauth/consent?authorization_id=abc-1"), "/oauth/consent?authorization_id=abc-1");
    assert.equal(consentReturnPath(encodeURIComponent("/oauth/consent?authorization_id=abc-1")), "/oauth/consent?authorization_id=abc-1");
    for (const bad of [
      null,
      "",
      "/",
      "https://evil.example/oauth/consent?authorization_id=x",
      "//evil.example/oauth/consent?authorization_id=x",
      "/oauth/consent?authorization_id=x&next=https://evil.example",
      "/oauth/consent?authorization_id=",
      "/oauth/consent/../reglages?authorization_id=x",
      "/oauth/consent?authorization_id=a%2Fb",
      "%E0%A4%A",
    ]) {
      assert.equal(consentReturnPath(bad), null, String(bad));
    }
    assert.equal(afterLoginPath(undefined), "/");
    assert.equal(afterLoginPath("https://evil.example"), "/");
    assert.equal(afterLoginPath("/oauth/consent?authorization_id=z9"), "/oauth/consent?authorization_id=z9");
  });

  it("le consentement reste ouvert sans abonnement (il dit lui-même « abonnement requis »)", () => {
    assert.equal(paywallExempt("/oauth/consent"), true);
    assert.equal(paywallExempt("/oauthx"), false);
  });

  it("adresse de retour du client : jamais javascript: ni data:", () => {
    assert.equal(safeRedirectUrl("https://claude.ai/api/mcp/auth_callback?code=x"), "https://claude.ai/api/mcp/auth_callback?code=x");
    assert.equal(safeRedirectUrl("http://localhost:1234/cb?code=x"), "http://localhost:1234/cb?code=x");
    assert.equal(safeRedirectUrl("com.example.app:/cb?code=x"), "com.example.app:/cb?code=x");
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "/relatif", "", null, 3]) assert.equal(safeRedirectUrl(bad), null, String(bad));
  });
});

describe("consentement OAuth : ce que la page montre", () => {
  it("client : nom nettoyé, logo https seulement, adresse de retour décrite", () => {
    assert.equal(clientName("Claude‮ Code\n"), "Claude Code");
    assert.equal(clientName("   "), "Application sans nom");
    assert.equal(clientName("x".repeat(200)).length, 80);
    assert.equal(safeLogo("http://evil.example/l.png"), null);
    assert.equal(safeLogo("https://cdn.example/l.png"), "https://cdn.example/l.png");
    assert.equal(safeLogo("javascript:alert(1)"), null);
    assert.deepEqual(describeRedirect("http://localhost:53682/callback"), { full: "http://localhost:53682/callback", where: "localhost", local: true, insecure: false });
    assert.equal(describeRedirect("http://evil.example/cb").insecure, true);
    assert.equal(describeRedirect("https://claude.ai/api/mcp/auth_callback").where, "claude.ai");
    assert.equal(describeRedirect("pas une url").insecure, true);
  });

  it("portées : en français, sans doublon, l'inconnue montrée telle quelle", () => {
    assert.deepEqual(describeScopes("openid email openid custom:x"), [
      "Confirmer que c'est bien ton compte Kairo",
      "Ton adresse e-mail",
      "Portée « custom:x »",
    ]);
    assert.deepEqual(describeScopes(""), []);
  });

  it("droits dits par Kairo : lecture, écritures confirmées par défaut (réglage pour s'en passer), jamais d'envoi", () => {
    assert.match(MCP_CAN.join(" "), /Wishlist/);
    assert.match(MCP_CAN.join(" "), /Par défaut, Kairo te demande de confirmer/);
    assert.match(MCP_CAN.join(" "), /Réglages › Applications connectées/);
    // Un client hostile répond lui-même à l'élicitation : jamais « toujours » (prelaunch 27/10, O3).
    assert.doesNotMatch(MCP_CAN.join(" "), /toujours après ta confirmation/);
    assert.match(MCP_CAN.join(" "), /malveillante/);
    assert.match(MCP_CANNOT.join(" "), /Envoyer une candidature/);
  });
});

describe("consentement OAuth : lecture de la demande", () => {
  it("demande à consentir : vue complète", async () => {
    const { sb, calls } = fakeSb({ details: { data: DETAILS, error: null } });
    const r = await loadConsent(sb, "auth-123");
    assert.equal(r.kind, "consent");
    if (r.kind !== "consent") return;
    assert.equal(r.view.client.name, "Claude Code");
    assert.equal(r.view.client.initial, "C");
    assert.equal(r.view.client.logo, null);
    assert.equal(r.view.client.site, "claude.com");
    assert.equal(r.view.redirect.local, true);
    assert.equal(r.view.email, "ben@exemple.fr");
    assert.equal(r.view.scopes.length, 3);
    assert.deepEqual(calls, ["details:auth-123"]);
  });

  it("déjà autorisée : l'adresse rendue par Supabase, si elle est sûre", async () => {
    assert.deepEqual(await loadConsent(fakeSb({ details: { data: { redirect_url: "https://claude.ai/cb?code=1" }, error: null } }).sb, "a"), {
      kind: "redirect",
      url: "https://claude.ai/cb?code=1",
    });
    assert.deepEqual(await loadConsent(fakeSb({ details: { data: { redirect_url: "javascript:x" }, error: null } }).sb, "a"), {
      kind: "error",
      message: CONSENT_EXPIRED,
    });
  });

  it("introuvable ou expirée → message clair ; panne → « réessaie »", async () => {
    assert.deepEqual(await loadConsent(fakeSb().sb, "a"), { kind: "error", message: CONSENT_EXPIRED });
    assert.deepEqual(await loadConsent(fakeSb({ details: { data: null, error: { message: "boom", status: 503 } } }).sb, "a"), {
      kind: "error",
      message: CONSENT_UNAVAILABLE,
    });
  });
});

describe("consentement OAuth : décision", () => {
  it("autoriser : accès vérifié côté serveur, puis l'adresse du client (code)", async () => {
    const { sb, calls } = fakeSb();
    assert.deepEqual(await decideConsent(sb, "auth-123", "approve"), { ok: true, url: "http://localhost:53682/callback?code=abc&state=s" });
    assert.deepEqual(calls, ["rpc:kairo_has_access", "approve:auth-123:true"]);
  });

  it("autoriser sans abonnement, ou base muette : refusé, rien n'est approuvé", async () => {
    for (const access of [
      { data: false, error: null },
      { data: null, error: { message: "fetch failed" } },
      () => {
        throw new Error("réseau");
      },
    ] as const) {
      const { sb, calls } = fakeSb({ access: access as never });
      assert.deepEqual(await decideConsent(sb, "auth-123", "approve"), { ok: false, error: CONSENT_NO_ACCESS });
      assert.equal(calls.some((c) => c.startsWith("approve")), false);
    }
    assert.equal(await consentAccess(fakeSb({ access: { data: "true", error: null } }).sb), false, "seul un VRAI booléen ouvre");
  });

  it("refuser : toujours permis, même sans abonnement", async () => {
    const { sb, calls } = fakeSb({ access: { data: false, error: null } });
    assert.deepEqual(await decideConsent(sb, "auth-123", "deny"), { ok: true, url: "http://localhost:53682/callback?error=access_denied&state=s" });
    assert.deepEqual(calls, ["deny:auth-123:true"]);
  });

  it("demande expirée, panne, adresse de retour piégée : jamais une redirection", async () => {
    assert.deepEqual(await decideConsent(fakeSb({ approve: { data: null, error: { message: "x", status: 400 } } }).sb, "a", "approve"), {
      ok: false,
      error: CONSENT_EXPIRED,
    });
    assert.deepEqual(await decideConsent(fakeSb({ deny: { data: null, error: { message: "x", status: 502 } } }).sb, "a", "deny"), {
      ok: false,
      error: CONSENT_UNAVAILABLE,
    });
    assert.deepEqual(await decideConsent(fakeSb({ approve: { data: { redirect_url: "javascript:alert(1)" }, error: null } }).sb, "a", "approve"), {
      ok: false,
      error: CONSENT_EXPIRED,
    });
    assert.equal(parseDecision("approve"), "approve");
    assert.equal(parseDecision("APPROVE"), null);
  });
});

describe("applications connectées", () => {
  const grant = (id: string, name: string, at: string) => ({
    client: { id, name, uri: "https://claude.com", logo_uri: "" },
    scopes: ["openid", "email"],
    granted_at: at,
  });

  it("liste : plus récente d'abord, noms nettoyés", async () => {
    const r = await listConnectedApps(
      fakeSb({
        grants: {
          data: [grant("9f0c1e1a-3b8e-4f7a-9d55-0c8f2b6a1e11", "Claude Code", "2026-10-01T00:00:00Z"), grant("1f0c1e1a-3b8e-4f7a-9d55-0c8f2b6a1e11", "Desk\ntop", "2026-10-20T00:00:00Z")],
          error: null,
        },
      }).sb,
    );
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.deepEqual(r.apps.map((a) => a.name), ["Desk top", "Claude Code"]);
    assert.deepEqual(r.apps[1].scopes, ["Confirmer que c'est bien ton compte Kairo", "Ton adresse e-mail"]);
  });

  it("serveur OAuth pas encore activé (404) : liste vide ; autre panne : message", async () => {
    assert.deepEqual(await listConnectedApps(fakeSb({ grants: { data: null, error: { message: "nf", status: 404 } } }).sb), { ok: true, apps: [] });
    assert.equal((await listConnectedApps(fakeSb({ grants: { data: null, error: { message: "x", status: 500 } } }).sb)).ok, false);
  });

  it("révoquer : identifiant UUID seulement ; erreur dite", async () => {
    const { sb, calls } = fakeSb();
    assert.deepEqual(await revokeConnectedApp(sb, "9f0c1e1a-3b8e-4f7a-9d55-0c8f2b6a1e11"), { ok: true });
    assert.deepEqual(calls, ["revoke:9f0c1e1a-3b8e-4f7a-9d55-0c8f2b6a1e11"]);
    assert.equal((await revokeConnectedApp(sb, "x' or 1=1")).ok, false);
    assert.equal((await revokeConnectedApp(fakeSb({ revoke: { data: null, error: { message: "x" } } }).sb, "9f0c1e1a-3b8e-4f7a-9d55-0c8f2b6a1e11")).ok, false);
  });
});

describe("recognizedClient", () => {
  it("reconnaît claude.ai et claude.com à l'adresse exacte", () => {
    assert.equal(recognizedClient("https://claude.ai/api/mcp/auth_callback"), "Claude (claude.ai)");
    assert.equal(recognizedClient("https://claude.com/api/mcp/auth_callback"), "Claude (claude.com)");
  });
  it("refuse tout le reste (sous-chemin, http, autre hôte, localhost, vide)", () => {
    for (const u of [
      "https://claude.ai/api/mcp/auth_callback/x",
      "http://claude.ai/api/mcp/auth_callback",
      "https://claude.ai.evil.com/api/mcp/auth_callback",
      "https://claude.ai/api/mcp/auth_callback?x=1",
      "http://localhost:53682/callback",
      "",
      null,
      "__proto__",
      "constructor",
    ]) assert.equal(recognizedClient(u), null, String(u));
  });
  it("reconnaît ChatGPT : adresse de la plateforme exacte, ou connecteur à un seul segment", () => {
    assert.equal(recognizedClient("https://chatgpt.com/connector_platform_oauth_redirect"), "ChatGPT");
    assert.equal(recognizedClient("https://chatgpt.com/connector/oauth/abc-DEF_123"), "ChatGPT");
    assert.equal(recognizedClient(`https://chatgpt.com/connector/oauth/${"a".repeat(128)}`), "ChatGPT");
  });
  it("ChatGPT : refuse les contournements (sous-domaine, http, requête, fragment, chemin en plus, encodage)", () => {
    for (const u of [
      "https://chatgpt.com/connector_platform_oauth_redirect/",
      "https://chatgpt.com/connector_platform_oauth_redirect?x=1",
      "https://chatgpt.com/connector_platform_oauth_redirect#x",
      "http://chatgpt.com/connector_platform_oauth_redirect",
      "https://evil.chatgpt.com/connector/oauth/abc",
      "https://chatgpt.com.evil.com/connector/oauth/abc",
      "https://chatgpt.co/connector/oauth/abc",
      "https://CHATGPT.com/connector/oauth/abc",
      "https://chatgpt.com:443/connector/oauth/abc",
      "https://user@chatgpt.com/connector/oauth/abc",
      "http://chatgpt.com/connector/oauth/abc",
      "https://chatgpt.com/connector/oauth/",
      "https://chatgpt.com/connector/oauth/abc/",
      "https://chatgpt.com/connector/oauth/abc/def",
      "https://chatgpt.com/connector/oauth/abc?next=https://evil.com",
      "https://chatgpt.com/connector/oauth/abc#frag",
      "https://chatgpt.com/connector/oauth/../../evil",
      "https://chatgpt.com/connector/oauth/abc%2F..%2Fevil",
      "https://chatgpt.com/connector/oauth/a.b",
      "https://chatgpt.com/connector/oauth/abc\n",
      `https://chatgpt.com/connector/oauth/${"a".repeat(129)}`,
      "https://chatgpt.com/connector/OAuth/abc",
      " https://chatgpt.com/connector/oauth/abc",
    ]) assert.equal(recognizedClient(u), null, JSON.stringify(u));
  });
});
