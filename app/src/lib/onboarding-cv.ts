/**
 * Accueil › Ton CV : ce que Kairo tire d'un CV pour préremplir les étapes suivantes.
 *
 * Par des règles et rien d'autre (docs/REGLES.md § Mon CV : le PDF se lit dans le navigateur,
 * jamais par le serveur ni par un modèle). Chaque fait garde la ligne qui le prouve, montrée à
 * la personne ; une ligne qui ne prouve rien ne donne rien — on ne devine pas. L'en-tête du CV
 * (nom, contact) n'est jamais lu ici. Ce qui est tiré s'ajoute à ce que la personne a déjà
 * dit, sans jamais le remplacer.
 */
import type { DraftLine } from "./cv/split";
import { LANGUAGES } from "./feasibility";
import type { StudyLevel } from "./types";

export interface CvFact<T> {
  value: T;
  /** La ligne du CV qui le prouve, telle qu'elle est écrite. */
  line: string;
}

export interface CvFacts {
  studyLevel: CvFact<StudyLevel> | null;
  languages: CvFact<string>[];
  skills: CvFact<string>[];
}

export const CV_SKILLS_MAX = 12;

/** Un mot entier, accents compris (`\b` s'arrête aux lettres accentuées). */
function words(alternatives: string): RegExp {
  return new RegExp(`(?<![\\p{L}\\d])(${alternatives})(?![\\p{L}])`, "iu");
}

/** Du plus haut au plus bas : le plus haut niveau trouvé est celui de la personne. */
const LEVEL_RULES: readonly [StudyLevel, RegExp][] = [
  ["phd", words("ph\\.?\\s?d|doctorat|doctorate|doctoral")],
  ["msc", words("master|masters|msc|m\\.\\s?sc|meng|m\\.\\s?eng|mba")],
  ["bsc", words("bachelor|bachelier|bsc|b\\.\\s?sc|beng|b\\.\\s?eng|licence|undergraduate|cpge|classes? pr[ée]paratoires?")],
  ["highschool", words("baccalaur[ée]at|bac|high school|lyc[ée]e|maturit[ée]|gymnase|a-levels?|abitur")],
];

/** Noms anglais (et quelques formes courantes) des langues de la liste. */
const LANGUAGE_ALIASES: Record<string, string> = {
  english: "en", french: "fr", german: "de", deutsch: "de", spanish: "es", "español": "es", italian: "it",
  portuguese: "pt", dutch: "nl", hebrew: "he", arabic: "ar", chinese: "zh", mandarin: "zh", japanese: "ja",
  korean: "ko", russian: "ru", polish: "pl", swedish: "sv", danish: "da", norwegian: "no", finnish: "fi",
  greek: "el", turkish: "tr", hindi: "hi", czech: "cs", romanian: "ro", hungarian: "hu", ukrainian: "uk",
  persian: "fa", farsi: "fa", vietnamese: "vi", thai: "th", indonesian: "id", catalan: "ca", bulgarian: "bg",
  croatian: "hr", serbian: "sr", slovak: "sk", slovenian: "sl", estonian: "et", latvian: "lv", lithuanian: "lt",
  bengali: "bn", urdu: "ur", malay: "ms",
};

const LANGUAGE_BY_WORD = new Map<string, string>([
  ...LANGUAGES.map((l) => [fold(l.label), l.code] as [string, string]),
  ...Object.entries(LANGUAGE_ALIASES).map(([word, code]) => [fold(word), code] as [string, string]),
]);

/** Une rubrique de langues, ou une ligne qui commence par « Langues : ». */
const LANGUAGE_SECTION = /^(langues?|languages?|sprachen)\b/i;
/** Ce qui suit une langue et n'est pas une compétence : niveau, certificat. */
const LEVEL_WORD = /^(natif|native|maternelle|mother tongue|courant|fluent|bilingue|bilingual|notions?|basic|interm[ée]diaire|intermediate|avanc[ée]|advanced|scolaire|professional|professionnel|[abc][12]|toefl|toeic|ielts|dele|delf|dalf|goethe|cambridge)$/i;
/** Rubriques de compétences reconnues par leur titre (en plus des lignes « skills » du découpage). */
const SKILLS_SECTION = /^(comp[ée]tences|skills|technical skills|outils|tools|technologies|informatique|programming|programmation|langages)\b/i;

function fold(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

/** Le texte d'une ligne sans son étiquette (« Langues : … » → « … »). */
function afterLabel(text: string): { label: string; rest: string } {
  const m = /^([^:：]{2,40})\s*[:：]\s*(.+)$/.exec(text);
  return m ? { label: m[1].trim(), rest: m[2] } : { label: "", rest: text };
}

function tokens(text: string): string[] {
  return text
    .replace(/\([^)]*\)/g, " ")
    .split(/[,;•|·/•·]|\s[-–—]\s|\s{2,}/)
    .map((t) => t.replace(/\s+/g, " ").replace(/^[\s.:–—-]+|[\s.:–—-]+$/g, ""))
    .filter(Boolean);
}

function languageOf(token: string): string | null {
  const words = fold(token).split(/\s+/);
  // « Anglais courant », « English (C1) » : la langue est le premier mot.
  return LANGUAGE_BY_WORD.get(words[0]) ?? null;
}

/** Les faits que le CV prouve : niveau d'études, langues, compétences. */
export function factsFromCv(lines: readonly DraftLine[]): CvFacts {
  let studyLevel: CvFact<StudyLevel> | null = null;
  const languages: CvFact<string>[] = [];
  const skills: CvFact<string>[] = [];
  const seenSkill = new Set<string>();

  for (const line of lines) {
    if (line.kind === "header") continue;
    const text = line.text.replace(/\s+/g, " ").trim();
    if (!text) continue;
    const section = line.section ?? "";

    if (line.kind === "education" || /formation|education|études|etudes|academic/i.test(section)) {
      const found = LEVEL_RULES.find(([, re]) => re.test(text));
      if (found) {
        const rank = (level: StudyLevel) => LEVEL_RULES.findIndex(([l]) => l === level);
        if (!studyLevel || rank(found[0]) < rank(studyLevel.value)) studyLevel = { value: found[0], line: text };
      }
    }

    const { label, rest } = afterLabel(text);
    const languageLine = LANGUAGE_SECTION.test(section) || LANGUAGE_SECTION.test(label);
    const skillsLine = line.kind === "skills" || SKILLS_SECTION.test(section) || SKILLS_SECTION.test(label);
    if (!languageLine && !skillsLine) continue;

    for (const token of tokens(rest)) {
      const code = languageOf(token);
      if (code) {
        if (!languages.some((l) => l.value === code)) languages.push({ value: code, line: text });
        continue;
      }
      if (languageLine) continue;
      const skill = token.slice(0, 40);
      const key = fold(skill);
      if (skill.length < 1 || skill.length > 40 || LEVEL_WORD.test(skill) || /^\d+$/.test(skill) || seenSkill.has(key)) continue;
      // Une phrase n'est pas une compétence : « Travail en équipe et gestion de projet » passe,
      // une ligne de 9 mots non.
      if (skill.split(" ").length > 4) continue;
      if (skills.length < CV_SKILLS_MAX) {
        seenSkill.add(key);
        skills.push({ value: skill, line: text });
      }
    }
  }
  return { studyLevel, languages, skills };
}

export function hasFacts(facts: CvFacts): boolean {
  return facts.studyLevel !== null || facts.languages.length > 0 || facts.skills.length > 0;
}
