/**
 * Capture — le lien d'une organisation se LIT dans la note (13/10/2026, second retour de Ben).
 *
 * « lina moreau, a nlc » dit qu'elle travaille chez NLC ; « elle était à l'edhec » qu'elle y a
 * étudié. Le modèle le rend avec sa citation — trois mots parfois — et le code la vérifie :
 * elle est dans la note et nomme l'organisation. Un lien que la note ne dit vraiment pas reste
 * « à préciser », sans empêcher de créer la fiche.
 *
 * Les réponses de modèle ci-dessous sont de VRAIES réponses (claude-haiku-5-5, essais du
 * 13/10 sur ces notes fictives, `scraper/capture_probe.py`), pas des réponses imaginées.
 * Logique pure, sans réseau. `npm test`.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const K = await import("../reseau/capture");
type Contact = import("../reseau/types").Contact;
type Organization = import("../reseau/types").Organization;

const TODAY = "2026-10-13";
const NOTE = "lina moreau, a nlc, très pote de camille ma sœur, m'a referral pour un stage… elle était à l'edhec avec camille";

/** Réponse réelle du modèle pour NOTE (essai n° 2). */
const ANSWER = {
  is_existing_contact: false, matched_slug: null, is_interaction: false,
  summary_clean: "Lina Moreau est actuellement chez NLC. Elle était à l'EDHEC avec Camille, ma sœur, dont elle est très proche. Elle m'a recommandé pour un stage.",
  first_name: "Lina", last_name: "Moreau", descriptor: null, title: null, phone: null, phone_country_hint: null,
  email: null, met_context: null, birthday: null, city: null,
  organizations: [
    { name: "NLC", kind: "entreprise", relation: "current", role: null, start: null, end: null, new_position: false, quote: "a nlc" },
    { name: "edhec", kind: "école", relation: "past", role: null, start: null, end: null, new_position: false, quote: "était à l'edhec" },
  ],
  facts: [
    { kind: "info", content: "Très proche de Camille, ma sœur ; elles étaient toutes deux à l'EDHEC." },
    { kind: "info", content: "M'a recommandé pour un stage." },
  ],
  events: [], suggested_tags: ["edhec", "nlc", "stage"],
};

const read = (answer: unknown, note = NOTE, contacts: Contact[] = [], orgs: Organization[] = []) =>
  K.draftFromExtraction(K.groundExtraction(K.parseExtraction(answer, note), note, contacts, orgs), note, contacts, orgs, TODAY);
const links = (d: ReturnType<typeof read>) => d.changes.map((c) => c.type === "add" && [c.name, c.kind, c.relation, c.evidence]);

describe("capture — le lien dit par la note, lu avec sa citation", () => {
  it("la note du second retour (noms fictifs) : « a nlc » → y travaille, « était à l'edhec » → y a étudié", () => {
    assert.deepEqual(links(read(ANSWER)), [
      ["NLC", "entreprise", "current", "a nlc"],
      ["edhec", "école", "past", "était à l'edhec"],
    ]);
  });

  it("une citation courte vaut si elle nomme l'organisation : « chez orbis », « ex-veltis »", () => {
    const note = "hugo, chez orbis, ex-veltis. sa sœur inès est à hec";
    const org = (name: string, relation: string, quote: string) => ({ name, kind: "entreprise", relation, quote });
    const d = read({ first_name: "Hugo", organizations: [org("Orbis", "current", "chez orbis"), org("Veltis", "past", "ex-veltis")] }, note);
    assert.deepEqual(links(d).map((l) => l && [l[0], l[2]]), [["Orbis", "current"], ["Veltis", "past"]]);
  });

  it("le nom de l'organisation seul ne dit aucun lien", () => {
    for (const quote of ["nlc", "l'edhec", "NLC."]) {
      const d = read({ first_name: "Lina", organizations: [{ name: quote.includes("edhec") ? "EDHEC" : "NLC", kind: "entreprise", relation: "current", quote }] });
      assert.equal(links(d)[0] && (links(d)[0] as unknown[])[2], null, quote);
    }
  });

  it("une citation courte qui nomme une AUTRE organisation ne vaut pas pour celle-ci", () => {
    const d = read({ first_name: "Lina", organizations: [{ name: "EDHEC", kind: "école", relation: "current", quote: "a nlc" }] });
    assert.deepEqual(links(d), [["EDHEC", "école", null, null]]);
  });

  it("le nom seul d'une organisation en plusieurs mots ne dit pas davantage", () => {
    const d = read({ first_name: "Hugo", organizations: [{ name: "Goldman Sachs", kind: "entreprise", relation: "current", quote: "goldman sachs" }] }, "hugo, goldman sachs");
    assert.deepEqual(links(d), [["Goldman Sachs", "entreprise", null, null]]);
  });

  it("une citation, longue ou courte, tombe sur des mots entiers de la note", () => {
    const answer = { first_name: "Camilla", organizations: [{ name: "Nordlys", kind: "entreprise", relation: "current", quote: "a nordlys" }] };
    assert.deepEqual(links(read(answer, "vu camilla nordlys au forum")), [["Nordlys", "entreprise", null, null]]);
    assert.deepEqual(links(read(answer, "vu camilla, a nordlys depuis mars"))[0], ["Nordlys", "entreprise", "current", "a nordlys"]);
  });

  it("une citation courte tombe sur des mots entiers de la note, pas sur un bout de mot", () => {
    const answer = { first_name: "Camilla", organizations: [{ name: "NLC", kind: "entreprise", relation: "current", quote: "a nlc" }] };
    assert.deepEqual(links(read(answer, "vu camilla nlc au forum")), [["NLC", "entreprise", null, null]]);
    assert.deepEqual(links(read(answer, "vu camilla, a nlc depuis mars"))[0], ["NLC", "entreprise", "current", "a nlc"]);
  });

  it("une citation absente de la note : lien à préciser, comme avant", () => {
    const d = read({ first_name: "Lina", organizations: [{ name: "NLC", kind: "entreprise", relation: "current", quote: "travaille chez nlc" }] });
    assert.deepEqual(links(d), [["NLC", "entreprise", null, null]]);
  });
});

describe("capture — qui fait quoi, comment on la connaît, ce qu'elle a fait pour moi", () => {
  /** Réponse réelle du modèle pour NOTE avec le prompt du 13/10 au soir (essai n° 1 sur 6). */
  const after = {
    ...ANSWER,
    summary_clean: "Lina Moreau, à NLC, est très proche de ma sœur Camille. Elle était à l'EDHEC avec Camille et m'a recommandé pour un stage.",
    met_context: "amie très proche de ma sœur Camille",
    organizations: [
      { name: "NLC", kind: "entreprise", relation: "current", role: null, start: null, end: null, new_position: false, quote: "a nlc" },
      { name: "EDHEC", kind: "école", relation: "past", role: null, start: null, end: null, new_position: false, quote: "elle était à l'edhec avec camille" },
    ],
    facts: [
      { kind: "info", content: "Lina m'a recommandé (referral) pour un stage." },
      { kind: "family", content: "Très proche de ma sœur Camille, avec qui elle était à l'EDHEC." },
    ],
  };

  it("la fiche dit comment je la connais, note la recommandation dans « Contexte », et laisse le poste vide", () => {
    const d = read(after);
    assert.equal(d.metContext, "amie très proche de ma sœur Camille");
    assert.deepEqual(d.facts.map((f) => [f.kind, f.content])[0], ["info", "Lina m'a recommandé (referral) pour un stage."]);
    assert.equal(d.title, "");
    assert.deepEqual(links(d).map((l) => l && [l[0], l[2]]), [["NLC", "current"], ["EDHEC", "past"]]);
  });

  it("le proche cité n'est ni la personne de la fiche ni une organisation à lui prêter", () => {
    const d = read(after);
    assert.deepEqual([d.firstName, d.lastName], ["Lina", "Moreau"]);
    assert.ok(!JSON.stringify(d.changes).includes("Camille"));
  });
});

describe("capture — une réponse emballée dans la forme du schéma se lit quand même", () => {
  // Réponse réelle (essai n° 3) : le modèle a recopié « type / properties » autour de la fiche,
  // et oublié une accolade fermante. Une fois sur cinq environ avant la consigne « à plat ».
  const wrapped = `{"type":"object","additionalProperties":false,"properties":${JSON.stringify(ANSWER)}`;

  it("l'objet sous « properties » est la fiche", () => {
    const d = read(K.jsonFromText(`${wrapped}}`));
    assert.deepEqual([d.firstName, d.lastName], ["Lina", "Moreau"]);
    assert.equal(links(d).length, 2);
  });

  it("une accolade fermante oubliée ne perd pas la lecture", () => {
    const json = K.jsonFromText(wrapped);
    assert.notEqual(json, null);
    assert.equal(read(json).firstName, "Lina");
  });

  it("une réponse COUPÉE en route n'est pas refermée : une fiche partielle ne passe pas pour complète", () => {
    const whole = JSON.stringify(ANSWER);
    // Coupée après la première organisation : il reste de quoi faire un JSON « valide » en refermant.
    const cut = whole.slice(0, whole.indexOf('{"name":"edhec"') - 1);
    assert.ok(cut.endsWith("}"));
    assert.equal(K.jsonFromText(cut), null);
    assert.equal(K.jsonFromText(whole.slice(0, -40)), null);
    assert.equal(K.jsonFromText(`{"type":"object","properties":${cut}`), null);
  });

  it("un vrai schéma sans valeurs n'est pas pris pour une fiche", () => {
    const d = read({ type: "object", properties: { first_name: { type: ["string", "null"] }, organizations: { type: "array" } } });
    assert.deepEqual([d.firstName, d.changes.length], ["", 0]);
  });
});

describe("capture — un lien à préciser n'empêche pas de créer la fiche", () => {
  const vague = { first_name: "Lina", last_name: "Moreau", organizations: [{ name: "NLC", kind: "entreprise", relation: null, quote: null }] };

  it("fiche avec un lien que la note ne dit pas : rien ne bloque", () => {
    const d = read(vague, "lina moreau, j'ai entendu parler de nlc");
    assert.deepEqual(links(d), [["NLC", "entreprise", null, null]]);
    assert.equal(K.draftBlocker(d), null);
  });

  it("sans prénom ni descripteur, la fiche reste bloquée : il faut pouvoir la nommer", () => {
    const d = read(vague, "lina moreau, j'ai entendu parler de nlc");
    assert.match(K.draftBlocker({ ...d, firstName: "", descriptor: "" }) ?? "", /prénom ou un descripteur/);
  });
});

describe("capture — un lien laissé « à préciser » se précise à la note suivante, sans doublon", () => {
  const lina: Contact = {
    id: "p9", slug: "lina-moreau", firstName: "Lina", lastName: "Moreau", descriptor: null, name: "Lina Moreau", nameKnown: true,
    title: null, location: null, tags: [], phone: null, email: null, linkedinUrl: null, birthday: null, birthdayHasYear: false,
    metAt: null, metOn: null, metContext: null, summary: null, lastContactAt: null, followUpEveryMonths: null,
    createdAt: "2026-10-13T00:00:00Z", groupIds: [],
    affiliations: [{ linkId: "l9", orgId: "o-nlc", orgName: "NLC", orgKind: "entreprise", relation: null, role: null, startDate: null, endDate: null, isPrimary: false, evidence: null }],
  };
  const orgs: Organization[] = [{ id: "o-nlc", name: "NLC", kind: "entreprise" }];
  const answer = (relation: string | null, quote: string | null) => ({
    is_existing_contact: true, matched_slug: "lina-moreau", first_name: "Lina", organizations: [{ name: "NLC", kind: "entreprise", relation, quote }],
  });

  it("la note dit enfin le lien : il est proposé sur le lien existant", () => {
    const d = read(answer("current", "lina bosse chez nlc"), "revu lina moreau : lina bosse chez nlc", [lina], orgs);
    assert.deepEqual(d.changes, [
      { key: "retype-0", type: "retype", linkId: "l9", orgName: "NLC", from: null, to: "current", endDate: null, evidence: "lina bosse chez nlc", include: true },
    ]);
  });

  it("la note ne le dit toujours pas : rien à proposer", () => {
    assert.deepEqual(read(answer(null, null), "revu lina moreau de nlc", [lina], orgs).changes, []);
  });

  it("la liste des contacts donnée au modèle dit qu'un lien est à préciser", () => {
    assert.equal(K.rosterLines([lina]), "- Lina Moreau — NLC (à préciser) (slug: lina-moreau)");
  });
});

describe("un lien à préciser n'est pas un poste", () => {
  const row = (id: string, relation_kind: string | null, is_primary = false) => ({ id, relation_kind, is_primary });

  it("il ne devient jamais le poste principal, et ne prive pas le vrai poste de l'être", async () => {
    const { primaryToSet } = await import("../reseau/relations");
    assert.equal(primaryToSet([row("l1", null)]), null);
    assert.equal(primaryToSet([row("l1", null), row("l2", "current")]), "l2");
    assert.equal(primaryToSet([row("l1", "past"), row("l2", null)]), null);
  });

  it("le plus ancien poste actuel devient principal s'il n'y en a pas déjà un", async () => {
    const { primaryToSet } = await import("../reseau/relations");
    assert.equal(primaryToSet([row("l1", "current"), row("l2", "current")]), "l1");
    assert.equal(primaryToSet([row("l1", "current"), row("l2", "current", true)]), null);
  });

  it("partout, il se dit du même mot", async () => {
    const { relationLabel } = await import("../reseau/relations");
    assert.equal(relationLabel(null), "À préciser");
    assert.equal(relationLabel(null, "école"), "À préciser");
  });
});

describe("un lien à préciser, partout où un lien se lit", () => {
  const R = import("../reseau/relations");
  const N = import("../reseau/network-offers");
  const link = (relation: "current" | "past" | "intern" | "knows_someone" | null, orgName: string) => ({ relation, orgName, isPrimary: false });

  it("la base rend le type, ou rien : rien n'est jamais pris pour « y travaille »", async () => {
    const { relationFromDb } = await R;
    assert.deepEqual(["current", "past", null, undefined, "", "autre"].map((v) => relationFromDb(v)), ["current", "past", null, null, null, null]);
  });

  it("il se dit « lien à préciser », jamais « y travaille »", async () => {
    const { relationPhrase } = await R;
    assert.equal(relationPhrase({ relation: null, role: "Analyste", startDate: null, endDate: null }, TODAY), "lien à préciser");
  });

  it("il vient après les liens connus, sans changer leur ordre", async () => {
    const { sortAffiliations } = await R;
    const sorted = sortAffiliations([link(null, "NLC"), link("knows_someone", "Orbis"), link("current", "Veltis"), link("past", "Hec")]);
    assert.deepEqual(sorted.map((a) => a.orgName), ["Veltis", "Hec", "Orbis", "NLC"]);
  });

  it("offres chez ses organisations : un lien connu passe devant un lien à préciser", async () => {
    const { offersForContact } = await N;
    const offer = { id: "o1", score: 80 } as unknown as import("../types").Opportunity;
    const net = (relation: "past" | null) => ({ opportunityId: "o1", personId: "p9", organizationId: "o-nlc", organizationName: "NLC", relation });
    assert.deepEqual(offersForContact([net(null), net("past")], "p9", { o1: offer }).map((o) => o.relation), ["past"]);
    assert.deepEqual(offersForContact([net(null)], "p9", { o1: offer }).map((o) => o.relation), [null]);
  });
});
