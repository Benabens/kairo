/**
 * Capture — quand Gemini ne répond pas (13/10/2026) : la note part en file, l'écran garde
 * une fiche minimale que la personne peut déjà remplir, puis se complète sans rien lui
 * reprendre. Et, d'où que vienne la lecture, un champ n'est rempli que s'il est dans la note.
 *
 * Logique pure (`lib/reseau/capture.ts`, `capture-read.ts`), sans réseau ni base. La note
 * est fictive : mêmes tournures que celle de l'incident, aucun vrai nom. `npm test`.
 */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { describe, it } from "node:test";

// Le journal de la lecture (modèle, durée, panne — jamais la note) n'a pas à remplir la sortie des tests.
console.log = () => {};
console.error = () => {};

const K = await import("../reseau/capture");
const R = await import("../reseau/capture-read");
type Contact = import("../reseau/types").Contact;
type Organization = import("../reseau/types").Organization;
type CaptureDraft = import("../reseau/capture").CaptureDraft;

const TODAY = "2026-10-13";
const TODAY_LABEL = "mardi 13 octobre 2026";

/** Une note en vrac : nom en minuscules, organisation sans « chez », lien de famille, école, service rendu. */
const NOTE = "lina moreau, a nordlys, très pote de camille ma sœur, edhec, m'a referral pour un stage chez eux";

/** Ce qu'un modèle rend pour cette note — avec quatre choses que la note ne dit PAS. */
const ANSWER = {
  is_existing_contact: false,
  matched_slug: null,
  is_interaction: true,
  summary_clean: "Lina Moreau travaille chez Nordlys. Amie proche de Camille, ma sœur. Passée par l'EDHEC, elle m'a recommandé pour un stage.",
  first_name: "Lina",
  last_name: "Moreau",
  descriptor: null,
  title: null,
  phone: "+33 6 12 34 56 78",
  phone_country_hint: "FR",
  email: "lina.moreau@nordlys.example",
  met_context: "Amie de ma sœur Camille",
  birthday: null,
  city: "Paris",
  organizations: [
    { name: "Nordlys", kind: "entreprise", relation: "current", role: null, start: null, end: null, new_position: false, quote: "lina moreau, a nordlys" },
    { name: "EDHEC", kind: "école", relation: "past", role: null, start: null, end: null, new_position: false, quote: null },
    { name: "Nordlys Capital Partners", kind: "entreprise", relation: "current", role: null, start: null, end: null, new_position: false, quote: "lina moreau, a nordlys" },
  ],
  facts: [
    { kind: "family", content: "Très amie de Camille, ma sœur" },
    { kind: "info", content: "M'a recommandé pour un stage chez Nordlys" },
  ],
  events: [],
  suggested_tags: ["nordlys", "edhec"],
};

const contact = (over: Partial<Contact> = {}): Contact => ({
  id: "p1", slug: "paul-martin", firstName: "Paul", lastName: "Martin", descriptor: null, name: "Paul Martin",
  nameKnown: true, title: "Trader", location: null, tags: ["quant", "epfl"], phone: null, email: null, linkedinUrl: null,
  birthday: null, birthdayHasYear: false, metAt: null, metOn: null, metContext: null, summary: null,
  lastContactAt: null, followUpEveryMonths: null, createdAt: "2026-01-01T00:00:00Z", groupIds: [],
  affiliations: [{ linkId: "l1", orgId: "o-sg", orgName: "Société Générale", orgKind: "entreprise", relation: "current", role: null, startDate: null, endDate: null, isPrimary: true, evidence: null }],
  ...over,
});
const ORGS: Organization[] = [{ id: "o-sg", name: "Société Générale", kind: "entreprise" }];

const read = (answer: unknown, note = NOTE, contacts: Contact[] = [], orgs: Organization[] = ORGS) =>
  K.draftFromExtraction(K.groundExtraction(K.parseExtraction(answer, note), note, contacts, orgs), note, contacts, orgs, TODAY);

describe("capture — un champ n'est rempli que s'il est dans la note", () => {
  it("la note de l'incident (noms fictifs) : nom, organisation, école, lien de famille, service rendu", () => {
    const d = read(ANSWER);
    assert.deepEqual([d.mode, d.firstName, d.lastName, d.descriptor], ["new", "Lina", "Moreau", ""]);
    const orgs = d.changes.filter((c) => c.type === "add").map((c) => [c.name, c.kind, c.relation, c.evidence]);
    assert.deepEqual(orgs, [
      ["Nordlys", "entreprise", "current", "lina moreau, a nordlys"],
      // L'école est dans la note, mais aucune phrase ne dit le lien : à préciser, jamais deviné.
      ["EDHEC", "école", null, null],
    ]);
    assert.deepEqual(d.facts.map((f) => [f.kind, f.content]), [
      ["family", "Très amie de Camille, ma sœur"],
      ["info", "M'a recommandé pour un stage chez Nordlys"],
    ]);
    assert.equal(d.metContext, "Amie de ma sœur Camille");
  });

  it("ce que la note ne dit pas n'entre pas dans la fiche : e-mail, téléphone, ville, raison sociale développée", () => {
    const d = read(ANSWER);
    assert.deepEqual([d.email, d.phone, d.city], ["", "", ""]);
    assert.ok(!d.changes.some((c) => c.type === "add" && c.name === "Nordlys Capital Partners"));
  });

  it("ce que la note dit est gardé, à la casse, aux accents et à la mise en forme près", () => {
    const note = "Vu Chloé Lefèvre-Dupont à Genève, 079 123 45 67, chloe@exemple.ch — elle est à l'É.N.S.";
    const d = read(
      {
        first_name: "Chloe", last_name: "Lefevre Dupont", city: "GENÈVE", phone: "+41 79 123 45 67", phone_country_hint: "CH",
        email: "Chloe@Exemple.ch", organizations: [{ name: "ENS", kind: "école", relation: null, quote: null }],
      },
      note,
    );
    assert.deepEqual([d.firstName, d.lastName, d.city, d.email], ["Chloe", "Lefevre Dupont", "GENÈVE", "Chloe@Exemple.ch"]);
    assert.equal(d.phone, "+41 79 123 45 67");
    assert.deepEqual(d.changes.map((c) => c.type === "add" && c.name), ["ENS"]);
  });

  it("un prénom que la note ne donne pas : pas de nom, un descripteur tiré de la note", () => {
    const d = read({ first_name: "Sébastien", last_name: "Roche", organizations: [] }, "seb, trader croisé au ski");
    assert.deepEqual([d.firstName, d.lastName], ["", ""]);
    assert.equal(d.descriptor, "seb, trader croisé au ski");
  });

  it("une organisation déjà connue du compte peut être nommée comme elle l'est dans sa base", () => {
    const paul = contact();
    const note = "Paul Martin a quitté la SG fin septembre, il part chez Pictet.";
    const d = read(
      {
        is_existing_contact: true, matched_slug: "paul-martin", first_name: "Paul", last_name: "Martin",
        organizations: [
          { name: "Société Générale", kind: "entreprise", relation: "past", end: "2026-09", quote: "a quitté la SG fin septembre" },
          { name: "Pictet", kind: "entreprise", relation: "current", new_position: true, quote: "il part chez Pictet" },
        ],
      },
      note,
      [paul],
    );
    assert.equal(d.mode, "existing");
    assert.deepEqual(d.changes.map((c) => c.type), ["retype", "add"]);
  });

  it("un contact existant garde SON nom, même si la note l'écrit autrement", () => {
    const d = read({ is_existing_contact: true, matched_slug: "paul-martin", first_name: "Paulo", organizations: [] }, "revu paulo hier", [contact()]);
    assert.deepEqual([d.mode, d.firstName, d.lastName], ["existing", "Paul", "Martin"]);
  });

  it("un contact existant n'est reconnu que si la note le nomme : sinon la note irait sur la fiche d'un autre", () => {
    const answer = { is_existing_contact: true, matched_slug: "paul-martin", first_name: "Lina", last_name: "Moreau", organizations: [] };
    const d = read(answer, NOTE, [contact()]);
    assert.deepEqual([d.mode, d.personId, d.firstName, d.lastName], ["new", null, "Lina", "Moreau"]);
    // Un nom de famille seul, ou un diminutif, suffit à le reconnaître.
    assert.equal(read(answer, "croisé martin au forum", [contact()]).mode, "existing");
    assert.equal(read(answer, "pau m'a rappelé", [contact()]).mode, "existing");
  });

  it("un sigle reste le sigle écrit, sans être développé", () => {
    const note = "lina moreau, a nlc, edhec";
    const d = read(
      {
        first_name: "Lina", last_name: "Moreau",
        organizations: [
          { name: "NLC", kind: "entreprise", relation: "current", quote: "lina moreau, a nlc" },
          { name: "Nordlys Capital", kind: "entreprise", relation: "current", quote: "lina moreau, a nlc" },
        ],
      },
      note,
    );
    assert.deepEqual(d.changes.map((c) => c.type === "add" && [c.name, c.relation]), [["NLC", "current"]]);
  });

  it("poste, rôle, dates et anniversaire : seulement ceux que la note donne", () => {
    const note = "Lina Moreau, analyste quant chez Nordlys depuis 2024, stage chez Pictet. Son anniversaire : le 2 février.";
    const org = (over: Record<string, unknown>) => ({ kind: "entreprise", relation: "current", quote: "analyste quant chez Nordlys depuis 2024", ...over });
    const said = read(
      {
        first_name: "Lina", last_name: "Moreau", title: "Analyste quant", birthday: "--02-02",
        organizations: [org({ name: "Nordlys", role: "Quant analyste", start: "2024" })],
      },
      note,
    );
    assert.equal(said.title, "Analyste quant");
    assert.deepEqual(said.birthday, { iso: "2000-02-02", hasYear: false });
    assert.deepEqual(said.changes.map((c) => c.type === "add" && [c.role, c.start]), [["Quant analyste", "2024-01-01"]]);

    const invented = read(
      {
        first_name: "Lina", last_name: "Moreau", title: "Directrice des risques", birthday: "1998-06-14",
        organizations: [
          org({ name: "Nordlys", role: "Associée", start: "2021", end: "2023-05" }),
          { name: "Pictet", kind: "entreprise", relation: "intern", quote: "stage chez Pictet", start: "2022" },
        ],
      },
      note,
    );
    assert.equal(invented.title, "");
    assert.equal(invented.birthday, null);
    assert.deepEqual(invented.changes.map((c) => c.type === "add" && [c.name, c.role, c.start, c.end]), [
      ["Nordlys", null, null, null],
      ["Pictet", null, null, null],
    ]);
  });
});

describe("capture — la fiche se complète sans rien reprendre à la personne", () => {
  const minimal = (): CaptureDraft => K.draftFromExtraction(K.fallbackExtraction(NOTE), NOTE, [], ORGS, TODAY);
  const fromAi = (): CaptureDraft => read(ANSWER);

  it("personne n'a rien touché : la lecture de l'IA remplace la fiche minimale", () => {
    const base = minimal();
    assert.deepEqual(K.mergeDraft(base, base, fromAi()), fromAi());
  });

  it("ce que la personne a tapé reste, le reste se remplit", () => {
    const base = minimal();
    const edited: CaptureDraft = { ...base, firstName: "Lina", lastName: "MOREAU-DURAND", city: "Lyon", summary: "Mon résumé à moi." };
    const merged = K.mergeDraft(edited, base, fromAi());
    assert.deepEqual([merged.firstName, merged.lastName, merged.city, merged.summary], ["Lina", "MOREAU-DURAND", "Lyon", "Mon résumé à moi."]);
    assert.equal(merged.metContext, "Amie de ma sœur Camille");
    assert.equal(merged.descriptor, "", "le descripteur provisoire s'efface : la fiche a un nom");
    assert.deepEqual(merged.changes.map((c) => c.type === "add" && c.name), ["Nordlys", "EDHEC"]);
    assert.equal(merged.facts.length, 2);
  });

  it("un champ vidé par la personne reste vide", () => {
    const base = minimal();
    const merged = K.mergeDraft({ ...base, descriptor: "" }, base, { ...fromAi(), descriptor: "Amie de Camille" });
    assert.equal(merged.descriptor, "");
  });

  it("une liste que la personne a modifiée est gardée, et reçoit seulement ce qui lui manque", () => {
    const base: CaptureDraft = { ...minimal(), tags: ["edhec"], facts: [{ key: "fact-0", kind: "info", content: "Fan de ski", include: true }] };
    const edited: CaptureDraft = {
      ...base,
      tags: ["edhec", "amie"],
      facts: [{ key: "fact-0", kind: "joke", content: "Fan de ski de rando", include: false }],
    };
    const merged = K.mergeDraft(edited, base, fromAi());
    assert.deepEqual(merged.tags, ["edhec", "amie", "nordlys"]);
    assert.deepEqual(merged.facts.map((f) => [f.kind, f.content, f.include]), [
      ["joke", "Fan de ski de rando", false],
      ["family", "Très amie de Camille, ma sœur", true],
      ["info", "M'a recommandé pour un stage chez Nordlys", true],
    ]);
    assert.equal(new Set(merged.facts.map((f) => f.key)).size, merged.facts.length, "clés uniques");
  });

  it("un lien que la personne a réglé n'est ni écrasé ni doublé", () => {
    const base = K.draftFromExtraction(K.fallbackExtraction("Lina Moreau, stage chez Nordlys, edhec"), NOTE, [], ORGS, TODAY);
    const chosen = base.changes.map((c) => (c.type === "add" ? { ...c, relation: "past" as const } : c));
    const merged = K.mergeDraft({ ...base, changes: chosen }, base, fromAi());
    assert.deepEqual(merged.changes.map((c) => c.type === "add" && [c.name, c.relation]), [
      ["Nordlys", "past"],
      ["EDHEC", null],
    ]);
  });

  describe("l'IA reconnaît un contact existant", () => {
    const note = "revu paul martin hier, il part chez Pictet";
    const base = K.draftFromExtraction(K.fallbackExtraction(note), note, [], ORGS, TODAY);
    const ai = read(
      {
        is_existing_contact: true, matched_slug: "paul-martin", first_name: "Paul",
        organizations: [{ name: "Pictet", kind: "entreprise", relation: "current", new_position: true, quote: "il part chez Pictet" }],
      },
      note,
      [contact()],
    );

    it("rien de ce qu'elle a tapé n'y perdrait : la fiche bascule sur lui", () => {
      const edited = { ...base, city: "Lyon" };
      assert.equal(K.switchWouldDropTyping(edited, base, ai), false);
      const merged = K.mergeDraft(edited, base, ai);
      assert.deepEqual([merged.mode, merged.personId, merged.personName, merged.city], ["existing", "p1", "Paul Martin", "Lyon"]);
      assert.deepEqual(merged.changes.map((c) => c.type), ["add", "end"]);
    });

    it("elle a tapé un nom ou réglé un lien : la fiche reste la sienne, et se complète quand même", () => {
      const edited = { ...base, firstName: "Paul", lastName: "MARTIN-DUVAL", city: "Lyon" };
      assert.equal(K.switchWouldDropTyping(edited, base, ai), true);
      const merged = K.mergeDraft(edited, base, ai);
      assert.deepEqual([merged.mode, merged.personId, merged.firstName, merged.lastName, merged.city], ["new", null, "Paul", "MARTIN-DUVAL", "Lyon"]);
      assert.deepEqual(merged.changes, base.changes, "ses liens : ceux d'un contact existant ne s'y transposent pas");
      assert.equal(merged.summary, ai.summary);
    });

    it("elle choisit de compléter la fiche existante : alors seulement la fiche bascule", () => {
      const edited = { ...base, firstName: "Paul", lastName: "MARTIN-DUVAL", city: "Lyon" };
      const merged = K.mergeDraft(edited, base, ai, { switchContact: true });
      assert.deepEqual([merged.mode, merged.personId, merged.personName, merged.city], ["existing", "p1", "Paul Martin", "Lyon"]);
      assert.deepEqual(merged.changes, ai.changes);
    });
  });
});

describe("capture — le prompt, écrit une fois", () => {
  const paul = contact();
  it("le contexte d'une lecture : date, contacts connus, tags — c'est tout ce qui part en file avec la note", () => {
    assert.deepEqual(K.promptContext([paul], TODAY_LABEL, TODAY), {
      today_iso: TODAY,
      today_label: TODAY_LABEL,
      roster: "- Paul Martin — Trader — Société Générale (actuel) (slug: paul-martin)",
      tags: "epfl, quant",
    });
  });

  it("Gemini et le worker lisent le MÊME prompt (fichier témoin partagé avec scraper/tests)", () => {
    // Règle du prompt changée : `KAIRO_UPDATE_GOLDEN=1 npm test` réécrit le témoin, puis
    // scraper/tests/test_capture_extract.py dit ce qu'il reste à reporter côté worker.
    const file = new URL("../../../../scraper/tests/fixtures/capture/prompt.json", import.meta.url);
    const golden = JSON.parse(readFileSync(file, "utf8")) as { context: ReturnType<typeof K.promptContext>; system: string };
    if (process.env.KAIRO_UPDATE_GOLDEN === "1") {
      writeFileSync(file, `${JSON.stringify({ context: golden.context, system: K.systemPrompt(golden.context) }, null, 1)}\n`);
      return;
    }
    assert.equal(K.systemPrompt(golden.context), golden.system);
  });

  it("le prompt demande le nom écrit dans la note, sans développer un sigle", () => {
    assert.match(K.systemPrompt(K.promptContext([], TODAY_LABEL, TODAY)), /le nom écrit dans la note.*ne développe pas un sigle/);
  });
});

describe("capture — Gemini d'abord, la file ensuite", () => {
  const network = { contacts: [contact()], organizations: ORGS };
  const base = { note: NOTE, ...network, todayIso: TODAY, todayLabel: TODAY_LABEL };
  const gemini = (answer: unknown) => async () => ({ text: JSON.stringify(answer), model: "gemini-test" });
  const down = async () => {
    throw new Error("LLM indisponible après 12 appel(s) (gemini-3.1-flash-lite : HTTP 503)");
  };
  const queue = (id: string | Error = "job-1") => {
    const sent: unknown[] = [];
    return {
      sent,
      enqueue: async (note: string, context: unknown) => {
        sent.push({ note, context });
        if (id instanceof Error) throw id;
        return id;
      },
    };
  };

  it("Gemini répond : la fiche est lue tout de suite, rien ne part en file", async () => {
    const q = queue();
    const out = await R.readCapture({ ...base, gemini: gemini(ANSWER), enqueue: q.enqueue });
    assert.deepEqual([out.source, out.pending, out.warning], ["llm", null, null]);
    assert.equal(out.draft.firstName, "Lina");
    assert.equal(out.draft.email, "", "même règle pour Gemini : rien qui ne soit dans la note");
    assert.equal(q.sent.length, 0);
  });

  it("Gemini ne répond pas : fiche minimale tout de suite, la note part en file avec le contexte du prompt", async () => {
    const q = queue("job-42");
    const out = await R.readCapture({ ...base, gemini: down, enqueue: q.enqueue });
    assert.deepEqual([out.source, out.pending, out.warning], ["fallback", { id: "job-42" }, null]);
    assert.equal(out.draft.descriptor, K.fallbackExtraction(NOTE).descriptor);
    assert.deepEqual(q.sent, [{ note: NOTE, context: K.promptContext(network.contacts, TODAY_LABEL, TODAY) }]);
  });

  it("compte sans Gemini : la note part en file sans attendre", async () => {
    const q = queue();
    const out = await R.readCapture({ ...base, gemini: null, enqueue: q.enqueue });
    assert.deepEqual([out.source, out.pending], ["fallback", { id: "job-1" }]);
  });

  it("ni Gemini ni file : fiche minimale, et c'est dit sans rien promettre", async () => {
    for (const enqueue of [null, queue(new Error("54000 trop de notes en file")).enqueue]) {
      const out = await R.readCapture({ ...base, gemini: down, enqueue });
      assert.deepEqual([out.source, out.pending], ["fallback", null]);
      assert.equal(out.warning, R.CAPTURE_COPY.manual);
    }
  });

  it("une notification LinkedIn reste lue sans IA ni file", async () => {
    const q = queue();
    const out = await R.readCapture({ ...base, note: "Paul Martin a commencé un nouveau poste chez Pictet", gemini: down, enqueue: q.enqueue });
    assert.equal(out.source, "notice");
    assert.equal(q.sent.length, 0);
  });
});

describe("capture — ce que l'écran apprend de la file", () => {
  const network = { contacts: [contact()], organizations: ORGS };
  const job = (over: Record<string, unknown>) => ({ status: "queued", payload: { note: NOTE, today_iso: TODAY }, result: null, ...over });

  it("le job attend ou tourne : encore un peu", () => {
    for (const status of ["queued", "waiting", "running"]) {
      assert.deepEqual(R.captureJobView(job({ status }), network), { state: "pending" });
    }
  });

  it("le job est fini : la fiche lue, passée par les mêmes garde-fous que Gemini", () => {
    const view = R.captureJobView(job({ status: "done", result: { extraction: ANSWER, model: "claude-haiku-5-5" } }), network);
    assert.equal(view.state, "done");
    assert.ok(view.state === "done");
    assert.deepEqual([view.draft.firstName, view.draft.lastName, view.draft.email, view.draft.city], ["Lina", "Moreau", "", ""]);
    assert.equal(view.draft.note, NOTE);
  });

  it("le job a échoué : la raison que la personne peut comprendre, jamais le détail technique", () => {
    const failed = (reason: string | null) =>
      R.captureJobView(job({ status: "failed", result: reason ? { reason } : null, last_error: "exit 1 : Traceback…" }), network);
    // Une panne passagère se relance ; un quota, un plafond ou une IA coupée, non.
    assert.deepEqual(failed(null), { state: "failed", message: R.CAPTURE_COPY.failed, retry: true });
    assert.deepEqual(failed("error"), { state: "failed", message: R.CAPTURE_COPY.failed, retry: true });
    assert.deepEqual(failed("quota"), { state: "failed", message: R.CAPTURE_COPY.quota, retry: false });
    // Le worker dit quand le quota du compte se renouvelle : l'écran le répète, à l'heure de Paris.
    const until = R.captureJobView(job({ status: "failed", result: { reason: "quota", retry_at: "2026-11-01T00:00:00+00:00" } }), network);
    assert.deepEqual(until, {
      state: "failed",
      message: "Tu as atteint ta limite de lectures par l'IA. Complète la fiche à la main : elles reviennent le 1er novembre.",
      retry: false,
    });
    assert.deepEqual(failed("cap"), { state: "failed", message: R.CAPTURE_COPY.manual, retry: false });
    assert.deepEqual(failed("closed"), { state: "failed", message: R.CAPTURE_COPY.manual, retry: false });
    // Sans abonnement (plus de plan gratuit) : réservé aux abonnés, rien à relancer.
    assert.deepEqual(failed("subscription"), { state: "failed", message: R.CAPTURE_COPY.subscription, retry: false });
    assert.match(R.CAPTURE_COPY.subscription, /abonnés/);
  });

  it("job introuvable, vidé ou sans extraction lisible : échec dit, rien d'inventé", () => {
    const failed = { state: "failed", message: R.CAPTURE_COPY.failed, retry: true };
    assert.deepEqual(R.captureJobView(null, network), failed);
    assert.deepEqual(R.captureJobView(job({ status: "done", payload: {}, result: null }), network), failed);
    assert.deepEqual(R.captureJobView(job({ status: "done", result: { extraction: "pas un objet" } }), network), failed);
  });
});
