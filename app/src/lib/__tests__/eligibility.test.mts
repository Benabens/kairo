/**
 * Éligibilité dans la fiche — fonctions pures, sans réseau : ce que la base rend
 * (`fit_verdict`, `fit_gaps`, `fit_checked_at`, écrits par `scraper/fit.py`) devient ce que
 * la fiche affiche. Rien n'est inventé : pas de verdict lu, pas de bloc.
 * Lancer : `npm test`.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const { parseEligibility, splitGaps, eligibilityLede, VERDICT_LABEL, STATUS_LABEL } = await import("../eligibility");

function gap(over: Record<string, unknown> = {}) {
  return {
    categorie: "niveau", exigence: "Niveau d'études : Master minimum", statut: "manquant",
    citation: "You are enrolled in a Master's programme.", dur: true, bloquant: false,
    note: "toi : Bachelor", preavis: true, niveau: "a_risque",
    ...over,
  };
}

function row(over: Record<string, unknown> = {}) {
  return { fit_verdict: "a_risque", fit_gaps: [gap()], fit_checked_at: "2026-10-12T08:31:00+00:00", ...over };
}

describe("parseEligibility : ce que la base rend, jamais plus", () => {
  it("une annonce jamais analysée n'a pas d'éligibilité", () => {
    assert.equal(parseEligibility({ fit_verdict: null, fit_gaps: null, fit_checked_at: null }), null);
    assert.equal(parseEligibility(null), null);
  });

  it("un verdict inconnu n'est pas traduit en autre chose", () => {
    assert.equal(parseEligibility(row({ fit_verdict: "bloquant" })), null);
  });

  it("un verdict et ses écarts, avec la phrase de l'annonce", () => {
    assert.deepEqual(parseEligibility(row()), {
      verdict: "a_risque",
      checkedAt: "2026-10-12T08:31:00+00:00",
      gaps: [{
        requirement: "Niveau d'études : Master minimum", status: "manquant", level: "a_risque",
        quote: "You are enrolled in a Master's programme.", note: "toi : Bachelor",
      }],
    });
  });

  it("un écart d'avant le verdict à trois niveaux se lit sur ses anciens drapeaux", () => {
    const old = (flags: Record<string, unknown>) =>
      parseEligibility(row({ fit_gaps: [gap({ niveau: undefined, preavis: false, ...flags })] }))!.gaps[0].level;
    assert.equal(old({ bloquant: true }), "hors_cible");
    assert.equal(old({ preavis: true }), "a_risque");
    assert.equal(old({}), "ok");
  });

  it("un public restreint (WISER) s'affiche comme n'importe quel écart « à vérifier », phrase citée", () => {
    const quote = "Be 2nd or 3rd year female Bachelor’s students at the time of application";
    const found = parseEligibility(row({
      fit_gaps: [gap({
        categorie: "public", exigence: "Réservé à un public précis (voir la phrase de la page)",
        statut: "partiel", citation: quote, niveau: "a_risque",
        note: "réservé à un public que Kairo ne connaît pas : à vérifier sur la page",
      })],
    }));
    assert.deepEqual(found!.gaps, [{
      requirement: "Réservé à un public précis (voir la phrase de la page)", status: "partiel",
      level: "a_risque", quote, note: "réservé à un public que Kairo ne connaît pas : à vérifier sur la page",
    }]);
    assert.equal(splitGaps(found!).open.length, 1);
  });

  it("une ligne illisible est laissée de côté, le verdict reste", () => {
    const found = parseEligibility(row({ fit_gaps: [null, "x", { exigence: "" }, gap({ statut: "??" }), gap()] }));
    assert.equal(found!.gaps.length, 1);
    assert.equal(parseEligibility(row({ fit_gaps: "pas une liste" }))!.gaps.length, 0);
  });
});

describe("splitGaps : ce qui se discute d'abord, ce qui est rempli ensuite", () => {
  it("hors cible avant à risque, l'ordre de la base gardé à égalité", () => {
    const e = parseEligibility(row({
      fit_verdict: "hors_cible",
      fit_gaps: [
        gap({ exigence: "A", niveau: "ok", statut: "acquis" }),
        gap({ exigence: "B", niveau: "a_risque" }),
        gap({ exigence: "C", niveau: "hors_cible" }),
        gap({ exigence: "D", niveau: "a_risque" }),
      ],
    }))!;
    const { open, met } = splitGaps(e);
    assert.deepEqual(open.map((g) => g.requirement), ["C", "B", "D"]);
    assert.deepEqual(met.map((g) => g.requirement), ["A"]);
  });
});

describe("eligibilityLede : une phrase, accordée", () => {
  const withGaps = (verdict: string, levels: string[]) =>
    parseEligibility(row({ fit_verdict: verdict, fit_gaps: levels.map((niveau, i) => gap({ exigence: `E${i}`, niveau })) }))!;

  it("rien à signaler", () => {
    assert.equal(eligibilityLede(withGaps("ok", ["ok", "ok"])), "Rien dans l'annonce ne t'empêche de postuler.");
  });
  it("à risque : le nombre de points, au singulier comme au pluriel", () => {
    assert.equal(eligibilityLede(withGaps("a_risque", ["a_risque", "ok"])), "1 point se discute : tu peux postuler, en le sachant.");
    assert.equal(eligibilityLede(withGaps("a_risque", ["a_risque", "a_risque"])), "2 points se discutent : tu peux postuler, en le sachant.");
  });
  it("hors cible : ce que l'annonce pose, sans dire que l'offre est écartée", () => {
    assert.equal(eligibilityLede(withGaps("hors_cible", ["hors_cible"])), "1 condition de l'annonce n'est pas remplie par ton profil.");
    assert.equal(eligibilityLede(withGaps("hors_cible", ["hors_cible", "hors_cible", "a_risque"])), "2 conditions de l'annonce ne sont pas remplies par ton profil.");
  });
  it("un verdict sans écart lisible reste une phrase vraie", () => {
    assert.equal(eligibilityLede(withGaps("hors_cible", [])), "Une condition de l'annonce n'est pas remplie par ton profil.");
    assert.equal(eligibilityLede(withGaps("a_risque", [])), "Un point se discute : tu peux postuler, en le sachant.");
  });
});

describe("libellés", () => {
  it("les trois verdicts et les trois états ont leur mot", () => {
    assert.deepEqual(VERDICT_LABEL, { ok: "Rien ne bloque", a_risque: "À risque", hors_cible: "Hors cible" });
    assert.deepEqual(STATUS_LABEL, { acquis: "Rempli", partiel: "En partie", manquant: "Manquant" });
  });
});
