/**
 * « Mon CV » — le Découpage proposé par des règles, à partir du texte du PDF (module pur).
 *
 * Le navigateur lit le PDF (lignes visuelles avec leur position), ces règles en tirent les
 * Lignes : en-tête, rubriques, entrées (formation, expérience, projet, activité), puces sous
 * leur entrée, lignes de compétences. La personne corrige ensuite le découpage : les règles
 * n'ont pas à être parfaites, elles doivent être prévisibles. Aucun modèle ici.
 *
 * L'en-tête (nom, coordonnées) est rendu pour que la personne voie ce qui a été écarté ; il
 * n'est jamais enregistré ni envoyé au modèle.
 */

export type LineKind = "education" | "experience" | "bullet" | "project" | "skills" | "activity";
export type DraftKind = LineKind | "header";

/** Une ligne telle que le PDF la montre : son texte, son retrait (x) et sa hauteur (y). */
export interface VisualLine {
  text: string;
  x: number;
  /** Ordonnée dans la page, croissante vers le bas ; absente pour un texte collé. */
  y?: number;
  /** Une ligne vide (ou un grand écart) la sépare de la précédente. */
  gapBefore?: boolean;
}

export interface DraftLine {
  /** Clé stable pour un même texte (l'écran de correction s'en sert). */
  key: string;
  kind: DraftKind;
  /** Le titre de la rubrique tel qu'il est écrit ; null pour l'en-tête. */
  section: string | null;
  text: string;
  /** La clé de l'entrée sous laquelle se range une puce. */
  parentKey: string | null;
}

type SectionKind = Exclude<LineKind, "bullet">;

/** Les titres de rubrique connus (minuscules, sans accents), en français et en anglais. */
const SECTIONS: Record<SectionKind, string[]> = {
  education: [
    "education", "formation", "formations", "etudes", "academic background", "diplomes", "scolarite",
    "cursus", "parcours academique", "education and qualifications", "qualifications",
  ],
  experience: [
    "experience", "experiences", "work experience", "professional experience", "experience professionnelle",
    "experiences professionnelles", "employment", "employment history", "work history", "stages", "internships",
    "emplois", "relevant experience", "research experience", "experience de recherche", "parcours professionnel",
  ],
  project: [
    "projects", "projets", "personal projects", "projets personnels", "selected projects", "academic projects",
    "projets academiques", "side projects", "other projects", "autres projets", "technical projects", "realisations",
  ],
  skills: [
    "skills", "competences", "technical skills", "competences techniques", "languages", "langues", "tools", "outils",
    "technologies", "certifications", "skills and interests", "competences et langues", "informatique",
  ],
  activity: [
    "leadership", "activities", "activites", "extracurricular", "extracurricular activities", "associations",
    "engagement", "engagements", "involvement", "community involvement", "volunteering", "benevolat", "interests",
    "centres d interet", "hobbies", "loisirs", "awards", "prix", "distinctions", "honors", "honours", "publications",
    "research", "recherche", "teaching", "enseignement", "divers", "autres", "others", "additional information",
    "informations complementaires", "vie associative",
  ],
};

/** Les références (noms et coordonnées de tiers) ne sont jamais des lignes : comme l'en-tête. */
const REFERENCES = ["references", "references professionnelles", "referees", "recommandations", "references and recommendations"];

const SECTION_OF = new Map<string, SectionKind | "references">([
  ...(Object.entries(SECTIONS) as [SectionKind, string[]][]).flatMap(([kind, names]) => names.map((n) => [n, kind] as const)),
  ...REFERENCES.map((n) => [n, "references"] as const),
]);

/** Une adresse e-mail ou un numéro de téléphone : où qu'elle soit, la ligne est écartée comme l'en-tête. */
export const CONTACT = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+|\+\d{1,3}(?:[ .-]?\(?\d{1,4}\)?){2,6}|\b0\d(?:[ .-]?\d{2}){4}\b/;

const fold = (s: string): string =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const BULLET = /^(?:[•●▪◦‣⁃∙·▸►■□➢✓✔]\s*|[-–—*]\s+)/;
const PAGE_NUMBER = /^(?:\d{1,2}|\d+\s*\/\s*\d+|page\s+\d+(?:\s*(?:sur|of|\/)\s*\d+)?)$/i;
/** Une puce qui finit ainsi continue à la ligne suivante. */
const OPEN_END = /(?:[,;:(/&+\-–]|\b(?:à|a|de|des|du|d'|et|avec|pour|en|sur|par|la|le|les|un|une|the|and|of|with|to|for|in|on|an|by|from))$/i;
const ENTRY_DATE = /\b(?:19|20)\d{2}\b|\b(?:jan|feb|fév|fev|mar|apr|avr|may|mai|jun|juin|jul|juil|aug|aoû|aou|sep|sept|oct|nov|dec|déc)[a-zé]*\b|\b(?:present|aujourd'hui|en cours|ongoing)\b/i;

/** Un titre de rubrique a la forme d'un titre : court, sans chiffre, sans phrase. */
function headingShaped(text: string): boolean {
  const t = text.replace(/:$/, "").trim();
  // « Outils : Git, Docker » est une ligne de compétences, pas un titre : ni deux-points ni virgule dedans.
  return t.length > 1 && t.length <= 50 && !/[\d:,;]/.test(t) && t.split(/\s+/).length <= 6 && !/[.!?]$/.test(t) && !BULLET.test(t);
}

function knownSection(text: string): SectionKind | "references" | null {
  if (!headingShaped(text)) return null;
  const f = fold(text);
  const exact = SECTION_OF.get(f);
  if (exact) return exact;
  // « Leadership & Community Involvement », « Projects (selected) » : un nom connu en tête.
  const words = f.split(" ");
  for (let n = Math.min(words.length - 1, 3); n >= 1; n -= 1) {
    const head = SECTION_OF.get(words.slice(0, n).join(" "));
    if (head) return head;
  }
  return null;
}

function capsHeading(text: string): boolean {
  const letters = text.replace(/[^\p{L}]/gu, "");
  return headingShaped(text) && letters.length >= 3 && letters === letters.toUpperCase();
}

function hash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i += 1) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

const clean = (s: string): string => s.replace(/\s+/g, " ").trim();

/** Le texte collé (ou extrait sans position) en lignes visuelles : retrait et lignes vides. */
export function linesFromText(text: string): VisualLine[] {
  const out: VisualLine[] = [];
  let gap = false;
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    if (!raw.trim()) {
      gap = true;
      continue;
    }
    out.push({ text: raw.trim(), x: raw.length - raw.trimStart().length, gapBefore: gap });
    gap = false;
  }
  return out;
}

/** Les écarts verticaux plus grands qu'une fois et demie l'interligne courant ouvrent un bloc. */
function withGaps(lines: VisualLine[]): VisualLine[] {
  const steps = lines
    .slice(1)
    .map((l, i) => (l.y !== undefined && lines[i].y !== undefined ? l.y - lines[i].y! : null))
    .filter((d): d is number => d !== null && d > 0)
    .sort((a, b) => a - b);
  if (steps.length === 0) return lines;
  const median = steps[Math.floor(steps.length / 2)];
  return lines.map((l, i) => {
    const prev = lines[i - 1];
    const step = prev && l.y !== undefined && prev.y !== undefined ? l.y - prev.y : 0;
    return { ...l, gapBefore: Boolean(l.gapBefore) || (step > 0 && step > median * 1.5) };
  });
}

export function splitCv(input: VisualLine[]): DraftLine[] {
  const lines = withGaps(input.map((l) => ({ ...l, text: clean(l.text) })).filter((l) => l.text && !PAGE_NUMBER.test(l.text)));
  type Work = { kind: DraftKind; section: string | null; parts: string[]; parent: number | null; x: number };
  const out: Work[] = [];
  let section: { kind: SectionKind | "references"; title: string } | null = null;
  let entry: number | null = null; // l'entrée en cours dans la rubrique
  let last: number | null = null; // la dernière ligne produite
  let seenKnown = false;
  // Retrait de la rubrique (PDF seulement) : une puce de liste est souvent DESSINÉE, sans « • »
  // dans le texte ; on la reconnaît alors à son retrait par rapport aux entrées de sa rubrique.
  let baseX: number | null = null;

  for (const line of lines) {
    const known = knownSection(line.text);
    if (known || (seenKnown && capsHeading(line.text))) {
      section = { kind: known ?? "activity", title: line.text.replace(/:$/, "").trim() };
      seenKnown = true;
      entry = null;
      last = null;
      baseX = null;
      continue;
    }
    if (!section || section.kind === "references" || CONTACT.test(line.text)) {
      out.push({ kind: "header", section: null, parts: [line.text], parent: null, x: line.x });
      if (section) last = null;
      continue;
    }
    const prev = last === null ? null : out[last];
    const glyph = BULLET.test(line.text);
    if (line.y !== undefined && !glyph && baseX === null) baseX = line.x;
    const indented = line.y !== undefined && baseX !== null && line.x > baseX + 4;
    const bullet = glyph || indented;
    const text = line.text.replace(BULLET, "").trim();
    if (!text) continue;

    // Une puce coupée en deux lignes se recolle : retrait plus grand, minuscule, ou phrase ouverte.
    if (!glyph && prev?.kind === "bullet" && !line.gapBefore) {
      // Puce écrite (« • ») : la suite est plus en retrait que le signe. Puce dessinée : même
      // retrait que la puce, on la reconnaît à la minuscule ou à la phrase restée ouverte.
      const continues = line.x > prev.x + 1 || /^\p{Ll}/u.test(text) || OPEN_END.test(prev.parts.at(-1) ?? "");
      if (continues) {
        prev.parts[prev.parts.length - 1] = `${prev.parts.at(-1)} ${text}`;
        continue;
      }
    }
    if (section.kind === "skills") {
      if (!bullet && prev && !line.gapBefore && /^\p{Ll}/u.test(text)) {
        prev.parts[prev.parts.length - 1] = `${prev.parts.at(-1)} ${text}`;
        continue;
      }
      out.push({ kind: "skills", section: section.title, parts: [text], parent: null, x: line.x });
      last = out.length - 1;
      continue;
    }
    if (bullet) {
      out.push({ kind: "bullet", section: section.title, parts: [text], parent: entry, x: line.x });
      last = out.length - 1;
      continue;
    }
    // Une entrée tient sur deux lignes au plus (organisation, puis rôle et dates).
    const current = entry === null ? null : out[entry];
    // Deux lignes peuvent former une entrée (organisation, puis rôle + dates), mais une
    // ligne déjà datée est complète : le prochain intitulé ouvre une nouvelle entrée.
    // Une ligne qui finit par un point est une phrase complète (projet décrit en une ligne, sans
    // date) : la suivante est un autre projet, pas la suite de son intitulé (QA du 15/11).
    const sentenceDone = /[.!?]$/.test(current?.parts.at(-1) ?? "");
    if (current && last === entry && current.parts.length < 2 && !line.gapBefore && !ENTRY_DATE.test(current.parts.join(" ")) && !sentenceDone) {
      current.parts.push(text);
      continue;
    }
    out.push({ kind: section.kind, section: section.title, parts: [text], parent: null, x: line.x });
    entry = out.length - 1;
    last = entry;
  }

  const keys = out.map((w, i) => `l${i}-${hash(w.parts.join("\n"))}`);
  return out.map((w, i) => ({
    key: keys[i],
    kind: w.kind,
    section: w.section,
    text: w.parts.join("\n"),
    parentKey: w.parent === null ? null : keys[w.parent],
  }));
}

const TLD = "app|com|io|dev|org|net|ch|fr|ai|co|me|eu|uk|de|tech|xyz|site|page|so|sh|gg|cv|info|be|ca|us";
const URL_RX = new RegExp(
  `(?<![@\\w.\\-/])(?:https?:\\/\\/)?(?:www\\.)?[a-z0-9][a-z0-9-]*(?:\\.[a-z0-9-]+)*\\.(?:${TLD})(?![a-z0-9@-])(?:\\/[^\\s,;)<>"]*)?`,
  "gi",
);

/** Les adresses écrites dans un texte, en https. Une adresse e-mail n'en est pas une. */
export function urlsIn(text: string): string[] {
  const found = (text.match(URL_RX) ?? [])
    .map((u) => u.replace(/[.,:;!?]+$/, ""))
    .filter((u) => !/@/.test(u))
    .map((u) => (/^https?:\/\//i.test(u) ? u : `https://${u}`));
  return [...new Set(found)];
}
