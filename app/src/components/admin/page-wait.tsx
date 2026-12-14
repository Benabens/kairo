import { AdminPageHead } from "./admin-page-head";

/**
 * Une page d'admin en cours de lecture (Support, Journal) : l'en-tête est déjà là, la phrase de tête garde
 * sa place, les lignes arrivent dessous. `reading` n'est lu que par un lecteur d'écran.
 */
export function AdminPageWait({ title, reading }: { title: string; reading: string }) {
  return (
    <main className="adm adm-page-col" aria-busy="true">
      <AdminPageHead title={title} sub="Heures de Zurich." />
      <p className="adm-reading adm-wait-line" role="status">
        <span className="sr-only">{reading}</span>
      </p>
      <div className="adm-wait" aria-hidden="true">
        <span />
        <span />
        <span />
        <span />
        <span />
        <span />
      </div>
    </main>
  );
}
