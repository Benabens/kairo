import assert from "node:assert/strict";
import { describe, it } from "node:test";

const {
  attributionFromForm, attributionFromParams, campaignSearch, cleanAttribution, cleanValue, fromCookie, INVITE_URL, rpcArgs, toCookie,
} = await import("../attribution");

describe("source d'une inscription", () => {
  it("lit les utm et ref d'une adresse, en minuscules", () => {
    const p = new URLSearchParams("utm_source=LinkedIn&utm_medium=social&utm_campaign=lancement-oct26&utm_content=post1-fr&ref=sc-ba3&x=1");
    assert.deepEqual(attributionFromParams(p), {
      source: "linkedin", medium: "social", campaign: "lancement-oct26", content: "post1-fr", ref: "sc-ba3",
    });
  });

  it("accepte les searchParams d'une page Next (valeur multiple : la première)", () => {
    assert.deepEqual(attributionFromParams({ utm_source: ["reddit", "x"], error: "invalid" }), { source: "reddit" });
  });

  it("jette toute valeur qui n'est pas un mot court : adresse, espace, balise, 65 caractères", () => {
    for (const bad of ["ben@example.org", "lancement oct", "<script>", "x".repeat(65), "", "  "]) {
      assert.equal(cleanValue(bad), undefined, bad);
    }
    assert.equal(cleanValue("x".repeat(64)), "x".repeat(64));
    assert.equal(attributionFromParams(new URLSearchParams("utm_source=a%20b")), null);
    assert.equal(cleanAttribution({ email: "ben@example.org" }), null, "clé inconnue ignorée");
  });

  it("passe par les champs cachés d'un formulaire", () => {
    const f = new FormData();
    f.set("attr_source", "whatsapp");
    f.set("attr_content", "sc");
    f.set("email", "ben@example.org");
    assert.deepEqual(attributionFromForm(f), { source: "whatsapp", content: "sc" });
  });

  it("aller-retour par le cookie, renettoyé à la relecture", () => {
    assert.deepEqual(fromCookie(toCookie({ source: "amis", medium: "dm" })), { source: "amis", medium: "dm" });
    assert.equal(fromCookie(undefined), null);
    assert.equal(fromCookie("%7Bpas-du-json"), null);
    assert.deepEqual(fromCookie(encodeURIComponent(JSON.stringify({ source: "ok", ref: "<x>" }))), { source: "ok" });
  });

  it("donne les arguments de la RPC, null pour ce qui manque", () => {
    assert.deepEqual(rpcArgs({ source: "linkedin" }), {
      p_source: "linkedin", p_medium: null, p_campaign: null, p_content: null, p_ref: null,
    });
  });

  it("recopie seulement la campagne sur une redirection vers /login", () => {
    assert.equal(campaignSearch(new URLSearchParams("utm_source=LinkedIn&tab=inbox&ref=x%20y")), "?utm_source=linkedin");
    assert.equal(campaignSearch(new URLSearchParams("tab=inbox")), "");
  });

  it("le lien d'invitation porte sa propre source", () => {
    assert.deepEqual(attributionFromParams(new URL(INVITE_URL).searchParams), {
      source: "invite", medium: "app", campaign: "lancement-oct26",
    });
  });
});
