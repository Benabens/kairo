/**
 * « Mon CV » en base (migration 165) : lignes et fiches, file des propositions, préparations
 * d'entretien, réponses préparées. Le client est injecté (session du compte : la RLS ne rend
 * que ses lignes ; la base refuse qu'il écrive une proposition).
 *
 * Table absente — la 165 n'est pas encore appliquée : `available: false`, sans erreur ; la
 * page le dit.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { PRO_ONLY } from "../paywall";
import { parsePrep, type Prep } from "./interview";
import type { SplitPlan, SavedLine } from "./plan";
import { parseProposal, parseSheet, type CvLine, type Proposal, type Sheet } from "./sheet";
import type { LineKind } from "./split";

/** `paywall` (190) : le compte n'a pas d'abonnement — « Réservé à l'abonnement Pro », jamais un quota. */
export type ProposalError = "quota" | "cap" | "closed" | "error" | "paywall";

export interface CvRow extends CvLine {
  position: number;
  retiredAt: string | null;
  proposal: Proposal | null;
  proposalAt: string | null;
  requestedAt: string | null;
  proposalError: ProposalError | null;
  proposalRetryAt: string | null;
}

export type CvRead = { available: true; lines: CvRow[] } | { available: false };

interface Row {
  id: string;
  position: number;
  kind: LineKind;
  section: string | null;
  parent_id: string | null;
  text: string;
  retired_at: string | null;
  sheet: unknown;
  proposal: unknown;
  proposal_at: string | null;
  requested_at: string | null;
  proposal_error: ProposalError | null;
  proposal_retry_at: string | null;
}

const COLUMNS = "id,position,kind,section,parent_id,text,retired_at,sheet,proposal,proposal_at,requested_at,proposal_error,proposal_retry_at";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (id: unknown): id is string => typeof id === "string" && UUID.test(id);

/** La table (ou la RPC) n'existe pas encore : sa migration n'est pas appliquée. */
export function isMissing(error: { code?: string }): boolean {
  return error.code === "PGRST205" || error.code === "42P01" || error.code === "PGRST202";
}

export function toRow(r: Row): CvRow {
  return {
    id: r.id,
    position: r.position,
    kind: r.kind,
    section: r.section,
    parentId: r.parent_id,
    text: r.text,
    retiredAt: r.retired_at,
    sheet: parseSheet(r.sheet),
    proposal: parseProposal(r.proposal),
    proposalAt: r.proposal_at,
    requestedAt: r.requested_at,
    proposalError: r.proposal_error,
    proposalRetryAt: r.proposal_retry_at,
  };
}

export async function readCv(sb: SupabaseClient): Promise<CvRead> {
  const { data, error } = await sb.from("cv_line").select(COLUMNS).order("position").order("created_at").limit(300);
  if (error) {
    if (isMissing(error)) return { available: false };
    throw new Error(error.message);
  }
  return { available: true, lines: ((data ?? []) as Row[]).map(toRow) };
}

/** L'état des propositions d'une ligne, tel que le worker l'écrit : ce que relit l'attente d'une proposition. */
export type CvQueueRow = Pick<CvRow, "id" | "proposal" | "proposalAt" | "requestedAt" | "proposalError" | "proposalRetryAt">;
const QUEUE_COLUMNS = "id,proposal,proposal_at,requested_at,proposal_error,proposal_retry_at";

/**
 * Les seules lignes qui attendent (ou viennent de recevoir) une proposition, et leurs seules colonnes de
 * file : pendant l'attente, la page relisait tout le CV toutes les 8 secondes (texte, fiches, documents,
 * discussions — egress, docs/egress.md). `ids` : les lignes que l'écran attend (300 au plus).
 */
export async function readCvQueue(sb: SupabaseClient, ids: string[]): Promise<CvQueueRow[]> {
  if (!ids.length) return [];
  const { data, error } = await sb.from("cv_line").select(QUEUE_COLUMNS).in("id", ids.slice(0, 300));
  if (error) throw new Error(error.message);
  return ((data ?? []) as Pick<Row, "id" | "proposal" | "proposal_at" | "requested_at" | "proposal_error" | "proposal_retry_at">[]).map((r) => ({
    id: r.id,
    proposal: parseProposal(r.proposal),
    proposalAt: r.proposal_at,
    requestedAt: r.requested_at,
    proposalError: r.proposal_error,
    proposalRetryAt: r.proposal_retry_at,
  }));
}

/** Ce qu'il faut savoir des lignes enregistrées pour planifier un nouveau découpage. */
export function savedLines(lines: CvRow[]): SavedLine[] {
  return lines.map((l) => ({
    id: l.id,
    text: l.text,
    retiredAt: l.retiredAt,
    hasContent: l.proposal !== null || JSON.stringify(l.sheet) !== JSON.stringify(parseSheet({})),
  }));
}

export async function saveSplit(sb: SupabaseClient, plan: SplitPlan): Promise<void> {
  const { error } = await sb.rpc("cv_split_save", { p_lines: plan.lines, p_retire: plan.retire, p_remove: plan.remove });
  if (error) throw new Error(/cv_line_cap/.test(error.message) ? "300 lignes au plus : supprime des lignes retirées du CV." : error.message);
}

export async function saveSheet(sb: SupabaseClient, id: string, sheet: Sheet): Promise<void> {
  if (!isUuid(id)) throw new Error("ligne inconnue");
  const { error } = await sb.from("cv_line").update({ sheet: parseSheet(sheet) }).eq("id", id);
  if (error) throw new Error(error.message);
}

export async function updateLineText(sb: SupabaseClient, id: string, text: string): Promise<void> {
  const clean = text.trim().slice(0, 2000);
  if (!isUuid(id) || !clean) throw new Error("ligne invalide");
  const { error } = await sb.from("cv_line").update({ text: clean }).eq("id", id);
  if (error) throw new Error(error.message);
}

export async function deleteLine(sb: SupabaseClient, id: string): Promise<void> {
  if (!isUuid(id)) throw new Error("ligne inconnue");
  const { error } = await sb.from("cv_line").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

/** Lignes demandées en une fois au plus (même borne que la RPC `cv_sheet_request`). */
export const MAX_REQUEST = 60;

/** Demander une proposition pour des lignes (RPC `cv_sheet_request`) : le message est pour l'écran. */
export async function requestSheets(sb: SupabaseClient, ids: string[]): Promise<void> {
  const valid = [...new Set(ids.filter(isUuid))].slice(0, MAX_REQUEST);
  if (valid.length === 0) throw new Error("Aucune ligne à proposer.");
  const { error } = await sb.rpc("cv_sheet_request", { p_line_ids: valid });
  if (!error) return;
  if (error.code === "54000") throw new Error("Trop de demandes en une heure : réessaie un peu plus tard.");
  if (/paywall|abonnement|subscription/i.test(error.message)) throw new Error(`${PRO_ONLY} : les propositions de fiche en font partie.`);
  if (/retirée|inconnue/.test(error.message)) throw new Error("Une de ces lignes n'est plus dans ton CV : recharge la page.");
  throw new Error(error.message);
}

export async function readPrep(sb: SupabaseClient, applicationId: string): Promise<Prep> {
  if (!isUuid(applicationId)) return parsePrep(null);
  const { data, error } = await sb.from("cv_interview").select("pinned,hidden,questions,practice").eq("application_id", applicationId).maybeSingle();
  if (error) {
    if (isMissing(error)) return parsePrep(null);
    throw new Error(error.message);
  }
  return parsePrep(data);
}

export async function savePrep(sb: SupabaseClient, applicationId: string, prep: Prep): Promise<void> {
  if (!isUuid(applicationId)) throw new Error("candidature inconnue");
  const clean = parsePrep(prep);
  const { error } = await sb.from("cv_interview").upsert({ application_id: applicationId, ...clean }, { onConflict: "application_id" });
  if (error) throw new Error(error.message);
}

export async function readAnswers(sb: SupabaseClient): Promise<Record<string, string>> {
  const { data, error } = await sb.from("cv_answer").select("question_key,answer").limit(500);
  if (error) {
    if (isMissing(error)) return {};
    throw new Error(error.message);
  }
  return Object.fromEntries(((data ?? []) as { question_key: string; answer: string }[]).map((r) => [r.question_key, r.answer]));
}

const KEY = /^[a-z0-9][a-z0-9_.-]{0,79}$/;

/** Une réponse préparée à une question commune ; vide : elle est effacée. */
export async function saveAnswer(sb: SupabaseClient, key: string, answer: string): Promise<void> {
  if (!KEY.test(key)) throw new Error("question inconnue");
  const text = answer.slice(0, 6000);
  const { error } = text.trim()
    ? await sb.from("cv_answer").upsert({ question_key: key, answer: text }, { onConflict: "user_id,question_key" })
    : await sb.from("cv_answer").delete().eq("question_key", key);
  if (error) throw new Error(error.message);
}
