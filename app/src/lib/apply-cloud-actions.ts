"use server";

/**
 * Candidater dans le cloud — actions serveur (profil candidat, travaux de la fiche).
 *
 * Tout passe par la session de l'utilisateur (clé anon + cookies) : c'est la RLS et le
 * déclencheur de la migration 051 qui décident, pas ce fichier. Il n'ajoute que ce que la
 * base ne peut pas faire : nettoyer ce qui vient du navigateur (lib/apply-profile.ts) et
 * chiffrer les réponses sensibles avant de les écrire (lib/sealed.ts, clé du serveur).
 * Le propriétaire garde son exécuteur local : rien du cloud ne lui est proposé.
 *
 * Sans Supabase (fixtures), `KAIRO_DEMO_APPLY_CLOUD=1` branche un faux compte non
 * propriétaire en mémoire, pour voir et tester l'interface — jamais en production.
 */
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { headers } from "next/headers";
import { APPLY_JOB_COLUMNS, CLOUD_SEND_OPEN, toApplyJob, type ApplyJob, type ApplyJobKind, type ApplyJobRow } from "./apply-cloud";
import {
  CV_NAME,
  EMPTY_PROFILE,
  cleanProfile,
  cleanSensitive,
  emptySensitive,
  type ApplyProfileData,
  type ApplySensitive,
} from "./apply-profile";
import { isOwner } from "./owner";
import { devAuthEnabled } from "./dev-auth";
import { SealError, loadKey, seal, unseal } from "./sealed";
import { supabaseConfigured } from "./supabase-env";
import { createServerSupabase } from "./supabase-server";

const DOCUMENTS = "apply-documents";
const CAPTURES = "apply-captures";

export type Done<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/** État de la partie sensible : lisible, absente du serveur (clé non posée), ou illisible (clé changée). */
export type SensitiveState = "ok" | "unavailable" | "unreadable";

export interface ApplyProfileState {
  /** Propriétaire (ou app sans compte) : son profil candidat vit sur son Mac, rien à saisir ici. */
  owner: boolean;
  userId: string | null;
  profile: ApplyProfileData;
  sensitive: ApplySensitive;
  sensitiveState: SensitiveState;
}

interface Me {
  sb: SupabaseClient;
  userId: string;
}

const OWNER_STATE: ApplyProfileState = { owner: true, userId: null, profile: EMPTY_PROFILE, sensitive: emptySensitive(), sensitiveState: "ok" };

function fail(err: unknown): { ok: false; error: string } {
  return { ok: false, error: err instanceof Error ? err.message : String(err) };
}

function demoEnabled(): boolean {
  return !supabaseConfigured && process.env.NODE_ENV !== "production" && process.env.KAIRO_DEMO_APPLY_CLOUD === "1";
}

/** Session d'un compte NON propriétaire, ou null (propriétaire, fixtures, bypass de dev). */
async function cloudUser(): Promise<Me | null> {
  if (!supabaseConfigured) return null;
  if (devAuthEnabled((await headers()).get("host"))) return null;
  const sb = await createServerSupabase();
  const { data } = await sb.auth.getClaims();
  const userId = (data?.claims as { sub?: string } | undefined)?.sub;
  // Le propriétaire est celui que dit la base (kairo_is_owner(), docs/TENANCY.md § 6).
  return userId && !(await isOwner(sb)) ? { sb, userId } : null;
}

/** La fiche et Réglages proposent-ils le cloud à ce compte ? */
export async function applyCloudEnabled(): Promise<boolean> {
  return demoEnabled() || (await cloudUser()) !== null;
}

// --------------------------------------------------------------------------- //
// Profil candidat
// --------------------------------------------------------------------------- //
export async function loadApplyProfile(): Promise<ApplyProfileState> {
  if (demoEnabled()) return demo().state();
  const me = await cloudUser();
  if (!me) return OWNER_STATE;
  const [plain, secret] = await Promise.all([
    me.sb.from("apply_profile").select("data").eq("user_id", me.userId).maybeSingle(),
    me.sb.from("apply_profile_secret").select("sealed").eq("user_id", me.userId).maybeSingle(),
  ]);
  let sensitive = emptySensitive();
  let sensitiveState: SensitiveState = "ok";
  try {
    const key = loadKey();
    if (secret.data?.sealed) sensitive = cleanSensitive(unseal(secret.data.sealed as string, me.userId, key));
  } catch (err) {
    // Clé absente du serveur, ou chiffré écrit avec une autre clé : le reste du profil reste utilisable.
    sensitiveState = err instanceof SealError && secret.data?.sealed && process.env.KAIRO_APPLY_PROFILE_KEY ? "unreadable" : "unavailable";
  }
  return { owner: false, userId: me.userId, profile: cleanProfile(plain.data?.data), sensitive, sensitiveState };
}

export async function saveApplyProfile(input: unknown): Promise<Done> {
  try {
    const profile = cleanProfile(input);
    if (demoEnabled()) return demo().saveProfile(profile);
    const me = await cloudUser();
    if (!me) return { ok: false, error: "Ton profil candidat se règle sur ton Mac." };
    // Le CV ne se déclare pas depuis ce formulaire : seul `registerCv` (qui vérifie le fichier) le pose.
    const current = await me.sb.from("apply_profile").select("data").eq("user_id", me.userId).maybeSingle();
    profile.documents = cleanProfile(current.data?.data).documents;
    const { error } = await me.sb
      .from("apply_profile")
      .upsert({ user_id: me.userId, data: profile, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (error) throw new Error(error.message);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function saveApplySensitive(input: unknown): Promise<Done> {
  try {
    const sensitive = cleanSensitive(input);
    if (demoEnabled()) return demo().saveSensitive(sensitive);
    const me = await cloudUser();
    if (!me) return { ok: false, error: "Ton profil candidat se règle sur ton Mac." };
    let sealed: string;
    try {
      sealed = seal(sensitive as unknown as Record<string, unknown>, me.userId, loadKey());
    } catch {
      return { ok: false, error: "Ces réponses ne peuvent pas être enregistrées pour l'instant. Réessaie plus tard." };
    }
    const { error } = await me.sb
      .from("apply_profile_secret")
      .upsert({ user_id: me.userId, sealed, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (error) throw new Error(error.message);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/**
 * Après le dépôt du CV par le navigateur (stockage privé, dossier de l'utilisateur, RLS) :
 * le profil ne dit « CV présent » que si le fichier est réellement là. `present: false` le retire.
 */
export async function registerCv(present: boolean): Promise<Done> {
  try {
    if (demoEnabled()) return demo().setCv(present);
    const me = await cloudUser();
    if (!me) return { ok: false, error: "Ton profil candidat se règle sur ton Mac." };
    const bucket = me.sb.storage.from(DOCUMENTS);
    if (present) {
      const { data, error } = await bucket.list(me.userId, { search: CV_NAME, limit: 5 });
      if (error) throw new Error(error.message);
      if (!data?.some((f) => f.name === CV_NAME)) return { ok: false, error: "Le CV n'est pas arrivé. Dépose-le à nouveau." };
    } else {
      const { error } = await bucket.remove([`${me.userId}/${CV_NAME}`]);
      if (error) throw new Error(error.message);
    }
    const current = await me.sb.from("apply_profile").select("data").eq("user_id", me.userId).maybeSingle();
    const profile = cleanProfile(current.data?.data);
    profile.documents = { cv_general: present ? CV_NAME : "" };
    const { error } = await me.sb
      .from("apply_profile")
      .upsert({ user_id: me.userId, data: profile, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (error) throw new Error(error.message);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

// --------------------------------------------------------------------------- //
// Travaux de la fiche
// --------------------------------------------------------------------------- //
/** Travaux d'une candidature, du plus récent au plus ancien (RLS : les siens seulement). */
export async function listApplyJobs(applicationId: string): Promise<ApplyJob[]> {
  if (demoEnabled()) return demo().jobs(applicationId);
  const me = await cloudUser();
  if (!me) return [];
  const { data, error } = await me.sb
    .from("apply_job")
    .select(APPLY_JOB_COLUMNS)
    .eq("application_id", applicationId)
    .order("created_at", { ascending: false })
    .limit(8);
  if (error) return [];
  return ((data ?? []) as ApplyJobRow[]).map(toApplyJob);
}

/**
 * Demande un travail. Le navigateur ne donne que la candidature et la nature : la base pose le
 * compte, le statut et l'empreinte, et refuse ce qui n'est pas permis (message en clair).
 */
export async function requestApplyJob(
  applicationId: string,
  kind: ApplyJobKind,
  /** Démonstration seulement : empreinte du dossier affiché (en vrai, c'est la base qui la pose). */
  demoHash: string | null = null,
): Promise<Done<{ job: ApplyJob }>> {
  try {
    if (!["plan", "dry_run", "send"].includes(kind)) return { ok: false, error: "Demande inconnue." };
    if (kind === "send" && !CLOUD_SEND_OPEN) return { ok: false, error: "Kairo n'envoie pas à ta place : envoie ton dossier depuis la page de l'annonce." };
    if (demoEnabled()) return demo().request(applicationId, kind, demoHash);
    const me = await cloudUser();
    if (!me) return { ok: false, error: "Sur ton compte, les essais se lancent depuis ton Mac." };
    const { data, error } = await me.sb
      .from("apply_job")
      .insert({ application_id: applicationId, kind })
      .select(APPLY_JOB_COLUMNS)
      .single();
    if (error) {
      // 23505 : un travail est déjà en attente ou en cours pour cette candidature.
      const text = error.code === "23505" ? "Un essai est déjà en cours pour cette candidature." : error.message;
      return { ok: false, error: text };
    }
    return { ok: true, job: toApplyJob(data as ApplyJobRow) };
  } catch (err) {
    return fail(err);
  }
}

export async function cancelApplyJob(jobId: string): Promise<Done> {
  try {
    if (demoEnabled()) return demo().cancel(jobId);
    const me = await cloudUser();
    if (!me) return { ok: false, error: "Rien à annuler." };
    const { data, error } = await me.sb.rpc("apply_job_cancel", { p_job: jobId });
    if (error) throw new Error(error.message);
    return data === true ? { ok: true } : { ok: false, error: "Trop tard : l'essai a déjà démarré." };
  } catch (err) {
    return fail(err);
  }
}

/**
 * Lien temporaire (2 min) vers la capture d'un travail. Le chemin est lu dans la ligne du
 * travail (RLS), jamais reçu du navigateur ; le stockage revérifie le dossier de l'utilisateur.
 */
export async function captureLink(jobId: string): Promise<Done<{ url: string }>> {
  try {
    if (demoEnabled()) return { ok: false, error: "Pas de capture en démonstration." };
    const me = await cloudUser();
    if (!me) return { ok: false, error: "Capture introuvable." };
    const { data: job } = await me.sb.from("apply_job").select("captures").eq("id", jobId).maybeSingle();
    const paths = Array.isArray(job?.captures) ? (job.captures as unknown[]).filter((c): c is string => typeof c === "string") : [];
    const path = paths[paths.length - 1];
    if (!path || !path.startsWith(`${me.userId}/`)) return { ok: false, error: "Capture introuvable." };
    const { data, error } = await me.sb.storage.from(CAPTURES).createSignedUrl(path, 120);
    if (error || !data?.signedUrl) return { ok: false, error: "Capture introuvable." };
    return { ok: true, url: data.signedUrl };
  } catch (err) {
    return fail(err);
  }
}

// --------------------------------------------------------------------------- //
// Démonstration en mémoire (fixtures, hors production)
// --------------------------------------------------------------------------- //
interface DemoStore {
  profile: ApplyProfileData;
  sensitive: ApplySensitive;
  jobs: ApplyJob[];
}

function demo() {
  const g = globalThis as { __kairoApplyDemo?: DemoStore };
  const store = (g.__kairoApplyDemo ??= { profile: EMPTY_PROFILE, sensitive: emptySensitive(), jobs: [] });
  // Un travail avance tout seul : 2 s en attente, 5 s en cours, puis son issue.
  const settle = (job: ApplyJob): ApplyJob => {
    const age = Date.now() - Date.parse(job.createdAt);
    if (job.status === "cancelled" || job.status === "done" || job.status === "needs_human") return job;
    if (age < 2000) return { ...job, status: "queued" };
    if (age < 7000) return { ...job, status: "running" };
    const finishedAt = new Date(Date.parse(job.createdAt) + 7000).toISOString();
    if (job.kind === "send") return { ...job, status: "needs_human", finishedAt, message: "La page a une protection anti-robot : à toi de finir l'envoi depuis la page de l'annonce." };
    const earlier = store.jobs.filter((j) => j.applicationId === job.applicationId && j.kind === "dry_run" && j.id !== job.id).length;
    const result = job.kind === "dry_run" ? (earlier === 0 ? { ok: false, gaps: 2, problems: 2, captcha: true } : { ok: true, gaps: 0, problems: 0, captcha: true }) : null;
    return { ...job, status: "done", finishedAt, result };
  };
  return {
    state: (): ApplyProfileState => ({ owner: false, userId: "demo", profile: store.profile, sensitive: store.sensitive, sensitiveState: "ok" }),
    saveProfile: (profile: ApplyProfileData): Done => {
      store.profile = { ...profile, documents: store.profile.documents };
      return { ok: true };
    },
    saveSensitive: (sensitive: ApplySensitive): Done => {
      store.sensitive = sensitive;
      return { ok: true };
    },
    setCv: (present: boolean): Done => {
      store.profile = { ...store.profile, documents: { cv_general: present ? CV_NAME : "" } };
      return { ok: true };
    },
    jobs: (applicationId: string): ApplyJob[] => {
      store.jobs = store.jobs.map(settle);
      return store.jobs.filter((j) => j.applicationId === applicationId);
    },
    request: (applicationId: string, kind: ApplyJobKind, hash: string | null): Done<{ job: ApplyJob }> => {
      const job: ApplyJob = {
        id: crypto.randomUUID(), applicationId, kind, status: "queued", dossierHash: hash, message: null,
        result: null, captures: [], createdAt: new Date().toISOString(), finishedAt: null,
      };
      store.jobs = [job, ...store.jobs];
      return { ok: true, job };
    },
    cancel: (jobId: string): Done => {
      const job = store.jobs.map(settle).find((j) => j.id === jobId);
      if (!job || job.status !== "queued") return { ok: false, error: "Trop tard : l'essai a déjà démarré." };
      store.jobs = store.jobs.map((j) => (j.id === jobId ? { ...j, status: "cancelled" } : j));
      return { ok: true };
    },
  };
}
