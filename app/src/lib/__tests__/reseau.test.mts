/** Espace Réseau — logique pure : dates, liens typés, rappels, liste, réseau ↔ offres,
 * contrat de capture (citations vérifiées), changements de poste. `npm test`. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const D = await import("../reseau/dates");
const R = await import("../reseau/relations");
const M = await import("../reseau/reminders");
const C = await import("../reseau/contacts");
const N = await import("../reseau/network-offers");
const K = await import("../reseau/capture");
const J = await import("../reseau/job-change");
const P = await import("../reseau/phone");
const O = await import("../reseau/offer-network");
type Contact = import("../reseau/types").Contact;
type Affiliation = import("../reseau/types").Affiliation;
type Opportunity = import("../types").Opportunity;

const TODAY = "2026-09-28";

const aff = (over: Partial<Affiliation> = {}): Affiliation => ({
  linkId: "l1", orgId: "o-sg", orgName: "Société Générale", orgKind: "entreprise", relation: "current",
  role: null, startDate: null, endDate: null, isPrimary: false, evidence: null, ...over,
});

const contact = (over: Partial<Contact> = {}): Contact => ({
  id: "p1", slug: "paul-martin", firstName: "Paul", lastName: "Martin", descriptor: null, name: "Paul Martin",
  nameKnown: true, title: null, location: null, tags: [], phone: null, email: null, linkedinUrl: null,
  birthday: null, birthdayHasYear: false, metAt: null, metOn: null, metContext: null, summary: null,
  lastContactAt: null, followUpEveryMonths: null, createdAt: "2026-01-01T00:00:00Z", affiliations: [],
  groupIds: [], ...over,
});

const opp = (over: Partial<Opportunity> = {}): Opportunity => ({
  id: "o1", space: "stages", kind: "internship", title: "Stage", company: "Société Générale", companyDomain: null,
  location: "Paris", remote: false, url: "", description: null, salaryMin: null, salaryMax: null, currency: null,
  source: "linkedin", postedAt: "2026-09-01", deadline: null, startsAt: null, endsAt: null, score: 80,
  scoreReason: "", scrapedAt: "2026-09-01T00:00:00Z", ...over,
});

describe("dates", () => {
  it("valide les dates ISO et les périodes partielles", () => {
    assert.equal(D.toISODate("2026-02-30"), null);
    assert.equal(D.toISODate("2026-08-28T10:00:00Z"), "2026-08-28");
    assert.equal(D.periodToISO("2025"), "2025-01-01");
    assert.equal(D.periodToISO("2025-09"), "2025-09-01");
    assert.equal(D.periodToISO("été 2025"), null);
  });
  it("dit l'échéance en clair", () => {
    assert.equal(D.dueLabel("2026-09-25", TODAY), "3 j de retard");
    assert.equal(D.dueLabel("2026-09-27", TODAY), "hier");
    assert.equal(D.dueLabel(TODAY, TODAY), "aujourd'hui");
    assert.equal(D.dueLabel("2026-09-29", TODAY), "demain");
    assert.equal(D.dueLabel("2026-10-03", TODAY), "dans 5 j");
    assert.equal(D.dueLabel("2027-01-15", TODAY), "15 janvier 2027");
    assert.equal(D.sinceLabel(null), "jamais contacté");
    assert.equal(D.sinceLabel(70), "il y a 2 mois");
  });
});

describe("liens typés", () => {
  it("met la période en mots, à l'année au 1er janvier", () => {
    assert.equal(R.periodLabel({ startDate: "2025-01-01", endDate: "2025-01-01" }), "2025");
    assert.equal(R.periodLabel({ startDate: "2025-06-01", endDate: "2025-08-31" }), "juin – août 2025");
    assert.equal(R.periodLabel({ startDate: "2021-01-01", endDate: "2024-01-01" }), "2021 – 2024");
    assert.equal(R.periodLabel({ startDate: "2025-09-01", endDate: null }), "depuis sept. 2025");
    assert.equal(R.periodLabel({ startDate: null, endDate: "2024-01-01" }), "jusqu'en 2024");
    assert.equal(R.periodLabel({ startDate: null, endDate: null }), null);
  });
  it("écrit la phrase réseau du brief", () => {
    const c = { name: "Paul", metAt: "Au forum EPFL", metContext: null };
    assert.equal(
      R.networkLine(c, aff({ relation: "intern", startDate: "2025-01-01", endDate: "2025-01-01" }), TODAY),
      "Paul — y a fait son stage (2025), rencontré·e au forum EPFL",
    );
    assert.equal(R.networkLine({ name: "Zoé", metAt: null, metContext: "interview SHS" }, aff({ relation: "knows_someone" }), TODAY),
      "Zoé — connaît quelqu'un là-bas, rencontré·e : interview SHS");
    // « à » n'est pas une lettre ASCII : la préposition se reconnaît quand même (pas de « : à … »).
    assert.equal(R.metPhrase({ metAt: "À la conférence QuantMinds", metContext: null }), "rencontré·e à la conférence QuantMinds");
    assert.equal(R.metPhrase({ metAt: "Aurélie m'a présenté", metContext: null }), "rencontré·e : Aurélie m'a présenté");
    assert.equal(R.relationPhrase(aff({ role: "Trader" }), TODAY), "y travaille (Trader)");
    assert.equal(R.relationPhrase(aff({ relation: "intern", endDate: "2026-12-31" }), TODAY), "y fait son stage (jusqu'en déc. 2026)");
    assert.equal(R.relationPhrase(aff({ relation: "past" }), TODAY), "y a travaillé");
    assert.equal(R.relationPhrase(aff({ orgKind: "école", role: "Master SC" }), TODAY), "y étudie (Master SC)");
    assert.equal(R.relationPhrase(aff({ orgKind: "école", relation: "past", endDate: "2025-01-01" }), TODAY), "y a étudié (jusqu'en 2025)");
    assert.equal(R.relationLabel("current", "club"), "Membre");
    assert.equal(R.relationLabel("intern", "école"), "Stage");
  });
  it("résume le contact par son poste actuel, pas par un ancien", () => {
    const list = [aff({ linkId: "a", relation: "past", orgName: "UBS" }), aff({ linkId: "b", orgName: "SocGen" })];
    assert.equal(R.headlineAffiliation(list, TODAY)?.linkId, "b");
    assert.equal(R.headlineAffiliation([aff({ relation: "past" })], TODAY), null);
    assert.deepEqual(R.sortAffiliations(list).map((a) => a.linkId), ["b", "a"]);
  });
});

describe("rappels", () => {
  it("dérive anniversaire (≤ 14 j) et relance (cadence), sans cadence par défaut", () => {
    const list = M.buildReminders(
      [
        contact({ id: "a", name: "Ana", birthday: "2000-10-05" }),
        contact({ id: "b", name: "Bob", birthday: "2000-12-25" }),
        contact({ id: "c", name: "Cy", lastContactAt: "2026-07-02", followUpEveryMonths: 3 }),
        contact({ id: "d", name: "Dee", lastContactAt: "2025-01-01" }),
      ],
      [],
      TODAY,
    );
    assert.deepEqual(list.map((r) => [r.id, r.when, r.section]), [
      ["derived:follow_up:c", "dans 2 j", "soon"],
      ["derived:birthday:a", "dans 7 j", "soon"],
    ]);
  });
  it("un rappel stocké masque le dérivé du même type ; sans date, il est ignoré", () => {
    const list = M.buildReminders(
      [contact({ id: "a", name: "Ana", birthday: "2000-09-28" })],
      [
        { id: "r1", personId: "a", kind: "birthday", dueDate: "2026-09-26", angle: "Carte", factId: null, status: "pending" },
        { id: "r2", personId: "a", kind: "event", dueDate: null, angle: "?", factId: null, status: "pending" },
      ],
      TODAY,
    );
    assert.deepEqual(list.map((r) => [r.id, r.title, r.when, r.section]), [["r1", "Anniversaire de Ana", "2 j de retard", "now"]]);
  });
  it("gère le 29 février et reporte à demain", () => {
    assert.equal(M.nextBirthday("2000-02-29", "2027-02-10"), "2027-03-01");
    assert.equal(M.nextBirthday("2000-02-29", "2028-02-10"), "2028-02-29");
    assert.equal(M.nextBirthday("2000-01-02", TODAY), "2027-01-02");
    assert.equal(M.snoozeDate(TODAY), "2026-09-29");
  });
});

describe("liste des contacts", () => {
  const ana = contact({ id: "a", name: "Ana Roy", firstName: "Ana", lastName: "Roy", lastContactAt: "2026-09-20", tags: ["epfl"], groupIds: ["g1"] });
  const bob = contact({ id: "b", name: "Bob", firstName: "Bob", lastName: null, lastContactAt: "2026-03-01", tags: ["ubs", "epfl"], affiliations: [aff({ orgId: "o-ubs", orgName: "UBS" })] });
  const maire = contact({ id: "m", name: "Maire de Bougy-Villars", firstName: null, lastName: null, nameKnown: false, descriptor: "Maire de Bougy-Villars" });
  it("cherche sans accents dans le nom, le descripteur, les organisations et les tags", () => {
    assert.deepEqual(C.applyFilter([ana, bob, maire], { ...C.NO_FILTER, query: "bougy" }).map((c) => c.id), ["m"]);
    assert.deepEqual(C.applyFilter([ana, bob, maire], { ...C.NO_FILTER, query: "ubs" }).map((c) => c.id), ["b"]);
    assert.deepEqual(C.applyFilter([ana, bob, maire], { ...C.NO_FILTER, tag: "epfl", groupId: "g1" }).map((c) => c.id), ["a"]);
    assert.deepEqual(C.applyFilter([ana, bob, maire], { ...C.NO_FILTER, orgId: "o-ubs" }).map((c) => c.id), ["b"]);
  });
  it("trie par récence, à réchauffer (jamais contactés en dernier) ou nom", () => {
    assert.deepEqual(C.sortContacts([bob, maire, ana], "recent", TODAY).map((c) => c.id), ["a", "b", "m"]);
    assert.deepEqual(C.sortContacts([ana, maire, bob], "cold", TODAY).map((c) => c.id), ["b", "a", "m"]);
    assert.deepEqual(C.sortContacts([maire, bob, ana], "name", TODAY).map((c) => c.id), ["a", "b", "m"]);
  });
  it("facettes, fraîcheur, nom affiché, initiales, poste, slug", () => {
    assert.deepEqual(C.tagFacets([ana, bob]).map((f) => [f.id, f.count]), [["epfl", 2], ["ubs", 1]]);
    assert.deepEqual(C.orgFacets([ana, bob]).map((f) => [f.label, f.count]), [["UBS", 1]]);
    assert.equal(C.freshnessOf(C.daysSinceContact(bob, TODAY)), "cold");
    assert.equal(C.freshnessOf(null), "unknown");
    assert.deepEqual(C.displayName({ firstName: null, lastName: null, descriptor: "Trader croisé au ski" }), { name: "Trader croisé au ski", nameKnown: false });
    assert.equal(C.initialsOf(maire), "?");
    assert.equal(C.initialsOf(ana), "AR");
    assert.equal(C.roleLine(contact({ title: "Trader", affiliations: [aff()] }), TODAY), "Trader · Société Générale");
    assert.equal(C.roleLine(contact({ title: "Trader Société Générale", affiliations: [aff()] }), TODAY), "Trader Société Générale");
    assert.equal(C.slugFor("Léa Müller", new Set(["lea-muller"])), "lea-muller-2");
  });
});

describe("réseau ↔ offres", () => {
  const links = [
    { opportunityId: "o1", personId: "p1", organizationId: "sg", organizationName: "Société Générale", relation: "past" as const },
    { opportunityId: "o1", personId: "p1", organizationId: "sg", organizationName: "Société Générale", relation: "current" as const },
    { opportunityId: "o2", personId: "p2", organizationId: "sg", organizationName: "Société Générale", relation: "intern" as const },
    { opportunityId: "o3", personId: "p1", organizationId: "sg", organizationName: "Société Générale", relation: "current" as const },
  ];
  const opps = {
    o1: opp({ id: "o1", score: 85 }),
    o2: opp({ id: "o2", score: 64 }),
    o3: opp({ id: "o3", score: 92, space: "jobs" }),
  };
  it("compte les signaux bien notés (70+) de l'espace, hors candidatures", () => {
    assert.deepEqual(N.strongSignalsWithContact({ links, opportunities: opps, applications: {}, space: "stages" }).map((o) => o.id), ["o1"]);
    const tracked = { o1: { id: "a" } as unknown as import("../types").Application };
    assert.deepEqual(N.strongSignalsWithContact({ links, opportunities: opps, applications: tracked, space: "stages" }), []);
  });
  it("nomme le contact de chaque signal bien noté (le lien le plus fort)", () => {
    const list = N.strongOffersWithContact({ links, opportunities: opps, applications: {}, space: "stages" });
    assert.deepEqual(list.map((x) => [x.opportunity.id, x.personId, x.organizationName]), [["o1", "p1", "Société Générale"]]);
  });
  it("liste les offres d'un contact avec le lien le plus fort", () => {
    const list = N.offersForContact(links, "p1", opps);
    assert.deepEqual(list.map((x) => [x.opportunity.id, x.relation]), [["o3", "current"], ["o1", "current"]]);
    assert.deepEqual([...N.offerCountByContact(links)], [["p1", 2], ["p2", 1]]);
  });
});

describe("capture — citations et lecture tolérante", () => {
  const note = "Croisé Paul Martin au forum EPFL. Il a fait son stage chez Pictet en 2025, maintenant trader chez SocGen. Numéro : 076 995 30 33.";
  it("vérifie une citation à la casse, aux accents, aux apostrophes et aux ellipses près", () => {
    assert.ok(K.quoteFound(note, "il a fait son STAGE chez Pictet"));
    assert.ok(K.quoteFound("L’équipe d’UBS", "l'equipe d'ubs"));
    assert.ok(K.quoteFound(note, "fait son stage … en 2025"));
    assert.ok(!K.quoteFound(note, "a travaillé chez Pictet"));
    assert.ok(!K.quoteFound(note, "Il"));
    assert.ok(!K.quoteFound(note, "Pictet"), "un nom seul ne justifie pas un type de lien");
    assert.ok(!K.quoteFound(note, null));
  });
  it("garde le type d'un lien seulement si sa citation est dans la note", () => {
    const ex = K.parseExtraction(
      {
        is_existing_contact: false, first_name: "Paul", last_name: "Martin", descriptor: "ignoré",
        summary_clean: "Paul, trader.", is_interaction: true, phone: "076 995 30 33", birthday: "--02-02",
        organizations: [
          { name: "Pictet", kind: "entreprise", relation: "intern", start: "2025", end: null, new_position: false, quote: "a fait son stage chez Pictet en 2025" },
          { name: "SocGen", kind: "banque", relation: "current", quote: "trader à la Société Générale" },
          { name: "", relation: "current" },
        ],
        facts: [{ kind: "joke", content: "Fan de ski" }, { kind: "??", content: "info brute" }, { content: "" }],
        events: [{ content: "GMAT", date: "2026-10-15", reminder: "Bonne chance" }, { content: "Pot", date: "vendredi" }],
        suggested_tags: ["EPFL", "réseau", "epfl", "Quant"],
      },
      note,
    );
    assert.equal(ex.descriptor, null);
    assert.deepEqual(ex.organizations.map((o) => [o.name, o.kind, o.relation, o.start, o.quote !== null]), [
      ["Pictet", "entreprise", "intern", "2025-01-01", true],
      ["SocGen", "entreprise", null, null, false],
    ]);
    assert.deepEqual(ex.facts.map((f) => f.kind), ["joke", "info"]);
    assert.deepEqual(ex.events.map((e) => e.date), ["2026-10-15", null]);
    assert.deepEqual(ex.tags, ["epfl", "quant"]);
    assert.deepEqual(ex.birthday, { iso: "2000-02-02", hasYear: false });
  });
  it("n'invente rien d'un JSON vide ou cassé", () => {
    const ex = K.parseExtraction(null, "Note brute");
    assert.equal(ex.summary, "Note brute");
    assert.equal(ex.isExisting, false);
    assert.deepEqual(ex.organizations, []);
    assert.equal(K.jsonFromText("```json\n{\"a\":1}\n```") && (K.jsonFromText("```json\n{\"a\":1}\n```") as { a: number }).a, 1);
    assert.equal(K.jsonFromText("pas de json"), null);
  });
});

describe("capture — changements de lien proposés (jamais appliqués seuls)", () => {
  const org = (over: Partial<import("../reseau/capture").ExtractedOrg & { orgId: string | null }> = {}) => ({
    name: "Goldman Sachs", kind: "entreprise" as const, relation: "current" as const, role: "Associate", start: null,
    end: null, newPosition: false, quote: "q", orgId: null, ...over,
  });
  it("nouveau poste : ajoute le nouveau lien et propose de terminer l'ancien poste en entreprise", () => {
    const existing = [aff({ linkId: "sg" }), aff({ linkId: "club", orgId: "o-club", orgName: "Club Quant", orgKind: "club" })];
    const plan = K.planAffiliationChanges(existing, [org({ newPosition: true, start: "2026-09-01" })], TODAY);
    assert.deepEqual(plan.map((c) => [c.type, c.type === "end" ? c.linkId : c.type === "add" ? c.name : "", c.type === "end" ? c.endDate : ""]), [
      ["add", "Goldman Sachs", ""],
      ["end", "sg", "2026-09-01"],
    ]);
  });
  it("a quitté l'organisation : requalifie l'actuel en ancien, daté d'aujourd'hui sans date donnée", () => {
    const plan = K.planAffiliationChanges([aff({ linkId: "sg" })], [org({ name: "Société Générale", orgId: "o-sg", relation: "past" })], TODAY);
    assert.deepEqual(plan.map((c) => (c.type === "retype" ? [c.linkId, c.from, c.to, c.endDate] : c.type)), [["sg", "current", "past", TODAY]]);
  });
  it("même lien déjà connu : rien ; stage puis embauche : un lien de plus", () => {
    assert.deepEqual(K.planAffiliationChanges([aff()], [org({ name: "Société Générale", orgId: "o-sg" })], TODAY), []);
    const plan = K.planAffiliationChanges([aff({ relation: "intern", endDate: "2025-08-31" })], [org({ name: "Société Générale", orgId: "o-sg" })], TODAY);
    assert.deepEqual(plan.map((c) => c.type), ["add"]);
  });
  it("un stage passé chez l'employeur actuel s'AJOUTE, sans toucher au poste actuel (revue #2)", () => {
    const plan = K.planAffiliationChanges(
      [aff({ linkId: "p", orgId: "o-p", orgName: "Pictet" })],
      [
        org({ name: "Pictet", orgId: "o-p", relation: "current", start: "2024-01-01" }),
        org({ name: "Pictet", orgId: "o-p", relation: "intern", start: "2023-01-01", end: "2023-01-01" }),
      ],
      TODAY,
    );
    assert.deepEqual(plan.map((c) => [c.type, c.type === "add" ? c.relation : ""]), [["add", "intern"]]);
  });
  it("« a quitté » ne requalifie pas si la note le dit aussi actuel dans la même organisation", () => {
    const plan = K.planAffiliationChanges(
      [aff({ linkId: "p", orgId: "o-p", orgName: "Pictet" })],
      [org({ name: "Pictet", orgId: "o-p", relation: "current" }), org({ name: "Pictet", orgId: "o-p", relation: "past", end: "2021-01-01" })],
      TODAY,
    );
    assert.deepEqual(plan.map((c) => [c.type, c.type === "add" ? c.relation : ""]), [["add", "past"]]);
  });
  it("le nouveau poste est porté par l'ajout lui-même (revue #4)", () => {
    const plan = K.planAffiliationChanges([], [org({ newPosition: true })], TODAY);
    assert.equal(plan[0].type === "add" && plan[0].newPosition, true);
  });
  it("type à préciser sur une organisation déjà liée : rien à proposer", () => {
    assert.deepEqual(K.planAffiliationChanges([aff()], [org({ name: "Société Générale", orgId: "o-sg", relation: null })], TODAY), []);
  });
});

describe("capture — brouillon", () => {
  const paul = contact({ affiliations: [aff({ linkId: "sg" })] });
  const orgs = [{ id: "o-sg", name: "Société Générale", kind: "entreprise" as const }, { id: "o-gs", name: "Goldman  Sachs", kind: "entreprise" as const }];
  it("reconnaît un contact existant par slug, rapproche les organisations par nom exact normalisé", () => {
    const ex = J.extractionFromNotice(J.parseJobChangeNotice("Paul Martin a commencé un nouveau poste de Associate chez goldman sachs")!, [paul]);
    const d = K.draftFromExtraction(ex, "note", [paul], orgs, TODAY);
    assert.equal(d.mode, "existing");
    assert.equal(d.personId, "p1");
    assert.equal(d.isInteraction, false);
    assert.deepEqual(d.changes.map((c) => [c.type, c.type === "add" ? c.orgId : c.type === "end" ? c.linkId : ""]), [["add", "o-gs"], ["end", "sg"]]);
    assert.equal(K.draftBlocker(d), null);
  });
  it("slug inconnu = nouveau contact ; un lien à préciser ne bloque plus l'enregistrement (13/10)", () => {
    const ex = K.parseExtraction(
      { is_existing_contact: true, matched_slug: "fantome", descriptor: "Recruteuse du forum", organizations: [{ name: "Pictet", relation: "current", quote: "introuvable" }] },
      "Recruteuse Pictet du forum",
    );
    const d = K.draftFromExtraction(ex, "Recruteuse Pictet du forum", [paul], orgs, TODAY);
    assert.equal(d.mode, "new");
    assert.deepEqual(d.changes.map((c) => c.type === "add" && [c.name, c.relation]), [["Pictet", null]]);
    assert.equal(K.draftBlocker(d), null);
    assert.equal(K.draftBlocker({ ...d, descriptor: "", firstName: "" }), "Donne un prénom ou un descripteur (« Recruteuse du forum ») au contact.");
  });
  it("rappel d'un événement : J-3, ou aujourd'hui s'il est proche, rien s'il est passé", () => {
    assert.equal(K.reminderDueFor("2026-10-15", TODAY), "2026-10-12");
    assert.equal(K.reminderDueFor("2026-09-29", TODAY), TODAY);
    assert.equal(K.reminderDueFor("2026-09-01", TODAY), null);
  });
  it("secours sans LLM : aucun nom deviné, « stage chez X » typé stage avec sa citation", () => {
    const ex = K.fallbackExtraction("Recruteuse croisée au forum, stage chez Pictet en 2025.");
    assert.equal(ex.firstName, null);
    assert.deepEqual(ex.organizations.map((o) => [o.name, o.relation]), [["Pictet", "intern"]]);
    assert.ok(K.quoteFound("Recruteuse croisée au forum, stage chez Pictet en 2025.", ex.organizations[0].quote));
    const long = K.fallbackExtraction("Croisé hier au forum EPFL une recruteuse de Pictet, Julie Bernard. Tél 079 123 45 67, julie@pictet.ch");
    assert.equal(long.firstName, null);
    assert.equal(long.descriptor, "Croisé hier au forum EPFL une recruteuse de Pictet, Julie…");
    assert.equal(long.phone, "079 123 45 67");
    assert.equal(long.email, "julie@pictet.ch");
    assert.deepEqual(K.fallbackExtraction("Déjeuner avec Marc chez Pictet.").organizations.map((o) => [o.name, o.relation]), [["Pictet", null]]);
  });
});

describe("changements de poste — notifications LinkedIn", () => {
  it("reconnaît les formes FR et EN, sans rien deviner du reste", () => {
    assert.deepEqual(J.parseJobChangeNotice("Paul Martin a commencé un nouveau poste de Trader chez Goldman Sachs !"), {
      personName: "Paul Martin", role: "Trader", org: "Goldman Sachs", quote: "Paul Martin a commencé un nouveau poste de Trader chez Goldman Sachs",
    });
    assert.equal(J.parseJobChangeNotice("Félicitez Léa Dupont pour son nouveau poste chez Pictet.")?.org, "Pictet");
    assert.deepEqual(J.parseJobChangeNotice("Anna van der Berg started a new position as Quant Researcher at Jane Street"), {
      personName: "Anna van der Berg", role: "Quant Researcher", org: "Jane Street", quote: "Anna van der Berg started a new position as Quant Researcher at Jane Street",
    });
    assert.equal(J.parseJobChangeNotice("Congratulate Tom Lee for starting a new position at Optiver")?.role, null);
    assert.equal(J.parseJobChangeNotice("Marc Dubois vient de rejoindre UBS en tant que Analyste")?.role, "Analyste");
    assert.equal(J.parseJobChangeNotice("J'ai vu Paul au café, il cherche un poste."), null);
  });
  it("la citation d'une notification reconnue passe la vérification", () => {
    const t = "Paul Martin a commencé un nouveau poste de Trader chez Goldman Sachs";
    assert.ok(K.quoteFound(t, J.parseJobChangeNotice(t)!.quote));
  });
});

describe("téléphone", () => {
  it("garde tel quel un indicatif inconnu au lieu de le préfixer +41 (revue #3)", () => {
    assert.equal(P.normalizePhone("+972 50 123 4567").e164, "+972501234567");
    assert.equal(P.normalizePhone("+34 612 34 56 78").e164, "+34612345678");
    assert.equal(P.displayPhone("+972501234567"), "+972501234567");
    assert.equal(P.normalizePhone(P.displayPhone("+972501234567")).e164, "+972501234567");
    assert.equal(P.normalizePhone("079 123 45 67").e164, "+41791234567");
    assert.equal(P.displayPhone("+41791234567"), "+41 79 123 45 67");
    assert.equal(P.normalizePhone("+33 6 12 34 56 78").display, "+33 6 12 34 56 78");
  });
});

describe("bloc « Ton réseau ici » de la fiche d'offre", () => {
  it("met en cache par entreprise à la casse et aux espaces près", () => {
    assert.equal(O.offerNetworkCacheKey("  Société Générale "), O.offerNetworkCacheKey("société générale"));
    assert.notEqual(O.offerNetworkCacheKey("SG"), O.offerNetworkCacheKey("Société Générale"));
  });
  it("dit le dernier échange (glossaire), la dernière interaction d'abord", () => {
    assert.equal(O.lastContactLine({ lastInteractionAt: null, lastContactAt: null, lastInteractionTitle: null }), null);
    const line = O.lastContactLine({ lastInteractionAt: "2026-09-02", lastContactAt: "2026-07-18", lastInteractionTitle: "Relance LinkedIn" });
    assert.match(line!, /^Dernier échange 2 sept\.? · Relance LinkedIn$/);
    assert.match(O.lastContactLine({ lastInteractionAt: null, lastContactAt: "2026-07-18", lastInteractionTitle: null })!, /^Dernier échange 18 juil\.?$/);
  });
});
