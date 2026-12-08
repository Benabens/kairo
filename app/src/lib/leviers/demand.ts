/**
 * Compétences demandées (242) — ce que demandent les Offres du rôle d'une Fiche cible, et la
 * Prochaine compétence (`CONTEXT.md` › Leviers). Tout se compte en base (`skill_demand`,
 * `skill_demand_offers`) ; ici, la forme de la réponse et les phrases qui l'expliquent. Rien n'est
 * recalculé ni pondéré : un nombre affiché est un nombre d'offres.
 * Partagé avec le MCP (copie générée `mcp/src/kairo/generated/training.ts`).
 */
import { SKILL_PRIORITIES, type SkillPriority } from "./veille";

/** D'où vient une Compétence acquise : Mes compétences (sujet avec contenu) ou le CV de base. */
export type HeldFrom = "competences" | "cv";

export interface DemandSkill {
  key: string;
  label: string;
  /** Nombre d'Offres du rôle qui la citent (une fois par offre). */
  offers: number;
  /** Priorité que lui donne la fiche, si elle la cite. */
  priority: SkillPriority | null;
  held: boolean;
}

export interface NextSkill {
  key: string;
  label: string;
  offers: number;
  priority: SkillPriority | null;
  /** `offers` : la plus demandée non acquise ; `fiche` : aucune offre du rôle, la fiche décide. */
  basis: "offers" | "fiche";
}

export interface SkillDemand {
  role: string;
  /** Les mots du rôle que doit contenir le titre d'une offre, tels que la personne les a écrits. */
  words: string[];
  /** Nombre d'Offres du rôle. */
  offers: number;
  skills: DemandSkill[];
  next: NextSkill | null;
  held: Record<string, HeldFrom>;
}

/** Les offres d'une compétence : les plus récentes, et combien il y en a en tout. */
export interface DemandOffers {
  total: number;
  offers: DemandOffer[];
}

export interface DemandOffer {
  id: string;
  title: string;
  company: string | null;
  location: string | null;
  kind: string | null;
  postedOn: string | null;
}

type Row = Record<string, unknown>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isRow = (v: unknown): v is Row => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);
const count = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);
const priority = (v: unknown): SkillPriority | null => (SKILL_PRIORITIES as readonly unknown[]).includes(v) ? (v as SkillPriority) : null;

function toSkill(r: unknown): DemandSkill | null {
  if (!isRow(r)) return null;
  const key = text(r.key);
  const label = text(r.label);
  const offers = count(r.offers);
  if (!key || !label || offers === null) return null;
  // La base rend d'où la compétence est acquise (« competences », « cv ») ou null.
  return { key, label, offers, priority: priority(r.priority), held: r.held === "competences" || r.held === "cv" };
}

function toNext(r: unknown): NextSkill | null {
  const s = toSkill(r);
  if (!s || !isRow(r)) return null;
  return { key: s.key, label: s.label, offers: s.offers, priority: s.priority, basis: r.basis === "fiche" ? "fiche" : "offers" };
}

/** Réponse de `skill_demand`, ou null si elle n'a pas la forme attendue (le bloc ne s'affiche pas). */
export function parseDemand(raw: unknown): SkillDemand | null {
  if (!isRow(raw)) return null;
  const role = text(raw.role);
  const offers = count(raw.offers);
  if (!role || offers === null || !Array.isArray(raw.skills)) return null;
  const held: Record<string, HeldFrom> = {};
  if (isRow(raw.held)) for (const [k, v] of Object.entries(raw.held)) if (v === "competences" || v === "cv") held[k] = v;
  return {
    role,
    words: Array.isArray(raw.words) ? raw.words.filter((w): w is string => typeof w === "string" && !!w) : [],
    offers,
    skills: raw.skills.map(toSkill).filter((s): s is DemandSkill => !!s),
    next: toNext(raw.next),
    held,
  };
}

/** Réponse de `skill_demand_offers` : les offres d'une compétence (ou du rôle), les plus récentes d'abord. */
export function parseDemandOffers(raw: unknown): DemandOffers | null {
  if (!isRow(raw) || !Array.isArray(raw.offers)) return null;
  const offers: DemandOffer[] = [];
  for (const r of raw.offers) {
    if (!isRow(r) || typeof r.id !== "string" || !UUID.test(r.id)) continue;
    const title = text(r.title);
    if (!title) continue;
    offers.push({
      id: r.id,
      title,
      company: text(r.company),
      location: text(r.location),
      kind: text(r.kind),
      postedOn: text(r.posted_at)?.slice(0, 10) ?? null,
    });
  }
  return { total: count(raw.total) ?? offers.length, offers };
}

/** « 21 offres », « 1 offre », « aucune offre ». */
export function offersLabel(n: number): string {
  if (n === 0) return "aucune offre";
  return `${n.toLocaleString("fr-FR")} offre${n > 1 ? "s" : ""}`;
}

/** Ce que la fiche dit d'une compétence, dans une phrase (« utile dans ta fiche »). */
const IN_FICHE: Record<SkillPriority, string> = { core: "indispensable", useful: "utile", bonus: "citée" };

/** Le pourquoi chiffré de la Prochaine compétence, en une phrase. */
export function whyNext(d: SkillDemand): string | null {
  const n = d.next;
  if (!n) return null;
  if (n.basis === "fiche") {
    const level = n.priority ? ` ${IN_FICHE[n.priority]}` : "";
    return `Aucune offre ouverte du rôle pour l'instant : c'est la première compétence${level} de ta fiche qui te manque.`;
  }
  const where =
    d.offers === 1 ? "dans la seule offre du rôle" : n.offers === d.offers ? `dans les ${d.offers.toLocaleString("fr-FR")} offres du rôle` : `dans ${n.offers.toLocaleString("fr-FR")} offres sur ${d.offers.toLocaleString("fr-FR")}`;
  // La fiche passe avant les autres compétences (242) : quand c'est elle qui a choisi, on le dit.
  const fiche = n.priority ? `, ${IN_FICHE[n.priority]} dans ta fiche` : "";
  return `Demandée ${where}${fiche}, absente de tes compétences et de ton CV.`;
}

/** La règle des Offres du rôle, dite avec les mots du rôle. */
export function roleRule(words: string[]): string | null {
  if (!words.length) return null;
  const q = words.map((w) => `« ${w} »`);
  const list = q.length === 1 ? q[0] : `${q.slice(0, -1).join(", ")} et ${q[q.length - 1]}`;
  return `Offres ouvertes dont le titre contient ${list}`;
}
