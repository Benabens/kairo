/**
 * Ce que partagent `ajouter_veille` et `modifier_veille` : les champs d'une cible de compétences
 * (222), leur nettoyage (règles de l'app, `kairo/veille.ts`) et la capture.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import type { Ctx } from "../../core/context.js";
import { KairoError } from "../../core/errors.js";
import { inline } from "../../kairo/tiers.js";
import {
  cleanPriority,
  cleanProjects,
  cleanSkills,
  cleanSources,
  cleanSourceUrl,
  MAX_NOTES,
  MAX_PROJECTS,
  MAX_ROLE,
  MAX_SOURCES,
  type SkillPriority,
  type TargetProject,
  type TargetSource,
} from "../../kairo/veille.js";
import { decodeImage, fetchImage, type Image } from "../../kairo/veille-capture.js";
import { competencesDe, liste, prioritesDe, projetDe, sourceDe } from "./_listes.js";

export const NIVEAUX = ["indispensable", "utile", "bonus"] as const;

/** Compétences : tableau, ou texte (une ligne ou des virgules par compétence). */
export const COMPETENCES = liste(z.string().trim().min(1).max(60), 40, competencesDe).pipe(z.array(z.string()).min(1));
export const NIVEAU: Record<(typeof NIVEAUX)[number], SkillPriority> = { indispensable: "core", utile: "useful", bonus: "bonus" };
export const NIVEAU_DE: Record<SkillPriority, (typeof NIVEAUX)[number]> = { core: "indispensable", useful: "utile", bonus: "bonus" };

const PRIORITE = z.object({
  competence: z.string().trim().min(1).max(60).describe("La compétence, telle que le post la nomme."),
  niveau: z.enum(NIVEAUX).describe("indispensable · utile · bonus (« en plus »), selon ce que dit le post."),
});
const PROJET = z.object({
  titre: z.string().trim().min(1).max(200).describe("Le projet à faire, en une ligne (« Déployer un agent RAG chez un client fictif »)."),
  detail: z.string().trim().max(500).optional().describe("Une précision courte, si le post en donne une."),
  fait: z.boolean().optional().describe("Déjà fait ? (défaut : non)"),
});
const SOURCE = z.object({
  url: z.string().trim().url().max(2000).describe("Adresse https de la source."),
  titre: z.string().trim().min(1).max(200).optional(),
  auteur: z.string().trim().min(1).max(200).optional(),
});

/** Les champs d'une cible, communs à l'ajout et à la modification. */
export const CIBLE_INPUT = {
  role: z
    .string()
    .trim()
    .min(1)
    .max(MAX_ROLE)
    .optional()
    .describe(
      "Le rôle visé, si le post dit quoi apprendre pour un poste (« Forward Deployed Engineer »). Avec un rôle, la fiche est une cible.",
    ),
  priorites: liste(PRIORITE, 40, prioritesDe)
    .optional()
    .describe(
      "La priorité de compétences citées. Une compétence absente de `competences` y est ajoutée. Tableau, ou texte : une ligne " +
        "par compétence (« Python : indispensable », « Docker : utile », « Kubernetes : bonus »).",
    ),
  projets: liste(PROJET, MAX_PROJECTS, projetDe)
    .optional()
    .describe(
      "Les projets à faire que le post propose, dans son ordre. Tableau, ou texte : une ligne par projet (« titre — détail » ; " +
        "« [x] » devant = déjà fait).",
    ),
  sources: liste(SOURCE, MAX_SOURCES, sourceDe)
    .optional()
    .describe(
      "Les sources que le post cite (roadmap, article, cours), en plus du post lui-même. Tableau, ou texte : une ligne par " +
        "source (« titre — https://… (auteur) »).",
    ),
  notes: z.string().trim().min(1).max(MAX_NOTES).optional().describe("Les notes de la personne sur cette fiche."),
};

type CibleArgs = {
  role?: string | null;
  priorites?: { competence: string; niveau: (typeof NIVEAUX)[number] }[];
  projets?: { titre: string; detail?: string; fait?: boolean }[];
  sources?: { url: string; titre?: string; auteur?: string }[];
  notes?: string | null;
};

export interface Cible {
  role: string | null;
  skills: string[];
  priority: Record<string, SkillPriority> | null;
  projects: TargetProject[] | null;
  sources: TargetSource[] | null;
  /** Les colonnes à écrire (seulement celles données). */
  colonnes: Record<string, unknown>;
}

/** Les champs de cible donnés, nettoyés comme l'app ; une source qui n'est pas https est refusée (jamais écartée en silence). */
export function cibleDe(args: CibleArgs, skills: readonly string[]): Cible {
  const all = args.priorites?.length ? cleanSkills([...skills, ...args.priorites.map((p) => p.competence)]) : [...skills];
  const colonnes: Record<string, unknown> = {};
  const role = args.role === undefined ? undefined : args.role === null ? null : args.role.replace(/\s+/g, " ").trim() || null;
  if (role !== undefined) colonnes.role = role;
  let priority: Record<string, SkillPriority> | null = null;
  if (args.priorites !== undefined) {
    priority = cleanPriority(all, Object.fromEntries(args.priorites.map((p) => [p.competence, NIVEAU[p.niveau]])));
    colonnes.skill_priority = priority;
  }
  let projects: TargetProject[] | null = null;
  if (args.projets !== undefined) {
    projects = cleanProjects(args.projets.map((p) => ({ title: p.titre, detail: p.detail ?? null, done: p.fait === true })));
    colonnes.projects = projects;
  }
  let sources: TargetSource[] | null = null;
  if (args.sources !== undefined) {
    const bad = args.sources.find((s) => !cleanSourceUrl(s.url));
    if (bad) throw new KairoError("entree_invalide", `Une source doit être une adresse https : « ${inline(bad.url, 80)} ».`);
    sources = cleanSources(args.sources.map((s) => ({ url: s.url, title: s.titre ?? null, author: s.auteur ?? null })));
    colonnes.sources = sources;
  }
  if (args.notes !== undefined) colonnes.notes = args.notes === null ? null : args.notes.trim() || null;
  return { role: role ?? null, skills: all, priority, projects, sources, colonnes };
}

/** Les colonnes de la capture d'une fiche (le chemin imposé par la base, l'empreinte des octets attendus). */
export function imageDe(path: string, image: Image): Record<string, unknown> {
  return {
    image_path: path,
    image_mime: image.mime,
    image_bytes: image.bytes.length,
    image_sha256: createHash("sha256").update(image.bytes).digest("hex"),
  };
}

export type CaptureSortie = { statut: "gardee" | "aucune" | "refusee"; raison: string | null };

/**
 * La capture demandée, lue AVANT toute écriture. Base64 invalide → refus (rien d'écrit) ; adresse
 * injoignable ou refusée par son site → la fiche s'écrit sans, et la raison est rendue.
 */
export async function captureDe(
  ctx: Ctx,
  args: { image_url?: string; image_base64?: string },
): Promise<{ image: Image | null; sortie: CaptureSortie }> {
  if (args.image_base64) return { image: decodeImage(args.image_base64), sortie: { statut: "gardee", raison: null } };
  if (!args.image_url) return { image: null, sortie: { statut: "aucune", raison: null } };
  try {
    return { image: await fetchImage(args.image_url, ctx.signal), sortie: { statut: "gardee", raison: null } };
  } catch (e) {
    if (!(e instanceof KairoError)) throw e;
    return { image: null, sortie: { statut: "refusee", raison: e.message } };
  }
}

export const FICHE_SORTIE = z.object({
  id: z.string().nullable(),
  resume: z.string(),
  competences: z.array(z.string()),
  role: z.string().nullable(),
  capture: z.boolean().describe("La fiche a-t-elle une capture ?"),
});

export const ficheSortie = (id: string, resume: string, skills: readonly string[], role: string | null, capture: boolean) => ({
  id,
  resume: inline(resume, 600),
  competences: skills.map((s) => inline(s, 60)),
  role: role ? inline(role, MAX_ROLE) : null,
  capture,
});

const pluriel = (n: number, un: string, des: string) => `${n} ${n > 1 ? des : un}`;

/** Ce qui a été écrit, en une phrase, pour la personne. */
export function resumeCible(
  debut: string,
  fiche: { role: string | null; competences: string[] },
  cible: Pick<Cible, "projects" | "sources" | "priority">,
  capture: CaptureSortie,
): string {
  const parts = [
    fiche.role ? `cible « ${fiche.role} »` : null,
    pluriel(fiche.competences.length, "compétence", "compétences"),
    cible.priority && Object.keys(cible.priority).length
      ? `${Object.values(cible.priority).filter((p) => p === "core").length} indispensable(s)`
      : null,
    cible.projects?.length ? pluriel(cible.projects.length, "projet à faire", "projets à faire") : null,
    cible.sources?.length ? pluriel(cible.sources.length, "source", "sources") : null,
    capture.statut === "gardee" ? "avec sa capture" : null,
  ].filter(Boolean);
  const refus = capture.statut === "refusee" ? ` Capture non gardée : ${capture.raison}` : "";
  return `${debut} : ${parts.join(", ")}.${refus}`;
}
