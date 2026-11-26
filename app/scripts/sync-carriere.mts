/**
 * Synchro du vault « Carrière » → UN compte Kairo, à la demande (pas de veille : Cowork la lance
 * après avoir rangé un entretien). Sens unique : Kairo n'écrit jamais dans le vault.
 *
 *   cd app
 *   npx tsx scripts/sync-carriere.mts --compte <e-mail> [--essai] [--remplacer] [--vault <dossier>] [--env-file .env.local]
 *
 * Lit `Carrière/Sujets/*.md` (un sujet = un cours + ses questions `^q-…`), `Carrière/Entretiens/*.md`
 * (quel entretien cite quelle question) et `CV/<Nom> — prépa entretien.md` (racine du vault, un
 * sujet de type PROJET), puis, selon le plan pur `lib/courses/sync-plan.ts` :
 *   - relie les questions déjà dans Kairo à leur note (lien `obsidian://adv-uri…&block=q-…`,
 *     marqueur « Cours : Obsidian › … » retiré d'« À retravailler »), crée les nouvelles dans
 *     l'entretien qui les cite ;
 *   - pose la compétence du sujet sur chaque question reliée ou créée (`interview_tag`, mode
 *     « added »），sauf si la personne l'a déjà retirée (mode « removed », respecté, jamais réécrit) ;
 *   - pousse le cours de chaque sujet (« Ce que j'en comprends », ou tout le corps pour une fiche
 *     projet du CV) — sans jamais écraser un cours retouché dans Kairo depuis la dernière synchro
 *     (`--remplacer` pour l'écraser) ; un cours de projet est créé avec `kind: 'project'` (227 ;
 *     si la colonne n'existe pas encore en prod, retente sans elle et le signale).
 * Rejouable : ce qui est à jour n'est pas réécrit, rien n'est jamais supprimé.
 *
 * Confidentialité : comme `import-interviews.mts`, la clé service-role ne sert qu'à OUVRIR UNE
 * SESSION du compte nommé ; toutes les lectures et écritures passent par cette session (RLS), puis
 * elle est fermée. La sortie ne montre que des compteurs, les blocs `^q-…` et les sujets — jamais
 * le texte d'un cours ni d'une réponse. `--essai` lit tout et n'écrit rien.
 *
 * Variables : NEXT_PUBLIC_SUPABASE_URL (ou SUPABASE_URL), NEXT_PUBLIC_SUPABASE_ANON_KEY (ou
 * SUPABASE_ANON_KEY), SUPABASE_SERVICE_ROLE_KEY.
 */
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { interviewKind, planSync, type KairoState, type SyncPlan } from "../src/lib/courses/sync-plan.ts";
import { parseInterviewNote, parseProjectNote, parseSubjectNote, type InterviewNote, type ProjectNote, type SubjectNote } from "../src/lib/courses/vault.ts";

const VAULT_NAME = "Brain";
const ROOT = "Carrière";
const DEFAULT_VAULT = join(homedir(), "Library/Mobile Documents/iCloud~md~obsidian/Documents", VAULT_NAME);

function arg(name: string): string | null {
  const at = process.argv.indexOf(name);
  return at >= 0 && process.argv[at + 1] && !process.argv[at + 1].startsWith("--") ? process.argv[at + 1] : null;
}
const flag = (name: string) => process.argv.includes(name);
function stop(message: string): never {
  console.error(`✗ ${message}`);
  process.exit(1);
}

const envFile = arg("--env-file");
if (envFile) process.loadEnvFile(envFile);
const email = arg("--compte")?.trim().toLowerCase() ?? null;
if (!email) stop("Usage : --compte <e-mail> [--essai] [--remplacer] [--vault <dossier>] [--env-file .env.local]");
const vaultDir = resolve(arg("--vault") ?? DEFAULT_VAULT);
const dry = flag("--essai");
const hash = (s: string) => createHash("sha256").update(s).digest("hex");

// 1. Le vault : les .md de Carrière/Sujets, Carrière/Entretiens, et les fiches projet du CV (racine).
async function notesIn(sub: string): Promise<{ file: string; md: string }[]> {
  const dir = join(vaultDir, ROOT, sub);
  let names: string[];
  try {
    names = (await readdir(dir)).filter((n) => n.endsWith(".md")).sort();
  } catch {
    stop(`Dossier introuvable : ${dir}`);
  }
  return Promise.all(names.map(async (n) => ({ file: `${sub}/${n}`, md: await readFile(join(dir, n), "utf8") })));
}
const PROJECT_FILE = /\s*[—-]\s*pr[ée]pa entretien\.md$/i;
/** `CV/<Nom> — prépa entretien.md`, à la racine du vault (PAS sous Carrière) ; dossier absent : aucun. */
async function projectNotesIn(): Promise<{ file: string; md: string }[]> {
  const dir = join(vaultDir, "CV");
  let names: string[] = [];
  try {
    names = (await readdir(dir)).filter((n) => PROJECT_FILE.test(n)).sort();
  } catch {
    return [];
  }
  return Promise.all(names.map(async (n) => ({ file: `CV/${n}`, md: await readFile(join(dir, n), "utf8") })));
}
const subjects: SubjectNote[] = (await notesIn("Sujets")).map((n) => parseSubjectNote(n.file, n.md));
const interviews: InterviewNote[] = (await notesIn("Entretiens"))
  .map((n) => parseInterviewNote(n.file, n.md))
  .filter((n): n is InterviewNote => n !== null);
const projects: ProjectNote[] = (await projectNotesIn()).map((n) => parseProjectNote(n.file, n.md));
console.log(
  `Vault : ${subjects.length} sujets, ${subjects.reduce((n, s) => n + s.questions.length, 0)} questions, ${interviews.length} entretiens, ${projects.length} fiches projet (CV)`,
);

// 2. Une session du compte (jamais en créer un), comme import-interviews.mts et review-account.mts.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !anonKey || !serviceKey) stop("Variables manquantes : NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY (--env-file .env.local).");
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, serviceKey, options);
let found = false;
for (let page = 1; page <= 50 && !found; page++) {
  const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
  if (error) stop(`Comptes illisibles : ${error.message}`);
  found = data.users.some((u) => u.email?.toLowerCase() === email);
  if (data.users.length < 200) break;
}
if (!found) stop(`Aucun compte Kairo pour ${email}.`);
const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email });
const tokenHash = link?.properties?.hashed_token;
if (linkError || !tokenHash) stop(`Session refusée pour ${email} : ${linkError?.message ?? "réponse vide"}`);
const sb = createClient(url, anonKey, options);
const { data: verified, error: verifyError } = await sb.auth.verifyOtp({ type: "magiclink", token_hash: tokenHash });
if (verifyError || !verified?.session) stop(`Session refusée pour ${email} : ${verifyError?.message ?? "session absente"}`);

type Row = Record<string, unknown>;
async function readAll(table: string, cols: string): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; from < 20_000; from += 1000) {
    const { data, error } = await sb.from(table).select(cols).order("id").range(from, from + 999);
    if (error) {
      if (error.code === "42703" || error.code === "PGRST205" || error.code === "42P01")
        throw new Error("La migration 224 (cours) n'est pas encore en base : rien n'a été écrit.");
      throw new Error(`${table} illisible : ${error.message}`);
    }
    rows.push(...((data ?? []) as unknown as Row[]));
    if ((data ?? []).length < 1000) break;
  }
  return rows;
}

async function readState(): Promise<KairoState> {
  const [iv, ex, co, tg] = await Promise.all([
    readAll("interview", "id,company,held_on"),
    readAll("interview_exercise", "id,interview_id,position,import_key,to_practice,course_subject,course_url"),
    readAll("subject_course", "id,subject,body,synced_hash"),
    readAll("interview_tag", "exercise_id,tag,mode"),
  ]);
  const s = (v: unknown) => (typeof v === "string" && v ? v : null);
  return {
    interviews: iv.map((r) => ({ id: String(r.id), company: String(r.company), heldOn: String(r.held_on).slice(0, 10) })),
    exercises: ex.map((r) => ({
      id: String(r.id),
      interviewId: String(r.interview_id),
      position: Number(r.position ?? 0),
      importKey: s(r.import_key),
      toPractice: Array.isArray(r.to_practice) ? r.to_practice.map(String) : [],
      courseSubject: s(r.course_subject),
      courseUrl: s(r.course_url),
    })),
    courses: co.map((r) => ({ subject: String(r.subject), body: String(r.body ?? ""), syncedHash: s(r.synced_hash) })),
    tags: tg.map((r) => ({ exerciseId: String(r.exercise_id), tag: String(r.tag), mode: r.mode === "removed" ? ("removed" as const) : ("added" as const) })),
  };
}

function report(plan: SyncPlan) {
  const isProject = (c: SyncPlan["courses"][number]) => c.subjectKind === "project";
  const n = (k: string) => plan.courses.filter((c) => c.kind === k && !isProject(c)).length;
  const np = (k: string) => plan.courses.filter((c) => c.kind === k && isProject(c)).length;
  console.log(
    `Cours : ${n("create")} à créer, ${n("update")} à mettre à jour, ${n("same")} à jour, ${n("empty")} vides dans le vault, ${n("conflict")} gardés (retouchés dans Kairo)`,
  );
  console.log(
    `Projets (CV) : ${np("create")} à créer, ${np("update")} à mettre à jour, ${np("same")} à jour, ${np("conflict")} gardés (retouchés dans Kairo)`,
  );
  console.log(`Questions : ${plan.link.length} à relier, ${plan.create.length} à créer, ${plan.unchanged.length} déjà à jour · entretiens à créer : ${plan.interviews.length}`);
  console.log(`Compétences : ${plan.tags.length + plan.create.length} à poser, ${plan.tagsRespected} retirées par toi respectées (jamais réécrites)`);
  for (const l of plan.link) console.log(`  ↔ ${l.block}`);
  for (const c of plan.create) console.log(`  + ${c.block}`);
  for (const w of plan.warnings) console.log(`  ! ${w}`);
}

async function write(plan: SyncPlan): Promise<void> {
  const fail = (what: string, e: { message: string } | null) => {
    if (e) throw new Error(`${what} : ${e.message}`);
  };
  // Entretiens nouveaux (clé d'import : rejouable).
  const ids = new Map<string, string>();
  for (const iv of plan.interviews) {
    const { data, error } = await sb
      .from("interview")
      .upsert(
        {
          company: iv.company,
          held_on: iv.heldOn,
          title: iv.title?.slice(0, 200) ?? null,
          role: iv.role?.slice(0, 200) ?? null,
          duration_minutes: iv.durationMinutes,
          kind: interviewKind(iv.title),
          import_key: iv.key,
        },
        { onConflict: "user_id,import_key", ignoreDuplicates: false },
      )
      .select("id")
      .single();
    fail(`Entretien ${iv.company} du ${iv.heldOn}`, error);
    ids.set(iv.key, String((data as Row).id));
  }
  // Questions nouvelles, avec ce que la personne a dit en entretien.
  for (const c of plan.create) {
    const interviewId = "id" in c.interview ? c.interview.id : ids.get(c.interview.key);
    if (!interviewId) throw new Error(`${c.block} : entretien introuvable`);
    const { data, error } = await sb
      .from("interview_exercise")
      .insert({
        interview_id: interviewId,
        position: Math.min(c.position, 999),
        title: c.title,
        format: "question orale",
        statement: c.statement,
        to_practice: c.toPractice,
        course_subject: c.courseSubject,
        course_url: c.courseUrl,
        import_key: c.importKey,
      })
      .select("id")
      .single();
    fail(`Question ${c.block}`, error);
    const exerciseId = String((data as Row).id);
    if (c.answer?.trim()) {
      const { error: aErr } = await sb.from("interview_answer").insert({
        exercise_id: exerciseId,
        label: "En entretien",
        language: "text",
        code: c.answer.trim().slice(0, 100_000),
        import_key: `${c.importKey}:dit`,
      });
      fail(`Réponse de ${c.block}`, aErr);
    }
    // La compétence de la question nouvelle : posée aussi, rien à vérifier (elle n'existait pas).
    const { error: tagErr } = await sb.from("interview_tag").insert({ exercise_id: exerciseId, tag: c.courseSubject, label: c.tagLabel, mode: "added" });
    fail(`Compétence de ${c.block}`, tagErr);
  }
  // Questions déjà là : le lien de cours, et le marqueur retiré. Rien d'autre.
  for (const l of plan.link) {
    const { error } = await sb
      .from("interview_exercise")
      .update({ course_subject: l.courseSubject, course_url: l.courseUrl, to_practice: l.toPractice })
      .eq("id", l.exerciseId);
    fail(`Lien de ${l.block}`, error);
  }
  // Les compétences à ajouter sur des questions déjà dans Kairo (reliées ou inchangées).
  for (const t of plan.tags) {
    const { error } = await sb.from("interview_tag").insert({ exercise_id: t.exerciseId, tag: t.tag, label: t.label, mode: "added" });
    fail(`Compétence ${t.tag} de ${t.exerciseId}`, error);
  }
  // Les cours, repris du vault (compétences) ou des fiches projet du CV.
  for (const c of plan.courses) {
    if (c.kind !== "create" && c.kind !== "update") continue;
    const row: Row = { label: c.label.slice(0, 120), body: c.body, origin: "vault", source_url: c.sourceUrl, synced_hash: c.hash };
    if (c.kind === "create" && c.subjectKind === "project") row.kind = "project";
    const run = () =>
      c.kind === "create"
        ? sb.from("subject_course").insert({ subject: c.subject, ...row })
        : sb.from("subject_course").update(row).eq("subject", c.subject);
    let { error } = await run();
    if (error && row.kind && (error.code === "PGRST204" || error.code === "42703")) {
      console.log(`  ! colonne "kind" absente de subject_course (227 pas encore en prod) : cours « ${c.subject} » créé sans sa sorte`);
      delete row.kind;
      ({ error } = await run());
    }
    fail(`Cours ${c.subject}`, error);
  }
}

let exit = 0;
try {
  const state = await readState();
  const plan = planSync({ subjects, interviews, projects }, state, { vault: VAULT_NAME, root: ROOT, hash, replace: flag("--remplacer") });
  report(plan);
  if (dry) console.log("Essai : rien n'a été écrit.");
  else {
    await write(plan);
    const after = planSync({ subjects, interviews, projects }, await readState(), { vault: VAULT_NAME, root: ROOT, hash });
    const pending =
      after.link.length + after.create.length + after.tags.length + after.courses.filter((c) => c.kind === "create" || c.kind === "update").length;
    console.log(pending ? `! ${pending} écriture(s) encore en attente après la synchro : relance-la.` : `✓ Synchro faite pour ${email} : tout est à jour.`);
    if (pending) exit = 1;
  }
} catch (err) {
  console.error(`✗ ${err instanceof Error ? err.message : String(err)}`);
  exit = 1;
} finally {
  await sb.auth.signOut({ scope: "local" }); // local : seule la session du script
}
process.exit(exit);
