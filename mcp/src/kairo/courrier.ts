/**
 * Courrier (migrations 155, 176, 177) et candidatures sans suite — lectures seules, au nom du compte.
 *
 * Ce que Kairo garde d'un e-mail de recruteur (`mail_message`) : le domaine de l'expéditeur, l'objet,
 * la date, une citation mot pour mot (≤ 300), sa lecture (accusé, refus, test, entretien, offre),
 * l'étape et la date calculées par le code, et ce qui a été décidé (appliqué seul, « à vérifier »,
 * écarté…). JAMAIS le corps ni l'adresse de l'expéditeur (155). Ici on ne sort pas non plus
 * `message_key`, `before`, `link` ni l'adresse Gmail connectée. Objet et citation sont des contenus
 * TIERS (écrits par l'employeur) : bornés, sans coordonnées, à lire comme des données.
 *
 * « Sans suite » = la règle de relance de l'app (`app/src/lib/timeline.ts`, `FOLLOW_UP_DAYS` = 10) :
 * une candidature envoyée, relancée ou avec réponse dont le dernier signe de vie (dernière étape
 * datée, dernier contact, envoi) remonte à 10 jours ou plus. Jamais « sans nouvelles » posé d'office :
 * ce statut-là reste un choix de la personne.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { daysBetween } from "./format.js";
import { APPLICATION_STATUS_LABELS } from "./labels.js";
import { jour, lireOuAbsent, plusJours } from "./lecture.js";
import { trackedApplications } from "./queries.js";
import { redactContacts } from "./ressources.js";
import { inline } from "./tiers.js";

export const FOLLOW_UP_DAYS = 10;

const READING_FR: Record<string, string> = {
  ack: "accusé de réception",
  rejection: "refus",
  assessment: "test à passer",
  interview: "entretien",
  offer: "offre",
  other: "autre",
};
const FATE_FR: Record<string, string> = {
  applied: "appliqué",
  pending: "à vérifier",
  noted: "noté",
  dismissed: "écarté",
  undone: "annulé",
};
const WHY_FR: Record<string, string> = {
  ambiguous: "plusieurs candidatures possibles",
  sender: "expéditeur non authentifié",
  domain: "domaine de l'employeur non prouvé",
  reading: "lecture incertaine",
  not_live: "candidature terminée",
  not_sent: "candidature pas encore envoyée",
  stale: "message ancien",
  offer: "une offre se confirme toujours à la main",
  no_title: "intitulé du poste non cité",
  other_post: "autre poste chez un employeur déjà suivi",
  limit: "plafond atteint",
  incomplete: "candidature non terminée",
};
const STEP_FR: Record<string, string> = {
  sent: "Envoyée",
  rejected: "Refus",
  oa: "Test en ligne",
  phone_screen: "Appel de présélection",
  tech_interview: "Entretien technique",
  final_round: "Dernier tour",
  replied: "Réponse reçue",
  offer: "Offre",
};

const MAIL_COLUMNS =
  "id,channel,received_at,sender_domain,subject,reading,quote,application_id,candidates,step,step_day,due_day,fate,decided_by,why,found_company,found_title,created_application";
const MAIL_COLUMNS_155 =
  "id,channel,received_at,sender_domain,subject,reading,quote,application_id,candidates,step,step_day,due_day,fate,decided_by,why";

interface MailRow {
  id: string;
  channel: string;
  received_at: string;
  sender_domain: string | null;
  subject: string | null;
  reading: string | null;
  quote: string | null;
  application_id: string | null;
  candidates?: string[] | null;
  step: string | null;
  step_day: string | null;
  due_day: string | null;
  fate: string | null;
  decided_by: string | null;
  why: string | null;
  found_company?: string | null;
  found_title?: string | null;
  created_application?: string | null;
}

export interface CourrierAVerifier {
  messages: Array<{
    id: string;
    recu_le: string;
    expediteur: string | null;
    firme: string | null;
    intitule: string | null;
    proposition: string;
    raison: string | null;
    candidatures: Array<{ id: string; entreprise: string; intitule: string; lieu: string | null; date: string | null }>;
  }>;
  curseur_suivant: string | null;
}

/** La file Courrier « À vérifier », sans objet, citation ni corps du message. */
export async function readCourrierAVerifier(sb: SupabaseClient, limite: number, curseur?: string): Promise<CourrierAVerifier> {
  let q = sb
    .from("mail_message")
    .select(MAIL_COLUMNS)
    .eq("fate", "pending")
    .order("received_at", { ascending: false })
    .order("id", { ascending: false });
  if (curseur) {
    // Le curseur part dans un filtre PostgREST : un horodatage et un UUID, rien d'autre (phase 9 :
    // virgules ou parenthèses fabriquées ne réécrivent plus le filtre). Invalide = première page.
    const [at, id] = curseur.split("|");
    const okAt = /^\d{4}-\d{2}-\d{2}T[\d:.]+(?:Z|[+-]\d{2}:?\d{2})?$/.test(at ?? "");
    const okId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id ?? "");
    if (okAt && okId) q = q.or(`received_at.lt.${at},and(received_at.eq.${at},id.lt.${id})`);
  }
  const { data, error } = await q.limit(limite + 1);
  if (error) throw error;
  const rows = (data ?? []) as unknown as MailRow[];
  const shown = rows.slice(0, limite);
  const ids = [...new Set(shown.flatMap((r) => r.candidates ?? []))];
  const appResult =
    ids.length === 0 ? { data: [], error: null } : await sb.from("application").select("id,opportunity_id,applied_at").in("id", ids);
  if (appResult.error) throw appResult.error;
  const appRows = (appResult.data ?? []) as Array<{
    id: string;
    opportunity_id: string;
    applied_at: string | null;
  }>;
  const offerIds = [...new Set(appRows.map((a) => a.opportunity_id))];
  const offerResult =
    offerIds.length === 0
      ? { data: [], error: null }
      : await sb.from("my_opportunity").select("id,title,company,location").in("id", offerIds);
  if (offerResult.error) throw offerResult.error;
  const offerRows = (offerResult.data ?? []) as Array<{
    id: string;
    title: string;
    company: string;
    location: string | null;
  }>;
  const offers = new Map(offerRows.map((o) => [o.id, o]));
  const apps = new Map(appRows.map((a) => [a.id, { ...a, opportunity: offers.get(a.opportunity_id) ?? null }]));
  const messages = shown.map((r) => ({
    id: r.id,
    recu_le: jour(r.received_at) ?? "",
    expediteur: tiers(r.sender_domain, 120),
    firme:
      tiers(r.found_company, 200) ??
      (() => {
        const names = [
          ...new Set((r.candidates ?? []).map((id) => apps.get(id)?.opportunity?.company).filter((x): x is string => Boolean(x))),
        ];
        return names.length === 1 ? inline(names[0]) : null;
      })(),
    intitule: tiers(r.found_title, 300),
    proposition:
      r.found_company && !r.found_title
        ? "Intitulé requis dans Kairo avant de créer la candidature"
        : r.found_company && !r.application_id
          ? `Créer la candidature${r.step ? ` et la passer en ${STEP_FR[r.step] ?? r.step}` : ""}`
          : r.step
            ? `Rattacher et passer en ${STEP_FR[r.step] ?? r.step}`
            : "Rattacher à une candidature",
    raison: r.why ? (WHY_FR[r.why] ?? null) : null,
    candidatures: (r.candidates ?? []).flatMap((id) => {
      const a = apps.get(id);
      return a?.opportunity
        ? [
            {
              id,
              entreprise: inline(a.opportunity.company),
              intitule: inline(a.opportunity.title),
              lieu: a.opportunity.location ? inline(a.opportunity.location, 120) : null,
              date: jour(a.applied_at),
            },
          ]
        : [];
    }),
  }));
  const last = shown.at(-1);
  return { messages, curseur_suivant: rows.length > limite && last ? `${last.received_at}|${last.id}` : null };
}

export interface MessageDetecte {
  message_id: string;
  recu_le: string;
  canal: "Gmail" | "adresse de suivi";
  domaine_expediteur: string | null;
  objet: string | null;
  lecture: string;
  citation: string | null;
  etape: string | null;
  etape_le: string | null;
  rendez_vous_le: string | null;
  decision: string;
  par: "Kairo" | "toi" | null;
  a_verifier_parce_que: string | null;
  candidature: { id: string; titre: string; entreprise: string } | null;
  candidatures_candidates: { id: string; titre: string; entreprise: string; lieu: string | null; date: string | null }[];
  decouverte: { entreprise: string; intitule: string | null; carte_creee: boolean } | null;
}

export interface Courrier {
  disponible: boolean;
  depuis: string;
  messages: MessageDetecte[];
  gmail: { connecte: boolean; connecte_le: string | null; derniere_lecture_le?: string; a_reconnecter: boolean } | null;
}

/** Texte tiers d'un e-mail : une ligne, bornée, sans coordonnées. */
const tiers = (v: unknown, max: number): string | null => {
  const t = inline(typeof v === "string" ? redactContacts(v) : "", max);
  return t || null;
};

export interface FiltresCourrier {
  jours: number;
  decision?: "a_verifier" | "appliques" | "decouvertes" | "tous";
  limite: number;
}

export async function readCourrier(sb: SupabaseClient, f: FiltresCourrier, today: string): Promise<Courrier> {
  const depuis = plusJours(today, -f.jours);
  const query = (cols: string) => () => {
    let q = sb.from("mail_message").select(cols).gte("received_at", `${depuis}T00:00:00Z`);
    if (f.decision === "a_verifier") q = q.eq("fate", "pending");
    if (f.decision === "appliques") q = q.eq("fate", "applied");
    return q.order("received_at", { ascending: false }).limit(300);
  };
  // Base sans la 176 : on relit sans les colonnes des candidatures trouvées (comme l'app, `mail-db.ts`).
  let lu = await lireOuAbsent<MailRow>(query(MAIL_COLUMNS));
  if (!lu.disponible) lu = await lireOuAbsent<MailRow>(query(MAIL_COLUMNS_155));
  const gmail = await lireOuAbsent<{
    connected_at: string | null;
    error: string | null;
    last_synced_at?: string | null;
    reconnect?: boolean | null;
  }>(() => sb.from("mail_gmail").select("connected_at,error,last_synced_at").limit(1));
  const g = gmail.rows[0];
  const gmailState = gmail.disponible
    ? {
        connecte: Boolean(g?.connected_at),
        connecte_le: jour(g?.connected_at),
        ...(jour(g?.last_synced_at) ? { derniere_lecture_le: jour(g?.last_synced_at) as string } : {}),
        a_reconnecter: Boolean(g?.error),
      }
    : null;
  if (!lu.disponible) return { disponible: false, depuis, messages: [], gmail: gmailState };

  let rows = lu.rows;
  if (f.decision === "decouvertes") rows = rows.filter((r) => r.found_company);
  rows = rows.slice(0, f.limite);

  const appIds = [
    ...new Set(rows.flatMap((r) => [r.application_id, r.created_application]).filter((x): x is string => typeof x === "string")),
  ];
  const candidateIds = rows.flatMap((r) => r.candidates ?? []).filter((x): x is string => typeof x === "string");
  appIds.push(...candidateIds.filter((id) => !appIds.includes(id)));
  const apps = new Map<string, { titre: string; entreprise: string; lieu: string | null; date: string | null }>();
  if (appIds.length > 0) {
    for (const a of await trackedApplications(sb, 500)) {
      if (appIds.includes(a.id) && a.opportunity)
        apps.set(a.id, {
          titre: inline(a.opportunity.title),
          entreprise: inline(a.opportunity.company),
          lieu: a.opportunity.location ? inline(a.opportunity.location, 120) : null,
          date: jour(a.applied_at),
        });
    }
  }
  const messages = rows.map((r): MessageDetecte => {
    const appId = r.application_id ?? r.created_application ?? null;
    const app = appId ? apps.get(appId) : undefined;
    return {
      message_id: r.id,
      recu_le: jour(r.received_at) ?? "",
      canal: r.channel === "gmail" ? "Gmail" : "adresse de suivi",
      domaine_expediteur: tiers(r.sender_domain, 120),
      objet: tiers(r.subject, 200),
      lecture: READING_FR[r.reading ?? "other"] ?? "autre",
      citation: tiers(r.quote, 300),
      etape: r.step ? (STEP_FR[r.step] ?? null) : null,
      etape_le: jour(r.step_day),
      rendez_vous_le: jour(r.due_day),
      decision: FATE_FR[r.fate ?? "pending"] ?? "à vérifier",
      par: r.decided_by === "kairo" ? "Kairo" : r.decided_by === "person" ? "toi" : null,
      a_verifier_parce_que: r.fate === "pending" && r.why ? (WHY_FR[r.why] ?? null) : null,
      candidature: appId && app ? { id: appId, titre: app.titre, entreprise: app.entreprise } : null,
      candidatures_candidates: (r.candidates ?? []).flatMap((id) => {
        const candidate = apps.get(id);
        return candidate ? [{ id, ...candidate }] : [];
      }),
      decouverte: r.found_company
        ? {
            entreprise: tiers(r.found_company, 200) ?? "",
            intitule: tiers(r.found_title, 300),
            carte_creee: Boolean(r.created_application),
          }
        : null,
    };
  });
  return { disponible: true, depuis, messages, gmail: gmailState };
}

// ------------------------------------------------------------------ sans suite

export interface SansSuite {
  candidature_id: string;
  entreprise: string;
  titre: string;
  statut: string;
  envoyee_le: string | null;
  dernier_signe_le: string;
  jours_sans_nouvelles: number;
  relancer_depuis_le: string;
  offre_id: string | null;
}

const WAITING = new Set(["applied", "followed_up", "replied"]);

/**
 * Candidatures qui attendent une suite depuis `jours` jours ou plus (défaut : les 10 jours de la
 * relance de l'app), la plus ancienne d'abord.
 */
export async function readSansSuite(sb: SupabaseClient, today: string, jours = FOLLOW_UP_DAYS): Promise<SansSuite[]> {
  const apps = (await trackedApplications(sb, 500)).filter((a) => WAITING.has(a.status));
  if (apps.length === 0) return [];
  const events = await lireOuAbsent<{ application_id: string; occurred_at: string }>(() =>
    sb
      .from("application_event")
      .select("application_id,occurred_at")
      .in(
        "application_id",
        apps.map((a) => a.id),
      )
      .order("occurred_at", { ascending: false })
      .limit(2000),
  );
  const lastEvent = new Map<string, string>();
  for (const e of events.rows) {
    const d = jour(e.occurred_at);
    if (d && (!lastEvent.has(e.application_id) || d > (lastEvent.get(e.application_id) ?? ""))) lastEvent.set(e.application_id, d);
  }
  const out: SansSuite[] = [];
  for (const a of apps) {
    const candidates = [lastEvent.get(a.id), jour(a.last_contact_at), jour(a.applied_at)].filter((d): d is string => Boolean(d));
    if (candidates.length === 0) continue; // jamais envoyée selon la base : rien à relancer
    const last = candidates.sort().reverse()[0];
    const n = daysBetween(last, today);
    if (n < jours) continue;
    out.push({
      candidature_id: a.id,
      entreprise: inline(a.opportunity?.company ?? "(offre indisponible)"),
      titre: inline(a.opportunity?.title ?? ""),
      statut: APPLICATION_STATUS_LABELS[a.status] ?? a.status,
      envoyee_le: jour(a.applied_at),
      dernier_signe_le: last,
      jours_sans_nouvelles: n,
      relancer_depuis_le: plusJours(last, FOLLOW_UP_DAYS),
      offre_id: a.opportunity?.id ?? null,
    });
  }
  return out.sort((x, y) => y.jours_sans_nouvelles - x.jours_sans_nouvelles);
}
