/**
 * Catégories PUBLIQUES : des entreprises dont le recrutement se ressemble. Une catégorie se
 * DÉFINIT (ce qu'est un fonds multi-gérants), elle n'affirme rien sur un processus : ce qui est
 * commun se déduit des fiches de ses entreprises (`catalog.ts › commonGround`). Une entreprise
 * listée ici sans fiche propre hérite de sa catégorie.
 */
import type { Category } from "../types";

export const CATEGORIES: Category[] = [
  {
    key: "multi-manager",
    name: "Fonds multi-gérants",
    definition: "Des fonds où de nombreuses équipes de gestion investissent chacune avec son propre capital et son propre risque.",
    members: [
      { key: "millennium", name: "Millennium", aliases: [] },
      { key: "citadel", name: "Citadel", aliases: [] },
      { key: "point72", name: "Point72", aliases: ["Point72 Asset Management"] },
      { key: "balyasny", name: "Balyasny", aliases: [] },
    ],
    practiceTags: ["pandas-market", "probability", "statistics"],
    planSuggestions: [
      { text: "Deux exercices de code sur des données de marché", perWeek: 2 },
      { text: "Trois problèmes de probabilités", perWeek: 3 },
      { text: "Un exercice de statistiques", perWeek: 1 },
    ],
  },
  {
    key: "market-makers",
    name: "Teneurs de marché",
    definition: "Des sociétés de trading qui proposent en permanence des prix d'achat et de vente, pour leur propre compte.",
    members: [
      { key: "optiver", name: "Optiver", aliases: [] },
      { key: "imc", name: "IMC", aliases: [] },
      { key: "jane-street", name: "Jane Street", aliases: [] },
      { key: "flow-traders", name: "Flow Traders", aliases: [] },
    ],
    practiceTags: ["probability", "market-making"],
    planSuggestions: [
      { text: "Trois problèmes de probabilités", perWeek: 3 },
      { text: "Un exercice de tenue de marché", perWeek: 1 },
      { text: "Calcul mental chronométré, dix minutes", perWeek: 3 },
    ],
  },
  {
    key: "big-tech",
    name: "Grandes entreprises tech",
    definition: "Les grands groupes du numérique, qui recrutent des stagiaires en ingénierie logicielle à grande échelle.",
    members: [
      { key: "google", name: "Google", aliases: ["Alphabet"] },
      { key: "meta", name: "Meta", aliases: ["Meta Platforms"] },
      { key: "apple", name: "Apple", aliases: [] },
      { key: "microsoft", name: "Microsoft", aliases: [] },
      { key: "amazon", name: "Amazon", aliases: [] },
    ],
    practiceTags: [],
    planSuggestions: [{ text: "Deux problèmes d'algorithmique", perWeek: 2 }],
  },
  {
    key: "banks",
    name: "Banques",
    definition: "Les banques d'investissement et de financement.",
    members: [
      { key: "goldman-sachs", name: "Goldman Sachs", aliases: [] },
      { key: "jp-morgan", name: "J.P. Morgan", aliases: ["JPMorgan", "JPMorgan Chase"] },
      { key: "morgan-stanley", name: "Morgan Stanley", aliases: [] },
      { key: "bnp-paribas", name: "BNP Paribas", aliases: [] },
      { key: "societe-generale", name: "Société Générale", aliases: [] },
    ],
    practiceTags: [],
    planSuggestions: [{ text: "Un cas de marché lu et résumé", perWeek: 1 }],
  },
];
