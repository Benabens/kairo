/**
 * Banc des écritures du Réseau (`ajouter_contact`, `modifier_contact`, `lier_contact`, `noter_echange`) :
 * le schéma `reseau` en mémoire, avec ce que la base fait d'elle-même et que les outils doivent voir :
 *
 * - `kairo_has_access()` (140) et le verrou RESTRICTIF `paywall` (toute écriture refusée sans abonnement) ;
 * - `person_owner_slug_idx` et `organization_owner_name_idx` (013) : un slug, un nom d'organisation par compte ;
 * - la preuve d'un lien (145) : `source_kind` posé par la base (citation → `note_capture`, sinon `saisie`),
 *   `note_capture` refusé sans citation ; type d'un lien : l'un des quatre, ou vide = « à préciser » (117) ;
 * - une candidature Optiver (`suivi` → `lier_contact` par `candidature_id`).
 *
 * Des SENTINELLES sont plantées dans les coordonnées et le résumé des fiches : elles ne doivent sortir
 * d'aucune sortie, d'aucun texte rendu, d'aucune question.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { fixedClock } from "../core/clock.js";
import { TEST_USER, testCtx } from "./context.js";
import { createFakeClient, type FakeDb, type FakeDbError } from "./fake-supabase.js";

export const RESEAU_TODAY = "2026-01-10";

export const P = {
  alice: "d1000000-0000-4000-8000-000000000001",
  alice2: "d1000000-0000-4000-8000-000000000002",
  tom: "d1000000-0000-4000-8000-000000000003",
  lea: "d1000000-0000-4000-8000-000000000004",
  sam: "d1000000-0000-4000-8000-000000000005",
} as const;
export const O = {
  optiver: "d2000000-0000-4000-8000-000000000001",
  acme: "d2000000-0000-4000-8000-000000000002",
  nova: "d2000000-0000-4000-8000-000000000003",
  qrt: "d2000000-0000-4000-8000-000000000004",
  jane: "d2000000-0000-4000-8000-000000000005",
} as const;
export const OPTIVER_APP = "d3000000-0000-4000-8000-000000000001";
export const OPTIVER_OFFER = "d3100000-0000-4000-8000-000000000001";

export const RESEAU_SENTINELS = {
  email: "alice.secret@example.org",
  phone: "+41797654321",
  linkedin: "alice-martin-secret",
  summary: "RESUME-ALICE-SECRET",
  metContext: "RENCONTRE-ALICE-SECRET",
} as const;

/** Sentinelles présentes dans une valeur (sérialisée) — plus les coordonnées passées par le test. */
export function leakedReseau(value: unknown, extra: string[] = []): string[] {
  const s = typeof value === "string" ? value : JSON.stringify(value);
  return [...Object.values(RESEAU_SENTINELS), ...extra].filter((v) => s.includes(v));
}

const PROOF = new Set(["saisie", "note_capture", "import_linkedin", "import_google", "import_vcard", "profil"]);
const RELATIONS = new Set(["current", "intern", "past", "knows_someone"]);

function person(x: Record<string, unknown>): Record<string, unknown> {
  return {
    owner_id: TEST_USER,
    first_name: null,
    last_name: null,
    descriptor: null,
    title: null,
    location: null,
    phone: null,
    email: null,
    linkedin_url: null,
    met_at: null,
    met_on: null,
    met_context: null,
    summary: null,
    tags: [],
    birthday: null,
    birthday_has_year: false,
    last_contact_at: null,
    follow_up_every_months: null,
    avatar_cluster: "slate",
    tie_kind: null,
    tie_label: null,
    created_at: "2025-12-01T09:00:00Z",
    updated_at: "2025-12-01T09:00:00Z",
    ...x,
  };
}

function link(id: string, person_id: string, org_id: string, relation_kind: string | null, x: Record<string, unknown> = {}) {
  return {
    id,
    owner_id: TEST_USER,
    person_id,
    org_id,
    role: null,
    start_date: null,
    end_date: null,
    is_primary: false,
    relation_kind,
    evidence: null,
    source_kind: "saisie",
    source_ref: null,
    created_at: "2025-12-01T09:00:00Z",
    // `person_organization_set_updated_at` : la garde d'une annulation (201).
    updated_at: "2025-12-01T09:00:00Z",
    ...x,
  };
}

/** Le Réseau du compte de test : cinq fiches, cinq organisations, un alias explicite (« QRT »). */
export function reseauFixtures(): FakeDb {
  return {
    "reseau.person": [
      person({
        id: P.alice,
        slug: "alice-martin",
        first_name: "Alice",
        last_name: "Martin",
        title: "Quant Researcher",
        email: RESEAU_SENTINELS.email,
        phone: RESEAU_SENTINELS.phone,
        linkedin_url: `https://www.linkedin.com/in/${RESEAU_SENTINELS.linkedin}`,
        summary: RESEAU_SENTINELS.summary,
        met_context: RESEAU_SENTINELS.metContext,
        tags: ["optiver"],
        last_contact_at: "2025-12-29",
      }),
      person({ id: P.alice2, slug: "alice-martin-2", first_name: "Alice", last_name: "Martin", title: "Étudiante" }),
      person({ id: P.tom, slug: "tom-keller", first_name: "Tom", last_name: "Keller", title: "Trader", last_contact_at: "2025-11-01" }),
      person({ id: P.lea, slug: "lea-dubois", first_name: "Léa", last_name: "Dubois", tie_kind: "de_nom", tie_label: "amie d'une amie" }),
      person({ id: P.sam, slug: "sam-ortiz", first_name: "Sam", last_name: "Ortiz" }),
    ],
    "reseau.organization": [
      { id: O.optiver, owner_id: TEST_USER, name: "Optiver", kind: "entreprise", created_at: "2025-12-01T09:00:00Z" },
      { id: O.acme, owner_id: TEST_USER, name: "Acme Corp", kind: "entreprise", created_at: "2025-12-01T09:00:00Z" },
      { id: O.nova, owner_id: TEST_USER, name: "Nova Trading BV", kind: "entreprise", created_at: "2025-12-01T09:00:00Z" },
      { id: O.qrt, owner_id: TEST_USER, name: "Qube Research & Technologies", kind: "entreprise", created_at: "2025-12-01T09:00:00Z" },
      { id: O.jane, owner_id: TEST_USER, name: "Jane Street", kind: "entreprise", created_at: "2025-12-01T09:00:00Z" },
    ],
    "reseau.organization_alias": [
      { organization_id: O.optiver, owner_id: TEST_USER, alias: "Optiver", match_key: "optiver" },
      { organization_id: O.acme, owner_id: TEST_USER, alias: "Acme Corp", match_key: "acme corp" },
      { organization_id: O.nova, owner_id: TEST_USER, alias: "Nova Trading BV", match_key: "nova trading bv" },
      { organization_id: O.qrt, owner_id: TEST_USER, alias: "Qube Research & Technologies", match_key: "qube research technologies" },
      { organization_id: O.qrt, owner_id: TEST_USER, alias: "QRT", match_key: "qrt" },
      { organization_id: O.jane, owner_id: TEST_USER, alias: "Jane Street", match_key: "jane street" },
    ],
    "reseau.person_organization": [
      link("d4000000-0000-4000-8000-000000000001", P.alice, O.optiver, "current", {
        is_primary: true,
        evidence: "bosse chez Optiver",
        source_kind: "note_capture",
      }),
      link("d4000000-0000-4000-8000-000000000002", P.alice2, O.jane, "intern"),
      link("d4000000-0000-4000-8000-000000000003", P.tom, O.acme, "current", { is_primary: true, role: "Trader" }),
      link("d4000000-0000-4000-8000-000000000004", P.sam, O.nova, null),
    ],
    "reseau.interaction": [],
    mcp_undo: [],
    my_opportunity: [{ id: OPTIVER_OFFER, title: "Trader Intern", company: "Optiver", score: 80, expired_at: null }],
    application: [
      {
        id: OPTIVER_APP,
        opportunity_id: OPTIVER_OFFER,
        status: "applied",
        applied_at: "2025-12-20",
        last_contact_at: null,
        apply_status: null,
        updated_at: "2025-12-20T09:00:00Z",
      },
    ],
  };
}

export interface ReseauDb {
  db: FakeDb;
  client: SupabaseClient;
  setAccess(on: boolean): void;
}

export interface ReseauDbOptions {
  access?: boolean;
  /** Schéma `reseau` illisible (non exposé, ou base sans lui) : PostgREST répond « absent ». */
  withoutReseau?: boolean;
  /** Base d'avant la 117 : un lien sans type est refusé. */
  before117?: boolean;
  /** Fait échouer l'insertion de la trace datée (tout ou rien de la Capture). */
  failInteraction?: boolean;
}

const err = (code: string, message: string): FakeDbError => ({ code, message });

export function reseauDb(opts: ReseauDbOptions = {}, db: FakeDb = reseauFixtures()): ReseauDb {
  let access = opts.access ?? true;
  const client = createFakeClient(db, {
    now: () => "2026-01-10T10:00:00.000Z",
    rpc: { kairo_has_access: () => access, kairo_is_owner: () => false },
    fault(op, table, payload, base) {
      if (opts.withoutReseau && table.startsWith("reseau."))
        return err("PGRST205", `Could not find the table '${table}' in the schema cache`);
      if (!access && op !== "select" && op !== "rpc") return err("42501", 'new row violates row-level security policy "paywall"');
      const rows = (Array.isArray(payload) ? payload : payload ? [payload] : []) as Record<string, unknown>[];
      if (table === "reseau.person" && op === "insert") {
        for (const r of rows) {
          if ((base[table] ?? []).some((x) => x.slug === r.slug))
            return err("23505", 'duplicate key value violates unique constraint "person_owner_slug_idx"');
        }
      }
      if (table === "reseau.organization" && op === "insert") {
        for (const r of rows) {
          const name = String(r.name ?? "").toLowerCase();
          if ((base[table] ?? []).some((x) => String(x.name).toLowerCase() === name)) {
            return err("23505", 'duplicate key value violates unique constraint "organization_owner_name_idx"');
          }
        }
      }
      if (table === "reseau.interaction" && op === "insert" && opts.failInteraction) return err("XX000", "panne simulée");
      if (table === "mcp_undo" && op === "insert") {
        // Déclencheur `mcp_undo_guard` (201) : la base pose les dates, 7 jours au plus.
        for (const r of rows)
          Object.assign(r, { expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString(), undone_at: null, outcome: null });
      }
      if (table === "reseau.person_organization" && (op === "insert" || op === "update")) {
        for (const r of rows) {
          if ("relation_kind" in r && r.relation_kind !== null && !RELATIONS.has(String(r.relation_kind))) {
            return err("23514", 'new row violates check constraint "person_organization_relation_kind_check"');
          }
          if (opts.before117 && "relation_kind" in r && r.relation_kind === null) {
            return err("23502", 'null value in column "relation_kind" of relation "person_organization" violates not-null constraint');
          }
          // 145 : la base pose la preuve quand le code ne la donne pas, et refuse une note sans sa citation.
          if (op === "insert" && r.source_kind == null) {
            r.source_kind = typeof r.evidence === "string" && r.evidence.trim() ? "note_capture" : "saisie";
          }
          if (r.source_kind !== undefined && !PROOF.has(String(r.source_kind))) {
            return err("23514", 'new row violates check constraint "person_organization_source_kind_check"');
          }
          if (r.source_kind === "note_capture" && !(typeof r.evidence === "string" && r.evidence.trim())) {
            return err("23514", 'new row violates check constraint "person_organization_proof_check"');
          }
        }
      }
      return undefined;
    },
  });
  // Session du compte (les actions de l'app lisent `sub` ; le témoin de parité les exécute sur ce client).
  (client as unknown as { auth: unknown }).auth = { getClaims: async () => ({ data: { claims: { sub: TEST_USER } } }) };
  return {
    db,
    client: client as unknown as SupabaseClient,
    setAccess(on) {
      access = on;
    },
  };
}

export const reseauCtx = (w: ReseauDb, answers: Record<string, unknown> = {}) =>
  testCtx({ db: w.client, answers, clock: fixedClock(RESEAU_TODAY) });

/** Réponse au formulaire de confirmation (avec, au besoin, les cases « terminer ce poste »). */
export const confirm = (extra: Record<string, boolean> = {}) => ({ action: "accept", content: { confirmer: true, ...extra } }) as const;
export const DECLINE = { action: "decline" } as const;
export const choose = (label: string) => ({ action: "accept", content: { fiche: label } }) as const;

export const people = (w: ReseauDb) => w.db["reseau.person"] ?? [];
export const links = (w: ReseauDb) => w.db["reseau.person_organization"] ?? [];
export const interactions = (w: ReseauDb) => w.db["reseau.interaction"] ?? [];
export const orgs = (w: ReseauDb) => w.db["reseau.organization"] ?? [];
