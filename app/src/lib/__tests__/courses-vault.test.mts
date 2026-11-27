import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { obsidianUrl, parseInterviewNote, parseProjectNote, parseSubjectNote } from "../courses/vault.ts";

/** Le vrai vault de Ben, quand il est sur la machine (jamais en CI : ces tests sont alors sautés). */
const VAULT_ROOT = join(homedir(), "Library/Mobile Documents/iCloud~md~obsidian/Documents/Brain");
const CARRIERE = join(VAULT_ROOT, "Carrière");
const real = (rel: string) => {
  const p = join(CARRIERE, rel);
  return existsSync(p) ? readFileSync(p, "utf8") : null;
};
const skipReal = (rel: string) => (real(rel) === null ? "vault absent de cette machine" : false);
const realCv = (name: string) => {
  const p = join(VAULT_ROOT, "CV", name);
  return existsSync(p) ? readFileSync(p, "utf8") : null;
};

/** Le format d'une note de sujet, réduit (même structure que les vraies). */
const SUBJECT = `---
type: sujet
domaine: IA / LLM
tags: [carriere, sujet]
---

# RAG (retrieval-augmented generation)

> [!info] Mon cours, avec mes mots.

## Ce que j'en comprends
*À écrire moi-même : le pipeline de bout en bout.*

Le retrieval cherche les **passages** utiles ; la génération répond avec.

-

## Ce que j'en ai fait
- **Biosynex** : assistant RAG interne en conception.

## Questions rencontrées en entretien
Source : [[2026-11-24 — D ONE (RAG)]].

### 1. Décris l'architecture de ton RAG ^q-rag-01
*D ONE, 24/11, « can you give me some details about the architecture? »*
- **J'ai répondu** : SharePoint → Graph API → chunks.
- **Ce qui manquait** : dire d'emblée que c'est en conception.
- **Ma version** :

### 2. Une page est mise à jour : que fais-tu dans l'index ? ^q-rag-02
*D ONE, 24/11, « how do you do the change data capture? »* — avec un exemple.
- **J'ai dit** : « je ne sais pas exactement ».
- **Ce qui manquait** :
	- **Microsoft Graph delta query** : on garde le \`deltaLink\`.
	- Des **métadonnées** à côté du vecteur.
- **Ma version** : je détecte le changement par la source,
  puis je réindexe par document_id.

### 3. As-tu des questions pour moi ? ^q-fit-03
*D ONE, 24/11*
- **J'ai répondu** : non.

## À creuser
- RRF à la main.
`;

test("une note de sujet : son sujet (clé de compétence), son titre et son cours (« Ce que j'en comprends »)", () => {
  const note = parseSubjectNote("Sujets/RAG.md", SUBJECT);
  assert.equal(note.subject, "rag");
  assert.equal(note.label, "RAG (retrieval-augmented generation)");
  // La consigne du modèle (« À écrire moi-même… ») et les puces vides ne sont pas le cours.
  assert.equal(note.course, "Le retrieval cherche les **passages** utiles ; la génération répond avec.");
});

test("un cours encore vide (consigne du modèle et puce vide seulement) n'est pas un cours", () => {
  const md = SUBJECT.replace("Le retrieval cherche les **passages** utiles ; la génération répond avec.\n", "");
  assert.equal(parseSubjectNote("Sujets/RAG.md", md).course, null);
});

test("chaque question d'entretien : son bloc, son titre sans numéro, la citation, ce qui manquait, ma version", () => {
  const [q1, q2, q3] = parseSubjectNote("Sujets/RAG.md", SUBJECT).questions;
  assert.deepEqual(q1, {
    block: "q-rag-01",
    title: "Décris l'architecture de ton RAG",
    quote: "can you give me some details about the architecture?",
    answered: "SharePoint → Graph API → chunks.",
    missing: ["dire d'emblée que c'est en conception."],
    myVersion: null,
  });
  assert.equal(q2.block, "q-rag-02");
  assert.equal(q2.quote, "how do you do the change data capture?");
  assert.equal(q2.answered, "« je ne sais pas exactement ».");
  // Les sous-puces sont les points ; le gras de Markdown part (l'app les montre en texte).
  assert.deepEqual(q2.missing, ["Microsoft Graph delta query : on garde le `deltaLink`.", "Des métadonnées à côté du vecteur."]);
  assert.equal(q2.myVersion, "je détecte le changement par la source,\npuis je réindexe par document_id.");
  assert.deepEqual(q3, { block: "q-fit-03", title: "As-tu des questions pour moi ?", quote: null, answered: "non.", missing: [], myVersion: null });
});

test("le lien Obsidian ouvre la note au bloc près (Advanced URI), chemin encodé", () => {
  assert.equal(
    obsidianUrl("Brain", "Carrière/Sujets/Fit & motivation.md", "q-fit-01"),
    "obsidian://adv-uri?vault=Brain&filepath=Carri%C3%A8re%2FSujets%2FFit%20%26%20motivation.md&block=q-fit-01",
  );
  assert.equal(obsidianUrl("Brain", "Carrière/Sujets/RAG.md"), "obsidian://adv-uri?vault=Brain&filepath=Carri%C3%A8re%2FSujets%2FRAG.md");
});

test("une note d'entretien : entreprise, date, tour, poste, durée, et les blocs de ses questions", () => {
  const md = `---
type: entretien
entreprise: D ONE
date: 2026-11-24
tour: 1 — vibe check
poste: Stage — évaluation de systèmes RAG (R&D)
duree_min: 41
sujets: ["[[RAG]]", "[[Fit & motivation]]"]
---

# D ONE — entretien du 24/11/2026 (RAG)

| # | Question | Où elle est rangée | Verdict |
|---|---|---|---|
| 1 | Présente-toi | [[Fit & motivation#^q-fit-01]] | 🟡 |
| 3 | Architecture de ton RAG | [[RAG#^q-rag-01]] | 🟡 |
`;
  assert.deepEqual(parseInterviewNote("Entretiens/2026-11-24 — D ONE (RAG).md", md), {
    company: "D ONE",
    heldOn: "2026-11-24",
    title: "1 — vibe check",
    role: "Stage — évaluation de systèmes RAG (R&D)",
    durationMinutes: 41,
    blocks: [
      { note: "Fit & motivation", block: "q-fit-01" },
      { note: "RAG", block: "q-rag-01" },
    ],
  });
  // Pas une note d'entretien (pas d'entreprise ou de date) : rien.
  assert.equal(parseInterviewNote("x.md", "# Rien\n"), null);
});

test("« Fit & motivation » est la compétence Fit / comportemental, sous le titre de la personne", () => {
  const fit = parseSubjectNote("Sujets/Fit & motivation.md", "# Fit & motivation\n");
  assert.equal(fit.subject, "behavioral");
  assert.equal(fit.label, "Fit & motivation");
});

test("vrai vault : RAG.md donne ses 7 questions, sans cours tant que Ben ne l'a pas écrit", { skip: skipReal("Sujets/RAG.md") }, () => {
  const note = parseSubjectNote("Sujets/RAG.md", real("Sujets/RAG.md")!);
  assert.equal(note.subject, "rag");
  assert.equal(note.course, null);
  assert.deepEqual(
    note.questions.map((q) => q.block),
    ["q-rag-01", "q-rag-02", "q-rag-03", "q-rag-04", "q-rag-05", "q-rag-06", "q-rag-07"],
  );
  const q2 = note.questions[1];
  assert.equal(q2.title, "Une page SharePoint est mise à jour : que fais-tu dans l'index ?");
  assert.match(q2.quote ?? "", /^how do you do the change data capture\?/);
  assert.equal(q2.missing.length, 4);
  assert.ok(note.questions.every((q) => q.answered && q.missing.length > 0));
});

const PROJECT = `---
tags: [cv, kairo, entretien, prépa, system-design]
créé: 2026-11-24
---

# Kairo — prépa entretien (system design + stack)

> [!abstract] Pitch 20 s
> Kairo est un **career CRM**.

## Le schéma à savoir dessiner
Sources → scraper → Supabase.
`;

test("une fiche « <Nom> — prépa entretien.md » du CV : sujet de type projet, cours sans frontmatter ni H1", () => {
  const note = parseProjectNote("CV/Kairo — prépa entretien.md", PROJECT);
  assert.equal(note.file, "CV/Kairo — prépa entretien.md");
  assert.equal(note.subject, "kairo");
  assert.equal(note.label, "Kairo");
  assert.equal(note.course, "> [!abstract] Pitch 20 s\n> Kairo est un **career CRM**.\n\n## Le schéma à savoir dessiner\nSources → scraper → Supabase.");
});

test("une fiche de projet sans rien après son H1 n'a pas de cours", () => {
  const note = parseProjectNote("CV/Vide — prépa entretien.md", "# Vide — prépa entretien\n");
  assert.equal(note.subject, "vide");
  assert.equal(note.course, null);
});

test("vrai vault : les trois fiches « prépa entretien » du CV (Kairo, Biosynex, NanoSynex)", () => {
  for (const [file, subject] of [
    ["Kairo — prépa entretien.md", "kairo"],
    ["Biosynex — prépa entretien.md", "biosynex"],
    ["NanoSynex — prépa entretien.md", "nanosynex"],
  ] as const) {
    const md = realCv(file);
    if (md === null) continue; // vault absent de cette machine : pas de skip global, juste ignoré ici
    const note = parseProjectNote(`CV/${file}`, md);
    assert.equal(note.subject, subject, file);
    assert.ok(note.label.length > 0 && !note.label.includes("prépa"), file);
    assert.ok(note.course && note.course.length > 0, file);
  }
});

test("vrai vault : Fit & motivation.md (« J'ai dit ») et la note D ONE (11 blocs)", { skip: skipReal("Sujets/Fit & motivation.md") }, () => {
  const fit = parseSubjectNote("Sujets/Fit & motivation.md", real("Sujets/Fit & motivation.md")!);
  assert.equal(fit.subject, "behavioral");
  assert.deepEqual(fit.questions.map((q) => q.block), ["q-fit-01", "q-fit-02", "q-fit-03", "q-fit-04"]);
  assert.ok(fit.questions.every((q) => q.answered));
  const iv = parseInterviewNote("Entretiens/2026-11-24 — D ONE (RAG).md", real("Entretiens/2026-11-24 — D ONE (RAG).md")!);
  assert.equal(iv?.company, "D ONE");
  assert.equal(iv?.blocks.length, 11);
});
