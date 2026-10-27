/**
 * Banc des outils de rattachement d'un entretien (`rattacher_entretien`, `detacher_entretien`,
 * `entretiens_a_rattacher`) : la base de la phase 5b (`capacites-db.ts`) + une candidature
 * Millennium envoyée (avec sa timeline et une note SENTINELLE) et trois entretiens sans candidature
 * (passé, à venir, chez « Nova Trading BV », alias explicite de « Nova Trading »).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import rattacher from "../capabilities/tools/rattacher-entretien.js";
import { fixedClock } from "../core/clock.js";
import { CAP_SENTINELS, capDb, TODAY } from "./capacites-db.js";
import { testCtx } from "./context.js";
import type { WriteDb } from "./write-db.js";

// TODAY = 2026-01-10 ; l'horloge des tests est à midi UTC.
export const IV = {
  past: "c7200000-0000-4000-8000-000000000001",
  upcoming: "c7200000-0000-4000-8000-000000000002",
  alias: "c7200000-0000-4000-8000-000000000003",
};
export const MLP = { offer: "c5200000-0000-4000-8000-000000000001", app: "c6200000-0000-4000-8000-000000000001" };

export function rattacherDb(opts: Parameters<typeof capDb>[1] = {}): WriteDb {
  const w = capDb(TODAY, opts);
  w.db.echeance = [];
  w.db.my_opportunity.push({ ...w.db.my_opportunity[0], id: MLP.offer, title: "Quant Developer Intern", company: "Millennium Management" });
  w.db.application.push({
    id: MLP.app,
    opportunity_id: MLP.offer,
    status: "applied",
    applied_at: "2025-12-20",
    last_contact_at: "2025-12-20",
    next_action: "Relancer le 30 déc.",
    next_action_date: "2025-12-30",
    notes: CAP_SENTINELS.interviewNotes,
    next_due_at: null,
    apply_status: null,
    apply_error: null,
    current_step: "sent",
    updated_at: "2025-12-20T09:00:00Z",
  });
  w.db.application_event.push({
    id: "ev-sent",
    application_id: MLP.app,
    step: "sent",
    occurred_at: "2025-12-20T12:00:00Z",
    due_at: null,
    note: null,
    link: null,
    source: "manual",
    created_at: "2025-12-20T12:00:00Z",
  });
  const iv = (id: string, company: string, kind: string, held_on: string, title: string | null) => ({
    id,
    application_id: null,
    company,
    role: null,
    title,
    kind,
    held_on,
    platform: null,
    language: null,
    duration_minutes: null,
    outcome: "pending",
    notes: CAP_SENTINELS.interviewNotes,
    takeaways: null,
    prep_round_key: null,
  });
  w.db.interview.push(
    iv(IV.past, "Millennium Management", "technical", "2026-01-08", "Entretien technique Python"),
    iv(IV.upcoming, "Millennium Management", "final_round", "2026-01-14", null),
    iv(IV.alias, "Nova Trading BV", "phone_screen", "2026-01-09", null),
  );
  return w;
}

export const ctx = (w: WriteDb, answers: Record<string, unknown> = {}) => testCtx({ db: w.client, answers, clock: fixedClock(TODAY) });
export const link = (w: WriteDb, entretien_id: string, candidature_id: string, answers: Record<string, unknown> = {}) =>
  rattacher.run(ctx(w, answers), { entretien_id, candidature_id });
export const app = (w: WriteDb, id: string) => w.db.application.find((a) => a.id === id) as Record<string, unknown>;
export const iv = (w: WriteDb, id: string) => w.db.interview.find((a) => a.id === id) as Record<string, unknown>;
export const eventsOf = (w: WriteDb, id: string) => w.db.application_event.filter((e) => e.application_id === id);

/** Le prochain INSERT dans `table` échoue une fois (panne réseau), puis tout repart. */
export function failInsertOnce(w: WriteDb, table: string): void {
  const real = w.client.from.bind(w.client);
  let failed = false;
  (w.client as { from: SupabaseClient["from"] }).from = ((name: string) => {
    const q = real(name);
    if (name !== table || failed) return q;
    return {
      ...q,
      insert: () => {
        failed = true;
        return Promise.resolve({ data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } });
      },
    };
  }) as SupabaseClient["from"];
}
