/**
 * Administration (admin v3) : les lectures des deux pages sans onglet, Support et Journal. Même client
 * que le reste de l'admin (celui du propriétaire, `adminSupabase`), mêmes RPC gardées en base ; aucune
 * migration, aucune RPC nouvelle. Une lecture qui échoue ne casse pas la page : elle rend `null`, la page
 * le dit en une phrase.
 *
 *   Journal : 1 appel (`admin_audit_recent`, 100 gestes au plus).
 *   Support : 2 appels en parallèle (`admin_health`, `admin_audit_recent`).
 */
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logEvent } from "../log";
import { readHealth } from "./health";
import { JOURNAL_LIMIT, type JournalRow } from "./journal";
import type { SupportState } from "./support-page";

/** Les gestes d'admin, du plus récent au plus ancien ; `null` si la lecture a échoué. */
export async function loadJournal(sb: SupabaseClient): Promise<JournalRow[] | null> {
  const r = await sb.rpc("admin_audit_recent", { p_limit: JOURNAL_LIMIT });
  if (r.error) {
    logEvent("warn", "admin.journal_failed", { code: r.error.code });
    return null;
  }
  return (r.data ?? []) as JournalRow[];
}

export interface SupportData {
  /** Suppressions et comptes suspendus (`admin_health`, 248) : lu, fonction absente, ou lecture en échec. */
  support: SupportState;
  /** Le journal ; `null` si sa lecture a échoué. */
  audit: JournalRow[] | null;
}

/** Support : l'état des comptes et le journal, en parallèle. Rien de plus (pas de repli sur la vue d'ensemble). */
export async function loadSupport(sb: SupabaseClient): Promise<SupportData> {
  const [health, audit] = await Promise.all([sb.rpc("admin_health"), loadJournal(sb)]);
  if (health.error) {
    // PGRST202 : la base n'a pas (encore) la 248. La page dit que ce n'est pas lisible, sans alerte.
    if (health.error.code === "PGRST202") return { support: { kind: "missing" }, audit };
    logEvent("warn", "admin.support_failed", { code: health.error.code });
    return { support: { kind: "failed" }, audit };
  }
  const support = readHealth(health.data, null).support;
  return { support: support ? { kind: "read", ...support } : { kind: "missing" }, audit };
}
