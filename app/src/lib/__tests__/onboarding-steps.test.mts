/**
 * Accueil en étapes — fonctions pures : reprise à l'étape suivante, morceau de profil fondu
 * dans l'existant, phrase composée des seules réponses, faits tirés d'un CV par des règles
 * (chaque fait cite sa ligne ; rien de deviné, rien de l'en-tête).
 * Lancer : `npm test`.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const { applyOnboardingPatch, composeHeadline, nextScreen, onboardingCookie, previousScreen, resumeScreen, resumeSpaces } =
  await import("../onboarding");
const { factsFromCv } = await import("../onboarding-cv");
const { linesFromText, splitCv } = await import("../cv/split");
const { EMPTY_PROFILE } = await import("../data");

describe("accueil : étapes et reprise", () => {
  it("reprend à l'étape qui suit la dernière passée", () => {
    assert.equal(resumeScreen(undefined), "cv");
    assert.equal(resumeScreen("n'importe quoi"), "cv");
    assert.equal(resumeScreen(onboardingCookie("cv", [])), "parcours");
    assert.equal(resumeScreen(onboardingCookie("connecter", ["stages"])), "fin");
  });

  it("le repère d'un autre compte ne sert pas : on repart du début", () => {
    const alice = "aaaaaaaa-1111-4111-8111-111111111111";
    const bob = "bbbbbbbb-2222-4222-8222-222222222222";
    const cookie = onboardingCookie("connecter", ["stages"], alice);
    assert.equal(resumeScreen(cookie, alice), "fin");
    assert.equal(resumeScreen(cookie, bob), "cv");
    assert.deepEqual(resumeSpaces(cookie, bob), []);
    assert.deepEqual(resumeSpaces(cookie, alice), ["stages"]);
  });

  it("relit les espaces cochés, et rien d'autre", () => {
    assert.deepEqual(resumeSpaces(onboardingCookie("cherche", ["stages", "programmes"])), ["stages", "programmes"]);
    assert.deepEqual(resumeSpaces("cherche|stages,<script>,jobs"), ["stages", "jobs"]);
  });

  it("avance et recule dans l'ordre", () => {
    assert.equal(nextScreen("cv"), "parcours");
    assert.equal(previousScreen("cv"), null);
    assert.equal(previousScreen("fin"), "connecter");
  });
});

describe("accueil : une étape enregistre son morceau", () => {
  const base = { ...EMPTY_PROFILE, keywords: ["python"], studyLevel: "bsc" as const };

  it("garde le reste du profil et ne finit pas l'accueil", () => {
    const got = applyOnboardingPatch(base, { locations: ["Zurich"] });
    assert.equal(got.ok, true);
    if (!got.ok) return;
    assert.deepEqual(got.profile.keywords, ["python"]);
    assert.equal(got.profile.studyLevel, "bsc");
    assert.deepEqual(got.profile.locations, ["Zurich"]);
    assert.equal(got.profile.onboarded, false);
  });

  it("refuse ce que la fin refuserait", () => {
    assert.equal(applyOnboardingPatch(base, { maxFullTimeMonths: "40" }).ok, false);
    assert.equal(applyOnboardingPatch(base, { headline: "trop court" }).ok, false);
  });
});

describe("accueil : la phrase composée des réponses", () => {
  it("ne dit que ce qui a été répondu", () => {
    const got = composeHeadline({
      spaces: ["stages"],
      keywords: ["Machine learning", "Data science"],
      earliestStart: "2027-02",
      maxFullTimeMonths: "6",
      locations: ["Zurich", "Lausanne"],
    });
    assert.equal(got, "Stage en Machine learning et Data science, à partir de février 2027, 6 mois au plus, à Zurich ou Lausanne.");
  });

  it("reste vide quand les réponses ne suffisent pas", () => {
    assert.equal(composeHeadline({ spaces: [], keywords: [], earliestStart: "", maxFullTimeMonths: "", locations: [] }), "");
  });
});

describe("accueil : ce que Kairo lit dans un CV", () => {
  const cv = [
    "Camille Martin",
    "camille.martin@example.com · +41 79 000 00 00",
    "",
    "FORMATION",
    "EPFL, Bachelor en Systèmes de communication, 2025 – 2028",
    "Lycée Kléber, Baccalauréat général, mention très bien, 2025",
    "",
    "EXPÉRIENCE",
    "Stage d'été, Exemple SA, Lausanne, 2026",
    "",
    "COMPÉTENCES",
    "Programmation : Python, C++, Java, SQL",
    "Outils : Git, Docker, LaTeX",
    "",
    "LANGUES",
    "Français (natif), Anglais (C1), Allemand (B1)",
  ].join("\n");
  const facts = factsFromCv(splitCv(linesFromText(cv)));

  it("prend le plus haut niveau d'études, avec sa ligne", () => {
    assert.equal(facts.studyLevel?.value, "bsc");
    assert.match(facts.studyLevel?.line ?? "", /Bachelor/);
  });

  it("lit les langues, sans les niveaux", () => {
    assert.deepEqual(facts.languages.map((l) => l.value), ["fr", "en", "de"]);
  });

  it("lit les compétences, sans langue ni étiquette", () => {
    const skills = facts.skills.map((s) => s.value);
    for (const skill of ["Python", "C++", "SQL", "Git", "Docker"]) assert.ok(skills.includes(skill), skill);
    assert.ok(!skills.some((s) => /fran|anglais|programmation|outils/i.test(s)), skills.join(", "));
  });

  it("ne lit jamais l'en-tête (nom, contact)", () => {
    const all = [facts.studyLevel?.line, ...facts.languages.map((l) => l.line), ...facts.skills.map((s) => s.line)].join(" ");
    assert.doesNotMatch(all, /Camille|example\.com|\+41/);
  });

  it("ne devine rien quand le CV ne dit rien", () => {
    const empty = factsFromCv(splitCv(linesFromText("Camille Martin\n\nEXPÉRIENCE\nCaissière, 2024")));
    assert.equal(empty.studyLevel, null);
    assert.deepEqual(empty.languages, []);
    assert.deepEqual(empty.skills, []);
  });

  it("un master l'emporte sur le bachelor", () => {
    const got = factsFromCv(splitCv(linesFromText("Nom\n\nEDUCATION\nETH Zürich, MSc Computer Science, 2027\nEPFL, BSc, 2025")));
    assert.equal(got.studyLevel?.value, "msc");
  });
});

describe("« Ton profil » sur Aujourd'hui", async () => {
  const { checklistItems, checklistSummary } = await import("../profile-checklist");
  it("une ligne par réponse, celles qu'on ne sait pas lire ne sont pas montrées", () => {
    const items = checklistItems({ profile: EMPTY_PROFILE, targets: 0, cv: null, gmail: null, claude: false });
    assert.deepEqual(
      items.map((i) => i.key),
      ["parcours", "cherche", "quand", "ou", "entreprises", "claude"],
    );
    assert.ok(items.every((i) => !i.done));
    assert.equal(items.find((i) => i.key === "claude")?.href, "https://kairocareer.app/fr/mcp");
    assert.equal(checklistSummary(items), "0 sur 6 renseigné");
  });
  it("coche ce qui est renseigné et mène à Réglages pour le reste", () => {
    const profile = { ...EMPTY_PROFILE, keywords: ["Machine learning"], worldwide: true, studyLevel: "bsc" as const, languages: ["fr"] };
    const items = checklistItems({ profile, targets: 2, cv: true, gmail: false, claude: true });
    const done = items.filter((i) => i.done).map((i) => i.key);
    assert.deepEqual(done, ["cv", "parcours", "cherche", "ou", "entreprises", "claude"]);
    assert.equal(items.find((i) => i.key === "gmail")?.href, "/reglages#courrier");
    assert.equal(items.find((i) => i.key === "quand")?.href, "/reglages#ou-travailler");
    assert.equal(checklistSummary(items), "6 sur 8 renseignés");
  });
});
