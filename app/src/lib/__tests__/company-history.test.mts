/**
 * L'historique par entreprise (idée de Ben, 16 et 20/10/2026) : « Déjà postulé chez cette
 * boîte ? ». Sur chaque offre, ce que le compte a déjà envoyé dans l'entreprise, jusqu'où c'est
 * allé, où ça a bloqué, et quand il peut retenter — sans jamais toucher à la note.
 *
 * Vocabulaire : CONTEXT.md (entreprise, candidature envoyée / en cours, étape atteinte, blocage,
 * délai de recandidature, règle de saison, date de recandidature, Repostuler).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Application, ApplicationEvent, ApplicationStatus } from "../types";

const {
  addWait,
  blockLabel,
  capLine,
  buildHistoryIndex,
  historyOf,
  offerMark,
  reapplyQuestion,
  repostulerCompanies,
  standingOf,
} = await import("../company-history");

const TODAY = "2026-10-20";
let n = 0;

function app(status: ApplicationStatus, extra: Partial<Application> = {}): Application {
  n += 1;
  return {
    id: `a${n}`,
    opportunityId: `o${n}`,
    status,
    appliedAt: null,
    lastContactAt: null,
    nextAction: null,
    nextActionDate: null,
    notes: null,
    applyStatus: null,
    dossier: null,
    dossierHash: null,
    approvedAt: null,
    submittedAt: null,
    applyError: null,
    captures: [],
    currentStep: null,
    nextDueAt: null,
    updatedAt: null,
    ...extra,
  };
}

function ev(application: Application, step: string, day: string, note: string | null = null): ApplicationEvent {
  return { id: `${application.id}-${step}-${day}`, applicationId: application.id, step, occurredAt: `${day}T10:00:00Z`, dueAt: null, note, link: null, source: "manual", createdAt: `${day}T10:00:00Z` };
}

function entry(company: string, title: string, application: Application, events: ApplicationEvent[] = []) {
  return { opportunityId: application.opportunityId, company, title, application, events };
}

describe("historique par entreprise", () => {
  it("réunit les candidatures d'une entreprise par nom normalisé et par alias explicite du Réseau — jamais par ressemblance", () => {
    const a = app("applied", { appliedAt: "2026-10-01" });
    const b = app("applied", { appliedAt: "2026-10-05" });
    const c = app("applied", { appliedAt: "2026-10-06" });
    const d = app("applied", { appliedAt: "2026-10-07" });
    const index = buildHistoryIndex({
      entries: [entry("QRT", "Quant Dev", a), entry("Qube Research & Technologies", "Quant Researcher", b), entry("  qrt ", "Trader", c), entry("Qube", "Intern", d)],
      aliasGroups: [["qrt", "qube research technologies"]],
    });
    assert.deepEqual(historyOf("Qube Research & Technologies", index)?.applications.map((p) => p.title), ["Trader", "Quant Researcher", "Quant Dev"]);
    assert.deepEqual(historyOf("QRT", index)?.keys, ["qrt", "qube research technologies"]);
    // « Qube » seul n'est l'alias de rien : une autre entreprise.
    assert.deepEqual(historyOf("Qube", index)?.applications.map((p) => p.title), ["Intern"]);
    assert.equal(historyOf("Citadel", index), null);
  });

  it("une offre ignorée dans l'Inbox n'est pas une candidature ; la Wishlist est dans l'historique, pas dans « déjà postulé »", () => {
    const ignored = app("ignored");
    const wish = app("saved");
    const index = buildHistoryIndex({ entries: [entry("Optiver", "A", ignored), entry("Optiver", "B", wish)] });
    const history = historyOf("Optiver", index)!;
    assert.deepEqual(history.applications.map((p) => [p.title, p.sent]), [["B", false]]);
    assert.equal(offerMark(standingOf("Optiver", "autre", index)!, TODAY), null);
  });

  it("étape atteinte et blocage : la plus avancée franchie, quelle que soit l'étape courante", () => {
    const oa = app("rejected", { appliedAt: "2026-03-01" });
    const twice = app("rejected", { appliedAt: "2026-03-01" });
    const cv = app("rejected", { appliedAt: "2026-03-01" });
    const index = buildHistoryIndex({
      entries: [
        entry("Optiver", "OA", oa, [ev(oa, "sent", "2026-03-01"), ev(oa, "oa", "2026-03-05"), ev(oa, "rejected", "2026-03-20", "score trop bas au test")]),
        entry("Optiver", "Deux entretiens", twice, [ev(twice, "tech_interview", "2026-03-10"), ev(twice, "tech_interview", "2026-03-17"), ev(twice, "rejected", "2026-03-25")]),
        // Carte passée en « Refus » sans étape datée (comme celles du Pipeline d'avant la timeline).
        entry("Optiver", "Dossier", cv),
      ],
    });
    const byTitle = Object.fromEntries(historyOf("Optiver", index)!.applications.map((p) => [p.title, p]));
    assert.equal(blockLabel(byTitle.OA), "Refus après le test en ligne");
    assert.equal(byTitle.OA.refusalNote, "score trop bas au test");
    assert.equal(byTitle.OA.endedOn, "2026-03-20");
    assert.equal(blockLabel(byTitle["Deux entretiens"]), "Refus après 2 entretiens techniques");
    assert.equal(blockLabel(byTitle.Dossier), "Refus sur dossier");
  });

  it("la marque d'une offre parle des AUTRES candidatures de l'entreprise : en cours d'abord", () => {
    const sent = app("applied", { appliedAt: "2026-10-13" });
    const mine = app("saved");
    const index = buildHistoryIndex({ entries: [entry("Optiver", "Quant Trader", sent, [ev(sent, "sent", "2026-10-13")]), entry("Optiver", "Quant Researcher", mine)] });
    // Sur la candidature envoyée elle-même : rien à dire d'elle-même, la Wishlist ne compte pas.
    assert.equal(offerMark(standingOf("Optiver", sent.opportunityId, index)!, TODAY), null);
    const mark = offerMark(standingOf("Optiver", mine.opportunityId, index)!, TODAY);
    assert.equal(mark?.text, "Candidature en cours");
    assert.equal(mark?.tone, "active");
    assert.match(mark!.detail, /Quant Trader · envoyée le 13 oct\./);
  });

  it("refus sans délai connu : « Déjà postulé · refus en mars » ; l'année se dit quand elle n'est plus la même saison", () => {
    const old = app("rejected", { appliedAt: "2026-03-01" });
    const index = buildHistoryIndex({ entries: [entry("Jump Trading", "Intern", old, [ev(old, "rejected", "2026-03-20")])] });
    assert.equal(offerMark(standingOf("Jump Trading", "neuve", index)!, TODAY)?.text, "Déjà postulé · refus en mars");
    assert.equal(offerMark(standingOf("Jump Trading", "neuve", index)!, "2027-05-02")?.text, "Déjà postulé · refus en mars 2026");
  });

  it("délai de l'annonce : compté depuis la dernière trace (le refus), « repostuler dans 2 mois » puis « tu peux repostuler »", () => {
    const rejected = app("rejected", { appliedAt: "2026-02-01" });
    const index = buildHistoryIndex({
      entries: [entry("Optiver", "Intern", rejected, [ev(rejected, "sent", "2026-02-01"), ev(rejected, "oa", "2026-02-10"), ev(rejected, "rejected", "2026-03-12")])],
      postingRules: { [rejected.opportunityId]: { wait: "P8M", quote: "in the past 8 months, please note that you are not yet eligible to reapply." } },
    });
    const before = standingOf("Optiver", "neuve", index)!;
    assert.equal(before.reapplyOn, "2026-11-12");
    assert.equal(offerMark(before, "2026-09-01")?.text, "Refus en mars · repostuler dans 2 mois");
    assert.equal(offerMark(before, "2026-09-01")?.tone, "wait");
    const soon = standingOf("Optiver", "neuve", index)!;
    assert.equal(offerMark(soon, "2026-11-01")?.text, "Refus en mars · repostuler dans 11 j");
    const after = standingOf("Optiver", "neuve", index)!;
    assert.equal(offerMark(after, "2026-11-20")?.text, "Refus en mars · tu peux repostuler");
    assert.equal(offerMark(after, "2026-11-20")?.tone, "ready");
    assert.match(offerMark(after, "2026-11-20")!.detail, /Tu peux repostuler depuis le 12 nov\./);
  });

  it("le délai noté par la personne passe devant celui de l'annonce ; 0 = aucun délai", () => {
    const rejected = app("rejected");
    const index = buildHistoryIndex({
      entries: [entry("Figma", "Intern", rejected, [ev(rejected, "rejected", "2026-10-01")])],
      postingRules: { [rejected.opportunityId]: { wait: "P90D", quote: "within 90 days of receiving a rejection." } },
      reapplies: [{ id: "r1", company: "figma", months: 0, note: "dit par la recruteuse", keys: ["figma"] }],
    });
    const standing = standingOf("Figma", "neuve", index)!;
    assert.deepEqual(standing.rule, { from: "person", months: 0, note: "dit par la recruteuse" });
    assert.equal(standing.reapplyOn, "2026-10-01");
    assert.equal(offerMark(standing, TODAY)?.text, "Refus en octobre · tu peux repostuler");
  });

  it("plusieurs annonces de l'entreprise : le plus long délai ; la fiche ajoute celui de l'offre ouverte", () => {
    const a = app("rejected");
    const b = app("saved");
    const index = buildHistoryIndex({
      entries: [entry("Figma", "A", a, [ev(a, "rejected", "2026-10-01")]), entry("Figma", "B", b)],
      postingRules: { [a.opportunityId]: { wait: "P4W", quote: "q4w" }, [b.opportunityId]: { wait: "P90D", quote: "q90d" } },
    });
    assert.deepEqual(standingOf("Figma", "neuve", index)!.rule, { from: "posting", wait: "P90D", quote: "q90d" });
    const opened = standingOf("Figma", "neuve", index, { wait: "P6M", quote: "q6m" })!;
    assert.deepEqual(opened.rule, { from: "posting", wait: "P6M", quote: "q6m" });
    assert.equal(opened.reapplyOn, "2027-04-01");
  });

  it("règle de saison : pas de date, Kairo la cite", () => {
    const rejected = app("rejected");
    const index = buildHistoryIndex({
      entries: [entry("IMC Trading", "Intern", rejected, [ev(rejected, "rejected", "2026-03-15")])],
      postingRules: { [rejected.opportunityId]: { wait: null, quote: "You may submit one application per role each year." } },
    });
    const standing = standingOf("IMC Trading", "neuve", index)!;
    assert.equal(standing.reapplyOn, null);
    assert.equal(offerMark(standing, TODAY)?.text, "Refus en mars · une candidature par saison");
    assert.match(offerMark(standing, TODAY)!.detail, /« You may submit one application per role each year\. »/);
  });

  it("sans nouvelles, offre reçue : dit tel quel", () => {
    const ghost = app("ghosted", { appliedAt: "2026-06-01" });
    const offer = app("offer", { appliedAt: "2026-05-01" });
    const index = buildHistoryIndex({
      entries: [entry("Acme", "Ghost", ghost, [ev(ghost, "ghosted", "2026-08-01")]), entry("Beta", "Win", offer, [ev(offer, "offer", "2026-06-10")])],
    });
    assert.equal(offerMark(standingOf("Acme", "x", index)!, TODAY)?.text, "Déjà postulé · sans nouvelles");
    assert.equal(offerMark(standingOf("Beta", "x", index)!, TODAY)?.text, "Offre reçue en juin");
  });
});

describe("double candidature et délai : une candidature en cours ne fait partir aucun délai", () => {
  it("en cours chez Pinterest avec 6 mois noté : la marque dit « en cours », rien n'est trop tôt", () => {
    const sent = app("applied", { appliedAt: "2026-10-06" });
    const index = buildHistoryIndex({
      entries: [entry("Pinterest", "A", sent, [ev(sent, "sent", "2026-10-06")])],
      reapplies: [{ id: "r", company: "Pinterest", months: 6, note: null, keys: ["pinterest"] }],
    });
    const standing = standingOf("Pinterest", "neuve", index)!;
    assert.equal(standing.reapplyOn, null);
    assert.equal(reapplyQuestion(standing, TODAY), null);
    assert.equal(offerMark(standing, TODAY)?.text, "Candidature en cours");
  });

  it("une note écrite sur une carte refusée ne déplace pas le refus", () => {
    const refused = app("rejected", { appliedAt: "2026-03-01", lastContactAt: "2026-03-20", updatedAt: "2026-10-18T09:00:00Z", notes: "relu en octobre" });
    const index = buildHistoryIndex({ entries: [entry("Jump Trading", "Intern", refused)] });
    const past = historyOf("Jump Trading", index)!.applications[0];
    assert.deepEqual([past.endedOn, past.lastOn], ["2026-03-20", "2026-03-20"]);
    assert.equal(offerMark(standingOf("Jump Trading", "neuve", index)!, TODAY)?.text, "Déjà postulé · refus en mars");
  });
});

describe("le copilote demande avant une candidature trop tôt, sans jamais bloquer", () => {
  it("délai pas écoulé : la question cite l'annonce, la date de la dernière candidature et le jour où repostuler", () => {
    const rejected = app("rejected");
    const index = buildHistoryIndex({
      entries: [entry("Figma", "Intern", rejected, [ev(rejected, "rejected", "2026-10-01")])],
      postingRules: { [rejected.opportunityId]: { wait: "P90D", quote: "Candidates may not reapply within 90 days of receiving a rejection." } },
    });
    assert.equal(
      reapplyQuestion(standingOf("Figma", "neuve", index)!, TODAY),
      "Trop tôt pour repostuler chez Figma ? Son annonce dit : « Candidates may not reapply within 90 days of receiving a rejection. » Ta dernière candidature : refus le 1 oct. Repostuler possible à partir du 30 déc. Préparer quand même ?",
    );
    assert.equal(reapplyQuestion(standingOf("Figma", "neuve", index)!, "2026-12-30"), null);
  });

  it("règle de saison et une candidature terminée : la question, avec les faits ; encore en cours : la marque seule", () => {
    const refused = app("rejected", { appliedAt: "2026-10-03" });
    const index = buildHistoryIndex({
      entries: [entry("Maven Securities", "Trader", refused, [ev(refused, "sent", "2026-10-03"), ev(refused, "rejected", "2026-10-10")])],
      postingRules: { [refused.opportunityId]: { wait: null, quote: "We accept one application per candidate, per recruitment cycle." } },
    });
    assert.equal(
      reapplyQuestion(standingOf("Maven Securities", "neuve", index)!, TODAY),
      "Maven Securities limite les candidatures par saison. Son annonce dit : « We accept one application per candidate, per recruitment cycle. » Ta dernière candidature : refus le 10 oct. Préparer quand même ?",
    );
    const sent = app("applied", { appliedAt: "2026-10-03" });
    const busy = buildHistoryIndex({
      entries: [entry("Maven Securities", "Trader", sent, [ev(sent, "sent", "2026-10-03")])],
      postingRules: { [sent.opportunityId]: { wait: null, quote: "We accept one application per candidate, per recruitment cycle." } },
    });
    const standing = standingOf("Maven Securities", "neuve", busy)!;
    assert.equal(reapplyQuestion(standing, TODAY), null);
    assert.equal(offerMark(standing, TODAY)?.text, "Candidature en cours");
    const alone = buildHistoryIndex({ entries: [] });
    assert.equal(standingOf("Maven Securities", "neuve", alone), null);
  });

  it("aucun délai connu : aucune question, même après un refus (la marque le dit, c'est tout)", () => {
    const rejected = app("rejected");
    const index = buildHistoryIndex({ entries: [entry("Jump Trading", "Intern", rejected, [ev(rejected, "rejected", "2026-10-10")])] });
    assert.equal(reapplyQuestion(standingOf("Jump Trading", "neuve", index)!, TODAY), null);
  });
});

describe("Repostuler", () => {
  it("les entreprises où le compte a été refusé, sans candidature en cours, dont le délai connu est passé", () => {
    const passed = app("rejected");
    const waiting = app("rejected");
    const unknown = app("rejected");
    const busy = app("rejected");
    const busyActive = app("applied", { appliedAt: "2026-10-15" });
    const ghost = app("ghosted");
    const index = buildHistoryIndex({
      entries: [
        entry("Figma", "A", passed, [ev(passed, "rejected", "2026-06-01")]),
        entry("Optiver", "B", waiting, [ev(waiting, "rejected", "2026-09-01")]),
        entry("Jump Trading", "C", unknown, [ev(unknown, "rejected", "2026-01-01")]),
        entry("Stripe", "D", busy, [ev(busy, "rejected", "2026-01-01")]),
        entry("Stripe", "E", busyActive, [ev(busyActive, "sent", "2026-10-15")]),
        entry("Acme", "F", ghost, [ev(ghost, "ghosted", "2026-01-01")]),
      ],
      postingRules: {
        [passed.opportunityId]: { wait: "P90D", quote: "q" },
        [waiting.opportunityId]: { wait: "P8M", quote: "q" },
        [busy.opportunityId]: { wait: "P1M", quote: "q" },
        [ghost.opportunityId]: { wait: "P1M", quote: "q" },
      },
    });
    assert.deepEqual(repostulerCompanies(index, TODAY).map((r) => [r.history.name, r.reapplyOn]), [["Figma", "2026-08-30"]]);
  });

  it("une entreprise qui a fait une offre depuis le refus n'y est pas", () => {
    const refused = app("rejected");
    const won = app("offer");
    const index = buildHistoryIndex({
      entries: [entry("Figma", "A", refused, [ev(refused, "rejected", "2026-03-01")]), entry("Figma", "B", won, [ev(won, "offer", "2026-06-01")])],
      postingRules: { [refused.opportunityId]: { wait: "P90D", quote: "q" } },
    });
    assert.deepEqual(repostulerCompanies(index, TODAY), []);
  });
});

describe("plafond de candidatures dans l'historique (111)", () => {
  it("le plus strict des annonces de l'entreprise, avec sa phrase, et ce qui est déjà parti", () => {
    const sent = app("applied", { appliedAt: "2026-10-01" });
    const wish = app("saved");
    const index = buildHistoryIndex({ entries: [entry("Millennium", "A", sent), entry("Millennium", "B", wish)] });
    const history = historyOf("Millennium", index)!;
    assert.equal(
      capLine(history, { [wish.opportunityId]: { max: 3, quote: "a maximum of 3 applications" }, [sent.opportunityId]: { max: 2, quote: "you may submit a maximum of 2 applications." } }),
      "Millennium accepte 2 candidatures au plus (son annonce : « you may submit a maximum of 2 applications. ») : tu en as envoyé 1.",
    );
    assert.equal(capLine(history, {}), null);
    assert.equal(capLine(history, { x: { max: 2, quote: "  " } }), null);
  });
});

describe("délai en durée ISO 8601", () => {
  it("jours, semaines, mois (fin de mois tenue), années", () => {
    assert.equal(addWait("2026-10-01", "P90D"), "2026-12-30");
    assert.equal(addWait("2026-10-01", "P4W"), "2026-10-29");
    assert.equal(addWait("2026-01-31", "P1M"), "2026-02-28");
    assert.equal(addWait("2026-03-12", "P8M"), "2026-11-12");
    assert.equal(addWait("2024-02-29", "P1Y"), "2025-02-28");
    assert.equal(addWait("2026-03-12", "6 months"), null);
  });
});
