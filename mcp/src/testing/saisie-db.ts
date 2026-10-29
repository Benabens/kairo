/**
 * Banc des outils de saisie dans la page Entretiens (`ajouter_entretien`, `ajouter_exercices`,
 * `ajouter_reponse`, `mettre_a_jour_entretien`) : la base du rattachement (`rattacher-db.ts` :
 * candidature Millennium envoyée, entretiens Millennium / Nova) + une seconde candidature
 * Millennium au besoin (rattachement ambigu), `updated_at` sur les entretiens, et la clé d'import
 * unique par compte (142) rejouée en mémoire.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { fixedClock } from "../core/clock.js";
import { TODAY } from "./capacites-db.js";
import { testCtx } from "./context.js";
import { rattacherDb } from "./rattacher-db.js";
import type { WriteDb } from "./write-db.js";

export { IV, MLP } from "./rattacher-db.js";
export const MLP2 = { offer: "c5200000-0000-4000-8000-000000000002", app: "c6200000-0000-4000-8000-000000000002" };
/** Texte planté dans les notes / le code : ne doit jamais sortir d'une sortie ni d'un texte rendu. */
export const SAISIE_SENTINEL = "SAISIE-SECRET-NOTE";

export function saisieDb(opts: Parameters<typeof rattacherDb>[0] & { secondMillennium?: boolean } = {}): WriteDb {
  const w = rattacherDb(opts);
  for (const iv of w.db.interview) iv.updated_at ??= "2026-01-01T09:00:00Z";
  if (opts.secondMillennium) {
    w.db.my_opportunity.push({
      ...w.db.my_opportunity[0],
      id: MLP2.offer,
      title: "Software Engineer Intern",
      company: "Millennium Management",
    });
    w.db.application.push({
      id: MLP2.app,
      opportunity_id: MLP2.offer,
      status: "saved",
      applied_at: null,
      last_contact_at: null,
      next_action: null,
      next_action_date: null,
      notes: null,
      next_due_at: null,
      apply_status: null,
      apply_error: null,
      current_step: null,
      updated_at: "2026-01-02T09:00:00Z",
    });
  }
  // Clé d'import unique par compte (`*_import_key`, 142) : la base refuse une seconde ligne.
  const real = w.client.from.bind(w.client);
  (w.client as { from: SupabaseClient["from"] }).from = ((name: string) => {
    const q = real(name);
    if (!name.startsWith("interview")) return q;
    return {
      ...q,
      insert: (row: Record<string, unknown>) => {
        const key = row.import_key;
        if (key && (w.db[name] ?? []).some((r) => r.import_key === key && r.id !== row.id)) {
          return Promise.resolve({
            data: null,
            error: { code: "23505", message: `duplicate key value violates unique constraint "${name}_import_key"` },
          });
        }
        return q.insert(row);
      },
    };
  }) as SupabaseClient["from"];
  return w;
}

export const saisieCtx = (w: WriteDb, answers: Record<string, unknown> = {}) =>
  testCtx({ db: w.client, answers, clock: fixedClock(TODAY) });

/** Réponse au choix de la candidature, telle que le client la renvoie. */
export const pick = (label: string) => ({ action: "accept", content: { candidature: label } }) as const;
