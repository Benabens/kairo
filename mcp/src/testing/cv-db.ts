/**
 * Banc des outils « Mon CV » (refonte du 02/11, migration 198) : un CV fictif, la Discussion d'une
 * ligne, le jury d'une offre et le Crible, et ce que font les fonctions SQL qu'appellent les outils
 * (`cv_material_add`, `cv_jury_request`, `cv_review_request`, `cv_jury_request_more`,
 * `cv_base_apply`, `cv_base_revert`, `rate_limit_hit`), rejouées en mémoire au plus près. Le
 * stockage privé `cv-adapted` est simulé (dépôt, lien signé).
 *
 * La RLS n'est pas simulée (un seul compte ici) : elle est prouvée par le test SQL de la 198
 * (`scraper/tests/test_cv_discussion_db.py`). Ce banc prouve la logique des outils : ce qui est lu,
 * écrit, quand, et ce qui ne sort jamais (notes scolaires, coordonnées : il n'y en a pas ici, mais un
 * secret témoin dans l'en-tête du PDF ne doit jamais ressortir d'un outil).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { TEST_USER } from "./context.js";
import { createFakeClient, type FakeDb } from "./fake-supabase.js";

type Row = Record<string, unknown>;

export const CVF = {
  xp: "c7000000-0000-4000-8000-000000000001",
  b1: "c7000000-0000-4000-8000-000000000002",
  pr: "c7000000-0000-4000-8000-000000000003",
  p1: "c7000000-0000-4000-8000-000000000004",
  sk: "c7000000-0000-4000-8000-000000000005",
  offer: "c7100000-0000-4000-8000-000000000001",
  otherOffer: "c7100000-0000-4000-8000-000000000002",
  adaptation: "c7200000-0000-4000-8000-000000000001",
  review: "c7200000-0000-4000-8000-000000000002",
  m1: "c7300000-0000-4000-8000-000000000001",
  m2: "c7300000-0000-4000-8000-000000000002",
  revision: "c7400000-0000-4000-8000-000000000001",
} as const;

/** Un secret de l'en-tête du PDF : il ne sort jamais d'un outil (seul le PDF le porte). */
export const HEADER_SECRET = "camille.secret@example.org";

const line = (
  id: string,
  position: number,
  kind: string,
  section: string,
  text: string,
  parent: string | null = null,
  sheet: Row = {},
): Row => ({
  id,
  user_id: TEST_USER,
  position,
  kind,
  section,
  parent_id: parent,
  text,
  retired_at: null,
  sheet,
  created_at: `2026-11-01T08:0${position}:00Z`,
});

export function baseLines(): Row[] {
  return [
    line(CVF.xp, 0, "experience", "Experience", "NanoSynex — Software Engineering Intern · 2025"),
    line(CVF.b1, 1, "bullet", "Experience", "Built the acquisition pipeline in Python", CVF.xp, {
      notes: "Les capteurs envoyaient des CSV.",
      items: [],
    }),
    line(CVF.pr, 2, "project", "Projects", "Sneaker Resale Venture"),
    line(CVF.p1, 3, "bullet", "Projects", "Bot that bought 300 pairs", CVF.pr),
    line(CVF.sk, 4, "skills", "Skills", "Languages: Python, C/C++"),
  ];
}

const base = () =>
  baseLines().map((l) => ({ id: l.id, position: l.position, kind: l.kind, section: l.section, parent_id: l.parent_id, text: l.text }));

const objections = (): Row[] => [
  {
    id: "o1",
    line: CVF.pr,
    severity: "blocking",
    judges: ["recruiter"],
    reasons: [
      {
        judge: "recruiter",
        reason: "Pour une banque dont la première valeur affichée est Integrity, ça se lit comme du scalping par bot.",
      },
    ],
    correction: { action: "remove" },
  },
  {
    id: "o2",
    line: CVF.b1,
    severity: "important",
    judges: ["manager"],
    reasons: [{ judge: "manager", reason: "Ça décrit une fonctionnalité, pas l'ingénierie : qu'as-tu conçu, toi ?" }],
    correction: { action: "clarify", text: "Built the Python data-acquisition pipeline", unsourced: [], from: {} },
  },
  {
    id: "o3",
    line: CVF.sk,
    severity: "important",
    judges: ["manager"],
    reasons: [{ judge: "manager", reason: "C/C++ sans projet C++ : je vais creuser et tu n'auras rien à montrer." }],
    correction: null,
    dropped: { why: "skill", terms: [] },
  },
  {
    id: "o4",
    line: CVF.b1,
    severity: "minor",
    judges: ["ats"],
    reasons: [{ judge: "ats", reason: "Le mot « ETL » de l'offre n'apparaît pas." }],
    correction: { action: "rewrite", text: "Built the acquisition ETL pipeline in Python", unsourced: ["ETL"], from: {} },
  },
];

const adaptation = (id: string, scope: "offer" | "base"): Row => ({
  id,
  user_id: TEST_USER,
  scope,
  opportunity_id: scope === "offer" ? CVF.offer : null,
  base: base(),
  base_at: "2026-11-02T08:00:00Z",
  targets: scope === "base" ? { headline: "Stage SWE ou quant", keywords: ["C++"], companies: [{ company: "Jane Street", tier: 1 }] } : {},
  jury_status: "done",
  jury_requested_at: "2026-11-02T08:00:00Z",
  jury_at: "2026-11-02T08:02:00Z",
  jury_retry_at: null,
  objections: objections(),
  verdicts: {
    ats: "Passe, mais de justesse sur les mots-clés.",
    recruiter: "Rejet possible, pour une seule ligne.",
    manager: "Intéressé, mais il va appuyer sur deux points.",
  },
  battle: [
    { id: "o1", scope: "here", why: "Une seule ligne te coûte la candidature." },
    { id: "o2", scope: "everywhere", why: "Vaut pour toutes tes candidatures." },
  ],
  request: null,
  request_status: null,
  request_count: 0,
  request_at: null,
  request_corrections: [],
  decisions: {},
  manual: [],
  header: { name: "Camille Martin", contacts: [HEADER_SECRET] },
  pdf_at: null,
  pdf_digest: null,
  applied_at: null,
  created_at: "2026-11-02T08:00:00Z",
  updated_at: "2026-11-02T08:02:00Z",
});

export interface CvDbOptions {
  access?: boolean;
  /** Sans Crible ni Adaptation au départ. */
  empty?: boolean;
  /** Le jury de l'offre est encore en file. */
  queued?: boolean;
}

export interface CvDb {
  db: FakeDb;
  client: SupabaseClient;
  /** Ce que le stockage a reçu (`cv-adapted/<compte>/<adaptation>.pdf`). */
  uploads: Map<string, Uint8Array>;
}

export function cvDb(opts: CvDbOptions = {}): CvDb {
  const access = opts.access ?? true;
  const now = () => new Date().toISOString();
  const db: FakeDb = {
    mcp_undo: [],
    cv_line: baseLines(),
    cv_line_message: [
      {
        id: CVF.m1,
        user_id: TEST_USER,
        line_id: CVF.b1,
        author: "kairo",
        via: null,
        kind: null,
        title: null,
        body: "Qu'as-tu construit, toi ?",
        created_at: "2026-11-02T09:00:00Z",
      },
      {
        id: CVF.m2,
        user_id: TEST_USER,
        line_id: CVF.b1,
        author: "person",
        via: "voice",
        kind: null,
        title: null,
        body: "J'ai écrit seul le pipeline qui lit les CSV des capteurs, en FastAPI.",
        created_at: "2026-11-02T09:01:00Z",
      },
    ],
    cv_line_chat: [
      {
        line_id: CVF.b1,
        user_id: TEST_USER,
        status: "done",
        requested_at: "2026-11-02T09:01:00Z",
        answered_at: "2026-11-02T09:01:20Z",
        retry_at: null,
        fiche: {
          v: 1,
          items: [
            {
              key: "did:1",
              part: "did",
              text: "J'ai écrit seul le pipeline qui lit les CSV des capteurs.",
              sources: [{ ref: `msg:${CVF.m2}`, quote: "J'ai écrit seul le pipeline" }],
            },
            { key: "stack:1", part: "stack", text: "FastAPI", sources: [{ ref: `msg:${CVF.m2}`, quote: "en FastAPI" }] },
            {
              key: "results:1",
              part: "results",
              text: "Ingestion 3 fois plus rapide.",
              sources: [{ ref: `msg:${CVF.m2}`, quote: "J'ai écrit seul le pipeline" }],
            },
          ],
        },
      },
    ],
    opportunity: [
      { id: CVF.offer, title: "Technology Developer Intern", company: "Nordlys Bank", location: "London", expired_at: null },
      { id: CVF.otherOffer, title: "Quant Research Intern", company: "Harbor Capital", location: "Paris", expired_at: null },
    ],
    application: [{ id: "c7500000-0000-4000-8000-000000000001", opportunity_id: CVF.otherOffer, status: "saved", user_id: TEST_USER }],
    cv_adaptation: opts.empty
      ? []
      : [
          {
            ...adaptation(CVF.adaptation, "offer"),
            ...(opts.queued ? { jury_status: "queued", objections: [], verdicts: {}, battle: [] } : {}),
          },
          adaptation(CVF.review, "base"),
        ],
    cv_base_revision: [],
    llm_job: [],
    profile: [{ user_id: TEST_USER, headline: "Stage SWE ou quant", keywords: ["C++"], created_at: "2026-10-01T00:00:00Z" }],
    company_target: [{ user_id: TEST_USER, company: "Jane Street", tier: 1, position: 0 }],
    apply_profile: [{ user_id: TEST_USER, data: { identity: { first_name: "Camille", last_name: "Martin", email: HEADER_SECRET } } }],
  };
  // L'app et le MCP lisent les offres par la vue du compte (docs/TENANCY.md) : mêmes lignes ici.
  db.my_opportunity = db.opportunity;
  const uploads = new Map<string, Uint8Array>();
  const live = () => db.cv_line.filter((l) => !l.retired_at);
  const enqueue = (kind: string) => {
    if (!db.llm_job.some((j) => j.kind === kind && j.status === "queued"))
      db.llm_job.push({ id: globalThis.crypto.randomUUID(), kind, status: "queued", backend: "sdk" });
  };
  const refuse = (hint: string, message: string) => ({ error: { code: "22023", message, hint } });
  const paywall = () => ({
    error: { code: "42501", message: "Abonnement Kairo requis : abonne-toi pour continuer.", hint: "cv_jury:paywall" },
  });

  const client = createFakeClient(db, {
    now,
    rpc: {
      kairo_has_access: () => access,
      rate_limit_hit: () => [{ allowed: true, retry_after: 0 }],
      cv_material_add: (a) => {
        if (!access) return paywall();
        if (!db.cv_line.some((l) => l.id === a.p_line)) return refuse("cv_chat:line_unknown", "cv_chat : ligne inconnue");
        const id = globalThis.crypto.randomUUID();
        db.cv_line_message.push({
          id,
          user_id: TEST_USER,
          line_id: a.p_line,
          author: "claude",
          via: "mcp",
          kind: a.p_kind,
          title: a.p_title || null,
          body: String(a.p_body).trim(),
          created_at: now(),
        });
        const chat = db.cv_line_chat.find((c) => c.line_id === a.p_line);
        if (chat) Object.assign(chat, { status: "queued", requested_at: now() });
        else db.cv_line_chat.push({ line_id: a.p_line, user_id: TEST_USER, status: "queued", requested_at: now(), fiche: {} });
        enqueue("cv_chat");
        return id;
      },
      cv_jury_request: (a) => {
        if (!access) return paywall();
        if (!db.opportunity.some((o) => o.id === a.p_opportunity))
          return refuse("cv_jury:offer_unknown", "cv_jury_request : offre inconnue");
        const existing = db.cv_adaptation.find((x) => x.opportunity_id === a.p_opportunity);
        const fresh: Row = {
          ...adaptation(String(existing?.id ?? globalThis.crypto.randomUUID()), "offer"),
          opportunity_id: a.p_opportunity,
          jury_status: "queued",
          objections: [],
          verdicts: {},
          battle: [],
        };
        if (existing) Object.assign(existing, fresh);
        else db.cv_adaptation.push(fresh);
        enqueue("cv_jury");
        return fresh.id;
      },
      cv_review_request: () => {
        if (!access) return paywall();
        const existing = db.cv_adaptation.find((x) => x.scope === "base");
        const fresh: Row = {
          ...adaptation(String(existing?.id ?? globalThis.crypto.randomUUID()), "base"),
          jury_status: "queued",
          objections: [],
          verdicts: {},
          battle: [],
        };
        if (existing) Object.assign(existing, fresh);
        else db.cv_adaptation.push(fresh);
        enqueue("cv_jury");
        return fresh.id;
      },
      cv_jury_request_more: (a) => {
        if (!access) return paywall();
        const x = db.cv_adaptation.find((r) => r.id === a.p_adaptation);
        if (!x) return refuse("cv_jury:unknown_adaptation", "inconnue");
        if (x.jury_status !== "done") return refuse("cv_jury:jury_first", "la demande suit un jury lu");
        if (Number(x.request_count) >= 2) return refuse("cv_jury:two_per_pass", "deux demandes par passe");
        Object.assign(x, { request: a.p_text, request_status: "queued", request_count: Number(x.request_count) + 1 });
        enqueue("cv_jury");
        return null;
      },
      cv_base_apply: (a) => {
        if (!access) return paywall();
        const x = db.cv_adaptation.find((r) => r.id === a.p_adaptation && r.scope === "base");
        if (!x) return refuse("cv_review:unknown", "crible inconnu");
        const now0 = live()
          .map((l) => `${l.id}:${l.text}`)
          .sort()
          .join("|");
        const read = (x.base as Row[])
          .map((l) => `${l.id}:${l.text}`)
          .sort()
          .join("|");
        if (now0 !== read) return refuse("cv_review:base_changed", "ton CV de base a changé depuis le crible");
        const before = db.cv_line.map((l) => ({ id: l.id, position: l.position, text: l.text, retired: Boolean(l.retired_at) }));
        for (const p of a.p_lines as Row[]) {
          const l = db.cv_line.find((r) => r.id === p.id);
          if (l) Object.assign(l, { text: p.text, position: p.position, retired_at: p.removed ? now() : null });
        }
        const after = db.cv_line.map((l) => ({ id: l.id, position: l.position, text: l.text, retired: Boolean(l.retired_at) }));
        const id = CVF.revision;
        db.cv_base_revision.push({
          id,
          user_id: TEST_USER,
          adaptation_id: x.id,
          before,
          after,
          changed: 0,
          created_at: now(),
          reverted_at: null,
        });
        x.applied_at = now();
        return id;
      },
      cv_base_revert: (a) => {
        const r = db.cv_base_revision.find((x) => x.id === a.p_revision);
        if (!r) return refuse("cv_review:revision_unknown", "révision inconnue");
        if (r.reverted_at) return refuse("cv_review:already_reverted", "déjà défaite");
        let restored = 0;
        for (const b of r.before as Row[]) {
          const l = db.cv_line.find((x) => x.id === b.id);
          if (l && (l.text !== b.text || Boolean(l.retired_at) !== b.retired)) {
            Object.assign(l, { text: b.text, position: b.position, retired_at: b.retired ? now() : null });
            restored += 1;
          }
        }
        r.reverted_at = now();
        return { restored, kept: 0 };
      },
    },
    fault(op, table, payload) {
      if (!access && op !== "select" && op !== "rpc")
        return { code: "42501", message: 'new row violates row-level security policy "paywall"' };
      if (table === "mcp_undo" && op === "insert") {
        // Déclencheur `mcp_undo_guard` (201) : la base pose les dates, 7 jours au plus.
        for (const r of payload as Record<string, unknown>[]) {
          Object.assign(r, { expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString(), undone_at: null, outcome: null });
        }
      }
      return undefined;
    },
  }) as unknown as SupabaseClient & { storage?: unknown };

  // Le stockage privé `cv-adapted` (compte / adaptation .pdf), comme Storage le rend.
  (client as unknown as { storage: unknown }).storage = {
    from: (bucket: string) => ({
      upload: async (path: string, body: Uint8Array) => {
        if (bucket !== "cv-adapted" || !path.startsWith(`${TEST_USER}/`)) return { data: null, error: { message: "refusé" } };
        uploads.set(path, body);
        return { data: { path }, error: null };
      },
      createSignedUrl: async (path: string, seconds: number) => ({
        data: { signedUrl: `https://stockage.example/${path}?expire=${seconds}` },
        error: null,
      }),
    }),
  };
  return { db, client, uploads };
}
