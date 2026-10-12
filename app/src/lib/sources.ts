/**
 * Entreprises suivies — côté app du registre des sources (migration 095, docs/SOURCES.md).
 *
 * Un compte colle l'adresse d'une page carrière : l'app DÉPOSE la demande (`source_request`),
 * elle ne lit jamais cette adresse elle-même. Le worker Python (`scraper/registry_jobs.py`)
 * reconnaît la plateforme, vérifie que la source répond et rend des offres, l'ajoute au
 * registre pour tous les comptes et inscrit le suivi. Ici : ce que le compte saisit, ce
 * qu'il lit de ses suivis et de ses demandes, et les phrases de l'écran.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { sourceLabel } from "./constants";
import { formatRelative } from "./format";

export type SourceStatus = "active" | "paused" | "broken";

export interface FollowedSource {
  registryId: string;
  company: string;
  provider: string;
  status: SourceStatus;
  lastOkAt: string | null;
  lastCount: number | null;
  followedAt: string;
}

export interface SourceRequest {
  id: string;
  url: string;
  /** `review` : plateforme reconnue sur un domaine maison, vérifiée à la main avant d'entrer. */
  status: "pending" | "accepted" | "rejected" | "review";
  reason: string | null;
  createdAt: string;
}

export interface SourcesState {
  /** Faux tant que la migration 095 n'est pas appliquée : la section ne s'affiche pas. */
  available: boolean;
  follows: FollowedSource[];
  requests: SourceRequest[];
}

export type CareersUrl = { ok: true; url: string } | { ok: false; error: string };

const URL_MAX = 2000;
const COMPANY_MAX = 120;

/** L'adresse collée par le compte, en https. Le worker refait ses propres contrôles. */
export function careersUrl(raw: string): CareersUrl {
  const text = raw.trim();
  const refused = (error: string): CareersUrl => ({ ok: false, error });
  if (!text) return refused("Colle l'adresse de la page carrière.");
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text) && !/^https:\/\//i.test(text)) {
    return refused("Adresse refusée : seules les pages en https sont lues.");
  }
  const candidate = /^https:\/\//i.test(text) ? text : `https://${text}`;
  if (candidate.length > URL_MAX || /\s/.test(candidate)) return refused("Cette adresse n'est pas lisible.");
  let host: string;
  try {
    host = new URL(candidate).hostname;
  } catch {
    return refused("Cette adresse n'est pas lisible.");
  }
  if (!host.includes(".") || host.endsWith(".")) return refused("Cette adresse n'est pas celle d'un site public.");
  return { ok: true, url: candidate };
}

export interface SourceRow {
  key: string;
  kind: "follow" | "request";
  title: string;
  detail: string;
  meta: string;
  tone: "ok" | "idle" | "active" | "error";
  registryId?: string;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function followDetail(source: FollowedSource): Pick<SourceRow, "detail" | "tone"> {
  if (source.status === "broken") return { detail: "La source ne répond plus : la collecte est suspendue", tone: "error" };
  if (source.status === "paused") return { detail: "Collecte en pause", tone: "idle" };
  if (source.lastOkAt === null || source.lastCount === null) {
    return { detail: "Pas encore collectée : au prochain scan", tone: "idle" };
  }
  const offers = `${source.lastCount} offre${source.lastCount > 1 ? "s" : ""}`;
  return { detail: `${offers} au dernier passage`, tone: "ok" };
}

/** Les lignes de la section : les entreprises suivies, puis les demandes non abouties. */
export function sourceRows(state: Pick<SourcesState, "follows" | "requests">, now: Date = new Date()): SourceRow[] {
  const nowMs = now.getTime();
  const follows = state.follows.map((source): SourceRow => ({
    key: `follow:${source.registryId}`,
    kind: "follow",
    title: source.company,
    ...followDetail(source),
    meta: `${sourceLabel(`ats:${source.provider}:`)} · ${source.lastOkAt ? formatRelative(source.lastOkAt, nowMs) : `suivie ${formatRelative(source.followedAt, nowMs)}`}`,
    registryId: source.registryId,
  }));
  const requests = state.requests
    .filter((request) => request.status !== "accepted")
    .map((request): SourceRow => ({
      key: `request:${request.id}`,
      kind: "request",
      title: hostOf(request.url),
      detail:
        request.status === "pending"
          ? "Vérification en cours : au prochain scan"
          : (request.reason ?? (request.status === "review" ? "Vérification à la main par Kairo." : "Demande refusée.")),
      meta: `demandée ${formatRelative(request.createdAt, nowMs)}`,
      tone: request.status === "pending" ? "active" : request.status === "review" ? "idle" : "error",
    }));
  return [...follows, ...requests];
}

/** Mode fixtures (sans base) : de quoi voir la section, rien n'est persisté. */
export const MOCK_SOURCES: SourcesState = {
  available: true,
  follows: [
    { registryId: "mock-mlp", company: "Millennium", provider: "eightfold", status: "active", lastOkAt: "2026-10-13T06:10:00Z", lastCount: 45, followedAt: "2026-10-12T18:00:00Z" },
    { registryId: "mock-nvidia", company: "NVIDIA", provider: "workday", status: "active", lastOkAt: null, lastCount: null, followedAt: "2026-10-12T18:05:00Z" },
  ],
  requests: [
    { id: "mock-q1", url: "https://jpmc.fa.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1001", status: "pending", reason: null, createdAt: "2026-10-13T07:00:00Z" },
    { id: "mock-q2", url: "https://www.citadel.com/careers/open-opportunities/", status: "rejected", reason: "Plateforme non reconnue. Kairo sait lire Eightfold, Workday, Oracle Recruiting, Greenhouse, Lever, Ashby et SmartRecruiters.", createdAt: "2026-10-12T09:00:00Z" },
  ],
};

type RegistryJoin = {
  id: string;
  company: string;
  provider: string;
  status: SourceStatus;
  last_ok_at: string | null;
  last_count: number | null;
};

/** La table n'existe pas (encore) : migration 095 non appliquée. */
function missingTable(error: { message: string; code?: string }): boolean {
  return error.code === "PGRST205" || error.code === "42P01" || /schema cache|does not exist/i.test(error.message);
}

export async function loadSources(sb: SupabaseClient): Promise<SourcesState> {
  const follows = await sb
    .from("company_follow")
    .select("created_at, source_registry(id, company, provider, status, last_ok_at, last_count)")
    .order("created_at", { ascending: false });
  if (follows.error) {
    if (missingTable(follows.error)) return { available: false, follows: [], requests: [] };
    throw new Error(follows.error.message);
  }
  const requests = await sb
    .from("source_request")
    .select("id, url, status, reason, created_at")
    .neq("status", "accepted")
    .order("created_at", { ascending: false })
    .limit(10);
  if (requests.error) throw new Error(requests.error.message);
  return {
    available: true,
    follows: ((follows.data ?? []) as unknown as { created_at: string; source_registry: RegistryJoin | RegistryJoin[] | null }[])
      .flatMap((row) => {
        const board = Array.isArray(row.source_registry) ? row.source_registry[0] : row.source_registry;
        return board
          ? [{
              registryId: board.id, company: board.company, provider: board.provider, status: board.status,
              lastOkAt: board.last_ok_at, lastCount: board.last_count, followedAt: row.created_at,
            }]
          : [];
      }),
    requests: ((requests.data ?? []) as { id: string; url: string; status: SourceRequest["status"]; reason: string | null; created_at: string }[])
      .map((row) => ({ id: row.id, url: row.url, status: row.status, reason: row.reason, createdAt: row.created_at })),
  };
}

/** Dépose une demande de suivi. La base rattache la demande au compte et borne leur nombre. */
export async function requestSource(sb: SupabaseClient, input: { url: string; company: string }): Promise<void> {
  const checked = careersUrl(input.url);
  if (!checked.ok) throw new Error(checked.error);
  const company = input.company.trim().slice(0, COMPANY_MAX);
  const { error } = await sb
    .from("source_request")
    .insert({ url: checked.url, ...(company ? { company } : {}) });
  if (error) throw new Error(error.message);
}

/** Ne plus suivre une entreprise : la source reste au registre, pour les autres comptes. */
export async function unfollowSource(sb: SupabaseClient, registryId: string): Promise<void> {
  const { error } = await sb.from("company_follow").delete().eq("registry_id", registryId);
  if (error) throw new Error(error.message);
}
