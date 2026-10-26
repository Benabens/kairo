/**
 * Témoin de la migration 190 — la lecture groupée du shell (`shell_bundle`) et du Réseau
 * (`reseau_bundle`) rend EXACTEMENT la photo de l'ancien chemin (une requête PostgREST par table),
 * pour chaque compte, à travers un VRAI PostgREST (jeton signé → rôle `authenticated` + RLS).
 *
 * Le monde touche chaque lecture remplacée : candidatures (dossier, captures, offre retirée,
 * offre à délai de recandidature, offre privée), journal, étapes, scans (réservés au
 * propriétaire), file `llm_job` (dont des jobs écartés du shell), réglages du tableau, entreprises
 * en process, délais, échéances, cibles, entretiens, e-mails rattachés, et un Réseau (organisations,
 * contacts, groupes, rappels, liens offre ↔ contact). Ben est le propriétaire, Alice un autre
 * compte : chacun ne doit voir que le sien, identique par les deux chemins.
 *
 *   cd scraper && ./tests/pg/embedded.sh up && ./tests/pg/rest.sh up     # affiche les deux variables
 *   cd ../app && KAIRO_TEST_REST_URL=http://127.0.0.1:54380 \
 *     KAIRO_TEST_REST_DB_URL=postgresql://postgres@127.0.0.1:54329/kairo_rest \
 *     npx tsx --test src/lib/__tests__/shell-bundle-rest.test.mts
 *
 * Sauté sans ces deux variables. Jamais la prod : la base `kairo_rest` de rest.sh, vidée en partant.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, it } from "node:test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// `server-only` : marqueur du bundler de Next, neutralisé hors de lui (voir copilot-routes.test.mts).
const require = createRequire(import.meta.url);
const marker = require.resolve("server-only");
require.cache[marker] = { id: marker, filename: marker, loaded: true, exports: {} } as unknown as NodeJS.Module;

const REST = process.env.KAIRO_TEST_REST_URL;
const DB = process.env.KAIRO_TEST_REST_DB_URL;
const SECRET = process.env.KAIRO_TEST_JWT_SECRET ?? "kairo-local-test-secret-not-a-real-key-0123456789";
const BEN = "18142fb3-2c50-439b-b672-07f75ea2f332";
const ALICE = "a11ce000-0000-4000-8000-0000000b0b1e";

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
const reseau = REST ? await import("../reseau/server") : null;

function psql(sql: string): string {
  return execFileSync("psql", [DB!, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-f", "-"], {
    input: sql,
    encoding: "utf8",
    env: { ...process.env, PGTZ: "UTC" },
  }).trim();
}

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
  delete from public.company_reapply; delete from public.echeance; delete from public.company_target;
  delete from public.interview; delete from public.mail_message;
  delete from reseau.reminder; delete from reseau.person_group_member; delete from reseau.person_group;
  delete from reseau.person_organization; delete from reseau.person; delete from reseau.organization;
  delete from auth.users where id = '${ALICE}';`;

/** Mêmes données, ordre indifférent là où l'ancien chemin ne fixait aucun ordre. */
function canonical(value: unknown): unknown {
  const v = JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
  if (v && typeof v === "object" && "snapshot" in v) {
    const snap = v.snapshot as Record<string, unknown[]>;
    const byId = (a: unknown, b: unknown) => String((a as { id: string }).id).localeCompare(String((b as { id: string }).id));
    snap.reminders = [...snap.reminders].sort(byId);
    snap.contacts = (snap.contacts as { groupIds?: string[] }[]).map((c) => ({ ...c, groupIds: [...(c.groupIds ?? [])].sort() }));
    snap.groups = (snap.groups as { memberIds: string[] }[]).map((g) => ({ ...g, memberIds: [...g.memberIds].sort() }));
    v.opportunities = [...(v.opportunities as unknown[])].sort(byId);
  }
  return v;
}

describe("lecture groupée du shell (190) = ancien chemin", { skip: REST && DB ? false : "KAIRO_TEST_REST_URL / KAIRO_TEST_REST_DB_URL absents" }, () => {
  let ben: SupabaseClient;
  let alice: SupabaseClient;

  before(async () => {
    assert.match(REST!, /127\.0\.0\.1|localhost/, "passerelle locale seulement");
    assert.equal(psql("select to_regclass('kairo_test.applied') is not null"), "t", "base non créée par rest.sh");
    assert.equal(psql("select to_regprocedure('public.shell_bundle(timestamptz)') is not null"), "t", "migration 190 absente de kairo_rest");
    psql(`${CLEAN}
      update public.kairo_config set signup_open = true;
      insert into auth.users (id, email) values ('${ALICE}', 'alice-bundle@example.com');
      update public.kairo_config set signup_open = false;
      insert into public.profile (user_id, headline, keywords, onboarded_at) values
        ('${BEN}', 'Stage quant', '{quant,ml}', now()), ('${ALICE}', 'Data', '{data}', now());
      insert into public.scrape_run (started_at, finished_at, new_count, errors, source_metrics) values
        (now() - interval '3 hours', now() - interval '2 hours', 7, '[]', '{"coverage": {"boards": 3}, "per_board": {"x": 1}}'),
        (now() - interval '1 hour', now() - interval '30 minutes', 12, '["une erreur"]', '{}');`);
    const o = psql(`
      with o as (
        insert into public.opportunity (dedupe_hash, title, company, location, source, url, space, kind, owner_only, added_by, deadline, expired_at, expired_reason, reapply_wait, reapply_quote, description) values
          ('b-1', 'Quant Research Intern', 'Jane Street', 'London', 'ats:greenhouse:js', 'https://ex.test/1', 'internship', 'internship', false, null, current_date + 5, null, null, null, null, null),
          ('b-2', 'ML Intern', 'Mistral', 'Paris', 'ats:greenhouse:mi', 'https://ex.test/2', 'internship', 'internship', false, null, null, null, null, null, null, null),
          ('b-3', 'Retirée', 'Jane Street', 'NYC', 'ats:greenhouse:js', 'https://ex.test/3', 'internship', 'internship', false, null, null, now() - interval '2 days', 'http_gone', null, null, null),
          ('b-4', 'Délai annoncé', 'Citadel', 'Miami', 'custom:citadel', 'https://ex.test/4', 'job', 'job', false, null, null, null, null, 'P6M', 'Candidats refusés : six mois avant de repostuler.', 'Le poste. Candidats refusés : six mois avant de repostuler. Merci.'),
          ('b-5', 'Réservée', 'Meta', 'Zurich', 'linkedin', 'https://ex.test/5', 'internship', 'internship', true, null, null, null, null, null, null, null),
          ('b-6', 'Privée de Ben', 'Biosynex', 'Strasbourg', 'custom:manual', 'https://ex.test/6', 'internship', 'internship', false, '${BEN}', null, null, null, null, null, null),
          ('b-7', 'Privée d''Alice', 'Datadog', 'Paris', 'custom:manual', 'https://ex.test/7', 'job', 'job', false, '${ALICE}', null, null, null, null, null, null)
        returning id, dedupe_hash)
      select string_agg(id::text, ',' order by dedupe_hash) from o`).split(",");
    const [o1, o2, o3, o4, o5, o6, o7] = o;
    const apps = psql(`
      insert into public.opportunity_user (user_id, opportunity_id, score, score_reason) values
        ('${BEN}', '${o1}', 92, 'quant'), ('${BEN}', '${o2}', 71, 'ml'), ('${BEN}', '${o3}', 80, 'r'),
        ('${BEN}', '${o4}', 66, 'c'), ('${BEN}', '${o5}', 75, 'm'), ('${BEN}', '${o6}', 60, 'p'),
        ('${ALICE}', '${o1}', 40, 'a'), ('${ALICE}', '${o7}', 88, 'd');
      with a as (
        insert into public.application (user_id, opportunity_id, status, notes, apply_status, dossier, dossier_hash, captures, next_action, next_action_date) values
          ('${BEN}', '${o1}', 'applied', 'notes de Ben', 'drafted',
           '{"version": 1, "job": {"provider": "greenhouse", "board": "js", "gh_id": "1"}, "fields": [{"key": "q1", "label": "Prénom", "kind": "known", "required": true, "value": "Ben", "options": ["a", "b"]}], "page": {"relevé": true}, "hash": "h1"}',
           'h1', '["capture-1.png"]', 'Relancer', current_date + 2),
          ('${BEN}', '${o3}', 'saved', null, null, null, null, '[]', null, null),
          ('${BEN}', '${o4}', 'rejected', null, null, null, null, '[]', null, null),
          ('${ALICE}', '${o7}', 'saved', 'notes d''Alice', null, null, null, '[]', null, null)
        returning id, user_id, opportunity_id)
      select string_agg(id::text, ',' order by opportunity_id = '${o7}', opportunity_id = '${o4}', opportunity_id = '${o3}') from a`).split(",");
    const [benApp1, , benApp4, aliceApp] = apps;
    psql(`
      insert into public.activity (application_id, type, content, created_at) values
        ('${benApp1}', 'note', 'n1', now() - interval '3 days'), ('${benApp1}', 'status_change', 'n2', now() - interval '2 days'),
        ('${benApp4}', 'reply', 'n3', now() - interval '1 day'), ('${aliceApp}', 'note', 'n-alice', now());
      insert into public.application_event (application_id, step, occurred_at, source) values
        ('${benApp1}', 'sent', now() - interval '4 days', 'manual'), ('${benApp1}', 'oa', now() - interval '2 days', 'email'),
        ('${benApp4}', 'rejected', now() - interval '1 day', 'manual'), ('${aliceApp}', 'wishlist', now() - interval '5 hours', 'manual');
      insert into public.llm_job (user_id, kind, backend, status, created_at) values
        ('${BEN}', 'rescore', 'claude-cli', 'done', now() - interval '5 hours'),
        ('${BEN}', 'requirements', 'claude-cli', 'done', now() - interval '4 hours'),
        ('${BEN}', 'capture_extract', 'claude-cli', 'done', now() - interval '3 hours'),
        ('${BEN}', 'rerank', 'none', 'done', now() - interval '2 hours'),
        ('${ALICE}', 'rescore', 'sdk', 'done', now() - interval '1 hour');
      insert into public.pipeline_pref (user_id, prefs, updated_at) values ('${BEN}', '{"wip": {"replied": 5}}', now());
      insert into public.company_process (user_id, company, match_key, since, note) values ('${BEN}', 'Jane Street', public.company_key('Jane Street'), current_date - 3, 'en cours');
      insert into public.company_reapply (user_id, company, match_key, months, note) values ('${BEN}', 'Citadel', public.company_key('Citadel'), 6, null);
      insert into public.echeance (user_id, kind, title, company, timing, precision, due_day, source) values
        ('${BEN}', 'interview', 'Entretien Jane Street', 'Jane Street', 'at', 'day', current_date + 3, 'manual'),
        ('${BEN}', 'autre', 'Sans date', null, 'at', 'none', null, 'manual'),
        ('${ALICE}', 'test', 'Test Datadog', 'Datadog', 'at', 'day', current_date + 1, 'manual');
      insert into public.company_target (user_id, company, match_key, tier, position) values ('${BEN}', 'Jane Street', public.company_key('Jane Street'), 1, 0);
      insert into public.interview (user_id, company, kind, outcome, held_on, application_id) values
        ('${BEN}', 'Jane Street', 'technical', 'pending', current_date - 1, '${benApp1}'), ('${BEN}', 'Two Sigma', 'online_test', 'rejected', current_date - 20, null);
      insert into public.mail_message (user_id, channel, message_key, received_at, sender_domain, reading, fate, found_company, created_application) values
        ('${BEN}', 'gmail', repeat('a', 64), now() - interval '1 day', 'greenhouse.io', 'ack', 'noted', 'Jane Street', '${benApp1}');
    `);
    // Le Réseau : écrit sous la session de chacun (propriétaire posé par la base, alias canonique).
    psql(`
      set request.jwt.claims to '{"sub": "${BEN}", "role": "authenticated"}'; set role authenticated;
      with g as (insert into reseau.organization (name) values ('Jane Street'), ('Citadel') returning id, name),
           p as (insert into reseau.person (slug, first_name, last_contact_at) values ('paul', 'Paul', now() - interval '3 days'), ('lea', 'Léa', null) returning id, slug)
      insert into reseau.person_organization (person_id, org_id, relation_kind)
        select p.id, g.id, 'current' from p, g where (p.slug, g.name) in (('paul', 'Jane Street'), ('lea', 'Citadel'));
      insert into reseau.person_group (name, tone, position) values ('Quant', 'cyan', 0), ('Amis', 'green', 1);
      insert into reseau.person_group_member (group_id, person_id)
        select g.id, p.id from reseau.person_group g, reseau.person p;
      insert into reseau.reminder (person_id, kind, due_date, status) select id, 'follow_up', current_date + 7, 'pending' from reseau.person;
      reset role;
      set request.jwt.claims to '{"sub": "${ALICE}", "role": "authenticated"}'; set role authenticated;
      with g as (insert into reseau.organization (name) values ('Datadog') returning id),
           p as (insert into reseau.person (slug, first_name) values ('nina', 'Nina') returning id)
      insert into reseau.person_organization (person_id, org_id, relation_kind) select p.id, g.id, 'intern' from p, g;
      reset role;
      notify pgrst, 'reload schema';`);
    await new Promise((r) => setTimeout(r, 400));
    [ben, alice] = await Promise.all([signedIn(BEN, "abensur.benjamin@gmail.com"), signedIn(ALICE, "alice-bundle@example.com")]);
  });

  after(() => {
    if (REST && DB) psql(CLEAN);
  });

  for (const who of ["Ben", "Alice"] as const) {
    it(`${who} : la photo du shell est la même par les deux chemins`, async () => {
      const sb = who === "Ben" ? ben : alice;
      const user = { email: `${who.toLowerCase()}@example.com`, name: null };
      const bundled = await data.readShellBundle(sb);
      assert.ok(bundled, "la lecture groupée a répondu");
      const viaBundle = await data.supabaseBootstrapData(sb, user, bundled);
      const viaTables = await data.supabaseBootstrapData(sb, user, null);
      // Seul le seuil de « nouveau » diffère (calculé à l'instant de chaque lecture).
      viaBundle.lastVisitAt = viaTables.lastVisitAt;
      assert.deepEqual(viaBundle, viaTables);
      // Le monde touche bien chaque lecture (sinon le témoin ne prouverait rien).
      if (who === "Ben") {
        assert.equal(viaBundle.owner, true);
        assert.equal(viaBundle.applications.length, 3);
        assert.equal(viaBundle.applications.find((a) => a.dossier)?.dossier?.fields[0].label, "Prénom");
        assert.equal(viaBundle.runs.length, 2);
        assert.deepEqual(viaBundle.llmJobs.map((j) => j.kind).sort(), ["requirements", "rerank", "rescore"]);
        assert.equal(Object.keys(viaBundle.offerExpiries).length, 1);
        assert.equal(Object.keys(viaBundle.postingRules).length, 1);
        assert.equal(viaBundle.companyProcesses.length, 1);
        assert.equal(viaBundle.companyReapplies.length, 1);
        assert.equal(viaBundle.companyTargets.length, 1);
        assert.equal(viaBundle.echeances?.length, 2);
        assert.equal(viaBundle.interviewTraces.length, 2);
        assert.equal(Object.keys(viaBundle.foundMail).length, 1);
        assert.equal(viaBundle.events.length, 3);
        assert.equal(viaBundle.activities.length, 3);
      } else {
        assert.equal(viaBundle.owner, false);
        // Journal des scans : propriétaire seulement — un autre compte n'en voit que la date.
        assert.deepEqual(viaBundle.runs.map((r) => r.id), ["last-scan"]);
        assert.deepEqual(viaBundle.applications.map((a) => a.notes), ["notes d'Alice"]);
        assert.equal(viaBundle.echeances?.length, 1);
      }
    });

    it(`${who} : le Réseau est le même par les deux chemins`, async () => {
      const sb = who === "Ben" ? ben : alice;
      const viaBundle = await reseau!.readNetwork(sb);
      const viaTables = await reseau!.readNetwork(sb, { bundled: false });
      assert.deepEqual(canonical(viaBundle), canonical(viaTables));
      if (who === "Ben") {
        assert.ok(viaBundle.snapshot.links.length > 0, "des liens offre ↔ contact");
        assert.ok(viaBundle.opportunities.length > 0, "et leurs offres");
        assert.equal(viaBundle.snapshot.groups.length, 2);
        assert.equal(viaBundle.snapshot.reminders.length, 2);
      } else {
        assert.equal(viaBundle.snapshot.contacts.length, 1);
        assert.equal(viaBundle.snapshot.links.length, 1); // Datadog : son offre privée, son contact
      }
    });
  }

  it("un visiteur ne peut pas demander la lecture groupée", async () => {
    const sb = createClient(REST!, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
    const r = await sb.rpc("shell_bundle", { p_last_visit: new Date().toISOString() });
    assert.ok(r.error, "refusée à anon");
  });
});
