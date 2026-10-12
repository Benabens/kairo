/**
 * Candidater dans le cloud : travaux demandés depuis la fiche (table `apply_job`,
 * migration 051) — logique pure, sans React ni Supabase.
 *
 * Trois travaux : `plan` (préparer le dossier), `dry_run` (essai à blanc : remplit, capture,
 * n'envoie rien), `send` (envoi réel d'un dossier validé dont l'essai est passé). La base
 * refuse ce qui n'est pas permis ; `cloudActions` dit seulement quoi PROPOSER, et pourquoi
 * le reste ne l'est pas — jamais un bouton qui échoue à coup sûr.
 */
import type { Application } from "./types";

export type ApplyJobKind = "plan" | "dry_run" | "send";
export type ApplyJobStatus = "queued" | "running" | "done" | "failed" | "needs_human" | "cancelled";

export interface ApplyJobResult {
  ok?: boolean;
  problems?: number;
  gaps?: number;
  captcha?: boolean;
  /** Pourquoi le travail n'a pas abouti — code stable posé par l'exécuteur (scraper/apply_worker.py, `REASONS`). */
  reason?: string;
}

export interface ApplyJob {
  id: string;
  applicationId: string;
  kind: ApplyJobKind;
  status: ApplyJobStatus;
  dossierHash: string | null;
  message: string | null;
  result: ApplyJobResult | null;
  captures: string[];
  createdAt: string;
  finishedAt: string | null;
}

export interface ApplyJobRow {
  id: string;
  application_id: string;
  kind: string;
  status: string;
  dossier_hash: string | null;
  message: string | null;
  result: unknown;
  captures: unknown;
  created_at: string;
  finished_at: string | null;
}

export const APPLY_JOB_COLUMNS = "id,application_id,kind,status,dossier_hash,message,result,captures,created_at,finished_at";

export function toApplyJob(row: ApplyJobRow): ApplyJob {
  const result = row.result && typeof row.result === "object" ? (row.result as ApplyJobResult) : null;
  return {
    id: row.id,
    applicationId: row.application_id,
    kind: row.kind as ApplyJobKind,
    status: row.status as ApplyJobStatus,
    dossierHash: row.dossier_hash,
    message: row.message,
    result,
    captures: Array.isArray(row.captures) ? row.captures.filter((c): c is string => typeof c === "string") : [],
    createdAt: row.created_at,
    finishedAt: row.finished_at,
  };
}

export const isActive = (job: ApplyJob): boolean => job.status === "queued" || job.status === "running";

const KIND_LABEL: Record<ApplyJobKind, string> = { plan: "Préparation du dossier", dry_run: "Essai à blanc", send: "Envoi" };

export type JobTone = "active" | "ok" | "warn" | "error" | "muted";

export interface JobView {
  title: string;
  /** Ce qui s'est passé, en une phrase. */
  line: string;
  tone: JobTone;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n > 1 ? many : one}`;
}

export function jobView(job: ApplyJob): JobView {
  const title = KIND_LABEL[job.kind];
  if (job.status === "queued") return { title, line: "En attente : il démarre dans un instant.", tone: "active" };
  if (job.status === "running") {
    const doing = job.kind === "plan" ? "Lecture du formulaire de l'annonce…" : job.kind === "dry_run" ? "Remplissage du formulaire, sans envoi…" : "Envoi en cours…";
    return { title, line: doing, tone: "active" };
  }
  if (job.status === "cancelled") return { title, line: "Annulé.", tone: "muted" };
  // Arrêté sur un obstacle que le copilote lève : UNE phrase, la sienne (jamais « recopie à la main »).
  const over = handover(job);
  if (job.status === "failed") return { title, line: over?.line ?? job.message ?? "N'a pas abouti. Réessaie dans un moment.", tone: over ? "warn" : "error" };
  if (job.status === "needs_human") return { title, line: over?.line ?? job.message ?? "À finir avec le copilote.", tone: "warn" };
  if (job.kind === "plan") return { title, line: "Dossier prêt à relire.", tone: "ok" };
  if (job.kind === "send") return { title, line: "Candidature envoyée.", tone: "ok" };
  const r = job.result ?? {};
  if (r.ok) return { title, line: "Le formulaire se remplit sans écart. Rien n'a été envoyé.", tone: "ok" };
  const gaps = r.gaps ?? r.problems ?? 0;
  const what = gaps > 0 ? `${plural(gaps, "champ", "champs")} à régler dans le dossier` : "Des champs restent à régler dans le dossier";
  return { title, line: `${what}${r.captcha ? " · la page a une protection anti-robot" : ""}. Rien n'a été envoyé.`, tone: "warn" };
}

/**
 * « À finir avec le copilote » (chantier 3) : le cloud ne laisse jamais sans issue. Quand
 * l'exécuteur s'arrête pour une raison que la personne lève en étant devant la page —
 * protection anti-robot, champ introuvable, étape inconnue, connexion demandée, plateforme que
 * le cloud ne gère pas, formulaire injoignable, essai planté, envoi fermé — le copilote prend le
 * relais : il rouvre l'annonce dans son navigateur, avec le dossier déjà préparé.
 * Pas quand l'issue est ailleurs (quota, profil à remplir, dossier à relancer), ni après un
 * envoi interrompu, qui ne se rejoue jamais.
 */
const HANDOVER_LINES: Record<string, string> = {
  captcha: "La page a une protection anti-robot : le cloud s'arrête là. Finis avec le copilote — ton dossier est prêt, tu passes la protection et tu envoies.",
  handover: "Le cloud n'a pas su aller au bout de ce formulaire. Finis avec le copilote : il rouvre l'annonce et y écrit ton dossier, tu relis et tu envoies.",
  send_closed: "Kairo n'envoie pas à ta place. Finis avec le copilote : il rouvre l'annonce, y écrit ton dossier, et c'est toi qui cliques sur Envoyer.",
  unsupported: "Le cloud ne sait pas préparer ce formulaire. Candidate avec le copilote : il ouvre l'annonce et remplit ce qu'il reconnaît.",
  unreachable: "Le cloud n'a pas pu joindre le formulaire. Essaie avec le copilote : il l'ouvre dans ton navigateur.",
  login_required: "Ce site demande de se connecter : le cloud ne le fait pas à ta place. Connecte-toi, puis finis avec le copilote.",
  crash: "L'essai du cloud n'a pas abouti. Finis avec le copilote : il rouvre l'annonce et y écrit ton dossier.",
};

export function handover(job: ApplyJob): { line: string } | null {
  if (job.status !== "needs_human" && job.status !== "failed") return null;
  const reason = job.result?.reason;
  // Travail d'avant les raisons : « à toi de finir » vaut le copilote ; un échec sans raison, non.
  if (reason === undefined) return job.status === "needs_human" ? { line: HANDOVER_LINES.handover } : null;
  const line = HANDOVER_LINES[reason];
  return line ? { line } : null;
}

export interface CloudActions {
  /** Un travail est en attente ou en cours : rien d'autre à proposer. */
  busy: ApplyJob | null;
  canDryRun: boolean;
  canSend: boolean;
  /** Pourquoi l'envoi n'est pas proposé (affiché sous le bouton d'essai). */
  sendHint: string | null;
  /** Dernier essai à blanc terminé SUR CE dossier (même empreinte), s'il existe. */
  lastDryRun: ApplyJob | null;
  /**
   * « Finir avec le copilote » : le cloud a fait sa part (dossier vérifié, il reste à envoyer) ou
   * s'est arrêté sur un obstacle que la personne lève devant la page. La phrase dit lequel.
   */
  copilot: { line: string } | null;
}

const READY_TO_SEND = "Dossier vérifié sur la page. Envoie-le avec le copilote : il rouvre l'annonce et y écrit ton dossier, et c'est toi qui cliques sur Envoyer.";

/**
 * L'envoi par le cloud est-il proposé ? NON en v1 (décision de Ben du 07/10, docs/COPILOT-SPEC.md
 * § 13 : « le cloud ne clique pas ») : presque tous les formulaires ont une protection
 * anti-robot, un envoi demandé ici finirait en « à toi de finir ». Le travail `send` reste dans
 * le modèle ; l'ouvrir demande ce drapeau ET l'interrupteur de l'exécuteur (docs/APPLY-CLOUD.md).
 */
export const CLOUD_SEND_OPEN = false;

/** `jobs` : travaux de la candidature, du plus récent au plus ancien. */
export function cloudActions(
  app: Pick<Application, "applyStatus" | "dossier" | "dossierHash">,
  jobs: ApplyJob[],
  sendOpen: boolean = CLOUD_SEND_OPEN,
): CloudActions {
  const busy = jobs.find(isActive) ?? null;
  const prepared = Boolean(app.dossier) && ["drafted", "ready", "approved", "needs_human", "failed"].includes(app.applyStatus ?? "");
  const latestDry = jobs.find((j) => j.kind === "dry_run" && !isActive(j) && j.status !== "cancelled") ?? null;
  const lastDryRun = latestDry && latestDry.dossierHash === app.dossierHash ? latestDry : null;
  const clean = lastDryRun?.status === "done" && lastDryRun.result?.ok === true;
  const approved = app.applyStatus === "approved";
  const sent = app.applyStatus === "submitted" || app.applyStatus === "submitting";
  let sendHint: string | null = null;
  // Le cloud ne clique pas sur Envoyer (décision du 07/10) : quand le dossier est vérifié, ou quand
  // son dernier travail s'est arrêté, c'est le copilote qui finit — jamais « recopie à la main ».
  const latest = jobs[0] ?? null;
  const stopped = latest && !busy ? handover(latest) : null;
  const copilot = sent || busy ? null : (stopped ?? (!sendOpen && approved && clean ? { line: READY_TO_SEND } : null));
  if (sendOpen && !sent && prepared) {
    if (!approved) sendHint = "Pour envoyer : relis et valide le dossier, puis lance un essai à blanc.";
    else if (!clean) sendHint = lastDryRun ? "Pour envoyer : règle les écarts, puis relance un essai à blanc." : "Pour envoyer : lance d'abord un essai à blanc de ce dossier.";
  }
  return {
    busy,
    canDryRun: !busy && prepared && !sent,
    canSend: sendOpen && !busy && approved && clean,
    sendHint: busy ? null : sendHint,
    lastDryRun,
    copilot,
  };
}
