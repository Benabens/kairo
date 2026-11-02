/**
 * Lien de connexion par e-mail et code de repli (lib/auth-link.ts, lib/in-app-browser.ts) : ce que
 * la page à bouton lit, le retour après connexion (pas de redirection ouverte), le classement des
 * refus de Supabase, le POST de même origine, les navigateurs intégrés — et le contrat avec les
 * gabarits d'e-mail du dépôt (supabase/templates/). Aucun réseau.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const {
  afterSignIn, codeErrorMessage, linkErrorInUrl, linkFailure, readCode, readEmailLink, safeNextPath, sameOriginPost,
} = await import("../auth-link");
const { embeddedBrowser, embeddedBrowserNotice } = await import("../in-app-browser");
const { LINK_ERRORS, LOGIN_URL_ERRORS } = await import("../login-errors");

const HASH = "pkce_0123456789abcdef0123456789abcdef0123456789abcdef01234567";

describe("lien d'e-mail lu par /auth/confirm", () => {
  it("lit token_hash et type (défaut : email), sans rien vérifier", () => {
    assert.deepEqual(readEmailLink(new URLSearchParams(`token_hash=${HASH}`)), { tokenHash: HASH, type: "email", code: null, next: null });
    assert.equal(readEmailLink({ token_hash: HASH, type: "invite" })?.type, "invite");
    assert.equal(readEmailLink({ token_hash: [HASH, "x"], type: "signup" })?.tokenHash, HASH);
  });

  it("ancienne forme PKCE : code seul ; token_hash l'emporte s'il y a les deux", () => {
    assert.deepEqual(readEmailLink({ code: "8c2e1f0a-6b7d-4e43-9f43-2f7b9a1d7c55" }), {
      tokenHash: null, type: "email", code: "8c2e1f0a-6b7d-4e43-9f43-2f7b9a1d7c55", next: null,
    });
    assert.equal(readEmailLink({ token_hash: HASH, code: "8c2e1f0a-6b7d" })?.code, null);
  });

  it("refuse un lien vide, abîmé ou d'un type que nos gabarits n'envoient pas", () => {
    assert.equal(readEmailLink({}), null);
    assert.equal(readEmailLink({ token_hash: "abc" }), null, "trop court");
    assert.equal(readEmailLink({ token_hash: `${HASH}"><script>` }), null);
    assert.equal(readEmailLink({ token_hash: HASH, type: "recovery" }), null);
    assert.equal(readEmailLink({ token_hash: HASH, type: "email_change" }), null);
  });

  it("lit le formulaire du bouton (FormData) comme l'adresse", () => {
    const form = new FormData();
    form.set("token_hash", HASH);
    form.set("type", "email");
    form.set("next", "/offres/42");
    assert.deepEqual(readEmailLink(form), { tokenHash: HASH, type: "email", code: null, next: "/offres/42" });
  });

  it("erreur de Supabase dans l'adresse : déjà servi / expiré, ou invalide", () => {
    assert.equal(linkErrorInUrl({ error: "access_denied", error_code: "otp_expired", error_description: "Email link is invalid or has expired" }), "used");
    assert.equal(linkErrorInUrl({ error: "server_error" }), "invalid");
    assert.equal(linkErrorInUrl({ token_hash: HASH }), null);
  });
});

describe("retour après la connexion", () => {
  it("next : un chemin de l'app seulement", () => {
    assert.equal(safeNextPath("/offres/42?tab=dossier"), "/offres/42?tab=dossier");
    assert.equal(safeNextPath("/pipeline#x"), "/pipeline");
    for (const bad of ["https://evil.example", "//evil.example/x", "/\\evil.example", "/\u0000x", "javascript:alert(1)", "offres", "/login", "/auth/confirm", "/api/billing/checkout", "/" + "a".repeat(600)]) {
      assert.equal(safeNextPath(bad), null, bad);
    }
    assert.equal(safeNextPath(null), null);
  });

  it("le consentement OAuth en attente d'abord, puis next, sinon l'accueil", () => {
    const consent = encodeURIComponent("/oauth/consent?authorization_id=abc123");
    assert.equal(afterSignIn(consent, "/offres/42"), "/oauth/consent?authorization_id=abc123");
    assert.equal(afterSignIn(undefined, "/offres/42"), "/offres/42");
    assert.equal(afterSignIn("https://evil.example", "//evil.example"), "/");
  });
});

describe("refus de Supabase", () => {
  it("403 otp_expired = déjà utilisé ou expiré (Supabase ne distingue pas)", () => {
    assert.equal(linkFailure({ status: 403, code: "otp_expired" }), "used");
    assert.equal(linkFailure({ status: 403 }), "used");
  });

  it("débit, panne, réseau coupé, reste", () => {
    assert.equal(linkFailure({ status: 429, code: "over_request_rate_limit" }), "rate");
    assert.equal(linkFailure({ status: 502 }), "unavailable");
    assert.equal(linkFailure({ status: 0 }), "unavailable");
    assert.equal(linkFailure({}), "unavailable");
    assert.equal(linkFailure({ status: 400, code: "validation_failed" }), "invalid");
  });

  it("chaque refus a son message sur /login, et ouvre le code", () => {
    for (const key of ["used", "rate", "unavailable", "invalid"]) {
      assert.ok(LOGIN_URL_ERRORS[key], key);
      assert.ok(LINK_ERRORS.has(key), key);
    }
    assert.match(LOGIN_URL_ERRORS.used, /déjà été utilisé \(souvent par l'antivirus de ta messagerie\)/);
    assert.match(LOGIN_URL_ERRORS.used, /code/);
    assert.equal(LINK_ERRORS.has("oauth"), false);
  });
});

describe("code de repli", () => {
  it("6 à 10 chiffres, espaces et tirets tolérés", () => {
    assert.equal(readCode("123456"), "123456");
    assert.equal(readCode(" 123 456 "), "123456");
    assert.equal(readCode("123-456"), "123456");
    assert.equal(readCode("12345678"), "12345678");
    for (const bad of ["12345", "12345a", "", "12345678901", null, 123456]) assert.equal(readCode(bad), null, String(bad));
  });

  it("message d'un code refusé : quoi faire ensuite", () => {
    assert.match(codeErrorMessage({ status: 403, code: "otp_expired" }), /dernier e-mail reçu/);
    assert.match(codeErrorMessage({ status: 429 }), /quelques minutes/);
  });
});

describe("POST du bouton : même origine", () => {
  const h = (o: Record<string, string>) => ({ get: (k: string) => o[k.toLowerCase()] ?? null });
  const HOST = "app.kairocareer.app";
  it("accepte l'hôte joint par le navigateur, refuse les autres et Origin: null", () => {
    assert.equal(sameOriginPost(h({ origin: `https://${HOST}`, host: HOST })), true);
    assert.equal(sameOriginPost(h({ origin: `https://${HOST}`, host: "interne:3000", "x-forwarded-host": HOST })), true);
    assert.equal(sameOriginPost(h({ origin: "https://evil.example", host: HOST })), false);
    assert.equal(sameOriginPost(h({ origin: `https://${HOST}.evil.example`, host: HOST })), false);
    assert.equal(sameOriginPost(h({ origin: "null", host: HOST })), false);
    assert.equal(sameOriginPost(h({ origin: `https://${HOST}` })), false, "sans hôte connu : refusé");
  });
  it("sans Origin : Sec-Fetch-Site ne doit pas dire cross-site", () => {
    assert.equal(sameOriginPost(h({ "sec-fetch-site": "same-origin", host: HOST })), true);
    assert.equal(sameOriginPost(h({ "sec-fetch-site": "cross-site", host: HOST })), false);
    assert.equal(sameOriginPost(h({ host: HOST })), true);
  });
});

describe("navigateurs intégrés (Google les refuse)", () => {
  const UA = {
    safari: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
    chromeIos: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0.6723.90 Mobile/15E148 Safari/604.1",
    chromeAndroid: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36",
    macSafari: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
    macChrome: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
    wkwebview: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
    instagram: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 355.0.0.20.104",
    androidWebview: "Mozilla/5.0 (Linux; Android 14; SM-S911B; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.0.0 Mobile Safari/537.36",
    teamsAndroid: "Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.0.0 Mobile Safari/537.36 Teams/1416/1.0.0.2024",
    ipadWebview: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)",
  };
  it("les vrais navigateurs ne sont pas signalés", () => {
    for (const k of ["safari", "chromeIos", "chromeAndroid", "macSafari", "macChrome"] as const) assert.equal(embeddedBrowser(UA[k]), null, k);
    assert.equal(embeddedBrowser(undefined), null);
  });
  it("vues intégrées : nommées quand le User-Agent le dit", () => {
    assert.deepEqual(embeddedBrowser(UA.wkwebview), { app: null });
    assert.deepEqual(embeddedBrowser(UA.instagram), { app: "Instagram" });
    assert.deepEqual(embeddedBrowser(UA.androidWebview), { app: null });
    assert.deepEqual(embeddedBrowser(UA.teamsAndroid), { app: "Teams" });
    assert.deepEqual(embeddedBrowser(UA.ipadWebview), { app: null });
  });
  it("le message dit quoi faire", () => {
    assert.match(embeddedBrowserNotice({ app: "Teams" }), /navigateur intégré de Teams.*Safari ou Chrome.*code/);
    assert.match(embeddedBrowserNotice({ app: null }), /d'une application/);
  });
});

describe("gabarits d'e-mail du dépôt ↔ page à bouton", () => {
  const templates = [
    { file: "magic_link.html", type: "email", code: true },
    { file: "confirmation.html", type: "email", code: true },
    { file: "invite.html", type: "invite", code: false },
  ];
  for (const t of templates) {
    it(`${t.file} : lien vers /auth/confirm que la page sait lire${t.code ? ", et le code" : ""}`, () => {
      const html = readFileSync(new URL(`../../../../supabase/templates/${t.file}`, import.meta.url), "utf8");
      assert.doesNotMatch(html, /ConfirmationURL/, "jamais le /verify de Supabase : un GET le consomme");
      const href = /href="([^"]+)"/.exec(html)?.[1] ?? "";
      const url = new URL(href.replace("{{ .SiteURL }}", "https://app.kairocareer.app").replace("{{ .TokenHash }}", HASH));
      assert.equal(url.origin + url.pathname, "https://app.kairocareer.app/auth/confirm");
      assert.deepEqual(readEmailLink(url.searchParams), { tokenHash: HASH, type: t.type, code: null, next: null });
      assert.equal(html.includes("{{ .Token }}"), t.code);
    });
  }
});
