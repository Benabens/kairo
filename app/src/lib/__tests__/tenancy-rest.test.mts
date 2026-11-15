/**
 * Bout en bout — la couche de données de l'app, deux comptes, à travers un VRAI PostgREST.
 *
 * Ce sont les fonctions que les écrans appellent (`supabaseBootstrapData`, `supabaseInboxView`,
 * `persistManualOpportunity`, `persistProfile`…) avec le vrai client supabase-js, chacune
 * sous la session d'un compte : jeton signé → rôle `authenticated` + RLS, comme en prod.
 * Ben a une vie dans Kairo ; Alice vient de créer son compte. Elle ne doit rien voir de lui.
 *
 *   cd scraper && ./tests/pg/embedded.sh up && ./tests/pg/rest.sh up     # affiche les deux variables
 *   cd ../app && KAIRO_TEST_REST_URL=http://127.0.0.1:54380 \
 *     KAIRO_TEST_REST_DB_URL=postgresql://postgres@127.0.0.1:54329/kairo_rest npx tsx --test src/lib/__tests__/tenancy-rest.test.mts
 *
 * Sauté sans ces deux variables. Jamais la prod : passerelle locale seulement, et la base
 * `kairo_rest` que rest.sh crée pour ces tests (vidée en partant) — à part de la base des
 * tests SQL, qui tournent en parallèle (`npm test`).
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const REST = process.env.KAIRO_TEST_REST_URL;
const DB = process.env.KAIRO_TEST_REST_DB_URL;
const SECRET = process.env.KAIRO_TEST_JWT_SECRET ?? "kairo-local-test-secret-not-a-real-key-0123456789";
const BEN = "18142fb3-2c50-439b-b672-07f75ea2f332";
const ALICE = "a11ce000-0000-4000-8000-0000000a11ce";

const b64 = (v: string | Buffer) => Buffer.from(v).toString("base64url");
function jwt(claims: Record<string, unknown>): string {
  const body = `${b64(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64(JSON.stringify(claims))}`;
  return `${body}.${createHmac("sha256", SECRET).update(body).digest("base64url")}`;
}
const ANON = jwt({ role: "anon" });

// L'app lit sa config à l'import : la pointer sur la passerelle AVANT de charger `data`.
if (REST) {
  process.env.NEXT_PUBLIC_SUPABASE_URL = REST;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = ANON;
}
const data = await import("../data");
const { defaultInboxQuery } = data;
const board = await import("../pipeline-board");
const boardPrefs = await import("../pipeline-prefs");
const processDb = await import("../company-process-db");
const offerHealthDb = await import("../offer-health-db");

function psql(sql: string): string {
  return execFileSync("psql", [DB!, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-f", "-"], { input: sql, encoding: "utf8" }).trim();
}

/** Le client d'un compte connecté : une vraie session supabase-js (jeton signé, 1 h). */
async function signedIn(userId: string, email: string): Promise<SupabaseClient> {
  const now = Math.floor(Date.now() / 1000);
  const access = jwt({ role: "authenticated", aud: "authenticated", sub: userId, email, iat: now - 10, exp: now + 3600 });
  const sb = createClient(REST!, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await sb.auth.setSession({ access_token: access, refresh_token: "local-test" });
  assert.equal(error, null, `session de ${email}`);
  return sb;
}

const CLEAN = `truncate public.opportunity cascade; delete from public.profile; delete from public.scrape_run;
  delete from public.llm_job; delete from public.pipeline_pref; delete from public.company_process;
  delete from auth.users where id = '${ALICE}';`;

describe("deux comptes, une app (PostgREST réel)", { skip: REST && DB ? false : "KAIRO_TEST_REST_URL / KAIRO_TEST_REST_DB_URL absents" }, () => {
  let ben: SupabaseClient;
  let alice: SupabaseClient;
  const offer = { shared: "", top: "", benPrivate: "", reserved: "" };
  let benApp = "";

  before(async () => {
    assert.match(REST!, /127\.0\.0\.1|localhost/, "passerelle locale seulement");
    assert.equal(psql("select to_regclass('kairo_test.applied') is not null"), "t", "base non créée par rest.sh");
    psql(`${CLEAN}
      update public.kairo_config set signup_open = true;
      insert into auth.users (id, email) values ('${ALICE}', 'alice-app@example.com');
      update public.kairo_config set signup_open = false;
      insert into public.profile (user_id, headline, keywords, onboarded_at) values ('${BEN}', 'Stage quant, profil de Ben', '{quant}', now());
      insert into public.scrape_run (started_at, finished_at, new_count, cost_usd, errors) values (now() - interval '2 hours', now() - interval '1 hour', 12, 3.2, '["erreur interne de Ben"]');`);
    const ids = psql(`
      with o as (
        insert into public.opportunity (dedupe_hash, title, company, location, source, url, space, kind, owner_only, added_by) values
          ('h-shared', 'Quant Research Intern', 'Jane Street', 'London', 'ats:greenhouse:js', 'https://ex.test/shared', 'internship', 'internship', false, null),
          ('h-top', 'Machine Learning Intern', 'Mistral', 'Paris', 'ats:greenhouse:mi', 'https://ex.test/top', 'internship', 'internship', false, null),
          ('h-reserved', 'Software Intern (source réservée)', 'Meta', 'Zurich', 'linkedin', 'https://ex.test/reserved', 'internship', 'internship', true, null),
          ('manual:${BEN}:x', 'Stage trouvé par Ben', 'Biosynex', 'Strasbourg', 'custom:manual', 'https://ex.test/ben', 'internship', 'internship', false, '${BEN}')
        returning id, dedupe_hash)
      select string_agg(id::text, ',' order by dedupe_hash) from o`).split(",");
    [offer.reserved, offer.shared, offer.top, offer.benPrivate] = ids;
    benApp = psql(`
      insert into public.opportunity_user (user_id, opportunity_id, score, score_reason) values
        ('${BEN}', '${offer.shared}', 92, 'quant, la note de Ben'), ('${BEN}', '${offer.top}', 88, 'ML'),
        ('${BEN}', '${offer.reserved}', 75, 'réservée'), ('${BEN}', '${offer.benPrivate}', 60, 'privée');
      insert into public.application (user_id, opportunity_id, status, notes) values ('${BEN}', '${offer.shared}', 'applied', 'notes privées de Ben') returning id`);
    psql(`insert into public.activity (application_id, type, content) values ('${benApp}', 'note', 'journal de Ben');
          notify pgrst, 'reload schema';`);
    await new Promise((r) => setTimeout(r, 400));
    [ben, alice] = await Promise.all([signedIn(BEN, "abensur.benjamin@gmail.com"), signedIn(ALICE, "alice-app@example.com")]);
  });

  after(() => {
    if (REST && DB) psql(CLEAN);
  });

  it("Ben retrouve tout ce qu'il avait, avec ses notes", async () => {
    const boot = await data.supabaseBootstrapData(ben);
    assert.equal(boot.owner, true);
    assert.equal(boot.profile.headline, "Stage quant, profil de Ben");
    assert.equal(boot.profile.onboarded, true);
    assert.deepEqual(boot.applications.map((a) => [a.id, a.status, a.notes]), [[benApp, "applied", "notes privées de Ben"]]);
    // La carte du kanban arrive avec SA note, lue par la vue du compte.
    assert.deepEqual(boot.opportunities.map((o) => [o.id, o.score, o.scoreReason]), [[offer.shared, 92, "quant, la note de Ben"]]);
    assert.equal(boot.activities.length, 1);
    assert.equal(boot.runs[0].newCount, 12); // le journal des scans, le vrai
    assert.deepEqual(
      { top: boot.inboxCounts.stages.top, great: boot.inboxCounts.stages.great, good: boot.inboxCounts.stages.good, fair: boot.inboxCounts.stages.fair, unscored: boot.inboxCounts.stages.unscored },
      { top: 0, great: 1, good: 1, fair: 1, unscored: 0 },
    );
  });

  it("Alice arrive dans un Kairo vide de Ben : ni cartes, ni notes, ni profil, ni journal", async () => {
    const boot = await data.supabaseBootstrapData(alice);
    assert.equal(boot.owner, false);
    assert.deepEqual([boot.applications, boot.opportunities, boot.activities, boot.events, boot.llmJobs], [[], [], [], [], []]);
    assert.deepEqual(boot.profile, data.EMPTY_PROFILE); // accueil à faire
    // « Dernier scan » : la date seule, sans les chiffres ni les erreurs du journal.
    assert.deepEqual(boot.runs.map((r) => [r.id, r.newCount, r.errors]), [["last-scan", 0, []]]);
    // Le catalogue ouvert (2 offres) lui apparaît non noté ; l'offre réservée et l'offre privée de Ben n'existent pas.
    assert.deepEqual({ ...boot.inboxCounts.stages }, { top: 0, great: 0, good: 0, fair: 0, weak: 0, dropped: 0, unscored: 2, fresh: 0 });
    // Sans les horodatages : leurs chiffres ne disent rien de Ben, et « …50.927587 » contient
    // « 92 » (sa note) une fois sur dix — le test échouait au hasard de l'heure.
    const shown = JSON.stringify(boot).replace(/\d{4}-\d{2}-\d{2}T[0-9:.+-]+Z?/g, "");
    assert.doesNotMatch(shown, /Ben|Biosynex|réservée|92/);
  });

  it("l'Inbox, Aujourd'hui et la recherche rendent à chacun sa lecture du même catalogue", async () => {
    const all = { ...defaultInboxQuery("stages", []), tiers: ["top", "great", "good", "fair", "weak", "dropped", "unscored"] as const };
    const win = { offset: 0, limit: 50 };
    const hers = await data.supabaseInboxView(alice, { ...all, tiers: [...all.tiers] }, win);
    assert.deepEqual(hers.rows.map((o) => [o.title, o.score]).sort(), [["Machine Learning Intern", null], ["Quant Research Intern", null]]);
    psql(`insert into public.opportunity_user (user_id, opportunity_id, score, score_reason) values ('${ALICE}', '${offer.top}', 41, 'hors profil')`);
    const after = await data.supabaseInboxView(alice, { ...all, tiers: [...all.tiers] }, win);
    assert.deepEqual(after.rows.find((o) => o.id === offer.top)?.score, 41);
    const his = await data.supabaseInboxView(ben, { ...all, tiers: [...all.tiers] }, win);
    assert.deepEqual(his.rows.map((o) => [o.title, o.score]), [["Machine Learning Intern", 88], ["Software Intern (source réservée)", 75], ["Stage trouvé par Ben", 60]]);

    const found = await data.supabaseSearchOpportunities(alice, "intern");
    assert.deepEqual(found.map((o) => [o.title, o.score]), [["Machine Learning Intern", 41], ["Quant Research Intern", null]]);
    assert.deepEqual(await data.supabaseSearchOpportunities(alice, "Biosynex"), []);
    assert.deepEqual((await data.supabaseSearchOpportunities(ben, "Biosynex")).map((o) => o.score), [60]);
    assert.deepEqual(await data.supabaseOpportunitiesByIds(alice, [offer.benPrivate, offer.reserved]), []);
    // La page d'une offre (/offres/<id>) se partage par son adresse : jamais au-delà de ce que le compte voit.
    assert.equal(await data.supabaseOfferPage(alice, offer.benPrivate), null);
    assert.equal(await data.supabaseOfferPage(alice, offer.reserved), null);
    const page = await data.supabaseOfferPage(ben, offer.benPrivate);
    assert.equal(page?.title, "Stage trouvé par Ben");
    assert.equal(page?.score, 60);
    assert.equal(typeof page?.description, "string");
    const today = await data.supabaseTodaySlice(alice, "stages");
    assert.deepEqual(today.signals.map((o) => o.score), [41]);
  });

  it("l'éligibilité se lit dans la lecture du compte : celle de Ben n'est jamais celle d'Alice", async () => {
    const gaps = JSON.stringify([{
      categorie: "niveau", exigence: "Niveau d'études : Master minimum", statut: "manquant",
      citation: "Master's degree required.", niveau: "a_risque", note: "toi : Bachelor",
    }]).replaceAll("'", "''");
    psql(`update public.opportunity_user set fit_verdict = 'a_risque', fit_gaps = '${gaps}'::jsonb,
      fit_checked_at = '2026-10-12T08:00:00Z' where user_id = '${BEN}' and opportunity_id = '${offer.top}'`);
    const his = await data.supabaseEligibility(ben, offer.top);
    assert.equal(his?.verdict, "a_risque");
    assert.deepEqual(his?.gaps.map((g) => [g.requirement, g.status, g.level, g.quote]), [
      ["Niveau d'études : Master minimum", "manquant", "a_risque", "Master's degree required."],
    ]);
    // La même annonce, lue par Alice : sa lecture à elle, jamais analysée.
    assert.equal(await data.supabaseEligibility(alice, offer.top), null);
    // Une offre qu'elle ne voit pas n'a pas d'éligibilité pour elle (ni d'erreur qui la révèle).
    assert.equal(await data.supabaseEligibility(alice, offer.benPrivate), null);
  });

  it("l'accueil crée le profil du compte, sans toucher celui de Ben", async () => {
    const profile = {
      ...data.EMPTY_PROFILE,
      headline: "Stage data pour Alice",
      keywords: ["python"],
      studyLevel: "msc" as const,
      earliestStart: "2027-02",
      workCountries: ["EU", "CH"],
      languages: ["fr", "en"],
      onboarded: true,
    };
    // Premier profil : tout est à faire, la notation et le classement.
    assert.deepEqual(await data.persistProfile(alice, profile, { onboarding: true }), { rescore: true, rerank: true });
    const boot = await data.supabaseBootstrapData(alice);
    // Les études (192) existent en base : vides tant que Réglages › Études ne les remplit pas.
    const noStudies = { school: "", schoolCountry: null, citizenships: [], studyYear: null, graduationYear: null };
    assert.deepEqual(boot.profile, { ...profile, maxFullTimeMonths: null, studies: noStudies });
    // Modifier ensuite dans Réglages : même ligne. Un lieu souhaité ne périme rien ; l'intitulé
    // périme les notes ; les pays, les langues ou le niveau périment le classement seul.
    assert.deepEqual(await data.persistProfile(alice, { ...profile, locations: ["Paris"] }), { rescore: false, rerank: false });
    const renamed = { ...profile, headline: "Autre recherche, plus précise" };
    assert.deepEqual(await data.persistProfile(alice, renamed), { rescore: true, rerank: false });
    // Un code hors du barème n'atteint jamais la base ; l'ordre des pays ne compte pas.
    const abroad = { ...renamed, visaCountries: ["US", "Mars"] };
    assert.deepEqual(await data.persistProfile(alice, abroad), { rescore: false, rerank: true });
    assert.equal(
      psql(`select work_countries::text || '|' || visa_countries::text || '|' || languages::text from public.profile where user_id = '${ALICE}'`),
      "{EU,CH}|{US}|{fr,en}",
    );
    assert.deepEqual(await data.persistProfile(alice, { ...abroad, workCountries: ["CH", "EU"] }), { rescore: false, rerank: false });
    assert.deepEqual(await data.persistProfile(alice, { ...abroad, studyLevel: "bsc" }), { rescore: false, rerank: true });
    // Un profil posé en base avec une autre écriture du groupe (« UE ») et un code que les
    // listes de l'app ne proposent pas : un enregistrement sans rapport ne retire rien, et ne
    // demande aucun recalcul (« UE » et « EU » sont le même groupe pour le barème).
    psql(`update public.profile set work_countries = '{UE,CH,ZZ}' where user_id = '${ALICE}'`);
    const seeded = (await data.supabaseBootstrapData(alice)).profile;
    assert.deepEqual(seeded.workCountries, ["UE", "CH", "ZZ"]);
    assert.deepEqual(await data.persistProfile(alice, { ...seeded, locations: ["Lyon"] }), { rescore: false, rerank: false });
    assert.equal(psql(`select work_countries::text from public.profile where user_id = '${ALICE}'`), "{EU,CH,ZZ}");
    assert.equal(psql("select count(*) from public.profile"), "2");
    assert.equal((await data.supabaseBootstrapData(ben)).profile.headline, "Stage quant, profil de Ben");
  });

  it("l'e-mail du jour se demande compte par compte : éteint par défaut, sans effet sur les notes", async () => {
    const mine = (await data.supabaseBootstrapData(alice)).profile;
    assert.equal(mine.alertEmail, false);
    assert.deepEqual(await data.persistProfile(alice, { ...mine, alertEmail: true }), { rescore: false, rerank: false });
    assert.equal((await data.supabaseBootstrapData(alice)).profile.alertEmail, true);
    assert.equal(psql(`select alert_email from public.profile where user_id = '${BEN}'`), "f");
  });

  it("les réglages du tableau du Pipeline se gardent compte par compte", async () => {
    // Rien d'écrit : le tableau par défaut, pour l'une comme pour l'autre.
    assert.deepEqual((await data.supabaseBootstrapData(alice)).pipelinePrefs, board.DEFAULT_PIPELINE_PREFS);
    const mine = { limits: { interview: 2, replied: null }, collapsed: ["offer"], lanes: "space", laneOpen: { "space:jobs": true } };
    await boardPrefs.writePipelinePrefs(alice, mine);
    // Ce que l'app ne connaît pas n'entre pas en base.
    await boardPrefs.writePipelinePrefs(ben, { lanes: "priority", inconnu: "écarté" });
    assert.deepEqual((await data.supabaseBootstrapData(alice)).pipelinePrefs, mine);
    assert.deepEqual((await data.supabaseBootstrapData(ben)).pipelinePrefs, { ...board.DEFAULT_PIPELINE_PREFS, lanes: "priority" });
    assert.equal(psql(`select prefs::text from public.pipeline_pref where user_id = '${BEN}'`), '{"lanes": "priority", "limits": {}, "laneOpen": {}, "collapsed": []}');
    // Une seconde écriture remplace la ligne du compte : elle n'en crée pas une autre, et ne touche pas celle de Ben.
    await boardPrefs.writePipelinePrefs(alice, { ...mine, collapsed: [] });
    assert.deepEqual((await boardPrefs.readPipelinePrefs(alice)).collapsed, []);
    assert.equal(psql("select count(*) from public.pipeline_pref"), "2");
    assert.equal((await boardPrefs.readPipelinePrefs(ben)).lanes, "priority");
    // Sans session : rien à lire (le tableau par défaut), rien à écrire.
    const anon = createClient(REST!, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
    assert.deepEqual(await boardPrefs.readPipelinePrefs(anon), board.DEFAULT_PIPELINE_PREFS);
    await assert.rejects(boardPrefs.writePipelinePrefs(anon, mine), /permission denied/);
    assert.equal(psql("select count(*) from public.pipeline_pref"), "2");
  });

  it("« en process » par entreprise (126) : chaque compte ses entreprises, alias de SON Réseau seulement", async () => {
    await processDb.writeCompanyProcess(alice, { company: "Qube Research & Technologies", since: "2026-10-12", note: "OA" });
    await processDb.writeCompanyProcess(ben, { company: "Squarepoint Capital", since: null, note: null });
    // La même écrite autrement : la même ligne.
    await processDb.writeCompanyProcess(alice, { company: "qube  research & technologies", since: "2026-10-14", note: null });
    const hers = await processDb.readCompanyProcesses(alice);
    assert.deepEqual(hers.map((p) => [p.company, p.since, p.keys]), [["qube research & technologies", "2026-10-14", ["qube research technologies"]]]);
    assert.deepEqual((await processDb.readCompanyProcesses(ben)).map((p) => p.company), ["Squarepoint Capital"]);
    // Le chargement du shell la porte, pour l'Inbox et le copilote.
    assert.equal((await data.supabaseBootstrapData(alice)).companyProcesses.length, 1);
    // Ben ne retire pas la ligne d'Alice ; Alice retire la sienne.
    await processDb.deleteCompanyProcess(ben, hers[0].id);
    assert.equal(psql("select count(*) from public.company_process"), "2");
    await processDb.deleteCompanyProcess(alice, hers[0].id);
    assert.deepEqual(await processDb.readCompanyProcesses(alice), []);
    // Sans session : rien à lire, rien à écrire.
    const anon = createClient(REST!, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
    assert.deepEqual(await processDb.readCompanyProcesses(anon), []);
    await assert.rejects(processDb.writeCompanyProcess(anon, { company: "X", since: null, note: null }));
  });

  it("une annonce retirée (125) se lit par chaque compte qui voit l'offre, jamais écrite par lui", async () => {
    psql(`update public.opportunity set expired_at = now(), expired_reason = 'http_gone', expired_evidence = 'HTTP 404' where id = '${offer.shared}'`);
    const seen = await offerHealthDb.readOfferExpiries(alice, [offer.shared, offer.top]);
    assert.deepEqual(Object.keys(seen), [offer.shared]);
    assert.equal(seen[offer.shared].reason, "http_gone");
    assert.deepEqual(Object.keys(await offerHealthDb.readOfferExpiries(ben, [offer.shared])), [offer.shared]);
    const { error } = await alice.from("opportunity").update({ expired_at: null, expired_reason: null }).eq("id", offer.shared).select("id");
    assert.equal(psql(`select expired_reason from public.opportunity where id = '${offer.shared}'`), "http_gone", error?.message ?? "aucune ligne écrite");
    psql(`update public.opportunity set expired_at = null, expired_reason = null, expired_evidence = null where id = '${offer.shared}'`);
  });

  it("une offre ajoutée à la main est privée ; une annonce du catalogue est réutilisée, chacun sa candidature", async () => {
    const added = await data.persistManualOpportunity(alice, { title: "Stage chez Tata", company: "Tata", location: "Paris", url: "https://ex.test/tata", space: "stages", status: "saved" });
    assert.equal(added.existed, false);
    assert.equal(psql(`select added_by::text || '|' || (dedupe_hash like 'manual:${ALICE}:%')::text from public.opportunity where id = '${added.opportunity.id}'`), `${ALICE}|true`);
    assert.deepEqual(await data.supabaseSearchOpportunities(ben, "Tata"), []); // même le propriétaire ne la voit pas
    // Ben ajoute « la même » annonce : la sienne, pas celle d'Alice.
    const his = await data.persistManualOpportunity(ben, { title: "Stage chez Tata", company: "Tata", location: "Paris", url: "https://ex.test/tata", space: "stages", status: "saved" });
    assert.equal(his.existed, false);
    assert.notEqual(his.opportunity.id, added.opportunity.id);
    // Deuxième ajout par Alice : sa propre offre est retrouvée, la carte existe déjà.
    await assert.rejects(
      data.persistManualOpportunity(alice, { title: "Stage chez Tata", company: "Tata", location: "Paris", url: "", space: "stages", status: "saved" }),
      /déjà dans le pipeline/,
    );
    // Une annonce du catalogue que Ben suit déjà : Alice la suit aussi, sans doublon d'offre.
    const shared = await data.persistManualOpportunity(alice, { title: "Peu importe", company: "X", location: "", url: "https://ex.test/shared", space: "stages", status: "applied" });
    assert.deepEqual([shared.existed, shared.opportunity.id], [true, offer.shared]);
    assert.equal(psql(`select count(*) from public.application where opportunity_id = '${offer.shared}'`), "2");
    const boot = await data.supabaseBootstrapData(alice);
    assert.deepEqual(boot.applications.map((a) => a.opportunityId).sort(), [added.opportunity.id, offer.shared].sort());
    assert.equal(boot.opportunities.find((o) => o.id === offer.shared)?.score, null); // sa lecture, pas le 92 de Ben
  });

  it("une candidature ne s'écrit, ne se lit et ne se supprime que par son compte", async () => {
    const { data: rows } = await alice.from("application").select("id").eq("opportunity_id", offer.shared);
    const hers = (rows as { id: string }[])[0].id;
    assert.notEqual(hers, benApp);
    await data.persistActivity(alice, { id: crypto.randomUUID(), applicationId: hers, type: "note", content: "note d'Alice", createdAt: new Date().toISOString() });
    await assert.rejects(
      data.persistActivity(alice, { id: crypto.randomUUID(), applicationId: benApp, type: "note", content: "intrusion", createdAt: new Date().toISOString() }),
    );
    await data.removeApplication(alice, benApp); // sans effet : la RLS ne lui montre pas cette ligne
    assert.equal(psql(`select notes from public.application where id = '${benApp}'`), "notes privées de Ben");
    assert.equal(
      psql(`select count(*) filter (where content = 'intrusion') || '|' ||
                   count(*) filter (where content = 'note d''Alice' and user_id = '${ALICE}') || '|' ||
                   count(*) filter (where content = 'journal de Ben' and user_id = '${BEN}') from public.activity`),
      "0|1|1",
    );
    assert.equal((await data.supabaseBootstrapData(ben)).applications.length, 2); // la sienne + son ajout manuel
  });

  it("la file LLM d'un autre compte part vers l'API, jamais vers le Mac de Ben", async () => {
    const { data: job, error } = await alice.rpc("llm_job_enqueue", { p_kind: "rescore", p_payload: { reason: "onboarding" } });
    assert.equal(error, null);
    assert.deepEqual([(job as { backend: string }).backend, (job as { user_id: string }).user_id], ["sdk", ALICE]);
    // `score` note le scan du jour, ingéré au nom de Ben : jamais pour un autre compte.
    for (const kind of ["score", "apply_plan", "deadlines", "requirements"]) {
      const refused = await alice.rpc("llm_job_enqueue", { p_kind: kind, p_payload: {} });
      assert.match(refused.error?.message ?? "", /réservé au propriétaire/, kind);
    }
    const direct = await alice.from("llm_job").insert({ user_id: ALICE, kind: "rescore", backend: "claude-cli" });
    assert.notEqual(direct.error, null);
    assert.deepEqual((await data.supabaseBootstrapData(alice)).llmJobs.map((j) => j.kind), ["rescore"]);
    assert.deepEqual((await data.supabaseBootstrapData(ben)).llmJobs, []);
  });

  it("le recalcul du classement s'enfile pour tout compte, propriétaire compris, sans backend d'IA", async () => {
    const asked: Record<string, string> = {};
    for (const [sb, id] of [[alice, ALICE], [ben, BEN]] as const) {
      // `facts` (relire tout le catalogue) ne se demande pas d'ici : la base le jette.
      const { data: job, error } = await sb.rpc("llm_job_enqueue", { p_kind: "rerank", p_payload: { reason: "profile_changed", facts: true } });
      assert.equal(error, null);
      const row = job as { id: string; backend: string; user_id: string; payload: unknown };
      assert.deepEqual([row.backend, row.user_id, row.payload], ["none", id, { reason: "profile_changed" }]);
      asked[id] = row.id;
    }
    // Ce que Réglages relit pour suivre le recalcul : son job, jamais celui d'un autre.
    const mine = await data.readLlmJob(alice, asked[ALICE]);
    assert.deepEqual([mine?.kind, mine?.backend, mine?.status], ["rerank", "none", "queued"]);
    assert.equal(await data.readLlmJob(alice, asked[BEN]), null);
    assert.deepEqual((await data.supabaseBootstrapData(alice)).llmJobs.map((j) => j.kind).sort(), ["rerank", "rescore"]);
  });

  it("un visiteur sans session ne lit rien et n'appelle rien", async () => {
    const anon = createClient(REST!, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
    for (const table of ["my_opportunity", "opportunity", "opportunity_user", "application", "profile", "llm_job", "scrape_run"]) {
      const { data: rows, error } = await anon.from(table).select("*").limit(5);
      assert.ok(error !== null || (rows ?? []).length === 0, table);
    }
    for (const fn of ["kairo_is_owner", "catalog_last_scan", "kairo_uid"]) {
      assert.notEqual((await anon.rpc(fn)).error, null, fn);
    }
  });
});
