/**
 * Les champs liste de la veille (`competences`, `priorites`, `projets`, `sources`) acceptent un
 * tableau OU un texte (18/11) : un client dont le schéma d'outils est en cache (le connecteur
 * claude.ai) envoie un champ qu'il ne connaît pas comme une chaîne, et un modèle écrit volontiers
 * une liste à puces. Le texte peut être du JSON (le tableau sérialisé) ou une ligne / une puce par
 * élément ; il est ensuite validé EXACTEMENT comme un tableau. Le schéma publié le dit
 * (`anyOf: [array, string]`), pour Claude comme pour ChatGPT.
 */
import { z } from "zod";

/** Puce ou numéro en début de ligne : « - », « * », « • », « · », « – », « — », « 1. », « 2) ». */
const PUCE = /^\s*(?:[-*•·–—]|\d+[.)])\s+/;

/** Le texte reçu → les éléments bruts : JSON d'abord, sinon une ligne par élément (puces retirées). */
export function elements(text: string): unknown[] {
  const t = text.trim();
  if (!t) return [];
  if (t.startsWith("[") || t.startsWith("{")) {
    try {
      const v: unknown = JSON.parse(t);
      if (Array.isArray(v)) return v;
      if (v && typeof v === "object") return [v];
    } catch {
      /* pas du JSON : lu ligne à ligne */
    }
  }
  return t
    .split(/\r?\n/)
    .map((l) => l.replace(PUCE, "").trim())
    .filter(Boolean);
}

/**
 * Un champ liste tolérant : tableau, ou texte lu par `elements` puis converti ligne à ligne par
 * `ligne` (une ligne peut donner plusieurs éléments). Un élément déjà objet (JSON) passe tel quel.
 */
export function liste<T extends z.ZodType>(item: T, max: number, ligne: (l: string) => unknown | unknown[]) {
  return z
    .union([z.array(item).max(max), z.string().max(20_000)])
    .transform((v) => (typeof v === "string" ? elements(v).flatMap((e) => (typeof e === "string" ? ligne(e) : [e])) : v))
    .pipe(z.array(item).max(max));
}

/** « Python, SQL ; RAG » → trois compétences. */
export const competencesDe = (l: string): string[] =>
  l
    .split(/[,;]/)
    .map((s) => s.trim())
    .filter(Boolean);

const NIVEAUX_TEXTE: [RegExp, "indispensable" | "utile" | "bonus"][] = [
  [/^(indispensables?|essentiel(le)?s?|core|must)$/i, "indispensable"],
  [/^(utiles?|useful|nice)$/i, "utile"],
  [/^(bonus|en plus|optionnel(le)?s?)$/i, "bonus"],
];
const niveauDe = (s: string) => NIVEAUX_TEXTE.find(([re]) => re.test(s.trim()))?.[1] ?? null;

/**
 * « Python : indispensable », « Docker — utile », « Kubernetes (bonus) » → une priorité ;
 * « Indispensable : Python, SQL » → une par compétence. Sans niveau lisible : la ligne telle
 * quelle, que la validation refuse avec son message.
 */
export function prioritesDe(l: string): unknown[] {
  const paren = /^(.*?)\s*\(([^)]+)\)\s*$/.exec(l);
  const [a, b] = paren ? [paren[1] ?? "", paren[2] ?? ""] : l.split(/\s*[:—–=]\s*|\s+-\s+/, 2).map((s) => s ?? "");
  const niveauFin = niveauDe(b ?? "");
  if (a && niveauFin) return competencesDe(a).map((competence) => ({ competence, niveau: niveauFin }));
  const niveauDebut = niveauDe(a ?? "");
  if (niveauDebut && b) return competencesDe(b).map((competence) => ({ competence, niveau: niveauDebut }));
  return [l];
}

/** « [x] Déployer un agent — avec ses évals » → { titre, detail, fait: true }. */
export function projetDe(l: string): { titre: string; detail?: string; fait?: boolean } {
  let t = l;
  let fait: boolean | undefined;
  const coche = /^(\[[ xX✓]?\]|✅|☑️?|☐)\s*/.exec(t);
  if (coche) {
    fait = /[xX✓✅☑]/.test(coche[1] ?? "");
    t = t.slice(coche[0].length);
  }
  const [titre, ...reste] = t.split(/\s+[—–]\s+/);
  const detail = reste.join(" — ").trim();
  return { titre: (titre ?? "").trim(), ...(detail && { detail }), ...(fait !== undefined && { fait }) };
}

/** « Roadmap FDE — https://… (A. Martin) » → { url, titre, auteur }. Sans adresse : refusée par la validation. */
export function sourceDe(l: string): { url: string; titre?: string; auteur?: string } {
  const m = /\bhttps?:\/\/[^\s<>()"']+/i.exec(l);
  if (!m) return { url: l };
  const url = m[0].replace(/[.,;:!?]+$/, "");
  let reste = `${l.slice(0, m.index)} ${l.slice(m.index + m[0].length)}`;
  let auteur: string | undefined;
  const par = /\(([^)]+)\)\s*$/.exec(reste.trim());
  if (par) {
    auteur = (par[1] ?? "").replace(/^(par|by)\s+/i, "").trim() || undefined;
    reste = reste.trim().slice(0, -par[0].length);
  }
  const titre = reste
    .replace(/[[\]]/g, " ")
    .replace(/^[\s:—–|-]+|[\s:—–|-]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return { url, ...(titre && { titre }), ...(auteur && { auteur }) };
}
