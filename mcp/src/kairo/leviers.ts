/**
 * Leviers (page Leviers, migration 185) : ce que la personne fait EN DEHORS de ses candidatures
 * pour renforcer son dossier — compétitions, recherche, préparation de tests, projets, cours.
 * Lus sous son jeton (RLS + verrou du paywall), jamais en service_role ; aucune écriture ici.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { OPPORTUNITY_VIEW } from "./columns.js";
import { daysBetween } from "./format.js";
import { chaines, jour, lireOuAbsent } from "./lecture.js";
import { personText } from "./ressources.js";
import { inline } from "./tiers.js";

export const LEVIER_KINDS = ["competition", "research", "test_prep", "project", "course"] as const;
export const LEVIER_STATUSES = ["todo", "doing", "done", "dropped"] as const;

export const LEVIER_KIND_FR: Record<string, string> = {
  competition: "Compétition",
  research: "Recherche",
  test_prep: "Préparation de test",
  project: "Projet",
  course: "Cours ou certification",
};
export const LEVIER_STATUS_FR: Record<string, string> = {
  todo: "pas commencé",
  doing: "en cours",
  done: "fait",
  dropped: "abandonné",
};

interface LevierRow {
  id: string;
  kind: string;
  title: string;
  status: string;
  next_day: string | null;
  next_what: string | null;
  opportunity_id: string | null;
  interview_id: string | null;
  link: string | null;
  note: string | null;
  for_companies: string[] | null;
  for_applications: string[] | null;
  updated_at: string;
}

export interface Levier {
  id: string;
  titre: string;
  type: string;
  statut: string;
  prochaine_echeance: { jour: string | null; quoi: string | null; jours_restants: number | null } | null;
  lien: string | null;
  note: string | null;
  sert_pour_entreprises: string[];
  sert_pour_candidatures: number;
  offre: { id: string; titre: string; entreprise: string } | null;
  entretien_id: string | null;
}

export interface FiltresLeviers {
  statut?: (typeof LEVIER_STATUSES)[number] | "actifs" | "tous";
  type?: (typeof LEVIER_KINDS)[number];
  limite: number;
}

/** Leviers du compte, prochaine échéance d'abord (sans date en fin). `null` = page pas encore ouverte (185 absente). */
export async function listLeviers(sb: SupabaseClient, f: FiltresLeviers, today: string): Promise<Levier[] | null> {
  const statut = f.statut ?? "actifs";
  const lu = await lireOuAbsent<LevierRow>(() => {
    let q = sb
      .from("levier")
      .select("id,kind,title,status,next_day,next_what,opportunity_id,interview_id,link,note,for_companies,for_applications,updated_at");
    if (statut === "actifs") q = q.in("status", ["todo", "doing"]);
    else if (statut !== "tous") q = q.eq("status", statut);
    if (f.type) q = q.eq("kind", f.type);
    return q.order("next_day", { ascending: true }).order("updated_at", { ascending: false }).limit(200);
  });
  if (!lu.disponible) return null;
  const rows = lu.rows.slice(0, f.limite);
  const offerIds = [...new Set(rows.map((r) => r.opportunity_id).filter((x): x is string => typeof x === "string"))];
  const offers = new Map<string, { id: string; title: string; company: string }>();
  if (offerIds.length > 0) {
    const o = await lireOuAbsent<{ id: string; title: string; company: string }>(() =>
      sb.from(OPPORTUNITY_VIEW).select("id,title,company").in("id", offerIds).limit(200),
    );
    for (const x of o.rows) offers.set(x.id, x);
  }
  return rows.map((r) => {
    const day = jour(r.next_day);
    const what = personText(r.next_what, 200);
    const offer = r.opportunity_id ? offers.get(r.opportunity_id) : undefined;
    return {
      id: r.id,
      titre: personText(r.title, 200) ?? "(sans titre)",
      type: LEVIER_KIND_FR[r.kind] ?? "Autre",
      statut: LEVIER_STATUS_FR[r.status] ?? r.status,
      prochaine_echeance: day || what ? { jour: day, quoi: what, jours_restants: day ? daysBetween(today, day) : null } : null,
      lien: r.link && /^https?:\/\/[^\s\p{Cc}]+$/iu.test(r.link) ? r.link.slice(0, 2000) : null,
      note: personText(r.note, 600),
      sert_pour_entreprises: chaines(r.for_companies).map((c) => inline(c, 120)),
      sert_pour_candidatures: Array.isArray(r.for_applications) ? r.for_applications.length : 0,
      offre: offer ? { id: offer.id, titre: inline(offer.title), entreprise: inline(offer.company) } : null,
      entretien_id: r.interview_id,
    };
  });
}
