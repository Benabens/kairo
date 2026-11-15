/**
 * « Mon CV » depuis Claude (refonte du 02/11, brief cv-v3 et son complément) — sous le jeton du
 * compte (RLS + paywall), avec les RÈGLES DE L'APP, copiées telles quelles par `npm run sync:cv`
 * dans `generated/cv-rules.ts` (témoin : `cv.test.mts`) :
 *   - la Fiche d'une Ligne telle que l'écran la montre (`ficheView` : la parole de la personne
 *     d'abord, ce que Kairo a rangé ensuite, chaque citation revérifiée, les nombres sans source
 *     « à confirmer ») ;
 *   - le Jury : verdicts, objections, conflits, décisions (`choose`, `chooseInConflict`), ordre de
 *     bataille, Version adaptée, plan du Crible (`basePlan`) et PDF d'une page (`composePdf`).
 *
 * Ce qui ne sort jamais : l'en-tête du PDF (coordonnées) — il n'est lu que pour composer le PDF ;
 * une ligne de CV ou un message dans un journal.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { fromDbError, KairoError } from "../core/errors.js";
import { OPPORTUNITY_VIEW } from "./columns.js";
import { writeError } from "./ecritures.js";
import * as rules from "./generated/cv-rules.js";

// ------------------------------------------------------------ types (sous-ensemble de l'app)

export type LineKind = "education" | "experience" | "bullet" | "project" | "skills" | "activity";
export const KIND_LABEL: Record<LineKind, string> = {
  education: "Formation",
  experience: "Expérience",
  bullet: "Puce",
  project: "Projet",
  skills: "Compétences",
  activity: "Activité",
};

export interface CvLine {
  id: string;
  kind: LineKind;
  section: string | null;
  parentId: string | null;
  text: string;
  position: number;
  retiredAt: string | null;
  sheet: Record<string, unknown>;
}

export type Judge = "ats" | "recruiter" | "manager" | "request";
export type Severity = "blocking" | "important" | "minor";

export interface Correction {
  action: "rewrite" | "clarify" | "move" | "remove";
  text?: string;
  unsourced?: string[];
  before?: string | null;
  after?: string | null;
  scope?: "line" | "section";
}
export interface Objection {
  id: string;
  line: string | null;
  severity: Severity | null;
  judges: Judge[];
  reasons: { judge: Judge; reason: string; severity?: Severity }[];
  correction: Correction | null;
  dropped?: { why: string; terms: string[] };
}
export interface Decision {
  choice: "keep" | "dismiss" | "edit";
  text?: string;
  confirmed?: boolean;
  replacedBy?: string;
}
export interface Adaptation {
  id: string;
  opportunityId: string;
  scope: "offer" | "base";
  targets: { headline: string; keywords: string[]; companies: { company: string; tier: 1 | 2 }[] };
  verdicts: Partial<Record<Judge, string>>;
  battle: { id: string; scope: "everywhere" | "here" | null; why: string }[];
  appliedAt: string | null;
  base: { id: string; position: number; kind: LineKind; section: string | null; parentId: string | null; text: string }[];
  juryStatus: "queued" | "done" | "quota" | "cap" | "closed" | "error" | null;
  juryAt: string | null;
  juryRetryAt: string | null;
  objections: Objection[];
  request: string;
  requestStatus: string | null;
  requestCount: number;
  requestCorrections: Objection[];
  decisions: Record<string, Decision>;
  manual: { id: string; line: string; correction: Correction }[];
  header: { name: string; contacts: string[] };
  pdfAt: string | null;
  pdfDigest: string | null;
}
export interface Verdict {
  judge: Judge;
  said: string | null;
  worst: Severity | null;
  total: number;
  open: number;
  decided: number;
}
export interface ShownItem {
  key: string;
  part: string;
  by: "you" | "kairo" | "cv";
  text: string;
  answer?: string;
  url?: string;
  say?: string;
  why?: string;
  sources: { label: string; quote: string }[];
  toConfirm: boolean;
  missing: string[];
}
export interface ChatMessage {
  id: string;
  author: "person" | "kairo" | "claude";
  via: string | null;
  kind: string | null;
  title: string | null;
  body: string;
  createdAt: string;
}

/** La façade typée de la copie générée (le code de l'app, sans ses types). */
export const cvRules = rules as unknown as {
  ficheView(input: { line: unknown; lines: unknown[]; fiche: unknown[] | null; messages: ChatMessage[] }): {
    parts: Record<string, ShownItem[]>;
    count: number;
    toConfirm: number;
  };
  parseChatFiche(raw: unknown): unknown[];
  parseMessages(raw: unknown): ChatMessage[];
  parseSheet(raw: unknown): Record<string, unknown>;
  firstLine(text: string): string;
  PART_LABEL: Record<string, string>;
  FICHE_PARTS: readonly string[];
  MATERIAL_LABEL: Record<string, string>;
  parseAdaptation(row: Record<string, unknown>): Adaptation;
  choose(
    c: { decisions: Adaptation["decisions"]; manual: Adaptation["manual"] },
    all: Objection[],
    id: string,
    d: Decision | null,
  ): { decisions: Adaptation["decisions"]; manual: Adaptation["manual"] };
  chooseInConflict(
    c: { decisions: Adaptation["decisions"]; manual: Adaptation["manual"] },
    all: Objection[],
    members: Objection[],
    id: string,
    d: Decision,
  ): { decisions: Adaptation["decisions"]; manual: Adaptation["manual"] };
  conflictsOf(all: Objection[]): Map<string, Objection[]>;
  verdictsOf(a: Adaptation): Verdict[];
  battleOf(a: Adaptation): { objection: Objection; scope: "everywhere" | "here" | null; why: string; decided: boolean }[];
  progressOf(a: Adaptation): { decided: number; total: number };
  trayOf(o: Objection): "decide" | "confirm" | "none";
  needsConfirm(o: Objection): boolean;
  isDecided(o: Objection, d: Decision | undefined): boolean;
  effectiveCorrections(a: Adaptation): unknown[];
  adaptedVersion(base: Adaptation["base"], applied: unknown[]): unknown[];
  basePlan(a: Adaptation): { id: string; position: number; text: string; removed: boolean }[];
  changedLines(a: Adaptation): { id: string; position: number; text: string; removed: boolean }[];
  revertMessage(restored: number, kept: number): string;
  digestOf(version: unknown[], header: Adaptation["header"]): string;
  targetsSummary(t: Adaptation["targets"]): string;
  composePdf(version: unknown[], header: Adaptation["header"]): Promise<Uint8Array>;
  TooLong: new (...args: never[]) => Error & { overflowLines: number };
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const missing = (error: { code?: string }) => error.code === "PGRST205" || error.code === "42P01" || error.code === "PGRST202";
const before198 = (error: { code?: string; message?: string }) =>
  error.code === "42703" || error.code === "PGRST204" || /does not exist/i.test(error.message ?? "");

function notOpen(): KairoError {
  return new KairoError(
    "indisponible",
    "Cette partie de « Mon CV » n'est pas encore ouverte sur ton compte (mise à jour de la base attendue).",
  );
}

// ------------------------------------------------------------ les lignes et leur Discussion

const LINE_COLUMNS = "id,position,kind,section,parent_id,text,retired_at,sheet";

export async function readLines(sb: SupabaseClient): Promise<CvLine[]> {
  const { data, error } = await sb.from("cv_line").select(LINE_COLUMNS).order("position").order("created_at").limit(300);
  if (error) {
    if (missing(error)) throw new KairoError("introuvable", "« Mon CV » n'est pas encore ouvert sur ton compte.");
    throw fromDbError(error);
  }
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: String(r.id),
    kind: r.kind as LineKind,
    section: (r.section as string | null) ?? null,
    parentId: (r.parent_id as string | null) ?? null,
    text: String(r.text),
    position: Number(r.position) || 0,
    retiredAt: (r.retired_at as string | null) ?? null,
    sheet: (r.sheet as Record<string, unknown>) ?? {},
  }));
}

/** Les lignes du CV actuel, dans l'ordre : leur numéro (1, 2…) est leur rang ici. */
export const liveLines = (lines: CvLine[]): CvLine[] => lines.filter((l) => !l.retiredAt);

/** Une ligne par son identifiant (actuelle ou hors du CV) ou son numéro dans le CV actuel. */
export function resolveLine(lines: CvLine[], input: { ligne_id?: string; numero?: number }): CvLine {
  if (input.ligne_id) {
    const found = lines.find((l) => l.id === input.ligne_id);
    if (!found)
      throw new KairoError("introuvable", "Cette ligne n'est pas dans ton CV (identifiant inconnu) : relis la liste avec `mon_cv`.");
    return found;
  }
  if (input.numero === undefined) throw new KairoError("entree_invalide", "Indique la ligne : `ligne_id`, ou son `numero` dans `mon_cv`.");
  const live = liveLines(lines);
  const found = live[input.numero - 1];
  if (!found) throw new KairoError("introuvable", `Ton CV a ${live.length} lignes : pas de n° ${input.numero}.`);
  return found;
}

export interface ChatRead {
  status: string | null;
  fiche: unknown[];
}

export async function readChats(sb: SupabaseClient): Promise<Map<string, ChatRead>> {
  const { data, error } = await sb.from("cv_line_chat").select("line_id,status,fiche").limit(300);
  if (error) {
    if (missing(error)) return new Map();
    throw fromDbError(error);
  }
  return new Map(
    ((data ?? []) as Record<string, unknown>[]).map((r) => [
      String(r.line_id),
      { status: (r.status as string | null) ?? null, fiche: cvRules.parseChatFiche(r.fiche) },
    ]),
  );
}

export async function readMessages(sb: SupabaseClient, lineId?: string): Promise<(ChatMessage & { lineId: string })[]> {
  let q = sb.from("cv_line_message").select("id,line_id,author,via,kind,title,body,created_at");
  if (lineId) q = q.eq("line_id", lineId);
  const { data, error } = await q.order("created_at").limit(lineId ? 400 : 2000);
  if (error) {
    if (missing(error)) return [];
    throw fromDbError(error);
  }
  const rows = (data ?? []) as Record<string, unknown>[];
  const parsed = cvRules.parseMessages(rows);
  return parsed.map((m, i) => ({ ...m, lineId: String(rows[i]?.line_id ?? lineId ?? "") }));
}

/** La Fiche d'une ligne, telle que l'écran la montre. */
export function ficheOf(line: CvLine, lines: CvLine[], chat: ChatRead | undefined, messages: ChatMessage[]) {
  const asApp = (l: CvLine) => ({
    id: l.id,
    kind: l.kind,
    section: l.section,
    parentId: l.parentId,
    text: l.text,
    sheet: cvRules.parseSheet(l.sheet),
  });
  return cvRules.ficheView({ line: asApp(line), lines: lines.map(asApp), fiche: chat ? chat.fiche : null, messages });
}

export const MATERIAL_KIND = { texte: "text", notes: "notes", depot: "repo", document: "document", conversation: "conversation" } as const;

const CHAT_HINT: Record<string, string> = {
  "cv_chat:rate": "Trop d'ajouts en une heure : réessaie un peu plus tard.",
  "cv_chat:line_unknown": "Cette ligne n'est plus dans ton CV : relis la liste avec `mon_cv`.",
  "cv_chat:too_long": "20 000 caractères au plus par ajout : résume d'abord.",
  "cv_chat:empty": "Le contenu est vide.",
};

function rpcError(error: { code?: string; message?: string; hint?: string | null }, hints: Record<string, string>): KairoError {
  const known = error.hint ? hints[error.hint] : undefined;
  if (known)
    return new KairoError(
      error.code === "54000"
        ? "quota_depasse"
        : error.hint?.endsWith(":paywall")
          ? "abonnement_requis"
          : error.hint?.endsWith("base_changed")
            ? "conflit"
            : "entree_invalide",
      known,
      { logDetail: `${error.code} ${error.hint}` },
    );
  if (missing(error)) return notOpen();
  if (error.code === "54000") return new KairoError("quota_depasse", "Trop de demandes en une heure : réessaie un peu plus tard.");
  return writeError({ code: error.code, message: error.message ?? "" });
}

export async function addMaterial(sb: SupabaseClient, lineId: string, title: string, kind: string, body: string): Promise<string> {
  const { data, error } = await sb.rpc("cv_material_add", { p_line: lineId, p_title: title, p_kind: kind, p_body: body });
  if (error) throw rpcError(error, CHAT_HINT);
  return String(data);
}

// ------------------------------------------------------------ le Jury

const ADAPT_COLUMNS =
  "id,opportunity_id,base,base_at,jury_status,jury_at,jury_retry_at,objections,request,request_status,request_count,request_corrections,decisions,manual,header,pdf_at,pdf_digest,scope,targets,verdicts,battle,applied_at,updated_at";

const JURY_HINT: Record<string, string> = {
  "cv_jury:rate": "Trop de demandes en une heure : réessaie un peu plus tard.",
  "cv_jury:base_empty": "Ton CV n'est pas encore découpé : enregistre-le dans Mon CV (app.kairocareer.app/cv), puis relance.",
  "cv_jury:offer_unknown": "Cette offre n'est pas visible sur ton compte.",
  "cv_jury:two_per_pass": "Deux demandes par passe : relance le jury pour en faire une autre.",
  "cv_jury:jury_first": "La demande suit un jury lu : attends son résultat, ou relance-le.",
  "cv_jury:empty_request": "La demande est vide.",
  "cv_jury:too_long": "2 000 caractères au plus.",
  "cv_jury:unknown_adaptation": "Ce jury n'existe plus : relance-le.",
  "cv_jury:paywall": "Le jury demande un abonnement Kairo actif.",
  "cv_review:base_changed": "Ton CV de base a changé depuis ce jury : relance-le (`lancer_jury`) avant d'appliquer.",
  "cv_review:unknown": "Ce jury n'existe plus : relance-le.",
  "cv_review:shape": "La version à appliquer est incomplète : relis le jury avec `resultat_jury`.",
  "cv_review:revision_unknown": "Rien à annuler : aucune application de jury sur ton CV.",
  "cv_review:already_reverted": "Cette application est déjà annulée.",
  "cv_review:already_applied": "Ce jury est déjà appliqué à ton CV : `annuler_crible` d'abord pour le rejouer.",
};
export const juryError = (error: { code?: string; message?: string; hint?: string | null }) => rpcError(error, JURY_HINT);

export interface JuryRow {
  adaptation: Adaptation;
  updatedAt: string;
}

/** Le jury d'une offre (`offerId`), ou le Crible (sans offre) ; null s'il n'a jamais été lancé. */
export async function readJury(sb: SupabaseClient, offerId: string | null): Promise<JuryRow | null> {
  const q = sb.from("cv_adaptation").select(ADAPT_COLUMNS);
  const { data, error } = await (offerId ? q.eq("opportunity_id", offerId) : q.eq("scope", "base")).maybeSingle();
  if (error) {
    if (missing(error) || before198(error)) throw notOpen();
    throw fromDbError(error);
  }
  if (!data) return null;
  const row = data as Record<string, unknown>;
  return { adaptation: cvRules.parseAdaptation(row), updatedAt: String(row.updated_at ?? "") };
}

export async function readOffer(
  sb: SupabaseClient,
  offerId: string,
): Promise<{ id: string; title: string; company: string; expired: boolean } | null> {
  if (!UUID.test(offerId)) return null;
  const { data, error } = await sb.from(OPPORTUNITY_VIEW).select("id,title,company,expired_at").eq("id", offerId).maybeSingle();
  if (error || !data) return null;
  const o = data as Record<string, unknown>;
  return { id: String(o.id), title: String(o.title ?? ""), company: String(o.company ?? ""), expired: Boolean(o.expired_at) };
}

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/**
 * Une offre par une recherche : d'abord parmi les candidatures suivies du compte (Wishlist,
 * Pipeline), puis dans le catalogue (titre ou entreprise, chaque mot). Plusieurs : la liste, à
 * choisir par son identifiant ; aucune : introuvable.
 */
export async function findOffers(sb: SupabaseClient, query: string): Promise<{ id: string; title: string; company: string }[]> {
  const words = fold(query)
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  if (words.length === 0) return [];
  const matches = (o: { title: string; company: string }) => words.every((w) => fold(`${o.title} ${o.company}`).includes(w));
  const apps = await sb.from("application").select("opportunity_id,status").limit(500);
  const tracked = ((apps.data ?? []) as { opportunity_id: string; status: string }[]).filter(
    (a) => !["ignored", "rejected", "ghosted"].includes(a.status),
  );
  if (tracked.length) {
    const offers = await sb
      .from(OPPORTUNITY_VIEW)
      .select("id,title,company")
      .in(
        "id",
        tracked.map((a) => a.opportunity_id),
      );
    const mine = ((offers.data ?? []) as { id: string; title: string; company: string }[]).filter(matches);
    if (mine.length) return mine;
  }
  let q = sb.from(OPPORTUNITY_VIEW).select("id,title,company");
  for (const w of words.slice(0, 4)) q = q.or(`title.ilike.%${w.replace(/[%_,()]/g, "")}%,company.ilike.%${w.replace(/[%_,()]/g, "")}%`);
  const { data } = await q.limit(10);
  return ((data ?? []) as { id: string; title: string; company: string }[]).filter(matches);
}

export async function startJury(sb: SupabaseClient, offerId: string | null): Promise<void> {
  const { error } = offerId ? await sb.rpc("cv_jury_request", { p_opportunity: offerId }) : await sb.rpc("cv_review_request");
  if (error) throw juryError(error);
}

export async function sendRequest(sb: SupabaseClient, adaptationId: string, text: string): Promise<void> {
  const { error } = await sb.rpc("cv_jury_request_more", { p_adaptation: adaptationId, p_text: text });
  if (error) throw juryError(error);
}

/**
 * Enregistrer les décisions et corrections : UPDATE ÉTROIT de ces deux colonnes, conditionné par
 * `updated_at` (une décision prise dans l'app entre-temps n'est jamais écrasée : conflit).
 */
export async function saveChoices(
  sb: SupabaseClient,
  row: JuryRow,
  choices: { decisions: Adaptation["decisions"]; manual: Adaptation["manual"] },
): Promise<{ avant: Record<string, unknown>; depuis: string | undefined }> {
  // Les valeurs telles qu'en base (pas la lecture normalisée) : ce que `annuler` remettra.
  const before = await sb.from("cv_adaptation").select("decisions,manual").eq("id", row.adaptation.id).maybeSingle();
  if (before.error) throw writeError(before.error);
  const raw = (before.data ?? {}) as { decisions?: unknown; manual?: unknown };
  const avant = { decisions: raw.decisions ?? {}, manual: raw.manual ?? [] };
  const { data, error } = await sb
    .from("cv_adaptation")
    .update({ decisions: choices.decisions, manual: choices.manual })
    .eq("id", row.adaptation.id)
    .eq("updated_at", row.updatedAt)
    .select("id,updated_at");
  if (error) throw writeError(error);
  const rows = (data ?? []) as { updated_at?: string }[];
  if (rows.length === 0)
    throw new KairoError("conflit", "Ce jury vient d'être modifié dans l'app : relis-le avec `resultat_jury`, puis redécide.");
  return { avant, depuis: rows[0].updated_at };
}

export async function applyReview(sb: SupabaseClient, a: Adaptation): Promise<string> {
  const { data, error } = await sb.rpc("cv_base_apply", { p_adaptation: a.id, p_lines: cvRules.basePlan(a) });
  if (error) throw juryError(error);
  return String(data);
}

export async function lastRevision(sb: SupabaseClient): Promise<{ id: string; revertedAt: string | null } | null> {
  const { data, error } = await sb
    .from("cv_base_revision")
    .select("id,created_at,reverted_at")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    if (missing(error)) throw notOpen();
    throw fromDbError(error);
  }
  return data
    ? {
        id: String((data as Record<string, unknown>).id),
        revertedAt: ((data as Record<string, unknown>).reverted_at as string | null) ?? null,
      }
    : null;
}

export async function revert(sb: SupabaseClient, revisionId: string): Promise<{ restored: number; kept: number }> {
  const { data, error } = await sb.rpc("cv_base_revert", { p_revision: revisionId });
  if (error) throw juryError(error);
  const got = (data ?? {}) as { restored?: number; kept?: number };
  return { restored: Number(got.restored) || 0, kept: Number(got.kept) || 0 };
}

export const ADAPTED_BUCKET = "cv-adapted";
export const adaptedPath = (userId: string, adaptationId: string) => `${userId}/${adaptationId}.pdf`;

/** L'en-tête du PDF : celui de l'Adaptation, sinon celui du profil candidat (comme l'écran le pré-remplit). */
export async function headerFor(sb: SupabaseClient, a: Adaptation): Promise<Adaptation["header"]> {
  if (a.header.name.trim() || a.header.contacts.length) return a.header;
  const { data } = await sb.from("apply_profile").select("data").maybeSingle();
  const profile = ((data as Record<string, unknown> | null)?.data ?? {}) as {
    identity?: Record<string, string>;
    links?: Record<string, string>;
  };
  const id = profile.identity ?? {};
  const links = profile.links ?? {};
  const short = (url: string) => url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");
  const name = [id.first_name, id.last_name]
    .filter((s) => typeof s === "string" && s.trim())
    .join(" ")
    .trim();
  const contacts = [id.email, id.phone, links.linkedin, links.github, links.website]
    .filter((s): s is string => typeof s === "string" && Boolean(s.trim()))
    .map((s) => short(s.trim()));
  return { name, contacts };
}
