"use client";

/**
 * « Exporter mes données » : le fichier JSON du compte (`/api/account/export`, migration 141),
 * ouvert abonné ou non. Le navigateur l'enregistre ; rien n'est gardé ici.
 */
import { useState } from "react";
import { toast } from "sonner";

export function AccountExportButton({ className = "btn btn-ghost" }: { className?: string }) {
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/account/export", { method: "POST", cache: "no-store" });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? "L'export n'a pas abouti. Réessaie dans un moment.");
      }
      const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "kairo-export.json";
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
      URL.revokeObjectURL(url);
      toast("Tes données sont téléchargées.");
    } catch (err) {
      toast(err instanceof Error ? err.message : "L'export n'a pas abouti. Réessaie dans un moment.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <button type="button" className={className} onClick={run} disabled={busy} aria-busy={busy}>
      {busy ? "Préparation de l'export…" : "Exporter mes données"}
    </button>
  );
}
