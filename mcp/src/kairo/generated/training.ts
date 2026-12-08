// Généré par `npm run sync:training` depuis app/src/lib/training/ et questions/tags.ts. Ne pas éditer.
// biome-ignore-all lint: code de l'app regroupé par esbuild, relu et testé à la source (app/src/lib/).
// Empreinte du regroupement : 59c0c7d1c17b6ad9984d9a4b1bdc5d7433a1d2017d7626e4c56e31d68fa24fc7
// @ts-nocheck — typé par la façade src/kairo/entrainement.ts.

// ../app/src/lib/training/fsrs.ts
var W = [
  0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 1e-3, 1.8722, 0.1666, 0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729,
  0.5425, 0.0912, 0.0658, 0.1542,
];
var RETENTION = 0.9;
var MAX_INTERVAL = 365;
var S_MIN = 1e-3;
var S_MAX = 36500;
var round8 = (x) => Math.round(x * 1e8) / 1e8;
var clamp = (x, lo, hi) => Math.min(Math.max(x, lo), hi);
var DECAY = -W[20];
var FACTOR = round8(Math.exp(Math.log(0.9) / DECAY) - 1);
function initDifficulty(g) {
  return round8(W[4] - Math.exp((g - 1) * W[5]) + 1);
}
function initMemory(g) {
  return { stability: clamp(W[g - 1], S_MIN, S_MAX), difficulty: clamp(initDifficulty(g), 1, 10) };
}
function retrievability(t, s) {
  return round8(Math.pow(1 + (FACTOR * t) / s, DECAY));
}
function nextDifficulty(d, g) {
  const delta = -W[6] * (g - 3);
  const damped = d + round8((delta * (10 - d)) / 9);
  return clamp(round8(W[7] * initDifficulty(4) + (1 - W[7]) * damped), 1, 10);
}
function recallStability(d, s, r, g) {
  const hard = g === 2 ? W[15] : 1;
  const easy = g === 4 ? W[16] : 1;
  const inc = Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp((1 - r) * W[10]) - 1) * hard * easy;
  return round8(clamp(s * (1 + inc), S_MIN, S_MAX));
}
function forgetStability(d, s, r) {
  return round8(clamp(W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp((1 - r) * W[14]), S_MIN, S_MAX));
}
function reviewMemory(m, t, g) {
  const r = retrievability(t, m.stability);
  const stability =
    g === 1
      ? clamp(round8(m.stability), S_MIN, forgetStability(m.difficulty, m.stability, r))
      : recallStability(m.difficulty, m.stability, r, g);
  return { stability, difficulty: nextDifficulty(m.difficulty, g) };
}
function nextIntervalRaw(s) {
  return Math.max(Math.round((s / FACTOR) * (Math.pow(RETENTION, 1 / DECAY) - 1)), 1);
}
function daysBetween(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 864e5);
}
function addDays(day, n) {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
}
function orderedIntervals(raw) {
  const out = [];
  for (const [i, r] of raw.entries()) {
    const floor = i === 0 || out[i - 1] === 0 ? 0 : out[i - 1] + 1;
    out.push(Math.min(i === 0 ? r : Math.max(r, floor), MAX_INTERVAL));
  }
  return out;
}
function schedule(prev, grade, on) {
  const elapsedDays = prev ? daysBetween(prev.on, on) : 0;
  if (elapsedDays < 0) throw new RangeError(`passage du ${on} avant le précédent (${prev?.on})`);
  const candidates = [1, 2, 3, 4].map((g) => (prev ? reviewMemory(prev.memory, elapsedDays, g) : initMemory(g)));
  const intervals = orderedIntervals(candidates.map((m) => nextIntervalRaw(m.stability)));
  const intervalDays = intervals[grade - 1];
  return { memory: candidates[grade - 1], intervalDays, dueOn: addDays(on, intervalDays), elapsedDays };
}

// ../app/src/lib/training/plan.ts
var SPACES = ["technique", "fit", "code"];
var SPACE_LABELS = {
  technique: "Entretien technique",
  fit: "Entretien fit",
  code: "Code",
};
function isSpace(v) {
  return typeof v === "string" && SPACES.includes(v);
}
var GRADES = [1, 2, 3, 4];
var GRADE_LABELS = { 1: "Raté", 2: "Difficile", 3: "Bien", 4: "Facile" };
function isGrade(v) {
  return v === 1 || v === 2 || v === 3 || v === 4;
}
var MASTERED_STABILITY = 21;
function itemState(item, today) {
  const last = item.last;
  if (!last) return { due: false, fresh: true, level: "new" };
  const level = last.grade <= 2 ? "weak" : last.memory.stability >= MASTERED_STABILITY ? "mastered" : "learning";
  return { due: last.dueOn <= today, fresh: false, level };
}
var daysLate = (dueOn, today) => Date.parse(`${today}T00:00:00Z`) - Date.parse(`${dueOn}T00:00:00Z`);
function pickNext(items, today, filter) {
  const skip = new Set(filter.exclude ?? []);
  const pool = items.filter(
    (i) => !skip.has(i.key) && (!filter.space || i.space === filter.space) && (!filter.company || i.companies.includes(filter.company)),
  );
  const due = pool
    .filter((i) => i.last && i.last.dueOn <= today)
    .sort(
      (a, b) =>
        daysLate(b.last.dueOn, today) - daysLate(a.last.dueOn, today) ||
        a.last.memory.stability - b.last.memory.stability ||
        Number(a.source === "catalogue") - Number(b.source === "catalogue"),
    );
  const mine = pool.filter((i) => !i.last && i.source === "mine").sort((a, b) => (b.seenOn ?? "").localeCompare(a.seenOn ?? ""));
  const targets = new Set(filter.targets ?? []);
  const targeted = (i) => i.companies.some((c) => targets.has(c));
  const real = pool
    .filter((i) => !i.last && i.source === "catalogue")
    .sort((a, b) => Number(targeted(b)) - Number(targeted(a)) || b.companies.length - a.companies.length);
  const remaining = (taken, isDue) => ({
    due: due.length - (isDue ? taken : 0),
    new: mine.length + real.length - (isDue ? 0 : taken),
  });
  if (due.length) return { item: due[0], reason: "due", remaining: remaining(1, true) };
  if (mine.length) return { item: mine[0], reason: "new-mine", remaining: remaining(1, false) };
  if (real.length) return { item: real[0], reason: "new-real", remaining: remaining(1, false) };
  return null;
}
var empty = () => ({ questions: 0, due: 0, new: 0, mastered: 0, weak: 0, learning: 0, nextDueOn: null });
function add(c, item, s, today) {
  c.questions += 1;
  if (s.due) c.due += 1;
  c[s.level] += 1;
  const dueOn = item.last?.dueOn;
  if (dueOn && dueOn > today && (c.nextDueOn === null || dueOn < c.nextDueOn)) c.nextDueOn = dueOn;
}
function standing(items, today) {
  const total = empty();
  const bySpace = { technique: empty(), fit: empty(), code: empty() };
  const skills = /* @__PURE__ */ new Map();
  for (const item of items) {
    if (item.source === "catalogue" && !item.last) continue;
    const s = itemState(item, today);
    add(total, item, s, today);
    add(bySpace[item.space], item, s, today);
    for (const skill of new Set(item.skills)) {
      let c = skills.get(skill);
      if (!c) skills.set(skill, (c = { skill, ...empty() }));
      add(c, item, s, today);
    }
  }
  const bySkill = [...skills.values()].sort((a, b) => b.questions - a.questions || a.skill.localeCompare(b.skill));
  return { total, bySpace, bySkill };
}

// ../app/src/lib/questions/tags.ts
var TAGS = [
  { key: "python", label: "Python", aliases: ["py"], noProse: true, fromExam: true },
  { key: "c++", label: "C++", aliases: ["cpp", "cplusplus"], noProse: true, fromExam: true },
  { key: "c", label: "C", noProse: true, fromExam: true },
  { key: "java", label: "Java", noProse: true, fromExam: true },
  { key: "javascript", label: "JavaScript", aliases: ["js", "node", "nodejs"], noProse: true, fromExam: true },
  { key: "typescript", label: "TypeScript", aliases: ["ts"], noProse: true, fromExam: true },
  { key: "sql", label: "SQL", aliases: ["postgresql", "postgres", "mysql", "sqlite"], noProse: true, fromExam: true },
  { key: "react", label: "React", aliases: ["reactjs", "next.js", "nextjs"] },
  { key: "frontend", label: "Web front-end", aliases: ["front-end", "web"] },
  { key: "api", label: "API / REST", aliases: ["rest", "http"] },
  { key: "oop", label: "Programmation objet", aliases: ["poo", "programmation-orientee-objet", "object-oriented"] },
  { key: "algorithms", label: "Algorithmes", aliases: ["algorithmique", "algo"] },
  { key: "data-structures", label: "Structures de données", aliases: ["structures-de-donnees"] },
  { key: "data", label: "Analyse de données", aliases: ["pandas", "numpy", "data-analysis"], fromExam: true },
  { key: "systems", label: "Systèmes", aliases: ["systemes", "os"] },
  { key: "system-design", label: "System design", aliases: ["conception-de-systeme", "architecture"] },
  { key: "probability", label: "Probabilités", aliases: ["probabilites", "probas", "stats"] },
  { key: "mental-math", label: "Calcul mental", aliases: ["calcul-mental"] },
  { key: "estimation", label: "Estimation", aliases: ["fermi"] },
  { key: "finance", label: "Finance et marchés", aliases: ["marches", "markets", "trading"] },
  { key: "debugging", label: "Débogage", aliases: ["debogage", "debug"] },
  { key: "code-reading", label: "Lecture de code", aliases: ["lecture-de-code"] },
  // Une question de fit parle de toi : sa consigne ne fait pas proposer de compétence technique, ni l'inverse.
  {
    key: "behavioral",
    label: "Fit / comportemental",
    aliases: ["fit", "comportemental", "fit-motivation", "fit et motivation", "motivation"],
    noProse: true,
  },
];
var BY_KEY = new Map(TAGS.map((t) => [t.key, t]));
function normalizeTag(text2) {
  return text2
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
function vocabularyKey(text2) {
  const n = normalizeTag(text2);
  if (!n) return null;
  for (const t of TAGS) {
    if (t.key === n || normalizeTag(t.label) === n || t.aliases?.some((a) => normalizeTag(a) === n)) return t.key;
  }
  return null;
}
function isTagKey(v) {
  return typeof v === "string" && /^[a-z0-9][a-z0-9+#.-]{0,39}$/.test(v);
}
function tagLabel(key, personLabel) {
  return BY_KEY.get(key)?.label ?? personLabel ?? key;
}
var RULES = [
  { tag: "python", pattern: /\bpython\b|\bpandas\b|\bnumpy\b|\bpd\.dataframe\b/ },
  { tag: "c++", pattern: /c\+\+|\bcpp\b|\bstd::|\bstl\b|\braii\b/ },
  // « C » seul est trop court pour être lu partout (« partie c) ») : seulement nommé comme un langage.
  {
    tag: "c",
    pattern:
      /\bc\/c\+\+|\bc (?:and|et|vs\.?|or|ou|versus) c\+\+|c\+\+ (?:and|et|vs\.?|or|ou|versus) c\b|\blangage c\b|\b(?:in|en) c\b(?![+#])|\bc programming\b|\bmalloc\b|\bcalloc\b/,
  },
  { tag: "java", pattern: /\bjava\b(?!script)/ },
  { tag: "javascript", pattern: /\bjavascript\b|\bnode\.?js\b/ },
  { tag: "typescript", pattern: /\btypescript\b/ },
  {
    tag: "sql",
    pattern:
      /\bsql\b|\bpostgres(?:ql)?\b|\bmysql\b|\bsqlite\b|base de donn[ée]es|\bdatabase\b|\bjointures?\b|\b(?:inner|outer|left|right) join\b/,
  },
  { tag: "react", pattern: /\breact\b|\bhooks?\b|\busestate\b|\buseeffect\b|\bjsx\b|\bnext\.?js\b/ },
  { tag: "frontend", pattern: /life ?cycle|cycle de vie|\bhtml\b|\bcss\b|\bdom\b|front-?end|\bbrowser\b|navigateur/ },
  { tag: "api", pattern: /\bapis?\b|\brest(?:ful)?\b|\bhttp\b|\bendpoints?\b|\bgraphql\b/ },
  {
    tag: "oop",
    pattern: /object[- ]oriented|orient[ée]e? objet|\boop\b|\bpoo\b|inheritance|h[ée]ritage|polymorphism|polymorphisme|encapsulation/,
  },
  {
    tag: "algorithms",
    pattern:
      /\balgorithm|\balgorithme|glouton|greedy|dynamic programming|programmation dynamique|r[ée]cursi|recursion|binary search|recherche binaire|dichotomi|backtracking|\bbfs\b|\bdfs\b|big-?o\b|complexit[ée]/,
  },
  {
    tag: "data-structures",
    pattern:
      /\bstack\b|\bpile\b|\bqueue\b|\bheap\b|hash ?map|hash ?table|table de hachage|linked list|liste cha[iî]n[ée]e|\btrees?\b|\barbres?\b|\bgraphe?s?\b|\btrie\b/,
  },
  { tag: "data", pattern: /\bpandas\b|\bnumpy\b|dataframe|\bdataset\b|time series|s[ée]ries? temporelles?/ },
  {
    tag: "systems",
    pattern:
      /\bthreads?\b|concurren|\bmutex\b|deadlock|\bkernel\b|operating system|syst[èe]me d.exploitation|\btcp\b|\budp\b|\bsockets?\b|latenc|assembl(?:y|eur)|\bmalloc\b|garbage collect|distributed system|syst[èe]mes? distribu/,
  },
  {
    tag: "probability",
    pattern:
      /probabilit|probability|expected value|esp[ée]rance|\bbayes\b|\bodds\b|likelihood|combinatoire|combinatorics|binomial|\bdice\b|lancers? de d[ée]s/,
  },
  { tag: "mental-math", pattern: /mental math|calcul mental|number ?logic|suites? num[ée]riques?|arithmetic|zetamac/ },
  { tag: "estimation", pattern: /\bfermi\b|estimat|\bestimer\b|ordres? de grandeur/ },
  {
    tag: "finance",
    pattern:
      /market[- ]making|order ?books?|carnets? d.ordres|\bbid\b|\bspread\b|arbitrag|liquidit|fair[- ]value|volatilit|portfolio|portefeuille|put[- ]call|\betf\b|\bpnl\b|\bp&l\b|hedg|derivative|d[ée]riv[ée]s? financ/,
  },
  { tag: "debugging", pattern: /\bdebug|d[ée]bog/ },
  {
    tag: "code-reading",
    pattern: /pseudo-?code|lecture de code|output of (?:this|the) code|what (?:does|will) (?:this|the) code (?:print|output)|qu.affiche/,
  },
  {
    tag: "behavioral",
    pattern:
      /introduce yourself|tell me about yourself|pr[ée]sente[- ]toi|skill ?sets?|why (?:do you want|this|our|us)\b|pourquoi (?:nous|cette|ce poste)|motivation|strengths?|weakness|teamwork|travail d.[ée]quipe|conflict|conflit|leadership|tell me about a time|raconte[- ]moi une fois|greatest (?:achievement|challenge)/,
  },
];
function firstMatch(pattern, original) {
  const lower = original.toLowerCase();
  const m = pattern.exec(lower);
  if (!m) return null;
  const word = lower.length === original.length ? original.slice(m.index, m.index + m[0].length) : m[0];
  return word.trim().replace(/^[\s(/,]+/, "");
}
function proposeTags(q) {
  const out = /* @__PURE__ */ new Map();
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
      if (out.has(rule.tag) || !BY_KEY.get(rule.tag)?.fromExam) continue;
      const hit = firstMatch(rule.pattern, language);
      if (hit) out.set(rule.tag, `langage de l'épreuve : ${q.language}`);
    }
  }
  if (!out.has("behavioral")) {
    for (const rule of RULES) {
      if (out.has(rule.tag) || BY_KEY.get(rule.tag)?.noProse) continue;
      const hit = firstMatch(rule.pattern, weak);
      if (hit) out.set(rule.tag, `mot « ${hit} » dans la consigne`);
    }
  }
  return [...out].map(([key, reason]) => ({ key, reason }));
}

// ../app/src/lib/training/items.ts
var TRAINING_TIME_ZONE = "Europe/Zurich";
var DAY_FORMAT = new Intl.DateTimeFormat("en-CA", { timeZone: TRAINING_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
function trainingDay(now = /* @__PURE__ */ new Date()) {
  return DAY_FORMAT.format(now);
}
var NOISE = /* @__PURE__ */ new Set([
  "ag",
  "bv",
  "capital",
  "co",
  "company",
  "corp",
  "corporation",
  "gmbh",
  "group",
  "holdings",
  "inc",
  "investments",
  "limited",
  "llc",
  "lp",
  "ltd",
  "management",
  "nv",
  "partners",
  "plc",
  "sa",
  "sarl",
  "securities",
  "the",
  "trading",
]);
function companyMatchKey(name) {
  const words2 = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\b([a-z])\.(?=[a-z]\b)/g, "$1")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  const kept = words2.filter((w) => !NOISE.has(w));
  return (kept.length ? kept : words2).join(" ");
}
function lastPassages(rows) {
  const out = /* @__PURE__ */ new Map();
  for (const r of rows) {
    const key = r.exerciseId ?? r.realKey;
    if (!key) continue;
    const prev = out.get(key);
    const count2 = (prev?.count ?? 0) + 1;
    const later = !prev || r.reviewedOn > prev.on || (r.reviewedOn === prev.on && r.reviewedAt > prev.at);
    if (later) {
      out.set(key, {
        on: r.reviewedOn,
        at: r.reviewedAt,
        grade: r.grade,
        dueOn: r.dueOn,
        memory: { stability: r.stability, difficulty: r.difficulty },
        count: count2,
      });
    } else prev.count = count2;
  }
  return new Map([...out].map(([k, { at: _at, ...last }]) => [k, last]));
}
function skillsOf(e, iv, rows) {
  const removed = new Set(rows.filter((r) => r.mode === "removed").map((r) => r.tag));
  const proposed = proposeTags({ ...e, language: iv.language, kind: iv.kind }).map((p) => p.key);
  const added = rows.filter((r) => r.mode === "added").map((r) => r.tag);
  return [.../* @__PURE__ */ new Set([...proposed.filter((k) => !removed.has(k)), ...added])];
}
function trainingItems(input) {
  const last = lastPassages(input.reviews);
  const interviews = new Map(input.interviews.map((i) => [i.id, i]));
  const rowsOf = /* @__PURE__ */ new Map();
  for (const r of input.tagRows) rowsOf.set(r.exerciseId, [...(rowsOf.get(r.exerciseId) ?? []), r]);
  const mine = input.exercises.flatMap((e) => {
    const iv = interviews.get(e.interviewId);
    if (!iv) return [];
    return [
      {
        key: e.id,
        space: e.space,
        source: "mine",
        companies: [companyMatchKey(iv.company)],
        skills: skillsOf(e, iv, rowsOf.get(e.id) ?? []),
        seenOn: iv.heldOn || null,
        last: last.get(e.id) ?? null,
      },
    ];
  });
  return [...mine, ...catalogueItems(input.catalogue, last)];
}
function catalogueItems(catalogue, last) {
  return catalogue.map((q) => ({
    key: q.key,
    space: q.space,
    source: "catalogue",
    companies: [...new Set(q.seenAt.flatMap((s) => [s.company, ...(s.aliases ?? [])].map(companyMatchKey)))],
    skills: [...q.skills],
    seenOn: null,
    last: last.get(q.key) ?? null,
  }));
}
function nextPassage(last, grade, today) {
  const s = schedule(last ? { on: last.on, memory: last.memory } : null, grade, today);
  return {
    grade,
    reviewed_on: today,
    elapsed_days: s.elapsedDays,
    stability: s.memory.stability,
    difficulty: s.memory.difficulty,
    interval_days: s.intervalDays,
    due_on: s.dueOn,
  };
}

// ../app/src/lib/training/data/real-questions.ts
var REAL_QUESTIONS_DATA = [
  {
    key: "shuffle-an-array",
    space: "code",
    title: "Shuffle an Array",
    summary:
      "Concevoir une structure qui mélange un tableau de façon à ce que toutes les permutations soient équiprobables (type Fisher-Yates).",
    skills: ["algorithms", "probability"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/shuffle-an-array/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "Jane Street",
        source: {
          label: "Wall Street Oasis — Detailed In-Person Jane Street Interview (Software Engineer)",
          url: "https://www.wallstreetoasis.com/forum/off-topic/detailed-in-person-jane-street-interview-software-engineer",
          checkedOn: "2026-11-16",
          quote: "Compute a random permutation so that each permutation is equally probable.",
        },
      },
    ],
  },
  {
    key: "supermarket-checkout-custom-oa-problem",
    space: "code",
    title: "Supermarket Checkout (custom OA problem)",
    summary:
      "Suivre des clients qui entrent, changent le contenu de leur panier puis quittent plusieurs files de caisse selon des règles de priorité précises.",
    skills: ["data-structures", "algorithms"],
    platform: null,
    seenAt: [
      {
        company: "Optiver",
        source: {
          label: 'Medium — "Optiver software engineer test-2024" (noinsights)',
          url: "https://noinsights.medium.com/optiver-software-engineer-test-2024-c51cb8c14d61",
          checkedOn: "2026-11-16",
          quote: "A supermarket has many customers entering and exiting at various points.",
        },
      },
    ],
  },
  {
    key: "lion-exhibition-custom-oa-problem",
    space: "code",
    title: "Lion Exhibition (custom OA problem)",
    summary: "Reconstituer l'ordre d'entrée et de sortie de lions dans un stand d'exposition à partir d'un planning partiellement connu.",
    skills: ["data-structures", "algorithms"],
    platform: null,
    seenAt: [
      {
        company: "Optiver",
        source: {
          label: 'Medium — "Optiver software engineer test-2024" (noinsights)',
          url: "https://noinsights.medium.com/optiver-software-engineer-test-2024-c51cb8c14d61",
          checkedOn: "2026-11-16",
          quote: "As a lion trainer you are taking part in an international lion exhibition.",
        },
      },
    ],
  },
  {
    key: "design-a-stack-with-increment-operation",
    space: "code",
    title: "Design a Stack With Increment Operation",
    summary: "Concevoir une pile qui permet d'incrémenter d'une valeur donnée les k éléments situés au fond de la pile.",
    skills: ["data-structures", "algorithms"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/design-a-stack-with-increment-operation/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "IMC Trading",
        source: {
          label: "Glassdoor — IMC Trading, Software Engineer (New Grad)",
          url: "https://www.glassdoor.sg/Interview/One-medium-leetcode-question-stack-with-increment-last-x-elements-by-k-and-one-hard-question-knight-positions-with-bisho-QTN_4753400.htm",
          checkedOn: "2026-11-16",
          quote: "One medium leetcode question (stack with increment last x elements by k)",
        },
      },
    ],
  },
  {
    key: "knight-s-shortest-path-with-a-blocking-bishop-custom-problem",
    space: "code",
    title: "Knight's shortest path with a blocking bishop (custom problem)",
    summary: "Calculer le plus court déplacement d'un cavalier sur un échiquier alors qu'un fou occupe et bloque certaines cases.",
    skills: ["algorithms"],
    platform: null,
    difficulty: "hard",
    seenAt: [
      {
        company: "IMC Trading",
        source: {
          label: "Glassdoor — IMC Trading, Software Engineer (New Grad)",
          url: "https://www.glassdoor.sg/Interview/One-medium-leetcode-question-stack-with-increment-last-x-elements-by-k-and-one-hard-question-knight-positions-with-bisho-QTN_4753400.htm",
          checkedOn: "2026-11-16",
          quote: "one hard question (knight positions with bishop)",
        },
      },
    ],
  },
  {
    key: "word-ladder",
    space: "code",
    title: "Word Ladder",
    summary:
      "Trouver la longueur de la plus courte séquence de transformations d'un mot à un autre en changeant une seule lettre à chaque étape.",
    skills: ["algorithms"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/word-ladder/",
    },
    difficulty: "hard",
    seenAt: [
      {
        company: "Citadel",
        aliases: ["Citadel Securities"],
        source: {
          label: "Jointaro — Citadel SWE Intern Interview, Nov 2025",
          url: "https://www.jointaro.com/interviews/companies/citadel/experiences/swe-intern-united-states-november-19-2025-declined-offer-neutral-2f7a16b0/",
          checkedOn: "2026-11-16",
          quote: "Word Ladder and Sudoku among other Leetcode Hards",
        },
      },
    ],
  },
  {
    key: "sudoku-solver",
    space: "code",
    title: "Sudoku Solver",
    summary:
      "Remplir les cases vides d'une grille de sudoku pour obtenir une solution valide ; signalé comme un 'Sudoku' de niveau Hard sans plus de détail.",
    skills: ["algorithms"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/sudoku-solver/",
    },
    difficulty: "hard",
    seenAt: [
      {
        company: "Citadel",
        aliases: ["Citadel Securities"],
        source: {
          label: "Jointaro — Citadel SWE Intern Interview, Nov 2025",
          url: "https://www.jointaro.com/interviews/companies/citadel/experiences/swe-intern-united-states-november-19-2025-declined-offer-neutral-2f7a16b0/",
          checkedOn: "2026-11-16",
          quote: "Word Ladder and Sudoku among other Leetcode Hards",
        },
      },
    ],
  },
  {
    key: "frog-jump",
    space: "code",
    title: "Frog Jump",
    summary:
      "Déterminer si une grenouille peut traverser une rivière en sautant sur des pierres, avec une contrainte de variation de distance entre deux sauts.",
    skills: ["algorithms"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/frog-jump/",
    },
    difficulty: "hard",
    seenAt: [
      {
        company: "Citadel",
        aliases: ["Citadel Securities"],
        source: {
          label: "Jointaro — Citadel Software Engineer Intern Interview, Feb 2025",
          url: "https://www.jointaro.com/interviews/companies/citadel/experiences/software-engineer-intern-new-york-ny-february-20-2025-no-offer-positive-9bf55d32/",
          checkedOn: "2026-11-16",
          quote: "Superday: Frog Jump (DP) with a twist, kinda",
        },
      },
    ],
  },
  {
    key: "trapping-rain-water",
    space: "code",
    title: "Trapping Rain Water",
    summary:
      "Calculer la quantité d'eau de pluie retenue par un relief représenté par un tableau de hauteurs, posé comme une variante du problème classique.",
    skills: ["algorithms", "data-structures"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/trapping-rain-water/",
    },
    difficulty: "hard",
    seenAt: [
      {
        company: "Millennium",
        aliases: ["Millennium Management"],
        source: {
          label: "Glassdoor — Millennium Quantitative Developer, Apr 2025",
          url: "https://www.glassdoor.ie/Interview/Millennium-Quantitative-Developer-Interview-Questions-EI_IE850344.0,10_KO11,33.htm",
          checkedOn: "2026-11-16",
          quote: "The question was basically a variation of the trapping rain water leetcode problem.",
        },
      },
    ],
  },
  {
    key: "merge-intervals",
    space: "code",
    title: "Merge Intervals",
    summary:
      "Fusionner les intervalles qui se chevauchent dans un tableau, posé comme une question proche de ce problème classique à l'OA.",
    skills: ["algorithms", "data-structures"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/merge-intervals/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "Millennium",
        aliases: ["Millennium Management"],
        source: {
          label: "LinkedIn — Kanak Agrawal, Millennium Management Bangalore interview",
          url: "https://www.linkedin.com/posts/kanak-agrawal-_01-matrix-leetcode-activity-7407468874180235264-1lEF",
          checkedOn: "2026-11-16",
          quote: "One array problem (similar to Merge Intervals)",
        },
      },
    ],
  },
  {
    key: "smallest-rectangle-enclosing-black-pixels",
    space: "code",
    title: "Smallest Rectangle Enclosing Black Pixels",
    summary: "Trouver le plus petit rectangle englobant tous les pixels noirs connectés dans une grille binaire.",
    skills: ["algorithms", "data-structures"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/smallest-rectangle-enclosing-black-pixels/",
    },
    difficulty: "hard",
    seenAt: [
      {
        company: "Google",
        aliases: ["Alphabet"],
        source: {
          label: "LeetCode Discuss — Google L3 Onsite, 2024",
          url: "https://leetcode.com/discuss/post/5272684/google-l3-onsite-by-anonymous_user-2e6x/",
          checkedOn: "2026-11-16",
          quote: "Onsite 2: https://leetcode.com/problems/smallest-rectangle-enclosing-black-pixels/description/",
        },
      },
    ],
  },
  {
    key: "best-time-to-buy-and-sell-stock-with-cooldown",
    space: "code",
    title: "Best Time to Buy and Sell Stock with Cooldown",
    summary:
      "Maximiser le profit sur une série de prix d'une action, avec un jour de pause obligatoire après chaque vente ; posé comme une variante.",
    skills: ["algorithms"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/best-time-to-buy-and-sell-stock-with-cooldown/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "Google",
        aliases: ["Alphabet"],
        source: {
          label: "LeetCode Discuss — Google L3 Onsite, 2024",
          url: "https://leetcode.com/discuss/post/5272684/google-l3-onsite-by-anonymous_user-2e6x/",
          checkedOn: "2026-11-16",
          quote: "Onsite 3: Variation of https://leetcode.com/problems/best-time-to-buy-and-sell-stock-with-cooldown/description/",
        },
      },
    ],
  },
  {
    key: "time-taken-to-cross-the-door",
    space: "code",
    title: "Time Taken to Cross the Door",
    summary: "Simuler des personnes qui doivent entrer et sortir par une seule porte, seconde par seconde, selon un ordre de priorité.",
    skills: ["algorithms"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/time-taken-to-cross-the-door/",
    },
    difficulty: "hard",
    seenAt: [
      {
        company: "Google",
        aliases: ["Alphabet"],
        source: {
          label: "LeetCode Discuss — Google L4 Complete Experience, 2025",
          url: "https://leetcode.com/discuss/post/6686200/google-l4-complete-experience-by-anonymo-mh1a/",
          checkedOn: "2026-11-16",
          quote: "This question : https://leetcode.com/problems/time-taken-to-cross-the-door/description/",
        },
      },
    ],
  },
  {
    key: "lru-cache",
    space: "code",
    title: "LRU Cache",
    summary: "Concevoir un cache qui évince l'élément le moins récemment utilisé lorsque sa capacité est dépassée.",
    skills: ["data-structures", "algorithms"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/lru-cache/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "Meta",
        aliases: ["Meta Platforms", "Facebook"],
        source: {
          label: "LeetCode Discuss — Meta Onsite, Software Engineer E4, USA (Offer)",
          url: "https://leetcode.com/discuss/post/6421121/meta-onsite-software-engineer-e4-usa-off-7omc/",
          checkedOn: "2026-11-16",
          quote: "2. 146. LRU Cache",
        },
      },
      {
        company: "Microsoft",
        source: {
          label: "LeetCode Discuss — Microsoft L64 Hyderabad (Offer)",
          url: "https://leetcode.com/discuss/post/5618345/microsoft-l64-hyderabad-offer-by-anonymo-muof/",
          checkedOn: "2026-11-16",
          quote: "Design LRU cache.",
        },
      },
    ],
  },
  {
    key: "kth-largest-element-in-an-array",
    space: "code",
    title: "Kth Largest Element in an Array",
    summary: "Trouver le k-ième plus grand élément d'un tableau, en discutant tas versus quickselect.",
    skills: ["algorithms", "data-structures"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/kth-largest-element-in-an-array/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "Meta",
        aliases: ["Meta Platforms", "Facebook"],
        source: {
          label: "LeetCode Discuss — Meta Onsite, Software Engineer E4, USA (Offer)",
          url: "https://leetcode.com/discuss/post/6421121/meta-onsite-software-engineer-e4-usa-off-7omc/",
          checkedOn: "2026-11-16",
          quote: "215. Kth Largest Element in an Array",
        },
      },
    ],
  },
  {
    key: "valid-palindrome-ii",
    space: "code",
    title: "Valid Palindrome II",
    summary: "Vérifier si une chaîne peut devenir un palindrome après la suppression d'au plus un caractère.",
    skills: ["algorithms", "data-structures"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/valid-palindrome-ii/",
    },
    difficulty: "easy",
    seenAt: [
      {
        company: "Meta",
        aliases: ["Meta Platforms", "Facebook"],
        source: {
          label: "LeetCode Discuss — Meta Menlo Park Onsite, IC5",
          url: "https://leetcode.com/discuss/post/5768173/meta-menlo-park-onsite-ic5-by-anonymous_-yj8g/",
          checkedOn: "2026-11-16",
          quote: "check if give string is palindrome with condition one letter can be ignored",
        },
      },
    ],
  },
  {
    key: "minimum-remove-to-make-valid-parentheses",
    space: "code",
    title: "Minimum Remove to Make Valid Parentheses",
    summary: "Retirer le minimum de parenthèses d'une chaîne pour qu'elle devienne valide.",
    skills: ["algorithms", "data-structures"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/minimum-remove-to-make-valid-parentheses/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "Meta",
        aliases: ["Meta Platforms", "Facebook"],
        source: {
          label: "LeetCode Discuss — Meta E4 Onsite, US",
          url: "https://leetcode.com/discuss/post/5918424/meta-e4-onsite-us-by-anonymous_user-tklz/",
          checkedOn: "2026-11-16",
          quote: "Onsite 1st coding: https://leetcode.com/problems/minimum-remove-to-make-valid-parentheses/",
        },
      },
    ],
  },
  {
    key: "maximum-width-ramp",
    space: "code",
    title: "Maximum Width Ramp",
    summary: "Trouver la paire d'indices (i,j) avec i<j et nums[i] ≤ nums[j] qui maximise l'écart j-i.",
    skills: ["algorithms", "data-structures"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/maximum-width-ramp/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "Amazon",
        aliases: ["Amazon Web Services", "AWS"],
        source: {
          label: "LeetCode Discuss — Amazon SDE-1 Interview Experience (Accepted)",
          url: "https://leetcode.com/discuss/post/6369243/amazon-sde-1-interview-experience-accept-kize/",
          checkedOn: "2026-11-16",
          quote: "962. Maximum Width Ramp",
        },
      },
    ],
  },
  {
    key: "course-schedule-ii",
    space: "code",
    title: "Course Schedule II",
    summary: "Donner un ordre valide pour suivre une liste de cours soumis à des contraintes de prérequis, via un tri topologique.",
    skills: ["algorithms"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/course-schedule-ii/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "Amazon",
        aliases: ["Amazon Web Services", "AWS"],
        source: {
          label: "LeetCode Discuss — Amazon SDE-1 Interview Experience (Accepted)",
          url: "https://leetcode.com/discuss/post/6369243/amazon-sde-1-interview-experience-accept-kize/",
          checkedOn: "2026-11-16",
          quote: "210. Course Schedule II",
        },
      },
    ],
  },
  {
    key: "combination-sum",
    space: "code",
    title: "Combination Sum",
    summary: "Trouver toutes les combinaisons de nombres qui atteignent une somme cible, chaque nombre pouvant être réutilisé.",
    skills: ["algorithms"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/combination-sum/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "Amazon",
        aliases: ["Amazon Web Services", "AWS"],
        source: {
          label: "Medium — Himanshi Khatri, Amazon SDE L5 AFTS interview, Jul 2024",
          url: "https://medium.com/@himanshik/amazon-interview-experience-7b22f5ee87c4",
          checkedOn: "2026-11-16",
          quote: "Leetcode-style problem on combination sum using backtracking, followed by a time complexity discussion.",
        },
      },
    ],
  },
  {
    key: "maximum-frequency-stack",
    space: "code",
    title: "Maximum Frequency Stack",
    summary:
      "Concevoir une structure qui retire l'élément le plus fréquent, en départageant par l'élément le plus récemment entré — fonctionnellement équivalente à la pile de fréquence maximale.",
    skills: ["data-structures", "algorithms"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/maximum-frequency-stack/",
    },
    difficulty: "hard",
    seenAt: [
      {
        company: "Microsoft",
        source: {
          label: "LeetCode Discuss — Microsoft SDE2 interview experience, Nov 2025",
          url: "https://leetcode.com/discuss/post/7357425/microsoft-sde2-interview-experience-by-a-9v91/",
          checkedOn: "2026-11-16",
          quote: "best() --> Return most frequent & removes it. If there is tie, return the last entered number",
        },
      },
    ],
  },
  {
    key: "coin-change",
    space: "code",
    title: "Coin Change",
    summary: "Trouver le nombre minimal de pièces nécessaires pour atteindre un montant donné.",
    skills: ["algorithms"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/coin-change/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "Apple",
        source: {
          label: "LeetCode Discuss — Apple Junior Software Engineer (ICT-2), off-campus",
          url: "https://leetcode.com/discuss/post/7079344/",
          checkedOn: "2026-11-16",
          quote: "they asked Coin Change I and II, which I solved optimally with correct time complexity.",
        },
      },
    ],
  },
  {
    key: "coin-change-ii",
    space: "code",
    title: "Coin Change II",
    summary: "Compter le nombre de façons différentes d'atteindre un montant donné avec un jeu de pièces disponible en quantité illimitée.",
    skills: ["algorithms"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/coin-change-ii/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "Apple",
        source: {
          label: "LeetCode Discuss — Apple Junior Software Engineer (ICT-2), off-campus",
          url: "https://leetcode.com/discuss/post/7079344/",
          checkedOn: "2026-11-16",
          quote: "they asked Coin Change I and II, which I solved optimally with correct time complexity.",
        },
      },
    ],
  },
  {
    key: "merge-sorted-array",
    space: "code",
    title: "Merge Sorted Array",
    summary: "Fusionner deux tableaux triés en un seul tableau trié, en place.",
    skills: ["algorithms", "data-structures"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/merge-sorted-array/",
    },
    difficulty: "easy",
    seenAt: [
      {
        company: "Apple",
        source: {
          label: "LeetCode Discuss — Apple Interview Experience, L4 SDE2, Hyderabad",
          url: "https://leetcode.com/discuss/post/6461783/apple-interview-experience-l4-sde-2-hyde-o46k/",
          checkedOn: "2026-11-16",
          quote: "Merge two sorted arrays",
        },
      },
    ],
  },
  {
    key: "top-k-frequent-elements",
    space: "code",
    title: "Top K Frequent Elements",
    summary: "Retourner les k éléments les plus fréquents d'un tableau.",
    skills: ["algorithms", "data-structures"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/top-k-frequent-elements/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "Apple",
        source: {
          label: "LeetCode Discuss — Apple Interview Experience, L4 SDE2, Hyderabad",
          url: "https://leetcode.com/discuss/post/6461783/apple-interview-experience-l4-sde-2-hyde-o46k/",
          checkedOn: "2026-11-16",
          quote: "Find the Top K frequent elements",
        },
      },
    ],
  },
  {
    key: "jump-game",
    space: "code",
    title: "Jump Game",
    summary:
      "Déterminer si l'on peut atteindre la dernière case d'un tableau en sautant selon la valeur de chaque case, habillé ici en traversée de pierres.",
    skills: ["algorithms"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/jump-game/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "Apple",
        source: {
          label: "GeeksforGeeks — Apple Interview Experience, SDE (On Campus), 2024",
          url: "https://www.geeksforgeeks.org/interview-experiences/apple-interview-experience-sde-on-campus-2024/",
          checkedOn: "2026-11-16",
          quote: "Imagine you're playing a game where you need to cross a sequence of stones to reach the final stone.",
        },
      },
    ],
  },
  {
    key: "n-queens",
    space: "code",
    title: "N-Queens",
    summary: "Placer n reines sur un échiquier n×n sans qu'aucune ne puisse en attaquer une autre ; l'énoncé ne nommait pas le problème.",
    skills: ["algorithms"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/n-queens/",
    },
    difficulty: "hard",
    seenAt: [
      {
        company: "Apple",
        source: {
          label: "GeeksforGeeks — Apple Interview Experience, SDE (On Campus), 2024",
          url: "https://www.geeksforgeeks.org/interview-experiences/apple-interview-experience-sde-on-campus-2024/",
          checkedOn: "2026-11-16",
          quote: "I recognized it as the N-Queens problem and was able to write a working solution in 25 minutes.",
        },
      },
    ],
  },
  {
    key: "house-robber",
    space: "code",
    title: "House Robber",
    summary: "Maximiser le butin récupérable le long d'une rue de maisons sans jamais en voler deux adjacentes la même nuit.",
    skills: ["algorithms"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/house-robber/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "Goldman Sachs",
        source: {
          label: "LeetCode Discuss — Goldman Sachs Interview, Associate",
          url: "https://leetcode.com/discuss/post/6213823/goldman-sachs-interview-associate-by-ano-dvcy/",
          checkedOn: "2026-11-16",
          quote: "Dynamic programming leetcode medium(house robber)",
        },
      },
    ],
  },
  {
    key: "subtree-of-another-tree",
    space: "code",
    title: "Subtree of Another Tree",
    summary: "Vérifier si un arbre binaire donné est exactement le sous-arbre d'un autre arbre binaire.",
    skills: ["algorithms", "data-structures"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/subtree-of-another-tree/",
    },
    difficulty: "easy",
    seenAt: [
      {
        company: "Goldman Sachs",
        source: {
          label: "LeetCode Discuss — Goldman Sachs Interview, Associate",
          url: "https://leetcode.com/discuss/post/6213823/goldman-sachs-interview-associate-by-ano-dvcy/",
          checkedOn: "2026-11-16",
          quote: "check if given tree is subtree or not",
        },
      },
    ],
  },
  {
    key: "container-with-most-water",
    space: "code",
    title: "Container With Most Water",
    summary: "Trouver les deux lignes verticales qui, avec l'axe des abscisses, forment le conteneur retenant le plus d'eau.",
    skills: ["algorithms", "data-structures"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/container-with-most-water/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "Goldman Sachs",
        source: {
          label: "OAHelper — Goldman Sachs Interview Experience, Associate",
          url: "https://www.oahelper.in/interview-experience/ODUy",
          checkedOn: "2026-11-16",
          quote: 'Questions were "Container With Most Water" and a "Take, No Take DP variation."',
        },
      },
    ],
  },
  {
    key: "combination-sum-ii",
    space: "code",
    title: "Combination Sum II",
    summary:
      "Trouver toutes les combinaisons uniques parmi des candidats (chacun utilisable une seule fois) qui atteignent une somme cible.",
    skills: ["algorithms"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/combination-sum-ii/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "JPMorgan",
        aliases: ["J.P. Morgan", "JPMorgan Chase"],
        source: {
          label: "Medium — khaniqbal, JP Morgan AVP/SDE3 interview experience (Selected)",
          url: "https://khaniqbal.medium.com/jp-morgan-avp-sde3-interview-experience-selected-df2d199dfd20",
          checkedOn: "2026-11-16",
          quote: "First question was a recursion question : https://leetcode.com/problems/combination-sum-ii/description/",
        },
      },
    ],
  },
  {
    key: "minimum-string-length-after-removing-substrings",
    space: "code",
    title: "Minimum String Length After Removing Substrings",
    summary: "Retirer de façon répétée les sous-chaînes 'AB' ou 'CD' d'une chaîne pour en minimiser la longueur finale.",
    skills: ["algorithms", "data-structures"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/minimum-string-length-after-removing-substrings/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "JPMorgan",
        aliases: ["J.P. Morgan", "JPMorgan Chase"],
        source: {
          label: "interviewexperiences.in — JP Morgan | SE3 | Bangalore | Offer",
          url: "https://interviewexperiences.in/experience/jp-morgan-chase/jp-morganse3bangaloreoffer",
          checkedOn: "2026-11-16",
          quote: "One question was Minimum String Length After Removing Substrings.",
        },
      },
    ],
  },
  {
    key: "how-many-digits-are-there-in-2-50",
    space: "technique",
    title: "Combien de chiffres a 2^50 ?",
    summary:
      "Estimer rapidement, de tête, le nombre de chiffres de 2 puissance 50 — question classique de mental math chez les market makers.",
    skills: ["probability", "mental-math"],
    platform: null,
    seenAt: [
      {
        company: "Jane Street",
        source: {
          label: "Glassdoor — Jane Street Assistant Trader Summer Internship, Feb 2010",
          url: "https://www.glassdoor.com/Interview/Jane-Street-Assistant-Trader-Summer-Internship-Interview-Questions-EI_IE255549.0,11_KO12,46.htm",
          checkedOn: "2026-11-16",
          quote: "How many digits are there in 2^50?",
        },
      },
    ],
  },
  {
    key: "three-mislabeled-bags-of-fruit",
    space: "technique",
    title: "Trois sacs de fruits mal étiquetés",
    summary: "Déduire avec le minimum de tirages le vrai contenu de trois sacs de fruits dont les étiquettes sont toutes fausses.",
    skills: ["probability"],
    platform: null,
    seenAt: [
      {
        company: "Jane Street",
        source: {
          label: "Wall Street Oasis — Detailed In-Person Jane Street Interview (Software Engineer)",
          url: "https://www.wallstreetoasis.com/forum/off-topic/detailed-in-person-jane-street-interview-software-engineer",
          checkedOn: "2026-11-16",
          quote: "Three bags: Oranges, Apples, Mixed. All mislabeled.",
        },
      },
    ],
  },
  {
    key: "tennis-score-30-30-probability-of-winning-the-game",
    space: "technique",
    title: "Tennis à 30-30 : probabilité de gagner le jeu",
    summary: "Calculer la probabilité de remporter un jeu de tennis à 30-30 en connaissant la probabilité de gagner un point.",
    skills: ["probability"],
    platform: null,
    seenAt: [
      {
        company: "Optiver",
        source: {
          label: "Glassdoor — Optiver Derivatives Trader, Jan 2016",
          url: "https://www.glassdoor.co.uk/Interview/Optiver-Derivatives-Trader-Interview-Questions-EI_IE243355.0,7_KO8,26.htm",
          checkedOn: "2026-11-16",
          quote: "If A and B are playing tennis and the score is 30-30, what is the chance that A wins the game?",
        },
      },
    ],
  },
  {
    key: "which-of-two-uniform-random-variables-is-larger",
    space: "technique",
    title: "Laquelle de deux uniformes est la plus grande ?",
    summary: "Calculer la probabilité que la première de deux variables uniformes sur [0,1] soit plus grande que la seconde.",
    skills: ["probability"],
    platform: null,
    seenAt: [
      {
        company: "IMC Trading",
        source: {
          label: "Glassdoor — IMC Trading Internship, Amsterdam, Nov 2025",
          url: "https://www.glassdoor.com.au/Interview/IMC-Trading-Internship-Interview-Questions-EI_IE278100.0,11_KO12,22.htm",
          checkedOn: "2026-11-16",
          quote: "given two random variables uniformly selected on 0,1 what is probability first one scared is bigger than second one.",
        },
      },
    ],
  },
  {
    key: "breaking-a-stick-in-a-line-of-n-people",
    space: "technique",
    title: "Un bâton cassé dans une file de n personnes",
    summary:
      "Calculer la probabilité qu'une personne dans une file reçoive un morceau de bâton plus long que celle juste derrière elle, le bâton étant cassé en deux uniformément à chaque étape.",
    skills: ["probability"],
    platform: null,
    seenAt: [
      {
        company: "IMC Trading",
        source: {
          label: "Glassdoor — IMC Trading Graduate Trader, Amsterdam",
          url: "https://www.glassdoor.ie/Interview/IMC-Trading-Graduate-Trader-Interview-Questions-EI_IE278100.0,11_KO12,27.htm",
          checkedOn: "2026-11-16",
          quote: "Line with n people. You have a stick, which you break in 2 pieces uniformly.",
        },
      },
    ],
  },
  {
    key: "pricing-a-coin-flip-game-with-asymmetric-payouts",
    space: "technique",
    title: "Prix d'un pile ou face à gains asymétriques",
    summary: "Évaluer le prix équitable d'un jeu de pile ou face à gains asymétriques en discutant espérance et variance.",
    skills: ["probability", "finance"],
    platform: null,
    seenAt: [
      {
        company: "Citadel",
        aliases: ["Citadel Securities"],
        source: {
          label: "Glassdoor — Citadel interview question, Dec 2025",
          url: "https://www.glassdoor.com/Interview/They-asked-me-to-explain-how-I-would-price-a-coin-flip-game-with-asymmetric-payouts-and-to-discuss-the-expected-value-and-v-QTN_8717460.htm",
          checkedOn: "2026-11-16",
          quote:
            "They asked me to explain how I would price a coin flip game with asymmetric payouts and to discuss the expected value and variance.",
        },
      },
    ],
  },
  {
    key: "design-a-distributed-logging-system",
    space: "technique",
    title: "Concevoir un système de journalisation distribué",
    summary:
      "Concevoir à l'oral un système de journalisation distribué en traitant la forte concurrence, l'équilibrage de charge et la tolérance aux pannes.",
    skills: ["system-design"],
    platform: null,
    seenAt: [
      {
        company: "Google",
        aliases: ["Alphabet"],
        source: {
          label: "Jointaro — Google Senior Engineer Interview, New York, Dec 2024",
          url: "https://www.jointaro.com/interviews/companies/google/experiences/senior-engineer-new-york-ny-december-13-2024-accepted-offer-positive-14411f42/",
          checkedOn: "2026-11-16",
          quote: "The interviewer asked me to design a distributed logging system.",
        },
      },
    ],
  },
  {
    key: "design-instagram",
    space: "technique",
    title: "Concevoir Instagram",
    summary: "Concevoir à l'oral les grandes lignes d'Instagram, en se limitant à la publication et au suivi d'autres comptes.",
    skills: ["system-design"],
    platform: null,
    seenAt: [
      {
        company: "Meta",
        aliases: ["Meta Platforms", "Facebook"],
        source: {
          label: "LeetCode Discuss — Meta Onsite, Software Engineer E4, USA (Offer)",
          url: "https://leetcode.com/discuss/post/6421121/meta-onsite-software-engineer-e4-usa-off-7omc/",
          checkedOn: "2026-11-16",
          quote: "When identifying the requirements the interviewer simplified the problem to only posting and following.",
        },
      },
    ],
  },
  {
    key: "design-ticketmaster",
    space: "technique",
    title: "Concevoir Ticketmaster",
    summary: "Concevoir à l'oral un système de vente de billets en ligne capable de gérer de forts pics de demande.",
    skills: ["system-design"],
    platform: null,
    seenAt: [
      {
        company: "Meta",
        aliases: ["Meta Platforms", "Facebook"],
        source: {
          label: "LeetCode Discuss — Meta E4 Onsite, US",
          url: "https://leetcode.com/discuss/post/5918424/meta-e4-onsite-us-by-anonymous_user-tklz/",
          checkedOn: "2026-11-16",
          quote: "I was asked to design ticket master.",
        },
      },
    ],
  },
  {
    key: "design-an-api-rate-limiter",
    space: "technique",
    title: "Concevoir un limiteur de débit d'API",
    summary:
      "Concevoir l'architecture d'un limiteur de débit d'API en discutant les choix de conception, les compromis et la gestion des pannes à grande échelle.",
    skills: ["system-design"],
    platform: null,
    seenAt: [
      {
        company: "JPMorgan",
        aliases: ["J.P. Morgan", "JPMorgan Chase"],
        source: {
          label: "LeetCode Discuss — JPMC SDE 2 Interview Experience, Offered SDE 3, India, 2025",
          url: "https://leetcode.com/discuss/post/7421234/jpmc-sde-2-interview-experience-offered-rkt60/",
          checkedOn: "2026-11-16",
          quote: "Task: Design a High-Level Design for an API Rate Limiter.",
        },
      },
    ],
  },
  {
    key: "design-a-residential-elevator-control-system",
    space: "technique",
    title: "Concevoir le contrôle d'un ascenseur",
    summary:
      "Concevoir le logiciel de contrôle d'un ascenseur résidentiel : prise en charge des requêtes, règles de mouvement, sécurité et fiabilité.",
    skills: ["system-design"],
    platform: null,
    seenAt: [
      {
        company: "Microsoft",
        source: {
          label: "LeetCode Discuss — Microsoft SDE2 interview experience, Nov 2025",
          url: "https://leetcode.com/discuss/post/7357425/microsoft-sde2-interview-experience-by-a-9v91/",
          checkedOn: "2026-11-16",
          quote: "Design a Residential Elevator Control System",
        },
      },
    ],
  },
  {
    key: "amazon-leadership-principle-ownership",
    space: "fit",
    title: "Principe Amazon : Ownership",
    summary:
      "Les entretiens Amazon évaluent explicitement ce principe officiel : agir comme un propriétaire, penser long terme, ne jamais dire que ce n'est pas son travail.",
    skills: ["behavioral"],
    platform: null,
    seenAt: [
      {
        company: "Amazon",
        aliases: ["Amazon Web Services", "AWS"],
        source: {
          label: "amazon.jobs — Leadership Principles (page officielle)",
          url: "https://www.amazon.jobs/content/en/our-workplace/leadership-principles",
          checkedOn: "2026-11-16",
          quote: "Leaders are owners. They think long term and don't sacrifice long-term value for short-term results.",
        },
      },
    ],
  },
  {
    key: "describe-going-beyond-your-assigned-work",
    space: "fit",
    title: "Quand as-tu fait plus que ce qu'on te demandait ?",
    summary:
      "Raconter une situation où l'on a fait plus que ce qui était demandé et obtenu un résultat concret, au titre d'une question Leadership Principles.",
    skills: ["behavioral"],
    platform: null,
    seenAt: [
      {
        company: "Amazon",
        aliases: ["Amazon Web Services", "AWS"],
        source: {
          label: "LeetCode Discuss — Amazon SDE-1 Interview Experience (Accepted)",
          url: "https://leetcode.com/discuss/post/6369243/amazon-sde-1-interview-experience-accept-kize/",
          checkedOn: "2026-11-16",
          quote: "Describe a situation where you put in extra effort beyond your assigned work and achieved success.",
        },
      },
    ],
  },
  {
    key: "tell-me-about-a-time-a-colleague-disagreed-with-you",
    space: "fit",
    title: "Un désaccord avec un collègue",
    summary: "Raconter un désaccord avec un collègue et la façon dont il a été géré, question comportementale classique du dernier tour.",
    skills: ["behavioral"],
    platform: null,
    seenAt: [
      {
        company: "Meta",
        aliases: ["Meta Platforms", "Facebook"],
        source: {
          label: "LeetCode Discuss — Meta Menlo Park Onsite, IC5",
          url: "https://leetcode.com/discuss/post/5768173/meta-menlo-park-onsite-ic5-by-anonymous_-yj8g/",
          checkedOn: "2026-11-16",
          quote: "Tell me about time when your colleague disagreed with you",
        },
      },
    ],
  },
  {
    key: "why-do-you-want-to-join-microsoft",
    space: "fit",
    title: "Pourquoi Microsoft ?",
    summary: "Question de motivation posée en intercalant quelques tours comportementaux entre deux exercices LeetCode easy/medium.",
    skills: ["behavioral"],
    platform: null,
    seenAt: [
      {
        company: "Microsoft",
        source: {
          label: "Jointaro — Microsoft Software Engineer Intern Interview, Redmond, Nov 2025",
          url: "https://www.jointaro.com/interviews/companies/microsoft/experiences/software-engineer-intern-redmond-washington-november-21-2025-accepted-offer-positive-f8c14f3c/",
          checkedOn: "2026-11-16",
          quote: "Why do you want to join Microsoft?",
        },
      },
    ],
  },
  {
    key: "why-apple",
    space: "fit",
    title: "Pourquoi Apple ?",
    summary: "Question de motivation posée en fin d'entretien téléphonique, après un exercice LeetCode medium-hard.",
    skills: ["behavioral"],
    platform: null,
    seenAt: [
      {
        company: "Apple",
        source: {
          label: "Jointaro — Apple SWE Intern Interview, Washington DC, May 2025",
          url: "https://www.jointaro.com/interviews/companies/apple/experiences/swe-intern-washington-dc-may-14-2025-declined-offer-positive-0136b6dc/",
          checkedOn: "2026-11-16",
          quote: "Why Apple?",
        },
      },
    ],
  },
  {
    key: "why-do-you-want-to-join-jane-street",
    space: "fit",
    title: "Pourquoi Jane Street ?",
    summary: "Question de motivation posée après un exercice d'algorithmique, avant que l'entretien ne bascule vers la voie trader.",
    skills: ["behavioral"],
    platform: null,
    seenAt: [
      {
        company: "Jane Street",
        source: {
          label: "Jointaro — Jane Street Software Engineer Interview, Hong Kong, Nov 2025",
          url: "https://www.jointaro.com/interviews/companies/jane-street/experiences/software-engineer-hong-kong-china-november-25-2025-no-offer-positive-f2984df1/",
          checkedOn: "2026-11-16",
          quote: "Why do you want to join Jane Street?",
        },
      },
    ],
  },
  {
    key: "describe-a-real-learning-experience",
    space: "fit",
    title: "Une vraie expérience d'apprentissage",
    summary:
      "Décrire une expérience récente vécue comme un véritable apprentissage, situation et résultat à l'appui — question posée en entretien vidéo HireVue.",
    skills: ["behavioral"],
    platform: null,
    seenAt: [
      {
        company: "JPMorgan",
        aliases: ["J.P. Morgan", "JPMorgan Chase"],
        source: {
          label: "Medium — Saujanya Raj, JP Morgan Chase & Co. On-Campus Internship Interview Experience",
          url: "https://medium.com/@saujanyaraj.07/jp-morgan-chase-co-on-campus-internship-experience-selected-d74db6a43be4",
          checkedOn: "2026-11-16",
          quote: "Provide an example of a recent experience that you would describe as a real learning experience.",
        },
      },
    ],
  },
  {
    key: "how-do-you-handle-team-conflicts-and-google-s-culture",
    space: "fit",
    title: "Conflits d'équipe et culture de Google",
    summary:
      "Évaluer la gestion des conflits d'équipe, la pression des échéances et l'adhésion à la culture d'entreprise lors du tour comportemental.",
    skills: ["behavioral"],
    platform: null,
    seenAt: [
      {
        company: "Google",
        aliases: ["Alphabet"],
        source: {
          label: "Jointaro — Google Senior Engineer Interview, New York, Dec 2024",
          url: "https://www.jointaro.com/interviews/companies/google/experiences/senior-engineer-new-york-ny-december-13-2024-accepted-offer-positive-14411f42/",
          checkedOn: "2026-11-16",
          quote:
            "The interviewer asked how I handle team conflicts, complete urgent tasks under pressure, and my thoughts on Google's corporate culture.",
        },
      },
    ],
  },
  {
    key: "why-trading-why-flow-traders",
    space: "fit",
    title: "Pourquoi le trading, pourquoi Flow Traders ?",
    summary: "Question de motivation sur le choix du trading et de Flow Traders en particulier, posée au premier tour HR.",
    skills: ["behavioral"],
    platform: null,
    seenAt: [
      {
        company: "Flow Traders",
        source: {
          label: "Glassdoor — Flow Traders Business Course Interview, Amsterdam, Oct 2023",
          url: "https://www.glassdoor.com/Interview/Flow-Traders-Business-Course-Interview-Questions-EI_IE258344.0,12_KO13,28.htm",
          checkedOn: "2026-11-16",
          quote: "Why Trading? Why FlowTraders? What is hedging? How to arbitrage from the market?",
        },
      },
    ],
  },
];

// ../app/src/lib/training/real-questions.ts
var REAL_QUESTIONS = REAL_QUESTIONS_DATA;
var KEY = /^[a-z0-9][a-z0-9-]{0,79}$/;
var DAY = /^\d{4}-\d{2}-\d{2}$/;
var words = (s) => s.trim().split(/\s+/).filter(Boolean).length;
var https = (u) => /^https:\/\/[^\s]+$/.test(u);
function validateRealQuestions(list, today = "9999-12-31") {
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const q of list) {
    const where = `« ${q.key} »`;
    if (!KEY.test(q.key)) out.push(`${where} : clé invalide (minuscules, chiffres, tirets).`);
    if (seen.has(q.key)) out.push(`${where} : la même clé deux fois.`);
    seen.add(q.key);
    if (!SPACES.includes(q.space)) out.push(`${where} : espace inconnu.`);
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

// ../app/src/lib/leviers/veille.ts
var SKILL_PRIORITIES = ["core", "useful", "bonus"];
var PRIORITY_LABELS = { core: "Indispensable", useful: "Utile", bonus: "En plus" };
var MAX_PROJECTS = 30;
var MAX_SOURCES = 10;
var MAX_NOTES = 2e3;
var MAX_ROLE = 120;
var MAX_SKILLS = 40;
var MAX_SKILL_LENGTH = 60;
function skillKey(label) {
  return vocabularyKey(label) ?? normalizeTag(label);
}
function cleanSkills(raw) {
  const out = /* @__PURE__ */ new Map();
  for (const r of raw) {
    const label = r.replace(/\s+/g, " ").trim().slice(0, MAX_SKILL_LENGTH).trim();
    const key = label ? skillKey(label) : "";
    if (key && !out.has(key)) out.set(key, label);
  }
  return [...out.values()].slice(0, MAX_SKILLS);
}
function cleanSourceUrl(raw) {
  try {
    const u = new URL(String(raw ?? "").trim());
    if (u.protocol !== "https:" || !u.hostname) return null;
    u.hash = "";
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|rcm|trk|trackingId|lipi)/i.test(k)) u.searchParams.delete(k);
    const out = u.toString();
    return out.length <= 2e3 ? out : null;
  } catch {
    return null;
  }
}
var line = (v, max) => {
  const t = typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max).trim() : "";
  return t || null;
};
var isPriority = (v) => v === "core" || v === "useful" || v === "bonus";
function cleanPriority(skills, raw) {
  const byKey = new Map(skills.map((s) => [skillKey(s), s]));
  const out = {};
  for (const [name, level] of Object.entries(raw ?? {})) {
    const label = byKey.get(skillKey(String(name)));
    if (label && isPriority(level) && !(label in out)) out[label] = level;
  }
  return out;
}
function cleanProjects(raw) {
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const r of raw ?? []) {
    const title = line(r?.title, 200);
    if (!title || seen.has(title.toLowerCase())) continue;
    seen.add(title.toLowerCase());
    const detail = line(r?.detail, 500);
    out.push({ title, ...(detail ? { detail } : {}), done: r?.done === true });
    if (out.length >= MAX_PROJECTS) break;
  }
  return out;
}
function cleanSources(raw) {
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const r of raw ?? []) {
    const url = typeof r?.url === "string" ? cleanSourceUrl(r.url) : null;
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const title = line(r?.title, 200);
    const author = line(r?.author, 200);
    out.push({ url, ...(title ? { title } : {}), ...(author ? { author } : {}) });
    if (out.length >= MAX_SOURCES) break;
  }
  return out;
}
function projectProgress(post) {
  return { done: post.projects.filter((p) => p.done).length, total: post.projects.length };
}
function citedSkills(posts) {
  const by = /* @__PURE__ */ new Map();
  for (const p of posts) {
    const day = p.postedOn ?? p.savedOn;
    for (const label of cleanSkills(p.skills)) {
      const key = skillKey(label);
      let c = by.get(key);
      if (!c) by.set(key, (c = { key, label, count: 0, core: 0, roles: [], lastOn: day, posts: [], names: /* @__PURE__ */ new Map() }));
      if (c.posts.includes(p.id)) continue;
      c.count += 1;
      if (priorityOf(p, label) === "core") c.core += 1;
      if (p.role && !c.roles.includes(p.role)) c.roles.push(p.role);
      c.posts.push(p.id);
      if (day > c.lastOn) c.lastOn = day;
      c.names.set(label, (c.names.get(label) ?? 0) + 1);
    }
  }
  return [...by.values()]
    .map(({ names, ...c }) => {
      const known = vocabularyKey(c.key) === c.key ? tagLabel(c.key) : null;
      const written = [...names].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "fr"))[0]?.[0] ?? c.label;
      return { ...c, label: known ?? written };
    })
    .sort((a, b) => b.count - a.count || b.core - a.core || b.lastOn.localeCompare(a.lastOn) || a.label.localeCompare(b.label, "fr"));
}
function priorityOf(post, label) {
  const key = skillKey(label);
  for (const [name, level] of Object.entries(post.priority ?? {})) if (skillKey(name) === key) return level;
  return null;
}

// ../app/src/lib/leviers/demand.ts
var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
var isRow = (v) => !!v && typeof v === "object" && !Array.isArray(v);
var text = (v) => (typeof v === "string" && v.trim() ? v : null);
var count = (v) => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);
var priority = (v) => (SKILL_PRIORITIES.includes(v) ? v : null);
function toSkill(r) {
  if (!isRow(r)) return null;
  const key = text(r.key);
  const label = text(r.label);
  const offers = count(r.offers);
  if (!key || !label || offers === null) return null;
  return { key, label, offers, priority: priority(r.priority), held: r.held === "competences" || r.held === "cv" };
}
function toNext(r) {
  const s = toSkill(r);
  if (!s || !isRow(r)) return null;
  return { key: s.key, label: s.label, offers: s.offers, priority: s.priority, basis: r.basis === "fiche" ? "fiche" : "offers" };
}
function parseDemand(raw) {
  if (!isRow(raw)) return null;
  const role = text(raw.role);
  const offers = count(raw.offers);
  if (!role || offers === null || !Array.isArray(raw.skills)) return null;
  const held = {};
  if (isRow(raw.held)) {
    for (const [k, v] of Object.entries(raw.held)) if (v === "competences" || v === "cv") held[k] = v;
  }
  return {
    role,
    words: Array.isArray(raw.words) ? raw.words.filter((w) => typeof w === "string" && !!w) : [],
    offers,
    skills: raw.skills.map(toSkill).filter((s) => !!s),
    next: toNext(raw.next),
    held,
  };
}
function parseDemandOffers(raw) {
  if (!isRow(raw) || !Array.isArray(raw.offers)) return null;
  const offers = [];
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
function offersLabel(n) {
  if (n === 0) return "aucune offre";
  return `${n.toLocaleString("fr-FR")} offre${n > 1 ? "s" : ""}`;
}
var IN_FICHE = { core: "indispensable", useful: "utile", bonus: "citée" };
function whyNext(d) {
  const n = d.next;
  if (!n) return null;
  if (n.basis === "fiche") {
    const level = n.priority ? ` ${IN_FICHE[n.priority]}` : "";
    return `Aucune offre ouverte du rôle pour l'instant : c'est la première compétence${level} de ta fiche qui te manque.`;
  }
  const where =
    d.offers === 1
      ? "dans la seule offre du rôle"
      : n.offers === d.offers
        ? `dans les ${d.offers.toLocaleString("fr-FR")} offres du rôle`
        : `dans ${n.offers.toLocaleString("fr-FR")} offres sur ${d.offers.toLocaleString("fr-FR")}`;
  const fiche = n.priority ? `, ${IN_FICHE[n.priority]} dans ta fiche` : "";
  return `Demandée ${where}${fiche}, absente de tes compétences et de ton CV.`;
}
function roleRule(words2) {
  if (!words2.length) return null;
  const q = words2.map((w) => `« ${w} »`);
  const list = q.length === 1 ? q[0] : `${q.slice(0, -1).join(", ")} et ${q[q.length - 1]}`;
  return `Offres ouvertes dont le titre contient ${list}`;
}

export {
  citedSkills,
  cleanPriority,
  cleanProjects,
  cleanSkills,
  cleanSources,
  cleanSourceUrl,
  companyMatchKey,
  GRADE_LABELS,
  GRADES,
  isGrade,
  isSpace,
  isTagKey,
  itemState,
  lastPassages,
  MASTERED_STABILITY,
  MAX_INTERVAL,
  MAX_NOTES,
  MAX_PROJECTS,
  MAX_ROLE,
  MAX_SKILLS,
  MAX_SOURCES,
  nextPassage,
  normalizeTag,
  offersLabel,
  PRIORITY_LABELS,
  parseDemand,
  parseDemandOffers,
  pickNext,
  priorityOf,
  projectProgress,
  REAL_QUESTIONS,
  RETENTION,
  roleRule,
  SKILL_PRIORITIES,
  SPACE_LABELS,
  SPACES,
  schedule,
  skillKey,
  standing,
  TRAINING_TIME_ZONE,
  tagLabel,
  trainingDay,
  trainingItems,
  validateRealQuestions,
  vocabularyKey,
  whyNext,
};
