/**
 * Test DIFFÉRENTIEL : `inbox_standing` (migration 199) rend exactement ce que rend la référence
 * TypeScript `applyStandingOf` (lib/apply-standing.ts) sur les mêmes lignes, lues SOUS LA RLS du
 * compte — deux comptes, un tirage à graine (firmes et alias du catalogue, Réseau, règles de
 * chaque forme, candidatures à toutes les étapes, délais notés), plusieurs jours de référence.
 * Plus les miroirs SQL des règles pures (`kairo_offer_platform`, `kairo_post_key`…) contre les
 * fonctions de l'app, sur les mêmes jeux d'essai.
 *
 * Base de RÉPÉTITION uniquement (jamais la prod) :
 *   cd scraper && ./tests/pg/embedded.sh up
 *   cd app && KAIRO_TEST_DB_URL=postgresql://postgres@127.0.0.1:54329/postgres npm test
 *
 * Les offres du tirage sont PRIVÉES à chaque compte de test (`added_by`) : le test de l'Inbox,
 * qui peut tourner en même temps sur la même base, ne les voit pas. Tout est retiré à la fin.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import { rng } from "./inbox-fixture.mts";

const { applyStandingOf, samePosting, windowStart } = await import("../apply-standing");
const { aggregatorOf, platformOfOffer, accountRequired } = await import("../ats");
const { addWait, postKey } = await import("../company-history");
const { isOfficialUrl } = await import("../official-form");
type Sources = import("../apply-standing").StandingSources;

const URL = process.env.KAIRO_TEST_DB_URL;
const A = "0a0a0a0a-0000-4000-8000-0000000000a1";
const B = "0b0b0b0b-0000-4000-8000-0000000000b2";
const CONSUMER_OFFER = "0a0a0a0a-0000-4000-8000-00000000c202";
const TAG = "apply-standing-test";

function psql(sql: string, as?: string): string {
  const session = as ? `set request.jwt.claims to '${JSON.stringify({ sub: as, role: "authenticated" })}'; set role authenticated;\n` : "";
  return execFileSync("psql", [URL!, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-f", "-"], {
    input: session + sql,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, PGTZ: "UTC" },
  }).trim();
}
const lit = (v: string | null) => (v === null ? "null" : `'${v.replace(/'/g, "''")}'`);
const json = <T,>(sql: string, as?: string): T => JSON.parse(psql(`select coalesce((${sql})::text, 'null')`, as)) as T;

// --------------------------------------------------------------------------------------------
// Le tirage
// --------------------------------------------------------------------------------------------
const COMPANIES = ["Zeta Capital", "Zeta Capital Securities", "ZETA CAPITAL LLC", "Orion Trading", "Orion Markets", "Nimbus", "Kappa Bank", "K.B. Holdings", "Lumen AI", "Lumen", ""];
const TITLES = ["Quant Researcher Intern", "Quant Researcher Intern 2027", "Software Engineer Intern (m/f/d)", "Software Engineer Intern", "Trading Intern, London", "Trader"];
const URLS = [
  "https://boards.greenhouse.io/zeta/jobs/1", "https://www.linkedin.com/jobs/view/123", "https://uk.indeed.com/viewjob?jk=1",
  "https://zeta.wd5.myworkdayjobs.com/en-US/careers/job/1", "https://careers-orion.icims.com/jobs/1/job",
  "https://kappa.taleo.net/careersection/2/jobdetail.ftl?job=1", "https://jpmc.fa.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX/job/1",
  "http://nimbus.example.com/jobs/1", "https://jobs.lever.co./x/1", null, "not a url", "https://user@evil.example.com/x",
  "https://fr.linkedin.com./jobs/view/9", "https://mlp.eightfold.ai/careers/job/1", "https://lumen.example.com:8443/jobs/2",
];
const SOURCES = ["custom:manual", "ats:greenhouse:zeta", "ats:workday:zeta", "linkedin", "ats:taleo:kappa", "ats:unknown:x", "ats:greenhouse:"];
const QF = "If you have completed an online assessment for a quant role at any Orion office in the past 8 months, you are not eligible to reapply.";
const QL = "Candidates may apply to a maximum of two positions across Zeta Capital and its affiliates.";
const POLICIES: { firm: string; rule: string; max?: number; period?: string; cooldown?: string; reapply_on?: string; scope: string; quote: string; kind: string; verified: boolean }[] = [
  { firm: "Zeta Capital", rule: "limit", max: 2, scope: "firm", quote: QL, kind: "careers", verified: true },
  { firm: "Zeta Capital Securities", rule: "after_rejection", cooldown: "P6M", scope: "post", quote: "You may not reapply to the same role within 6 months of a rejection.", kind: "posting", verified: true },
  { firm: "Orion Trading", rule: "after_test", cooldown: "P8M", scope: "family", quote: QF, kind: "posting", verified: true },
  { firm: "Nimbus", rule: "limit", max: 1, period: "P30D", scope: "firm", quote: "We can only consider one application in 30 days.", kind: "careers", verified: true },
  { firm: "Nimbus", rule: "after_rejection", reapply_on: "2026-09-01", scope: "post", quote: "If you were not selected for this position, you may reapply when the next season begins in September 2026.", kind: "posting", verified: true },
  { firm: "Kappa Bank", rule: "after_rejection", scope: "firm", quote: "You can submit a new application in future program years.", kind: "careers", verified: true },
  { firm: "Kappa Bank", rule: "after_application", cooldown: "P90D", scope: "post", quote: "You must wait 90 days before re-applying for the same job.", kind: "careers", verified: true },
  { firm: "K.B. Holdings", rule: "limit", max: 3, period: "P1Y", scope: "firm", quote: "You may submit up to three applications per year.", kind: "careers", verified: true },
  { firm: "Lumen AI", rule: "limit", max: 1, period: "cycle", scope: "firm", quote: "One application per candidate per recruitment cycle.", kind: "careers", verified: false },
];
const STEPS = [null, "", "sent", "oa", "oa_done", "rejected", "ghosted", "offer", "tech_interview", "wishlist", "ignored", "prep_drafted", "phone_screen", "replied"];
const STATUSES = ["saved", "applied", "interview", "rejected", "ghosted", "offer", "ignored", "followed_up"];
const EVENT_STEPS = ["sent", "oa", "oa_done", "rejected", "tech_interview", "phone_screen", "replied"];
const TODAYS = ["2026-11-04", "2026-03-15", "2027-02-01", "2026-08-31"];

function day(r: () => number): string {
  const t = Date.UTC(2025, 8, 1) + Math.floor(r() * 450) * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}
function uuid(r: () => number): string {
  const h = () => Math.floor(r() * 16).toString(16);
  const s = Array.from({ length: 32 }, h).join("");
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-4${s.slice(13, 16)}-8${s.slice(17, 20)}-${s.slice(20, 32)}`;
}

function seed(user: string, r: () => number): void {
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(r() * list.length)];
  const offers: string[] = [];
  const sql: string[] = [];
  for (let i = 0; i < 70; i++) {
    const id = uuid(r);
    const company = pick(COMPANIES);
    const title = pick(TITLES);
    const family = company.startsWith("Orion") && r() < 0.6;
    const limit = company.startsWith("Zeta") && r() < 0.3;
    const description = `About the role. ${family ? QF : ""} ${limit ? QL : ""} More.`;
    const dup = offers.length > 0 && r() < 0.25 ? pick(offers) : null;
    sql.push(`insert into public.opportunity (id, dedupe_hash, space, kind, title, company, location, url, source, description, added_by, scraped_at, duplicate_of,
                reapply_wait, reapply_quote, apply_limit, apply_limit_quote)
              values ('${id}', '${TAG}:${id}', 'internship', 'internship', ${lit(title)}, ${lit(company)}, 'London', ${lit(pick(URLS))}, ${lit(pick(SOURCES))},
                ${lit(description)}, '${user}', '${day(r)}T0${Math.floor(r() * 9)}:00:00Z', ${dup ? `'${dup}'` : "null"},
                ${family ? "'P8M'" : "null"}, ${family ? lit(QF) : "null"}, ${limit ? "2" : "null"}, ${limit ? lit(QL) : "null"});`);
    offers.push(id);
    if (r() < 0.6) {
      const app = uuid(r);
      const opt = <T,>(v: T, p = 0.5): T | null => (r() < p ? v : null);
      sql.push(`insert into public.application (id, user_id, opportunity_id, status, current_step, apply_status, applied_at, submitted_at, last_contact_at)
                values ('${app}', '${user}', '${id}', ${lit(pick(STATUSES))}, ${lit(pick(STEPS))}, ${lit(opt(pick(["submitted", "drafted"]), 0.3))},
                  ${lit(opt(day(r)))}, ${lit(opt(`${day(r)}T22:30:00Z`, 0.2))}, ${lit(opt(day(r)))});`);
      const n = Math.floor(r() * 4);
      for (let k = 0; k < n; k++) {
        sql.push(`insert into public.application_event (application_id, user_id, step, occurred_at, source)
                  values ('${app}', '${user}', ${lit(pick(EVENT_STEPS))}, '${day(r)}T${10 + k}:00:00Z', 'manual');`);
      }
    }
  }
  psql(sql.join("\n"));
}

function sources(user: string, ids: string[], today: string): Sources {
  const idList = `array[${ids.map((i) => `'${i}'`).join(",")}]::uuid[]`;
  return {
    offers: json(`select json_agg(t) from (select o.id, o.company, o.title, o.url, o.source, o.duplicate_of, o.apply_limit_quote, o.reapply_quote,
                   ou.rank_flags from public.opportunity o left join public.opportunity_user ou on ou.opportunity_id = o.id and ou.user_id = auth.uid()
                   where o.id = any(${idList})) t`, user) ?? [],
    copies: json(`select json_agg(t) from (select id, url, source, duplicate_of, scraped_at from public.opportunity
                   where id in (select duplicate_of from public.opportunity where id = any(${idList})) or duplicate_of = any(${idList})) t`, user) ?? [],
    applications: json(`select json_agg(t) from (select a.id, a.opportunity_id, a.status, a.current_step, a.apply_status, a.applied_at,
                   a.submitted_at, a.last_contact_at, a.updated_at, a.dossier, o.company, o.title, o.apply_limit_quote, o.reapply_quote
                   from public.application a join public.opportunity o on o.id = a.opportunity_id where a.user_id = auth.uid()) t`, user) ?? [],
    events: json(`select json_agg(t) from (select application_id, step, occurred_at from public.application_event where user_id = auth.uid()) t`, user) ?? [],
    groups: json(`select json_agg(t) from public.kairo_company_groups() t`, user) ?? [],
    policies: json(`select json_agg(t) from (select id, firm_key, rule, max_applications, period, cooldown, reapply_on, scope, source_quote,
                   source_url, source_kind from public.company_apply_policy) t`, user) ?? [],
    reapplies: json(`select json_agg(t) from (select match_key, months, note, updated_at from public.company_reapply where user_id = auth.uid()) t`, user) ?? [],
    today,
  };
}

describe("inbox_standing (SQL) = applyStandingOf (TypeScript)", { skip: URL ? false : "KAIRO_TEST_DB_URL absent" }, () => {
  before(() => {
    psql(`update public.kairo_config set signup_open = true;
          insert into auth.users (id, email) values ('${A}', 'a-standing@example.com'), ('${B}', 'b-standing@example.com') on conflict (id) do nothing;
          update public.kairo_config set signup_open = false;
          insert into public.company_alias (alias, firm_name, source, match_key, firm_key) values
            ('Zeta Capital', 'Zeta Capital', 'top_firms', '', ''), ('Zeta Capital Securities', 'Zeta Capital', 'top_firms', '', ''),
            ('ZETA CAPITAL LLC', 'Zeta Capital', 'decision', '', ''), ('Kappa Bank', 'Kappa Bank', 'top_firms', '', ''),
            ('K.B. Holdings', 'Kappa Bank', 'top_firms', '', '')
          on conflict (match_key) do nothing;
          insert into reseau.organization (id, owner_id, name) values ('0a0a0a0a-0000-4000-8000-00000000f001', '${A}', 'Orion Trading');
          insert into reseau.organization_alias (organization_id, owner_id, alias) values ('0a0a0a0a-0000-4000-8000-00000000f001', '${A}', 'Orion Markets');
          insert into public.company_reapply (user_id, company, months, note) values
            ('${A}', 'Kappa Bank', 0, null), ('${A}', 'Orion Markets', 4, 'dit par la recruteuse'), ('${B}', 'Zeta Capital Securities', 3, null);`);
    psql(`select public.company_apply_policy_put(${lit(JSON.stringify(POLICIES.map((p) => ({
      firm_name: p.firm, rule: p.rule, max_applications: p.max ?? null, period: p.period ?? null, cooldown: p.cooldown ?? null,
      reapply_on: p.reapply_on ?? null, scope: p.scope, source_quote: p.quote, source_url: "https://example.com/careers/faq",
      source_kind: p.kind, verified: p.verified,
    }))))}::jsonb)`);
    const r = rng(1104);
    seed(A, r);
    seed(B, r);
    psql(`insert into public.opportunity (id, dedupe_hash, space, kind, title, company, location, url, source, added_by, scraped_at)
            values ('${CONSUMER_OFFER}', '${TAG}:consumer', 'internship', 'internship', 'Consumer mirror', 'Amazon',
              'Seattle, WA', 'https://www.amazon.jobs/en/jobs/202/intern', 'custom:manual', '${A}', '2026-11-06T12:00:00Z');
          insert into public.opportunity_user (user_id, opportunity_id, score, score_reason, rank_flags)
            values ('${A}', '${CONSUMER_OFFER}', 92, 'Stage pertinent.', array['geo:visa']);
          insert into public.opportunity_user (user_id, opportunity_id, rank_flags)
            select '${A}', id, array['geo:visa'] from public.opportunity where added_by = '${A}' order by id limit 1;
          update public.application set dossier = jsonb_build_object('fields', jsonb_build_array(
            jsonb_build_object('key', 'video', 'kind', 'unknown', 'required', true, 'expects', 'video')))
            where id = (select id from public.application where user_id = '${A}' order by id limit 1);`);
  });

  after(() => {
    psql(`delete from public.opportunity where dedupe_hash like '${TAG}:%';
          delete from public.company_apply_policy where source_url = 'https://example.com/careers/faq';
          delete from public.company_alias where firm_name in ('Zeta Capital', 'Kappa Bank');
          delete from auth.users where id in ('${A}', '${B}');`);
  });

  it("chaque compte, chaque jour de référence : mêmes marques, mêmes drapeaux, mêmes adresses", () => {
    let flagged = 0;
    let applied = 0;
    let visa = 0;
    let video = 0;
    for (const user of [A, B]) {
      const ids = (json<{ id: string }[]>(`select json_agg(t) from (select id from public.opportunity where added_by = '${user}') t`) ?? []).map((x) => x.id);
      assert.ok(ids.length > 50);
      for (const today of TODAYS) {
        const sql = json<Record<string, unknown>>(`select public.inbox_standing(array[${ids.map((i) => `'${i}'`).join(",")}]::uuid[], '${today}'::date)`, user);
        const ref = applyStandingOf(sources(user, ids, today));
        for (const id of ids) assert.deepEqual(sql[id], ref[id], `${user} ${today} ${id}`);
        flagged += Object.values(ref).filter((s) => s.flag).length;
        applied += Object.values(ref).filter((s) => s.appliedCompany).length;
        visa += Object.values(ref).filter((s) => s.badges?.visaRequired).length;
        video += Object.values(ref).filter((s) => s.badges?.videoRequired).length;
      }
    }
    // Le tirage exerce bien les règles (sinon la preuve ne prouverait rien).
    assert.ok(flagged > 20, `drapeaux : ${flagged}`);
    assert.ok(applied > 100, `déjà candidaté : ${applied}`);
    assert.ok(visa > 0, `visa : ${visa}`);
    assert.ok(video > 0, `vidéo : ${video}`);
  });

  it("une règle non vérifiée ne se voit pas ; le Réseau d'un compte ne joue pas pour l'autre", () => {
    const seen = json<{ n: number }>(`select json_build_object('n', count(*)) from public.company_apply_policy where firm_name = 'Lumen AI'`, A);
    assert.equal(seen.n, 0);
    const groupsA = json<{ match_key: string }[]>(`select json_agg(t) from public.kairo_company_groups() t`, A) ?? [];
    const groupsB = json<{ match_key: string }[]>(`select json_agg(t) from public.kairo_company_groups() t`, B) ?? [];
    assert.ok(groupsA.some((g) => g.match_key === "orion markets"));
    assert.ok(!groupsB.some((g) => g.match_key === "orion markets"));
  });

  it("inbox_queue appelle bien le wrapper 203", () => {
    const queue = json<{ rows: { id: string; standing?: { badges?: { visaRequired?: boolean } } }[] }>(
      `select public.inbox_queue('2026-11-07', 200)`, A);
    const consumer = queue.rows.find((row) => row.id === CONSUMER_OFFER);
    assert.ok(consumer, `offre témoin absente : ${JSON.stringify(queue.rows.map((row) => row.id))}`);
    assert.equal(consumer.standing?.badges?.visaRequired, true);
  });

  it("une copie directe et sa reprise sont la même annonce en SQL et en TypeScript", () => {
    const pairs = json<Array<{ a: string; ad: string | null; b: string; bd: string | null; same: boolean }>>(
      `select json_agg(json_build_object('a', a.id, 'ad', a.duplicate_of, 'b', b.id, 'bd', b.duplicate_of,
         'same', public.kairo_same_posting(a.id, b.id)))
       from public.opportunity a join public.opportunity b on b.id = a.duplicate_of
       where a.dedupe_hash like '${TAG}:%' limit 30`,
      A,
    );
    assert.ok(pairs.length > 0, "le tirage doit contenir des copies");
    for (const p of pairs) assert.equal(p.same, samePosting({ id: p.a, duplicate_of: p.ad }, { id: p.b, duplicate_of: p.bd }));
  });

  it("un refus sur la copie directe retire aussi la reprise de inbox_queue", () => {
    const direct = "0a0a0a0a-0000-4000-8000-00000000d001";
    const reprise = "0a0a0a0a-0000-4000-8000-00000000d002";
    const app = "0a0a0a0a-0000-4000-8000-00000000d003";
    psql(`insert into public.opportunity
      (id,dedupe_hash,space,kind,title,company,location,url,source,description,added_by,scraped_at,duplicate_of)
      values
      ('${direct}','${TAG}:direct','internship','internship','Quant Intern','Delta','London','https://delta.example/jobs/1','ats:greenhouse:delta','x','${A}',now(),null),
      ('${reprise}','${TAG}:reprise','internship','internship','Quant Intern','Delta','London','https://linkedin.com/jobs/view/1','linkedin','x','${A}',now(),'${direct}');
      insert into public.opportunity_user (user_id,opportunity_id,score,score_reason) values
        ('${A}','${direct}',90,'test'),('${A}','${reprise}',89,'test');
      insert into public.application (id,user_id,opportunity_id,status,current_step,applied_at)
        values ('${app}','${A}','${direct}','rejected','rejected','2026-10-01');`);
    const out = json<{ rows: Array<{ id: string }> }>(`select public.inbox_queue('2026-11-07', 200)`, A);
    assert.ok(!out.rows.some((r) => r.id === reprise), "la reprise d'une offre refusée ne doit pas revenir à candidater");
  });
});

describe("miroirs SQL des règles pures", { skip: URL ? false : "KAIRO_TEST_DB_URL absent" }, () => {
  const vectors = JSON.parse(readFileSync(new globalThis.URL("../fixtures/ats-vectors.json", import.meta.url), "utf8")) as {
    recognized: { url: string }[];
    none: string[];
    postings: { url: string }[];
  };
  const urls = [...URLS.filter((u): u is string => u !== null), ...vectors.recognized.map((v) => v.url), ...vectors.none, ...vectors.postings.map((v) => v.url),
    "https://www.linkedin.com/jobs/view/1", "https://LINKEDIN.com/x", "https://lnkd.in/abc", "https://www.indeed.co.uk/x", "https://indeed.fr/x",
    "https://www.amazon.jobs/en/jobs/123/intern", "HTTPS://Jobs.Lever.co/acme/1", "https://a.b.com:8443/x", "https://localhost/x", "https:///x", " https://jobs.lever.co/x "];

  it("plateforme, agrégateur, adresse officielle, compte requis", () => {
    const sources = [null, "custom:manual", "ats:greenhouse:zeta", "ats:taleo:k", "ats:greenhouse:", "ats:nope:x", "linkedin"];
    const cases = sources.flatMap((source) => urls.map((url) => ({ source, url })));
    // Une seule requête pour tous les cas (un psql par cas : 17 s).
    const rows = `(values ${cases.map((c, i) => `(${i}, ${lit(c.source)}, ${lit(c.url)})`).join(", ")}) as v(i, source, url)`;
    const got = json<{ p: string | null; a: boolean; o: boolean; r: boolean }[]>(
      `select json_agg(json_build_object('p', public.kairo_offer_platform(source, url), 'a', public.kairo_is_aggregator(url),
         'o', public.kairo_is_official_url(url), 'r', public.kairo_account_required(public.kairo_offer_platform(source, url))) order by i)
       from ${rows}`);
    cases.forEach(({ source, url }, i) => {
      const platform = platformOfOffer({ source, url });
      assert.equal(got[i].p, platform, `plateforme ${source} ${url}`);
      assert.equal(got[i].r, accountRequired(platform), `compte requis ${source} ${url}`);
      if (/^https?:/i.test(url.trim())) assert.equal(got[i].a, aggregatorOf(url) !== null, `agrégateur ${url}`);
      assert.equal(got[i].o, isOfficialUrl(url), `officielle ${url}`);
    });
  });

  it("intitulé comparable, délais et fenêtres", () => {
    for (const title of [...TITLES, "Analyste H/F – Paris", "Développeur·se Junior (all genders) 2026", "SDE Intern, Summer 2027", "  ", "Ingénieur(e) 2027/2028"]) {
      assert.equal(json<string>(`select to_json(public.kairo_post_key(${lit(title)}))`), postKey(title), title);
    }
    for (const from of ["2026-01-31", "2026-02-28", "2024-02-29", "2026-10-14"]) {
      for (const wait of ["P90D", "P4W", "P1M", "P8M", "P1Y", "P12M"]) {
        assert.equal(json<string>(`select to_json(public.kairo_add_wait('${from}', '${wait}'))`), addWait(from, wait), `${from} + ${wait}`);
        assert.equal(json<string>(`select to_json(public.kairo_window_start('${from}', '${wait}'))`), windowStart(from, wait), `${from} - ${wait}`);
      }
      assert.equal(json<string>(`select to_json(public.kairo_window_start('${from}', 'cycle'))`), windowStart(from, "cycle"));
    }
  });
});
