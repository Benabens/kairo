/**
 * Échéances de la démo (mode sans Supabase) : celles que la reprise de la 160 tirerait des
 * étapes datées des fixtures, plus quelques-unes écrites ou collées ; un bilan d'exemple et la
 * lecture qu'en rendrait le worker — la démo n'a pas de worker. Entreprises des fixtures, rien
 * de réel. Dates relatives à l'horloge des fixtures (MOCK_NOW_MS).
 */
import { MOCK_NOW_MS } from "../mock-data";
import type { Echeance } from "./echeance";
import { zonedInstant, DEFAULT_TIME_ZONE } from "./when";

const DAY_MS = 86_400_000;
const day = (offset: number) => new Date(MOCK_NOW_MS + offset * DAY_MS).toISOString().slice(0, 10);
const at = (offset: number, time: string) => zonedInstant(day(offset), time, DEFAULT_TIME_ZONE);

const base: Omit<Echeance, "id" | "kind" | "title" | "timing" | "precision"> = {
  company: null,
  applicationId: null,
  dueDay: null,
  dueAt: null,
  durationMin: null,
  planDay: null,
  platform: null,
  language: null,
  link: null,
  note: null,
  doneAt: null,
  source: "manual",
  sourceKey: null,
  quote: null,
  createdAt: new Date(MOCK_NOW_MS - 2 * DAY_MS).toISOString(),
};

export const DEMO_ECHEANCES: Echeance[] = [
  {
    ...base,
    id: "00000000-0000-4000-8000-000000000001",
    kind: "interview",
    title: "Entretien technique",
    company: "Mistral AI",
    applicationId: "app-op-001",
    timing: "at",
    precision: "time",
    dueDay: day(2),
    dueAt: at(2, "15:00"),
    durationMin: 45,
    platform: "Google Meet",
    note: "scaling laws et attention",
    sourceKey: "event:ev-001",
  },
  {
    ...base,
    id: "00000000-0000-4000-8000-000000000002",
    kind: "test",
    title: "Test HackerRank",
    company: "Stripe",
    applicationId: "app-op-019",
    timing: "before",
    precision: "day",
    dueDay: day(1),
    durationMin: 90,
    platform: "HackerRank",
    sourceKey: "event:ev-002",
  },
  {
    ...base,
    id: "00000000-0000-4000-8000-000000000003",
    kind: "test",
    title: "CodeSignal",
    company: "Jane Street",
    timing: "before",
    precision: "approx",
    dueDay: day(11),
    durationMin: 70,
    platform: "CodeSignal",
    note: "résultats au fil de l'eau : le faire tôt",
    source: "paste",
  },
  {
    ...base,
    id: "00000000-0000-4000-8000-000000000004",
    kind: "relance",
    title: "Relancer la recruteuse",
    company: "Hugging Face",
    applicationId: "app-op-002",
    timing: "at",
    precision: "day",
    dueDay: day(4),
  },
  {
    ...base,
    id: "00000000-0000-4000-8000-000000000005",
    kind: "test",
    title: "HackerRank",
    company: "Citadel",
    timing: "before",
    precision: "none",
    durationMin: 60,
    platform: "HackerRank",
    note: "viser cette semaine",
    source: "paste",
  },
  {
    ...base,
    id: "00000000-0000-4000-8000-000000000006",
    kind: "interview",
    title: "Appel de présélection",
    company: "Cohere",
    applicationId: "app-op-007",
    timing: "at",
    precision: "time",
    dueDay: day(-2),
    dueAt: at(-2, "10:00"),
    durationMin: 30,
    doneAt: new Date(MOCK_NOW_MS - 2 * DAY_MS).toISOString(),
  },
  // Passée sans être cochée (28/10) : elle n'est jamais « en retard », elle va dans « Voir les passées ».
  {
    ...base,
    id: "00000000-0000-4000-8000-000000000007",
    kind: "test",
    title: "Test en ligne",
    company: "Nordlys Capital",
    timing: "before",
    precision: "day",
    dueDay: day(-3),
    platform: "HackerRank",
    source: "email",
  },
];

/** Le bilan d'exemple de la démo (le texte d'aide de la boîte « Coller un bilan »). */
export const DEMO_BILAN = `Fait
- test HackerRank Stripe

Demain :
- 14h00–14h45 entretien Teams Datadog
- avant minuit quiz en ligne Cohere, idéalement le matin

Jeudi :
- ~11h30 Codility 80 min en Python Jane Street, à faire mercredi

Plus tard :
- sans date limite : jeu Pymetrics Citadel

En attente de réponse : Alan, OpenAI
Refus : Hugging Face, Point72`;

const item = (over: Record<string, unknown>) => ({
  status: "a_venir",
  kind: null,
  title: null,
  company: null,
  quote: "",
  date: null,
  time: null,
  duration: null,
  plan: null,
  advice: null,
  platform: null,
  language: null,
  link: null,
  ...over,
});

/** Ce que le worker rendrait de `DEMO_BILAN` (des citations, jamais une date calculée). */
export const DEMO_READING = {
  items: [
    item({ status: "fait", kind: "test", title: "test HackerRank", company: "Stripe", quote: "test HackerRank Stripe", platform: "HackerRank" }),
    item({ kind: "interview", title: "entretien Teams", company: "Datadog", quote: "14h00–14h45 entretien Teams Datadog", date: "Demain", time: "14h00–14h45", platform: "Teams" }),
    item({ kind: "test", title: "quiz en ligne", company: "Cohere", quote: "avant minuit quiz en ligne Cohere", date: "Demain", time: "avant minuit", advice: "idéalement le matin" }),
    item({ kind: "test", title: "Codility", company: "Jane Street", quote: "~11h30 Codility 80 min en Python Jane Street", date: "Jeudi", time: "~11h30", duration: "80 min", plan: "à faire mercredi", platform: "Codility", language: "Python" }),
    item({ kind: "test", title: "jeu Pymetrics", company: "Citadel", quote: "jeu Pymetrics Citadel", platform: "Pymetrics" }),
    item({ status: "en_attente", company: "Alan", quote: "Alan" }),
    item({ status: "en_attente", company: "OpenAI", quote: "OpenAI" }),
    item({ status: "refus", company: "Hugging Face", quote: "Hugging Face" }),
    item({ status: "refus", company: "Point72", quote: "Point72" }),
  ],
};
