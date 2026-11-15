/**
 * Programmes de recherche côté app — fonctions pures : lire ce que le catalogue tient d'un
 * programme (`requirements.research`, écrit par `scraper/research_programs.py`), le dire
 * (date limite, financement, dossier académique), ranger et filtrer la page Labos, nettoyer ce
 * que le compte déclare de ses études. L'éligibilité elle-même est calculée par le scraper
 * (`scoring/eligibility.py`) ; ici on prouve que l'app parle le même vocabulaire.
 * Lancer : `npm test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const {
  ACADEMIC_LABEL,
  FUNDING_LABEL,
  RESEARCH_VERDICT_LABEL,
  cleanCitizenships,
  cleanSchool,
  cleanStudyYear,
  deadlineLine,
  normName,
  parseResearch,
  recognizeSchool,
  shownPrograms,
  studiesChanged,
  studiesMissing,
  studiesWithHeadline,
} = await import("../research");

const scraper = (file: string) => readFileSync(new URL(`../../../../scraper/${file}`, import.meta.url), "utf8");

const READ = {
  research: {
    v: 1,
    text_hash: "abc",
    read_at: "2026-10-26T06:00:00+00:00",
    deadline: { date: "2027-01-15", quote: "Applications close on 15 January 2027." },
    period: { starts: "2027-06-15", ends: "2027-08-21", weeks: 10, quote: "The programme runs from June 15 to August 21, 2027." },
    funding: { value: "stipend", quote: "Fellows receive a monthly stipend of CHF 1,800." },
    academic: [{ kind: "recommendation_letters", quote: "Two letters of recommendation are required." }],
    conditions: [{ kind: "open", quote: "Open to students from all universities." }],
    dropped: [],
  },
};

describe("ce que le catalogue tient d'un programme", () => {
  it("se lit tel que le scraper l'écrit", () => {
    const r = parseResearch(READ);
    assert.ok(r);
    assert.equal(r.deadline?.quote, "Applications close on 15 January 2027.");
    assert.equal(r.funding?.value, "stipend");
    assert.equal(r.period?.weeks, 10);
    assert.deepEqual(r.academic.map((a) => a.kind), ["recommendation_letters"]);
    assert.equal(r.readAt, "2026-10-26T06:00:00+00:00");
  });

  it("pas encore lu, ou mal formé : rien n'est inventé", () => {
    assert.equal(parseResearch(null), null);
    assert.equal(parseResearch({ study_level: { min: "msc" } }), null);
    const odd = parseResearch({ research: { funding: { value: "free money", quote: "x" }, academic: [{ kind: "tattoo", quote: "y" }] } });
    assert.ok(odd);
    assert.equal(odd.funding, null);
    assert.deepEqual(odd.academic, []);
  });

  it("les libellés couvrent les valeurs du scraper", () => {
    const read = scraper("research_read.py");
    for (const value of Object.keys(FUNDING_LABEL)) assert.ok(read.includes(`"${value}"`), value);
    for (const kind of Object.keys(ACADEMIC_LABEL)) assert.ok(read.includes(`"${kind}"`), kind);
    // Le verdict s'écrit sous les colonnes de l'éligibilité des annonces (FIT_VERDICT).
    const el = scraper("scoring/eligibility.py");
    assert.match(el, /ELIGIBLE: "ok", A_VERIFIER: "a_risque", NON_ELIGIBLE: "hors_cible"/);
    assert.deepEqual(RESEARCH_VERDICT_LABEL, { ok: "Éligible", a_risque: "À vérifier", hors_cible: "Non éligible" });
  });
});

describe("la date limite, telle qu'on la dit", () => {
  const today = "2026-10-26";
  it("à venir : le jour et le compte à rebours", () => {
    assert.equal(deadlineLine("2027-01-15", parseResearch(READ), today), "15 janv. 2027 · dans 81 j");
  });
  it("une édition passée n'est pas une date limite", () => {
    const past = parseResearch({ research: { deadline: { date: null, past: "2026-02-01", quote: "Deadline 1 February 2026." } } });
    assert.equal(deadlineLine(null, past, today), "Close depuis le 1 févr. 2026 · prochaine date pas encore publiée");
  });
  it("citée sans date lisible, ou jamais dite", () => {
    const undated = parseResearch({ research: { deadline: { date: null, quote: "Deadline: March 1" } } });
    assert.equal(deadlineLine(null, undated, today), "Date à vérifier sur la page");
    assert.equal(deadlineLine(null, parseResearch({ research: {} }), today), "Non publiée");
    assert.equal(deadlineLine(null, null, today), "Date à vérifier sur la page officielle");
  });
});

describe("la page Labos", () => {
  const p = (id: string, verdict: string | null, deadline: string | null, score: number | null) => ({ id, verdict, deadline, score });
  const rows = [p("a", "hors_cible", "2026-12-01", 90), p("b", "ok", "2027-02-01", 70), p("c", "a_risque", null, 80), p("d", "ok", "2026-11-15", 60)];

  it("par date limite : la plus proche d'abord, les inconnues à la fin, les passées après", () => {
    assert.deepEqual(shownPrograms(rows, { sort: "deadline", eligibleOnly: false }, "2026-10-26").map((r) => r.id), ["d", "a", "b", "c"]);
  });
  it("par note : la meilleure d'abord", () => {
    assert.deepEqual(shownPrograms(rows, { sort: "score", eligibleOnly: false }, "2026-10-26").map((r) => r.id), ["a", "c", "b", "d"]);
  });
  it("« éligibles seulement » : ce que la page ouvre à ton profil, rien d'autre", () => {
    assert.deepEqual(shownPrograms(rows, { sort: "deadline", eligibleOnly: true }, "2026-10-26").map((r) => r.id), ["d", "b"]);
  });
});

describe("ce que le compte déclare de ses études", () => {
  it("l'école : nettoyée, bornée", () => {
    assert.equal(cleanSchool("  EPFL   Lausanne "), "EPFL Lausanne");
    assert.equal(cleanSchool("x".repeat(200)).length, 160);
  });
  it("les nationalités : des codes, cinq au plus, sans doublon", () => {
    assert.deepEqual(cleanCitizenships(["fr", "FR", "il", "France", "US", "GB", "DE", "IT"]), ["FR", "IL", "US", "GB", "DE"]);
  });
  it("l'année : 1 à 8, sinon rien", () => {
    assert.equal(cleanStudyYear(2), 2);
    assert.equal(cleanStudyYear(0), null);
    assert.equal(cleanStudyYear(9), null);
    assert.equal(cleanStudyYear(null), null);
  });
  it("ce qui manque pour que l'éligibilité se lise", () => {
    assert.deepEqual(studiesMissing({ school: "", schoolCountry: null, citizenships: [], studyYear: null }), ["ton école", "ton pays d'inscription", "ta nationalité", "ton année d'études"]);
    assert.deepEqual(studiesMissing({ school: "EPFL", schoolCountry: "CH", citizenships: ["FR"], studyYear: 2 }), []);
    assert.deepEqual(
      studiesWithHeadline({ school: "", schoolCountry: null, citizenships: [], studyYear: null }, "BA3 EPFL — recherche stage"),
      { school: "EPFL", schoolCountry: "CH", citizenships: [], studyYear: 3 },
    );
  });
});

describe("l'école déclarée, reconnue comme le scraper la reconnaît", () => {
  it("même forme comparable que `norm_name`", () => {
    assert.equal(normName("  École polytechnique fédérale de Lausanne "), "ecole polytechnique federale de lausanne");
    assert.equal(normName("Technion – Israel Institute of Technology"), "technion israel institute of technology");
  });
  it("par égalité à un nom du registre, jamais par ressemblance", () => {
    assert.equal(recognizeSchool("epfl")?.id, "epfl");
    assert.equal(recognizeSchool("Ecole Polytechnique Federale de Lausanne")?.id, "epfl");
    assert.equal(recognizeSchool("EPFL (Lausanne)"), null);
    assert.equal(recognizeSchool(""), null);
  });
  it("un changement d'études qui compte demande un recalcul ; l'ordre et la casse non", () => {
    const s = { school: "EPFL", schoolCountry: "CH", citizenships: ["FR", "IL"], studyYear: 2 };
    assert.equal(studiesChanged(s, { ...s, citizenships: ["IL", "FR"], school: "epfl" }), false);
    assert.equal(studiesChanged(s, { ...s, studyYear: 3 }), true);
    assert.equal(studiesChanged(s, { ...s, citizenships: ["FR"] }), true);
  });
});
