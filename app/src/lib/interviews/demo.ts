/**
 * Démonstration des Entretiens sans base (mode fixtures, `supabaseConfigured` faux) : des
 * entretiens et exercices INVENTÉS, tenus en mémoire du serveur de développement. Jamais un
 * énoncé réel d'entreprise ici.
 */
import type { AnswerInput, AttemptInput, ExerciseInput, ResourceInput } from "./input";
import { PROSE_LANGUAGE, type Answer, type Attempt, type Capture, type Exercise, type Interview, type InterviewFields, type InterviewRecord, type InterviewSummary, type Resource } from "./model";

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

export function demoAddAnswer(exerciseId: string, input: AnswerInput): Answer {
  const a: Answer = { ...input, id: crypto.randomUUID(), exerciseId, language: "python", recordedAt: null, createdAt: now() };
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
