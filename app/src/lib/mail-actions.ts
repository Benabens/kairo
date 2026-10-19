"use server";

/**
 * Courrier (migrations 155-156) — actions serveur de l'écran « Courrier » et de la fiche.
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
import { readApplication, toEvent, type ApplicationEventRow } from "./data";
import { devAuthEnabled } from "./dev-auth";
import { parseMailRows, parseMailSource, type MailRow, type MailSource } from "./mail";
import { MOCK_MAIL_ROWS, MOCK_MAIL_SOURCES } from "./mock-data";
import {
  EMPTY_MAIL,
  MAIL_UNAVAILABLE,
  applyMail,
  dismissMail,
  forgetMail,
  inboundAddress,
  readMail,
  readMailForEvents,
  undoMail,
  type MailState,
} from "./mail-db";
import { mailForwardDomain, mailForwardEnabled } from "./mail-inbound";
import { supabaseConfigured } from "./supabase";
import { createDevOwnerSupabase } from "./supabase-dev";
import { createServerSupabase } from "./supabase-server";
import type { Application, ApplicationEvent } from "./types";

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
    };
  }
  try {
    const sb = await session();
    return { ...(sb ? await readMail(sb) : EMPTY_MAIL), forward };
  } catch (err) {
    console.warn("[kairo/mail] écran illisible :", err instanceof Error ? err.message : err);
    return { ...EMPTY_MAIL, forward };
  }
}

/** Fiche : les messages qui ont posé ces étapes. */
export async function fetchMailForEvents(eventIds: string[]): Promise<MailRow[]> {
  const ids = eventIds.filter((id) => UUID.test(id));
  const sb = await session();
  return sb ? readMailForEvents(sb, ids) : [];
}

export type MailEffectResult =
  | { ok: true; row: MailRow; application: Application | null; events: ApplicationEvent[]; processes: CompanyProcess[] }
  | { ok: false; error: string };

async function afterEffect(sb: SupabaseClient, row: MailRow): Promise<MailEffectResult> {
  const appId = row.applicationId;
  const [application, events, processes] = await Promise.all([
    appId ? readApplication(sb, appId) : Promise.resolve(null),
    appId
      ? sb.from("application_event").select("*").eq("application_id", appId).then(({ data }) => ((data ?? []) as ApplicationEventRow[]).map(toEvent))
      : Promise.resolve([] as ApplicationEvent[]),
    readCompanyProcesses(sb),
  ]);
  return { ok: true, row, application, events, processes };
}

/** Appliquer un message à vérifier — la candidature (parmi les possibles) et l'étape (le type d'entretien). */
export async function applyMailAction(id: string, applicationId: string | null, step: string | null): Promise<MailEffectResult> {
  try {
    if (!UUID.test(id) || (applicationId !== null && !UUID.test(applicationId))) return { ok: false, error: "Message introuvable." };
    if (step !== null && !["sent", "rejected", "oa", "phone_screen", "tech_interview", "final_round", "replied", "offer"].includes(step)) {
      return { ok: false, error: "Étape inconnue." };
    }
    const sb = await session();
    if (!sb) return { ok: false, error: MAIL_UNAVAILABLE };
    return afterEffect(sb, await applyMail(sb, id, applicationId, step));
  } catch (err) {
    return failure(err);
  }
}

export async function undoMailAction(id: string): Promise<MailEffectResult> {
  try {
    if (!UUID.test(id)) return { ok: false, error: "Message introuvable." };
    const sb = await session();
    if (!sb) return { ok: false, error: MAIL_UNAVAILABLE };
    return afterEffect(sb, await undoMail(sb, id));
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
