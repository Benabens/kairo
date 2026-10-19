/**
 * « Mon CV » — la Préparation d'un entretien (module pur) : la Famille de poste d'une offre,
 * les Lignes du CV les plus utiles pour elle, la banque de questions communes, et le paquet
 * de l'Entraînement.
 *
 * Le choix des lignes se fait par les mots que la ligne partage avec l'annonce (règles, aucun
 * modèle) : il se lit (« mots en commun »), la personne épingle ou écarte. Les questions de la
 * banque sont génériques et écrites ici : jamais un fait sur la personne, jamais une vraie
 * question d'un test d'entreprise.
 */
import { firstLine, foldText, sheetView, STORY_LABEL, STORY_PARTS, type CvLine, type Proposal, type QuestionKind } from "./sheet";

export type Family = "quant" | "swe" | "data" | "other";

export const FAMILY_LABEL: Record<Family, string> = {
  quant: "Quant et trading",
  swe: "Développement logiciel",
  data: "Data et IA",
  other: "Autre",
};

const RULES: [Family, RegExp][] = [
  ["quant", /\b(quant\w*|trad(?:er|ers|ing)|market[\s-]?mak\w*|algorithmi\w* trading|trading algorithmique|derivatives|d[ée]riv[ée]s|structur[ée]\w*|sales (?:and|&) trading)\b/i],
  ["data", /\b(data (?:scien\w*|analy\w*|engineer\w*)|machine learning|apprentissage automatique|ml|ai|ia|llms?|intelligence artificielle|deep learning|nlp|computer vision|research (?:scientist|engineer)|statisti\w*|analytics)\b/i],
  ["swe", /\b(software|d[ée]veloppeu\w*|developer|engineer\w*|ing[ée]nieu\w*|back[\s-]?end|front[\s-]?end|full[\s-]?stack|swe|sde|devops|sre|mobile|ios|android|infrastructure|platform)\b/i],
];

export function roleFamily(title: string, description = ""): Family {
  for (const text of [title, description]) {
    for (const [family, rx] of RULES) if (rx.test(text)) return family;
  }
  return "other";
}

const STOP = new Set(
  (
    "les des une pour avec dans sur par aux est sont qui que quoi dont ses son sa leur leurs nos notre vos votre cette ces cet " +
    "plus moins tres tout tous toute toutes etre avoir fait faire comme mais donc car ainsi aussi entre vers chez sans sous " +
    "the and for with from that this these those your our their you are was were will can into over under about than then " +
    "have has had not but all any per its via who what when where which while within without also more most other such " +
    "stage stages intern internship role poste equipe team job work travail experience annee year years mois month months " +
    "dans etc new nouveau nouvelle summer ete analyst analyste"
  ).split(" "),
);

/** Les mots porteurs d'un texte (minuscules, sans accents) ; « c++ », « c# » et « .net » restent entiers. */
export function keywords(text: string): Set<string> {
  const out = new Set<string>();
  for (const raw of foldText(text).match(/[a-z0-9][a-z0-9+#.]*/g) ?? []) {
    const word = raw.replace(/\.+$/, "");
    if (STOP.has(word) || /^\d+$/.test(word)) continue;
    if (word.length >= 3 || /[+#]/.test(word) || ["go", "r", "ml", "ai", "ia", "ui", "ux"].includes(word)) out.add(word);
  }
  return out;
}

export interface Offer {
  title: string;
  company: string;
  description: string;
}

export interface Ranked {
  lineId: string;
  score: number;
  /** Les mots que la ligne partage avec l'annonce (vide : histoire de base). */
  shared: string[];
  pinned: boolean;
}

const STORY_KINDS = new Set(["experience", "project", "education", "activity", "bullet"]);
export const MAX_RANKED = 8;

/** Les lignes à préparer pour cette offre : épinglées, puis les plus proches, puis les histoires de base. */
export function rankLines(lines: CvLine[], offer: Offer, choice: { pinned: string[]; hidden: string[] }, max = MAX_RANKED): Ranked[] {
  const wanted = keywords(`${offer.title} ${offer.description}`);
  const company = foldText(offer.company);
  const hidden = new Set(choice.hidden);
  const candidates = lines.filter((l) => STORY_KINDS.has(l.kind) && !hidden.has(l.id));
  const scored = candidates.map((l, index) => {
    const text = [l.text, ...lines.filter((c) => c.parentId === l.id).map((c) => c.text), l.sheet.notes].join(" ");
    const shared = [...keywords(text)].filter((w) => wanted.has(w));
    const atCompany = company.length >= 3 && foldText(l.text).includes(company) ? 5 : 0;
    // Une entrée se raconte mieux qu'une puce à mots égaux.
    const entry = l.kind === "bullet" ? 0 : 0.5;
    return { line: l, index, shared, score: shared.length + atCompany + (shared.length || atCompany ? entry : 0) };
  });
  const pinned = choice.pinned.map((id) => scored.find((s) => s.line.id === id)).filter((s): s is (typeof scored)[number] => Boolean(s));
  const rest = scored.filter((s) => !choice.pinned.includes(s.line.id));
  const close = rest.filter((s) => s.score > 0).sort((a, b) => b.score - a.score || a.index - b.index);
  const base = rest.filter((s) => s.score === 0 && (s.line.kind === "experience" || s.line.kind === "project"));
  return [...pinned.map((s) => ({ ...s, isPinned: true })), ...close.map((s) => ({ ...s, isPinned: false })), ...base.map((s) => ({ ...s, isPinned: false }))]
    .slice(0, Math.max(max, pinned.length))
    .map((s) => ({ lineId: s.line.id, score: s.score, shared: s.shared, pinned: s.isPinned }));
}

export interface BankQuestion {
  key: string;
  family: Family | "common";
  kind: QuestionKind;
  text: string;
  /** Ce que la question cherche à voir : un conseil, jamais une réponse toute faite. */
  hint: string;
}

export const QUESTION_BANK: BankQuestion[] = [
  { key: "common.parle-moi-de-toi", family: "common", kind: "behavioral", text: "Parle-moi de toi.", hint: "Deux minutes : où tu en es, ce que tu as construit, pourquoi ce poste." },
  { key: "common.pourquoi-entreprise", family: "common", kind: "behavioral", text: "Pourquoi cette entreprise ?", hint: "Ce que tu sais d'elle et ce qui te relie à elle, pas son slogan." },
  { key: "common.pourquoi-poste", family: "common", kind: "behavioral", text: "Pourquoi ce poste ?", hint: "Le lien entre ce que tu as déjà fait et ce que le poste demande." },
  { key: "common.fierte", family: "common", kind: "behavioral", text: "De quel projet es-tu le plus fier, et pourquoi ?", hint: "Une histoire complète : le problème, tes choix, le résultat." },
  { key: "common.echec", family: "common", kind: "behavioral", text: "Raconte un échec et ce que tu en as tiré.", hint: "Un vrai échec, ta part dedans, ce que tu fais différemment depuis." },
  { key: "common.desaccord", family: "common", kind: "behavioral", text: "Raconte un désaccord dans une équipe. Qu'as-tu fait ?", hint: "Les faits, ton geste, l'issue ; pas de procès de l'autre." },
  { key: "common.questions", family: "common", kind: "behavioral", text: "As-tu des questions pour nous ?", hint: "Deux questions sur l'équipe ou le travail réel, que l'annonce ne dit pas." },
  { key: "quant.geometrique", family: "quant", kind: "technical", text: "Combien de lancers d'un dé faut-il en moyenne pour obtenir un six ?", hint: "Loi géométrique : pose le raisonnement à voix haute avant le résultat." },
  { key: "quant.bayes", family: "quant", kind: "technical", text: "Un test très fiable détecte une maladie rare. Ton test est positif : quelle chance d'être malade ?", hint: "Bayes : demande la prévalence et les taux d'erreur avant de calculer." },
  { key: "quant.prix-deux-des", family: "quant", kind: "technical", text: "Donne-moi un prix acheteur et un prix vendeur sur la somme de deux dés.", hint: "Valeur attendue, largeur de la fourchette, et ce que tu changes après un échange." },
  { key: "quant.calcul-mental", family: "quant", kind: "technical", text: "Calcule de tête : 17 × 23.", hint: "Décompose à voix haute ; vitesse et justesse comptent toutes les deux." },
  { key: "quant.risque", family: "quant", kind: "technical", text: "Tu as une position que tu ne peux pas couvrir. Comment gères-tu le risque ?", hint: "Taille de position, limites, scénarios ; ce que tu acceptes de perdre." },
  { key: "quant.pourquoi-trading", family: "quant", kind: "behavioral", text: "Pourquoi le trading plutôt qu'un poste d'ingénieur ?", hint: "Ce qui te plaît dans la décision sous incertitude, avec un exemple vécu." },
  { key: "swe.complexite", family: "swe", kind: "technical", text: "Quelle est la complexité de ta solution, et peux-tu faire mieux ?", hint: "Temps et mémoire, le pire cas, puis l'idée qui gagne un facteur." },
  { key: "swe.bug", family: "swe", kind: "behavioral", text: "Raconte le bug le plus difficile que tu as corrigé.", hint: "Comment tu l'as isolé, la cause, et ce qui l'empêche de revenir." },
  { key: "swe.conception", family: "swe", kind: "technical", text: "Comment concevrais-tu un service qui raccourcit des adresses web ?", hint: "Besoins, données, lecture contre écriture, ce qui casse en premier à grande échelle." },
  { key: "swe.tests", family: "swe", kind: "technical", text: "Comment testes-tu ton code ?", hint: "Ce que tu testes, à quel niveau, et un exemple de test qui t'a sauvé." },
  { key: "swe.choix-techniques", family: "swe", kind: "behavioral", text: "Pourquoi ces technologies dans ton projet ?", hint: "Les options écartées et la raison du choix, pas la liste des outils." },
  { key: "data.surapprentissage", family: "data", kind: "technical", text: "Comment repères-tu le surapprentissage, et que fais-tu contre ?", hint: "Validation séparée, courbes d'apprentissage, régularisation, plus de données." },
  { key: "data.metrique", family: "data", kind: "technical", text: "Quelle métrique choisirais-tu pour un problème déséquilibré, et pourquoi ?", hint: "Pourquoi l'exactitude trompe ; précision, rappel, et le coût de chaque erreur." },
  { key: "data.donnees-manquantes", family: "data", kind: "technical", text: "Que fais-tu des données manquantes ?", hint: "D'abord comprendre pourquoi elles manquent, ensuite choisir." },
  { key: "data.test-ab", family: "data", kind: "technical", text: "Comment analyses-tu un test A/B ?", hint: "Hypothèse, taille d'échantillon, significativité, et ce qui peut biaiser." },
  { key: "data.pipeline", family: "data", kind: "behavioral", text: "Décris une chaîne de traitement de données que tu as construite.", hint: "D'où viennent les données, ce que tu as automatisé, comment tu l'as vérifiée." },
];

export interface InterviewQuestion {
  id: string;
  text: string;
  answer: string;
}

export interface Card {
  key: string;
  question: string;
  kind: QuestionKind;
  /** La réponse préparée par la personne (ou proposée, pour une question de ligne) ; null : rien encore. */
  prepared: string | null;
  /** La réponse vient-elle d'une proposition non reprise ? */
  proposed: boolean;
  /** Cette proposition avance un fait sans source vérifiée. */
  toConfirm: boolean;
  hint: string | null;
  lineId: string | null;
}


/** Le paquet de l'Entraînement, dans l'ordre d'un entretien. Une clé par carte. */
export function practiceDeck(input: {
  lines: CvLine[];
  proposals: Map<string, Proposal | null>;
  all: CvLine[];
  family: Family;
  answers: Record<string, string>;
  mine: InterviewQuestion[];
}): Card[] {
  const bank = (q: BankQuestion): Card => ({
    key: q.key,
    question: q.text,
    kind: q.kind,
    prepared: input.answers[q.key]?.trim() ? input.answers[q.key] : null,
    proposed: false,
    toConfirm: false,
    hint: q.hint,
    lineId: null,
  });
  const common = QUESTION_BANK.filter((q) => q.family === "common");
  const opening = common.slice(0, 1).map(bank);
  const stories: Card[] = [];
  const asked: Card[] = [];
  for (const line of input.lines) {
    const view = sheetView(line, input.proposals.get(line.id) ?? null, input.all);
    const parts = STORY_PARTS.map((p) => view.story[p]).filter((s) => s !== null);
    stories.push({
      key: `story:${line.id}`,
      question: `Raconte-moi : ${firstLine(line.text)}`,
      kind: "behavioral",
      prepared: parts.length ? parts.map((s) => `${STORY_LABEL[s.part]} : ${s.value}`).join("\n") : null,
      proposed: parts.some((s) => s.by === "model"),
      toConfirm: parts.some((s) => s.by === "model" && s.grounding.toConfirm),
      hint: null,
      lineId: line.id,
    });
    for (const q of view.questions) {
      asked.push({
        key: `line:${line.id}:${q.key}`,
        question: q.value.question,
        kind: q.value.kind,
        prepared: q.value.answer.trim() ? q.value.answer : null,
        proposed: q.by === "model",
        toConfirm: q.by === "model" && q.grounding.toConfirm,
        hint: null,
        lineId: line.id,
      });
    }
  }
  const family = QUESTION_BANK.filter((q) => q.family === input.family).map(bank);
  const mine = input.mine.map((q) => ({
    key: `mine:${q.id}`,
    question: q.text,
    kind: "behavioral" as const,
    prepared: q.answer.trim() ? q.answer : null,
    proposed: false,
    toConfirm: false,
    hint: null,
    lineId: null,
  }));
  const deck = [...opening, ...stories, ...asked, ...family, ...mine, ...common.slice(1).map(bank)];
  const keys = new Set<string>();
  return deck.filter((c) => (keys.has(c.key) ? false : (keys.add(c.key), true)));
}

// --- la Préparation enregistrée (table `cv_interview`, une par candidature) ---------------

export interface Attempt {
  key: string;
  answer: string;
  at: string;
}

export interface Prep {
  pinned: string[];
  hidden: string[];
  questions: InterviewQuestion[];
  practice: Attempt[];
}

export const EMPTY_PREP: Prep = { pinned: [], hidden: [], questions: [], practice: [] };
export const MAX_ATTEMPTS = 200;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");
const ids = (v: unknown, max: number): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && UUID.test(x)).slice(0, max) : []);

/** Une Préparation lue en base ou reçue du navigateur : bornée, le reste écarté. */
export function parsePrep(raw: unknown): Prep {
  if (!isObj(raw)) return EMPTY_PREP;
  return {
    pinned: ids(raw.pinned, 40),
    hidden: ids(raw.hidden, 300),
    questions: (Array.isArray(raw.questions) ? raw.questions : [])
      .filter(isObj)
      .map((q) => ({ id: text(q.id, 60), text: text(q.text, 400).trim(), answer: text(q.answer, 3000) }))
      .filter((q) => q.id && q.text)
      .slice(0, 60),
    practice: (Array.isArray(raw.practice) ? raw.practice : [])
      .filter(isObj)
      .map((a) => ({ key: text(a.key, 200), answer: text(a.answer, 3000), at: text(a.at, 40) }))
      .filter((a) => a.key && a.at)
      .slice(-MAX_ATTEMPTS),
  };
}

/** Un essai de l'Entraînement, gardé (les 200 derniers). */
export function addAttempt(prep: Prep, attempt: Attempt): Prep {
  return { ...prep, practice: [...prep.practice, attempt].slice(-MAX_ATTEMPTS) };
}

/** Épingler, écarter ou remettre une ligne dans la Préparation. */
export function toggleLine(prep: Prep, lineId: string, how: "pin" | "hide" | "reset"): Prep {
  const pinned = prep.pinned.filter((id) => id !== lineId);
  const hidden = prep.hidden.filter((id) => id !== lineId);
  if (how === "pin") pinned.push(lineId);
  if (how === "hide") hidden.push(lineId);
  return { ...prep, pinned: pinned.slice(-40), hidden: hidden.slice(-300) };
}
