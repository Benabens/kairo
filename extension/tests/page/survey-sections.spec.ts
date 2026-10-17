/**
 * L'en-tête de section voyage avec chaque question du relevé (test réel du 13/10, point 23) :
 * chez Lever, les « Prompts » d'une carte « VIDEO PROMPTS… URL » sont des champs texte comme les
 * autres — seul le titre de la carte dit qu'on y attend l'adresse d'une vidéo. Sans lui, le
 * cerveau y a écrit un texte. Fixture : tests/fixtures/lever-video-prompts.html (balisage relevé
 * sur un vrai formulaire Lever), servie à une adresse de Lever.
 */
import type { Survey } from "@kairo/lib/copilot";
import { expect, test } from "../support/kit";

const FORM = "https://jobs.lever.co/acme/e27af7ab-41fc-40c9-b31d-02c6cb1c505c/apply";
const byKey = (s: Survey) => Object.fromEntries(s.questions.map((q) => [q.key, q]));

test.beforeEach(async ({ kit }) => {
  await kit.open("lever-video-prompts.html", FORM);
});

test("chaque question porte le titre de sa carte, et le texte d'explication posé sous ce titre", async ({ kit }) => {
  const survey = (await kit.call<Survey | null>("pageSurvey"))!;
  expect(survey.provider).toBe("lever");
  const q = byKey(survey);
  // Tel que la personne le LIT : Lever affiche ses titres de carte en capitales.
  const video = "VIDEO PROMPTS - UNLISTED YOUTUBE URL — Record a short, unscripted video (90 seconds at most) for each prompt and paste its link below.";
  expect(q["cards[aaaa][field0]"]).toMatchObject({ label: "Prompt 1: Tell us about a project you are proud of", type: "input_text", group: video });
  expect(q["cards[aaaa][field1]"]).toMatchObject({ label: "Prompt 2: Why do you want to join us?", type: "textarea", group: video });
  // La carte suivante a SON titre : celui d'avant ne déborde pas sur elle.
  expect(q["cards[bbbb][field0]"].group).toBe("ADDITIONAL QUESTIONS");
  expect(q["urls[Portfolio]"].group).toBe("LINKS");
  expect(q.name.group).toBe("SUBMIT YOUR APPLICATION");
});

test("une section sans titre n'en hérite d'aucune autre", async ({ kit }) => {
  const q = byKey((await kit.call<Survey | null>("pageSurvey"))!);
  expect(q["cards[cccc][field0]"].group).toBeNull();
});

test("ce qu'un bloc voisin AFFICHE comme réponse n'entre jamais dans le relevé", async ({ kit, page }) => {
  // Une liste « maison » (valeur dans un champ caché, affichée à côté), une zone de dépôt, un
  // bouton : des parties de formulaire, pas un texte d'explication — même sans `input` visible.
  await page.evaluate(() => {
    const instructions = document.querySelector(".card-instructions")!;
    instructions.insertAdjacentHTML(
      "afterend",
      `<div class="standard-dropdown"><input type="hidden" class="dropdown-selection" value="Zurich"><span class="preview-box">Zurich-Témoin</span></div>
       <div class="file-upload"><span>cv-de-la-personne.pdf</span></div>
       <div><button type="button">Remove Zurich-Bouton</button></div>`,
    );
  });
  const survey = (await kit.call<Survey | null>("pageSurvey"))!;
  expect(JSON.stringify(survey)).not.toContain("Zurich");
  expect(JSON.stringify(survey)).not.toContain("cv-de-la-personne");
  expect(byKey(survey)["cards[aaaa][field0]"].group).toMatch(/^VIDEO PROMPTS - UNLISTED YOUTUBE URL — Record a short/);
});

test("un titre masqué n'est pas un titre, et un titre démesuré est coupé", async ({ kit, page }) => {
  await page.evaluate(() => {
    const [links, video] = [...document.querySelectorAll("h4")].filter((h) => /Links|Video/.test(h.textContent ?? ""));
    (links as HTMLElement).style.display = "none";
    video.nextElementSibling!.nextElementSibling!.textContent = "x".repeat(900);
  });
  const q = byKey((await kit.call<Survey | null>("pageSurvey"))!);
  expect(q["urls[Portfolio]"].group).toBeNull();
  expect(q["cards[aaaa][field0]"].group!.length).toBeLessThanOrEqual(400);
  expect(q["cards[aaaa][field0]"].group).toMatch(/^VIDEO PROMPTS - UNLISTED YOUTUBE URL — x+…$/);
});

test("chez Ashby, le titre de section est dans un bloc d'en-tête : il voyage aussi, avec sa description (point 40)", async ({ kit }) => {
  await kit.open("ashby-exercise.html", "https://jobs.ashbyhq.com/acme/0b5e1c8c-0000-4000-8000-000000000001/application");
  const q = byKey((await kit.call<Survey | null>("pageSurvey"))!);
  expect(q["ex-1"].group).toMatch(/^Perplexity Exercise — Before the interview process.*take 2 minutes or less/);
  // La première section n'a pas de titre : elle n'emprunte pas celui d'une autre.
  expect(q._systemfield_name.group).toBeNull();
});
