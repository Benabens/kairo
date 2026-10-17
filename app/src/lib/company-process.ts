/**
 * « En process » par entreprise (migration 126, test réel du 17/10, #38) — module pur.
 *
 * La personne dit elle-même qu'elle est déjà en process dans une entreprise (OA, entretiens,
 * candidature faite hors Kairo) : l'Inbox le montre sur les offres de l'entreprise, la file
 * « À envoyer » les garde hors du lot, et le copilote demande confirmation avant d'y préparer
 * une nouvelle candidature. Une entreprise se reconnaît par son nom normalisé (la clé du
 * Réseau, `orgNameKey` = `reseau.organization_match_key`) et par les alias EXPLICITES de son
 * organisation dans le Réseau — la base rend ces clés (`company_process_list`), jamais par
 * ressemblance.
 */
import { formatDateShort } from "./format";
import { orgNameKey } from "./reseau/capture";

export interface CompanyProcess {
  id: string;
  /** Le nom tel que la personne l'a posé (celui de l'offre, le plus souvent). */
  company: string;
  /** Date ISO (AAAA-MM-JJ). */
  since: string;
  note: string | null;
  /** Les clés qui désignent l'entreprise : son nom, et les alias de son organisation du Réseau. */
  keys: string[];
}

/** Badge des listes (capitales réservées aux badges, par le style). */
export const IN_PROCESS_BADGE = "En process";

export function parseCompanyProcesses(raw: unknown): CompanyProcess[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((r) => {
    const row = (r ?? {}) as Record<string, unknown>;
    if (typeof row.id !== "string" || typeof row.company !== "string" || typeof row.since !== "string") return [];
    const keys = Array.isArray(row.keys) ? row.keys.filter((k): k is string => typeof k === "string" && k !== "") : [];
    const note = typeof row.note === "string" && row.note.trim() ? row.note.trim() : null;
    return [{ id: row.id, company: row.company, since: row.since, note, keys: keys.length ? keys : [orgNameKey(row.company)] }];
  });
}

/** L'entreprise de cette offre est-elle en process ? Égalité de clé seulement. */
export function processOf(company: string | null | undefined, list: readonly CompanyProcess[]): CompanyProcess | null {
  if (!company) return null;
  const key = orgNameKey(company);
  if (!key) return null;
  return list.find((p) => p.keys.includes(key)) ?? null;
}

const day = (since: string): string => formatDateShort(`${since.slice(0, 10)}T12:00:00Z`);

/** « chez QRT depuis le 12 oct. · OA envoyé » — ce qui suit le badge EN PROCESS. */
export function processDetail(p: CompanyProcess): string {
  return `chez ${p.company} depuis le ${day(p.since)}${p.note ? ` · ${p.note}` : ""}`;
}

/** « QRT · depuis le 12 oct. · OA envoyé » — une ligne de la liste du Pipeline. */
export function processSummary(p: CompanyProcess): string {
  return `${p.company} · depuis le ${day(p.since)}${p.note ? ` · ${p.note}` : ""}`;
}

/** Aujourd'hui, à l'heure de la personne (AAAA-MM-JJ) — pas en UTC : à 1 h à Lausanne, c'est déjà demain. */
export function localToday(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function processLine(p: CompanyProcess): string {
  return `En process ${processDetail(p)}`;
}

/** La question avant que le copilote prépare une candidature dans l'entreprise. */
export function confirmQuestion(p: CompanyProcess): string {
  return `Tu es déjà en process chez ${p.company} (depuis le ${day(p.since)}). Préparer quand même une nouvelle candidature ?`;
}

/** Le refus du copilote sans confirmation (409 `company_in_process`). */
export function inProcessRefusal(p: CompanyProcess): string {
  return `Tu es déjà en process chez ${p.company} (depuis le ${day(p.since)}). Confirme pour préparer une nouvelle candidature.`;
}

/** Ce que la file « À envoyer » dit d'une ligne qu'elle garde hors du lot. */
export function heldLine(p: CompanyProcess): string {
  return `en process chez ${p.company} depuis le ${day(p.since)} : confirme depuis la fiche`;
}
