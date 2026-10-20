/**
 * Faux client Supabase pour les tests : un moteur de filtre en mémoire qui comprend le sous-
 * ensemble du query-builder PostgREST utilisé par `kairo/queries.ts` (eq, neq, gte, lte, is, not,
 * ilike, or, order, limit, maybeSingle, l'embed `alias:table!fk(colonnes)`). Pas une maquette
 * d'appels : les filtres sont vraiment appliqués aux fixtures, pour exercer la même logique que
 * la vraie requête enverrait à Postgres.
 */

export type FakeDb = Record<string, Record<string, unknown>[]>;

type Row = Record<string, unknown>;
type OrderSpec = { col: string; ascending: boolean };
type EmbedSpec = { alias: string; table: string; fkCol: string };

function escapeRegex(c: string): string {
  return c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Motif `ilike` (`%`, `_`, échappés en `\%`/`\_`) → expression régulière insensible à la casse. */
function likePatternToRegex(pattern: string): RegExp {
  let out = "";
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === "\\" && i + 1 < pattern.length) {
      out += escapeRegex(pattern[++i]);
      continue;
    }
    if (c === "%") {
      out += ".*";
      continue;
    }
    if (c === "_") {
      out += ".";
      continue;
    }
    out += escapeRegex(c);
  }
  return new RegExp(`^${out}$`, "is");
}

/** `title.ilike."%mot%",company.ilike."%mot%"` → [{col, pattern}] (comme construit par `.or()`). */
function parseOrExpr(expr: string): { col: string; pattern: string }[] {
  return expr.split(",").map((piece) => {
    const firstDot = piece.indexOf(".");
    const secondDot = piece.indexOf(".", firstDot + 1);
    const col = piece.slice(0, firstDot);
    const raw = piece.slice(secondDot + 1);
    const unquoted = raw.startsWith('"') && raw.endsWith('"') ? raw.slice(1, -1) : raw;
    return { col, pattern: unquoted.replace(/\\(.)/g, "$1") };
  });
}

/** `alias:table!fkCol(colonnes)` → la jointure à simuler (seule forme utilisée par le repo). */
function parseEmbed(cols: string): EmbedSpec | null {
  const m = cols.match(/(\w+):(\w+)!(\w+)\(/);
  return m ? { alias: m[1], table: m[2], fkCol: m[3] } : null;
}

/** Nulls toujours en fin, quel que soit le sens : suffisant pour les tris du repo (score, deadline). */
function compareValues(a: unknown, b: unknown, ascending: boolean): number {
  if (a === b) return 0;
  if (a === null || a === undefined) return 1;
  if (b === null || b === undefined) return -1;
  if (a < b) return ascending ? -1 : 1;
  return ascending ? 1 : -1;
}

class FakeQuery<T> implements PromiseLike<{ data: T | null; error: null }> {
  private filters: ((row: Row) => boolean)[] = [];
  private orderings: OrderSpec[] = [];
  private limitN: number | null = null;
  private single = false;
  private embed: EmbedSpec | null = null;

  constructor(
    private rows: Row[],
    private db: FakeDb,
  ) {}

  select(cols: string): this {
    this.embed = parseEmbed(cols);
    return this;
  }
  eq(col: string, val: unknown): this {
    this.filters.push((r) => r[col] === val);
    return this;
  }
  neq(col: string, val: unknown): this {
    this.filters.push((r) => r[col] !== val);
    return this;
  }
  gte(col: string, val: unknown): this {
    this.filters.push((r) => r[col] !== null && r[col] !== undefined && (r[col] as never) >= (val as never));
    return this;
  }
  lte(col: string, val: unknown): this {
    this.filters.push((r) => r[col] !== null && r[col] !== undefined && (r[col] as never) <= (val as never));
    return this;
  }
  is(col: string, val: unknown): this {
    this.filters.push((r) => (val === null ? r[col] === null || r[col] === undefined : r[col] === val));
    return this;
  }
  not(col: string, _op: string, val: unknown): this {
    this.filters.push((r) => !(val === null ? r[col] === null || r[col] === undefined : r[col] === val));
    return this;
  }
  ilike(col: string, pattern: string): this {
    const re = likePatternToRegex(pattern);
    this.filters.push((r) => typeof r[col] === "string" && re.test(r[col] as string));
    return this;
  }
  or(expr: string): this {
    const conds = parseOrExpr(expr);
    this.filters.push((r) => conds.some((c) => typeof r[c.col] === "string" && likePatternToRegex(c.pattern).test(r[c.col] as string)));
    return this;
  }
  order(col: string, opts?: { ascending?: boolean }): this {
    this.orderings.push({ col, ascending: opts?.ascending ?? true });
    return this;
  }
  limit(n: number): this {
    this.limitN = n;
    return this;
  }
  maybeSingle(): this {
    this.single = true;
    return this;
  }

  private materialize(): Row[] {
    let result = this.rows.filter((r) => this.filters.every((f) => f(r)));
    if (this.orderings.length > 0) {
      result = [...result].sort((a, b) => {
        for (const o of this.orderings) {
          const c = compareValues(a[o.col], b[o.col], o.ascending);
          if (c !== 0) return c;
        }
        return 0;
      });
    }
    if (this.limitN !== null) result = result.slice(0, this.limitN);
    if (this.embed) {
      const { alias, table, fkCol } = this.embed;
      result = result.map((r) => ({ ...r, [alias]: (this.db[table] ?? []).find((o) => o.id === r[fkCol]) ?? null }));
    }
    return result;
  }

  then<R1 = { data: T | null; error: null }, R2 = never>(
    onfulfilled?: ((value: { data: T | null; error: null }) => R1 | PromiseLike<R1>) | null,
    onrejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
  ): PromiseLike<R1 | R2> {
    const rows = this.materialize();
    const data = (this.single ? (rows[0] ?? null) : rows) as T | null;
    return Promise.resolve({ data, error: null }).then(onfulfilled ?? undefined, onrejected ?? undefined);
  }
}

/**
 * Client minimal exposant `.from(table)` — assez pour `kairo/queries.ts` (jamais écrit : v1 lecture
 * seule). Le cast en `SupabaseClient` est local aux tests.
 */
export function createFakeClient(db: FakeDb) {
  return {
    from(table: string) {
      return new FakeQuery(db[table] ?? [], db);
    },
  };
}
