/**
 * « Mon CV » sans base (démonstration, développement local) : un CV FICTIF, déjà découpé, avec
 * deux propositions telles que le worker les écrirait. Rien n'est enregistré : l'écran garde
 * les gestes en mémoire le temps de la page.
 */
import type { ChatState, Thread } from "./chat-db";
import type { CvRow } from "./db";
import type { ChatMessage, FicheItem } from "./fiche";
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

// --- la Discussion d'une Ligne (refonte du 02/11), en démonstration ------------------------------

const msgId = (n: number) => `00000000-0000-4000-8000-00000000a${String(n).padStart(3, "0")}`;

/** La Discussion fictive de la puce « Automatisé le rapport hebdomadaire » : ce qu'en a dit la personne, un Matériau envoyé depuis Claude, et la Fiche rangée par Kairo. */
export function demoThread(lineId: string): Thread {
  if (lineId !== id(4)) return { chat: null, messages: [] };
  const messages: ChatMessage[] = [
    { id: msgId(1), author: "kairo", via: null, kind: null, title: null, body: "Sur cette ligne : qu'as-tu fait exactement, toi, et comment as-tu mesuré le résultat ?", createdAt: "2026-11-02T09:00:00Z" },
    { id: msgId(2), author: "person", via: "voice", kind: null, title: null, body: "J'ai écrit seule le script pandas qui fusionne les CSV des six régions et sort le tableau du lundi. Les 4 heures, c'est ce que mettait mon maître de stage à la main, je l'ai chronométré deux semaines.", createdAt: "2026-11-02T09:01:00Z" },
    { id: msgId(3), author: "kairo", via: null, kind: null, title: null, body: "Et les 20 minutes : c'est le script seul, ou le script plus ta relecture ?", createdAt: "2026-11-02T09:01:30Z" },
    { id: msgId(4), author: "person", via: "keyboard", kind: null, title: null, body: "Le script tourne en deux minutes, le reste c'est ma relecture des écarts avec la semaine d'avant.", createdAt: "2026-11-02T09:02:00Z" },
    { id: msgId(5), author: "claude", via: "mcp", kind: "repo", title: "Dépôt rapport-ventes", body: "Script Python de 240 lignes : lecture des CSV régionaux, contrôles de colonnes, fusion, export Excel ; tests pytest sur trois semaines d'exemples.", createdAt: "2026-11-02T09:03:00Z" },
    { id: msgId(6), author: "kairo", via: null, kind: null, title: null, body: "Qu'est-ce qui cassait le plus souvent dans les fichiers des régions, et comment ton script le rattrapait-il ?", createdAt: "2026-11-02T09:03:20Z" },
  ];
  const src = (n: number, quote: string) => ({ ref: `msg:${msgId(n)}`, quote });
  const fiche: FicheItem[] = [
    { key: "context:demo1", part: "context", text: "Chaque semaine, mon maître de stage montait à la main le tableau des ventes des six régions.", sources: [src(2, "fusionne les CSV des six régions"), src(2, "mon maître de stage à la main")] },
    { key: "did:demo1", part: "did", text: "J'ai écrit seule le script pandas qui fusionne les CSV des six régions et sort le tableau du lundi.", sources: [src(2, "J'ai écrit seule le script pandas")] },
    { key: "did:demo2", part: "did", text: "J'ai ajouté des contrôles de colonnes et des tests pytest sur trois semaines d'exemples.", sources: [src(5, "contrôles de colonnes"), src(5, "tests pytest sur trois semaines d'exemples")] },
    { key: "results:demo1", part: "results", text: "De 4 h à 20 minutes par semaine : deux minutes de script, le reste en relecture des écarts.", sources: [src(2, "je l'ai chronométré deux semaines"), src(4, "Le script tourne en deux minutes")] },
    { key: "stack:demo1", part: "stack", text: "pandas", sources: [src(2, "le script pandas")] },
    { key: "stack:demo2", part: "stack", text: "pytest", sources: [src(5, "tests pytest")] },
    { key: "questions:demo1", part: "questions", text: "Comment as-tu mesuré les 4 heures de départ ?", answer: "Je l'ai chronométré pendant deux semaines, quand mon maître de stage le faisait à la main.", sources: [src(2, "je l'ai chronométré deux semaines")] },
    { key: "questions:demo2", part: "questions", text: "Qu'est-ce que tu vérifies pendant ta relecture ?", answer: "", sources: [] },
    { key: "pitfalls:demo1", part: "pitfalls", text: "Dire « le rapport prend 20 minutes à générer »", say: "Dire « deux minutes de script, puis ma relecture »", why: "On te demandera le détail : le chiffre exact tient mieux.", sources: [] },
  ];
  return { chat: { lineId, status: "done", requestedAt: "2026-11-02T09:03:00Z", answeredAt: "2026-11-02T09:03:20Z", retryAt: null, fiche }, messages };
}

/** L'état des Discussions de la démonstration (les repères de la page). */
export function demoChats(): Record<string, ChatState> {
  const t = demoThread(id(4));
  return t.chat ? { [id(4)]: t.chat } : {};
}
