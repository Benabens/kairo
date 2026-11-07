/**
 * Courrier en base (migrations 155-156, 176) : lecture du journal, de l'état des boîtes et de
 * l'adresse de suivi ; appliquer, écarter, annuler, effacer ; ajouter une candidature trouvée.
 * Le client est celui de la session : la RLS ne rend que le courrier du compte, les fonctions
 * vérifient qu'il est à lui.
 *
 * Sans la 155 : `available` est faux, l'écran le dit, rien ne casse. Sans la 156 : pas
 * d'adresse de suivi (la rubrique le dit). Sans la 176 : le journal se lit sans les colonnes des
 * candidatures trouvées, et Annuler passe par `mail_undo` comme avant.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseFoundMarks, parseMailRow, parseMailRows, parseMailSource, type FoundMark, type MailRow, type MailSource } from "./mail";
import { GMAIL_OFF, parseGmailBox, parseSlots, type GmailState } from "./mail-gmail";

export const MAIL_UNAVAILABLE = "Le suivi des e-mails n'est pas encore disponible.";
const JOURNAL_LIMIT = 300;

const COLUMNS_155 =
  "id,channel,received_at,sender_domain,subject,reading,quote,application_id,candidates,step,step_day,step_at," +
  "due_day,due_at,duration_min,platform,link,in_process,process_id,fate,decided_by,why,event_id";
// Candidatures trouvées (176) : l'employeur et l'intitulé cités, la candidature créée.
const COLUMNS_176 = `${COLUMNS_155},found_company,found_title,created_application`;
// Réessai et intitulé deviné (200).
const COLUMNS = `${COLUMNS_176},tries,next_try_at,title_guess`;

function isMissing(error: { code?: string } | null): boolean {
  return !!error && ["PGRST202", "PGRST205", "42P01", "42883"].includes(error.code ?? "");
}

/** Une colonne de la 176 absente (migration pas encore appliquée) : on relit sans elle. */
function isMissingColumn(error: { code?: string } | null): boolean {
  return !!error && ["42703", "PGRST204"].includes(error.code ?? "");
}

/** Le journal, avec les colonnes de la 200, sinon de la 176, quand elles sont là. */
async function selectMail<T>(build: (columns: string) => PromiseLike<{ data: T | null; error: { code?: string; message: string } | null }>) {
  const first = await build(COLUMNS);
  if (!isMissingColumn(first.error)) return first;
  const second = await build(COLUMNS_176);
  return isMissingColumn(second.error) ? build(COLUMNS_155) : second;
}

export interface MailState {
  available: boolean;
  messages: MailRow[];
  sources: MailSource[];
  /** Adresse de suivi : null tant que la 156 n'est pas là ou que la personne n'en a pas demandé. */
  inbound: { token: string; confirmCode: string | null; confirmAt: string | null } | null;
  inboundAvailable: boolean;
}

export const EMPTY_MAIL: MailState = { available: false, messages: [], sources: [], inbound: null, inboundAvailable: false };

export async function readMail(sb: SupabaseClient): Promise<MailState> {
  const [messages, sources, inbound] = await Promise.all([
    selectMail((columns) => sb.from("mail_message").select(columns).order("received_at", { ascending: false }).limit(JOURNAL_LIMIT)),
    sb.from("mail_source").select("channel,seen_at,cursor_at,error"),
    sb.from("mail_inbound").select("token,confirm_code,confirm_at").maybeSingle(),
  ]);
  if (messages.error) {
    if (!isMissing(messages.error)) console.warn("[kairo/mail] journal illisible :", messages.error.message);
    return EMPTY_MAIL;
  }
  const row = inbound.data as { token?: unknown; confirm_code?: unknown; confirm_at?: unknown } | null;
  return {
    available: true,
    messages: parseMailRows(messages.data),
    sources: ((sources.data ?? []) as unknown[]).map(parseMailSource).filter((s): s is MailSource => s !== null),
    inbound:
      row && typeof row.token === "string"
        ? {
            token: row.token,
            confirmCode: typeof row.confirm_code === "string" ? row.confirm_code : null,
            confirmAt: typeof row.confirm_at === "string" ? row.confirm_at : null,
          }
        : null,
    inboundAvailable: !isMissing(inbound.error),
  };
}

/** Les messages qui ont posé ces étapes (fiche : la citation à côté de l'étape). */
export async function readMailForEvents(sb: SupabaseClient, eventIds: string[]): Promise<MailRow[]> {
  if (eventIds.length === 0) return [];
  const { data, error } = await selectMail((columns) => sb.from("mail_message").select(columns).in("event_id", eventIds.slice(0, 200)));
  if (error) return [];
  return parseMailRows(data);
}

/**
 * Un refus reçu par e-mail attend-il la personne pour cette candidature (rattaché, ou parmi les
 * candidatures possibles) ? La fiche ne propose alors pas de relancer (28/10). Sans la 155 : non.
 */
export async function hasPendingRejection(sb: SupabaseClient, applicationId: string): Promise<boolean> {
  const { data, error } = await sb
    .from("mail_message")
    .select("id")
    .eq("fate", "pending")
    .eq("reading", "rejection")
    .or(`application_id.eq.${applicationId},candidates.cs.{${applicationId}}`)
    .limit(1);
  return !error && (data ?? []).length > 0;
}

export async function pendingMailCount(sb: SupabaseClient): Promise<number> {
  const { count, error } = await sb
    .from("mail_message")
    .select("id", { count: "exact", head: true })
    .eq("fate", "pending")
    .is("next_try_at", null);
  return error ? 0 : count ?? 0;
}

/**
 * Les candidatures que des messages ont créées (176) : la marque « trouvée dans tes e-mails »
 * de la carte et de la fiche. Jamais bloquant : sans la 176 (ou la 155), aucune marque.
 */
export async function readFoundMarks(sb: SupabaseClient): Promise<Record<string, FoundMark>> {
  const { data, error } = await sb
    .from("mail_message")
    .select("id,created_application,received_at,sender_domain")
    .not("created_application", "is", null)
    .limit(2000);
  return error ? {} : parseFoundMarks(data);
}

async function rowAfter(sb: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<MailRow> {
  const { data, error } = await sb.rpc(fn, args);
  if (error) throw new Error(isMissing(error) ? MAIL_UNAVAILABLE : error.message);
  const row = parseMailRow(Array.isArray(data) ? data[0] : data);
  if (!row) throw new Error("Message introuvable.");
  return row;
}

export const applyMail = (sb: SupabaseClient, id: string, applicationId: string | null, step: string | null) =>
  rowAfter(sb, "mail_apply", { p_id: id, p_application: applicationId, p_step: step });
export const dismissMail = (sb: SupabaseClient, id: string) => rowAfter(sb, "mail_dismiss", { p_id: id });

/**
 * Annuler : `mail_found_undo` (176) retire aussi la carte qu'un message a créée, si rien ne l'a
 * touchée depuis ; sans la 176, `mail_undo` comme avant.
 */
export async function undoMail(sb: SupabaseClient, id: string): Promise<MailRow> {
  const { data, error } = await sb.rpc("mail_found_undo", { p_id: id });
  if (isMissing(error)) return rowAfter(sb, "mail_undo", { p_id: id });
  if (error) throw new Error(error.message);
  const row = parseMailRow(Array.isArray(data) ? data[0] : data);
  if (!row) throw new Error("Message introuvable.");
  return row;
}

export const FOUND_UNAVAILABLE = "L'ajout des candidatures trouvées n'est pas encore disponible.";

/** Ajouter une candidature trouvée (176) : l'intitulé tapé quand l'e-mail ne l'écrit pas, le type d'un entretien. */
export async function addFoundMail(sb: SupabaseClient, id: string, title: string | null, step: string | null): Promise<MailRow> {
  const { data, error } = await sb.rpc("mail_found_add", { p_id: id, p_title: title, p_step: step });
  if (error) throw new Error(isMissing(error) ? FOUND_UNAVAILABLE : error.message);
  const row = parseMailRow(Array.isArray(data) ? data[0] : data);
  if (!row) throw new Error("Message introuvable.");
  return row;
}

/** « Tout ajouter » (176) : les lignes changées. */
export async function addAllFoundMail(sb: SupabaseClient): Promise<MailRow[]> {
  const { data, error } = await sb.rpc("mail_found_add_all");
  if (error) throw new Error(isMissing(error) ? FOUND_UNAVAILABLE : error.message);
  return parseMailRows(data);
}

export async function forgetMail(sb: SupabaseClient, id: string): Promise<void> {
  const { error } = await sb.from("mail_message").delete().eq("id", id);
  if (error) throw new Error(isMissing(error) ? MAIL_UNAVAILABLE : error.message);
}

export async function inboundAddress(sb: SupabaseClient, rotate: boolean): Promise<string> {
  const { data, error } = await sb.rpc(rotate ? "mail_inbound_rotate" : "mail_inbound_address");
  if (error) throw new Error(isMissing(error) ? "L'adresse de suivi n'est pas encore ouverte." : error.message);
  return String(data ?? "");
}

/* ------------------------------------------------------------------ */
/* « Connecter Gmail » (177)                                            */
/* ------------------------------------------------------------------ */

const GMAIL_COLUMNS =
  "address,connected_at,backfill_since,backfill_until,backfill_done_at,backfill_read,backfill_found,error";

/** La boîte connectée du compte (jamais le jeton) et les places ; sans la 177, `available` est faux. */
export async function readGmail(sb: SupabaseClient, configured: boolean): Promise<GmailState> {
  const [box, slots] = await Promise.all([
    sb.from("mail_gmail").select(GMAIL_COLUMNS).maybeSingle(),
    sb.rpc("mail_gmail_slots"),
  ]);
  if (box.error || slots.error) return { ...GMAIL_OFF, configured };
  const places = parseSlots(slots.data);
  return {
    available: true,
    configured,
    box: parseGmailBox(box.data),
    slots: places ? { cap: places.cap, used: places.used } : null,
  };
}

/** Une boîte encore connectée, abonnement ou non (page d'abonnement : la déconnecter reste permis). */
export async function gmailStillConnected(sb: SupabaseClient): Promise<boolean> {
  const { data, error } = await sb.rpc("mail_gmail_slots");
  return !error && parseSlots(data)?.connected === true;
}

/** Déconnecter : la base efface la boîte et met son jeton en file de révocation (le worker le
 * révoque chez Google) ; rien ne revient au navigateur. Vrai si une boîte était connectée. */
export async function forgetGmail(sb: SupabaseClient): Promise<boolean> {
  const { data, error } = await sb.rpc("mail_gmail_forget");
  if (error) throw new Error(isMissing(error) ? "La connexion Gmail n'est pas encore ouverte." : error.message);
  return data === true;
}

/** L'adresse de suivi a-t-elle reçu des e-mails aujourd'hui (le compteur de la 156, jamais un contenu) ? */
export async function inboundToday(sb: SupabaseClient, todayIso: string): Promise<number | null> {
  const { data, error } = await sb.from("mail_inbound").select("day,day_count").maybeSingle();
  if (error) return null;
  const row = data as { day?: unknown; day_count?: unknown } | null;
  return row && row.day === todayIso && typeof row.day_count === "number" ? row.day_count : 0;
}

/** Confirmer (ou corriger) l'intitulé d'une candidature créée sans intitulé écrit (200). */
export const confirmFoundTitle = (sb: SupabaseClient, id: string, title: string | null) =>
  rowAfter(sb, "mail_found_confirm", { p_id: id, p_title: title });
