import { test } from "node:test";
import assert from "node:assert/strict";
import { linesFromText, splitCv, urlsIn, type DraftLine, type VisualLine } from "../cv/split.ts";

// Un CV fictif, tel que le texte sort d'un PDF : en-tête, rubriques, entrées, puces, une
// puce coupée en deux lignes, une ligne de compétences.
const CV = `Camille Martin
camille.martin@example.org · +33 6 00 00 00 00 · github.com/cmartin-dev

EDUCATION
Université du Léman — BSc Informatique · Genève · 2024 – 2027
• Cours suivis : algorithmique, probabilités, apprentissage automatique

EXPÉRIENCE PROFESSIONNELLE
Atelier Rhône — Analyste de données (stage) · Lyon · Juin – Août 2025
• Automatisé le rapport hebdomadaire des ventes avec pandas, de 4 h à
  20 minutes par semaine
• Présenté les résultats à 12 responsables régionaux

PROJECTS
Carnet — simulateur de carnet d'ordres · carnet-sim.dev
• Moteur d'appariement en C++, 1 000 000 d'ordres par seconde mesurés

SKILLS
Langages : Python, C++, SQL
Outils : Git, Docker, Linux
`;

const shape = (lines: DraftLine[]) => lines.map((l) => [l.kind, l.text, l.parentKey ? lines.find((p) => p.key === l.parentKey)?.text.slice(0, 14) : null]);

test("un CV se découpe en en-tête, formations, expériences, puces, projets et compétences", () => {
  const lines = splitCv(linesFromText(CV));
  assert.deepEqual(shape(lines), [
    ["header", "Camille Martin", null],
    ["header", "camille.martin@example.org · +33 6 00 00 00 00 · github.com/cmartin-dev", null],
    ["education", "Université du Léman — BSc Informatique · Genève · 2024 – 2027", null],
    ["bullet", "Cours suivis : algorithmique, probabilités, apprentissage automatique", "Université du "],
    ["experience", "Atelier Rhône — Analyste de données (stage) · Lyon · Juin – Août 2025", null],
    ["bullet", "Automatisé le rapport hebdomadaire des ventes avec pandas, de 4 h à 20 minutes par semaine", "Atelier Rhône "],
    ["bullet", "Présenté les résultats à 12 responsables régionaux", "Atelier Rhône "],
    ["project", "Carnet — simulateur de carnet d'ordres · carnet-sim.dev", null],
    ["bullet", "Moteur d'appariement en C++, 1 000 000 d'ordres par seconde mesurés", "Carnet — simul"],
    ["skills", "Langages : Python, C++, SQL", null],
    ["skills", "Outils : Git, Docker, Linux", null],
  ]);
  // Chaque ligne garde le titre de sa rubrique tel qu'il est écrit.
  assert.deepEqual([...new Set(lines.filter((l) => l.kind !== "header").map((l) => l.section))], [
    "EDUCATION",
    "EXPÉRIENCE PROFESSIONNELLE",
    "PROJECTS",
    "SKILLS",
  ]);
});

test("les clés sont uniques et stables pour un même texte", () => {
  const a = splitCv(linesFromText(CV));
  const b = splitCv(linesFromText(CV));
  assert.equal(new Set(a.map((l) => l.key)).size, a.length);
  assert.deepEqual(a.map((l) => l.key), b.map((l) => l.key));
});

test("une entrée sur deux lignes reste une entrée ; une troisième ligne en ouvre une autre", () => {
  const text = `FORMATION
Université du Léman
BSc Informatique, 2024 – 2027
Lycée Victor Hugo
Baccalauréat général, mention très bien, 2024`;
  const lines = splitCv(linesFromText(text));
  assert.deepEqual(shape(lines), [
    ["education", "Université du Léman\nBSc Informatique, 2024 – 2027", null],
    ["education", "Lycée Victor Hugo\nBaccalauréat général, mention très bien, 2024", null],
  ]);
});

test("trois CV collés gardent une ligne par expérience ou projet", () => {
  const cases = [
    `EXPÉRIENCE\nAtelier Alpha — Analyste · 2024 – 2025\nStudio Bêta — Développeuse · 2023 – 2024`,
    `WORK EXPERIENCE\nNorth Lab — Research intern, Jun 2025 – Aug 2025\nSouth Lab — Teaching assistant, Sep 2024 – May 2025`,
    `PROJETS\nOrbite — visualisation de données · 2025\nSillage — moteur de recherche · 2024`,
  ];
  assert.deepEqual(
    cases.map((cv) => splitCv(linesFromText(cv)).map((line) => line.text)),
    [
      ["Atelier Alpha — Analyste · 2024 – 2025", "Studio Bêta — Développeuse · 2023 – 2024"],
      ["North Lab — Research intern, Jun 2025 – Aug 2025", "South Lab — Teaching assistant, Sep 2024 – May 2025"],
      ["Orbite — visualisation de données · 2025", "Sillage — moteur de recherche · 2024"],
    ],
  );
});

test("une ligne vide sépare deux entrées", () => {
  const text = `PROJETS
Carnet, simulateur

Tableau, gestionnaire de tâches
• 3 contributeurs`;
  const lines = splitCv(linesFromText(text));
  assert.deepEqual(shape(lines), [
    ["project", "Carnet, simulateur", null],
    ["project", "Tableau, gestionnaire de tâches", null],
    ["bullet", "3 contributeurs", "Tableau, gesti"],
  ]);
});

test("des positions de PDF : une puce coupée se recolle par son retrait, un écart ouvre une entrée", () => {
  const at = (text: string, x: number, y: number): VisualLine => ({ text, x, y });
  const lines = splitCv([
    at("PROJECTS", 40, 100),
    at("Carnet — simulateur", 40, 114),
    at("• Moteur d'appariement en C++ écrit pour", 48, 128),
    at("Tests de charge sur 1 000 000 d'ordres", 56, 140),
    at("Tableau — gestionnaire de tâches", 40, 166),
  ]);
  assert.deepEqual(shape(lines), [
    ["project", "Carnet — simulateur", null],
    ["bullet", "Moteur d'appariement en C++ écrit pour Tests de charge sur 1 000 000 d'ordres", "Carnet — simul"],
    ["project", "Tableau — gestionnaire de tâches", null],
  ]);
});

test("un nom en capitales reste l'en-tête ; une rubrique inconnue en capitales, après une connue, devient une rubrique d'activités", () => {
  assert.deepEqual(shape(splitCv(linesFromText("CAMILLE MARTIN\nLyon"))), [
    ["header", "CAMILLE MARTIN", null],
    ["header", "Lyon", null],
  ]);
  const lines = splitCv(
    linesFromText("CAMILLE MARTIN\nFORMATION\nUniversité du Léman\n\nBÉNÉVOLAT ET SPORT\nTrésorière du club d'aviron, 2023 – 2025"),
  );
  assert.deepEqual(shape(lines), [
    ["header", "CAMILLE MARTIN", null],
    ["education", "Université du Léman", null],
    ["activity", "Trésorière du club d'aviron, 2023 – 2025", null],
  ]);
  // « Leadership & Community Involvement » : une rubrique connue suivie d'un complément.
  assert.equal(splitCv(linesFromText("Leadership & Community Involvement\nTrésorière, club d'aviron"))[0].kind, "activity");
});

test("les numéros de page ne sont pas des lignes", () => {
  const lines = splitCv(linesFromText("SKILLS\nPython\n1/2\nPage 2 sur 2\n2"));
  assert.deepEqual(shape(lines), [["skills", "Python", null]]);
});

test("les liens écrits dans une ligne sont reconnus, jamais devinés", () => {
  assert.deepEqual(urlsIn("Carnet — simulateur · carnet-sim.dev · https://github.com/cmartin-dev/carnet"), [
    "https://carnet-sim.dev",
    "https://github.com/cmartin-dev/carnet",
  ]);
  assert.deepEqual(urlsIn("Python, C++, SQL. Node.js et Next.js"), []);
  assert.deepEqual(urlsIn("Écrire à camille.martin@example.org"), []);
});

test("des positions de PDF : une puce écrite (« • ») se recolle par son retrait, même à la majuscule", () => {
  const at = (text: string, x: number, y: number): VisualLine => ({ text, x, y });
  const lines = splitCv([
    at("PROJETS", 40, 100),
    at("Carnet — simulateur", 40, 114),
    at("• Moteur d'appariement écrit en Rust.", 48, 128),
    at("Tests de charge sur un portable", 56, 140),
    at("• Interface en ligne de commande", 48, 152),
  ]);
  assert.deepEqual(shape(lines).map(([k, t]) => [k, t]), [
    ["project", "Carnet — simulateur"],
    ["bullet", "Moteur d'appariement écrit en Rust. Tests de charge sur un portable"],
    ["bullet", "Interface en ligne de commande"],
  ]);
});

test("des coordonnées hors de l'en-tête (pied de page, rubrique « Références ») ne deviennent jamais une ligne", () => {
  const lines = splitCv(
    linesFromText(`FORMATION
Université du Léman
camille.martin@example.org · 06 12 34 56 78
PROJETS
Carnet — 1 000 000 d'ordres par seconde
RÉFÉRENCES
Léa Dupont, directrice, Atelier Rhône
Disponibles sur demande`),
  );
  assert.deepEqual(shape(lines), [
    ["education", "Université du Léman", null],
    ["header", "camille.martin@example.org · 06 12 34 56 78", null],
    ["project", "Carnet — 1 000 000 d'ordres par seconde", null],
    ["header", "Léa Dupont, directrice, Atelier Rhône", null],
    ["header", "Disponibles sur demande", null],
  ]);
});

test("deux projets sans date, décrits chacun en une phrase, restent deux lignes", () => {
  const text = `PROJETS
Bot de trading de démonstration en Python (pandas, numpy), simulation de carnet d'ordres.
Application web de révision (Next.js, Supabase), 300 utilisateurs.`;
  const lines = splitCv(linesFromText(text));
  assert.deepEqual(shape(lines), [
    ["project", "Bot de trading de démonstration en Python (pandas, numpy), simulation de carnet d'ordres.", null],
    ["project", "Application web de révision (Next.js, Supabase), 300 utilisateurs.", null],
  ]);
});
