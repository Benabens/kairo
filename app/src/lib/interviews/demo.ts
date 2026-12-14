/**
 * Démonstration des Entretiens sans base (mode fixtures, `supabaseConfigured` faux) : des
 * entretiens et exercices INVENTÉS, tenus en mémoire du serveur de développement. Jamais un
 * énoncé réel d'entreprise ici.
 */
import type { AnswerInput, AttemptInput, ExerciseInput, ResourceInput } from "./input";
import { PROSE_LANGUAGE, type Answer, type Attempt, type Capture, type Exercise, type Interview, type InterviewFields, type InterviewRecord, type InterviewSummary, type Resource } from "./model";

import type { Line, Reference, Spoken, Transcript, Who } from "./transcript";

const now = () => new Date().toISOString();

const interviews: Interview[] = [
  {
    id: "7d1f2a10-0000-4000-8000-000000000001",
    applicationId: null,
    prepRoundKey: null,
    company: "Acme Capital",
    role: "Quant Developer Intern",
    title: "Order Book Assessment",
    kind: "online_test",
    heldOn: "2026-09-15",
    platform: "CodeArena",
    language: "Python (pandas, numpy)",
    durationMinutes: 90,
    outcome: "pending",
    notes: "Trois exercices chronométrés, éditeur sans autocomplétion.",
    takeaways: "Relire l'énoncé en entier avant de coder : la moitié des points tenait aux cas limites.",
    createdAt: "2026-09-15T18:00:00.000Z",
    updatedAt: "2026-09-15T18:00:00.000Z",
  },
  {
    id: "7d1f2a10-0000-4000-8000-000000000002",
    applicationId: null,
    prepRoundKey: null,
    company: "Globex Markets",
    role: "Software Engineer Intern",
    title: null,
    kind: "behavioral",
    heldOn: "2026-06-03",
    platform: "Visio",
    language: null,
    durationMinutes: 45,
    outcome: "passed",
    notes: null,
    takeaways: null,
    createdAt: "2026-06-03T12:00:00.000Z",
    updatedAt: "2026-06-03T12:00:00.000Z",
  },
  {
    // Démonstration de la préparation : un entretien INVENTÉ chez une entreprise du catalogue.
    id: "7d1f2a10-0000-4000-8000-000000000003",
    applicationId: null,
    prepRoundKey: null,
    company: "Optiver",
    role: "Trading Intern",
    title: "Évaluations en ligne",
    kind: "online_test",
    heldOn: "2026-09-02",
    platform: null,
    language: "Python",
    durationMinutes: 60,
    outcome: "rejected",
    notes: null,
    takeaways: null,
    createdAt: "2026-09-02T18:00:00.000Z",
    updatedAt: "2026-09-02T18:00:00.000Z",
  },
  {
    // Démonstration de la banque de questions : un entretien technique ORAL, inventé.
    id: "7d1f2a10-0000-4000-8000-000000000004",
    applicationId: null,
    prepRoundKey: null,
    company: "Initech",
    role: "Software Engineer Intern",
    title: "Entretien technique",
    kind: "technical",
    heldOn: "2026-10-12",
    platform: "Visio",
    language: null,
    durationMinutes: 40,
    outcome: "pending",
    notes: "Des questions de cours sur le web et les bases de données, puis un bout de code à lire.",
    takeaways: null,
    createdAt: "2026-10-12T18:00:00.000Z",
    updatedAt: "2026-10-12T18:00:00.000Z",
  },
];

const exercises: Exercise[] = [
  {
    id: "7d1f2a10-0000-4000-8000-0000000000e1",
    interviewId: interviews[0].id,
    position: 0,
    title: "Fusionner deux carnets d'ordres",
    difficulty: "medium",
    format: "Implémentation",
    summary: "Réunir les ordres d'achat et de vente en un carnet unique, trié.",
    statement:
      "On reçoit deux tables d'ordres (prix, quantité) : les achats et les ventes.\n\nÉcrire merge_books(bids, asks) qui rend une seule table avec une colonne side (« bid » ou « ask »), triée par prix décroissant pour les achats puis croissant pour les ventes.",
    rules: ["Les quantités nulles ou négatives sont retirées.", "L'index est remis de 0 à n-1.", "Opérations vectorisées pandas."],
    pitfalls: ["Deux ordres au même prix gardent leur ordre d'arrivée."],
    toPractice: ["Un carnet vide d'un côté."],
    signature: "merge_books(bids: pd.DataFrame, asks: pd.DataFrame) -> pd.DataFrame",
    starterCode: null,
    oralPrompt: "Pourquoi un tri stable ici ?",
    tests: null,
    timeLimitMinutes: 25,
    readyAt: null,
  },
  {
    id: "7d1f2a10-0000-4000-8000-0000000000e2",
    interviewId: interviews[0].id,
    position: 1,
    title: "Prix moyen pondéré",
    difficulty: "easy",
    format: "Implémentation",
    summary: "Le prix moyen pondéré par les volumes d'une liste de transactions.",
    statement: "Écrire vwap(trades) : somme(prix × quantité) / somme(quantité). Une table vide rend NaN.",
    rules: ["trades a les colonnes price et quantity."],
    pitfalls: [],
    toPractice: [],
    signature: "vwap(trades: pd.DataFrame) -> float",
    starterCode: null,
    oralPrompt: null,
    readyAt: null,
    tests: "import pandas as pd\n\n\ndef test_deux_transactions():\n    trades = pd.DataFrame({\"price\": [10.0, 20.0], \"quantity\": [1, 3]})\n    assert vwap(trades) == 17.5\n",
    timeLimitMinutes: 10,
  },
  {
    id: "7d1f2a10-0000-4000-8000-0000000000e3",
    interviewId: "7d1f2a10-0000-4000-8000-000000000003",
    position: 0,
    title: "Compter les suites de signes",
    difficulty: "easy",
    format: "Implémentation",
    summary: "Exercice inventé pour la démonstration.",
    statement: "Compter les suites de signes identiques dans une liste de rendements.",
    rules: [],
    pitfalls: [],
    toPractice: [],
    signature: "count_runs(returns: list) -> int",
    starterCode: null,
    oralPrompt: "Pourquoi un zéro coupe-t-il une suite ?",
    tests: null,
    timeLimitMinutes: 10,
    readyAt: null,
  },
  {
    id: "7d1f2a10-0000-4000-8000-0000000000f1",
    interviewId: "7d1f2a10-0000-4000-8000-000000000004",
    position: 0,
    title: "Quelle différence entre une jointure interne et une jointure externe ?",
    difficulty: null,
    format: "Question orale",
    summary: null,
    statement: null,
    rules: [],
    pitfalls: [],
    toPractice: ["Dessiner deux tables et ce que rend chaque jointure, lignes sans correspondance comprises."],
    signature: null,
    starterCode: null,
    oralPrompt: null,
    tests: null,
    timeLimitMinutes: null,
    readyAt: null,
  },
  {
    id: "7d1f2a10-0000-4000-8000-0000000000f2",
    interviewId: "7d1f2a10-0000-4000-8000-000000000004",
    position: 1,
    title: "Que fait useEffect dans React, et quand se relance-t-il ?",
    difficulty: null,
    format: "Question orale",
    summary: null,
    statement: null,
    rules: [],
    pitfalls: [],
    toPractice: ["Le tableau de dépendances, et la fonction de nettoyage rendue."],
    signature: null,
    starterCode: null,
    oralPrompt: null,
    tests: null,
    timeLimitMinutes: null,
    readyAt: null,
  },
  {
    id: "7d1f2a10-0000-4000-8000-0000000000f3",
    interviewId: "7d1f2a10-0000-4000-8000-000000000004",
    position: 2,
    title: "Comment une API REST signale-t-elle une ressource introuvable ?",
    difficulty: null,
    format: "Question orale",
    summary: null,
    statement: null,
    rules: [],
    pitfalls: [],
    toPractice: ["Les codes de statut courants : 200, 201, 400, 401, 403, 404, 500."],
    signature: null,
    starterCode: null,
    oralPrompt: null,
    tests: null,
    timeLimitMinutes: null,
    readyAt: null,
  },
  {
    id: "7d1f2a10-0000-4000-8000-0000000000f4",
    interviewId: "7d1f2a10-0000-4000-8000-000000000004",
    position: 3,
    title: "Pourquoi une table de hachage est-elle en O(1) en moyenne ?",
    difficulty: null,
    format: "Question orale",
    summary: null,
    statement: null,
    rules: [],
    pitfalls: [],
    toPractice: [],
    signature: null,
    starterCode: null,
    oralPrompt: null,
    tests: null,
    timeLimitMinutes: null,
    readyAt: null,
  },
  {
    id: "7d1f2a10-0000-4000-8000-0000000000f5",
    interviewId: "7d1f2a10-0000-4000-8000-000000000002",
    position: 0,
    title: "Raconte-moi une fois où tu n'étais pas d'accord avec un coéquipier.",
    difficulty: null,
    format: "Question orale",
    summary: null,
    statement: null,
    rules: [],
    pitfalls: [],
    toPractice: ["Situation, ce que tu as fait, le résultat ; deux minutes."],
    signature: null,
    starterCode: null,
    oralPrompt: null,
    tests: null,
    timeLimitMinutes: null,
    readyAt: null,
  },
  {
    id: "7d1f2a10-0000-4000-8000-0000000000f6",
    interviewId: "7d1f2a10-0000-4000-8000-000000000002",
    position: 1,
    title: "Pourquoi cette équipe plutôt qu'une autre ?",
    difficulty: null,
    format: "Question orale",
    summary: null,
    statement: null,
    rules: [],
    pitfalls: [],
    toPractice: [],
    signature: null,
    starterCode: null,
    oralPrompt: null,
    tests: null,
    timeLimitMinutes: null,
    readyAt: null,
  },
];

const answers: Answer[] = [
  {
    id: "7d1f2a10-0000-4000-8000-0000000000a1",
    exerciseId: exercises[1].id,
    label: "Rendu",
    language: "python",
    code: "def vwap(trades):\n    q = trades[\"quantity\"].sum()\n    return float((trades[\"price\"] * trades[\"quantity\"]).sum() / q) if q else float(\"nan\")\n",
    note: null,
    recordedAt: "2026-09-15T18:40:00.000Z",
    createdAt: "2026-09-15T18:40:00.000Z",
  },
  {
    id: "7d1f2a10-0000-4000-8000-0000000000b1",
    exerciseId: "7d1f2a10-0000-4000-8000-0000000000f1",
    label: "Ce que j'ai répondu",
    language: PROSE_LANGUAGE,
    code: "La jointure interne ne garde que les lignes qui ont une correspondance ; l'externe garde aussi les autres, avec des valeurs vides.\n",
    note: null,
    recordedAt: null,
    createdAt: "2026-10-12T18:30:00.000Z",
  },
  {
    id: "7d1f2a10-0000-4000-8000-0000000000b2",
    exerciseId: "7d1f2a10-0000-4000-8000-0000000000f2",
    label: "Ce que j'ai répondu",
    language: PROSE_LANGUAGE,
    code: "Il lance du code après le rendu. J'ai hésité sur le moment où il se relance.\n",
    note: null,
    recordedAt: null,
    createdAt: "2026-10-12T18:30:00.000Z",
  },
];

const resources: Resource[] = [
  {
    id: "7d1f2a10-0000-4000-8000-0000000000c1",
    interviewId: interviews[0].id,
    exerciseId: null,
    title: "Documentation pandas",
    url: "https://pandas.pydata.org/docs/",
    note: null,
    position: 0,
  },
];

/** Un entretien INVENTÉ mis par écrit : [seconde, voix, ce qui est dit]. */
const SPOKEN: [number, Who, string][] = [
  [4, "them", "Bonjour, tu m'entends bien ?"],
  [7, "me", "Oui, très bien. Bonjour."],
  [12, "them", "On a quarante minutes. Des questions de cours d'abord, puis tu me poseras les tiennes."],
  [31, "them", "Commençons par les bases de données : quelle différence entre une jointure interne et une jointure externe ?"],
  [44, "me", "La jointure interne ne garde que les lignes qui ont une correspondance des deux côtés."],
  [53, "me", "L'externe garde aussi les autres, avec des valeurs vides à la place."],
  [61, "them", "Et si la clé est vide des deux côtés ?"],
  [67, "me", "Deux valeurs vides ne sont pas égales en SQL, donc la ligne ne se joint pas."],
  [182, "them", "Passons au front. Que fait useEffect dans React, et quand se relance-t-il ?"],
  [195, "me", "Il lance du code après le rendu."],
  [204, "me", "Il se relance quand une de ses dépendances change. Sans tableau, à chaque rendu."],
  [226, "them", "À quoi sert la fonction qu'on peut rendre ?"],
  [233, "me", "À nettoyer : fermer un abonnement, arrêter un minuteur, avant le prochain passage."],
  [410, "them", "Comment une API REST signale-t-elle une ressource introuvable ?"],
  [418, "me", "Par un code 404, avec un corps qui dit ce qui manque."],
  [431, "them", "Et pourquoi une table de hachage est-elle en temps constant en moyenne ?"],
  [446, "me", "La fonction de hachage répartit les clés, donc chaque case contient peu d'éléments."],
  [460, "me", "Si tout tombe dans la même case, on retombe sur un parcours linéaire."],
  [900, "them", "Je te présente l'équipe : six personnes, deux produits internes, des déploiements tous les jours."],
  [931, "them", "Le stage dure six mois. Tu prendrais un service de bout en bout, des tests à la mise en ligne."],
  [958, "me", "Qui relit le code d'un stagiaire ?"],
  [964, "them", "Une personne de l'équipe, la même pendant tout le stage."],
  [1510, "them", "On revient vers toi la semaine prochaine. Bonne journée."],
  [1516, "me", "Merci, bonne journée."],
];

const E = (n: number) => `7d1f2a10-0000-4000-8000-0000000000f${n}`;
const transcripts: (Transcript & { interviewId: string })[] = [
  {
    id: "7d1f2a10-0000-4000-8000-0000000000d1",
    interviewId: "7d1f2a10-0000-4000-8000-000000000004",
    startedAt: "2026-10-12T14:00:00.000Z",
    durationSeconds: 2400,
    lines: SPOKEN.map(([at, who, text]): Line => ({ at, who, text })),
    summary: {
      points: [
        { text: "Équipe de six personnes, deux produits internes, mises en ligne quotidiennes.", at: 900 },
        { text: "Stage de six mois, un service de bout en bout.", at: 931 },
      ],
      next: [{ text: "Réponse annoncée pour la semaine suivante.", at: 1510 }],
      open: [{ text: "La date de début n'a pas été évoquée.", at: null }],
    },
    moments: [
      { id: "d1m1", kind: "question", title: "Jointure interne, jointure externe", from: 3, to: 7, exerciseId: E(1) },
      { id: "d1m2", kind: "question", title: "useEffect et ses dépendances", from: 8, to: 12, exerciseId: E(2) },
      { id: "d1m3", kind: "question", title: "Ressource introuvable en REST", from: 13, to: 14, exerciseId: E(3) },
      { id: "d1m4", kind: "question", title: "Table de hachage", from: 15, to: 17, exerciseId: E(4) },
      { id: "d1m5", kind: "pitch", title: "L'équipe et le stage", from: 18, to: 21, exerciseId: null },
      { id: "d1m6", kind: "close", title: "Fin", from: 22, to: 23, exerciseId: null },
    ],
  },
];

const DEMO_REFERENCE =
  "Une jointure interne ne rend que les lignes qui ont une correspondance dans les deux tables. Une jointure externe garde aussi les autres, complétées par `NULL`.\n\n- `LEFT JOIN` garde toutes les lignes de la table de gauche.\n- `RIGHT JOIN`, toutes celles de la table de droite.\n- `FULL JOIN`, celles des deux.\n\nLe piège classique est le filtre : une condition sur la table de droite placée dans le `WHERE` écarte les lignes à `NULL` et transforme le `LEFT JOIN` en jointure interne. Elle se met dans le `ON`.\n\n```sql\nSELECT c.name, o.id\nFROM customer c\nLEFT JOIN orders o ON o.customer_id = c.id AND o.paid\n```";
// Sur `globalThis` : en développement, la page et la relecture (`/lecture`) ont chacune leur copie du module.
const shared = globalThis as { __kairoReferencesDemo?: Reference[] };
const references: Reference[] = (shared.__kairoReferencesDemo ??= [
  { exerciseId: E(1), status: "ready", body: DEMO_REFERENCE, error: null, retryAt: null, requestedAt: "2026-10-12T18:00:00.000Z" },
]);
/** Le temps que la démonstration met à « écrire » une réponse. */
const DEMO_WRITE_MS = 2500;

const captures: Capture[] = [];
const attempts: Attempt[] = [];

export function demoInterviews(): InterviewSummary[] {
  return [...interviews]
    .sort((a, b) => b.heldOn.localeCompare(a.heldOn))
    .map((i) => ({ ...i, exerciseCount: exercises.filter((e) => e.interviewId === i.id).length }));
}

export function demoInterview(id: string): InterviewRecord | null {
  const interview = interviews.find((i) => i.id === id);
  if (!interview) return null;
  const exs = exercises.filter((e) => e.interviewId === id).sort((a, b) => a.position - b.position);
  const ids = new Set(exs.map((e) => e.id));
  return {
    interview,
    exercises: exs,
    answers: answers.filter((a) => ids.has(a.exerciseId)),
    captures: captures.filter((c) => c.interviewId === id),
    resources: resources.filter((r) => r.interviewId === id),
  };
}

export function demoAddInterview(fields: InterviewFields, applicationId: string | null): Interview {
  const i: Interview = { ...fields, id: crypto.randomUUID(), applicationId, prepRoundKey: null, takeaways: null, createdAt: now(), updatedAt: now() };
  interviews.push(i);
  return i;
}

export function demoUpdateInterview(id: string, patch: Partial<Interview>): Interview | null {
  const i = interviews.find((x) => x.id === id);
  if (!i) return null;
  Object.assign(i, patch, { updatedAt: now() });
  return i;
}

export function demoDeleteInterview(id: string): void {
  const at = interviews.findIndex((x) => x.id === id);
  if (at >= 0) interviews.splice(at, 1);
}

export function demoAddExercise(interviewId: string, input: ExerciseInput, position: number): Exercise {
  const e: Exercise = { ...input, id: crypto.randomUUID(), interviewId, position, tests: null, readyAt: null };
  exercises.push(e);
  return e;
}

export function demoUpdateExercise(id: string, patch: Partial<Exercise>): Exercise | null {
  const e = exercises.find((x) => x.id === id);
  if (!e) return null;
  Object.assign(e, patch);
  return e;
}

export function demoDeleteExercise(id: string): void {
  const at = exercises.findIndex((x) => x.id === id);
  if (at >= 0) exercises.splice(at, 1);
}

export function demoAddAnswer(exerciseId: string, input: AnswerInput, oral = false): Answer {
  const a: Answer = { ...input, id: crypto.randomUUID(), exerciseId, language: oral ? PROSE_LANGUAGE : "python", recordedAt: null, createdAt: now() };
  answers.push(a);
  return a;
}

export function demoDeleteAnswer(id: string): void {
  const at = answers.findIndex((x) => x.id === id);
  if (at >= 0) answers.splice(at, 1);
}

export function demoAddResource(interviewId: string, input: ResourceInput, position: number): Resource {
  const r: Resource = { ...input, id: crypto.randomUUID(), interviewId, exerciseId: null, position };
  resources.push(r);
  return r;
}

export function demoDeleteResource(id: string): void {
  const at = resources.findIndex((x) => x.id === id);
  if (at >= 0) resources.splice(at, 1);
}

export function demoAttempts(exerciseId: string): Attempt[] {
  return attempts.filter((a) => a.exerciseId === exerciseId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function demoAddAttempt(exerciseId: string, input: AttemptInput): Attempt {
  const a: Attempt = { ...input, id: crypto.randomUUID(), exerciseId, createdAt: now() };
  attempts.push(a);
  return a;
}

export function demoDeleteAttempt(id: string): void {
  const at = attempts.findIndex((x) => x.id === id);
  if (at >= 0) attempts.splice(at, 1);
}

/** La banque de questions de la démonstration : les entretiens, leurs exercices et leurs réponses. */
export function demoBankSources(): { interviews: Interview[]; exercises: Exercise[]; answers: Answer[] } {
  return { interviews: [...interviews], exercises: [...exercises], answers: [...answers] };
}

export function demoSpoken(interviewId: string): Spoken {
  const ids = new Set(exercises.filter((e) => e.interviewId === interviewId).map((e) => e.id));
  for (const r of references) {
    if (r.status === "queued" && Date.now() - Date.parse(r.requestedAt) > DEMO_WRITE_MS) {
      Object.assign(r, { status: "ready", body: "Réponse de démonstration : sans base, aucun modèle n'est appelé." });
    }
  }
  return {
    transcripts: transcripts.filter((t) => t.interviewId === interviewId),
    references: references.filter((r) => ids.has(r.exerciseId)).map((r) => ({ ...r })),
    canAsk: true,
    failed: false,
  };
}

export function demoRequestReference(exerciseId: string): void {
  const known = references.find((r) => r.exerciseId === exerciseId);
  if (known) Object.assign(known, { status: "queued", error: null, requestedAt: now() });
  else references.push({ exerciseId, status: "queued", body: null, error: null, retryAt: null, requestedAt: now() });
}

export function demoDeleteTranscript(id: string): void {
  const at = transcripts.findIndex((x) => x.id === id);
  if (at >= 0) transcripts.splice(at, 1);
}
