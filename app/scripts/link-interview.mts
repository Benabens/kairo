/**
 * Rattacher un entretien à une candidature d'UN compte Kairo, exactement comme le bouton
 * « Rattacher » de la fiche d'un entretien :
 *
 *   cd app
 *   npx tsx scripts/link-interview.mts --entretien <id> --candidature <id> --compte <e-mail> [--essai] [--env-file .env.local]
 *
 * Ce que le bouton écrit, dans le même ordre et par les mêmes fonctions de l'app : le lien de
 * l'entretien (`interview.application_id`, `interviews/db.ts`), puis — `interviews/link.ts`
 * `planLink`, la règle de `store.noteInterview` — l'étape datée de la timeline (`persistEvent`),
 * la carte recalculée (`persistApplication`, RPC `application_save` gardée par `updated_at`) et,
 * pour un rendez-vous d'aujourd'hui ou à venir, son échéance (`writeEcheance`). Seule différence :
 * le formulaire renvoie aussi les autres champs de l'entretien tels qu'affichés ; ici, seul le lien
 * est écrit.
 *
 * Confidentialité : la clé service-role ne sert qu'à OUVRIR UNE SESSION du compte nommé (lien de
 * connexion généré puis échangé, aucun e-mail envoyé, comme `import-interviews.mts`) ; toutes les
 * lectures et écritures passent par CETTE session (RLS, paywall), puis elle est fermée. La sortie
 * ne montre que des étapes, des dates et des colonnes de la carte — jamais une note ni un dossier.
 * Rejouable une fois terminé : déjà rattaché → rien n'est écrit. Interrompu entre deux écritures
 * (le lien posé, la carte pas encore), la suite se fait depuis la fiche de l'app ou par l'outil MCP
 * `rattacher_entretien` (qui ajoute l'étape manquante). Refuse : un entretien rattaché à une AUTRE
 * candidature (à changer depuis la fiche), une candidature mise de côté (le formulaire ne la propose pas).
 *
 * Variables : NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY.
 */
import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { writeEcheance } from "../src/lib/agenda/db.ts";
import { persistApplication, persistEvent, readApplication, toEvent, type ApplicationEventRow } from "../src/lib/data.ts";
import { updateInterview } from "../src/lib/interviews/db.ts";
import { planLink } from "../src/lib/interviews/link.ts";
import { INTERVIEW_KINDS, type InterviewKind } from "../src/lib/interviews/model.ts";
import { STEP_LABELS, isStep } from "../src/lib/timeline.ts";
import type { Application, ApplicationEvent } from "../src/lib/types.ts";

function arg(name: string): string | null {
  const at = process.argv.indexOf(name);
  return at >= 0 && process.argv[at + 1] && !process.argv[at + 1].startsWith("--") ? process.argv[at + 1] : null;
}
const flag = (name: string) => process.argv.includes(name);

function stop(message: string): never {
  console.error(`✗ ${message}`);
  process.exit(1);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const envFile = arg("--env-file");
if (envFile) process.loadEnvFile(envFile);
const interviewId = arg("--entretien");
const applicationId = arg("--candidature");
const email = arg("--compte")?.trim().toLowerCase() ?? null;
if (!interviewId || !applicationId || !email || !UUID.test(interviewId) || !UUID.test(applicationId)) {
  stop("Usage : --entretien <id> --candidature <id> --compte <e-mail> [--essai] [--env-file .env.local]");
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !anonKey || !serviceKey) stop("Variables manquantes : NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY (--env-file .env.local).");

// 1. Une session du compte (jamais en créer un), sans e-mail — comme import-interviews.mts.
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

interface InterviewRow {
  id: string;
  application_id: string | null;
  company: string;
  kind: string;
  held_on: string;
  title: string | null;
}

interface Snapshot {
  interview: InterviewRow;
  app: Application;
  events: ApplicationEvent[];
  company: string | null;
  title: string | null;
  echeances: { id: string; due_day: string | null; title: string; source_key: string | null }[] | null;
}

/** Tout ce que le rattachement lit, sous la session du compte (RLS). */
async function snapshot(client: SupabaseClient): Promise<Snapshot> {
  const iv = await client.from("interview").select("id,application_id,company,kind,held_on,title").eq("id", interviewId).maybeSingle();
  if (iv.error) throw new Error(`Entretien illisible : ${iv.error.message}`);
  if (!iv.data) throw new Error("Entretien introuvable pour ce compte.");
  const app = await readApplication(client, applicationId as string);
  if (!app) throw new Error("Candidature introuvable pour ce compte.");
  const ev = await client.from("application_event").select("*").eq("application_id", app.id).order("occurred_at", { ascending: false });
  if (ev.error) throw new Error(`Timeline illisible : ${ev.error.message}`);
  const opp = await client.from("my_opportunity").select("company,title").eq("id", app.opportunityId).maybeSingle();
  if (opp.error) throw new Error(`Offre illisible : ${opp.error.message}`);
  const ech = await client.from("echeance").select("id,due_day,title,source_key").eq("application_id", app.id);
  return {
    interview: iv.data as InterviewRow,
    app,
    events: ((ev.data ?? []) as ApplicationEventRow[]).map(toEvent),
    company: (opp.data as { company?: string } | null)?.company ?? null,
    title: (opp.data as { title?: string } | null)?.title ?? null,
    echeances: ech.error ? null : ((ech.data ?? []) as Snapshot["echeances"]),
  };
}

function show(label: string, s: Snapshot): void {
  console.log(`${label}`);
  console.log(`  entretien ${s.interview.company} · ${s.interview.kind} · ${s.interview.held_on} → candidature ${s.interview.application_id ?? "aucune"}`);
  const a = s.app;
  console.log(`  carte « ${s.company ?? "?"} — ${s.title ?? "?"} » : colonne ${a.status} · étape ${a.currentStep ?? "—"} · mise à jour ${a.updatedAt}`);
  console.log(`  prochaine action : ${a.nextAction ?? "—"} (${a.nextActionDate ?? "sans date"}) · candidaté le ${a.appliedAt ?? "—"} · dernier contact ${a.lastContactAt ?? "—"}`);
  const steps = s.events.map((e) => `${isStep(e.step) ? STEP_LABELS[e.step] : e.step} ${e.occurredAt.slice(0, 10)}`);
  console.log(`  timeline (${s.events.length}) : ${steps.join(" · ") || "vide"}`);
  console.log(`  échéances liées : ${s.echeances === null ? "table absente" : s.echeances.map((e) => `${e.title} ${e.due_day ?? ""} [${e.source_key ?? "—"}]`).join(" · ") || "aucune"}`);
}

/** Rend le code de sortie ; la session est fermée quoi qu'il arrive. */
async function main(): Promise<number> {
  const before = await snapshot(sb);
  show("AVANT", before);
  if (before.interview.application_id === applicationId) {
    console.log("✓ Déjà rattaché à cette candidature : rien n'a été écrit.");
    return 0;
  }
  if (before.interview.application_id) return fail("Cet entretien est rattaché à une AUTRE candidature : à changer depuis la fiche, rien n'a été écrit.");
  if (!(INTERVIEW_KINDS as readonly string[]).includes(before.interview.kind)) return fail(`Type d'entretien inconnu : ${before.interview.kind}.`);
  if (before.app.status === "ignored") return fail("Candidature mise de côté : le formulaire de l'app ne la propose pas, rien n'a été écrit.");
  // Paywall comme le MCP (`assertWriteAccess`) : seule une base sans la fonction (PGRST202) passe.
  const access = await sb.rpc("kairo_has_access");
  if (access.error && access.error.code !== "PGRST202") return fail(`Accès illisible : ${access.error.message}`);
  if (access.data === false) return fail("Abonnement requis pour ce compte : rien n'a été écrit.");
  const owner = await sb.rpc("kairo_is_owner");
  if (owner.error) return fail(`Propriétaire illisible : ${owner.error.message}`);

  const now = new Date().toISOString();
  const plan = planLink(
    {
      app: before.app,
      events: before.events,
      company: before.company,
      venue: owner.data === true ? "local" : "cloud",
      now,
      echeances: before.echeances !== null,
    },
    { kind: before.interview.kind as InterviewKind, heldOn: before.interview.held_on, title: before.interview.title },
    randomUUID(),
  );
  console.log(
    plan
      ? `PLAN : étape « ${STEP_LABELS[plan.effect.step]} » du ${plan.event.occurredAt.slice(0, 10)} · carte → ${plan.application.status} / ${plan.application.currentStep} · « ${plan.application.nextAction ?? "—"} » (${plan.application.nextActionDate ?? "sans date"}) · échéance : ${plan.echeance ? plan.echeance.dueDay : "aucune"}`
      : "PLAN : la même étape est déjà notée ce jour-là — seul le lien de l'entretien s'écrit.",
  );
  if (flag("--essai")) {
    console.log("Essai : rien n'a été écrit.");
    return 0;
  }

  // 2. Les écritures du bouton, dans son ordre : le lien, puis l'étape, la carte, l'échéance.
  await updateInterview(sb, before.interview.id, { applicationId });
  if (plan) {
    await persistEvent(sb, plan.event);
    await persistApplication(sb, plan.application);
    if (plan.echeance) await writeEcheance(sb, { ...plan.echeance, applicationId: before.app.id, id: randomUUID(), doneAt: null, createdAt: now });
  }
  show("APRÈS", await snapshot(sb));
  console.log(`✓ Rattaché dans le compte ${email}`);
  return 0;
}

function fail(message: string): number {
  console.error(`✗ ${message}`);
  return 1;
}

let code = 1;
try {
  code = await main();
} catch (err) {
  code = fail(err instanceof Error ? err.message : String(err));
} finally {
  await sb.auth.signOut();
}
process.exit(code);
