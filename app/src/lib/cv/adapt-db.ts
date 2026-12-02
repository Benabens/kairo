/**
 * « Mon CV » adapté à une offre, en base (migration 179) : l'Adaptation, le jury et la Demande en
 * plus (par RPC), les décisions et corrections de la personne, l'en-tête et la trace du PDF. Le
 * client est injecté (session du compte : la RLS ne rend que ses Adaptations ; la base refuse
 * qu'il écrive une objection ou fournisse son CV de base).
 *
 * Table absente — la 179 n'est pas encore appliquée : `available: false`, sans erreur.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { ADAPTED_BUCKET, adaptedPath } from "../account-documents";
import { basePlan, parseAdaptation, parseHeader, type Adaptation, type Decisions, type Header, type ManualCorrection } from "./adapt";
import { isMissing, isUuid } from "./db";

const COLUMNS_179 =
  "id,opportunity_id,base,base_at,jury_status,jury_at,jury_retry_at,objections,request,request_status,request_count,request_corrections,decisions,manual,header,pdf_at,pdf_digest";
/** Avec la 198 : le périmètre, les Cibles, les verdicts, l'ordre de bataille, l'application. */
const COLUMNS = `${COLUMNS_179},scope,targets,verdicts,battle,applied_at`;
/** La 198 n'est pas là : une colonne qu'elle ajoute manque (PostgREST 42703 / PGRST204). */
const before198 = (error: { code?: string; message?: string }): boolean => error.code === "42703" || error.code === "PGRST204" || /column .* does not exist/i.test(error.message ?? "");

export type AdaptationRead = { available: true; adaptation: Adaptation | null } | { available: false };


export async function readAdaptation(sb: SupabaseClient, opportunityId: string): Promise<AdaptationRead> {
  if (!isUuid(opportunityId)) return { available: true, adaptation: null };
  let { data, error } = await sb.from("cv_adaptation").select(COLUMNS).eq("opportunity_id", opportunityId).maybeSingle();
  // Avant la 198 : la page d'une offre marche comme avant (sans verdicts rédigés ni ordre de bataille).
  if (error && before198(error)) ({ data, error } = await sb.from("cv_adaptation").select(COLUMNS_179).eq("opportunity_id", opportunityId).maybeSingle());
  if (error) {
    if (isMissing(error)) return { available: false };
    throw new Error(error.message);
  }
  return { available: true, adaptation: data ? parseAdaptation(data as Record<string, unknown>) : null };
}

/** Le Crible du compte (un seul, sans offre) ; `available: false` sans la 198. */
export async function readReview(sb: SupabaseClient): Promise<AdaptationRead> {
  const { data, error } = await sb.from("cv_adaptation").select(COLUMNS).eq("scope", "base").maybeSingle();
  if (error) {
    if (isMissing(error) || before198(error)) return { available: false };
    throw new Error(error.message);
  }
  return { available: true, adaptation: data ? parseAdaptation(data as Record<string, unknown>) : null };
}

async function readById(sb: SupabaseClient, id: string): Promise<Adaptation> {
  if (!isUuid(id)) throw new Error("Adaptation inconnue.");
  let { data, error } = await sb.from("cv_adaptation").select(COLUMNS).eq("id", id).maybeSingle();
  if (error && before198(error)) ({ data, error } = await sb.from("cv_adaptation").select(COLUMNS_179).eq("id", id).maybeSingle());
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Cette adaptation n'existe plus : recharge la page.");
  return parseAdaptation(data as Record<string, unknown>);
}
export { readById as readAdaptationById };

/** L'intitulé de l'offre, si le compte la voit (politique de lecture du catalogue, 033). */
export async function readOffer(sb: SupabaseClient, opportunityId: string): Promise<{ title: string; company: string } | null> {
  if (!isUuid(opportunityId)) return null;
  const { data, error } = await sb.from("opportunity").select("title,company").eq("id", opportunityId).maybeSingle();
  if (error || !data) return null;
  return { title: String(data.title ?? ""), company: String(data.company ?? "") };
}

/** Les offres du compte qui ont un PDF adapté (pour dire « CV adapté » dans les listes). */
/** Un CV déjà adapté à une offre, pour la liste de Mon CV. */
export interface AdaptedEntry {
  id: string;
  opportunityId: string;
  title: string;
  company: string;
  juryStatus: string | null;
  juryAt: string | null;
  pdfAt: string | null;
}

/** Les Adaptations du compte (une par offre), les plus récentes d'abord, avec l'intitulé de leur offre. */
export async function readAdaptations(sb: SupabaseClient): Promise<AdaptedEntry[]> {
  const { data, error } = await sb.from("cv_adaptation").select("id,opportunity_id,jury_status,jury_at,pdf_at,created_at").not("opportunity_id", "is", null).order("created_at", { ascending: false }).limit(100);
  if (error) {
    if (isMissing(error)) return [];
    throw new Error(error.message);
  }
  const rows = (data ?? []) as { id: string; opportunity_id: string; jury_status: string | null; jury_at: string | null; pdf_at: string | null }[];
  if (rows.length === 0) return [];
  const offers = await sb.from("opportunity").select("id,title,company").in("id", rows.map((r) => r.opportunity_id));
  const byId = new Map(((offers.data ?? []) as { id: string; title: string; company: string }[]).map((o) => [o.id, o]));
  return rows.map((r) => ({
    id: r.id,
    opportunityId: r.opportunity_id,
    title: String(byId.get(r.opportunity_id)?.title ?? "Offre retirée de ton catalogue"),
    company: String(byId.get(r.opportunity_id)?.company ?? ""),
    juryStatus: r.jury_status,
    juryAt: r.jury_at,
    pdfAt: r.pdf_at,
  }));
}

export async function readAdaptedOffers(sb: SupabaseClient): Promise<string[]> {
  const { data, error } = await sb.from("cv_adaptation").select("opportunity_id,pdf_at").not("pdf_at", "is", null).limit(500);
  if (error) return [];
  return ((data ?? []) as { opportunity_id: string }[]).map((r) => r.opportunity_id);
}

/** Les Lignes actuelles du CV de base, pour dire si le jury a lu une version plus ancienne. */
export async function readBaseNow(sb: SupabaseClient): Promise<{ id: string; text: string }[]> {
  const { data, error } = await sb.from("cv_line").select("id,text,position").is("retired_at", null).order("position").order("created_at").limit(300);
  if (error) return [];
  return (data ?? []) as { id: string; text: string }[];
}

/**
 * Le message d'une RPC du jury, pour l'écran : lu par son indice (`hint` des `raise` de la 179),
 * jamais par la phrase SQL — elle peut changer sans casser l'écran.
 */
const RPC_MESSAGE: Record<string, string> = {
  "cv_jury:rate": "Trop de demandes en une heure : réessaie un peu plus tard.",
  "cv_jury:base_empty": "Ton CV n'est pas encore découpé : enregistre-le dans Mon CV, puis reviens ici.",
  "cv_jury:offer_unknown": "Cette offre n'est pas visible sur ton compte.",
  "cv_jury:two_per_pass": "Deux demandes par passe : relance le jury pour en faire une autre.",
  "cv_jury:jury_first": "La demande suit un jury lu : relance le jury.",
  "cv_jury:empty_request": "Écris ce que tu veux changer.",
  "cv_jury:too_long": "2 000 caractères au plus.",
  "cv_jury:unknown_adaptation": "Cette adaptation n'existe plus : recharge la page.",
  "cv_jury:paywall": "Le jury demande un abonnement Kairo actif.",
  "cv_review:base_changed": "Ton CV de base a changé depuis ce jury : relance-le avant d'appliquer.",
  "cv_review:unknown": "Ce jury n'existe plus : recharge la page.",
  "cv_review:shape": "La version à appliquer est incomplète : recharge la page.",
  "cv_review:revision_unknown": "Cette application n'existe plus : recharge la page.",
  "cv_review:already_reverted": "Cette application est déjà annulée.",
  "cv_review:already_applied": "Ce jury est déjà appliqué à ton CV : annule l'application pour le rejouer.",
};

function rpcMessage(error: { code?: string; hint?: string | null; message: string }): string {
  const known = error.hint ? RPC_MESSAGE[error.hint] : undefined;
  if (known) return known;
  if (/paywall|abonnement|subscription/i.test(error.message)) return "Le jury demande un abonnement Kairo actif.";
  return "La demande n'est pas partie. Réessaie.";
}

export async function requestJury(sb: SupabaseClient, opportunityId: string): Promise<void> {
  if (!isUuid(opportunityId)) throw new Error("Offre inconnue.");
  const { error } = await sb.rpc("cv_jury_request", { p_opportunity: opportunityId });
  if (error) throw new Error(rpcMessage(error));
}

export async function requestReview(sb: SupabaseClient): Promise<void> {
  const { error } = await sb.rpc("cv_review_request");
  if (error) throw new Error(rpcMessage(error));
}

/** La dernière application d'un Crible au CV de base (pour « Annuler l'application »). */
export interface Revision {
  id: string;
  createdAt: string;
  changed: number;
  revertedAt: string | null;
}

export async function readLastRevision(sb: SupabaseClient): Promise<Revision | null> {
  const { data, error } = await sb.from("cv_base_revision").select("id,created_at,changed,reverted_at").order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (error || !data) return null;
  return { id: String(data.id), createdAt: String(data.created_at), changed: Number(data.changed) || 0, revertedAt: (data.reverted_at as string | null) ?? null };
}

/**
 * Appliquer le Crible au CV de base : le serveur calcule la version à partir de ce que la base
 * tient (CV de base copié, objections, décisions, corrections à la main), pas de ce que l'écran
 * affiche. La RPC ne refait pas ce calcul : elle vérifie la forme, que le CV n'a pas bougé depuis le
 * Crible et qu'il n'est pas déjà appliqué (la personne peut de toute façon écrire ses propres
 * lignes). Rend la Révision.
 */
export async function applyReview(sb: SupabaseClient, adaptationId: string): Promise<string> {
  const a = await readById(sb, adaptationId);
  if (a.scope !== "base") throw new Error("Seul le jury sans offre s'applique à ton CV de base.");
  const { data, error } = await sb.rpc("cv_base_apply", { p_adaptation: a.id, p_lines: basePlan(a) });
  if (error) throw new Error(rpcMessage(error));
  return String(data);
}

export async function revertRevision(sb: SupabaseClient, revisionId: string): Promise<{ restored: number; kept: number }> {
  if (!isUuid(revisionId)) throw new Error("Cette application n'existe plus : recharge la page.");
  const { data, error } = await sb.rpc("cv_base_revert", { p_revision: revisionId });
  if (error) throw new Error(rpcMessage(error));
  const got = (data ?? {}) as { restored?: number; kept?: number };
  return { restored: Number(got.restored) || 0, kept: Number(got.kept) || 0 };
}

export async function requestMore(sb: SupabaseClient, adaptationId: string, text: string): Promise<void> {
  if (!isUuid(adaptationId)) throw new Error("Adaptation inconnue.");
  const { error } = await sb.rpc("cv_jury_request_more", { p_adaptation: adaptationId, p_text: text.slice(0, 2000) });
  if (error) throw new Error(rpcMessage(error));
}

/** Ce que l'écran envoie : seules des formes connues sont écrites (relues comme la base les rend). */
export function cleanChoices(decisions: unknown, manual: unknown): { decisions: Decisions; manual: ManualCorrection[] } {
  const parsed = parseAdaptation({ decisions, manual });
  return {
    decisions: parsed.decisions,
    manual: parsed.manual.slice(0, 200).map((m) => ({ ...m, id: m.id.slice(0, 40) })),
  };
}

export async function saveChoices(sb: SupabaseClient, adaptationId: string, decisions: unknown, manual: unknown): Promise<void> {
  if (!isUuid(adaptationId)) throw new Error("Adaptation inconnue.");
  const clean = cleanChoices(decisions, manual);
  const { error } = await sb.from("cv_adaptation").update(clean).eq("id", adaptationId);
  if (error) throw new Error(error.message);
}

export async function saveHeader(sb: SupabaseClient, adaptationId: string, header: unknown): Promise<Header> {
  if (!isUuid(adaptationId)) throw new Error("Adaptation inconnue.");
  const clean = parseHeader(header);
  const { error } = await sb.from("cv_adaptation").update({ header: clean }).eq("id", adaptationId);
  if (error) throw new Error(error.message);
  return clean;
}

export async function storePdf(sb: SupabaseClient, userId: string, adaptationId: string, pdf: Uint8Array, digest: string): Promise<void> {
  const { error } = await sb.storage.from(ADAPTED_BUCKET).upload(adaptedPath(userId, adaptationId), pdf, { contentType: "application/pdf", upsert: true });
  if (error) throw new Error("Le PDF n'a pas pu être enregistré. Réessaie.");
  const marked = await sb.from("cv_adaptation").update({ pdf_at: new Date().toISOString(), pdf_digest: digest }).eq("id", adaptationId);
  if (marked.error) throw new Error(marked.error.message);
}

export async function pdfLink(sb: SupabaseClient, userId: string, adaptationId: string, seconds: number): Promise<string> {
  const { data, error } = await sb.storage.from(ADAPTED_BUCKET).createSignedUrl(adaptedPath(userId, adaptationId), seconds, { download: true });
  if (error || !data?.signedUrl) throw new Error("Le PDF n'a pas pu être ouvert. Recompose-le.");
  return data.signedUrl;
}

export async function deleteAdaptation(sb: SupabaseClient, userId: string, adaptationId: string): Promise<void> {
  if (!isUuid(adaptationId)) throw new Error("Adaptation inconnue.");
  // Le PDF d'abord : sans lui, la candidature reprend le CV de base, même si la suite échoue.
  await sb.storage.from(ADAPTED_BUCKET).remove([adaptedPath(userId, adaptationId)]);
  const { error } = await sb.from("cv_adaptation").delete().eq("id", adaptationId);
  if (error) throw new Error(error.message);
}

/** L'en-tête du PDF proposé d'après le profil candidat (nom, e-mail, téléphone, liens). */
export async function headerFromProfile(sb: SupabaseClient, userId: string): Promise<Header> {
  const { data } = await sb.from("apply_profile").select("data").eq("user_id", userId).maybeSingle();
  const profile = (data?.data ?? {}) as { identity?: Record<string, string>; links?: Record<string, string> };
  const id = profile.identity ?? {};
  const links = profile.links ?? {};
  const short = (url: string) => url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");
  const name = [id.first_name, id.last_name].filter((s) => typeof s === "string" && s.trim()).join(" ").trim();
  const contacts = [id.email, id.phone, links.linkedin, links.github, links.website]
    .filter((s): s is string => typeof s === "string" && Boolean(s.trim()))
    .map((s) => short(s.trim()));
  return { name, contacts };
}
