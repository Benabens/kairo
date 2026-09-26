import assert from "node:assert/strict";
import { describe, it } from "node:test";

const { isPublicPath } = await import("../auth-guard");
const { LEGAL_LINKS, LEGAL_UPDATED, TODO_KEYS, HOSTS } = await import("../legal");

describe("pages légales", () => {
  it("sont publiques (hors garde d'auth), pas le reste de l'app", () => {
    for (const l of LEGAL_LINKS) assert.equal(isPublicPath(l.href), true, l.href);
    assert.equal(isPublicPath("/legal"), true);
    assert.equal(isPublicPath("/legalese"), false);
    assert.equal(isPublicPath("/api/billing/webhook"), true, "Stripe poste sans session");
    assert.equal(isPublicPath("/api/billing/checkout"), false, "les autres routes billing exigent la session");
    assert.equal(isPublicPath("/inbox"), false);
  });
  it("portent une date de mise à jour valide et listent les points à compléter", () => {
    assert.match(LEGAL_UPDATED, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(Object.keys(TODO_KEYS).length >= 5);
    assert.ok(HOSTS.some((h) => h.role.includes("eu-west-1")), "région Supabase indiquée");
  });
});
