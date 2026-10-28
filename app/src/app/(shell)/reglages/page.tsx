import type { Metadata } from "next";
import { SettingsForm } from "@/components/settings/settings-form";
import { fetchBillingSummary, fetchSources } from "@/lib/data-actions";
import { fetchGmailState } from "@/lib/mail-actions";
import { fetchConnectedApps } from "@/lib/oauth-grants-actions";
import { loadDocuments } from "@/lib/copilot-documents-actions";

export const metadata: Metadata = { title: "Réglages" };

/**
 * Les lectures des sections partent ici, en parallèle, dès la requête : lancées par chaque section
 * au montage, Next les passait l'une après l'autre (QA du 27/10, `components/settings/preload.tsx`).
 * Les promesses ne sont pas attendues : la page s'affiche, chaque section se remplit à l'arrivée de
 * la sienne. Le profil candidat n'y est pas : il porte les réponses sensibles déchiffrées, qui ne
 * vont pas dans le HTML de la page — sa section les lit toujours par son action.
 */
export default function ReglagesPage() {
  return (
    <SettingsForm
      preload={{
        sources: fetchSources(),
        gmail: fetchGmailState(),
        apps: fetchConnectedApps(),
        billing: fetchBillingSummary(),
        documents: loadDocuments(),
      }}
    />
  );
}
