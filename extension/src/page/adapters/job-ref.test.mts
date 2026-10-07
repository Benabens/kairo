/**
 * Identité de l'annonce lue dans l'adresse d'une page (`jobRefOf`). L'adresse est choisie par
 * qui publie le lien : seule compte la partie qui CHOISIT le formulaire servi. Les cas viennent
 * de la revue de sécurité du 08/10 (une adresse fabriquée rattachait la page au remplissage
 * d'une autre annonce) et des adresses réelles des témoins du banc.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { jobRefOf } from "./job-ref.ts";

const ref = (url: string): string | null => jobRefOf(new URL(url));

describe("hôte Greenhouse", () => {
  it("adresse embed : ses paramètres `for` + `token` ; page d'annonce : son chemin /<board>/jobs/<id>", () => {
    assert.equal(ref("https://boards.greenhouse.io/embed/job_app?for=acme&token=4012345"), "acme/4012345");
    assert.equal(ref("https://job-boards.greenhouse.io/embed/job_app?for=pinterest&token=8214745"), "pinterest/8214745");
    assert.equal(ref("https://job-boards.greenhouse.io/discord/jobs/8806482002"), "discord/8806482002");
    assert.equal(ref("https://job-boards.eu.greenhouse.io/jetbrains/jobs/4932739101"), "jetbrains/4932739101");
    assert.equal(ref("https://job-boards.greenhouse.io/pinterest/jobs/7001/confirmation"), "pinterest/7001");
  });

  it("jamais dans le fragment : il ne choisit rien, n'importe quel lien peut le porter", () => {
    assert.equal(ref("https://boards.greenhouse.io/embed/job_app?for=attackerco&token=111#&gh_jid=999"), "attackerco/111");
    assert.equal(ref("https://boards.greenhouse.io/embed/job_app?for=attackerco&token=111#/pinterest/jobs/999"), "attackerco/111");
    // Un fragment seul ne donne aucune référence.
    assert.equal(ref("https://boards.greenhouse.io/embed/job_app#?for=pinterest&token=7001"), null);
    assert.equal(ref("https://boards.greenhouse.io/embed/job_app#&gh_jid=999"), null);
    assert.equal(ref("https://job-boards.greenhouse.io/#/pinterest/jobs/7001"), null);
  });

  it("`gh_jid` ne prime jamais sur `token`, et ne vaut rien sans lui", () => {
    assert.equal(ref("https://boards.greenhouse.io/embed/job_app?gh_jid=999&for=attackerco&token=111"), "attackerco/111");
    assert.equal(ref("https://boards.greenhouse.io/embed/job_app?for=attackerco&gh_jid=999"), null);
    assert.equal(ref("https://job-boards.greenhouse.io/attackerco?gh_jid=999"), null);
  });

  it("page d'annonce : le chemin choisit, pas des paramètres glissés dans la requête", () => {
    assert.equal(ref("https://job-boards.greenhouse.io/attackerco/jobs/111?for=pinterest&token=7001&gh_jid=7001"), "attackerco/111");
  });

  it("un board ou un numéro qui n'en est pas un : aucune référence", () => {
    assert.equal(ref("https://boards.greenhouse.io/embed/job_app?for=acme&token=12a"), null);
    assert.equal(ref("https://boards.greenhouse.io/embed/job_app?for=a/b&token=12"), null);
    assert.equal(ref("https://boards.greenhouse.io/embed/job_app?token=12"), null);
    assert.equal(ref("https://boards.greenhouse.io/acme/jobs/"), null);
  });
});

describe("formulaire hébergé par l'employeur (Jane Street)", () => {
  const JANE = "https://www.janestreet.com/join-jane-street/apply/8589868002/";

  it("le numéro est celui du chemin — c'est lui qui choisit le formulaire servi ; le board, celui de la recette", () => {
    assert.equal(ref(`${JANE}?gh_jid=8589868002`), "janestreet/8589868002");
    assert.equal(ref(JANE), "janestreet/8589868002");
    assert.equal(ref("https://www.janestreet.com/join-jane-street/apply/8589868002?gh_jid=8589868002"), "janestreet/8589868002");
  });

  it("`gh_jid` ne peut que confirmer : seul, ou contredisant le chemin, il ne désigne aucune annonce", () => {
    assert.equal(ref("https://www.janestreet.com/join-jane-street/apply/111/?gh_jid=999"), null);
    assert.equal(ref("https://www.janestreet.com/join-jane-street/apply/?gh_jid=999"), null);
    assert.equal(ref("https://www.janestreet.com/join-jane-street/open-roles/?gh_jid=999"), null);
  });

  it("jamais dans le fragment", () => {
    assert.equal(ref("https://www.janestreet.com/join-jane-street/apply/111/#?gh_jid=999"), "janestreet/111");
    assert.equal(ref("https://www.janestreet.com/join-jane-street/#/apply/999/"), null);
    assert.equal(ref("https://www.janestreet.com/#gh_jid=999"), null);
  });
});

describe("tout autre hôte", () => {
  it("aucune référence, quelle que soit l'adresse", () => {
    assert.equal(ref("https://evil.example/embed/job_app?for=pinterest&token=7001"), null);
    assert.equal(ref("https://greenhouse.io.evil.example/pinterest/jobs/7001"), null);
    assert.equal(ref("https://janestreet.com.evil.example/join-jane-street/apply/8589868002/"), null);
  });
});
