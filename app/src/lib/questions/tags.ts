/**
 * Entretiens › Questions — les compétences d'une question, pur.
 *
 * Un vocabulaire fixe (la clé, le libellé, ses autres noms) et des RÈGLES écrites : un mot-clé
 * trouvé dans la question, son format ou sa signature, ou le langage déclaré de l'épreuve. Une
 * compétence trouvée ainsi est une PROPOSITION, montrée comme telle avec sa raison (« mot
 * « useState » dans la question ») ; la personne la garde, la retire ou en crée d'autres
 * (`interview_tag`, migration 195). Aucun modèle d'IA ici, rien de propre à une personne ni à
 * un employeur : les mêmes règles pour tous les comptes.
 */

export interface TagDef {
  key: string;
  label: string;
  /** Autres noms (profil candidat, saisie) : comparés après `normalizeTag`. */
  aliases?: readonly string[];
  /** Un langage : n'est proposé que par le titre, le format, la signature ou le langage de l'épreuve. */
  language?: boolean;
}

export const TAGS: readonly TagDef[] = [
  { key: "python", label: "Python", aliases: ["py"], language: true },
  { key: "c++", label: "C++", aliases: ["cpp", "cplusplus"], language: true },
  { key: "c", label: "C", language: true },
  { key: "java", label: "Java", language: true },
  { key: "javascript", label: "JavaScript", aliases: ["js", "node", "nodejs"], language: true },
  { key: "typescript", label: "TypeScript", aliases: ["ts"], language: true },
  { key: "sql", label: "SQL", aliases: ["postgresql", "postgres", "mysql", "sqlite"], language: true },
  { key: "react", label: "React", aliases: ["reactjs", "next.js", "nextjs"] },
  { key: "frontend", label: "Web front-end", aliases: ["front-end", "web"] },
  { key: "api", label: "API / REST", aliases: ["rest", "http"] },
  { key: "oop", label: "Programmation objet", aliases: ["poo", "programmation-orientee-objet", "object-oriented"] },
  { key: "algorithms", label: "Algorithmes", aliases: ["algorithmique", "algo"] },
  { key: "data-structures", label: "Structures de données", aliases: ["structures-de-donnees"] },
  { key: "data", label: "Analyse de données", aliases: ["pandas", "numpy", "data-analysis"] },
  { key: "systems", label: "Systèmes", aliases: ["systemes", "os"] },
  { key: "probability", label: "Probabilités", aliases: ["probabilites", "probas", "stats"] },
  { key: "mental-math", label: "Calcul mental", aliases: ["calcul-mental"] },
  { key: "estimation", label: "Estimation", aliases: ["fermi"] },
  { key: "finance", label: "Finance et marchés", aliases: ["marches", "markets", "trading"] },
  { key: "debugging", label: "Débogage", aliases: ["debogage", "debug"] },
  { key: "code-reading", label: "Lecture de code", aliases: ["lecture-de-code"] },
  { key: "behavioral", label: "Fit / comportemental", aliases: ["fit", "comportemental"] },
];

const BY_KEY = new Map(TAGS.map((t) => [t.key, t]));

/** Minuscules, sans accents, espaces en tirets ; garde « + # . - » (« C++ » → « c++ »). */
export function normalizeTag(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9+#.-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[^a-z0-9]+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
}

/** La clé du vocabulaire que désigne un texte (son nom, sa clé ou un autre nom), sinon null. */
export function vocabularyKey(text: string): string | null {
  const n = normalizeTag(text);
  if (!n) return null;
  for (const t of TAGS) {
    if (t.key === n || normalizeTag(t.label) === n || t.aliases?.some((a) => normalizeTag(a) === n)) return t.key;
  }
  return null;
}

/** Une clé admise par la base (`interview_tag_tag_check`). */
export function isTagKey(v: unknown): v is string {
  return typeof v === "string" && /^[a-z0-9][a-z0-9+#.-]{0,39}$/.test(v);
}

/** Le libellé d'une clé : celui du vocabulaire, sinon celui que la personne a écrit, sinon la clé. */
export function tagLabel(key: string, personLabel?: string | null): string {
  return BY_KEY.get(key)?.label ?? personLabel ?? key;
}

export function isVocabulary(key: string): boolean {
  return BY_KEY.has(key);
}

interface Rule {
  tag: string;
  /** Cherché sur le texte en minuscules ; le premier mot trouvé devient la raison. */
  pattern: RegExp;
}

// Les mots qui font proposer une compétence. Prudents : un mot trop courant (« option »,
// « tableau », « réseau », « mémoire ») en ferait proposer à tort — il n'est pas ici.
const RULES: readonly Rule[] = [
  { tag: "python", pattern: /\bpython\b|\bpandas\b|\bnumpy\b|\bpd\.dataframe\b/ },
  { tag: "c++", pattern: /c\+\+|\bcpp\b|\bstd::|\bstl\b|\braii\b/ },
  { tag: "c", pattern: /(?:^|[\s(/,])c(?=$|[\s),/?.;:])|\bmalloc\b|\bcalloc\b/ },
  { tag: "java", pattern: /\bjava\b(?!script)/ },
  { tag: "javascript", pattern: /\bjavascript\b|\bnode\.?js\b/ },
  { tag: "typescript", pattern: /\btypescript\b/ },
  { tag: "sql", pattern: /\bsql\b|\bpostgres(?:ql)?\b|\bmysql\b|\bsqlite\b|base de donn[ée]es|\bdatabase\b|\bjointures?\b|\b(?:inner|outer|left|right) join\b/ },
  { tag: "react", pattern: /\breact\b|\bhooks?\b|\busestate\b|\buseeffect\b|\bjsx\b|\bnext\.?js\b/ },
  { tag: "frontend", pattern: /life ?cycle|cycle de vie|\bhtml\b|\bcss\b|\bdom\b|front-?end|\bbrowser\b|navigateur/ },
  { tag: "api", pattern: /\bapis?\b|\brest(?:ful)?\b|\bhttp\b|\bendpoints?\b|\bgraphql\b/ },
  { tag: "oop", pattern: /object[- ]oriented|orient[ée]e? objet|\boop\b|\bpoo\b|inheritance|h[ée]ritage|polymorphism|polymorphisme|encapsulation/ },
  {
    tag: "algorithms",
    pattern:
      /\balgorithm|\balgorithme|glouton|greedy|dynamic programming|programmation dynamique|r[ée]cursi|recursion|binary search|recherche binaire|dichotomi|backtracking|\bbfs\b|\bdfs\b|big-?o\b|complexit[ée]/,
  },
  {
    tag: "data-structures",
    pattern: /\bstack\b|\bpile\b|\bqueue\b|\bheap\b|hash ?map|hash ?table|table de hachage|linked list|liste cha[iî]n[ée]e|\btrees?\b|\barbres?\b|\bgraphe?s?\b|\btrie\b/,
  },
  { tag: "data", pattern: /\bpandas\b|\bnumpy\b|dataframe|\bdataset\b|time series|s[ée]ries? temporelles?/ },
  {
    tag: "systems",
    pattern: /\bthreads?\b|concurren|\bmutex\b|deadlock|\bkernel\b|operating system|syst[èe]me d.exploitation|\btcp\b|\budp\b|\bsockets?\b|latenc|assembl(?:y|eur)|\bmalloc\b|garbage collect|distributed system|syst[èe]mes? distribu/,
  },
  {
    tag: "probability",
    pattern: /probabilit|probability|expected value|esp[ée]rance|\bbayes\b|\bodds\b|likelihood|combinatoire|combinatorics|binomial|\bdice\b|lancers? de d[ée]s/,
  },
  { tag: "mental-math", pattern: /mental math|calcul mental|number ?logic|suites? num[ée]riques?|arithmetic|zetamac/ },
  { tag: "estimation", pattern: /\bfermi\b|estimat|\bestimer\b|ordres? de grandeur/ },
  {
    tag: "finance",
    pattern:
      /market[- ]making|order ?books?|carnets? d.ordres|\bbid\b|\bspread\b|arbitrag|liquidit|fair[- ]value|volatilit|portfolio|portefeuille|put[- ]call|\betf\b|\bpnl\b|\bp&l\b|hedg|derivative|d[ée]riv[ée]s? financ/,
  },
  { tag: "debugging", pattern: /\bdebug|d[ée]bog/ },
  { tag: "code-reading", pattern: /pseudo-?code|lecture de code|output of (?:this|the) code|what (?:does|will) (?:this|the) code (?:print|output)|qu.affiche/ },
  {
    tag: "behavioral",
    pattern:
      /introduce yourself|tell me about yourself|pr[ée]sente[- ]toi|skill ?sets?|why (?:do you want|this|our|us)\b|pourquoi (?:nous|cette|ce poste)|motivation|strengths?|weakness|teamwork|travail d.[ée]quipe|conflict|conflit|leadership|tell me about a time|raconte[- ]moi une fois|greatest (?:achievement|challenge)/,
  },
];

/** Ce que les règles lisent d'une question. */
export interface TagSource {
  title: string;
  format: string | null;
  signature: string | null;
  summary: string | null;
  statement: string | null;
  /** Le langage déclaré de l'épreuve (« Python (pandas, numpy) »). */
  language: string | null;
  /** Le type de l'épreuve : un entretien comportemental fait proposer « Fit / comportemental ». */
  kind: string;
}

export interface Proposal {
  key: string;
  reason: string;
}

/** Le premier mot trouvé, cherché en minuscules mais rendu tel que la question l'écrit (« useEffect »). */
function firstMatch(pattern: RegExp, original: string): string | null {
  const lower = original.toLowerCase();
  const m = pattern.exec(lower);
  if (!m) return null;
  // Une minuscule garde presque toujours la longueur de sa majuscule ; sinon, le mot en minuscules.
  const word = lower.length === original.length ? original.slice(m.index, m.index + m[0].length) : m[0];
  return word.trim().replace(/^[\s(/,]+/, "");
}

/**
 * Les compétences que les règles PROPOSENT pour une question, chacune avec sa raison. Le titre,
 * le format et la signature d'abord ; le résumé et la consigne ensuite — sauf pour un langage
 * (une prose qui cite « Python » ne fait pas une question de Python) et sauf pour une question
 * de fit (sa consigne parle de toi, pas d'une compétence technique).
 */
export function proposeTags(q: TagSource): Proposal[] {
  const out = new Map<string, string>();
  const strong = [q.title, q.format, q.signature].filter(Boolean).join("\n");
  const weak = [q.summary, q.statement].filter(Boolean).join("\n");

  if (q.kind === "behavioral") out.set("behavioral", "type d'épreuve : entretien comportemental");
  for (const rule of RULES) {
    if (out.has(rule.tag)) continue;
    const hit = firstMatch(rule.pattern, strong);
    if (hit) out.set(rule.tag, `mot « ${hit} » dans la question`);
  }
  const language = q.language ?? "";
  if (language) {
    for (const rule of RULES) {
      // Le langage de l'épreuve ne dit que ses langages (et « pandas, numpy » : l'analyse de données).
      const readsLanguage = Boolean(BY_KEY.get(rule.tag)?.language) || rule.tag === "data";
      if (out.has(rule.tag) || !readsLanguage) continue;
      const hit = firstMatch(rule.pattern, language);
      if (hit) out.set(rule.tag, `langage de l'épreuve : ${q.language}`);
    }
  }
  if (!out.has("behavioral")) {
    for (const rule of RULES) {
      if (out.has(rule.tag) || BY_KEY.get(rule.tag)?.language || rule.tag === "behavioral") continue;
      const hit = firstMatch(rule.pattern, weak);
      if (hit) out.set(rule.tag, `mot « ${hit} » dans la consigne`);
    }
  }
  return [...out].map(([key, reason]) => ({ key, reason }));
}

/** Les clés du vocabulaire que le profil candidat du compte déclare (ses langages). */
export function profileTagKeys(languages: readonly string[]): Set<string> {
  const keys = new Set<string>();
  for (const l of languages) {
    const key = vocabularyKey(l);
    if (key) keys.add(key);
  }
  return keys;
}
