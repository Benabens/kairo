/**
 * File `llm_job` côté app (chantier backend LLM, migrations 016 + 018) — fonctions PURES.
 *
 * - `profileMakesScoresStale` : les champs du profil qui entrent dans l'empreinte de
 *   scoring (`scraper/scoring/version.py`, `_PROFILE_KEYS`) — intitulé, mots-clés
 *   recherchés, mots-clés exclus. Les changer rend TOUTES les notes obsolètes : l'app
 *   enfile alors un job `rescore` (idempotent) au lieu d'attendre un lancement manuel.
 *   Localisations et seuil d'alerte n'entrent pas dans l'empreinte : rien à renoter.
 * - `jobHeadline` / `jobState` / `jobMeta` : le texte de Réglages — « N offres à renoter ·
 *   état · backend · tokens » — sans date relative (le composant s'en charge).
 */
import { formatCount } from "./format";
import type { LlmJob, Profile } from "./types";

export type StaleProfileFields = Pick<Profile, "headline" | "keywords" | "excludeKeywords">;

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/** Vrai si le changement de profil invalide les notes existantes (re-scoring nécessaire). */
export function profileMakesScoresStale(prev: StaleProfileFields, next: StaleProfileFields): boolean {
  if (prev.headline.trim() !== next.headline.trim()) return true;
  if (!sameList(prev.keywords, next.keywords)) return true;
  return !sameList(prev.excludeKeywords, next.excludeKeywords);
}

const KIND_LABEL: Record<LlmJob["kind"], string> = {
  score: "Notation du scan",
  rescore: "Re-notation",
  deadlines: "Relecture des échéances",
  requirements: "Exigences des annonces",
  apply_plan: "Dossier de candidature",
  rerank: "Classement",
  research_read: "Pages des programmes de recherche",
  apply_policy_read: "Règles de candidature des firmes",
};

export const BACKEND_LABEL: Record<LlmJob["backend"], string> = {
  "claude-cli": "abonnement Claude Code",
  sdk: "API Anthropic (crédits)",
  none: "",
};

/** « 812 k tokens », « 1,3 M tokens », « 3 200 tokens » — même formateur que l'Inbox. */
export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} M tokens`;
  if (n >= 10_000) return `${Math.round(n / 1000)} k tokens`;
  return `${formatCount(n)} tokens`;
}

function plural(n: number, one: string, many: string): string {
  return `${formatCount(n)} ${n > 1 ? many : one}`;
}

/** Première ligne : ce que le job fait, en offres. */
export function jobHeadline(job: LlmJob): string {
  const scored = job.progress?.scored ?? 0;
  if (job.kind === "rescore") {
    if (job.status === "done") return `${plural(scored, "offre renotée", "offres renotées")}`;
    const target = job.progress?.remaining != null
      ? scored + job.progress.remaining
      : (job.estimated ?? null);
    if (target != null && target > 0) return `${plural(target, "offre dans ce recalcul", "offres dans ce recalcul")}`;
    return "Re-notation des offres";
  }
  if (job.status === "done" && scored > 0) {
    return `${KIND_LABEL[job.kind]} · ${plural(scored, "annonce traitée", "annonces traitées")}`;
  }
  return KIND_LABEL[job.kind];
}

export type JobTone = "muted" | "active" | "ok" | "error";

/**
 * Ce qu'un compte du cloud (backend `sdk`) lit de la raison d'une attente : son quota ou son
 * plafond, en clair. Le texte du worker (sortie d'un script, montants, plafond de tout le
 * service) est fait pour le propriétaire — il ne s'affiche pas à un autre compte.
 */
function cloudReason(lastError: string | null | undefined): string | null {
  if (!lastError) return null;
  if (/^quota /.test(lastError)) return "quota du jour atteint, reprise demain";
  if (/^plafond mensuel/.test(lastError)) return "plafond du mois atteint, reprise le mois prochain";
  if (/^abonnement Kairo requis/.test(lastError)) return "l'IA est réservée aux abonnés";
  return null;
}

/** Deuxième partie : l'état (« en attente », « en cours (612 notées) », « terminé », « en échec »). */
export function jobState(job: LlmJob): { label: string; tone: JobTone } {
  const scored = job.progress?.scored ?? 0;
  const cloud = job.backend === "sdk";
  const reason = cloud ? cloudReason(job.lastError) : (job.lastError ?? null);
  switch (job.status) {
    case "queued":
      return { label: "en attente", tone: "muted" };
    case "waiting":
      if (cloud) return { label: reason ? `en attente — ${reason}` : "en attente (reprise prévue)", tone: "muted" };
      return { label: reason ? `en attente (reprise prévue) — ${reason}` : "en attente (reprise prévue)", tone: "muted" };
    case "running":
      return { label: scored > 0 ? `en cours (${formatCount(scored)} notées)` : "en cours", tone: "active" };
    case "done":
      return { label: "terminé", tone: "ok" };
    case "failed":
      return { label: reason ? `en échec — ${reason}` : "en échec", tone: "error" };
  }
}

/**
 * Troisième partie : backend et tokens (« abonnement Claude Code · 812 k tokens »). Pour un
 * compte du cloud : rien — ni fournisseur, ni tokens, ni coût (le sien se lit dans
 * « Abonnement », en quotas).
 */
export function jobMeta(job: LlmJob): string {
  if (job.backend === "sdk" || job.backend === "none") return "";
  const parts = [BACKEND_LABEL[job.backend]];
  const tokens = (job.usage?.inputTokens ?? 0) + (job.usage?.outputTokens ?? 0);
  if (tokens > 0) parts.push(formatTokens(tokens));
  if (job.usage?.billed && job.usage.costUsd != null && job.usage.costUsd > 0) {
    parts.push(`${job.usage.costUsd.toLocaleString("fr-FR", { maximumFractionDigits: 3 })} $`);
  }
  if (job.attempts > 1) parts.push(`${job.attempts} tentatives`);
  return parts.join(" · ");
}

/** Les jobs qui appellent une IA : le recalcul du classement (`rerank`) n'en est pas un. */
export function aiJobs(jobs: readonly LlmJob[]): LlmJob[] {
  return jobs.filter((j) => j.backend !== "none");
}

export interface RankStatus {
  label: string;
  tone: JobTone;
  /** Vrai quand il n'y a plus rien à attendre (terminé ou abandonné). */
  settled: boolean;
  /** Quand : fin du recalcul, sinon son début, sinon la demande (ISO). */
  at: string;
}

/**
 * Ce que Réglages dit du dernier recalcul du classement demandé (migration 100) ; null si
 * aucun ne l'a été. `jobs` : du plus récent au plus ancien, comme la file est lue. Jamais
 * la sortie du worker : un échec dit seulement ce qui va se passer.
 */
export function rankStatus(jobs: readonly LlmJob[]): RankStatus | null {
  const job = jobs.find((j) => j.kind === "rerank");
  if (!job) return null;
  const at = job.finishedAt ?? job.startedAt ?? job.createdAt;
  switch (job.status) {
    case "queued":
    case "waiting":
      return { label: "Recalcul du classement en attente", tone: "muted", settled: false, at };
    case "running":
      return { label: "Recalcul du classement en cours", tone: "active", settled: false, at };
    case "done":
      return { label: "Classement à jour", tone: "ok", settled: true, at };
    case "failed":
      return {
        label: "Le recalcul n'a pas abouti. Le prochain scan mettra le classement à jour.",
        tone: "error",
        settled: true,
        at,
      };
  }
}

/** Le job le plus parlant pour Réglages : le rescore ouvert, sinon le plus récent. */
export function featuredJob(jobs: readonly LlmJob[]): LlmJob | null {
  const open = jobs.find((j) => j.kind === "rescore" && ["queued", "waiting", "running"].includes(j.status));
  return open ?? jobs[0] ?? null;
}
