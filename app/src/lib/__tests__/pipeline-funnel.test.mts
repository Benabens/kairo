/**
 * Le Pipeline en entonnoir (choix de Ben du 28/10/2026, labo « suivi ») : six étapes, une tuile
 * chacune, et la liste de l'étape choisie tirée du tableau d'Entreprises — de l'espace courant,
 * candidatures seulement, l'historique de l'entreprise gardé sur sa ligne de synthèse.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Application, ApplicationStatus, Opportunity } from "../types";

const { buildHistoryIndex } = await import("../company-history");
const { buildBook } = await import("../company-book");
const { DEFAULT_STEP, FUNNEL_STEPS, funnelCounts, inProgressCount, isOpenStep, neighbourStep, parseStep, stepBook, stepOf, tileNote } = await import("../pipeline-funnel");

let n = 0;
function app(status: ApplicationStatus, extra: Partial<Application> = {}): Application {
  n += 1;
  return {
    id: `a${n}`, opportunityId: `o${n}`, status, appliedAt: status === "saved" ? null : "2026-10-01", lastContactAt: null, nextAction: null, nextActionDate: null, notes: null,
    applyStatus: null, dossier: null, dossierHash: null, approvedAt: null, submittedAt: null, applyError: null, captures: [], currentStep: null,
    nextDueAt: null, updatedAt: null, ...extra,
  };
}

type Offer = Pick<Opportunity, "id" | "space" | "kind" | "url" | "source" | "location">;

function book(rows: { company: string; title: string; a: Application; space?: Opportunity["space"] }[]) {
  const offers: Record<string, Offer> = {};
  for (const r of rows) offers[r.a.opportunityId] = { id: r.a.opportunityId, space: r.space ?? "stages", kind: "internship", url: null, source: "linkedin", location: "London" };
  const index = buildHistoryIndex({ entries: rows.map((r) => ({ opportunityId: r.a.opportunityId, company: r.company, title: r.title, application: r.a, events: [] })) });
  const status = Object.fromEntries(rows.map((r) => [r.a.opportunityId, r.a.status]));
  return {
    groups: buildBook({ index, offers, interviews: [{ id: "i1", applicationId: null, company: "Acme", title: "Quant Dev", role: null, kind: "online_test", platform: null, heldOn: "2026-09-01", outcome: "pending" }] }, { wishlist: true }),
    statusOf: (id: string) => status[id],
  };
}

describe("les étapes", () => {
  it("six tuiles : les cinq colonnes du kanban, puis les candidatures closes", () => {
    assert.deepEqual(FUNNEL_STEPS.map((s) => s.id), ["saved", "applied", "replied", "interview", "offer", "closed"]);
    assert.equal(stepOf("followed_up")?.id, "applied");
    assert.equal(stepOf("ignored")?.id, "closed");
    assert.equal(stepOf("ghosted")?.id, "closed");
  });

  it("?col= : seule une étape connue est lue, sinon l'étape par défaut décide", () => {
    assert.equal(parseStep("interview"), "interview");
    assert.equal(parseStep("closed"), "closed");
    assert.equal(parseStep("followed_up"), null);
    assert.equal(parseStep("<script>"), null);
    assert.equal(DEFAULT_STEP, "applied");
  });

  it("[ et ] avancent d'une étape en cours, jamais vers les closes ni depuis elles", () => {
    assert.equal(neighbourStep("applied", 1), "replied");
    assert.equal(neighbourStep("saved", -1), null);
    assert.equal(neighbourStep("offer", 1), null);
    assert.equal(neighbourStep("closed", -1), null);
    assert.equal(isOpenStep("closed"), false);
  });

  it("les comptes : Relancé compte dans Candidaté, Ignorée dans les closes", () => {
    const c = funnelCounts(["saved", "applied", "followed_up", "replied", "rejected", "ignored"]);
    assert.deepEqual([c.saved, c.applied, c.replied, c.interview, c.offer, c.closed], [1, 2, 1, 0, 0, 2]);
  });

  it("la barre latérale compte ce qui est en cours (Réponse, Entretien, Offre), pas le tas", () => {
    assert.equal(inProgressCount(["saved", "applied", "followed_up", "replied", "interview", "offer", "rejected"]), 3);
    assert.equal(inProgressCount(["applied", "applied"]), 0);
  });
});

describe("la ligne d'une tuile dit ce que l'étape demande", () => {
  it("Candidaté : les relances en retard d'abord, en rouge et en toutes lettres", () => {
    assert.deepEqual(tileNote("applied", [{ urgency: "overdue" }, { urgency: "overdue" }, { urgency: "later" }]), { text: "2 relances en retard", tone: "danger" });
    assert.deepEqual(tileNote("applied", [{ urgency: "later" }]), { text: "en attente de réponse", tone: "" });
  });
  it("une étape vide le dit, sans rouge", () => {
    assert.deepEqual(tileNote("offer", []), { text: "aucune pour l'instant", tone: "" });
    assert.deepEqual(tileNote("saved", []), { text: "rien à envoyer", tone: "" });
  });
  it("une action du jour passe en ambre ; les closes ne pressent jamais", () => {
    assert.deepEqual(tileNote("interview", [{ urgency: "today" }]), { text: "1 action pour aujourd'hui", tone: "warn" });
    assert.deepEqual(tileNote("closed", [{ urgency: "overdue" }]), { text: "gardés pour l'historique", tone: "" });
  });
});

describe("la liste de l'étape : les lignes du tableau d'Entreprises", () => {
  it("l'étape choisie, l'espace courant, les candidatures seulement (l'entretien noté reste dans Entreprises)", () => {
    const sent = app("applied");
    const wish = app("saved");
    const job = app("applied");
    const { groups, statusOf } = book([
      { company: "Pinterest", title: "SWE Intern", a: sent },
      { company: "Pinterest", title: "ML Intern", a: wish },
      { company: "Stripe", title: "SWE", a: job, space: "jobs" },
      { company: "Acme", title: "Analyst", a: app("rejected") },
    ]);
    const shown = stepBook(groups, { space: "stages", step: "applied", query: "", statusOf });
    assert.deepEqual(shown.map((g) => [g.name, g.rows.map((r) => r.title)]), [["Pinterest", ["SWE Intern"]]]);
    // La synthèse reste celle de l'entreprise entière (son historique), pas celle de l'étape.
    assert.equal(shown[0].sent, 1);
    assert.equal(stepBook(groups, { space: "stages", step: "closed", query: "", statusOf })[0].rows[0].title, "Analyst");
    assert.equal(stepBook(groups, { space: "stages", step: "saved", query: "", statusOf })[0].rows[0].title, "ML Intern");
  });

  it("un filtre cherche dans toutes les étapes de l'espace (« pinterest » : ses deux lignes)", () => {
    const { groups, statusOf } = book([
      { company: "Pinterest", title: "SWE Intern", a: app("applied") },
      { company: "Pinterest", title: "ML Intern", a: app("interview") },
      { company: "Meta", title: "SWE Intern", a: app("applied") },
    ]);
    const shown = stepBook(groups, { space: "stages", step: "saved", query: "pinterest", statusOf });
    assert.deepEqual(shown.map((g) => g.rows.length), [2]);
    assert.deepEqual(stepBook(groups, { space: "stages", step: "saved", query: "swe", statusOf }).map((g) => g.name), ["Meta", "Pinterest"]);
  });

  it("une candidature que le store ne connaît plus n'est pas montrée", () => {
    const { groups } = book([{ company: "Pinterest", title: "SWE Intern", a: app("applied") }]);
    assert.deepEqual(stepBook(groups, { space: "stages", step: "applied", query: "", statusOf: () => undefined }), []);
  });
});
