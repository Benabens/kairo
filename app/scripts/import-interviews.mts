/**
 * Importer une base locale d'entretiens dans UN compte Kairo.
 *
 *   cd app
 *   npx tsx scripts/import-interviews.mts --dossier <chemin> --compte <e-mail> [--essai] [--sans-en-process] [--env-file .env.local]
 *
 * Le dossier : `database.json` (export « schema_version 1 »), `images/` (captures) et `code/`
 * (réponses). `--essai` lit et vérifie tout, n'écrit rien.
 *
 * Confidentialité : la clé service-role ne sert qu'à OUVRIR UNE SESSION du compte nommé (lien de
 * connexion généré puis échangé, aucun e-mail envoyé, comme le bypass dev de supabase-dev.ts) ;
 * toutes les écritures passent ensuite par CETTE session — RLS et règles du bucket privé
 * comprises —, puis la session est fermée. Rien n'est écrit pour un autre compte. La sortie ne
 * montre que l'entreprise, la date, des compteurs et les éléments écartés (jamais un énoncé ni
 * une réponse). Rejouable : ce qui existe déjà est gardé tel quel, seul ce qui manque est ajouté.
 *
 * Variables : NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY.
 */
import { readFile, stat } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { planImport } from "../src/lib/interviews/import.ts";
import { writePlan, type CaptureBucket, type LocalFolder } from "../src/lib/interviews/import-write.ts";
import { CAPTURE_BUCKET, CAPTURE_MAX_BYTES } from "../src/lib/interviews/model.ts";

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
const folderArg = arg("--dossier");
const email = arg("--compte")?.trim().toLowerCase() ?? null;
if (!folderArg || !email) stop("Usage : --dossier <chemin> --compte <e-mail> [--essai] [--sans-en-process] [--env-file .env.local]");
const root = resolve(folderArg);

/** Un fichier DU dossier seulement : un chemin qui en sort est refusé. */
function inside(rel: string): string | null {
  const full = resolve(root, rel);
  return full.startsWith(root + sep) ? full : null;
}

const folder: LocalFolder = {
  async read(rel) {
    const full = inside(rel);
    if (!full) return null;
    try {
      if ((await stat(full)).size > CAPTURE_MAX_BYTES) return new Uint8Array(CAPTURE_MAX_BYTES + 1);
      return new Uint8Array(await readFile(full));
    } catch {
      return null;
    }
  },
};

let raw: unknown;
try {
  raw = JSON.parse(await readFile(resolve(root, "database.json"), "utf8"));
} catch {
  stop(`database.json illisible dans ${root}`);
}

// Le code des réponses : seulement les fichiers que la base cite, seulement dans le dossier.
const cited = new Set<string>();
for (const ex of (raw as { exercises?: unknown[] }).exercises ?? []) {
  const e = (ex ?? {}) as { responses?: { code_files?: unknown[] }[]; visible_personal_code?: { file?: unknown } };
  for (const r of e.responses ?? []) for (const f of r.code_files ?? []) if (typeof f === "string") cited.add(f);
  if (typeof e.visible_personal_code?.file === "string") cited.add(e.visible_personal_code.file);
}
const codeFiles: Record<string, string> = {};
for (const rel of cited) {
  const full = inside(rel);
  if (!full) continue;
  try {
    codeFiles[rel] = await readFile(full, "utf8");
  } catch {
    // absent : le plan le dit et reprend le code du texte de la réponse
  }
}

const planned = planImport(raw, codeFiles);
if (!planned.ok) stop(planned.error);
const plan = planned.plan;
console.log(`Entretien : ${plan.interview.company} — ${plan.interview.heldOn}`);
console.log(`  ${plan.exercises.length} exercices · ${plan.answers.length} réponses · ${plan.files.length} captures · ${plan.resources.length} liens`);
for (const w of plan.warnings) console.log(`  ! ${w}`);

if (flag("--essai")) {
  let missing = 0;
  for (const f of plan.files) if (!(await folder.read(f.path))) missing++;
  console.log(missing ? `  ! ${missing} capture(s) introuvable(s) dans le dossier` : "  Toutes les captures sont dans le dossier.");
  console.log("Essai : rien n'a été écrit.");
  process.exit(0);
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !anonKey || !serviceKey) stop("Variables manquantes : NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY (--env-file .env.local).");

// 1. Le compte existe-t-il ? (jamais en créer un.) Puis une session à lui, sans e-mail.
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
const userId = verified?.user?.id;
if (verifyError || !verified?.session || !userId) stop(`Session refusée pour ${email} : ${verifyError?.message ?? "session absente"}`);

// 2. Les images vont au bucket privé du compte, sous sa session ; jamais un objet remplacé.
const bucket: CaptureBucket = {
  async upload(path, bytes, mime) {
    const { error } = await sb.storage.from(CAPTURE_BUCKET).upload(path, bytes, { contentType: mime, upsert: false });
    if (!error) return "ok";
    return /exist|duplicate/i.test(error.message) ? "exists" : "failed";
  },
};

try {
  const report = await writePlan(sb, userId, plan, folder, bucket, { markProcess: !flag("--sans-en-process") });
  const extra = report.warnings.slice(plan.warnings.length);
  for (const w of extra) console.log(`  ! ${w}`);
  console.log(`✓ Importé dans le compte ${email}`);
  console.log(`  ${report.exercises} exercices · ${report.answers} réponses · ${report.resources} liens`);
  console.log(`  captures : ${report.captures.uploaded} envoyées, ${report.captures.already} déjà là, ${report.captures.skipped} écartées`);
  console.log(`  en process : ${{ added: "ajouté", already: "déjà noté", skipped: "non demandé" }[report.process]}`);
  console.log(`  Fiche : /entretiens/${report.interviewId}`);
} catch (err) {
  console.error(`✗ ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
} finally {
  await sb.auth.signOut({ scope: "local" }); // local : ne révoque que la session du script (global déconnecterait le MCP, le navigateur, l'extension)
}
