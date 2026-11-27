/**
 * Lectures serveur (layout du shell) : même BootstrapData que `data.ts`, mais
 * via le client serveur lié aux cookies — la RLS ne rend que les lignes du compte.
 * Bypass dev local : une vraie session du propriétaire (`supabase-dev.ts`).
 *
 * Défensif : une lecture refusée par PostgREST (401) ne doit JAMAIS produire
 * un 500 — ni, surtout, tuer une session valide. Ordre des opérations :
 *   1. réessai borné (~3 s) : un jeton FRAIS est parfois rejeté « JWT issued
 *      at future » (PGRST303) par décalage d'horloge Auth ↔ PostgREST — c'est
 *      la vraie cause des « sessions expirées » de septembre 2026 ;
 *   2. si l'échec persiste, vérification LOCALE du jeton (signature + exp) :
 *      jeton valide → panne côté Supabase, on remonte l'erreur SANS toucher
 *      aux cookies (un rechargement suffit) ; jeton réellement invalide →
 *      /auth/signout, qui purge et renvoie sur /login.
 */
import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ownerEmail } from "./access";
import { isAuthLikeError, isClockSkewError } from "./auth-guard";
import { withClockSkewRetry } from "./auth-retry";
import { DEFAULT_SPACE, isSpace, SPACE_STORAGE_KEY } from "./constants";
import {
  mockBootstrapData,
  mockInboxView,
  mockTodaySlice,
  readShellBundle,
  ShellBusyError,
  supabaseBootstrapData,
  supabaseInboxView,
  supabaseOfferPageRead,
  supabaseTodaySlice,
  viewClock,
  type BootstrapData,
  type ShellReads,
  type TodaySlice,
} from "./data";
import { INBOX_PREFS_COOKIE, parseInboxPrefs, type InboxPrefs } from "./inbox";
import { INBOX_BUFFER, INBOX_PAGE, initialInboxQuery, type InboxQuery, type InboxView } from "./inbox-view";
import type { Opportunity, Space } from "./types";
import { MOCK_OFFER_EXPIRIES, MOCK_OPPORTUNITIES } from "./mock-data";
import type { OfferExpiry } from "./offer-health";
import { DEV_USER, devAuthEnabled } from "./dev-auth";
import { withApplyCloudDemo } from "./apply-cloud-demo";
import { supabaseConfigured } from "./supabase-env";
import { createDevOwnerSupabase } from "./supabase-dev";
import { createServerSupabase } from "./supabase-server";
import type { SessionUser } from "./user";
import { accessFrom } from "./paywall";
import { readLeviers } from "./leviers/db";
import type { Levier } from "./leviers/levier";

/**
 * Identité de la session pour le pied de la sidebar : lue dans les claims du
 * JWT (vérification locale, comme le middleware — aucun aller-retour réseau).
 * Un échec ne casse rien : l'affichage retombe sur l'intitulé du profil.
 */
async function sessionUser(sb: SupabaseClient): Promise<SessionUser> {
  try {
    const { data } = await sb.auth.getClaims();
    const claims = data?.claims as
      | { email?: unknown; user_metadata?: Record<string, unknown> }
      | undefined;
    const email = typeof claims?.email === "string" ? claims.email : null;
    const meta = claims?.user_metadata ?? {};
    const raw = meta.full_name ?? meta.name;
    const name = typeof raw === "string" && raw.trim() !== "" ? raw.trim() : null;
    return { email, name };
  } catch {
    return { email: null, name: null };
  }
}

/**
 * Le jeton porté par les cookies est-il valide LOCALEMENT (signature vérifiée
 * contre les clés publiques du projet, `exp` dans le futur) ? Vrai = la
 * session est vivante quoi qu'en dise PostgREST ; faux = réellement morte.
 * Toute exception vaut « inconnu » → on ne purge pas sur un doute.
 */
async function sessionLooksValid(sb: SupabaseClient): Promise<boolean> {
  try {
    const { data, error } = await sb.auth.getClaims();
    if (error) return false;
    return typeof (data?.claims as { email?: unknown } | undefined)?.email === "string";
  } catch {
    return true;
  }
}

/**
 * Résultat d'un chargement serveur : les données, ou « en attente » quand
 * PostgREST refuse encore un jeton FRAIS pour cause de décalage d'horloge après
 * ~15 s de réessais. Le shell affiche alors un état de chargement qui se
 * rafraîchit seul — jamais l'écran d'erreur, jamais de purge, jamais /login.
 */
export type ServerBootstrap = { data: BootstrapData } | { pending: "clock_skew" | "busy" };

export async function getServerBootstrap(): Promise<ServerBootstrap> {
  try {
    return { data: await getServerBootstrapData() };
  } catch (err) {
    if (isClockSkewError(err)) {
      console.warn("[kairo/auth] JWT issued at future après ~15 s : état d'attente rendu, session conservée");
      return { pending: "clock_skew" };
    }
    // Base saturée après deux essais de la lecture groupée : l'écran d'attente recharge seul.
    if (err instanceof ShellBusyError) {
      console.warn("[kairo/shell]", err.message, ": état d'attente rendu");
      return { pending: "busy" };
    }
    throw err;
  }
}

/**
 * La lecture groupée du shell (`shell_bundle`, migration 190), UNE fois par requête : le layout
 * (`getServerBootstrapData`) et la garde du paywall (`serverHasAccess`) la partagent. `null` :
 * fixtures, fonction absente ou lecture refusée — chacun repart alors de son ancien chemin (un
 * jeton refusé y lève à nouveau, avec ses réessais).
 */
const serverShellBundle = cache(async (): Promise<ShellReads | ShellBusyError | null> => {
  try {
    const sb = await serverReadClient();
    return sb ? await readShellBundle(sb) : null;
  } catch (err) {
    // Base saturée : rendue telle quelle, le layout montre l'écran d'attente (jamais l'ancien chemin).
    return err instanceof ShellBusyError ? err : null;
  }
});

/** La lecture groupée de la requête ; base saturée → lève `ShellBusyError`. */
async function shellBundleOrThrow(): Promise<ShellReads | null> {
  const bundled = await serverShellBundle();
  if (bundled instanceof ShellBusyError) throw bundled;
  return bundled;
}

export async function getServerBootstrapData(): Promise<BootstrapData> {
  // Bypass dev local : personne ne s'est connecté → on lit avec une vraie session
  // du propriétaire, ouverte côté serveur (jamais disponible en prod — voir
  // `supabase-dev.ts`) : les VRAIES données de Ben, sous la RLS comme en prod.
  // Sans clé ni config Supabase, fixtures comme avant. Une base configurée mais en
  // panne remonte en erreur, honnête (même politique que le chemin authentifié).
  if (devAuthEnabled((await headers()).get("host"))) {
    const devSupabase = await createDevOwnerSupabase();
    const user: SessionUser = { email: ownerEmail() || DEV_USER.email, name: null };
    return devSupabase ? supabaseBootstrapData(devSupabase, user, await shellBundleOrThrow()) : mockBootstrapData();
  }

  // Fixtures UNIQUEMENT sans config.
  if (!supabaseConfigured) {
    const mock = mockBootstrapData();
    // Démonstration de Candidater dans le cloud sur les fixtures (lib/apply-cloud-actions.ts).
    const demo = process.env.NODE_ENV !== "production" && process.env.KAIRO_DEMO_APPLY_CLOUD === "1";
    return demo ? withApplyCloudDemo(mock) : mock;
  }

  const sb = await createServerSupabase();
  try {
    // Les leviers partent AVEC la lecture groupée (chantier perf-donnees, 27/11) : lancés après elle,
    // ils faisaient une vague de plus à chaque chargement du shell. Ne lève jamais (`readLeviers`).
    let leviers: Promise<Levier[] | null> | undefined = readLeviers(sb);
    const [user, bundled] = await Promise.all([sessionUser(sb), shellBundleOrThrow()]);
    // Lecture groupée réussie : rien à relire. Sinon (absente, ou jeton refusé), l'ancien
    // chemin et ses réessais, comme avant la 190. Un réessai relit aussi les leviers.
    let reads: ShellReads | null = bundled;
    return await withClockSkewRetry(() => {
      const once = reads;
      reads = null;
      const early = leviers;
      leviers = undefined;
      return supabaseBootstrapData(sb, user, once, early);
    }, {
      onRetry: (attempt, err) =>
        console.warn(
          `[kairo/auth] lecture refusée (${err instanceof Error ? err.message : String(err)}) — réessai ${attempt}`,
        ),
    });
  } catch (err) {
    // Panne réelle (base indisponible…) : on laisse remonter, honnête.
    if (!isAuthLikeError(err)) throw err;
    // Décalage d'horloge persistant (~15 s) : JAMAIS une session morte — remonte
    // tel quel, `getServerBootstrap` rend l'état d'attente.
    if (isClockSkewError(err)) throw err;
    // Jeton valide mais PostgREST le refuse encore après ~3 s : panne côté
    // Supabase, PAS une session morte. Cookies intacts, erreur honnête.
    if (await sessionLooksValid(sb)) throw err;
  }
  // Session réellement invalide → déconnexion propre (purge + login).
  redirect("/auth/signout?error=session");
}

/* ------------------------------------------------------------------ */
/* Accueil d'un nouveau compte                                         */
/* ------------------------------------------------------------------ */

/**
 * Le compte connecté a-t-il fini son accueil (profil de recherche rempli) ? Lecture
 * légère de SA ligne `profile` (RLS). Démo sans Supabase : oui. Colonne absente
 * (migration 030 pas encore appliquée) : oui — seul Ben existe alors.
 */
export async function serverOnboarded(): Promise<boolean> {
  const sb = await serverReadClient();
  if (!sb) return true;
  const { data, error } = await sb.from("profile").select("onboarded_at").limit(1);
  if (error) {
    if (/onboarded_at/.test(error.message)) return true;
    throw new Error(error.message);
  }
  return ((data ?? []) as { onboarded_at: string | null }[])[0]?.onboarded_at != null;
}

/**
 * Paywall : ce compte a-t-il accès à Kairo ? Demandé à la base (`kairo_has_access`, migration
 * 140), qui ferme AUSSI les données (RLS) — cette réponse ne sert qu'à montrer le bon écran.
 * Sans Supabase, ou réponse illisible (migration absente, panne) : oui, la RLS reste le verrou.
 */
export async function serverHasAccess(): Promise<boolean> {
  try {
    // Lue avec le reste du shell (190) : aucune requête de plus.
    const bundled = await serverShellBundle();
    if (bundled && !(bundled instanceof ShellBusyError) && bundled.access) return accessFrom(bundled.access);
    const sb = await serverReadClient();
    if (!sb) return true;
    return accessFrom(await sb.rpc("kairo_has_access"));
  } catch {
    return true;
  }
}

/* ------------------------------------------------------------------ */
/* Lectures des pages (Inbox, Aujourd'hui)                             */
/* ------------------------------------------------------------------ */

/** Espace choisi, lu dans le cookie posé par `SpaceProvider` — défaut : Stages. */
export async function serverSpace(): Promise<Space> {
  const saved = (await cookies()).get(SPACE_STORAGE_KEY)?.value;
  return saved && isSpace(saved) ? saved : DEFAULT_SPACE;
}

/** Client de lecture du rendu : session du propriétaire en bypass dev local, session du visiteur sinon ; null = fixtures. */
async function serverReadClient(): Promise<SupabaseClient | null> {
  if (devAuthEnabled((await headers()).get("host"))) return createDevOwnerSupabase();
  if (!supabaseConfigured) return null;
  return createServerSupabase();
}

/**
 * Lecture d'une page, JAMAIS bloquante : le shell (layout) porte déjà la garde
 * de session, ses réessais et son écran d'attente. Une lecture de page qui
 * échoue rend `null` — l'écran la redemande alors lui-même (action serveur).
 */
async function pageRead<T>(label: string, read: (sb: SupabaseClient | null) => Promise<T> | T): Promise<T | null> {
  try {
    return await read(await serverReadClient());
  } catch (err) {
    console.warn(`[kairo/${label}] lecture de page échouée :`, err instanceof Error ? err.message : err);
    return null;
  }
}

/**
 * Vue servie avec la page : celle que l'écran demandera d'abord — ses réglages gardés (cookie
 * `kairo-inbox`), le reste par défaut (70+). Avant le 18/10 elle portait tous les paliers : l'écran
 * la jetait et relisait à chaque chargement (audit, D5).
 */
export interface InboxSeed {
  query: InboxQuery;
  view: InboxView;
  /** Réglages de lecture d'où vient la vue : l'écran part d'eux. */
  prefs: Partial<InboxPrefs>;
}

/** Réglages de lecture de l'Inbox gardés dans le cookie (illisible → rien). */
async function serverInboxPrefs(): Promise<Partial<InboxPrefs>> {
  const raw = (await cookies()).get(INBOX_PREFS_COOKIE)?.value;
  if (!raw) return {};
  try {
    return parseInboxPrefs(JSON.parse(decodeURIComponent(raw)));
  } catch {
    return {};
  }
}

export function getServerInboxSeed(space: Space): Promise<InboxSeed | null> {
  return pageRead("inbox", async (sb) => {
    const prefs = await serverInboxPrefs();
    const query = initialInboxQuery(space, prefs, viewClock());
    const win = { offset: 0, limit: INBOX_PAGE + INBOX_BUFFER };
    return { query, prefs, view: sb ? await supabaseInboxView(sb, query, win) : mockInboxView(query, win) };
  });
}

export function getServerTodaySlice(space: Space): Promise<TodaySlice | null> {
  return pageRead("today", (sb) => (sb ? supabaseTodaySlice(sb, space) : mockTodaySlice(space)));
}

/** Ce que la page d'une offre (`/offres/<id>`) lit avec elle. */
export type OfferPageRead =
  | { status: "ok"; opp: Opportunity; expiry: OfferExpiry | null }
  | { status: "missing" }
  | { status: "error" };

/**
 * Page d'une offre : la ligne telle que le compte la voit (RLS), son texte et son état
 * « retirée » (125, lu à part : sans la migration, aucune offre n'est retirée). Lue une fois
 * par requête (`cache` : le titre de l'onglet et la page partagent la lecture).
 */
export const getServerOfferPage = cache(async (id: string): Promise<OfferPageRead> => {
  const read = await pageRead("offre", async (sb): Promise<OfferPageRead> => {
    if (!sb) {
      const opp = MOCK_OPPORTUNITIES.find((o) => o.id === id);
      return opp ? { status: "ok", opp, expiry: MOCK_OFFER_EXPIRIES[id] ?? null } : { status: "missing" };
    }
    const read = await supabaseOfferPageRead(sb, id);
    return read ? { status: "ok", ...read } : { status: "missing" };
  });
  return read ?? { status: "error" };
});
