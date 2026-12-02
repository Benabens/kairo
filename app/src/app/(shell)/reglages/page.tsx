import type { Metadata } from "next";
import { SettingsForm } from "@/components/settings/settings-form";
import { fetchApplyStats, fetchBillingSummary, fetchLaunchStats, fetchSentinelRuns, fetchSources } from "@/lib/data-actions";
import { fetchGmailState } from "@/lib/mail-actions";
import { fetchConnectedApps, fetchMcpPreference } from "@/lib/oauth-grants-actions";
import { loadDocuments } from "@/lib/account-documents-actions";
import { isOwner } from "@/lib/owner";
import { serverSupabase } from "@/lib/server-supabase";

export const metadata: Metadata = { title: "Réglages" };

/**
 * Les lectures des sections partent ici, en parallèle, dès la requête : lancées par chaque section
 * au montage, Next les passait l'une après l'autre (QA du 27/10, `components/settings/preload.tsx`).
 * Les promesses ne sont pas attendues : la page s'affiche, chaque section se remplit à l'arrivée de
 * la sienne. Le profil candidat n'y est pas : il porte les réponses sensibles déchiffrées, qui ne
 * vont pas dans le HTML de la page — sa section les lit toujours par son action.
 *
 * Les sections du propriétaire (Lancement, Santé, réussite par plateforme) ne sont lues que pour lui :
 * une seule question à la base pour tout autre compte (chantier perf-donnees, 27/11).
 */
export default function ReglagesPage() {
  const owner = serverSupabase().then((sb) => (sb ? isOwner(sb) : true));
  const forbidden = { ok: false, reason: "forbidden" } as const;
  return (
    <SettingsForm
      preload={{
        sources: fetchSources(),
        gmail: fetchGmailState(),
        apps: fetchConnectedApps(),
        billing: fetchBillingSummary(),
        documents: loadDocuments(),
        mcp: fetchMcpPreference(),
        launch: owner.then((o) => (o ? fetchLaunchStats() : forbidden)),
        sentinel: owner.then((o) => (o ? fetchSentinelRuns() : forbidden)),
        applyStats: owner.then((o) => (o ? fetchApplyStats(30) : forbidden)),
      }}
    />
  );
}
