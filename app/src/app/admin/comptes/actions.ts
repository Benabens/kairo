"use server";

/**
 * Comptes : la fiche d'un compte ouverte depuis la liste, en lecture seule (deux appels gardés,
 * `admin_account` + `admin_account_timeline`). L'adresse porte `?compte=` ; une page rechargée la lit
 * côté serveur, sans passer par ici.
 */
import { isAccountId, type AccountPanel } from "@/lib/admin/accounts";
import { notRead } from "@/lib/admin/admin-core";
import { loadAccountPanel, ownerClient } from "@/lib/admin/server";
import { logEvent } from "@/lib/log";

export type PanelResult = { ok: true; panel: AccountPanel | null } | { ok: false; message: string };

export async function readAccountPanelAction(userId: string): Promise<PanelResult> {
  if (!isAccountId(userId)) return { ok: true, panel: null };
  const sb = await ownerClient();
  if (!sb) return { ok: false, message: "Accès réservé." };
  try {
    return { ok: true, panel: await loadAccountPanel(sb, userId) };
  } catch (err) {
    logEvent("warn", "admin.panel_failed", { error: err instanceof Error ? err.name : typeof err });
    return { ok: false, message: notRead("La fiche", "lue") };
  }
}
