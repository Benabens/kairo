/**
 * Base de test des ÉCRITURES (module B) : les fixtures de lecture + ce que font les fonctions et
 * déclencheurs SQL qu'appellent les outils d'écriture, rejoués en mémoire au plus près :
 *
 * - `kairo_has_access()` (140, paywall) et `kairo_is_owner()` ;
 * - `application_save` (032) : une candidature par offre, la première reste canonique ;
 * - `apply_job` (051) : statut posé à `queued`, un seul travail ouvert par candidature (23505),
 *   `apply_job_cancel` seulement tant qu'il est en file ;
 * - `llm_job_enqueue('apply_plan')` (100) : propriétaire seulement, un job ouvert par type ;
 * - `mcp_task` (186) et `mcp_undo` (201) : présentes ou absentes (base sans la migration) ;
 * - offres privées (095) : l'insertion dans `opportunity` apparaît dans `my_opportunity`, et
 *   `kairo_find_offer_by_url` (096) retrouve une annonce par son adresse sans suivi ni casse.
 *
 * La RLS n'est pas simulée (un seul compte ici) : elle est prouvée par le test SQL de la 186 et
 * par ceux de l'app. Ce banc prouve la logique des outils : ce qui est écrit, quand, et combien de fois.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { createFakeClient, type FakeDb, type FakeDbError } from "./fake-supabase.js";
import { buildFixtures } from "./fixtures.js";

export interface WriteDbOptions {
  access?: boolean;
  owner?: boolean;
  /** Base sans la migration 186 : `mcp_task` n'existe pas (PostgREST `PGRST205`). */
  withoutTaskTable?: boolean;
  /** Base sans la migration 201 : `mcp_undo` n'existe pas (les écritures rendent `annulation: null`). */
  withoutUndoTable?: boolean;
  /** Appelé à chaque `kairo_has_access()` : simule ce qui se passe ENTRE la lecture et l'écriture. */
  onAccessCheck?(db: FakeDb): void;
  /** Tables absentes de la base (migration pas encore appliquée) : PostgREST répond `PGRST205`. */
  withoutTables?: string[];
  /** Refus en plus, après ceux du banc (déclencheurs d'une migration : `skill_post_source_one`…). */
  fault?(op: string, table: string, payload: unknown, db: FakeDb): FakeDbError | undefined;
  /** Fonctions SQL en plus (lectures de la phase 5b : `company_open_offers`…), à côté de celles d'écriture. */
  rpc?: Record<string, (args: Record<string, unknown>, db: FakeDb) => unknown>;
}

export interface WriteDb {
  db: FakeDb;
  client: SupabaseClient;
  /** Change le paywall en cours de route (abonnement résilié entre deux appels…). */
  setAccess(on: boolean): void;
}

const OPEN = new Set(["queued", "running"]);

/** Clé d'annonce grossière d'une adresse (la vraie est `kairo_url_key`, 096) : hôte sans www, chemin sans `/` final. */
function urlKey(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    return `${u.hostname.replace(/^www\./, "").toLowerCase()}${u.pathname.replace(/\/+$/, "").toLowerCase()}`;
  } catch {
    return null;
  }
}

export function writeDb(today: string, opts: WriteDbOptions = {}): WriteDb {
  const db = buildFixtures(today);
  db.application = db.application.map((a) => ({ apply_status: null, apply_error: null, ...a }));
  db.activity = [];
  db.apply_job = [];
  db.llm_job = [];
  if (!opts.withoutTaskTable) db.mcp_task = [];
  if (!opts.withoutUndoTable) db.mcp_undo = [];
  let access = opts.access ?? true;
  const owner = opts.owner ?? false;
  const now = () => new Date().toISOString();

  const client = createFakeClient(db, {
    now,
    cascade: {
      application: [{ table: "activity", column: "application_id" }],
      opportunity: [
        { table: "application", column: "opportunity_id" },
        { table: "my_opportunity", column: "id" },
      ],
    },
    rpc: {
      ...opts.rpc,
      kairo_has_access: () => {
        opts.onAccessCheck?.(db);
        return access;
      },
      kairo_is_owner: () => owner,
      kairo_find_offer_by_url: (args) => {
        const key = urlKey(args.p_url);
        const hit = key ? db.my_opportunity.find((o) => urlKey(o.url) === key) : undefined;
        return hit ? String(hit.id) : null;
      },
      application_save: (args) => {
        const row = args.p_row as Record<string, unknown>;
        const existing = db.application.find((a) => a.opportunity_id === row.opportunity_id);
        if (existing && existing.id !== row.id) return [existing];
        if (!access) return { error: { code: "42501", message: 'new row violates row-level security policy "paywall"' } };
        const saved = { created_at: now(), ...row, updated_at: now() };
        db.application.push(saved);
        return [saved];
      },
      llm_job_enqueue: (args) => {
        if (!owner) return { error: { code: "P0001", message: "llm_job_enqueue : type de job réservé au propriétaire (apply_plan)" } };
        const open = db.llm_job.find((j) => j.kind === args.p_kind && ["queued", "waiting", "running"].includes(String(j.status)));
        if (open) return open;
        const job = {
          id: globalThis.crypto.randomUUID(),
          kind: args.p_kind,
          payload: args.p_payload,
          status: "queued",
          last_error: null,
          created_at: now(),
          started_at: null,
          finished_at: null,
        };
        db.llm_job.push(job);
        return job;
      },
      apply_job_cancel: (args) => {
        const job = db.apply_job.find((j) => j.id === args.p_job);
        if (job?.status !== "queued") return false;
        job.status = "cancelled";
        job.finished_at = now();
        return true;
      },
    },
    fault(op, table, payload, base): FakeDbError | undefined {
      if (table === "mcp_task" && opts.withoutTaskTable) {
        return { code: "PGRST205", message: "Could not find the table 'public.mcp_task' in the schema cache" };
      }
      if (table === "mcp_undo" && opts.withoutUndoTable) {
        return { code: "PGRST205", message: "Could not find the table 'public.mcp_undo' in the schema cache" };
      }
      if (opts.withoutTables?.includes(table)) {
        return { code: "PGRST205", message: `Could not find the table 'public.${table}' in the schema cache` };
      }
      if (!access && op !== "select" && op !== "rpc" && table !== "mcp_task") {
        return { code: "42501", message: 'new row violates row-level security policy "paywall"' };
      }
      if (table === "mcp_undo" && op === "insert") {
        // Déclencheur `mcp_undo_guard` (201) : la base pose les dates, 7 jours au plus.
        for (const r of payload as Record<string, unknown>[]) {
          Object.assign(r, { expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString(), undone_at: null, outcome: null });
        }
      }
      if (table === "opportunity" && op === "insert") {
        // Offre privée (095) : visible du compte par `my_opportunity`, sans note ni retrait.
        for (const r of payload as Record<string, unknown>[]) {
          if (base.opportunity?.some((o) => o.id === r.id)) continue; // 23505 posé par l'insertion
          base.my_opportunity.push({ score: null, score_reason: null, expired_at: null, description: null, deadline: null, ...r });
        }
      }
      if (table === "apply_job" && op === "insert") {
        // Déclencheur `apply_job_guard` : la base pose le statut ; index `apply_job_one_active`.
        for (const r of payload as Record<string, unknown>[]) {
          Object.assign(r, { status: "queued", message: null, result: null, started_at: null, finished_at: null });
          if (base.apply_job.some((j) => j.application_id === r.application_id && OPEN.has(String(j.status)))) {
            return { code: "23505", message: 'duplicate key value violates unique constraint "apply_job_one_active"' };
          }
        }
      }
      return opts.fault?.(op, table, payload, base);
    },
  }) as unknown as SupabaseClient;

  return {
    db,
    client,
    setAccess(on) {
      access = on;
    },
  };
}

/** Réponse d'élicitation « oui » / « non » telle que le client la renvoie. */
export const YES = { action: "accept", content: { confirmer: true } } as const;
export const NO = { action: "decline" } as const;
