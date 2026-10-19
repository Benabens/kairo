/**
 * Courrier en base (migrations 155-156) : lecture du journal, de l'état des boîtes et de
 * l'adresse de suivi ; appliquer, écarter, annuler, effacer. Le client est celui de la session :
 * la RLS ne rend que le courrier du compte, les fonctions vérifient qu'il est à lui.
 *
 * Sans la 155 : `available` est faux, l'écran le dit, rien ne casse. Sans la 156 : pas
 * d'adresse de suivi (la rubrique le dit).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseMailRow, parseMailRows, parseMailSource, type MailRow, type MailSource } from "./mail";

export const MAIL_UNAVAILABLE = "Le suivi des e-mails n'est pas encore disponible.";
const JOURNAL_LIMIT = 300;

const COLUMNS =
  "id,channel,received_at,sender_domain,subject,reading,quote,application_id,candidates,step,step_day,step_at," +
  "due_day,due_at,duration_min,platform,link,fate,decided_by,why,event_id,application(opportunity_id)";

function isMissing(error: { code?: string } | null): boolean {
  return !!error && ["PGRST202", "PGRST205", "42P01", "42883"].includes(error.code ?? "");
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
    sb.from("mail_message").select(COLUMNS).order("received_at", { ascending: false }).limit(JOURNAL_LIMIT),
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
  const { data, error } = await sb.from("mail_message").select(COLUMNS).in("event_id", eventIds.slice(0, 200));
  if (error) return [];
  return parseMailRows(data);
}

async function rowAfter(sb: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<MailRow> {
  const { data, error } = await sb.rpc(fn, args);
  if (error) throw new Error(isMissing(error) ? MAIL_UNAVAILABLE : error.message);
  const raw = Array.isArray(data) ? data[0] : data;
  const id = (raw as { id?: unknown } | null)?.id;
  // La fonction rend la ligne sans la jointure : on la relit avec l'offre de sa candidature.
  const { data: fresh } = await sb.from("mail_message").select(COLUMNS).eq("id", String(id ?? "")).maybeSingle();
  const row = parseMailRow(fresh ?? raw);
  if (!row) throw new Error("Message introuvable.");
  return row;
}

export const applyMail = (sb: SupabaseClient, id: string, applicationId: string | null, step: string | null) =>
  rowAfter(sb, "mail_apply", { p_id: id, p_application: applicationId, p_step: step });
export const dismissMail = (sb: SupabaseClient, id: string) => rowAfter(sb, "mail_dismiss", { p_id: id });
export const undoMail = (sb: SupabaseClient, id: string) => rowAfter(sb, "mail_undo", { p_id: id });

export async function forgetMail(sb: SupabaseClient, id: string): Promise<void> {
  const { error } = await sb.from("mail_message").delete().eq("id", id);
  if (error) throw new Error(isMissing(error) ? MAIL_UNAVAILABLE : error.message);
}

export async function inboundAddress(sb: SupabaseClient, rotate: boolean): Promise<string> {
  const { data, error } = await sb.rpc(rotate ? "mail_inbound_rotate" : "mail_inbound_address");
  if (error) throw new Error(isMissing(error) ? "L'adresse de suivi n'est pas encore ouverte." : error.message);
  return String(data ?? "");
}
