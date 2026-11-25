/**
 * Connexion de relecture (lib/review-login.ts, app/login/relecture) : seul un drapeau
 * `kairo_review_until` valide ouvre la porte, les clés de débit ne portent ni l'IP ni l'adresse en
 * clair, la page est publique mais hors index et liée de nulle part, un seul message de refus.
 * Aucun réseau.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const { clientIp, isReviewAccount, REVIEW_LOGIN_REFUSED, reviewThrottleKeys } = await import("../review-login");
const { isPublicPath } = await import("../auth-guard");

const NOW = new Date("2026-11-24T12:00:00Z");
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

describe("compte de relecture", () => {
  it("drapeau valide seulement s'il est une date future", () => {
    assert.equal(isReviewAccount({ app_metadata: { kairo_review_until: "2026-12-24T00:00:00Z" } }, NOW), true);
    assert.equal(isReviewAccount({ app_metadata: { kairo_review_until: "2026-11-24T11:59:59Z" } }, NOW), false);
    assert.equal(isReviewAccount({ app_metadata: { kairo_review_until: "demain" } }, NOW), false);
    assert.equal(isReviewAccount({ app_metadata: { kairo_review_until: true } }, NOW), false);
    assert.equal(isReviewAccount({ app_metadata: {} }, NOW), false);
    assert.equal(isReviewAccount({ app_metadata: null }, NOW), false);
    assert.equal(isReviewAccount(null, NOW), false);
  });

  it("le drapeau des métadonnées modifiables par le compte ne compte pas", () => {
    const user = { app_metadata: {}, user_metadata: { kairo_review_until: "2099-01-01T00:00:00Z" } };
    assert.equal(isReviewAccount(user, NOW), false);
  });
});

describe("garde-fou de débit", () => {
  it("IP : premier maillon de x-forwarded-for, puis x-real-ip", () => {
    const h = (o: Record<string, string>) => ({ get: (k: string) => o[k] ?? null });
    assert.equal(clientIp(h({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" })), "203.0.113.7");
    assert.equal(clientIp(h({ "x-real-ip": " 198.51.100.2 " })), "198.51.100.2");
    assert.equal(clientIp(h({})), "inconnue");
  });

  it("deux empreintes hex de 64, adresse normalisée, rien en clair", () => {
    const [ip, mail] = reviewThrottleKeys("203.0.113.7", " Review@KairoCareer.app ");
    for (const k of [ip, mail]) assert.match(k, /^[0-9a-f]{64}$/);
    assert.equal(mail, reviewThrottleKeys("1.1.1.1", "review@kairocareer.app")[1]);
    assert.notEqual(ip, reviewThrottleKeys("203.0.113.8", "x@y.z")[0]);
    // Une IP et une adresse identiques ne donnent pas la même clé (préfixes distincts).
    assert.notEqual(reviewThrottleKeys("a", "a")[0], reviewThrottleKeys("a", "a")[1]);
  });
});

describe("page /login/relecture", () => {
  const page = read("../../app/login/relecture/page.tsx");
  const action = read("../../app/login/relecture/actions.ts");

  it("publique pour le middleware, hors index, liée de nulle part", () => {
    assert.equal(isPublicPath("/login/relecture"), true);
    assert.match(page, /robots:\s*\{\s*index:\s*false,\s*follow:\s*false\s*\}/);
    assert.doesNotMatch(read("../../app/login/page.tsx"), /relecture/);
  });

  it("garde le retour au consentement OAuth et ferme la session d'un compte ordinaire", () => {
    assert.match(action, /afterSignIn\(store\.get\(CONSENT_RETURN_COOKIE\)/);
    assert.match(action, /store\.delete\(CONSENT_RETURN_COOKIE\)/);
    assert.match(action, /isReviewAccount\(data\.user/);
    assert.match(action, /signOut\(\{ scope: "local" \}\)/);
    assert.match(action, /review_login_throttle/);
    assert.match(action, /admitEmailSession/);
  });

  it("message de refus générique : ne dit pas ce qui a coincé", () => {
    assert.doesNotMatch(REVIEW_LOGIN_REFUSED, /relecture|existe|inconnu|drapeau|autoris/i);
  });
});
