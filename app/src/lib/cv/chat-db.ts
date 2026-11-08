/**
 * « Mon CV » — la Discussion d'une Ligne en base (migration 198) : ses messages, son état et la
 * Fiche que Kairo a rangée. Le client est injecté (session du compte : la RLS ne rend que ses
 * Discussions ; la base refuse qu'il écrive au nom de Kairo ou de Claude, ou la Fiche rangée).
 *
 * Table absente — la 198 n'est pas encore appliquée : `available: false`, sans erreur ; la page
 * garde alors l'ancienne fiche.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { PRO_ONLY } from "../paywall";
import { isMissing, isUuid } from "./db";
import { parseChatFiche, parseMessages, type ChatMessage, type FicheItem } from "./fiche";

export type ChatStatus = "queued" | "done" | "quota" | "cap" | "closed" | "error";

export interface ChatState {
  lineId: string;
  status: ChatStatus | null;
  requestedAt: string | null;
  answeredAt: string | null;
  retryAt: string | null;
  fiche: FicheItem[];
}

export type ChatsRead = { available: true; chats: Map<string, ChatState> } | { available: false };

const STATUSES = new Set<ChatStatus>(["queued", "done", "quota", "cap", "closed", "error"]);
const CHAT_COLUMNS = "line_id,status,requested_at,answered_at,retry_at,fiche";
export const MESSAGE_COLUMNS = "id,author,via,kind,title,body,created_at";
/** Un message de la personne : la même borne que la RPC `cv_chat_send`. */
export const MAX_MESSAGE = 4000;

interface ChatRow {
  line_id: string;
  status: string | null;
  requested_at: string | null;
  answered_at: string | null;
  retry_at: string | null;
  fiche: unknown;
}

export function toChat(r: ChatRow): ChatState {
  return {
    lineId: r.line_id,
    status: STATUSES.has(r.status as ChatStatus) ? (r.status as ChatStatus) : null,
    requestedAt: r.requested_at,
    answeredAt: r.answered_at,
    retryAt: r.retry_at,
    fiche: parseChatFiche(r.fiche),
  };
}

/** L'état de toutes les Discussions du compte (repères de la page, Fiches rangées). */
export async function readChats(sb: SupabaseClient): Promise<ChatsRead> {
  const { data, error } = await sb.from("cv_line_chat").select(CHAT_COLUMNS).limit(300);
  if (error) {
    if (isMissing(error)) return { available: false };
    throw new Error(error.message);
  }
  return { available: true, chats: new Map(((data ?? []) as ChatRow[]).map((r) => [r.line_id, toChat(r)])) };
}

export interface Thread {
  chat: ChatState | null;
  messages: ChatMessage[];
}

/** La Discussion d'une Ligne : ses messages, dans l'ordre, et son état. */
export async function readThread(sb: SupabaseClient, lineId: string): Promise<Thread> {
  if (!isUuid(lineId)) return { chat: null, messages: [] };
  const [chat, messages] = await Promise.all([
    sb.from("cv_line_chat").select(CHAT_COLUMNS).eq("line_id", lineId).maybeSingle(),
    sb.from("cv_line_message").select(MESSAGE_COLUMNS).eq("line_id", lineId).order("created_at").limit(400),
  ]);
  if (chat.error && !isMissing(chat.error)) throw new Error(chat.error.message);
  if (messages.error && !isMissing(messages.error)) throw new Error(messages.error.message);
  return { chat: chat.data ? toChat(chat.data as ChatRow) : null, messages: parseMessages(messages.data ?? []) };
}

/**
 * Le message d'une RPC de la Discussion, pour l'écran : lu par son indice (`hint` des `raise` de
 * la 198), jamais par la phrase SQL.
 */
const RPC_MESSAGE: Record<string, string> = {
  "cv_chat:rate": "Trop de messages en une heure : réessaie un peu plus tard.",
  "cv_chat:empty": "Écris (ou dicte) quelque chose d'abord.",
  "cv_chat:too_long": "4 000 caractères au plus par message.",
  "cv_chat:line_unknown": "Cette ligne n'est plus dans ton CV : recharge la page.",
  "cv_chat:nothing": "Rien à relancer : Kairo a déjà répondu.",
  "cv_chat:paywall": `${PRO_ONLY} : la discussion en fait partie.`,
};

export function chatRpcMessage(error: { hint?: string | null; message: string }, fallback = "Ton message n'est pas parti. Réessaie."): string {
  const known = error.hint ? RPC_MESSAGE[error.hint] : undefined;
  if (known) return known;
  if (/paywall|abonnement|subscription/i.test(error.message)) return RPC_MESSAGE["cv_chat:paywall"];
  return fallback;
}

export async function sendMessage(sb: SupabaseClient, lineId: string, text: string, via: "keyboard" | "voice"): Promise<string> {
  if (!isUuid(lineId)) throw new Error("Cette ligne n'est plus dans ton CV : recharge la page.");
  const body = text.trim().slice(0, MAX_MESSAGE);
  const { data, error } = await sb.rpc("cv_chat_send", { p_line: lineId, p_text: body, p_via: via === "voice" ? "voice" : "keyboard" });
  if (error) throw new Error(chatRpcMessage(error));
  return String(data);
}

export async function retryTurn(sb: SupabaseClient, lineId: string): Promise<void> {
  if (!isUuid(lineId)) throw new Error("Cette ligne n'est plus dans ton CV : recharge la page.");
  const { error } = await sb.rpc("cv_chat_retry", { p_line: lineId });
  if (error) throw new Error(chatRpcMessage(error, "La relance n'est pas partie. Réessaie."));
}

/** Retirer un message (une Source que la personne ne veut plus) : ce qui ne tenait qu'à lui passe « à confirmer ». */
export async function deleteMessage(sb: SupabaseClient, messageId: string): Promise<void> {
  if (!isUuid(messageId)) throw new Error("Message inconnu.");
  const { error } = await sb.from("cv_line_message").delete().eq("id", messageId);
  if (error) throw new Error(error.message);
}
