/**
 * Synchro du vault — le plan, pur : ce que les notes « Carrière » (lues par `vault.ts`) changent
 * dans un compte Kairo. Le script (`scripts/sync-carriere.mts`) l'écrit sous la session du compte.
 *
 * Règles (docs/plans/carriere-cours.md) :
 * - une question du vault = un identifiant de bloc `^q-…` ; elle est retrouvée dans Kairo par son
 *   lien de cours (`…&block=q-…`), sinon sa clé d'import `vault:q-…`, sinon la ligne-marqueur
 *   « Cours : Obsidian › … ^q-… » d'« À retravailler » (les questions rangées avant la synchro) ;
 * - une question déjà là garde son contenu (Kairo peut être plus riche) : seuls son lien de cours
 *   et le retrait du marqueur sont écrits ;
 * - une question nouvelle va dans l'entretien de la note `Entretiens/` qui la cite (créé s'il
 *   manque) ; si aucune ne la cite, elle est signalée, jamais rangée au hasard ;
 * - un cours n'est écrit que s'il manque (vide si la note n'en a pas encore, pour son titre), ou
 *   s'il a encore le texte de la dernière synchro ;
 *   retouché dans Kairo depuis, il est gardé (conflit) sauf `replace` ; jamais rien n'est supprimé.
 */
import { blockOfUrl, obsidianUrl, type InterviewNote, type SubjectNote, type VaultQuestion } from "./vault";

export interface KairoState {
  interviews: { id: string; company: string; heldOn: string }[];
  exercises: {
    id: string;
    interviewId: string;
    position: number;
    importKey: string | null;
    toPractice: string[];
    courseSubject: string | null;
    courseUrl: string | null;
  }[];
  courses: { subject: string; body: string; syncedHash: string | null }[];
}

export interface SyncOptions {
  /** Le nom du vault pour Obsidian (« Brain »). */
  vault: string;
  /** Le dossier des notes dans le vault (« Carrière »). */
  root: string;
  hash: (text: string) => string;
  /** Écraser un cours retouché dans Kairo. */
  replace?: boolean;
}

export type CoursePlan =
  | { kind: "create" | "update"; subject: string; label: string; body: string; sourceUrl: string; hash: string }
  | { kind: "same" | "empty" | "conflict"; subject: string; label: string };

export interface NewInterview {
  key: string;
  company: string;
  heldOn: string;
  title: string | null;
  role: string | null;
  durationMinutes: number | null;
}

export interface LinkPlan {
  exerciseId: string;
  block: string;
  courseSubject: string;
  courseUrl: string;
  toPractice: string[];
}

export interface CreatePlan {
  block: string;
  interview: { id: string } | { key: string };
  position: number;
  title: string;
  statement: string | null;
  toPractice: string[];
  answer: string | null;
  courseSubject: string;
  courseUrl: string;
  importKey: string;
}

export interface SyncPlan {
  courses: CoursePlan[];
  interviews: NewInterview[];
  link: LinkPlan[];
  create: CreatePlan[];
  /** Blocs déjà à jour. */
  unchanged: string[];
  warnings: string[];
}

const MARKER = /^Cours\s*:\s*Obsidian\s*›.*\^(q-[A-Za-z0-9-]+)\s*$/;
const sameCompany = (a: string, b: string) => a.trim().replace(/\s+/g, " ").toLowerCase() === b.trim().replace(/\s+/g, " ").toLowerCase();
const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function planSync(notes: { subjects: SubjectNote[]; interviews: InterviewNote[] }, kairo: KairoState, opts: SyncOptions): SyncPlan {
  const plan: SyncPlan = { courses: [], interviews: [], link: [], create: [], unchanged: [], warnings: [] };
  const path = (file: string) => `${opts.root}/${file}`;

  // 1. Les cours.
  for (const note of notes.subjects) {
    const base = { subject: note.subject, label: note.label };
    if (!note.subject) {
      plan.warnings.push(`${note.file} : nom de fichier sans lettre ni chiffre, sujet ignoré`);
      continue;
    }
    if (note.course === null) {
      // Pas encore de cours dans Kairo : une ligne vide, pour que « Mon cours » nomme le sujet comme
      // la note (« RAG… », pas « rag »). Déjà là : rien n'est touché.
      if (kairo.courses.some((c) => c.subject === note.subject)) plan.courses.push({ kind: "empty", ...base });
      else plan.courses.push({ kind: "create", ...base, body: "", sourceUrl: obsidianUrl(opts.vault, path(note.file)), hash: opts.hash("") });
      continue;
    }
    const h = opts.hash(note.course);
    const write = { ...base, body: note.course, sourceUrl: obsidianUrl(opts.vault, path(note.file)), hash: h };
    const cur = kairo.courses.find((c) => c.subject === note.subject);
    if (!cur) plan.courses.push({ kind: "create", ...write });
    else if (cur.body === note.course && cur.syncedHash === h) plan.courses.push({ kind: "same", ...base });
    else if (cur.body === note.course || opts.replace || (cur.syncedHash !== null && cur.syncedHash === opts.hash(cur.body)))
      plan.courses.push({ kind: "update", ...write });
    else {
      plan.courses.push({ kind: "conflict", ...base });
      plan.warnings.push(`cours « ${note.label} » retouché dans Kairo depuis la dernière synchro : gardé tel quel (--remplacer pour écraser)`);
    }
  }

  // 2. Les questions : un bloc = une seule note de sujet.
  const owners = new Map<string, { note: SubjectNote; q: VaultQuestion }[]>();
  for (const note of notes.subjects) {
    if (!note.subject) continue;
    for (const q of note.questions) owners.set(q.block, [...(owners.get(q.block) ?? []), { note, q }]);
  }
  const nextPosition = new Map<string, number>();
  const posIn = (interviewId: string) => {
    const n = nextPosition.get(interviewId) ?? Math.max(-1, ...kairo.exercises.filter((e) => e.interviewId === interviewId).map((e) => e.position)) + 1;
    nextPosition.set(interviewId, n + 1);
    return n;
  };

  for (const [block, found] of owners) {
    if (found.length > 1) {
      plan.warnings.push(`${block} : le même bloc est dans deux notes (${found.map((f) => f.note.file).join(", ")}) : rien n'est écrit pour lui`);
      continue;
    }
    const { note, q } = found[0];
    const courseUrl = obsidianUrl(opts.vault, path(note.file), block);
    const matches = [
      kairo.exercises.filter((e) => blockOfUrl(e.courseUrl) === block),
      kairo.exercises.filter((e) => e.importKey === `vault:${block}`),
      kairo.exercises.filter((e) => e.toPractice.some((l) => MARKER.exec(l.trim())?.[1] === block)),
    ].find((m) => m.length > 0) ?? [];
    if (matches.length > 1) {
      plan.warnings.push(`${block} : ${matches.length} questions de Kairo y correspondent : rien n'est écrit (à démêler à la main)`);
      continue;
    }
    if (matches.length === 1) {
      const e = matches[0];
      const toPractice = e.toPractice.filter((l) => !MARKER.test(l.trim()));
      if (e.courseSubject === note.subject && e.courseUrl === courseUrl && toPractice.length === e.toPractice.length) plan.unchanged.push(block);
      else plan.link.push({ exerciseId: e.id, block, courseSubject: note.subject, courseUrl, toPractice });
      continue;
    }
    // Nouvelle : dans l'entretien de la note qui la cite.
    const ivNote = notes.interviews.find((iv) => iv.blocks.some((b) => b.block === block));
    if (!ivNote) {
      plan.warnings.push(`${block} (« ${clip(q.title, 60)} ») : aucune note d'entretien ne la cite, elle n'est pas créée`);
      continue;
    }
    const existing = kairo.interviews.find((iv) => iv.heldOn === ivNote.heldOn && sameCompany(iv.company, ivNote.company));
    let interview: CreatePlan["interview"];
    let position: number;
    if (existing) {
      interview = { id: existing.id };
      position = posIn(existing.id);
    } else {
      const key = `vault:${ivNote.heldOn}-${slug(ivNote.company)}`;
      if (!plan.interviews.some((i) => i.key === key)) {
        plan.interviews.push({
          key,
          company: ivNote.company,
          heldOn: ivNote.heldOn,
          title: ivNote.title,
          role: ivNote.role,
          durationMinutes: ivNote.durationMinutes,
        });
      }
      interview = { key };
      position = posIn(key);
    }
    plan.create.push({
      block,
      interview,
      position,
      title: clip(q.title, 200),
      statement: q.quote,
      toPractice: q.missing.slice(0, 60),
      answer: q.answered,
      courseSubject: note.subject,
      courseUrl,
      importKey: `vault:${block}`,
    });
  }
  return plan;
}

export type InterviewKind = "online_test" | "phone_screen" | "technical" | "behavioral" | "case_study" | "final_round" | "other";

/** Le type d'un entretien créé par la synchro, lu dans le tour de sa note (« 1 — vibe check »). */
export function interviewKind(round: string | null): InterviewKind {
  const t = (round ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  if (/\b(test|oa|hackerrank|codility|online)\b/.test(t)) return "online_test";
  if (/\b(final|onsite|superday)\b/.test(t)) return "final_round";
  if (/\b(cas|case)\b/.test(t)) return "case_study";
  if (/\b(fit|comportement\w*|behaviou?ral|motivation)\b/.test(t)) return "behavioral";
  if (/\b(technique|technical|tech)\b/.test(t)) return "technical";
  if (/\b(vibe|phone|screen|telephon\w*|appel|rh|hr|recruteu\w*|recruiter)\b/.test(t)) return "phone_screen";
  return "other";
}
