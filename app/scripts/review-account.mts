/**
 * Compte de RELECTURE des annuaires d'apps (ChatGPT, Claude) : le crée ou le remet à neuf, puis le
 * remplit de données FICTIVES réalistes. Lancé par `scripts/review-account/setup.sh` (mot de passe
 * généré là-bas, reçu ici sur l'entrée standard, jamais en argument ni dans un fichier).
 *
 *   cd app
 *   npx tsx scripts/review-account.mts --dry                      # le plan et les données, sans réseau
 *   printf '%s\n' "$MDP" | npx tsx scripts/review-account.mts     # mise en place (Cowork, clés dans l'env)
 *   npx tsx scripts/review-account.mts --revoke                   # fin de relecture
 *
 * Options : --email <adresse> (défaut review@kairocareer.app) · --days <1-90> (30) ·
 * --wait-min <minutes> (20 : attente des notes du worker) · --env-file <fichier>.
 *
 * Étapes (rejouables : ce qui existe est gardé, seul ce qui manque est ajouté) :
 *  1. Auth Admin (clé service_role) : compte confirmé, mot de passe, drapeau `kairo_review_until`
 *     dans app_metadata (la liste blanche de /login/relecture, migration 226).
 *  2. RPC `review_account_setup` (226) : accès offert sans Stripe, IA plafonnée à 2 $, écritures MCP
 *     confirmées, aucun e-mail du jour.
 *  3. Connexion PAR LE MOT DE PASSE, comme le relecteur : toutes les écritures suivantes passent par
 *     CETTE session (RLS comprise) et les fonctions de l'app — jamais par la clé service_role.
 *  4. Profil + accueil terminé, puis les jobs `rerank` et `rescore` de l'accueil : les notes viennent
 *     du worker, comme pour tout nouveau compte (jamais une note inventée ici). Attente des notes.
 *  5. Parmi les offres notées : 4 en Wishlist, 3 candidatures envoyées, 1 en entretien (entretien
 *     consigné + 2 exercices) ; échéances dans les 14 jours ; 2 contacts (un lié à l'entreprise de
 *     l'entretien), 1 note d'échange ; un CV.
 *
 * `--revoke` : retire le drapeau, coupe l'accès offert (`review_account_revoke`) et remplace le mot de
 * passe par un aléa que personne ne connaît. Les données du compte restent (le supprimer : Réglages).
 *
 * Variables : NEXT_PUBLIC_SUPABASE_URL (ou SUPABASE_URL), NEXT_PUBLIC_SUPABASE_ANON_KEY (ou
 * SUPABASE_ANON_KEY), SUPABASE_SERVICE_ROLE_KEY. La sortie ne montre jamais un secret.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { planSplit } from "../src/lib/cv/plan.ts";
import { saveSplit } from "../src/lib/cv/db.ts";
import { linesFromText, splitCv } from "../src/lib/cv/split.ts";
import { persistApplication, persistEvent, persistProfile } from "../src/lib/data.ts";
import { isReviewAccount } from "../src/lib/review-login.ts";
import { planStep } from "../src/lib/step-plan.ts";
import type { Step } from "../src/lib/timeline.ts";
import type { Application, ApplicationEvent, Profile } from "../src/lib/types.ts";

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
const DRY = flag("--dry");
const REVOKE = flag("--revoke");
const EMAIL = (arg("--email") ?? "review@kairocareer.app").trim().toLowerCase();
const DAYS = Number(arg("--days") ?? 30);
const WAIT_MIN = Number(arg("--wait-min") ?? 20);
if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(EMAIL)) stop("Adresse invalide (--email).");
if (!Number.isInteger(DAYS) || DAYS < 1 || DAYS > 90) stop("--days : 1 à 90.");
if (!Number.isFinite(WAIT_MIN) || WAIT_MIN < 0 || WAIT_MIN > 120) stop("--wait-min : 0 à 120.");

// -----------------------------------------------------------------------------------------------
// Les données FICTIVES. Personne réelle : aucune. Entreprises et offres : celles du vrai catalogue,
// choisies parmi les mieux notées pour ce profil.
// -----------------------------------------------------------------------------------------------
const DEMO_PROFILE: Profile = {
  headline: "Stage d'été 2027 en génie logiciel ou en finance quantitative, à Zurich, Lausanne ou Londres",
  keywords: ["software engineer", "software engineering", "backend", "quant", "quantitative", "trading", "C++", "Python"],
  excludeKeywords: ["senior", "staff", "principal"],
  locations: ["Zurich", "Lausanne", "London"],
  alertThreshold: 75,
  alertEmail: false,
  studyLevel: "bsc",
  earliestStart: "2027-06",
  maxFullTimeMonths: 3,
  workCountries: ["CH", "EU"],
  visaCountries: ["GB"],
  worldwide: false,
  languages: ["fr", "en"],
  onboarded: true,
  studies: { school: "EPFL", schoolCountry: "CH", citizenships: ["FR"], studyYear: 3, graduationYear: 2028 },
};

const DEMO_CV = `Camille Laurent
Lausanne · camille.laurent (compte de démonstration)

Formation
EPFL — Bachelor en informatique, 3e année (2025-2028)
Cours : algorithmique, systèmes concurrents, probabilités, apprentissage automatique

Expérience
Assistante-étudiante, cours d'algorithmique, EPFL (2026)
Encadrement de séances d'exercices pour 40 étudiants, correction de devoirs
Stage de développement, start-up lausannoise de logistique (été 2026)
Service d'optimisation de tournées en Python, temps de calcul divisé par trois

Projets
Moteur d'appariement d'ordres en C++ (projet personnel)
Carnet d'ordres sans verrou, 2 millions d'ordres par seconde mesurés sur un portable
Compilateur d'un petit langage en Scala (projet de cours)

Compétences
C++, Python, Scala, SQL, Git, Linux
Français (langue maternelle), anglais (C1), allemand (B1)`;

const DEMO_CONTACTS = [
  {
    slug: "demo-lea-moreau",
    first_name: "Léa",
    last_name: "Moreau",
    title: "Software Engineer",
    location: "Zurich",
    met_context: "Forum EPFL 2026, stand de son entreprise",
    summary: "Ancienne de l'EPFL, travaille dans l'équipe qui recrute les stagiaires. Contact fictif (démo).",
    tags: ["alumni", "démo"],
    linked: true,
  },
  {
    slug: "demo-karim-haddad",
    first_name: "Karim",
    last_name: "Haddad",
    title: "Doctorant en informatique",
    location: "Lausanne",
    met_context: "Assistanat du cours d'algorithmique",
    summary: "A fait un stage de recherche quantitative ; prêt à relire une candidature. Contact fictif (démo).",
    tags: ["mentor", "démo"],
    linked: false,
  },
] as const;

const DEMO_EXERCISES = [
  {
    key: "demo:exercice-1",
    title: "Médiane d'un flux de prix",
    difficulty: "medium",
    format: "Code en direct, 25 min",
    summary: "Maintenir la médiane d'un flux d'entiers en O(log n) par insertion.",
    statement: "On reçoit des prix un par un. Après chaque prix, donner la médiane des prix reçus. Deux tas (max et min) équilibrés.",
  },
  {
    key: "demo:exercice-2",
    title: "Probabilité : dés et martingale",
    difficulty: "hard",
    format: "Question orale, 15 min",
    summary: "Espérance du nombre de lancers d'un dé avant d'obtenir deux 6 consécutifs.",
    statement: "On lance un dé équilibré jusqu'à obtenir deux 6 d'affilée. Quelle est l'espérance du nombre de lancers ? (Réponse : 42.)",
  },
] as const;

/** Répartition des offres notées, de la mieux notée à la moins bien notée (entreprises distinctes). */
const PLAN = { interview: 1, applied: 3, saved: 4 } as const;

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const at = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString();

if (DRY) {
  console.log(`Essai, rien n'est écrit ni lu en ligne. Compte : ${EMAIL}, relecture ${DAYS} jours.`);
  console.log(REVOKE
    ? "  --revoke : drapeau retiré, accès offert coupé, mot de passe remplacé par un aléa inconnu."
    : [
      "  1. Auth Admin : compte confirmé, mot de passe (entrée standard), app_metadata.kairo_review_until.",
      "  2. RPC review_account_setup : accès offert sans Stripe, IA 2 $/mois, écritures MCP confirmées, aucun e-mail.",
      "  3. Connexion par mot de passe ; tout le reste sous cette session (RLS).",
      `  4. Profil : « ${DEMO_PROFILE.headline} » ; jobs rerank + rescore ; attente de 15 offres notées (${WAIT_MIN} min au plus).`,
      `  5. Pipeline : ${PLAN.interview} entretien (2 exercices), ${PLAN.applied} candidatures envoyées, ${PLAN.saved} en Wishlist.`,
      `     Échéances : relance J+4, test en ligne J+9, dernier tour J+6 (${day(4)}, ${day(9)}, ${day(6)}).`,
      `     Contacts : ${DEMO_CONTACTS.map((c) => `${c.first_name} ${c.last_name}`).join(", ")} ; 1 note d'échange ; CV de ${splitCv(linesFromText(DEMO_CV)).length} lignes.`,
    ].join("\n"));
  process.exit(0);
}

// -----------------------------------------------------------------------------------------------
// En ligne.
// -----------------------------------------------------------------------------------------------
const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !anonKey || !serviceKey) {
  stop("Variables manquantes : NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY (bwsr all -- …).");
}
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, serviceKey, options);

async function readPassword(): Promise<string> {
  if (process.stdin.isTTY) stop("Mot de passe attendu sur l'entrée standard (scripts/review-account/setup.sh).");
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  const pw = Buffer.concat(chunks).toString("utf8").split("\n")[0] ?? "";
  if (pw.length < 20 || pw.length > 200) stop("Mot de passe reçu invalide (20 à 200 caractères).");
  return pw;
}

async function findUser(): Promise<{ id: string; app_metadata: Record<string, unknown> } | null> {
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) stop(`Comptes illisibles : ${error.message}`);
    const hit = data.users.find((u) => u.email?.toLowerCase() === EMAIL);
    if (hit) return { id: hit.id, app_metadata: hit.app_metadata ?? {} };
    if (data.users.length < 200) return null;
  }
  return null;
}

const existing = await findUser();

if (REVOKE) {
  if (!existing) stop(`Aucun compte ${EMAIL}.`);
  const { kairo_review_until: _gone, ...rest } = existing.app_metadata;
  const { error } = await admin.auth.admin.updateUserById(existing.id, {
    app_metadata: { ...rest, kairo_review_until: null },
    password: randomBytes(48).toString("base64url"),
  });
  if (error) stop(`Drapeau non retiré : ${error.message}`);
  const { error: rpcError } = await admin.rpc("review_account_revoke", { p_user: existing.id });
  if (rpcError) stop(`Accès non coupé : ${rpcError.message}`);
  console.log(`✓ ${EMAIL} : relecture terminée (drapeau retiré, accès coupé, mot de passe remplacé). Penser à retirer le trousseau.`);
  process.exit(0);
}

const password = await readPassword();
const until = at(DAYS);

// 1. Le compte.
let userId: string;
if (existing) {
  const { error } = await admin.auth.admin.updateUserById(existing.id, {
    password,
    email_confirm: true,
    app_metadata: { ...existing.app_metadata, kairo_review_until: until },
  });
  if (error) stop(`Compte non mis à jour : ${error.message}`);
  userId = existing.id;
  console.log(`✓ Compte ${EMAIL} retrouvé : mot de passe changé, relecture jusqu'au ${until.slice(0, 10)}.`);
} else {
  const { data, error } = await admin.auth.admin.createUser({
    email: EMAIL,
    password,
    email_confirm: true,
    app_metadata: { kairo_review_until: until },
  });
  if (error || !data.user) stop(`Compte non créé : ${error?.message ?? "réponse vide"}`);
  userId = data.user.id;
  console.log(`✓ Compte ${EMAIL} créé (confirmé, aucun e-mail envoyé), relecture jusqu'au ${until.slice(0, 10)}.`);
}

// 2. L'accès offert.
{
  const { error } = await admin.rpc("review_account_setup", { p_user: userId, p_days: DAYS });
  if (error) stop(`review_account_setup : ${error.message} (migration 226 appliquée ?)`);
  console.log("✓ Accès offert sans Stripe, IA plafonnée à 2 $/mois, écritures MCP confirmées, aucun e-mail du jour.");
}

// 3. La session du relecteur, par le mot de passe : la preuve que ses identifiants marchent.
const sb: SupabaseClient = createClient(url, anonKey, options);
{
  const { data, error } = await sb.auth.signInWithPassword({ email: EMAIL, password });
  let user = data.user;
  if (error?.code === "captcha_failed") {
    // Turnstile protège Supabase Auth : un script n'a pas de défi à présenter. Session par lien
    // généré (aucun e-mail envoyé, comme import-interviews.mts) ; le mot de passe se teste alors
    // dans le navigateur, sur /login/relecture (qui présente le défi).
    const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email: EMAIL });
    const tokenHash = link?.properties?.hashed_token;
    if (linkError || !tokenHash) stop(`Session refusée : ${linkError?.message ?? "réponse vide"}`);
    const { data: verified, error: verifyError } = await sb.auth.verifyOtp({ type: "magiclink", token_hash: tokenHash });
    if (verifyError || !verified.session) stop(`Session refusée : ${verifyError?.message ?? "session absente"}`);
    user = verified.user;
    console.log("! Turnstile actif sur Auth : mot de passe NON essayé ici — le tester sur /login/relecture.");
  } else if (error || !user) {
    stop(`Connexion par mot de passe refusée : ${error?.message ?? "session absente"}`);
  } else {
    console.log("✓ Connexion par mot de passe : acceptée.");
  }
  if (!user || user.id !== userId) stop("La session ouverte n'est pas celle du compte de relecture.");
  if (!isReviewAccount(user, new Date())) stop("La session ne porte pas le drapeau de relecture : /login/relecture la refuserait.");
  console.log("✓ Drapeau de relecture lu dans la session.");
}

try {
  await fill();
} catch (err) {
  console.error(`✗ ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
} finally {
  await sb.auth.signOut({ scope: "local" }); // local : seulement la session du script
}

// -----------------------------------------------------------------------------------------------

function must<T>(what: string, res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(`${what} : ${res.error.message}`);
  return res.data;
}

interface Scored {
  id: string;
  title: string;
  company: string;
  score: number;
}

async function scoredOffers(): Promise<Scored[]> {
  const rows = must(
    "offres notées",
    await sb.from("my_opportunity").select("id,title,company,score").not("score", "is", null).order("score", { ascending: false }).limit(60),
  ) as Scored[];
  return rows;
}

async function fill(): Promise<void> {
  // 4. Profil et accueil terminé ; les notes viennent du worker.
  await persistProfile(sb, DEMO_PROFILE, { onboarding: true });
  let offers = await scoredOffers();
  if (offers.length < 15) {
    for (const kind of ["rerank", "rescore"]) {
      must(`job ${kind}`, await sb.rpc("llm_job_enqueue", { p_kind: kind, p_payload: { reason: "onboarding" } }));
    }
    console.log(`… Profil enregistré, notation demandée au worker (${offers.length} offre(s) notée(s) pour l'instant).`);
    const deadline = Date.now() + WAIT_MIN * 60_000;
    while (offers.length < 15 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 20_000));
      offers = await scoredOffers();
    }
    if (offers.length < 15) {
      throw new Error(`${offers.length} offre(s) notée(s) après ${WAIT_MIN} min : relancer le script quand le worker aura fini (kairo-llm-worker).`);
    }
  }
  console.log(`✓ Profil et accueil terminés ; ${offers.length} offres notées par le worker.`);

  // 5a. Le pipeline : on garde ce qui existe, on complète.
  const apps = must("candidatures", await sb.from("application").select("id,opportunity_id,status,updated_at")) as {
    id: string;
    opportunity_id: string;
    status: string;
    updated_at: string;
  }[];
  const taken = new Set(apps.map((a) => a.opportunity_id));
  const companies = new Set<string>();
  const fresh = offers.filter((o) => {
    const key = o.company.trim().toLowerCase();
    if (taken.has(o.id) || !key || companies.has(key)) return false;
    companies.add(key);
    return true;
  });
  const have = (s: string[]) => apps.filter((a) => s.includes(a.status)).length;
  const want = {
    interview: Math.max(0, PLAN.interview - have(["interview"])),
    applied: Math.max(0, PLAN.applied - have(["applied", "followed_up"])),
    saved: Math.max(0, PLAN.saved - have(["saved"])),
  };
  const pick = (n: number) => fresh.splice(0, n);
  const byId = new Map(offers.map((o) => [o.id, o]));

  const created: { interview: Scored[]; applied: Scored[]; saved: Scored[] } = {
    interview: pick(want.interview),
    applied: pick(want.applied),
    saved: pick(want.saved),
  };
  const appIdOf = new Map<string, string>();
  for (const a of apps) appIdOf.set(a.opportunity_id, a.id);

  for (const o of [...created.interview, ...created.applied, ...created.saved]) {
    const app = await persistApplication(sb, blankApplication(o.id));
    appIdOf.set(o.id, app.id);
    if (created.saved.includes(o)) continue;
    let current = app;
    let events: ApplicationEvent[] = [];
    const steps: { step: Step; offset: number }[] = created.interview.includes(o)
      ? [{ step: "sent", offset: -21 }, { step: "phone_screen", offset: -10 }, { step: "tech_interview", offset: -3 }]
      : [{ step: "sent", offset: -[6, 9, 13][created.applied.indexOf(o) % 3] }];
    for (const s of steps) {
      // Date d'envoi = celle de l'étape « Envoyée » (sinon la carte la daterait d'aujourd'hui).
      const app = s.step === "sent" ? { ...current, appliedAt: day(s.offset) } : current;
      const plan = planStep(
        { app, events, company: o.company, venue: "cloud", now: at(0), echeances: false },
        s.step,
        { occurredAt: at(s.offset) },
        randomUUID(),
      );
      await persistEvent(sb, plan.event);
      events = [plan.event, ...events];
      current = await persistApplication(sb, plan.application);
    }
  }
  console.log(`✓ Pipeline : +${created.interview.length} entretien, +${created.applied.length} envoyées, +${created.saved.length} Wishlist (le reste existait).`);

  // 5b. L'entretien consigné et ses exercices, sur la candidature « entretien ».
  const ivApps = must("entretiens", await sb.from("application").select("id,opportunity_id").eq("status", "interview").limit(1)) as {
    id: string;
    opportunity_id: string;
  }[];
  const ivApp = ivApps[0];
  const ivOffer = ivApp ? byId.get(ivApp.opportunity_id) ?? (await offerOf(ivApp.opportunity_id)) : null;
  if (ivApp && ivOffer) {
    must("entretien", await sb.from("interview").upsert([{
      user_id: userId,
      import_key: "demo:entretien",
      application_id: ivApp.id,
      company: ivOffer.company,
      role: ivOffer.title.slice(0, 200),
      title: "Entretien technique",
      kind: "technical",
      held_on: day(-3),
      outcome: "pending",
      notes: "Deux exercices en 50 minutes avec un ingénieur de l'équipe. Bonne discussion sur la complexité ; à revoir : invariants des tas.",
      takeaways: "Annoncer la complexité avant de coder. Tester à voix haute sur un petit exemple.",
    }], { onConflict: "user_id,import_key", ignoreDuplicates: true }));
    const iv = must("entretien", await sb.from("interview").select("id").eq("import_key", "demo:entretien").limit(1)) as { id: string }[];
    const interviewId = iv[0]?.id;
    if (!interviewId) throw new Error("L'entretien de démonstration n'a pas pu être relu.");
    must("exercices", await sb.from("interview_exercise").upsert(DEMO_EXERCISES.map((e, position) => ({
      user_id: userId,
      interview_id: interviewId,
      import_key: e.key,
      position,
      title: e.title,
      difficulty: e.difficulty,
      format: e.format,
      summary: e.summary,
      statement: e.statement,
    })), { onConflict: "user_id,import_key", ignoreDuplicates: true }));
    console.log(`✓ Entretien consigné chez ${ivOffer.company}, 2 exercices.`);
  }

  // 5c. Échéances dans les 14 jours (clé `demo:*` : jamais en double). `sent[0]` = la plus ancienne
  // envoyée (13 jours sans nouvelles : `candidatures_sans_suite` la rend).
  const sent = must("candidatures envoyées", await sb.from("application").select("id,opportunity_id").eq("status", "applied").order("applied_at", { ascending: true }).limit(2)) as {
    id: string;
    opportunity_id: string;
  }[];
  const deadlines: Record<string, unknown>[] = [];
  const companyOf = async (oppId: string) => (byId.get(oppId) ?? (await offerOf(oppId)))?.company ?? null;
  if (ivApp && ivOffer) {
    deadlines.push({ kind: "interview", title: "Dernier tour", company: ivOffer.company, application_id: ivApp.id, timing: "at", precision: "day", due_day: day(6), source_key: "demo:dernier-tour" });
  }
  if (sent[0]) {
    deadlines.push({ kind: "relance", title: "Relancer la candidature", company: await companyOf(sent[0].opportunity_id), application_id: sent[0].id, timing: "before", precision: "day", due_day: day(4), source_key: "demo:relance" });
  }
  if (sent[1]) {
    deadlines.push({ kind: "test", title: "Test en ligne à passer", company: await companyOf(sent[1].opportunity_id), application_id: sent[1].id, timing: "before", precision: "day", due_day: day(9), platform: "HackerRank", source_key: "demo:test-en-ligne" });
  }
  if (deadlines.length) {
    must("échéances", await sb.from("echeance").upsert(deadlines.map((d) => ({ ...d, user_id: userId, source: "manual" })), {
      onConflict: "user_id,source_key",
      ignoreDuplicates: true,
    }));
  }
  console.log(`✓ ${deadlines.length} échéance(s) dans les 14 jours.`);

  // 5d. Réseau : 2 contacts, Léa liée à l'entreprise de la candidature sans nouvelles (« qui je connais
  // là-bas ? »), une note d'échange.
  const stale = sent[0] ? (byId.get(sent[0].opportunity_id) ?? (await offerOf(sent[0].opportunity_id))) : null;
  const reseau = sb.schema("reseau");
  for (const c of DEMO_CONTACTS) {
    const { linked: _linked, ...row } = c;
    must(`contact ${c.slug}`, await reseau.from("person").upsert([{ ...row, tags: [...row.tags], owner_id: userId }], {
      onConflict: "owner_id,slug",
      ignoreDuplicates: true,
    }));
  }
  const people = must("contacts", await reseau.from("person").select("id,slug").in("slug", DEMO_CONTACTS.map((c) => c.slug))) as {
    id: string;
    slug: string;
  }[];
  const lea = people.find((p) => p.slug === "demo-lea-moreau");
  if (lea && stale) {
    const orgs = must("organisation", await reseau.from("organization").select("id,name").ilike("name", stale.company)) as { id: string }[];
    let orgId = orgs[0]?.id;
    if (!orgId) {
      const ins = must("organisation", await reseau.from("organization").insert({ owner_id: userId, name: stale.company, kind: "entreprise" }).select("id")) as { id: string }[];
      orgId = ins[0]?.id;
    }
    const links = must("lien", await reseau.from("person_organization").select("id").eq("person_id", lea.id).limit(1)) as unknown[];
    if (orgId && links.length === 0) {
      must("lien", await reseau.from("person_organization").insert({
        owner_id: userId,
        person_id: lea.id,
        org_id: orgId,
        relation_kind: "current",
        role: "Software Engineer",
        is_primary: true,
        source_kind: "saisie",
      }));
    }
    const notes = must("note d'échange", await reseau.from("interaction").select("id").eq("person_id", lea.id).limit(1)) as unknown[];
    if (notes.length === 0) {
      must("note d'échange", await reseau.from("interaction").insert({
        owner_id: userId,
        person_id: lea.id,
        kind: "call",
        title: "Café au Forum EPFL",
        content: "20 minutes au stand. Elle conseille de citer le projet de carnet d'ordres et propose de transmettre le CV à l'équipe qui recrute les stagiaires.",
        happened_at: day(-5),
      }));
    }
  }
  console.log(`✓ Réseau : ${people.length} contacts${lea && stale ? `, Léa Moreau liée à ${stale.company}, 1 note d'échange` : ""}.`);

  // 5e. Le CV, s'il n'y en a pas encore.
  const lines = must("CV", await sb.from("cv_line").select("id").limit(1)) as unknown[];
  if (lines.length === 0) {
    const drafts = splitCv(linesFromText(DEMO_CV));
    await saveSplit(sb, planSplit([], drafts, randomUUID));
    console.log(`✓ CV de démonstration : ${drafts.length} lignes.`);
  } else {
    console.log("✓ CV déjà présent : gardé tel quel.");
  }
}

async function offerOf(id: string): Promise<Scored | null> {
  const rows = must("offre", await sb.from("my_opportunity").select("id,title,company,score").eq("id", id).limit(1)) as Scored[];
  return rows[0] ?? null;
}

function blankApplication(opportunityId: string): Application {
  return {
    id: randomUUID(),
    opportunityId,
    status: "saved",
    appliedAt: null,
    lastContactAt: null,
    nextAction: null,
    nextActionDate: null,
    notes: null,
    applyStatus: null,
    dossier: null,
    dossierHash: null,
    approvedAt: null,
    submittedAt: null,
    applyError: null,
    captures: [],
    currentStep: "wishlist",
    nextDueAt: null,
    updatedAt: null,
  };
}
