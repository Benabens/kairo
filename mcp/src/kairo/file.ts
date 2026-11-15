/**
 * La file « prochaines offres à candidater » (décisions de Ben du 04/11/2026, migration 199) :
 * la MÊME boîte que l'Inbox de l'app — toutes les offres vivantes, triées par note, jamais
 * masquées parce que la personne a déjà postulé dans la firme : marquées. La base calcule tout
 * (`inbox_queue`, `inbox_standing`) ; les mots sont ceux de l'app (`generated/apply-standing.ts`,
 * `npm run sync:standing`), jamais réécrits ici.
 *
 * Pagination par CURSEUR stable : la clé de tri de la dernière ligne rendue (note, note
 * provisoire, date de collecte, identifiant), passée telle quelle, opaque pour le modèle.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { fromDbError, KairoError } from "../core/errors.js";
import type { OpportunityRow } from "./columns.js";
import { type OpportunitySummary, summaryOf, todayIso } from "./format.js";
import * as words from "./generated/apply-standing.js";
import { MISSING_CODES } from "./lecture.js";
import { resolveCountry } from "./pays.js";
import { likeContains } from "./search-words.js";
import { inline } from "./tiers.js";

/** Ce que `standing` porte (miroir du type de l'app, `lib/apply-standing.ts`). */
export interface ApplyStanding {
  appliedCompany: { count: number; lastOn: string | null; lastStep: string; lastTitle: string } | null;
  flag: {
    kind: "forbidden" | "limit" | "wait";
    count: number | null;
    max: number | null;
    until: string | null;
    months: number | null;
    quote: string | null;
    url: string | null;
    source: "posting" | "careers" | "person";
  } | null;
  apply: { url: string | null; via: "direct" | "catalogue" | null; platform: string | null; accountRequired: boolean };
  badges?: { videoRequired?: boolean; ineligible?: boolean; ineligibleReason?: string | null };
}

interface InboxMark {
  applied: string | null;
  flag: { tone: "red" | "wait"; text: string; detail: string } | null;
  account: string | null;
}

const parse = words.parseApplyStanding as (raw: unknown) => ApplyStanding | null;
const markOf = words.inboxMarkOf as (s: ApplyStanding, company: string, today: string) => InboxMark;
const STEP_WORDS = words.STEP_WORDS as Record<string, string>;

export interface QueueRow extends OpportunityRow {
  standing?: unknown;
}

/** Une ligne de la file, telle que l'outil la rend. */
export interface QueueItem extends OpportunitySummary {
  video_requise: boolean;
  non_eligible: { phrase: string } | null;
  apply_url: string | null;
  ats: string | null;
  compte_requis: boolean;
  deja_candidate_entreprise: { nb: number; date: string | null; statut: string; dernier_poste: string } | null;
  drapeau: {
    type: "interdit" | "limite_atteinte" | "attendre";
    texte: string;
    phrase_source: string | null;
    source_url: string | null;
    jusqu_au: string | null;
  } | null;
}

const FLAG_TYPE = { forbidden: "interdit", limit: "limite_atteinte", wait: "attendre" } as const;

export function itemOf(row: QueueRow, today: string): QueueItem {
  const standing = parse(row.standing);
  const mark = standing ? markOf(standing, row.company ?? "", today) : null;
  const a = standing?.appliedCompany ?? null;
  const f = standing?.flag ?? null;
  return {
    ...summaryOf(row),
    video_requise: standing?.badges?.videoRequired === true,
    non_eligible:
      standing?.badges?.ineligible === true && standing.badges.ineligibleReason ? { phrase: standing.badges.ineligibleReason } : null,
    apply_url: standing?.apply.url ?? null,
    ats: standing?.apply.platform ?? null,
    compte_requis: standing?.apply.accountRequired ?? false,
    deja_candidate_entreprise: a
      ? { nb: a.count, date: a.lastOn, statut: STEP_WORDS[a.lastStep] ?? a.lastStep, dernier_poste: a.lastTitle }
      : null,
    drapeau:
      f && mark?.flag
        ? { type: FLAG_TYPE[f.kind], texte: mark.flag.text, phrase_source: f.quote, source_url: f.url, jusqu_au: f.until }
        : null,
  };
}

/** Ajoute le calcul commun de la RPC aux lignes lues hors `inbox_queue` (offres ignorées incluses). */
export async function withQueueStanding(sb: SupabaseClient, rows: OpportunityRow[], today = todayIso()): Promise<QueueItem[]> {
  if (rows.length === 0) return [];
  const { data, error } = await sb.rpc("inbox_standing", { p_ids: rows.map((row) => row.id), p_today: today });
  if (error) {
    if (MISSING_CODES.has(error.code ?? "")) return rows.map((row) => itemOf(row, today));
    throw fromDbError(error);
  }
  const standing = (data ?? {}) as Record<string, unknown>;
  return rows.map((row) => itemOf({ ...row, standing: standing[row.id] }, today));
}

/** Le curseur rendu au modèle : la clé de tri de la base, en base64url (opaque, vérifiée au retour). */
export function encodeCursor(raw: string | null): string | null {
  return raw ? Buffer.from(raw, "utf8").toString("base64url") : null;
}

const RAW_CURSOR = /^-?\d+\|(true|false)\|[^|]{10,40}\|[0-9a-f-]{36}$/;

export function decodeCursor(cursor: string | undefined): string | null {
  if (!cursor) return null;
  const raw = Buffer.from(cursor, "base64url").toString("utf8");
  if (!RAW_CURSOR.test(raw)) throw new KairoError("entree_invalide", "Curseur illisible : repars de la première page (sans curseur).");
  return raw;
}

/** La clé de tri d'une ligne rendue — celle que la base attend (`inbox_queue`). */
function keyOf(row: QueueRow): string {
  const prov = typeof row.score_reason === "string" && row.score_reason.startsWith("[heuristique]");
  return `${row.score}|${prov}|${row.scraped_at}|${row.id}`;
}

export interface QueueFilters {
  limite: number;
  curseur?: string;
  kind?: string;
  pays?: string;
  entreprise?: string;
  scoreMin: number;
  inclureDejaCandidate: boolean;
  today?: string;
}

export type QueuePage = { disponible: true; items: QueueItem[]; curseur_suivant: string | null } | { disponible: false };

/** Pages lues au plus pour remplir une page filtrée par pays (le préfiltre de la base est large). */
const MAX_READS = 5;

export async function readQueue(sb: SupabaseClient, f: QueueFilters): Promise<QueuePage> {
  const today = f.today ?? todayIso();
  const country = f.pays ? resolveCountry(f.pays) : null;
  const locations = country ? country.likes : f.pays ? [likeContains(f.pays)] : null;
  const items: QueueItem[] = [];
  let cursor = decodeCursor(f.curseur);
  let more = true;
  for (let read = 0; read < MAX_READS && items.length < f.limite && more; read++) {
    const { data, error } = await sb.rpc("inbox_queue", {
      p_today: today,
      p_limit: f.limite,
      p_cursor: cursor,
      p_kind: f.kind ?? null,
      p_company: f.entreprise?.trim() || null,
      p_score_min: f.scoreMin,
      p_include_applied: f.inclureDejaCandidate,
      p_locations: locations,
    });
    if (error) {
      if (MISSING_CODES.has(error.code ?? "")) return { disponible: false };
      throw fromDbError(error);
    }
    const page = (data ?? {}) as { rows?: QueueRow[]; next_cursor?: string | null };
    const rows = page.rows ?? [];
    more = Boolean(page.next_cursor);
    for (const row of rows) {
      cursor = keyOf(row);
      if (country && !country.matches(row.location ?? "")) continue;
      items.push(itemOf(row, today));
      if (items.length >= f.limite) {
        // Une page pleine : la suite part de CETTE ligne, même si la page lue en avait d'autres.
        more = more || row !== rows[rows.length - 1];
        break;
      }
    }
    if (rows.length === 0) more = false;
  }
  return { disponible: true, items, curseur_suivant: more ? encodeCursor(cursor) : null };
}

/**
 * Une ligne lisible par le modèle : la marque, le drapeau AVEC sa phrase, l'adresse directe. Tout ce
 * qui vient d'un site tiers (entreprise, phrase de l'annonce ou de la page carrières, adresse) passe
 * par `inline()` : un saut de ligne ou un « scrapé ne fabrique pas une consigne de plus (phase 9).
 */
export function queueExtra(o: QueueItem): string {
  const parts: string[] = [];
  if (o.deja_candidate_entreprise) {
    const a = o.deja_candidate_entreprise;
    parts.push(`déjà candidaté chez ${inline(o.entreprise, 120)} (${[a.nb, a.date, a.statut].filter(Boolean).join(", ")})`);
  }
  if (o.drapeau) parts.push(`${o.drapeau.texte}${o.drapeau.phrase_source ? ` — « ${inline(o.drapeau.phrase_source, 300)} »` : ""}`);
  if (o.compte_requis) parts.push(`compte requis${o.ats ? ` (${inline(o.ats, 40)})` : ""}`);
  if (o.video_requise) parts.push("vidéo requise");
  if (o.non_eligible) parts.push(`non éligible — ${inline(o.non_eligible.phrase, 300)}`);
  parts.push(o.apply_url ? `formulaire : ${inline(o.apply_url, 2000)}` : "formulaire direct inconnu");
  return parts.join(" · ");
}
