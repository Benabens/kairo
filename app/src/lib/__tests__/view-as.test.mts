/**
 * Vue lecture seule (migration 241, ADR 0006) : le cookie, et ce que le middleware laisse passer.
 * La garantie est en base (tests SQL) ; ici, la seconde barrière.
 */
import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

const v = await import("../view-as-core");

const ID = "0b9c1f6e-6a57-4c1e-9a0e-2f1d3c4b5a69";

describe("cookie de la vue", () => {
  it("aller-retour, adresse comprise", () => {
    const raw = v.encodeViewAs({ userId: ID, email: "léa+test@exemple.fr" });
    assert.deepEqual(v.parseViewAs(raw), { userId: ID, email: "léa+test@exemple.fr" });
  });

  it("refuse tout identifiant douteux", () => {
    for (const raw of [undefined, null, "", "x|y", `${ID.toUpperCase()}|a`, `${ID}x|a`, `' or 1=1|a`, `${ID.slice(1)}|a`]) {
      assert.equal(v.parseViewAs(raw), null, String(raw));
    }
  });

  it("nom sécurisé en https, simple en local", () => {
    assert.equal(v.viewAsCookieName(true), "__Host-kairo-view-as");
    assert.equal(v.viewAsCookieName(false), "kairo-view-as");
    assert.equal(v.secureRequest("https", "app.kairocareer.app"), true);
    assert.equal(v.secureRequest(null, "app.kairocareer.app"), true);
    assert.equal(v.secureRequest("http", "127.0.0.1:3000"), false);
    assert.equal(v.secureRequest(null, "localhost:3000"), false);
  });
});

describe("ce que le middleware laisse passer pendant la vue", () => {
  it("lectures : oui", () => {
    assert.equal(v.viewAsVerdict({ method: "GET", path: "/" }), "pass");
    assert.equal(v.viewAsVerdict({ method: "HEAD", path: "/pipeline" }), "pass");
  });

  it("toute écriture, server actions comprises : non", () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      assert.equal(v.viewAsVerdict({ method, path: "/" }), "refuse", method);
      assert.equal(v.viewAsVerdict({ method, path: "/reglages" }), "refuse", method);
    }
  });

  it("paiement, Gmail, compte : fermés même en lecture", () => {
    assert.equal(v.viewAsVerdict({ method: "GET", path: "/api/mail/google/start" }), "refuse");
    assert.equal(v.viewAsVerdict({ method: "GET", path: "/api/billing/portal" }), "refuse");
    assert.equal(v.viewAsVerdict({ method: "GET", path: "/api/account/export" }), "refuse");
    assert.equal(v.viewAsVerdict({ method: "GET", path: "/api/billingx" }), "pass");
  });

  it("l'administration, la sortie de la vue et la déconnexion restent ouvertes", () => {
    assert.equal(v.viewAsVerdict({ method: "POST", path: "/admin" }), "pass");
    assert.equal(v.viewAsVerdict({ method: "POST", path: v.VIEW_AS_STOP_PATH }), "pass");
    assert.equal(v.viewAsVerdict({ method: "POST", path: "/auth/signout" }), "pass");
    assert.equal(v.viewAsVerdict({ method: "POST", path: "/auth/signoutx" }), "refuse");
    assert.equal(v.adminPath("/administration"), false);
    assert.equal(v.viewAsVerdict({ method: "POST", path: "/administration" }), "refuse");
  });
});

describe("identité vue par le serveur", () => {
  it("le compte visé, sans les métadonnées du propriétaire", () => {
    const claims = v.viewedClaims({ sub: "owner", email: "owner@x", role: "authenticated", user_metadata: { name: "Ben" } }, { userId: ID, email: "lea@x" });
    assert.equal(claims.sub, ID);
    assert.equal(claims.email, "lea@x");
    assert.equal(claims.role, "authenticated");
    assert.deepEqual(claims.user_metadata, {});
    assert.equal((claims as Record<string, unknown>).kairo_view_as, true);
  });
});
