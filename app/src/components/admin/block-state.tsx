import type { ReactNode } from "react";
import { unreadLine, type Unread } from "@/lib/admin/admin-core";

type Empty = "empty" | Unread;

/**
 * La seule forme d'un bloc sans contenu, dans toute l'administration : une phrase, à la place de ce que le
 * bloc aurait montré. `empty` : rien à montrer (et, s'il existe, le geste) ; `missing` : cette base ne sait
 * pas encore le lire ; `failed` : la lecture a raté, la phrase est en ambre (jamais la couleur seule : elle
 * le dit en toutes lettres). `lead` : la phrase tient la place de la phrase de tête de la page.
 */
export function AdminState({ kind, lead = false, alert = false, children }: { kind: Empty; lead?: boolean; alert?: boolean; children: ReactNode }) {
  // `alert` : réservé à la page qui n'a pas pu s'afficher du tout (elle remplace ce qu'on regardait).
  return (
    <p className={lead ? "adm-reading adm-state" : "adm-state"} data-state={kind} role={alert ? "alert" : lead ? "status" : undefined}>
      {children}
    </p>
  );
}

/** Un bloc non lu : la raison (`unreadOf`) et le nom de ce qui manque donnent la phrase (`unreadLine`). */
export function UnreadNote({ state, what, participle }: { state: Unread; what: string; participle: "lu" | "lue" | "lus" | "lues" }) {
  return <AdminState kind={state}>{unreadLine(state, what, participle)}</AdminState>;
}
