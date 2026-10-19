/**
 * Ce que le catalogue public doit tenir — pur, prouvé par les tests sur le catalogue livré :
 * toute affirmation officielle a sa source officielle datée, les deux niveaux ne se mélangent
 * pas, une entreprise se reconnaît sans ambiguïté, chaque tour préparé a ses exercices.
 * Un problème = une phrase ; zéro problème pour livrer.
 */
import { orgNameKey } from "../reseau/capture";
import { roundKey } from "./logic";
import type { Catalog, Fact, Round, Source } from "./types";

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function sourceProblems(where: string, sources: Source[], today: string): string[] {
  return sources.flatMap((s) => {
    const out: string[] = [];
    if (!/^https:\/\/[^\s/]+\S*$/.test(s.url)) out.push(`${where} : source « ${s.label} » sans adresse https.`);
    if (!DAY.test(s.checkedOn) || Number.isNaN(Date.parse(s.checkedOn))) {
      out.push(`${where} : source « ${s.label} » sans date de consultation (AAAA-MM-JJ).`);
    } else if (s.checkedOn > today) {
      out.push(`${where} : source « ${s.label} » consultée dans le futur (${s.checkedOn}).`);
    }
    return out;
  });
}

const hasOfficial = (sources: Source[]) => sources.some((s) => s.kind === "official");

function factProblems(where: string, fact: Fact, round: Round | null, today: string): string[] {
  const out = sourceProblems(where, fact.sources, today);
  if (fact.reliability === "official") {
    if (round && round.reliability === "candidates") out.push(`${where} : fait officiel dans un tour non officiel (« ${fact.text} »).`);
    else if (!hasOfficial(fact.sources)) out.push(`${where} : fait officiel sans source officielle (« ${fact.text} »).`);
  }
  return out;
}

export function catalogProblems(catalog: Catalog, today: string): string[] {
  const out: string[] = [];
  const categoryKeys = new Set(catalog.categories.map((c) => c.key));
  const tagsWithExercises = new Set(catalog.exercises.flatMap((e) => e.tags));

  // Un nom ne désigne qu'une entreprise (fiches et membres de catégorie confondus).
  // Pour chaque nom normalisé : les entreprises qui le portent, et l'écriture qui a créé le conflit.
  const owners = new Map<string, { keys: Set<string>; spelling: string }>();
  const claim = (name: string, key: string) => {
    const k = orgNameKey(name);
    if (!k) return;
    const seen = owners.get(k);
    if (!seen) owners.set(k, { keys: new Set([key]), spelling: name });
    else if (!seen.keys.has(key)) owners.set(k, { keys: new Set([...seen.keys, key]), spelling: name });
  };
  for (const c of catalog.companies) for (const n of [c.name, ...c.aliases]) claim(n, c.key);
  for (const cat of catalog.categories) for (const m of cat.members) for (const n of [m.name, ...m.aliases]) claim(n, m.key);

  for (const company of catalog.companies) {
    if (!SLUG.test(company.key)) out.push(`${company.key} : clé invalide.`);
    if (!categoryKeys.has(company.categoryKey)) out.push(`${company.key} : catégorie « ${company.categoryKey} » introuvable.`);
    if (company.period) out.push(...factProblems(`${company.key} (période)`, company.period, null, today));
    if (company.opensOn && (!/^\d{2}-\d{2}$/.test(company.opensOn) || company.period?.reliability !== "official")) {
      out.push(`${company.key} : jour d'ouverture sans période officielle.`);
    }
    for (const fact of company.facts) out.push(...factProblems(company.key, fact, null, today));
    out.push(...sourceProblems(`${company.key} (ressources)`, company.resources.map((r) => ({ ...r, label: r.title })), today));
    const seen = new Set<string>();
    for (const round of company.rounds) {
      const where = roundKey(company.key, round);
      if (!SLUG.test(round.slug)) out.push(`${where} : clé de tour invalide.`);
      if (seen.has(round.slug)) out.push(`${where} : tour en double.`);
      seen.add(round.slug);
      out.push(...sourceProblems(where, round.sources, today));
      // Ce qu'est le tour (son résumé) repose sur ses sources ; seule l'issue (l'offre) s'en passe.
      if (!round.final && round.sources.length === 0) out.push(`${where} : tour sans source.`);
      if (round.reliability === "official" && !hasOfficial(round.sources)) out.push(`${where} : dit officiel sans source officielle.`);
      for (const fact of round.facts) out.push(...factProblems(where, fact, round, today));
      for (const tag of round.practiceTags) {
        if (!tagsWithExercises.has(tag)) out.push(`${where} : aucun exercice pour « ${tag} ».`);
      }
    }
  }

  for (const { keys, spelling } of owners.values()) {
    if (keys.size > 1) out.push(`« ${spelling} » désigne deux entreprises (${[...keys].sort().join(", ")}).`);
  }

  const exerciseKeys = new Set<string>();
  for (const e of catalog.exercises) {
    if (!SLUG.test(e.key)) out.push(`${e.key} : clé d'exercice invalide.`);
    // `v-<id>` range mes tests et essais sur une variante privée (`prep/db.ts`, `variantKey`).
    if (e.key.startsWith("v-")) out.push(`${e.key} : clé réservée aux exercices inventés sur le modèle des tiens (v-…).`);
    if (exerciseKeys.has(e.key)) out.push(`${e.key} : exercice en double.`);
    exerciseKeys.add(e.key);
    if (!/^[A-Za-z_][A-Za-z0-9_]*\s*\(.*\)/.test(e.signature)) out.push(`${e.key} : signature illisible.`);
    if (!/^def test/m.test(e.exampleTests)) out.push(`${e.key} : aucun test d'exemple.`);
  }
  return out;
}
