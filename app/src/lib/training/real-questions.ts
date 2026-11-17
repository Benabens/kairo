/**
 * Entraînement — les questions VUES EN VRAI (glossaire : `CONTEXT.md`), catalogue PUBLIC : des
 * problèmes que des candidats disent avoir eus en entretien chez une firme, chacun avec sa source,
 * sa date de lecture et une citation de la page (≤ 25 mots) qui le prouve. Le titre et le résumé
 * sont dans NOS mots (jamais l'énoncé recopié) ; l'énoncé se lit sur la plateforme liée.
 *
 * Vit dans le dépôt, relu en PR (comme le catalogue de la préparation), jamais en base et jamais
 * nourri par le contenu d'un compte : les questions de test réelles d'un compte restent à lui.
 * Le MCP en garde une copie générée (`npm run sync:training`).
 */
import type { Space } from "./plan";
import { SPACES } from "./plan";
import { REAL_QUESTIONS_DATA } from "./data/real-questions";

export interface RealSource {
  /** Ce qu'on lit en cliquant (« Retour de candidat sur LeetCode Discuss »). */
  label: string;
  url: string;
  /** AAAA-MM-JJ : le jour où la page a été lue. */
  checkedOn: string;
  /** Les mots de la page qui disent que la question a été posée chez cette firme (≤ 25 mots). */
  quote: string;
}

export interface RealSighting {
  /** Nom de la firme tel qu'on l'écrit (« Jane Street »). */
  company: string;
  /** Autres noms de la firme (« JPMorgan Chase ») : une candidature sous l'un d'eux la vise aussi. */
  aliases?: string[];
  /** Le poste ou le tour, quand la source le dit (« Stage SWE, test en ligne »). */
  context?: string;
  source: RealSource;
}

export interface RealQuestion {
  /** Clé stable (`^[a-z0-9][a-z0-9-]*$`) : celle des passages (`training_review.real_key`). */
  key: string;
  space: Space;
  title: string;
  summary: string;
  /** Compétences, au vocabulaire des questions (`questions/tags.ts`). */
  skills: string[];
  /** Où lire l'énoncé et s'exercer (LeetCode, HackerRank…), quand il existe. */
  platform: { label: string; url: string } | null;
  /** La difficulté donnée par la plateforme. */
  difficulty?: "easy" | "medium" | "hard";
  seenAt: RealSighting[];
}

export const REAL_QUESTIONS: readonly RealQuestion[] = REAL_QUESTIONS_DATA;

const KEY = /^[a-z0-9][a-z0-9-]{0,79}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const https = (u: string) => /^https:\/\/[^\s]+$/.test(u);

/** Les erreurs du catalogue (vide = valide). Le test du catalogue échoue sur la première. */
export function validateRealQuestions(list: readonly RealQuestion[], today = "9999-12-31"): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const q of list) {
    const where = `« ${q.key} »`;
    if (!KEY.test(q.key)) out.push(`${where} : clé invalide (minuscules, chiffres, tirets).`);
    if (seen.has(q.key)) out.push(`${where} : la même clé deux fois.`);
    seen.add(q.key);
    if (!(SPACES as readonly string[]).includes(q.space)) out.push(`${where} : espace inconnu.`);
    if (!q.title.trim() || q.title.length > 120) out.push(`${where} : titre vide ou trop long.`);
    if (!q.summary.trim() || q.summary.length > 400) out.push(`${where} : résumé vide ou trop long.`);
    if (q.platform && !https(q.platform.url)) out.push(`${where} : lien de plateforme non https.`);
    for (const k of q.skills) if (!/^[a-z0-9][a-z0-9+#.-]{0,39}$/.test(k)) out.push(`${where} : compétence « ${k} » hors vocabulaire.`);
    if (q.seenAt.length === 0) out.push(`${where} : aucune firme où la question a été vue.`);
    for (const s of q.seenAt) {
      const w = `${where} chez ${s.company || "?"}`;
      if (!s.company.trim()) out.push(`${w} : firme sans nom.`);
      if (!https(s.source.url)) out.push(`${w} : source non https.`);
      if (!s.source.label.trim()) out.push(`${w} : source sans libellé.`);
      if (!DAY.test(s.source.checkedOn) || s.source.checkedOn > today) out.push(`${w} : date de lecture invalide.`);
      if (!s.source.quote.trim()) out.push(`${w} : citation absente.`);
      if (words(s.source.quote) > 25) out.push(`${w} : citation de plus de 25 mots.`);
    }
  }
  return out;
}
