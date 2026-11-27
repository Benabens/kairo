"use client";

/**
 * « Exporter mes données » : le fichier JSON de tout le compte (migration 223), ouvert abonné ou
 * non. La route rend le manifeste (et les liens des fichiers), puis chaque section se lit par pages
 * en direct de la base ; le fichier s'assemble ici et le navigateur l'enregistre. Rien n'est gardé.
 * JSON compact : le compte du propriétaire pèse ≈ 40 Mo, indenté il en ferait 55 (fragile sur mobile).
 */
import { useState } from "react";
import { toast } from "sonner";
import { assembleExport, type ExportManifest, type ExportPage } from "@/lib/account-export";
import { browserSupabase } from "@/lib/supabase-env";

const FAILED = "L'export n'a pas abouti. Réessaie dans un moment.";

export function AccountExportButton({ className = "btn btn-ghost" }: { className?: string }) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);

  const run = async () => {
    setBusy(true);
    setProgress(null);
    try {
      const res = await fetch("/api/account/export", { method: "POST", cache: "no-store" });
      const body = (await res.json().catch(() => ({}))) as ExportManifest & { error?: string };
      if (!res.ok) throw new Error(body.error ?? FAILED);
      const sb = await browserSupabase();
      const file = await assembleExport(
        body,
        async (section, after, limit) => {
          const { data, error } = await sb.rpc("kairo_account_export_page", { p_section: section, p_after: after, p_limit: limit });
          if (error) throw new Error(error.message || FAILED);
          return (data as ExportPage | null) ?? { rows: [], next: null };
        },
        (done, total) => setProgress(`${done} / ${total}`),
      );
      const url = URL.createObjectURL(new Blob([JSON.stringify(file)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `kairo-export-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      // Plus tard : révoqué tout de suite, Safari et Firefox annulent parfois un gros fichier (≈ 40 Mo).
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      const moved = file.mismatches?.length ?? 0;
      toast(
        moved
          ? `Tes données sont téléchargées. ${moved} section${moved > 1 ? "s ont" : " a"} changé pendant l'export (voir « mismatches » dans le fichier) : relance-le pour une copie exacte.`
          : "Tes données sont téléchargées.",
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : FAILED);
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  return (
    <button type="button" className={className} onClick={run} disabled={busy} aria-busy={busy}>
      {busy ? `Préparation de l'export…${progress ? ` ${progress}` : ""}` : "Exporter mes données"}
    </button>
  );
}
