import { test } from "node:test";
import assert from "node:assert/strict";
import { agendaEntries, todayAgenda, toIcs, toMarkdown } from "../agenda/agenda.ts";
import { levierChoices, forLabels, prepLinks } from "../leviers/choices.ts";
import {
  companyList,
  deadlineTone,
  draftFromOffer,
  groupLeviers,
  levierHref,
  levierKindOfOffer,
  levierOfOffer,
  levierProblem,
  relativeDay,
  toRow,
  type Levier,
  isDay,
} from "../leviers/levier.ts";
import { LEVIER_SUGGESTIONS, draftFromSuggestion, openSuggestions } from "../leviers/suggestions.ts";
import type { InterviewTrace } from "../company-history.ts";
import { NO_APPLY, type Application, type Opportunity } from "../types.ts";

const TODAY = "2026-10-26";

const lv = (id: string, over: Partial<Levier> = {}): Levier => ({
  id: `00000000-0000-4000-8000-00000000000${id}`,
  kind: "competition",
  title: `Levier ${id}`,
  status: "doing",
  nextDay: null,
  nextWhat: null,
  opportunityId: null,
  interviewId: null,
  link: null,
  note: null,
  forCompanies: [],
  forApplications: [],
  suggestion: null,
  createdAt: "2026-10-01T08:00:00Z",
  updatedAt: "2026-10-01T08:00:00Z",
  ...over,
});

/* ------------------------------------------------------------------ */
/* La page : groupes, ordre, échéances                                 */
/* ------------------------------------------------------------------ */

test("groupés par état (en cours, pas commencés, faits, abandonnés), triés par prochaine échéance", () => {
  const groups = groupLeviers([
    lv("1", { status: "done", nextDay: "2026-10-01" }),
    lv("2", { status: "todo", title: "Zeta" }),
    lv("3", { status: "doing", nextDay: "2026-11-12" }),
    lv("4", { status: "todo", title: "Alpha" }),
    lv("5", { status: "doing", nextDay: "2026-10-28" }),
    lv("6", { status: "todo", nextDay: "2026-12-01" }),
  ]);
  assert.deepEqual(
    groups.map((g) => [g.label, g.items.map((l) => l.title)]),
    [
      ["En cours", ["Levier 5", "Levier 3"]],
      // Datés d'abord, puis les sans-date par titre.
      ["Pas commencés", ["Levier 6", "Alpha", "Zeta"]],
      ["Faits", ["Levier 1"]],
    ],
  );
});

test("la couleur d'une échéance dit quelque chose : passée, ≤ 3 j, ≤ 7 j ; rien une fois fait", () => {
  assert.equal(deadlineTone(lv("1", { nextDay: "2026-10-25" }), TODAY), "late");
  assert.equal(deadlineTone(lv("1", { nextDay: "2026-10-29" }), TODAY), "soon");
  assert.equal(deadlineTone(lv("1", { nextDay: "2026-11-02" }), TODAY), "near");
  assert.equal(deadlineTone(lv("1", { nextDay: "2026-11-20" }), TODAY), null);
  assert.equal(deadlineTone(lv("1", { nextDay: "2026-10-25", status: "done" }), TODAY), null);
  assert.equal(deadlineTone(lv("1", { nextDay: "2026-10-25", status: "dropped" }), TODAY), null);
  assert.equal(deadlineTone(lv("1"), TODAY), null);
});

test("le jour relatif en clair", () => {
  assert.equal(relativeDay("2026-10-26", TODAY), "aujourd'hui");
  assert.equal(relativeDay("2026-10-27", TODAY), "demain");
  assert.equal(relativeDay("2026-10-25", TODAY), "hier");
  assert.equal(relativeDay("2026-10-31", TODAY), "dans 5 j");
  assert.equal(relativeDay("2026-10-20", TODAY), "il y a 6 j");
});

test("l'adresse d'un levier mène à la page Leviers, ce levier déplié", () => {
  assert.equal(levierHref("abc"), "/leviers?levier=abc");
});

/* ------------------------------------------------------------------ */
/* Écriture                                                            */
/* ------------------------------------------------------------------ */

test("ce que la base refuserait est dit avant l'écriture, dans les mots de la page", () => {
  assert.equal(levierProblem(lv("1")), null);
  assert.equal(levierProblem(lv("1", { title: "  " })), "Donne un titre au levier.");
  assert.equal(levierProblem(lv("1", { link: "javascript:alert(1)" })), "Lien invalide : l'adresse commence par https://.");
  assert.equal(levierProblem(lv("1", { nextDay: "26/10/2026" })), "Date invalide.");
  assert.equal(levierProblem(lv("1", { id: "pas-un-id" })), "Levier introuvable.");
  assert.equal(levierProblem(lv("1", { suggestion: "Pas Une Clé" })), "Suggestion inconnue.");
  assert.equal(levierProblem(lv("1", { forApplications: ["x"] })), "Candidature introuvable.");
  assert.match(levierProblem(lv("1", { forCompanies: Array.from({ length: 21 }, (_, i) => `E${i}`) })) ?? "", /20 entreprises/);
});

test("sert pour : les entreprises rognées, sans doublon de casse ni d'accent, 20 au plus", () => {
  assert.deepEqual(companyList(["  Société Générale ", "societe generale", "", "IMC", "imc"]), ["Société Générale", "IMC"]);
  assert.equal(companyList(Array.from({ length: 30 }, (_, i) => `E${i}`)).length, 20);
});

test("la ligne écrite : un lien Kairo au plus (l'offre gagne), textes vides en null", () => {
  const row = toRow(lv("1", { opportunityId: "o", interviewId: "i", nextWhat: "  ", note: " ", link: "ftp://x", forApplications: ["a", "a"] }));
  assert.equal(row.opportunity_id, "o");
  assert.equal(row.interview_id, null);
  assert.equal(row.next_what, null);
  assert.equal(row.note, null);
  assert.equal(row.link, null);
  assert.deepEqual(row.for_applications, ["a"]);
});

/* ------------------------------------------------------------------ */
/* Depuis une offre, depuis une suggestion                             */
/* ------------------------------------------------------------------ */

const offer = (over: Partial<Opportunity> = {}) =>
  ({ id: "op-029", space: "programmes", kind: "hackathon", title: "Défi Nordlys", company: "Nordlys", url: "https://example.org/defi", deadline: null, ...over }) as Opportunity;

test("un hackathon devient une compétition en un clic ; une bourse, un programme de recherche ou un stage, non", () => {
  assert.equal(levierKindOfOffer("hackathon"), "competition");
  // Un programme de recherche d'été est une candidature : un levier s'y LIE, il ne le devient pas.
  assert.equal(levierKindOfOffer("research_program"), null);
  assert.equal(levierKindOfOffer("scholarship"), null);
  assert.equal(levierKindOfOffer("internship"), null);
  const d = draftFromOffer(offer());
  assert.ok(d);
  assert.equal(d.kind, "competition");
  assert.equal(d.status, "todo");
  assert.equal(d.opportunityId, "op-029");
  assert.equal(d.link, "https://example.org/defi");
  // Rien n'est recopié de l'offre au-delà de son nom et de son annonce : pas de date, pas d'entreprise.
  assert.equal(d.nextDay, null);
  assert.deepEqual(d.forCompanies, []);
  assert.equal(draftFromOffer(offer({ kind: "scholarship" })), null);
});

test("la fiche sait si l'offre est déjà un levier", () => {
  const list = [lv("1", { opportunityId: "op-029" })];
  assert.equal(levierOfOffer(list, "op-029")?.id, list[0].id);
  assert.equal(levierOfOffer(list, "op-030"), null);
  assert.equal(levierOfOffer(null, "op-029"), null);
});

test("suggestions curées : clé stable, page officielle en https, aucune date écrite", () => {
  const keys = LEVIER_SUGGESTIONS.map((s) => s.key);
  assert.equal(new Set(keys).size, keys.length);
  for (const s of LEVIER_SUGGESTIONS) {
    assert.match(s.key, /^[a-z0-9][a-z0-9-]{0,59}$/);
    assert.match(s.url, /^https:\/\/[^\s]+$/);
    assert.match(s.checked, /^\d{4}-\d{2}-\d{2}$/);
    // Ni jour, ni mois, ni année : une date se lit sur la page officielle, elle n'est pas écrite ici.
    assert.doesNotMatch(s.about, /\b(19|20)\d{2}\b|\b\d{1,2}\s*(janv|févr|mars|avr|mai|juin|juil|août|sept|oct|nov|déc|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i);
    assert.equal(levierProblem({ id: "00000000-0000-4000-8000-000000000001", ...draftFromSuggestion(s) }), null);
  }
  for (const wanted of ["imc-prosperity", "jane-street-puzzles", "kaggle", "icpc", "project-euler"]) assert.ok(keys.includes(wanted), wanted);
});

test("une suggestion ajoutée ne revient pas", () => {
  const left = openSuggestions([lv("1", { suggestion: "kaggle" }), lv("2")]);
  assert.ok(!left.some((s) => s.key === "kaggle"));
  assert.equal(left.length, LEVIER_SUGGESTIONS.length - 1);
});

/* ------------------------------------------------------------------ */
/* Ce que le levier vise                                               */
/* ------------------------------------------------------------------ */

const app = (o: Opportunity, status: Application["status"] = "applied"): Application =>
  ({ id: `app-${o.id}`, opportunityId: o.id, status, appliedAt: null, lastContactAt: null, nextAction: null, nextActionDate: null, notes: null, ...NO_APPLY }) as Application;

test("les choix viennent de ce que le compte a déjà : candidatures, programmes suivis, entretiens, cibles", () => {
  const stage = offer({ id: "op-1", space: "stages", kind: "internship", title: "Stage quant", company: "Fjord Trading" });
  const hack = offer({ id: "op-2" });
  const ignored = offer({ id: "op-3", space: "stages", kind: "internship", title: "Stage ignoré", company: "Ignorée SA" });
  const interview: InterviewTrace = { id: "iv-1", applicationId: null, company: "fjord trading", role: null, title: "Test en ligne", kind: "online_test", heldOn: "2026-10-02", platform: null, outcome: "pending" };
  const c = levierChoices({
    applications: { "op-1": app(stage), "op-2": app(hack, "saved"), "op-3": app(ignored, "ignored") },
    opportunities: { "op-1": stage, "op-2": hack, "op-3": ignored },
    interviews: [interview],
    targets: [{ company: "Nordlys", tier: 1, names: [] }],
  });
  // Une entreprise une fois, quelle que soit sa casse ; l'ignorée n'y est pas.
  assert.deepEqual(c.companies, ["Fjord Trading", "Nordlys"]);
  assert.deepEqual(c.applications.map((x) => x.label), ["Fjord Trading — Stage quant", "Nordlys — Défi Nordlys"]);
  assert.deepEqual(c.programmes.map((x) => x.id), ["op-2"]);
  assert.equal(c.interviews[0].id, "iv-1");
  // Une candidature supprimée depuis n'est plus nommée.
  assert.deepEqual(forLabels({ forCompanies: ["IMC"], forApplications: ["app-op-1", "app-disparue"] }, c), ["IMC", "Fjord Trading — Stage quant"]);
});

test("sert pour → les fiches de Préparation des entreprises du catalogue, par nom exact, une fois", () => {
  assert.deepEqual(prepLinks(["Optiver", "optiver", "Nordlys Capital", "IMC"]), [
    { name: "Optiver", href: "/entrainement/preparation/optiver" },
    { name: "IMC", href: "/entrainement/preparation/imc" },
  ]);
  // Jamais par ressemblance.
  assert.deepEqual(prepLinks(["Optiverse"]), []);
});

/* ------------------------------------------------------------------ */
/* Agenda : la même fonction que les autres échéances                  */
/* ------------------------------------------------------------------ */

const leviers = [
  lv("1", { title: "IMC Prosperity", nextDay: "2026-10-28", nextWhat: "Rendre le round 2", link: "https://prosperity.imc.com/" }),
  lv("2", { title: "Calcul mental", kind: "test_prep", status: "todo", nextDay: "2026-10-27" }),
  lv("3", { title: "Fait", status: "done", nextDay: "2026-10-27" }),
  lv("4", { title: "Abandonné", status: "dropped", nextDay: "2026-10-27" }),
  lv("5", { title: "Sans date", nextWhat: "Un jour" }),
];

test("un levier pas commencé ou en cours, daté, est une ligne de l'agenda ; fait, abandonné ou sans date, non", () => {
  const entries = agendaEntries({ echeances: [], deadlines: [], reminders: [], leviers, today: TODAY });
  assert.deepEqual(
    entries.map((x) => [x.id, x.origin, x.label, x.title, x.company, x.day]),
    [
      [`lv-${leviers[1].id}`, "levier", "Préparation de test", "Calcul mental", null, "2026-10-27"],
      [`lv-${leviers[0].id}`, "levier", "Compétition", "Rendre le round 2", "IMC Prosperity", "2026-10-28"],
    ],
  );
  assert.deepEqual(entries[1].open, { type: "levier", id: leviers[0].id });
  assert.equal(entries[1].link, "https://prosperity.imc.com/");
});

test("Aujourd'hui ouvre le levier ; la liste pour un agent et le .ics le disent", () => {
  const entries = agendaEntries({ echeances: [], deadlines: [], reminders: [], leviers, today: TODAY });
  const items = todayAgenda(entries, TODAY, 12);
  assert.deepEqual(items[1].open, { type: "levier", id: leviers[0].id });
  assert.equal(items[1].kind, "event");
  assert.match(toMarkdown(entries, TODAY), /- Compétition : Rendre le round 2 — IMC Prosperity · https:\/\/prosperity\.imc\.com\//);
  const ics = toIcs(entries, "20261026T080000Z");
  assert.match(ics, /SUMMARY:Compétition : Rendre le round 2 — IMC Prosperity/);
  assert.match(ics, /DTSTART;VALUE=DATE:20261028/);
});

test("sans leviers (migration absente), l'agenda est celui d'avant", () => {
  assert.deepEqual(agendaEntries({ echeances: [], deadlines: [], reminders: [], today: TODAY }), []);
});

test("un jour qui n'existe pas (31 février) est refusé avant la base", () => {
  assert.equal(isDay("2026-02-28"), true);
  assert.equal(isDay("2028-02-29"), true);
  assert.equal(isDay("2026-02-29"), false);
  assert.equal(isDay("2026-02-31"), false);
  assert.equal(isDay("2026-13-01"), false);
});
