/**
 * Préparation aux entretiens (page Entretiens › Préparation, migration 143).
 *
 * Deux sources qui ne se mélangent jamais :
 * - le catalogue PUBLIC (fiches par entreprise, tour par tour) : copie versionnée de
 *   `app/src/lib/prep/data/` (`generated/prep-catalogue.ts`, `npm run sync:prep`). Chaque tour et
 *   chaque fait porte SA fiabilité : « official » (source officielle, lien + date de lecture) ou
 *   « candidates » (retours de candidats, non officiel). Un tour non officiel n'est jamais présenté
 *   comme vérifié — même règle que `prep/validate.ts` de l'app ;
 * - l'état PRIVÉ du compte (RLS) : « tu l'as passé » (un entretien rattaché au tour,
 *   `interview.prep_round_key`), son plan de préparation (`prep_plan`, `prep_plan_item`).
 *
 * Entreprise reconnue par égalité de clé normalisée sur son nom et ses alias déclarés, jamais par
 * ressemblance ; une entreprise sans fiche propre hérite de sa catégorie (définition, exercices, plan).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { PREP_CATALOGUE } from "./generated/prep-catalogue.js";
import { jour, lireOuAbsent } from "./lecture.js";
import { companyKey, personText } from "./ressources.js";

// ------------------------------------------------------------------ forme du catalogue (miroir de app/src/lib/prep/types.ts)

export type Reliability = "official" | "candidates";
export interface PrepSource {
  label: string;
  url: string;
  checkedOn: string;
  kind: Reliability;
  quote?: string;
}
export interface PrepFact {
  text: string;
  reliability: Reliability;
  sources: PrepSource[];
}
export interface PrepRound {
  slug: string;
  title: string;
  kind: string;
  reliability: Reliability;
  summary: string;
  facts: PrepFact[];
  optional?: boolean;
  final?: boolean;
  sources: PrepSource[];
  practiceTags: string[];
  explainOwnTest?: boolean;
}
export interface PrepCompanySheet {
  key: string;
  name: string;
  categoryKey: string;
  aliases: string[];
  summary: string;
  period?: PrepFact;
  opensOn?: string;
  facts: PrepFact[];
  rounds: PrepRound[];
  resources: { title: string; url: string; note?: string; checkedOn: string; kind: Reliability }[];
  planSuggestions: { text: string; perWeek: number }[];
}
export interface PrepCategory {
  key: string;
  name: string;
  definition: string;
  members: { key: string; name: string; aliases: string[] }[];
  practiceTags: string[];
  planSuggestions: { text: string; perWeek: number }[];
}
export interface PrepExercise {
  key: string;
  title: string;
  difficulty: "easy" | "medium" | "hard";
  tags: string[];
  summary: string;
  statement: string;
  rules: string[];
  signature: string;
  imports: string[];
  exampleTests: string;
  timeLimitMinutes: number;
}
export interface PrepCatalogue {
  categories: PrepCategory[];
  companies: PrepCompanySheet[];
  exercises: PrepExercise[];
}

// ------------------------------------------------------------------ lecture

export const FIABILITE = { official: "officiel", candidates: "retours de candidats" } as const;
export type Fiabilite = (typeof FIABILITE)[Reliability];

const KIND_FR: Record<string, string> = {
  online_test: "Test en ligne",
  phone_screen: "Appel de présélection",
  technical: "Entretien technique",
  behavioral: "Entretien comportemental",
  case_study: "Étude de cas",
  final_round: "Dernier tour",
  other: "Autre",
};
const DIFF_FR: Record<string, string> = { easy: "facile", medium: "moyen", hard: "difficile" };

export interface Fait {
  texte: string;
  fiabilite: Fiabilite;
  sources: { libelle: string; url: string; lu_le: string; citation: string | null }[];
}
export interface Tour {
  cle: string;
  titre: string;
  type: string;
  /** Fiabilité de l'EXISTENCE du tour : « officiel » ou « retours de candidats » — jamais confondus. */
  fiabilite: Fiabilite;
  resume: string;
  optionnel: boolean;
  faits_officiels: Fait[];
  retours_candidats: Fait[];
  /** État PRIVÉ du compte : un de ses entretiens est rattaché à ce tour (date), sinon null. */
  passe_le: string | null;
  exercices: string[];
}
export interface ExerciceCatalogue {
  cle: string;
  titre: string;
  difficulte: string;
  resume: string;
  consigne: string;
  regles: string[];
  signature: string;
  temps_limite_minutes: number;
}
export interface Preparation {
  entreprise: string;
  cle: string;
  categorie: { nom: string; definition: string };
  fiche_propre: boolean;
  resume: string | null;
  periode: Fait | null;
  bon_a_savoir: Fait[];
  tours: Tour[];
  ressources: { titre: string; url: string; fiabilite: Fiabilite; note: string | null }[];
  exercices: ExerciceCatalogue[];
  plan_suggere: { texte: string; par_semaine: number }[];
  mon_plan: { rappel_le: string | null; lignes: { texte: string; par_semaine: number }[] } | null;
  /** Ajouts PRIVÉS du compte (221, `noter_preparation`), jamais fondus dans le catalogue. */
  mes_ajouts: Ajout[];
}

/** Un ajout de préparation du compte (entreprise × tour), avec sa fiabilité à lui. */
export interface Ajout {
  id: string;
  tour: string;
  cle_tour: string;
  type: string;
  resume: string;
  fiabilite: Fiabilite;
  source: { libelle: string | null; url: string; lu_le: string | null; citation: string | null } | null;
  tour_du_catalogue: boolean;
  ajoute_le: string;
}

const CATALOGUE = PREP_CATALOGUE;

/** Clé d'une entreprise pour les ajouts : celle de sa fiche, sinon son nom en minuscules à tirets. */
export function prepEntryCompanyKey(name: string, cat: PrepCatalogue = CATALOGUE): string {
  return resolvePrepCompany(name, cat)?.key ?? slugKey(name);
}

/** « Test en ligne » → « test-en-ligne » (clé d'un tour nouveau). */
export function slugKey(text: string): string {
  return companyKey(text)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

/** Les domaines des sources OFFICIELLES d'une fiche (tours, faits, période, ressources) : les seuls qui rendent un ajout officiel. */
export function officialHosts(sheet: PrepCompanySheet | null): Set<string> {
  const out = new Set<string>();
  if (!sheet) return out;
  const add = (url: string) => {
    try {
      out.add(new URL(url).hostname.replace(/^www\./, "").toLowerCase());
    } catch {
      /* adresse invalide : ignorée */
    }
  };
  const facts = [...sheet.facts, ...(sheet.period ? [sheet.period] : []), ...sheet.rounds.flatMap((r) => r.facts)];
  for (const src of [...facts.flatMap((f) => f.sources), ...sheet.rounds.flatMap((r) => r.sources)])
    if (src.kind === "official") add(src.url);
  for (const r of sheet.resources) if (r.kind === "official") add(r.url);
  return out;
}

interface PrepEntryRow {
  id: string;
  round_slug: string;
  round_title: string;
  kind: string;
  summary: string;
  reliability: Reliability;
  source_url: string | null;
  source_label: string | null;
  quote: string | null;
  checked_on: string | null;
  position: number | null;
  created_at: string;
}

export const PREP_ENTRY_COLUMNS =
  "id,company_key,company_name,round_slug,round_title,kind,summary,reliability,source_url,source_label,quote,checked_on,position,origin,created_at,updated_at";

/** Les ajouts privés du compte pour une entreprise (221 absente = aucun). */
export async function readPrepEntries(sb: SupabaseClient, key: string, sheet: PrepCompanySheet | null = null): Promise<Ajout[]> {
  const lu = await lireOuAbsent<PrepEntryRow>(() =>
    sb.from("prep_entry").select(PREP_ENTRY_COLUMNS).eq("company_key", key).order("created_at", { ascending: true }).limit(100),
  );
  const slugs = new Set((sheet?.rounds ?? []).map((r) => r.slug));
  return lu.rows.map((r) => ({
    id: String(r.id),
    tour: personText(r.round_title, 120) ?? r.round_slug,
    cle_tour: r.round_slug,
    type: KIND_FR[r.kind] ?? "Autre",
    resume: personText(r.summary, 1200) ?? "",
    fiabilite: FIABILITE[r.reliability === "official" ? "official" : "candidates"],
    source: r.source_url
      ? { libelle: personText(r.source_label, 200), url: r.source_url, lu_le: jour(r.checked_on), citation: personText(r.quote, 400) }
      : null,
    tour_du_catalogue: slugs.has(r.round_slug),
    ajoute_le: jour(r.created_at) ?? "",
  }));
}

function fait(f: PrepFact): Fait {
  return {
    texte: f.text,
    fiabilite: FIABILITE[f.reliability],
    sources: f.sources.map((s) => ({ libelle: s.label, url: s.url, lu_le: s.checkedOn, citation: s.quote ?? null })),
  };
}

/** L'entreprise du catalogue que ce nom désigne (fiche ou membre d'une catégorie), ou null. */
export function resolvePrepCompany(
  name: string,
  cat: PrepCatalogue = CATALOGUE,
): { key: string; name: string; category: PrepCategory; sheet: PrepCompanySheet | null } | null {
  const key = companyKey(name);
  if (!key) return null;
  const sheet = cat.companies.find((c) => [c.name, c.key, ...c.aliases].some((n) => companyKey(n) === key));
  if (sheet) {
    const category = cat.categories.find((c) => c.key === sheet.categoryKey);
    return category ? { key: sheet.key, name: sheet.name, category, sheet } : null;
  }
  for (const category of cat.categories) {
    const m = category.members.find((x) => [x.name, x.key, ...x.aliases].some((n) => companyKey(n) === key));
    if (m) {
      const own = cat.companies.find((c) => c.key === m.key) ?? null;
      return { key: m.key, name: own?.name ?? m.name, category, sheet: own };
    }
  }
  return null;
}

/** Noms des entreprises couvertes par le catalogue (complétions, message « pas de fiche »). */
export function prepCompanyNames(cat: PrepCatalogue = CATALOGUE): string[] {
  const names = new Map<string, string>();
  for (const c of cat.companies) names.set(c.key, c.name);
  for (const g of cat.categories) for (const m of g.members) if (!names.has(m.key)) names.set(m.key, m.name);
  return [...names.values()].sort((a, b) => a.localeCompare(b, "fr"));
}

function exercice(e: PrepExercise): ExerciceCatalogue {
  return {
    cle: e.key,
    titre: e.title,
    difficulte: DIFF_FR[e.difficulty] ?? e.difficulty,
    resume: e.summary,
    consigne: e.statement.length > 2500 ? `${e.statement.slice(0, 2500).trimEnd()} … (coupé)` : e.statement,
    regles: e.rules,
    signature: e.signature,
    temps_limite_minutes: e.timeLimitMinutes,
  };
}

/**
 * Préparation pour une entreprise : catalogue public + état privé du compte. `null` si le catalogue
 * ne la couvre pas. `tour` (facultatif) : ne garde que les tours dont la clé ou le titre contient ces mots.
 */
export async function readPreparation(
  sb: SupabaseClient,
  name: string,
  tour?: string,
  cat: PrepCatalogue = CATALOGUE,
): Promise<Preparation | null> {
  const hit = resolvePrepCompany(name, cat);
  if (!hit) return null;
  const { key, category, sheet } = hit;

  // État privé : les tours rattachés à un entretien du compte, et son plan (143 absente = rien).
  const [passed, plans] = await Promise.all([
    lireOuAbsent<{ prep_round_key: string | null; held_on: string }>(() =>
      sb.from("interview").select("prep_round_key,held_on").not("prep_round_key", "is", null).limit(500),
    ),
    lireOuAbsent<{ id: string; remind_on: string | null }>(() =>
      sb.from("prep_plan").select("id,remind_on").eq("company_key", key).limit(1),
    ),
  ]);
  const plan = plans.rows[0];
  const items = plan
    ? await lireOuAbsent<{ text: string; per_week: number; position: number }>(() =>
        sb.from("prep_plan_item").select("text,per_week,position").eq("plan_id", plan.id).order("position", { ascending: true }).limit(50),
      )
    : { rows: [] };

  const fold = (s: string) => companyKey(s);
  const wanted = tour ? fold(tour) : "";
  const rounds = (sheet?.rounds ?? []).filter((r) => !wanted || fold(`${r.slug} ${r.title}`).includes(wanted));
  const tags = new Set<string>([...category.practiceTags, ...rounds.flatMap((r) => r.practiceTags)]);
  const exercises = cat.exercises.filter((e) => e.tags.some((t) => tags.has(t)));

  const tours: Tour[] = rounds.map((r) => {
    const rk = `${key}:${r.slug}`;
    const mine = passed.rows
      .filter((p) => p.prep_round_key === rk)
      .map((p) => jour(p.held_on) ?? "")
      .sort()
      .reverse();
    return {
      cle: r.slug,
      titre: r.title,
      type: KIND_FR[r.kind] ?? "Autre",
      fiabilite: FIABILITE[r.reliability],
      resume: r.summary,
      optionnel: r.optional === true,
      faits_officiels: r.facts.filter((f) => f.reliability === "official").map(fait),
      retours_candidats: r.facts.filter((f) => f.reliability === "candidates").map(fait),
      passe_le: mine[0] || null,
      exercices: r.final ? [] : exercises.filter((e) => e.tags.some((t) => r.practiceTags.includes(t))).map((e) => e.title),
    };
  });

  const mesAjouts = await readPrepEntries(sb, key, sheet);

  return {
    mes_ajouts: mesAjouts,
    entreprise: hit.name,
    cle: key,
    categorie: { nom: category.name, definition: category.definition },
    fiche_propre: sheet !== null,
    resume: sheet?.summary ?? null,
    periode: sheet?.period ? fait(sheet.period) : null,
    bon_a_savoir: (sheet?.facts ?? []).map(fait),
    tours,
    ressources: (sheet?.resources ?? []).map((r) => ({ titre: r.title, url: r.url, fiabilite: FIABILITE[r.kind], note: r.note ?? null })),
    exercices: exercises.slice(0, 8).map(exercice),
    plan_suggere: (sheet?.planSuggestions.length ? sheet.planSuggestions : category.planSuggestions).map((p) => ({
      texte: p.text,
      par_semaine: p.perWeek,
    })),
    mon_plan: plan
      ? {
          rappel_le: jour(plan.remind_on),
          lignes: (items.rows as { text: string; per_week: number }[])
            .map((i) => ({ texte: personText(i.text, 200) ?? "", par_semaine: i.per_week }))
            .filter((i) => i.texte),
        }
      : null,
  };
}

function faitLine(f: Fait): string {
  const src = f.sources
    .slice(0, 2)
    .map((s) => `${s.libelle}, lu le ${s.lu_le}`)
    .join(" ; ");
  return `- ${f.texte}${src ? ` (source : ${src})` : ""}`;
}

/** Fiche Markdown : les tours officiels et les retours de candidats sont écrits À PART, jamais fondus. */
export function preparationMarkdown(p: Preparation): string {
  const lines = [
    `# Préparation — ${p.entreprise}`,
    "",
    "> Catalogue public de Kairo. « Officiel » = confirmé par une source officielle (lien, date de lecture) ;",
    "> « retours de candidats » = non officiel, à présenter comme tel. « Passé le » = un entretien de la personne rattaché au tour.",
    "",
    `- Catégorie : ${p.categorie.nom} — ${p.categorie.definition}`,
  ];
  if (!p.fiche_propre) lines.push("- Pas de fiche propre : seuls la catégorie, ses exercices et son plan s'appliquent.");
  if (p.resume) lines.push(`- ${p.resume}`);
  if (p.periode) lines.push(`- Période (${p.periode.fiabilite}) : ${p.periode.texte}`);
  if (p.bon_a_savoir.length) {
    lines.push("", "## Bon à savoir", "");
    for (const f of p.bon_a_savoir) lines.push(`${faitLine(f)} [${f.fiabilite}]`);
  }
  if (p.tours.length) lines.push("", "## Tours", "");
  for (const t of p.tours) {
    const etat = t.passe_le ? ` · tu l'as passé le ${t.passe_le}` : "";
    lines.push(
      `### ${t.titre} — ${t.fiabilite === "officiel" ? "tour OFFICIEL" : "tour NON OFFICIEL (d'après des retours de candidats)"}${t.optionnel ? " · n'a pas toujours lieu" : ""}${etat}`,
      "",
      `${t.type}. ${t.resume}`,
    );
    if (t.faits_officiels.length) lines.push("", "Officiel :", ...t.faits_officiels.map(faitLine));
    if (t.retours_candidats.length)
      lines.push("", "D'après des retours de candidats (non officiel) :", ...t.retours_candidats.map(faitLine));
    if (t.exercices.length) lines.push("", `Pour s'entraîner : ${t.exercices.join(" · ")}`);
    lines.push("");
  }
  if (p.exercices.length) {
    lines.push("## Exercices d'entraînement (inventés par Kairo, jamais tirés d'un vrai test)", "");
    for (const e of p.exercices) lines.push(`- ${e.titre} (${e.difficulte}, ${e.temps_limite_minutes} min) — ${e.resume}`);
    lines.push("");
  }
  if (p.ressources.length) {
    lines.push("## Ressources", "");
    for (const r of p.ressources) lines.push(`- ${r.titre} [${r.fiabilite}] — ${r.url}${r.note ? ` (${r.note})` : ""}`);
    lines.push("");
  }
  if (p.mes_ajouts.length) lines.push(...ajoutsMarkdown(p.mes_ajouts));
  if (p.mon_plan) {
    lines.push("## Mon plan", "");
    if (p.mon_plan.rappel_le) lines.push(`Rappel le ${p.mon_plan.rappel_le}.`);
    for (const l of p.mon_plan.lignes) lines.push(`- ${l.texte} (${l.par_semaine} × par semaine)`);
  } else if (p.plan_suggere.length) {
    lines.push("## Plan suggéré", "");
    for (const l of p.plan_suggere) lines.push(`- ${l.texte} (${l.par_semaine} × par semaine)`);
  }
  return lines.join("\n").trimEnd();
}

/** Les ajouts du compte, à part du catalogue : chacun avec SA fiabilité. */
export function ajoutsMarkdown(list: Ajout[]): string[] {
  const lines = ["## Tes ajouts (privés, pas le catalogue de Kairo)", ""];
  for (const a of list) {
    const src = a.source ? ` (source : ${a.source.libelle ?? a.source.url}${a.source.lu_le ? `, lu le ${a.source.lu_le}` : ""})` : "";
    lines.push(`- ${a.tour} [${a.fiabilite === "officiel" ? "officiel" : "non officiel, retours de candidats"}] — ${a.resume}${src}`);
  }
  lines.push("");
  return lines;
}
