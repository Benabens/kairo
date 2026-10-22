/**
 * La page Entreprises (demande de Ben du 21/10/2026) : « une grande page qui recense chaque
 * entreprise à laquelle j'ai postulé […] comme un grand tableau Excel […] surtout Ctrl+F ».
 * Une ligne par candidature, groupée par entreprise, avec sa ligne de synthèse ; un filtre, des
 * tris par colonne, l'export CSV. Vocabulaire : CONTEXT.md (entreprise, historique, étape
 * atteinte, blocage, délai et date de recandidature, en process).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Application, ApplicationEvent, ApplicationStatus, Opportunity } from "../types";

const { buildHistoryIndex } = await import("../company-history");
const { buildBook, bookCsv, filterBook, onlyCompany, sortBook } = await import("../company-book");
const { employerDomain } = await import("../company-logo");

let n = 0;

function app(status: ApplicationStatus, extra: Partial<Application> = {}): Application {
  n += 1;
  return {
    id: `a${n}`, opportunityId: `o${n}`, status, appliedAt: null, lastContactAt: null, nextAction: null, nextActionDate: null, notes: null,
    applyStatus: null, dossier: null, dossierHash: null, approvedAt: null, submittedAt: null, applyError: null, captures: [], currentStep: null,
    nextDueAt: null, updatedAt: null, ...extra,
  };
}

function ev(a: Application, step: string, day: string, note: string | null = null): ApplicationEvent {
  return { id: `${a.id}-${step}-${day}`, applicationId: a.id, step, occurredAt: `${day}T10:00:00Z`, dueAt: null, note, link: null, source: "manual", createdAt: `${day}T10:00:00Z` };
}

type Offer = Pick<Opportunity, "id" | "space" | "kind" | "url" | "source" | "location">;

function setup(rows: { company: string; title: string; a: Application; events?: ApplicationEvent[]; url?: string; source?: string; space?: Opportunity["space"] }[], extra: { aliasGroups?: string[][] } = {}) {
  const offers: Record<string, Offer> = {};
  for (const r of rows) {
    offers[r.a.opportunityId] = { id: r.a.opportunityId, space: r.space ?? "stages", kind: r.space === "jobs" ? "job" : "internship", url: r.url ?? "https://www.linkedin.com/jobs/view/1", source: r.source ?? "linkedin", location: "London" };
  }
  const index = buildHistoryIndex({ entries: rows.map((r) => ({ opportunityId: r.a.opportunityId, company: r.company, title: r.title, application: r.a, events: r.events ?? [] })), aliasGroups: extra.aliasGroups });
  return { index, offers };
}

describe("le tableau : une ligne par candidature envoyée, groupée par entreprise", () => {
  it("chaque entreprise porte ses noms en clair — un Ctrl+F « amazon » trouve aussi la ligne « AWS »", () => {
    const a = app("rejected", { appliedAt: "2026-02-01" });
    const b = app("applied", { appliedAt: "2026-10-03" });
    const { index, offers } = setup(
      [{ company: "Amazon", title: "SDE Intern", a, events: [ev(a, "rejected", "2026-03-12")] }, { company: "AWS", title: "Cloud Intern", a: b }],
      { aliasGroups: [["amazon", "amazon web services aws", "aws"]] },
    );
    const [amazon] = buildBook({ index, offers, names: [["Amazon", "Amazon Web Services (AWS)", "AWS"]] }, {});
    // Le nom de l'organisation du Réseau d'abord ; ses autres noms, puis ceux des candidatures, en clair.
    assert.equal(amazon.name, "Amazon");
    assert.deepEqual(amazon.aliases, ["Amazon Web Services (AWS)", "AWS"]);
    assert.deepEqual(amazon.rows.map((r) => r.title), ["Cloud Intern", "SDE Intern"]);
    assert.deepEqual([amazon.sent, amazon.active], [2, 1]);
    // La dernière ISSUE (ce qui clôt une candidature) : le refus, pas la candidature encore en cours.
    assert.equal(amazon.lastEnded?.title, "SDE Intern");
    const sde = amazon.rows[1];
    assert.deepEqual([sde.outcomeLabel, sde.refusedOn, sde.blocked, sde.reached], ["Refus", "2026-03-12", "Refus sur dossier", "Envoyée"]);
  });

  it("la Wishlist et les dossiers en préparation n'y sont pas, sauf à les demander ; une offre ignorée jamais", () => {
    const wish = app("saved");
    const ignored = app("ignored");
    const sent = app("applied", { appliedAt: "2026-10-01" });
    const { index, offers } = setup([{ company: "Optiver", title: "Wish", a: wish }, { company: "Optiver", title: "Ignored", a: ignored }, { company: "IMC", title: "Sent", a: sent }]);
    assert.deepEqual(buildBook({ index, offers }, {}).map((g) => g.name), ["IMC"]);
    const all = buildBook({ index, offers }, { wishlist: true });
    assert.deepEqual(all.map((g) => [g.name, g.rows.map((r) => r.outcomeLabel)]), [["IMC", ["En attente"]], ["Optiver", ["Wishlist"]]]);
  });

  it("synthèse : la dernière issue, le délai qui compte et la date à partir de laquelle repostuler", () => {
    const a = app("rejected");
    const { index, offers } = setup([{ company: "Figma", title: "Intern", a, events: [ev(a, "sent", "2026-09-01"), ev(a, "oa", "2026-09-10"), ev(a, "rejected", "2026-10-01")] }]);
    const withRule = buildHistoryIndex({
      entries: [{ opportunityId: a.opportunityId, company: "Figma", title: "Intern", application: a, events: [ev(a, "sent", "2026-09-01"), ev(a, "oa", "2026-09-10"), ev(a, "rejected", "2026-10-01")] }],
      postingRules: { [a.opportunityId]: { wait: "P90D", quote: "within 90 days of receiving a rejection." } },
    });
    const [figma] = buildBook({ index: withRule, offers }, {});
    assert.deepEqual([figma.last?.title, figma.ruleShort, figma.reapplyOn], ["Intern", "90 jours · annonce", "2026-12-30"]);
    assert.deepEqual([figma.rows[0].reached, figma.rows[0].blocked, figma.rows[0].sentOn], ["Test en ligne", "Refus après le test en ligne", "2026-09-01"]);
    assert.equal(buildBook({ index, offers }, {})[0].ruleShort, null);
  });

  it("en process (126) se lit sur l'entreprise, par ses clés", () => {
    const a = app("applied", { appliedAt: "2026-10-01" });
    const { index, offers } = setup([{ company: "Jane Street", title: "Trader", a }]);
    const [js] = buildBook({ index, offers, processes: [{ id: "p", company: "jane street", since: "2026-10-05", note: null, keys: ["jane street"] }] }, {});
    assert.equal(js.process?.since, "2026-10-05");
  });

  it("un entretien noté dans Entretiens sans candidature dans Kairo a sa ligne, dans son entreprise", () => {
    const a = app("applied", { appliedAt: "2026-10-01" });
    const { index, offers } = setup([{ company: "Amazon", title: "SDE Intern", a }]);
    const book = buildBook({
      index, offers,
      interviews: [
        { id: "i1", applicationId: null, company: "amazon", role: "SDE Intern 2025", title: null, kind: "online_test", heldOn: "2025-02-10", platform: "HackerRank", outcome: "rejected" },
        { id: "i2", applicationId: null, company: "Citadel", role: null, title: "Superday", kind: "final_round", heldOn: "2025-11-02", platform: null, outcome: "no_news" },
        { id: "i3", applicationId: a.id, company: "Amazon", role: null, title: null, kind: "technical", heldOn: "2026-10-10", platform: null, outcome: "pending" },
      ],
    }, {});
    assert.deepEqual(book.map((g) => g.name), ["Amazon", "Citadel"]);
    const old = book[0].rows.find((r) => r.from === "interview")!;
    assert.deepEqual([old.title, old.reached, old.outcomeLabel, old.refusedOn, old.blocked], ["SDE Intern 2025", "Test en ligne · HackerRank", "Refus", "2025-02-10", "Refus après le test HackerRank"]);
    assert.equal(book[0].rows.length, 2);
    assert.deepEqual(book[1].rows.map((r) => [r.title, r.outcomeLabel]), [["Superday", "Sans nouvelles"]]);
  });

  it("l'annonce retirée (125) se dit sur la ligne d'une candidature en attente", () => {
    const a = app("applied", { appliedAt: "2026-10-01" });
    const { index, offers } = setup([{ company: "Stripe", title: "Intern", a }]);
    const [stripe] = buildBook({ index, offers, expiries: { [a.opportunityId]: { at: "2026-10-18T06:00:00Z", reason: "http_gone", evidence: null } } }, {});
    assert.equal(stripe.rows[0].expired, true);
    assert.equal(stripe.rows[0].outcomeLabel, "En attente · annonce retirée");
  });
});

describe("filtrer, trier", () => {
  function book() {
    const a = app("rejected", { appliedAt: "2026-02-01" });
    const b = app("applied", { appliedAt: "2026-10-03" });
    const c = app("applied", { appliedAt: "2026-09-20" });
    const d = app("offer", { appliedAt: "2026-05-01" });
    const { index, offers } = setup(
      [
        { company: "Amazon", title: "SDE Intern", a, events: [ev(a, "rejected", "2026-03-12")] },
        { company: "Amazon Web Services (AWS)", title: "Cloud Intern", a: b },
        { company: "Société Générale", title: "Quant Analyst", a: c },
        { company: "Optiver", title: "Quant Trader", a: d, events: [ev(d, "offer", "2026-06-01")] },
      ],
      { aliasGroups: [["amazon", "amazon web services aws"]] },
    );
    return buildBook({ index, offers }, {});
  }

  it("le filtre : le nom ou un autre nom de l'entreprise garde toutes ses lignes ; sinon les lignes qui correspondent ; sans accents ni casse", () => {
    assert.deepEqual(filterBook(book(), "AMAZON").map((g) => g.rows.length), [2]);
    assert.deepEqual(filterBook(book(), "aws sde").flatMap((g) => g.rows.map((r) => r.title)), ["SDE Intern"]);
    assert.deepEqual(filterBook(book(), "quant").flatMap((g) => g.rows.map((r) => r.title)), ["Quant Trader", "Quant Analyst"]);
    assert.deepEqual(filterBook(book(), "societe").map((g) => g.name), ["Société Générale"]);
    // Le mot tapé avec ses accents trouve aussi (le lien depuis la fiche « Société Générale »).
    assert.deepEqual(filterBook(book(), "Société Générale").map((g) => g.name), ["Société Générale"]);
    assert.deepEqual(filterBook(book(), "refus").flatMap((g) => g.rows.map((r) => r.title)), ["SDE Intern"]);
    assert.equal(filterBook(book(), "   ").length, 3);
    assert.deepEqual(filterBook(book(), "citadel"), []);
  });

  it("par défaut : les entreprises de A à Z, leurs candidatures de la plus récente à la plus ancienne", () => {
    const sorted = sortBook(book(), { by: "company", dir: "asc" });
    assert.deepEqual(sorted.map((g) => g.name), ["Amazon Web Services (AWS)", "Optiver", "Société Générale"]);
    assert.deepEqual(sorted[0].rows.map((r) => r.title), ["Cloud Intern", "SDE Intern"]);
    assert.deepEqual(sortBook(book(), { by: "company", dir: "desc" }).map((g) => g.name), ["Société Générale", "Optiver", "Amazon Web Services (AWS)"]);
  });

  it("par une colonne : les lignes dans leur entreprise, et les entreprises par leur première ligne ; une valeur absente toujours à la fin", () => {
    const bySent = sortBook(book(), { by: "sentOn", dir: "asc" });
    assert.deepEqual(bySent.map((g) => g.name), ["Amazon Web Services (AWS)", "Optiver", "Société Générale"]);
    assert.deepEqual(bySent[0].rows.map((r) => r.sentOn), ["2026-02-01", "2026-10-03"]);
    const byRefusal = sortBook(book(), { by: "refusedOn", dir: "desc" });
    assert.equal(byRefusal[0].name, "Amazon Web Services (AWS)");
    assert.deepEqual(byRefusal[0].rows.map((r) => r.refusedOn), ["2026-03-12", null]);
    assert.deepEqual(sortBook(book(), { by: "outcome", dir: "asc" }).map((g) => g.rows[0].outcomeLabel), ["En attente", "En attente", "Offre"]);
  });
});

describe("depuis une offre : la page filtrée sur SON entreprise, exactement", () => {
  it("par son nom et les alias explicites du Réseau — « Meta » n'est pas Metaculus", () => {
    const a = app("applied", { appliedAt: "2026-10-01" });
    const b = app("applied", { appliedAt: "2026-10-02" });
    const c = app("rejected", { appliedAt: "2026-09-01" });
    const { index, offers } = setup(
      [{ company: "Meta", title: "SWE Intern", a }, { company: "Metaculus", title: "Forecasting Intern", a: b }, { company: "Facebook", title: "ML Intern", a: c }],
      { aliasGroups: [["facebook", "meta"]] },
    );
    const book = buildBook({ index, offers }, {});
    assert.deepEqual(onlyCompany(book, "Meta", index.groups).flatMap((g) => g.rows.map((r) => r.title)), ["SWE Intern", "ML Intern"]);
    assert.deepEqual(onlyCompany(book, "Citadel", index.groups), []);
  });
});

describe("export CSV", () => {
  it("une ligne par candidature, séparateur « ; » (Excel en français), dates AAAA-MM-JJ ; une formule n'est jamais exécutée", () => {
    const a = app("rejected", { appliedAt: "2026-02-01" });
    const { index, offers } = setup([{ company: "Acme; Inc", title: "=HYPERLINK(\"http://x\")", a, events: [ev(a, "rejected", "2026-03-12")] }]);
    const csv = bookCsv(buildBook({ index, offers }, {}));
    assert.ok(csv.startsWith("﻿Entreprise;Autres noms;Poste;"));
    const lines = csv.trim().split("\r\n");
    assert.equal(lines.length, 2);
    assert.match(lines[1], /^"Acme; Inc";;"'=HYPERLINK\(""http:\/\/x""\)";Stage;London;2026-02-01;Envoyée;Refus;2026-03-12;Refus sur dossier;;;;https:\/\/www\.linkedin\.com\/jobs\/view\/1;Kairo$/);
  });
});

describe("le logo : l'icône publique du site de l'employeur, seulement quand son adresse est prouvée", () => {
  it("une page carrière du registre (ats:, custom:) servie par le domaine de l'employeur", () => {
    assert.equal(employerDomain("https://www.optiver.com/working-at-optiver/career-opportunities/123", "ats:greenhouse:optiver"), "optiver.com");
    assert.equal(employerDomain("https://careers.datadoghq.com/detail/1", "ats:greenhouse:datadog"), "datadoghq.com");
    assert.equal(employerDomain("https://campusjobs.mlp.com/careers/job/1", "ats:eightfold:campusjobs.mlp.com"), "mlp.com");
    assert.equal(employerDomain("https://www.janestreet.com/join-jane-street/position/1", "custom:janestreet"), "janestreet.com");
    assert.equal(employerDomain("https://careers.example.co.uk/job/1", "ats:jibe:example"), "example.co.uk");
  });

  it("jamais une plateforme, un agrégateur, ni une adresse donnée par la personne", () => {
    assert.equal(employerDomain("https://job-boards.greenhouse.io/acme/jobs/1", "ats:greenhouse:acme"), null);
    assert.equal(employerDomain("https://nvidia.wd5.myworkdayjobs.com/x", "ats:workday:nvidia"), null);
    assert.equal(employerDomain("https://jpmc.fa.oraclecloud.com/hcmUI/CandidateExperience/x", "ats:oracle:jpmc"), null);
    assert.equal(employerDomain("https://www.linkedin.com/jobs/view/1", "linkedin"), null);
    assert.equal(employerDomain("https://de.indeed.com/viewjob?jk=1", "indeed"), null);
    assert.equal(employerDomain("https://careers.acme.com/job/1", "manual"), null);
    assert.equal(employerDomain("http://10.0.0.1/job", "ats:greenhouse:acme"), null);
    assert.equal(employerDomain("pas une adresse", "ats:greenhouse:acme"), null);
  });
});
