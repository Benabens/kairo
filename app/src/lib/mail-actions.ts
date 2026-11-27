"use server";

/**
 * Courrier (migrations 155-156, 176) — actions serveur de l'écran « Courrier » et de la fiche.
 * Le client est celui de la session (cookies) ; en bypass dev local, celui du propriétaire
 * (`supabase-dev.ts`, jamais en prod). Une action qui pose ou retire un effet rend aussi la
 * candidature, ses étapes et « en process » relus en base : le store les adopte.
 *
 * Les échecs sont RENVOYÉS, pas levés (en production Next masque le message d'une erreur levée).
 */
import { headers } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";
import { readCompanyProcesses } from "./company-process-db";
import type { CompanyProcess } from "./company-process";
import { readApplication, supabaseOpportunitiesByIds, toEvent, type ApplicationEventRow } from "./data";
import { devAuthEnabled } from "./dev-auth";
import { MAIL_STEPS, parseMailRows, parseMailSource, type MailRow, type MailSource } from "./mail";
import { MOCK_MAIL_ROWS, MOCK_MAIL_SOURCES } from "./mock-data";
import {
  EMPTY_MAIL,
  MAIL_UNAVAILABLE,
  addAllFoundMail,
  addFoundMail,
  confirmFoundTitle,
  applyMail,
  dismissMail,
  forgetGmail,
  forgetMail,
  gmailStillConnected,
  inboundAddress,
  inboundToday,
  pendingMailCount,
  readGmail,
  readMail,
  readMailForEvents,
  hasPendingRejection,
  undoMail,
  type MailState,
} from "./mail-db";
import { GMAIL_OFF, type GmailState } from "./mail-gmail";
import { gmailConfig } from "./mail-gmail-server";
import { mailForwardDomain, mailForwardEnabled } from "./mail-inbound";
import { supabaseConfigured } from "./supabase-env";
import { createDevOwnerSupabase } from "./supabase-dev";
import { createServerSupabase } from "./supabase-server";
import type { Application, ApplicationEvent, Opportunity } from "./types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function session(): Promise<SupabaseClient | null> {
  if (!supabaseConfigured) return null;
  if (devAuthEnabled((await headers()).get("host"))) {
    const dev = await createDevOwnerSupabase();
    if (dev) return dev;
  }
  return createServerSupabase();
}

const failure = (err: unknown) => ({ ok: false as const, error: err instanceof Error ? err.message : String(err) });

export interface MailScreen extends MailState {
  /** Réception ouverte (Vercel) et domaine de l'adresse de suivi. */
  forward: { open: boolean; domain: string | null };
  /** « Connecter Gmail » (177) : la boîte du compte et les places. */
  gmail: GmailState;
}

/** L'écran « Courrier » : journal, état des boîtes, adresse de suivi. */
export async function fetchMailScreen(): Promise<MailScreen> {
  const forward = { open: mailForwardEnabled(), domain: mailForwardDomain() };
  // Démonstration (fixtures, sans Supabase) : un journal fictif, en lecture seule.
  if (!supabaseConfigured) {
    return {
      available: true,
      messages: parseMailRows(MOCK_MAIL_ROWS),
      sources: MOCK_MAIL_SOURCES.map(parseMailSource).filter((x): x is MailSource => x !== null),
      inbound: { token: "0123456789abcdef0123456789abcdef", confirmCode: "123456789", confirmAt: new Date().toISOString() },
      inboundAvailable: true,
      forward: { open: true, domain: "suivi.kairocareer.app" },
      gmail: { available: true, configured: true, box: null, slots: { cap: 100, used: 37 } },
    };
  }
  const configured = gmailConfig() !== null;
  try {
    const sb = await session();
    if (!sb) return { ...EMPTY_MAIL, forward, gmail: { ...GMAIL_OFF, configured } };
    const [mail, gmail] = await Promise.all([readMail(sb), readGmail(sb, configured)]);
    return { ...mail, forward, gmail };
  } catch (err) {
    console.warn("[kairo/mail] écran illisible :", err instanceof Error ? err.message : err);
    return { ...EMPTY_MAIL, forward, gmail: { ...GMAIL_OFF, configured } };
  }
}

/** La boîte Gmail du compte (Réglages, accueil). */
export async function fetchGmailState(): Promise<GmailState> {
  if (!supabaseConfigured) return { available: true, configured: true, box: null, slots: { cap: 100, used: 37 } };
  const configured = gmailConfig() !== null;
  try {
    const sb = await session();
    return sb ? await readGmail(sb, configured) : { ...GMAIL_OFF, configured };
  } catch {
    return { ...GMAIL_OFF, configured };
  }
}

export async function fetchMailAttention(): Promise<{ gmail: GmailState; pending: number }> {
  const configured = gmailConfig() !== null;
  const sb = await session();
  if (!sb) return { gmail: { ...GMAIL_OFF, configured }, pending: 0 };
  const [gmail, pending] = await Promise.all([readGmail(sb, configured), pendingMailCount(sb)]);
  return { gmail, pending };
}

/**
 * Déconnecter Gmail : la base efface la boîte et met son jeton en file de révocation, que le worker
 * révoque chez Google dans les minutes qui suivent. Jamais refusé, abonnement ou non.
 */
export async function disconnectGmailAction(): Promise<{ ok: true; had: boolean } | { ok: false; error: string }> {
  try {
    const sb = await session();
    if (!sb) return { ok: false, error: MAIL_UNAVAILABLE };
    return { ok: true, had: await forgetGmail(sb) };
  } catch (err) {
    return failure(err);
  }
}

/** Une boîte Gmail encore connectée (page d'abonnement, sans abonnement : la déconnecter reste permis). */
export async function gmailConnectedAction(): Promise<boolean> {
  try {
    const sb = await session();
    return sb ? await gmailStillConnected(sb) : false;
  } catch {
    return false;
  }
}

/** « Vérifier la réception » de l'adresse de suivi : combien d'e-mails reçus aujourd'hui (jour UTC,
 * celui du compteur de la 156 : `current_date` de la base). */
export async function inboundCheckAction(): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  try {
    if (!supabaseConfigured) return { ok: true, count: 1 };
    const sb = await session();
    if (!sb) return { ok: false, error: MAIL_UNAVAILABLE };
    const count = await inboundToday(sb, new Date().toISOString().slice(0, 10));
    return count === null ? { ok: false, error: "L'adresse de suivi n'est pas encore ouverte." } : { ok: true, count };
  } catch (err) {
    return failure(err);
  }
}

/** Fiche : les messages qui ont posé ces étapes. */
export async function fetchMailForEvents(eventIds: string[]): Promise<MailRow[]> {
  const ids = eventIds.filter((id) => UUID.test(id));
  const sb = await session();
  return sb ? readMailForEvents(sb, ids) : [];
}

/** Un refus reçu par e-mail attend-il la personne pour cette candidature ? (fiche : pas de « Relancer ») */
export async function fetchPendingRejection(applicationId: string): Promise<boolean> {
  if (!UUID.test(applicationId)) return false;
  const sb = await session();
  return sb ? hasPendingRejection(sb, applicationId) : false;
}

/**
 * Ce qu'un effet a changé, relu en base : la candidature, ses étapes, « en process » — et, pour
 * une candidature trouvée (176), son offre (souvent née à l'instant) ou, après Annuler, la carte
 * retirée (`removed` : son identifiant, que le store efface).
 */
export interface MailEffect {
  row: MailRow;
  application: Application | null;
  opportunity: Opportunity | null;
  events: ApplicationEvent[];
  processes: CompanyProcess[];
  removed: string | null;
}

export type MailEffectResult = ({ ok: true } & MailEffect) | { ok: false; error: string };

async function effectOf(sb: SupabaseClient, row: MailRow, processes: CompanyProcess[], removed: string | null = null): Promise<MailEffect> {
  const appId = row.applicationId;
  const [application, events] = await Promise.all([
    appId ? readApplication(sb, appId) : Promise.resolve(null),
    appId
      ? sb.from("application_event").select("*").eq("application_id", appId).then(({ data }) => ((data ?? []) as ApplicationEventRow[]).map(toEvent))
      : Promise.resolve([] as ApplicationEvent[]),
  ]);
  const opportunity = application ? ((await supabaseOpportunitiesByIds(sb, [application.opportunityId]))[0] ?? null) : null;
  return { row, application, opportunity, events, processes, removed };
}

async function afterEffect(sb: SupabaseClient, row: MailRow, removed: string | null = null): Promise<MailEffectResult> {
  return { ok: true, ...(await effectOf(sb, row, await readCompanyProcesses(sb), removed)) };
}

/** Appliquer un message à vérifier — la candidature (parmi les possibles) et l'étape (le type d'entretien). */
export async function applyMailAction(id: string, applicationId: string | null, step: string | null): Promise<MailEffectResult> {
  try {
    if (!UUID.test(id) || (applicationId !== null && !UUID.test(applicationId))) return { ok: false, error: "Message introuvable." };
    if (step !== null && !(MAIL_STEPS as readonly string[]).includes(step)) {
      return { ok: false, error: "Étape inconnue." };
    }
    const sb = await session();
    if (!sb) return { ok: false, error: MAIL_UNAVAILABLE };
    return afterEffect(sb, await applyMail(sb, id, applicationId, step));
  } catch (err) {
    return failure(err);
  }
}

/** Annuler. Une candidature créée par ce message (176) part avec lui si rien ne l'a touchée : `removed`. */
export async function undoMailAction(id: string, createdApplication: string | null = null): Promise<MailEffectResult> {
  try {
    if (!UUID.test(id) || (createdApplication !== null && !UUID.test(createdApplication))) return { ok: false, error: "Message introuvable." };
    const sb = await session();
    if (!sb) return { ok: false, error: MAIL_UNAVAILABLE };
    const row = await undoMail(sb, id);
    const gone = createdApplication && !(await readApplication(sb, createdApplication)) ? createdApplication : null;
    return afterEffect(sb, row, gone);
  } catch (err) {
    return failure(err);
  }
}

/** Ajouter une candidature trouvée (176) : l'intitulé tapé quand l'e-mail ne l'écrit pas, le type d'un entretien. */
export async function addFoundMailAction(id: string, title: string | null, step: string | null): Promise<MailEffectResult> {
  try {
    if (!UUID.test(id)) return { ok: false, error: "Message introuvable." };
    const typed = typeof title === "string" ? title.trim().slice(0, 300) : "";
    if (step !== null && !(MAIL_STEPS as readonly string[]).includes(step)) {
      return { ok: false, error: "Étape inconnue." };
    }
    const sb = await session();
    if (!sb) return { ok: false, error: MAIL_UNAVAILABLE };
    return afterEffect(sb, await addFoundMail(sb, id, typed || null, step));
  } catch (err) {
    return failure(err);
  }
}

/** Confirmer l'intitulé d'une candidature créée sans intitulé écrit (200) ; un intitulé tapé le remplace. */
export async function confirmFoundTitleAction(id: string, title: string | null): Promise<MailEffectResult> {
  try {
    if (!UUID.test(id)) return { ok: false, error: "Message introuvable." };
    const typed = typeof title === "string" ? title.trim().slice(0, 300) : "";
    const sb = await session();
    if (!sb) return { ok: false, error: MAIL_UNAVAILABLE };
    return afterEffect(sb, await confirmFoundTitle(sb, id, typed || null));
  } catch (err) {
    return failure(err);
  }
}

export type MailBulkResult = { ok: true; effects: MailEffect[] } | { ok: false; error: string };

/** « Tout ajouter » (176) : chaque ligne changée, avec sa candidature relue. */
export async function addAllFoundMailAction(): Promise<MailBulkResult> {
  try {
    const sb = await session();
    if (!sb) return { ok: false, error: MAIL_UNAVAILABLE };
    const rows = await addAllFoundMail(sb);
    const processes = await readCompanyProcesses(sb);
    return { ok: true, effects: await Promise.all(rows.map((row) => effectOf(sb, row, processes))) };
  } catch (err) {
    return failure(err);
  }
}

export async function dismissMailAction(id: string): Promise<{ ok: true; row: MailRow } | { ok: false; error: string }> {
  try {
    if (!UUID.test(id)) return { ok: false, error: "Message introuvable." };
    const sb = await session();
    if (!sb) return { ok: false, error: MAIL_UNAVAILABLE };
    return { ok: true, row: await dismissMail(sb, id) };
  } catch (err) {
    return failure(err);
  }
}

/** Effacer une ligne du journal : l'étape qu'elle a posée reste dans la candidature. */
export async function forgetMailAction(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    if (!UUID.test(id)) return { ok: false, error: "Message introuvable." };
    const sb = await session();
    if (!sb) return { ok: false, error: MAIL_UNAVAILABLE };
    await forgetMail(sb, id);
    return { ok: true };
  } catch (err) {
    return failure(err);
  }
}

/** L'adresse de suivi du compte (créée à la première demande), ou une nouvelle. */
export async function inboundAddressAction(rotate: boolean): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
  try {
    if (!mailForwardEnabled()) return { ok: false, error: "L'adresse de suivi n'est pas encore ouverte." };
    const sb = await session();
    if (!sb) return { ok: false, error: MAIL_UNAVAILABLE };
    return { ok: true, token: await inboundAddress(sb, rotate === true) };
  } catch (err) {
    return failure(err);
  }
}
