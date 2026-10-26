/** La file « À envoyer » (chantier 3) : la Wishlist que le copilote sait remplir, dans l'ordre
 * où elle se traite le plus vite. Module pur ; l'ouverture elle-même est dans copilot-client. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const Q = await import("../send-queue");
const { MAX_BATCH } = await import("../copilot");
const { NO_APPLY } = await import("../types");

type Card = Parameters<typeof Q.sendQueue>[0][number];
let n = 0;
function card(over: { url?: string; source?: string; score?: number | null; deadline?: string | null; status?: string; applyStatus?: string | null; title?: string; company?: string } = {}): Card {
  n += 1;
  const id = `opp-${n}`;
  return {
    id,
    title: over.title ?? `Poste ${n}`,
    company: over.company ?? `Société ${n}`,
    url: over.url ?? "https://job-boards.greenhouse.io/acme/jobs/1",
    source: over.source ?? "ats:greenhouse:acme",
    score: over.score === undefined ? 80 : over.score,
    deadline: over.deadline ?? null,
    application: { id: `app-${n}`, opportunityId: id, status: over.status ?? "saved", appliedAt: null, lastContactAt: null, nextAction: null, nextActionDate: null, notes: null, ...NO_APPLY, applyStatus: over.applyStatus ?? null },
  } as unknown as Card;
}
const LEVER = "https://jobs.lever.co/palantir/0a1b2c3d-1111-4222-8333-444455556666";
type Facts = NonNullable<Parameters<typeof Q.sendQueue>[2]>;
const queue = (cards: Card[], facts: Facts = {}) => Q.sendQueue(cards, {}, facts);
const MLP = (id: string) => `https://campusjobs.mlp.com/careers/job/${id}`;
const MLP_SOURCE = "ats:eightfold:campusjobs.mlp.com";

describe("file « À envoyer » : qui en fait partie", () => {
  it("la Wishlist que le copilote sait ouvrir, et rien d'autre", () => {
    const wish = card();
    const lever = card({ url: LEVER, source: "linkedin" });
    const sent = card({ status: "applied" });
    const noLink = card({ url: "", source: "manual" });
    const http = card({ url: "http://careers.example.org/apply/1", source: "manual" });
    assert.deepEqual(queue([wish, lever, sent, noLink, http]).map((r) => r.id), [wish.id, lever.id]);
  });

  it("une offre non suivie n'y est pas : la file part de la Wishlist, pas du catalogue", () => {
    const loose = { ...card(), application: null } as unknown as Card;
    assert.deepEqual(queue([loose]), []);
  });

  it("un dossier en cours d'envoi ou envoyé par le cloud n'y revient pas", () => {
    assert.deepEqual(queue([card({ applyStatus: "submitting" }), card({ applyStatus: "submitted" })]), []);
  });
});

describe("file « À envoyer » : ce que chaque ligne dit", () => {
  it("la plateforme que le copilote remplit en entier, celle qu'il ne connaît pas, et l'agrégateur", () => {
    const cards = [
      card(),
      card({ url: LEVER, source: "linkedin" }),
      card({ url: "https://careers.example.org/apply/42", source: "custom:example" }),
      card({ url: "https://www.linkedin.com/jobs/view/123", source: "linkedin" }),
    ];
    // Par offre, pas par rang : l'ordre a son propre essai.
    const rows = queue(cards);
    const [gh, lever, home, linkedin] = cards.map((c) => rows.find((r) => r.id === c.id)!);
    assert.deepEqual([gh.coverage, gh.platform], ["full", "Greenhouse"]);
    assert.deepEqual([lever.coverage, lever.platform], ["full", "Lever"]);
    // Site d'employeur inconnu : le copilote n'y remplit que l'essentiel, après son oui.
    assert.deepEqual([home.coverage, home.platform], ["basics", "Site de l'employeur"]);
    // LinkedIn : rien n'y est rempli, elle passe d'abord par le site de l'employeur.
    assert.deepEqual([linkedin.coverage, linkedin.platform], ["detour", "LinkedIn"]);
    assert.equal(queue([card({ url: "https://fr.indeed.com/viewjob?jk=abc", source: "indeed" })])[0].platform, "Indeed");
    // Ce que la ligne en dit, sans rien promettre de plus que ce que le copilote y fait.
    assert.equal(Q.queueRowNote(home), "Site de l'employeur · l'essentiel seulement");
    assert.equal(Q.queueRowNote(linkedin), "LinkedIn · passe par le site de l'employeur");
  });

  it("une plateforme reconnue que le copilote ne remplit pas encore en entier est nommée, sans rien promettre", () => {
    const [ashby] = queue([card({ url: "https://jobs.ashbyhq.com/acme/1b2c", source: "ats:ashby:acme" })]);
    assert.deepEqual([ashby.coverage, ashby.platform], ["basics", "Ashby"]);
  });

  it("le dossier déjà préparé se voit : prêt, à compléter, ou pas encore préparé", () => {
    const cards = [card({ applyStatus: "approved" }), card({ applyStatus: "ready" }), card({ applyStatus: "drafted" }), card({ applyStatus: "needs_human" }), card()];
    const rows = queue(cards);
    assert.deepEqual(cards.map((c) => rows.find((r) => r.id === c.id)!.dossier), ["ready", "ready", "draft", "draft", "none"]);
    assert.deepEqual(cards.map((c) => Q.queueRowNote(rows.find((r) => r.id === c.id)!)), ["Greenhouse · dossier prêt", "Greenhouse · dossier prêt", "Greenhouse · dossier à compléter", "Greenhouse · dossier à compléter", "Greenhouse"]);
  });
});

describe("file « À envoyer » : l'ordre (décision de Ben du 13/10 : la note, puis l'échéance)", () => {
  it("la meilleure note d'abord, quelle que soit la plateforme ; l'agrégateur en dernier, le copilote n'y remplit rien", () => {
    const linkedin = card({ url: "https://www.linkedin.com/jobs/view/1", source: "linkedin", score: 99 });
    const home = card({ url: "https://careers.example.org/apply/42", source: "custom:x", score: 95 });
    const fresh = card({ score: 90 });
    const ready = card({ score: 60, applyStatus: "approved" });
    assert.deepEqual(queue([linkedin, ready, fresh, home]).map((r) => r.id), [home.id, fresh.id, ready.id, linkedin.id]);
  });

  it("à note égale, l'échéance la plus proche passe devant ; sans note : après les notées", () => {
    const late = card({ deadline: "2026-12-01", score: 80 });
    const soon = card({ deadline: "2026-10-20", score: 80 });
    const open = card({ score: 80 });
    const best = card({ score: 90, deadline: "2027-01-15" });
    const unscored = card({ score: null, deadline: "2026-10-14" });
    assert.deepEqual(queue([unscored, open, late, best, soon]).map((r) => r.id), [best.id, soon.id, late.id, open.id, unscored.id]);
  });

  it("à note et échéance égales, ce qui va le plus vite : plateforme remplie en entier, puis dossier prêt", () => {
    const home = card({ url: "https://careers.example.org/apply/42", source: "custom:x" });
    const fresh = card();
    const ready = card({ applyStatus: "approved" });
    assert.deepEqual(queue([home, fresh, ready]).map((r) => r.id), [ready.id, fresh.id, home.id]);
  });

  it("le test réel du 13/10 : un stage qui exige un niveau au-dessus du profil passe derrière tout le reste, et sa ligne le dit", () => {
    // Trois stages « PhD » sur Greenhouse devançaient quatre offres Millennium (site d'employeur).
    const phd = card({ title: "PhD Machine Learning Internship", score: 3 });
    const phdUnranked = card({ title: "PhD Data Science Internship", score: 91 });
    const mlp = card({ url: MLP("755957778850"), source: MLP_SOURCE, score: null });
    const linkedin = card({ url: "https://www.linkedin.com/jobs/view/1", source: "linkedin", score: 70 });
    const facts: Facts = { [phd.id]: { rankFlags: ["geo:visa", "niveau:trop-haut"] }, [phdUnranked.id]: { rankFlags: ["niveau:trop-haut"] }, [mlp.id]: { rankFlags: [] } };
    const rows = queue([phd, phdUnranked, linkedin, mlp], facts);
    // Même pas encore notée, l'offre faisable passe devant ; la note de l'IA ne rattrape pas un niveau trop haut.
    assert.deepEqual(rows.map((r) => r.id), [mlp.id, linkedin.id, phdUnranked.id, phd.id]);
    assert.deepEqual(rows.map((r) => r.overLevel), [false, false, true, true]);
    assert.equal(Q.queueRowNote(rows[3]), "Greenhouse · niveau demandé au-dessus du tien");
    // Un niveau seulement « à vérifier » ne rétrograde rien : il n'y a pas de preuve dans l'annonce.
    assert.equal(queue([card()], { "opp-x": { rankFlags: ["niveau:à-vérifier"] } })[0].overLevel, false);
  });
});

describe("file « À envoyer » : connexion demandée par le site (test réel Millennium, 13/10)", () => {
  it("Millennium est reconnu par sa SOURCE (Eightfold sur le domaine de l'employeur), et la ligne dit qu'il faut se connecter d'abord", () => {
    const [row] = queue([card({ url: MLP("755957778850"), source: MLP_SOURCE })]);
    assert.deepEqual([row.coverage, row.platform, row.login], ["basics", "Eightfold", true]);
    assert.equal(Q.queueRowNote(row), "Eightfold · connexion requise, puis 1 clic de toi · l'essentiel seulement");
  });

  it("Workday et Oracle : connexion requise ; Greenhouse, Lever, un site inconnu : rien à dire", () => {
    const workday = queue([card({ url: "https://nvidia.wd5.myworkdayjobs.com/en-US/x/job/y/Intern_JR1", source: "ats:workday:nvidia" })])[0];
    // Test du 17/10 (point 31) : Workday n'est pas rempli du tout — la ligne le dit avant de partir.
    assert.equal(workday.coverage, "none");
    assert.equal(Q.queueRowNote(workday), "Workday · connexion requise · pas encore pris en charge, à remplir toi-même");
    assert.equal(queue([card({ url: "https://jpmc.fa.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1001/job/1", source: "ats:oracle:jpmc" })])[0].login, true);
    assert.deepEqual(queue([card(), card({ url: LEVER, source: "linkedin" }), card({ url: "https://careers.example.org/a", source: "custom:x" })]).map((r) => r.login), [false, false, false]);
  });
});

describe("file « À envoyer » : une offre d'agrégateur dont le formulaire officiel est connu (série du 13/10, point 14)", () => {
  it("elle n'est plus un détour : la ligne dit la plateforme officielle, et l'IA y sert comme ailleurs", () => {
    const pinterest = card({ url: "https://www.linkedin.com/jobs/view/1", source: "linkedin", score: 80 });
    const sig = card({ url: "https://www.linkedin.com/jobs/view/2", source: "linkedin", score: 70 });
    const unknown = card({ url: "https://www.linkedin.com/jobs/view/3", source: "linkedin", score: 90 });
    const rows = queue([unknown, sig, pinterest], {
      [pinterest.id]: { official: { url: "https://job-boards.greenhouse.io/pinterest/jobs/7001", source: "ats:greenhouse:pinterest" } },
      [sig.id]: { official: { url: "https://careers.sig.com/job/123/Quant-Intern", source: null } },
    });
    const of = (c: Card) => rows.find((r) => r.id === c.id)!;
    assert.deepEqual([of(pinterest).coverage, of(pinterest).platform], ["full", "Greenhouse"]);
    assert.deepEqual([of(sig).coverage, of(sig).platform], ["basics", "Site de l'employeur"]);
    assert.deepEqual([of(unknown).coverage, of(unknown).platform], ["detour", "LinkedIn"]);
    // Sans formulaire officiel connu, elle reste derrière, quelle que soit sa note.
    assert.deepEqual(rows.map((r) => r.id), [pinterest.id, sig.id, unknown.id]);
  });
});

describe("file « À envoyer » : le plafond de candidatures d'un employeur (« maximum of 2 applications »)", () => {
  const QUOTE = "you may submit a maximum of 2 applications";
  const mlp = (id: string, over: Parameters<typeof card>[0] = {}) => card({ url: MLP(id), source: MLP_SOURCE, company: "Millennium", ...over });

  it("au-delà de N, les candidatures restent hors du lot : les mieux classées partent, les autres attendent, et chaque ligne le dit", () => {
    const [paris, zug, dublin, ai] = [mlp("1", { score: 86 }), mlp("2", { score: 80, deadline: "2026-11-01" }), mlp("3", { score: 80 }), mlp("4", { score: 70 })];
    const other = card({ score: 10 });
    // L'annonce de Paris porte la phrase ; le plafond vaut pour l'employeur, donc pour ses quatre offres.
    const rows = queue([ai, dublin, other, zug, paris], { [paris.id]: { applyLimit: { max: 2, quote: QUOTE } } });
    assert.deepEqual(rows.map((r) => r.id), [paris.id, zug.id, other.id, dublin.id, ai.id]);
    assert.deepEqual(rows.map((r) => r.limit?.over ?? null), [false, false, null, true, true]);
    // Une ligne qui part ne répète pas le plafond : il est dit une fois, au-dessus de la file.
    assert.equal(Q.queueRowNote(rows[0]), "Eightfold · connexion requise, puis 1 clic de toi · l'essentiel seulement");
    assert.equal(Q.queueRowNote(rows[4]), "Hors file · Millennium accepte 2 candidatures au plus");
    const plan = Q.queuePlan(rows);
    assert.deepEqual(plan.now, [paris, zug, other].map((c) => c.application!.id));
    assert.deepEqual([plan.later, plan.held], [0, 2]);
    assert.equal(Q.limitLine(rows), "Millennium accepte 2 candidatures au plus (son annonce : « you may submit a maximum of 2 applications ») : les 2 mieux classées partent, les 2 autres attendent. Pour en choisir d'autres, ouvre leur fiche ou retire-les de ta Wishlist.");
  });

  it("les candidatures déjà envoyées chez cet employeur comptent : il n'en reste que N moins celles-là", () => {
    const sent = mlp("9", { status: "applied", applyStatus: "submitted" });
    const [a, b] = [mlp("1", { score: 90 }), mlp("2", { score: 50 })];
    const rows = queue([sent, b, a], { [a.id]: { applyLimit: { max: 2, quote: QUOTE } } });
    assert.deepEqual(rows.map((r) => [r.id, r.limit?.sent, r.limit?.over]), [[a.id, 1, false], [b.id, 1, true]]);
    assert.match(Q.limitLine(rows)!, /^Millennium accepte 2 candidatures au plus .* et tu en as déjà envoyé 1 : la mieux classée part, l'autre attend\./);
  });

  it("comptées sur TOUTES les offres suivies du compte, pas seulement celles de l'écran : une candidature refusée, archivée ou d'un autre espace a compté (comme le serveur)", () => {
    const refused = mlp("8", { status: "rejected" });
    const sent = mlp("9", { status: "applied", applyStatus: "submitted" });
    const [a, b] = [mlp("1", { score: 90 }), mlp("2", { score: 50 })];
    // L'écran ne montre que les deux cartes à envoyer ; le plafond est lu dans une annonce hors de l'écran.
    const rows = Q.sendQueue([a, b], {}, { [sent.id]: { applyLimit: { max: 2, quote: QUOTE } } }, [a, b, sent, refused]);
    assert.deepEqual(rows.map((r) => [r.id, r.limit?.sent, r.limit?.over]), [[a.id, 2, true], [b.id, 2, true]]);
    assert.equal(Q.queueSummary(rows), "Rien à enchaîner : 2 candidatures attendent derrière le plafond de leur employeur.");
  });

  it("le même employeur écrit autrement (casse, espaces) est le même ; un autre employeur n'est pas concerné", () => {
    const [a, b, c] = [mlp("1", { score: 90 }), mlp("2", { score: 80, company: " millennium " }), mlp("3", { score: 70, company: "Millennium Management" })];
    const rows = queue([a, b, c], { [a.id]: { applyLimit: { max: 1, quote: "a maximum of 1 application" } } });
    assert.deepEqual(rows.map((r) => [r.id, r.limit?.over ?? null]), [[a.id, false], [c.id, null], [b.id, true]]);
  });

  it("le résumé ne compte que ce qui part ; tout retenu : il le dit au lieu de promettre une file", () => {
    const [a, b] = [mlp("1", { score: 90 }), mlp("2", { score: 80 })];
    const cap = { applyLimit: { max: 1, quote: "a maximum of 1 application" } };
    assert.equal(Q.queueSummary(queue([a, b], { [a.id]: cap })), "1 candidature prête à enchaîner. Le copilote y remplit l'essentiel, le reste est à toi.");
    const sent = mlp("9", { status: "applied", applyStatus: "submitted" });
    assert.equal(Q.queueSummary(queue([sent, a, b], { [a.id]: cap })), "Rien à enchaîner : 2 candidatures attendent derrière le plafond de leur employeur.");
  });

  it("sans plafond lu dans une annonce : rien n'est retenu, rien n'est dit", () => {
    const rows = queue([mlp("1"), mlp("2"), mlp("3")]);
    assert.deepEqual(rows.map((r) => r.limit), [undefined, undefined, undefined]);
    assert.equal(Q.limitLine(rows), null);
    assert.equal(Q.queuePlan(rows).held, 0);
  });

  it("qui aura l'IA : seules les candidatures qui partent comptent, pas celles que le plafond retient", () => {
    const [a, b, c] = [card({ score: 90, company: "Acme" }), card({ score: 80, company: "Acme" }), card({ score: 70, company: "Acme" })];
    const rows = queue([a, b, c], { [a.id]: { applyLimit: { max: 1, quote: "a maximum of 1 application" } } });
    const plan = Q.aiPlan(rows, { unlimited: false, limit: 3, aided: [] });
    assert.deepEqual(plan.rows.map((r) => r.id), [a.id]);
    assert.equal(plan.withAi, 1);
  });
});

describe("file « À envoyer » : ce qui part d'un coup", () => {
  it("un lot compte au plus MAX_BATCH candidatures : la file dit ce qui part maintenant et ce qui attend", () => {
    const rows = queue(Array.from({ length: MAX_BATCH + 4 }, () => card()));
    const plan = Q.queuePlan(rows);
    assert.equal(plan.now.length, MAX_BATCH);
    assert.equal(plan.later, 4);
    assert.deepEqual(plan.now, rows.slice(0, MAX_BATCH).map((r) => r.applicationId));
  });

  it("ses mots : combien, et combien sur une plateforme remplie en entier", () => {
    const rows = queue([card(), card({ url: LEVER, source: "x" }), card({ url: "https://careers.example.org/a", source: "x" })]);
    assert.equal(Q.queueSummary(rows), "3 candidatures prêtes à enchaîner, dont 2 sur une plateforme que le copilote remplit en entier.");
    assert.equal(Q.queueSummary(rows.slice(0, 1)), "1 candidature prête à enchaîner, sur une plateforme que le copilote remplit en entier.");
    assert.equal(Q.queueSummary(rows.slice(2)), "1 candidature prête à enchaîner. Le copilote y remplit l'essentiel, le reste est à toi.");
    assert.equal(Q.queueSummary([]), "Aucune candidature à enchaîner : ajoute des offres à ta Wishlist.");
  });
});

describe("file « À envoyer » : qui aura l'IA ce mois-ci (décision de Ben du 12/10 : hors quota = règles seules, jamais de refus)", () => {
  const HOME = "https://careers.example.org/apply/7";
  const plan = (cards: Card[], quota: Parameters<typeof Q.aiPlan>[1]) => Q.aiPlan(queue(cards), quota);

  it("le quota du plan sert les premières de la file ; les suivantes sont remplies par les règles seules", () => {
    const cards = [card({ score: 90 }), card({ score: 80 }), card({ score: 70 }), card({ score: 60 })];
    const p = plan(cards, { unlimited: false, limit: 3, aided: ["une-autre-candidature"] });
    // 3 par mois, 1 déjà utilisée ailleurs : il en reste 2, pour les deux premières de la file.
    assert.deepEqual(p.rows.map((r) => r.ai), ["ai", "ai", "rules", "rules"]);
    assert.deepEqual({ left: p.left, withAi: p.withAi, rulesOnly: p.rulesOnly }, { left: 2, withAi: 2, rulesOnly: 2 });
  });

  it("une candidature déjà aidée ce mois-ci garde l'IA sans rien consommer, où qu'elle soit dans la file", () => {
    const cards = [card({ score: 90 }), card({ score: 80 }), card({ score: 70 })];
    const rows = queue(cards);
    const p = Q.aiPlan(rows, { unlimited: false, limit: 1, aided: [rows[2].applicationId] });
    // Le quota (1) est déjà pris par la troisième : elle garde l'IA, les deux autres non.
    assert.deepEqual(p.rows.map((r) => r.ai), ["rules", "rules", "ai"]);
    assert.equal(p.left, 0);
  });

  it("un formulaire que le copilote ne connaît pas n'appelle jamais l'IA : il ne consomme rien et ne promet rien", () => {
    const cards = [card({ url: HOME, source: "custom:x", score: 99 }), card({ url: "https://www.linkedin.com/jobs/view/9", source: "linkedin" }), card({ score: 50 })];
    const p = plan(cards, { unlimited: false, limit: 1, aided: [] });
    const byId = new Map(p.rows.map((r) => [r.id, r.ai]));
    assert.deepEqual(cards.map((c) => byId.get(c.id)), ["none", "none", "ai"]);
    assert.deepEqual({ withAi: p.withAi, rulesOnly: p.rulesOnly }, { withAi: 1, rulesOnly: 0 });
  });

  it("seul le lot qui part compte : la seizième n'entame pas le quota de ce tour", () => {
    const rows = queue(Array.from({ length: MAX_BATCH + 2 }, () => card()));
    const p = Q.aiPlan(rows, { unlimited: false, limit: 30, aided: [] });
    assert.equal(p.rows.length, MAX_BATCH);
    assert.equal(p.withAi, MAX_BATCH);
  });

  it("compte sans quota (abonnement du propriétaire) : l'IA partout où le copilote remplit en entier", () => {
    const p = plan([card(), card(), card({ url: HOME, source: "custom:x" })], { unlimited: true, limit: 0, aided: [] });
    assert.deepEqual(p.rows.map((r) => r.ai).sort(), ["ai", "ai", "none"]);
    assert.equal(p.left, null);
  });

  it("quota inconnu (panne, lecture impossible) : la file ne dit rien de l'IA plutôt que de se tromper", () => {
    const p = plan([card(), card()], null);
    assert.deepEqual(p.rows.map((r) => r.ai), ["unknown", "unknown"]);
    assert.equal(Q.aiLine(p, 3), null);
  });

  it("ses mots, avant de partir : combien auront l'IA, lesquelles, et que rien n'est refusé", () => {
    const four = [card(), card(), card(), card()];
    assert.equal(
      Q.aiLine(plan(four, { unlimited: false, limit: 3, aided: ["x"] }), 3),
      "L'IA aide encore 2 candidatures ce mois-ci (3 par mois avec ton abonnement) : les 2 premières de la file. Les 2 suivantes seront remplies par les règles seules, sans IA — remplies quand même, jamais refusées.",
    );
    assert.equal(
      Q.aiLine(plan(four, { unlimited: false, limit: 3, aided: ["x", "y", "z"] }), 3),
      "Tu as utilisé tes 3 candidatures aidées par l'IA ce mois-ci : ces 4 candidatures seront remplies par les règles seules, sans IA — remplies quand même, jamais refusées.",
    );
    assert.equal(
      Q.aiLine(plan(four.slice(0, 1), { unlimited: false, limit: 3, aided: ["x", "y"] }), 3),
      "L'IA aide encore 1 candidature ce mois-ci (3 par mois avec ton abonnement) : celle-ci.",
    );
    // Assez de quota pour tout le lot : une phrase courte, rien à craindre.
    assert.equal(Q.aiLine(plan(four, { unlimited: false, limit: 30, aided: [] }), 30), "L'IA aide ces 4 candidatures (il t'en reste 30 ce mois-ci).");
    // Sans quota : rien à dire.
    assert.equal(Q.aiLine(plan(four, { unlimited: true, limit: 0, aided: [] }), 0), null);
  });

  it("la ligne d'une candidature hors quota le dit, sans changer ce que disent les autres", () => {
    const p = plan([card({ score: 80 }), card({ score: 90, applyStatus: "approved" })], { unlimited: false, limit: 1, aided: [] });
    // La mieux notée passe devant ; elle prend la seule unité.
    assert.deepEqual(p.rows.map((r) => Q.queueRowNote(r)), ["Greenhouse · dossier prêt", "Greenhouse · règles seules, sans IA"]);
  });
});

const H = await import("../company-history");

describe("file « À envoyer » : l'historique par entreprise (20/10)", () => {
  const TODAY = "2026-10-20";
  /** L'historique tel que le store le calcule, à partir des cartes et de leurs étapes. */
  function historyOf(cards: Card[], events: Record<string, { step: string; day: string }[]>, rules: Record<string, { wait: string | null; quote: string }> = {}) {
    const ev = Object.fromEntries(
      Object.entries(events).map(([appId, list]) => [appId, list.map((e, i) => ({ id: `${appId}-${i}`, applicationId: appId, step: e.step, occurredAt: `${e.day}T10:00:00Z`, dueAt: null, note: null, link: null, source: "manual" as const, createdAt: `${e.day}T10:00:00Z` }))]),
    );
    const entries = cards.map((c) => ({ opportunityId: c.id, company: c.company, title: c.title, application: c.application!, events: ev[c.application!.id] ?? [] }));
    return { events: ev, history: { index: H.buildHistoryIndex({ entries, postingRules: rules }), today: TODAY, rules } };
  }

  it("trop tôt pour repostuler : hors du lot, la fiche demandera ; le délai se dit sur la ligne", () => {
    const refused = card({ company: "Figma", status: "rejected" });
    const again = card({ company: "Figma" });
    const other = card({ company: "Stripe" });
    const { events, history } = historyOf([refused, again, other], { [refused.application!.id]: [{ step: "rejected", day: "2026-10-01" }] }, { [refused.id]: { wait: "P90D", quote: "within 90 days of receiving a rejection." } });
    const rows = Q.sendQueue([refused, again, other], events, {}, undefined, [], history);
    assert.deepEqual(Q.queuePlan(rows).now, [other.application!.id]);
    const held = Q.heldRows(rows);
    assert.deepEqual(held.map((r) => r.id), [again.id]);
    assert.equal(Q.queueRowNote(held[0]), "Hors file · refus le 1 oct. chez Figma · repostuler possible le 30 déc. : confirme depuis la fiche");
  });

  it("une autre candidature en cours dans l'entreprise : signalée, et elle part quand même", () => {
    const sent = card({ company: "Pinterest", status: "applied" });
    const next = card({ company: "Pinterest" });
    const { events, history } = historyOf([sent, next], { [sent.application!.id]: [{ step: "sent", day: "2026-10-06" }] });
    const rows = Q.sendQueue([sent, next], events, {}, undefined, [], history);
    assert.deepEqual(Q.queuePlan(rows).now, [next.application!.id]);
    assert.match(Q.queueRowNote(rows[0]), /candidature en cours chez Pinterest$/);
  });

  it("un refus sans délai connu : dit sur la ligne, la candidature part", () => {
    const refused = card({ company: "Jump Trading", status: "rejected" });
    const next = card({ company: "Jump Trading" });
    const { events, history } = historyOf([refused, next], { [refused.application!.id]: [{ step: "rejected", day: "2026-03-20" }] });
    const rows = Q.sendQueue([refused, next], events, {}, undefined, [], history);
    assert.deepEqual(Q.queuePlan(rows).now, [next.application!.id]);
    assert.match(Q.queueRowNote(rows[0]), / · refus le 20\/03 pour Poste \d+$/);
  });

  it("le même poste encore en cours : dit sur la ligne, jamais retenu (double candidature)", () => {
    const sent = card({ company: "Pinterest", title: "Data Intern", status: "applied", url: "https://job-boards.greenhouse.io/pinterest/jobs/1" });
    const next = card({ company: "Pinterest", title: "Data Intern (m/f/d)", url: "https://job-boards.greenhouse.io/pinterest/jobs/2" });
    const { events, history } = historyOf([sent, next], { [sent.application!.id]: [{ step: "sent", day: "2026-10-06" }] });
    const rows = Q.sendQueue([sent, next], events, {}, undefined, [], history);
    assert.deepEqual(Q.queuePlan(rows).now, [next.application!.id]);
    assert.match(Q.queueRowNote(rows[0]), /candidature en cours chez Pinterest$/);
  });

  it("le même poste qu'un refus : hors du lot, à confirmer depuis la fiche (21/10)", () => {
    const refused = card({ company: "Jump Trading", title: "Quant Intern 2026", status: "rejected", url: "https://job-boards.greenhouse.io/jump/jobs/1" });
    const next = card({ company: "Jump Trading", title: "Quant Intern 2027", url: "https://job-boards.greenhouse.io/jump/jobs/2" });
    const { events, history } = historyOf([refused, next], { [refused.application!.id]: [{ step: "rejected", day: "2026-03-20" }] });
    const rows = Q.sendQueue([refused, next], events, {}, undefined, [], history);
    assert.deepEqual(Q.queuePlan(rows).now, []);
    assert.match(Q.queueRowNote(rows[0]), /même poste que le refus du 20 mars chez Jump Trading : confirme depuis la fiche/);
  });
});
