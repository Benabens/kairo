/** La file « À envoyer » (chantier 3) : la Wishlist que le copilote sait remplir, dans l'ordre
 * où elle se traite le plus vite. Module pur ; l'ouverture elle-même est dans copilot-client. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const Q = await import("../send-queue");
const { MAX_BATCH } = await import("../copilot");
const { NO_APPLY } = await import("../types");

type Card = Parameters<typeof Q.sendQueue>[0][number];
let n = 0;
function card(over: { url?: string; source?: string; score?: number | null; deadline?: string | null; status?: string; applyStatus?: string | null; title?: string } = {}): Card {
  n += 1;
  const id = `opp-${n}`;
  return {
    id,
    title: over.title ?? `Poste ${n}`,
    company: `Société ${n}`,
    url: over.url ?? "https://job-boards.greenhouse.io/acme/jobs/1",
    source: over.source ?? "ats:greenhouse:acme",
    score: over.score === undefined ? 80 : over.score,
    deadline: over.deadline ?? null,
    application: { id: `app-${n}`, opportunityId: id, status: over.status ?? "saved", appliedAt: null, lastContactAt: null, nextAction: null, nextActionDate: null, notes: null, ...NO_APPLY, applyStatus: over.applyStatus ?? null },
  } as unknown as Card;
}
const LEVER = "https://jobs.lever.co/palantir/0a1b2c3d-1111-4222-8333-444455556666";
const queue = (cards: Card[]) => Q.sendQueue(cards, {});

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

describe("file « À envoyer » : l'ordre", () => {
  it("d'abord ce qui va le plus vite : plateforme remplie en entier, dossier prêt ; l'agrégateur en dernier", () => {
    const linkedin = card({ url: "https://www.linkedin.com/jobs/view/1", source: "linkedin", score: 99 });
    const home = card({ url: "https://careers.example.org/apply/42", source: "custom:x", score: 95 });
    const fresh = card({ score: 90 });
    const ready = card({ score: 60, applyStatus: "approved" });
    assert.deepEqual(queue([linkedin, home, fresh, ready]).map((r) => r.id), [ready.id, fresh.id, home.id, linkedin.id]);
  });

  it("à égalité, l'échéance la plus proche passe devant, puis la meilleure note ; sans échéance ni note : à la fin", () => {
    const late = card({ deadline: "2026-12-01", score: 95 });
    const soon = card({ deadline: "2026-10-20", score: 50 });
    const best = card({ score: 90 });
    const unscored = card({ score: null });
    assert.deepEqual(queue([unscored, best, late, soon]).map((r) => r.id), [soon.id, late.id, best.id, unscored.id]);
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
    const p = plan([card({ score: 90 }), card({ score: 80, applyStatus: "approved" })], { unlimited: false, limit: 1, aided: [] });
    // Le dossier prêt passe devant ; il prend la seule unité.
    assert.deepEqual(p.rows.map((r) => Q.queueRowNote(r)), ["Greenhouse · dossier prêt", "Greenhouse · règles seules, sans IA"]);
  });
});
