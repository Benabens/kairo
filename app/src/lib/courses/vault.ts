/**
 * Synchro du vault — la lecture, pure, des notes « Carrière » d'un vault Obsidian (format de Ben,
 * décision du 24/11/2026) :
 *
 *   Sujets/<sujet>.md        frontmatter `type: sujet` ; « ## Ce que j'en comprends » = le cours ;
 *                            « ## Questions rencontrées en entretien » : une question par titre
 *                            `### N. Titre ^q-…`, sa citation en italique (« … »), puis les puces
 *                            **J'ai répondu** (ou **J'ai dit**), **Ce qui manquait**, **Ma version**.
 *   Entretiens/<date> — <entreprise>.md
 *                            frontmatter entreprise, date, tour, poste, duree_min ; les questions
 *                            citées par leur bloc (`[[RAG#^q-rag-02]]`).
 *   CV/<Nom> — prépa entretien.md
 *                            à la racine du vault (PAS sous Carrière) : un sujet de type PROJET
 *                            (« Kairo », « Biosynex ») ; son cours est tout le corps de la note
 *                            (ce qu'elle en dit en entretien), sans le frontmatter ni son H1.
 *
 * Rien n'est écrit ici : `plan.ts` compare avec Kairo, le script écrit. Jamais Kairo → vault.
 */
import { tagFromName } from "../questions/tags";

export interface VaultQuestion {
  /** L'identifiant de bloc, sans `^` (« q-rag-02 ») : ce qui relie la question à Kairo. */
  block: string;
  title: string;
  /** La question telle que posée (la citation « … » de la ligne en italique). */
  quote: string | null;
  answered: string | null;
  /** Ce qui manquait, un point par sous-puce. */
  missing: string[];
  myVersion: string | null;
}

export interface SubjectNote {
  /** Chemin dans le dossier Carrière (« Sujets/RAG.md »). */
  file: string;
  /** La clé de compétence du sujet (« rag », « fit-motivation »). */
  subject: string;
  /** Le titre de la note (son H1), sinon son nom de fichier. */
  label: string;
  /** « Ce que j'en comprends », en Markdown ; null tant que rien n'y est écrit. */
  course: string | null;
  questions: VaultQuestion[];
}

export interface ProjectNote {
  /** Chemin depuis la racine du vault (« CV/Kairo — prépa entretien.md »). */
  file: string;
  /** La clé de compétence du projet (« kairo »). */
  subject: string;
  /** Le nom du projet, tel qu'écrit dans le nom du fichier (« Kairo »). */
  label: string;
  /** Tout le corps, sans le frontmatter ni son titre H1 initial ; null si rien n'y reste. */
  course: string | null;
}

export interface InterviewNote {
  company: string;
  heldOn: string;
  title: string | null;
  role: string | null;
  durationMinutes: number | null;
  /** Les questions citées, dans l'ordre de la note. */
  blocks: { note: string; block: string }[];
}

const COURSE_HEADING = /^ce que j['’]en comprends$/i;
const QUESTIONS_HEADING = /^questions rencontr/i;
/** `### 2. Titre ^q-rag-02` (numéro facultatif). */
const QUESTION_HEADING = /^###\s+(?:\d+\.\s+)?(.+?)\s+\^(q-[A-Za-z0-9-]+)\s*$/;
/** La consigne laissée par le modèle de note, pas un texte de la personne. */
const TEMPLATE_PROMPT = /^\*À écrire moi-même\b.*\*$/;
const EMPTY_BULLET = /^\s*([-*+]|\d+\.)\s*(\[ \])?\s*$/;

function splitFrontmatter(md: string): { meta: Record<string, string>; body: string } {
  const text = md.replace(/\r\n?/g, "\n");
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  if (!m) return { meta: {}, body: text };
  const meta: Record<string, string> = {};
  for (const line of m[1].split("\n")) {
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (kv) meta[kv[1]] = kv[2].trim().replace(/^["'](.*)["']$/, "$1");
  }
  return { meta, body: text.slice(m[0].length) };
}

/** Les sections `## …` du corps : titre → lignes. */
function sections(body: string): { heading: string; lines: string[] }[] {
  const out: { heading: string; lines: string[] }[] = [];
  let cur: { heading: string; lines: string[] } | null = null;
  for (const line of body.split("\n")) {
    const h = /^##\s+(.+?)\s*$/.exec(line);
    if (h && !line.startsWith("###")) {
      cur = { heading: h[1], lines: [] };
      out.push(cur);
    } else if (cur) cur.lines.push(line);
  }
  return out;
}

const unbold = (s: string) => s.replace(/\*\*(.+?)\*\*/g, "$1").trim();

function cleanCourse(lines: string[]): string | null {
  const kept = lines.filter((l) => !TEMPLATE_PROMPT.test(l.trim()) && !EMPTY_BULLET.test(l));
  const text = kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return text || null;
}

function parseQuestion(block: string, title: string, lines: string[]): VaultQuestion {
  let quote: string | null = null;
  const fields: Record<string, { head: string; rest: string[] }> = {};
  let field: { head: string; rest: string[] } | null = null;
  for (const line of lines) {
    if (!line.trim()) continue;
    const top = /^[-*]\s+\*\*(.+?)\*\*\s*:?\s*(.*)$/.exec(line);
    if (top) {
      field = { head: top[2].trim(), rest: [] };
      fields[top[1].trim().toLowerCase()] = field;
    } else if (field) {
      field.rest.push(line);
    } else if (quote === null && line.startsWith("*")) {
      const q = /«\s*([\s\S]+?)\s*»/.exec(line);
      if (q) quote = q[1];
    }
  }
  const answeredField = fields["j'ai répondu"] ?? fields["j’ai répondu"] ?? fields["j'ai dit"] ?? fields["j’ai dit"];
  const answered = answeredField ? [answeredField.head, ...answeredField.rest.map((l) => l.trim())].filter(Boolean).join("\n") || null : null;
  const missingField = fields["ce qui manquait"];
  const missing: string[] = [];
  if (missingField) {
    if (missingField.head) missing.push(unbold(missingField.head));
    for (const l of missingField.rest) {
      const sub = /^\s+[-*]\s+(.*)$/.exec(l);
      if (sub) missing.push(unbold(sub[1]));
      else if (missing.length) missing[missing.length - 1] += ` ${unbold(l)}`;
      else missing.push(unbold(l));
    }
  }
  const mine = fields["ma version"];
  const myVersion = mine ? [mine.head, ...mine.rest.map((l) => l.trim())].filter(Boolean).join("\n") || null : null;
  return { block, title, quote, answered, missing: missing.filter(Boolean), myVersion };
}

/** Une note `Sujets/<sujet>.md`. Le sujet vient du NOM du fichier (c'est lui que citent les liens `[[RAG#^…]]`). */
export function parseSubjectNote(file: string, md: string): SubjectNote {
  const { body } = splitFrontmatter(md);
  const name = (file.split("/").pop() ?? file).replace(/\.md$/i, "");
  const subject = tagFromName(name)?.key ?? "";
  const h1 = /^#\s+(.+?)\s*$/m.exec(body);
  let course: string | null = null;
  const questions: VaultQuestion[] = [];
  for (const s of sections(body)) {
    if (COURSE_HEADING.test(s.heading)) course = cleanCourse(s.lines);
    else if (QUESTIONS_HEADING.test(s.heading)) {
      let cur: { block: string; title: string; lines: string[] } | null = null;
      const flush = () => cur && questions.push(parseQuestion(cur.block, cur.title, cur.lines));
      for (const line of s.lines) {
        const q = QUESTION_HEADING.exec(line);
        if (q) {
          flush();
          cur = { block: q[2], title: q[1], lines: [] };
        } else if (cur) cur.lines.push(line);
      }
      flush();
    }
  }
  return { file, subject, label: (h1?.[1] ?? name).slice(0, 120), course, questions };
}

/** « <Nom> — prépa entretien » en fin de nom de fichier (tiret ou tiret cadratin, « prépa » ou « prepa »). */
const PROJECT_SUFFIX = /\s*[—-]\s*pr[ée]pa entretien\s*$/i;

/** Une fiche `CV/<Nom> — prépa entretien.md` : un sujet de type projet. Le cours est tout le corps. */
export function parseProjectNote(file: string, md: string): ProjectNote {
  const { body } = splitFrontmatter(md);
  const stem = (file.split("/").pop() ?? file).replace(/\.md$/i, "");
  const name = stem.replace(PROJECT_SUFFIX, "").trim() || stem;
  const subject = tagFromName(name)?.key ?? "";
  const withoutHeading = body.replace(/^\s*#\s+.+?\s*\n/, "");
  const course = withoutHeading.trim() || null;
  return { file, subject, label: name, course };
}

/** Une note `Entretiens/…` ; null si elle ne dit pas l'entreprise et la date. */
export function parseInterviewNote(file: string, md: string): InterviewNote | null {
  void file;
  const { meta, body } = splitFrontmatter(md);
  const company = meta.entreprise?.trim();
  const heldOn = /^\d{4}-\d{2}-\d{2}$/.test(meta.date ?? "") ? meta.date : null;
  if (!company || !heldOn) return null;
  const blocks: { note: string; block: string }[] = [];
  for (const m of body.matchAll(/\[\[([^\]#|]+)#\^(q-[A-Za-z0-9-]+)(?:\|[^\]]*)?\]\]/g)) {
    if (!blocks.some((b) => b.block === m[2])) blocks.push({ note: m[1].trim(), block: m[2] });
  }
  const minutes = Number.parseInt(meta.duree_min ?? "", 10);
  return {
    company,
    heldOn,
    title: meta.tour || null,
    role: meta.poste || null,
    durationMinutes: Number.isFinite(minutes) && minutes > 0 ? minutes : null,
    blocks,
  };
}

/** Le lien qui ouvre la note dans Obsidian (plugin Advanced URI), au bloc près quand il est donné. */
export function obsidianUrl(vault: string, path: string, block?: string): string {
  const base = `obsidian://adv-uri?vault=${encodeURIComponent(vault)}&filepath=${encodeURIComponent(path)}`;
  return block ? `${base}&block=${encodeURIComponent(block)}` : base;
}

/** Le bloc qu'un lien de cours désigne (`…&block=q-rag-02`), sinon null. */
export function blockOfUrl(url: string | null | undefined): string | null {
  const m = /[?&]block=([A-Za-z0-9-]+)(?:&|$)/.exec(url ?? "");
  return m ? m[1] : null;
}
