/**
 * Test DIFFÉRENTIEL : la RPC SQL `inbox_view` / `inbox_counts` (migration 025)
 * rend exactement ce que rend la référence TypeScript (`buildInboxView`), sur les
 * mêmes lignes — pour une grille de réglages et un tirage aléatoire à graine.
 *
 * Base de RÉPÉTITION uniquement (jamais la prod) :
 *   cd scraper && ./tests/pg/embedded.sh up
 *   cd app && KAIRO_TEST_DB_URL=postgresql://postgres@127.0.0.1:54329/postgres npm test
 * Sans KAIRO_TEST_DB_URL le test est sauté. Table `opportunity` vide → le jeu
 * synthétique y est semé (et retiré à la fin) ; sinon les lignes présentes servent
 * (une copie de vraies données, par exemple).
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { describe, it, before, after } from "node:test";
import { fixtureRows, FIXTURE_LAST_VISIT, FIXTURE_TODAY, rng } from "./inbox-fixture.mts";

const { toOpportunity } = await import("../data");
const { buildInboxView, RELEVANT_TIER_IDS, sourceKey } = await import("../inbox-view");
const { DEFAULT_COLLAPSED } = await import("../inbox");
const { countByTier } = await import("../inbox");
type Query = import("../inbox-view").InboxQuery;
type Win = import("../inbox-view").InboxWindow;
type Row = import("../data").OpportunityRow;
type Opportunity = import("../types").Opportunity;

const URL = process.env.KAIRO_TEST_DB_URL;
const DB_SPACE = { stages: "internship", jobs: "job", programmes: "program" } as const;
const COLUMNS =
  "id,space,kind,title,company,location,remote,url,salary_min,salary_max,currency,source,posted_at,deadline,starts_at,ends_at,score,score_reason,scraped_at";

function psql(sql: string): string {
  // Le SQL passe par l'entrée standard : en argument, le jeu d'essai dépasse la
  // taille maximale d'un argument sous Linux (E2BIG en CI).
  return execFileSync("psql", [URL!, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-f", "-"], {
    input: sql,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    // Comme en production (base et PostgREST en UTC) : les horodatages sortent en
    // « +00:00 », le format que l'app compare et trie comme des chaînes.
    env: { ...process.env, PGTZ: "UTC" },
  }).trim();
}
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;
const arr = (list: string[] | null, type: string) => (list === null ? "null" : `array[${list.map(lit).join(",")}]::${type}[]`);

function sqlView(q: Query, win: Win) {
  const out = JSON.parse(
    psql(`select public.inbox_view(
      p_space => ${lit(DB_SPACE[q.space])}, p_today => ${lit(q.today)}::date, p_last_visit => ${lit(q.lastVisitAt)}::timestamptz,
      p_sort => ${lit(q.sort)}, p_group => ${lit(q.group)}, p_tiers => ${arr(q.tiers, "text")},
      p_kinds => ${arr(q.kinds, "text")}, p_sources => ${arr(q.sources, "text")}, p_due => ${lit(q.due)},
      p_only_new => ${q.onlyNew}, p_only_ids => ${arr(q.onlyIds, "uuid")}, p_collapsed => ${arr(q.collapsed, "text")},
      p_offset => ${win.offset}, p_limit => ${win.limit})`),
  );
  return { ...out, rows: (out.rows as Row[]).map(toOpportunity) };
}

/** Compare en disant OÙ ça diverge (une égalité profonde sur 120 lignes est illisible). */
function assertSameView(actual: ReturnType<typeof sqlView>, expected: ReturnType<typeof buildInboxView>, label: string) {
  const { rows: aRows, groups: aGroups, ...aRest } = actual;
  const { rows: eRows, groups: eGroups, ...eRest } = expected;
  assert.deepEqual(aRest, eRest, `${label} — compteurs`);
  assert.deepEqual(aGroups, eGroups, `${label} — groupes`);
  assert.deepEqual(aRows.map((o: Opportunity) => o.id), eRows.map((o) => o.id), `${label} — ordre des lignes`);
  assert.deepEqual(aRows, eRows, `${label} — contenu des lignes`);
}

describe("inbox_view (SQL) = buildInboxView (TypeScript)", { skip: URL ? false : "KAIRO_TEST_DB_URL absent" }, () => {
  let seeded = false;
  const bySpace = new Map<string, Opportunity[]>();

  before(() => {
    if (psql("select count(*) from public.opportunity") === "0") {
      const rows = fixtureRows();
      const doc = JSON.stringify(rows).replace(/'/g, "''");
      psql(`insert into public.opportunity (${COLUMNS}, dedupe_hash)
            select ${COLUMNS.split(",").map((c) => `r.${c}`).join(", ")}, r.id::text
            from jsonb_to_recordset('${doc}'::jsonb) as r(id uuid, space text, kind text, title text, company text, location text,
              remote boolean, url text, salary_min int, salary_max int, currency text, source text, posted_at date, deadline date,
              starts_at date, ends_at date, score int, score_reason text, scraped_at timestamptz)`);
      // Quelques candidatures : ces lignes doivent sortir de la boîte.
      psql(`insert into public.application (opportunity_id, status)
            select id, case when row_number() over (order by id) % 2 = 0 then 'saved' else 'ignored' end
            from public.opportunity order by id limit 25`);
      seeded = true;
    }
    for (const space of Object.values(DB_SPACE)) {
      const json = psql(`select coalesce(json_agg(t), '[]') from (
        select ${COLUMNS} from public.opportunity o
        where o.space = ${lit(space)} and not exists (select 1 from public.application a where a.opportunity_id = o.id)) t`);
      bySpace.set(space, (JSON.parse(json) as Row[]).map(toOpportunity));
    }
  });

  after(() => {
    if (seeded) psql("truncate public.opportunity cascade");
  });

  const spaces = ["stages", "jobs", "programmes"] as const;
  const sorts = ["score", "due", "fresh"] as const;
  const groups = ["tier", "due", "age", "company", "location", "none"] as const;
  const base = (space: Query["space"]): Query => ({
    space, sort: "score", group: "tier", tiers: RELEVANT_TIER_IDS, kinds: null, sources: null, due: "all",
    onlyNew: false, onlyIds: null, collapsed: DEFAULT_COLLAPSED, today: FIXTURE_TODAY, lastVisitAt: FIXTURE_LAST_VISIT,
  });
  const check = (q: Query, win: Win, label: string) => {
    const all = bySpace.get(DB_SPACE[q.space])!;
    assertSameView(sqlView(q, win), buildInboxView(all, q, win), `${label} ${JSON.stringify({ ...q, onlyIds: q.onlyIds?.length ?? null })} ${JSON.stringify(win)}`);
  };

  it("grille : espaces × tris × regroupements × repli × fenêtres", () => {
    for (const space of spaces)
      for (const sort of sorts)
        for (const group of groups)
          for (const collapsed of [DEFAULT_COLLAPSED, []])
            for (const win of [{ offset: 0, limit: 160 }, { offset: 160, limit: 120 }, { offset: 0, limit: 4 }])
              check({ ...base(space), sort, group, collapsed }, win, "grille");
  });

  it("tirage aléatoire : paliers, type, source, échéance, nouveaux, contacts, groupes repliés, jour de référence", () => {
    const r = rng(7);
    const pick = <T,>(list: readonly T[]): T => list[Math.floor(r() * list.length)];
    const tierSets = [RELEVANT_TIER_IDS, ["top"], ["good", "fair"], ["top", "great", "good", "fair", "weak", "dropped", "unscored"], ["dropped"], ["unscored", "weak"]] as Query["tiers"][];
    for (let i = 0; i < 260; i++) {
      const space = pick(spaces);
      const all = bySpace.get(DB_SPACE[space])!;
      const group = pick(groups);
      const sort = pick(sorts);
      const today = pick([FIXTURE_TODAY, FIXTURE_TODAY, "2026-09-20", "2026-10-12"]);
      const lastVisitAt = pick([FIXTURE_LAST_VISIT, "2026-09-24T00:00:00.000Z", "2026-09-01T00:00:00.000Z", "2026-10-02T00:00:00.000Z"]);
      const q: Query = { ...base(space), sort, group, today, lastVisitAt, tiers: pick(tierSets), due: pick(["all", "all", "known", "7d", "30d", "none"] as const), onlyNew: r() < 0.25 };
      if (all.length && r() < 0.3) q.kinds = [pick(all).kind];
      if (all.length && r() < 0.3) q.sources = Array.from(new Set([sourceKey(pick(all).source), sourceKey(pick(all).source)]));
      if (all.length && r() < 0.2) q.onlyIds = Array.from({ length: 40 }, () => pick(all).id);
      // Groupes repliés : les défauts, aucun, ou des groupes réellement présents (entreprise, lieu…).
      const present = buildInboxView(all, { ...q, collapsed: [] }, { offset: 0, limit: 100000 }).groups.map((g) => g.key);
      q.collapsed = pick([DEFAULT_COLLAPSED, [], present.filter(() => r() < 0.3), present.slice(0, 2)]);
      check(q, pick([{ offset: 0, limit: 160 }, { offset: 0, limit: 1 }, { offset: 40, limit: 60 }, { offset: 0, limit: 100000 }, { offset: 5000, limit: 50 }]), `tirage ${i}`);
    }
  });

  it("inbox_counts : effectifs par espace et par palier, nouveaux pertinents", () => {
    for (const lastVisitAt of [FIXTURE_LAST_VISIT, "2026-09-01T00:00:00.000Z"]) {
      const counts = JSON.parse(psql(`select public.inbox_counts(${lit(lastVisitAt)}::timestamptz)`));
      for (const space of Object.values(DB_SPACE)) {
        const all = bySpace.get(space)!;
        if (all.length === 0) continue;
        const expected = { ...countByTier(all), fresh: all.filter((o) => o.score !== null && o.score > 0 && o.scrapedAt > lastVisitAt).length };
        assert.deepEqual(counts[space], expected, `inbox_counts ${space} ${lastVisitAt}`);
      }
    }
  });
});
