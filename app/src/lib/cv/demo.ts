/**
 * « Mon CV » sans base (démonstration, développement local) : un CV FICTIF, déjà découpé, avec
 * deux propositions telles que le worker les écrirait. Rien n'est enregistré : l'écran garde
 * les gestes en mémoire le temps de la page.
 */
import type { CvRow } from "./db";
import { EMPTY_SHEET, setNotes } from "./sheet";

const id = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;

const row = (n: number, kind: CvRow["kind"], section: string, text: string, parent: number | null = null): CvRow => ({
  id: id(n),
  position: n,
  kind,
  section,
  parentId: parent === null ? null : id(parent),
  text,
  retiredAt: null,
  sheet: EMPTY_SHEET,
  proposal: null,
  proposalAt: null,
  requestedAt: null,
  proposalError: null,
  proposalRetryAt: null,
});

export function demoCv(): CvRow[] {
  const lines = [
    row(1, "education", "Formation", "Université du Léman — BSc Informatique · Genève · 2024 – 2027"),
    row(2, "bullet", "Formation", "Cours suivis : algorithmique, probabilités, apprentissage automatique", 1),
    row(3, "experience", "Expérience", "Atelier Rhône — Analyste de données (stage) · Lyon · juin – août 2025"),
    row(4, "bullet", "Expérience", "Automatisé le rapport hebdomadaire des ventes avec pandas, de 4 h à 20 minutes par semaine", 3),
    row(5, "bullet", "Expérience", "Présenté les résultats à 12 responsables régionaux", 3),
    row(6, "project", "Projets", "Carnet — simulateur de carnet d'ordres en C++ · carnet-sim.dev"),
    row(7, "bullet", "Projets", "Moteur d'appariement, 1 000 000 d'ordres par seconde mesurés sur un portable", 6),
    row(8, "activity", "Engagement", "Trésorière du club d'aviron universitaire · 2023 – 2025"),
    row(9, "skills", "Compétences", "Langages : Python, C++, SQL"),
    row(10, "skills", "Compétences", "Outils : Git, Linux, pandas"),
  ];
  lines[3] = {
    ...lines[3],
    sheet: setNotes(EMPTY_SHEET, "Les ventes arrivaient en fichiers CSV de chaque région."),
    proposalAt: "2026-10-20T08:00:00Z",
    proposal: {
      story: {
        situation: { text: "Chaque semaine, le rapport des ventes se montait à la main à partir des fichiers de chaque région.", sources: [{ ref: id(4), quote: "rapport hebdomadaire des ventes" }] },
        action: { text: "J'ai écrit un script pandas qui lit les fichiers CSV et produit le rapport.", sources: [{ ref: id(4), quote: "avec pandas" }, { ref: `notes:${id(4)}`, quote: "fichiers CSV" }] },
        goal: { text: "Il fallait que les responsables aient les chiffres le lundi matin.", sources: [] },
        result: { text: "Le rapport passe de 4 h à 20 minutes par semaine.", sources: [{ ref: id(4), quote: "de 4 h à 20 minutes" }] },
      },
      figures: [
        { value: "20 minutes", what: "durée du rapport après l'automatisation", defend: "Le temps d'exécution du script plus la relecture, mesuré sur les dernières semaines du stage.", sources: [{ ref: id(4), quote: "20 minutes" }] },
      ],
      diagram: null,
      questions: [
        { kind: "technical", question: "Pourquoi pandas plutôt qu'une requête SQL ?", answer: "Les ventes arrivaient en fichiers CSV de chaque région, pas dans une base.", sources: [{ ref: `notes:${id(4)}`, quote: "fichiers CSV" }] },
        { kind: "behavioral", question: "Comment as-tu fait adopter le script par l'équipe ?", answer: "", sources: [] },
      ],
      pitfalls: [{ avoid: "j'ai automatisé tout le reporting", say: "j'ai automatisé le rapport hebdomadaire des ventes", why: "Un seul rapport est cité : le reste se vérifie et ne tiendrait pas." }],
      dontClaim: [{ text: "J'ai mis en place la stratégie data de l'entreprise.", why: "Rien dans le CV ne dit un rôle de cette ampleur." }],
    },
  };
  lines[5] = {
    ...lines[5],
    proposalAt: "2026-10-20T08:01:00Z",
    proposal: {
      story: {
        goal: { text: "Construire un simulateur de carnet d'ordres en C++.", sources: [{ ref: id(6), quote: "simulateur de carnet d'ordres en C++" }] },
      },
      figures: [],
      diagram: {
        title: "Le chemin d'un ordre",
        mermaid: "flowchart LR\n  A[Ordre reçu] --> B[Moteur d'appariement]\n  B --> C[Carnet d'ordres]\n  B --> D[Transactions]",
        sources: [{ ref: id(7), quote: "Moteur d'appariement" }],
      },
      questions: [{ kind: "technical", question: "Quelle structure de données pour le carnet, et pourquoi ?", answer: "", sources: [] }],
      pitfalls: [{ avoid: "faible latence", say: "1 000 000 d'ordres par seconde mesurés sur un portable", why: "Un chiffre mesuré se défend mieux qu'un adjectif." }],
      dontClaim: [],
    },
  };
  return lines;
}
