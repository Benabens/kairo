/**
 * Synchro du vault — le plan, pur : ce que les notes « Carrière » et les fiches projet du CV (lues
 * par `vault.ts`) changent dans un compte Kairo. Le script (`scripts/sync-carriere.mts`) l'écrit
 * sous la session du compte.
 *
 * Règles (docs/plans/carriere-cours.md, docs/plans/competences.md) :
 * - une question du vault = un identifiant de bloc `^q-…` ; elle est retrouvée dans Kairo par son
 *   lien de cours (`…&block=q-…`), sinon sa clé d'import `vault:q-…`, sinon la ligne-marqueur
 *   « Cours : Obsidian › … ^q-… » d'« À retravailler » (les questions rangées avant la synchro) ;
 * - une question déjà là garde son contenu (Kairo peut être plus riche) : seuls son lien de cours
 *   et le retrait du marqueur sont écrits ;
 * - une question nouvelle va dans l'entretien de la note `Entretiens/` qui la cite (créé s'il
 *   manque) ; si aucune ne la cite, elle est signalée, jamais rangée au hasard ;
 * - chaque question reliée ou créée porte la compétence du sujet de sa note (`interview_tag`,
 *   mode « added ») : rien si déjà posée, rien (mais compté) si la personne l'a retirée (mode
 *   « removed ») — jamais réécrite dans ce cas ; le libellé est celui du vocabulaire (`tags.ts`,
 *   null) sinon le titre de la note, tronqué à 40 ;
 * - un cours n'est écrit que s'il manque (vide si la note n'en a pas encore, pour son titre), ou
 *   s'il a encore le texte de la dernière synchro ;
 *   retouché dans Kairo depuis, il est gardé (conflit) sauf `replace` ; jamais rien n'est supprimé ;
 * - les fiches projet du CV (`CV/<Nom> — prépa entretien.md`) suivent la même règle de cours,
 *   marquées `subjectKind: "project"` (le script écrit `kind: 'project'` seulement à leur création).
 */
import { TAGS } from "../questions/tags";
import { blockOfUrl, obsidianUrl, type InterviewNote, type ProjectNote, type SubjectNote, type VaultQuestion } from "./vault";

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
  /** Les compétences déjà posées ou retirées par la personne sur ses questions (`interview_tag`). */
  tags: { exerciseId: string; tag: string; mode: "added" | "removed" }[];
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
  | { kind: "create" | "update"; subject: string; label: string; body: string; sourceUrl: string; hash: string; subjectKind?: "project" }
  | { kind: "same" | "empty" | "conflict"; subject: string; label: string; subjectKind?: "project" };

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
  /** L'étiquette à poser avec la compétence (`interview_tag.label`) : null pour une clé du vocabulaire. */
  tagLabel: string | null;
}

export interface TagPlan {
  exerciseId: string;
  tag: string;
  label: string | null;
}

export interface SyncPlan {
  courses: CoursePlan[];
  interviews: NewInterview[];
  link: LinkPlan[];
  create: CreatePlan[];
  /** Les compétences à ajouter (mode « added ») sur des questions déjà dans Kairo. */
  tags: TagPlan[];
  /** Compétences que la personne a retirées (mode « removed ») : respectées, jamais réécrites. */
  tagsRespected: number;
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

/** Les clés du vocabulaire de compétences (`tags.ts`) : leur libellé vient du code, jamais de la note. */
const VOCAB_KEYS = new Set(TAGS.map((t) => t.key));

/** Le libellé à poser avec une compétence : null pour une clé du vocabulaire, sinon le titre tronqué à 40. */
function tagLabelFor(subject: string, noteLabel: string): string | null {
  return VOCAB_KEYS.has(subject) ? null : clip(noteLabel, 40);
}

/** Le plan de cours d'un sujet (compétence ou projet), et son avertissement de conflit s'il y en a un. */
function planCourse(
  subject: string,
  label: string,
  course: string | null,
  sourceUrl: string,
  kairoCourses: KairoState["courses"],
  opts: SyncOptions,
  isProject: boolean,
): { course: CoursePlan; warning: string | null } {
  const base = { subject, label };
  const mark = isProject ? ({ subjectKind: "project" as const }) : {};
  if (course === null) {
    // Pas encore de cours dans Kairo : une ligne vide, pour que « Mon cours » nomme le sujet comme
    // la note (« RAG… », pas « rag »). Déjà là : rien n'est touché.
    if (kairoCourses.some((c) => c.subject === subject)) return { course: { kind: "empty", ...base, ...mark }, warning: null };
    return { course: { kind: "create", ...base, body: "", sourceUrl, hash: opts.hash(""), ...mark }, warning: null };
  }
  const h = opts.hash(course);
  const write = { ...base, body: course, sourceUrl, hash: h, ...mark };
  const cur = kairoCourses.find((c) => c.subject === subject);
  if (!cur) return { course: { kind: "create", ...write }, warning: null };
  if (cur.body === course && cur.syncedHash === h) return { course: { kind: "same", ...base, ...mark }, warning: null };
  if (cur.body === course || opts.replace || (cur.syncedHash !== null && cur.syncedHash === opts.hash(cur.body)))
    return { course: { kind: "update", ...write }, warning: null };
  return {
    course: { kind: "conflict", ...base, ...mark },
    warning: `cours « ${label} » retouché dans Kairo depuis la dernière synchro : gardé tel quel (--remplacer pour écraser)`,
  };
}

export function planSync(
  notes: { subjects: SubjectNote[]; interviews: InterviewNote[]; projects?: ProjectNote[] },
  kairo: KairoState,
  opts: SyncOptions,
): SyncPlan {
  const plan: SyncPlan = { courses: [], interviews: [], link: [], create: [], tags: [], tagsRespected: 0, unchanged: [], warnings: [] };
  const path = (file: string) => `${opts.root}/${file}`;

  // 1. Les cours : les sujets de compétence du dossier Carrière, puis les fiches projet du CV.
  for (const note of notes.subjects) {
    if (!note.subject) {
      plan.warnings.push(`${note.file} : nom de fichier sans lettre ni chiffre, sujet ignoré`);
      continue;
    }
    const { course, warning } = planCourse(note.subject, note.label, note.course, obsidianUrl(opts.vault, path(note.file)), kairo.courses, opts, false);
    plan.courses.push(course);
    if (warning) plan.warnings.push(warning);
  }
  for (const note of notes.projects ?? []) {
    if (!note.subject) {
      plan.warnings.push(`${note.file} : nom de fichier sans lettre ni chiffre, sujet ignoré`);
      continue;
    }
    const { course, warning } = planCourse(note.subject, note.label, note.course, obsidianUrl(opts.vault, note.file), kairo.courses, opts, true);
    plan.courses.push(course);
    if (warning) plan.warnings.push(warning);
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
      // La compétence du sujet, posée sur la question qu'elle touche déjà (reliée ou inchangée).
      const tagRows = kairo.tags.filter((t) => t.exerciseId === e.id && t.tag === note.subject);
      if (tagRows.some((t) => t.mode === "added")) {
        // déjà posée : rien.
      } else if (tagRows.some((t) => t.mode === "removed")) {
        plan.tagsRespected += 1;
      } else {
        plan.tags.push({ exerciseId: e.id, tag: note.subject, label: tagLabelFor(note.subject, note.label) });
      }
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
      // Question nouvelle : sa compétence est posée aussi, sans rien à vérifier (elle n'existait pas).
      tagLabel: tagLabelFor(note.subject, note.label),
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
