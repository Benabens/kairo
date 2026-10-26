/**
 * Leviers de la démo (mode sans Supabase) : de quoi montrer chaque groupe, une échéance proche,
 * un levier ajouté depuis la fiche d'un hackathon des fixtures, un autre qui prépare l'entretien
 * d'exemple de la page Entretiens. Rien de réel. Dates relatives à l'horloge des fixtures.
 */
import { MOCK_NOW_MS } from "../mock-data";
import type { Levier } from "./levier";

const DAY_MS = 86_400_000;
const day = (offset: number) => new Date(MOCK_NOW_MS + offset * DAY_MS).toISOString().slice(0, 10);
const stamp = (offset: number) => new Date(MOCK_NOW_MS + offset * DAY_MS).toISOString();

const base: Omit<Levier, "id" | "kind" | "title" | "status"> = {
  nextDay: null,
  nextWhat: null,
  opportunityId: null,
  interviewId: null,
  link: null,
  note: null,
  forCompanies: [],
  forApplications: [],
  suggestion: null,
  createdAt: stamp(-20),
  updatedAt: stamp(-2),
};

export const DEMO_LEVIERS: Levier[] = [
  {
    ...base,
    id: "1e71e700-0000-4000-8000-000000000001",
    kind: "competition",
    title: "IMC Prosperity",
    status: "doing",
    nextDay: day(4),
    nextWhat: "Rendre l'algorithme du round 2",
    link: "https://prosperity.imc.com/",
    note: "Équipe de trois. Le round 1 est passé, on vise le top 10 %.",
    forCompanies: ["IMC", "Optiver"],
    suggestion: "imc-prosperity",
  },
  {
    ...base,
    id: "1e71e700-0000-4000-8000-000000000002",
    kind: "test_prep",
    title: "Préparer les tests en ligne Optiver",
    status: "doing",
    nextDay: day(1),
    nextWhat: "Deux tests chronométrés",
    interviewId: "7d1f2a10-0000-4000-8000-000000000003",
    forCompanies: ["Optiver"],
  },
  {
    ...base,
    id: "1e71e700-0000-4000-8000-000000000003",
    kind: "research",
    title: "Projet de semestre en labo de traitement du signal",
    status: "doing",
    nextDay: day(12),
    nextWhat: "Point avec l'encadrant",
    note: "Reproduire le papier, puis tester sur nos données.",
  },
  {
    ...base,
    id: "1e71e700-0000-4000-8000-000000000004",
    kind: "competition",
    title: "Mistral AI Fine-Tuning Hackathon",
    status: "todo",
    nextDay: day(3),
    nextWhat: "Former l'équipe",
    opportunityId: "op-029",
    link: "https://mistral-ai-hackathon.devpost.com/",
    forApplications: ["app-op-001"],
  },
  {
    ...base,
    id: "1e71e700-0000-4000-8000-000000000005",
    kind: "project",
    title: "Moteur de backtest en C++",
    status: "todo",
    forApplications: ["app-op-019"],
  },
  {
    ...base,
    id: "1e71e700-0000-4000-8000-000000000006",
    kind: "test_prep",
    title: "Zetamac (calcul mental)",
    status: "done",
    link: "https://arithmetic.zetamac.com/",
    note: "Régulier au-dessus de 60.",
    suggestion: "zetamac",
  },
  {
    ...base,
    id: "1e71e700-0000-4000-8000-000000000007",
    kind: "course",
    title: "Cours en ligne de calcul stochastique",
    status: "dropped",
    note: "Trop théorique pour l'instant, à reprendre en master.",
  },
];
