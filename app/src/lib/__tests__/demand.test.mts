import { test } from "node:test";
import assert from "node:assert/strict";
import { offersLabel, parseDemand, parseDemandOffers, roleRule, whyNext } from "../leviers/demand.ts";

// Réponse de `skill_demand` (242) pour « AI Engineer 2026 », telle que la base la rend : `held` d'une
// compétence = d'où elle est acquise (« competences », « cv ») ou null.
const raw = {
  role: "AI Engineer 2026",
  words: ["AI", "Engineer"],
  offers: 48,
  skills: [
    { key: "python", label: "Python", offers: 40, priority: "core", held: "competences" },
    { key: "docker", label: "Docker", offers: 21, priority: null, held: null },
    { key: "rag", label: "RAG", offers: 21, priority: "useful", held: null },
  ],
  next: { key: "rag", label: "RAG", offers: 21, priority: "useful", basis: "offers" },
  held: { python: "competences" },
};

test("la réponse de la base se lit telle quelle", () => {
  const d = parseDemand(raw)!;
  assert.equal(d.offers, 48);
  assert.deepEqual(d.words, ["AI", "Engineer"]);
  assert.deepEqual(
    d.skills.map((s) => [s.label, s.offers, s.priority, s.held]),
    [
      ["Python", 40, "core", true],
      ["Docker", 21, null, false],
      ["RAG", 21, "useful", false],
    ],
  );
  assert.deepEqual(d.next, { key: "rag", label: "RAG", offers: 21, priority: "useful", basis: "offers" });
  assert.equal(d.held.python, "competences");
});

test("une réponse abîmée ne donne rien plutôt qu'un bloc faux", () => {
  assert.equal(parseDemand(null), null);
  assert.equal(parseDemand("oops"), null);
  assert.equal(parseDemand({ role: "AI Engineer" }), null);
  // Une ligne sans clé ou sans compte est écartée, le reste se lit.
  const d = parseDemand({ ...raw, skills: [{ label: "?" }, raw.skills[0], { key: "x", label: "X", offers: -2 }] })!;
  assert.deepEqual(
    d.skills.map((s) => s.key),
    ["python"],
  );
  // Une priorité inconnue n'est pas inventée.
  assert.equal(parseDemand({ ...raw, next: { ...raw.next, priority: "must" } })!.next!.priority, null);
});

test("le pourquoi de la prochaine compétence est chiffré, et dit quand la fiche l'a choisie", () => {
  assert.equal(whyNext(parseDemand(raw)!), "Demandée dans 21 offres sur 48, utile dans ta fiche, absente de tes compétences et de ton CV.");
  const docker = parseDemand({ ...raw, next: { key: "docker", label: "Docker", offers: 21, priority: null, basis: "offers" } })!;
  assert.equal(whyNext(docker), "Demandée dans 21 offres sur 48, absente de tes compétences et de ton CV.");
  const one = parseDemand({ ...raw, offers: 1, next: { ...raw.next, offers: 1 } })!;
  assert.equal(whyNext(one), "Demandée dans la seule offre du rôle, utile dans ta fiche, absente de tes compétences et de ton CV.");
  const all = parseDemand({ ...raw, offers: 21 })!;
  assert.equal(whyNext(all), "Demandée dans les 21 offres du rôle, utile dans ta fiche, absente de tes compétences et de ton CV.");
});

test("sans offre du rôle, le pourquoi dit que la priorité vient de la fiche", () => {
  const d = parseDemand({
    ...raw,
    offers: 0,
    skills: [],
    next: { key: "evals", label: "Évaluation de LLM (evals)", offers: 0, priority: "core", basis: "fiche" },
  })!;
  assert.equal(whyNext(d), "Aucune offre ouverte du rôle pour l'instant : c'est la première compétence indispensable de ta fiche qui te manque.");
  const useful = parseDemand({ ...raw, offers: 0, skills: [], next: { key: "rag", label: "RAG", offers: 0, priority: "useful", basis: "fiche" } })!;
  assert.equal(whyNext(useful), "Aucune offre ouverte du rôle pour l'instant : c'est la première compétence utile de ta fiche qui te manque.");
});

test("la règle des offres du rôle se dit avec les mots du rôle", () => {
  assert.equal(roleRule(["AI", "Engineer"]), "Offres ouvertes dont le titre contient « AI » et « Engineer »");
  assert.equal(roleRule(["Quant", "Researcher", "Intern"]), "Offres ouvertes dont le titre contient « Quant », « Researcher » et « Intern »");
  assert.equal(roleRule(["Quant"]), "Offres ouvertes dont le titre contient « Quant »");
  assert.equal(roleRule([]), null);
});

test("un nombre d'offres s'accorde", () => {
  assert.equal(offersLabel(0), "aucune offre");
  assert.equal(offersLabel(1), "1 offre");
  assert.equal(offersLabel(21), "21 offres");
  assert.equal(offersLabel(1234), "1\u202f234 offres");
});

test("les offres d'une compétence se lisent, les plus récentes d'abord comme la base les rend", () => {
  const list = parseDemandOffers({
    total: 21,
    offers: [
      { id: "7c0d2352-ce62-4bf6-8951-c6311a4b6cf7", title: "AI Engineer", company: "Mistral AI", location: "Paris", kind: "internship", posted_at: "2026-12-01T00:00:00Z" },
      { id: "pas-un-uuid", title: "X", company: "Y" },
      { id: "0f0d2352-ce62-4bf6-8951-c6311a4b6cf7", title: "AI Engineer Intern", company: null, location: null, kind: null, posted_at: null },
    ],
  })!;
  assert.equal(list.total, 21);
  assert.deepEqual(
    list.offers.map((o) => [o.title, o.company, o.postedOn]),
    [
      ["AI Engineer", "Mistral AI", "2026-12-01"],
      ["AI Engineer Intern", null, null],
    ],
  );
  assert.equal(parseDemandOffers(null), null);
});
