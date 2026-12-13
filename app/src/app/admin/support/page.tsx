import Link from "next/link";
import { ADMIN_HREF } from "@/lib/admin/morning";
import { adminSupabase } from "@/lib/admin/server";
import { loadSupport } from "@/lib/admin/server-pages";
import { SUPPORT_INBOX_HREF } from "@/lib/admin/support";
import { sortDeletions, stoppedCount, supportGestures, supportGesturesEmpty, supportRateSentence, supportReading } from "@/lib/admin/support-page";
import { SUPPORT_SUBJECT } from "@/lib/support";
import { AdminHeader } from "@/components/admin/admin-tabs";
import { DeletionsList } from "@/components/admin/health-sections";
import { AccountFinder, SuspendedList } from "@/components/admin/support-sections";
import "@/styles/admin-sante.css";
import "@/styles/admin-pages.css";

export const metadata = { title: "Support · Administration" };
export const dynamic = "force-dynamic";

/** Une lecture qui échoue se dit en une phrase, à la place de ce qu'elle aurait montré. */
const notRead = (what: string): string => `${what} n’ont pas pu être lus. Recharge la page dans un instant.`;

/**
 * Support (admin v3) : pas une boîte de réception (le corps des messages n'est pas gardé en base, l'app
 * ne lit jamais Gmail), mais l'endroit des états de compte qui appellent une réponse et des gestes faits
 * pour quelqu'un. Deux appels en parallèle au chargement (`admin_health`, `admin_audit_recent`), rien de
 * plus ; « Trouver un compte » n'appelle la recherche de la palette qu'à la saisie.
 */
export default async function AdminSupportPage() {
  const sb = await adminSupabase();
  const now = new Date();
  const { support, supportRead, audit } = await loadSupport(sb);
  const reading = supportRead
    ? supportReading(support, now)
    : { tone: "warn" as const, text: notRead("Les suppressions et les comptes suspendus") };
  const deletions = support ? sortDeletions(support.deletions, now) : null;
  const stopped = deletions ? stoppedCount(deletions, now) > 0 : false;
  const gestures = audit ? supportGestures(audit, now) : null;

  return (
    <main className="adm hs adm-page-col">
      <AdminHeader title="Support" sub="Heures de Zurich." />

      <p className={`adm-reading hs-reading is-${reading.tone}`} role="status">
        {reading.text}
      </p>

      <section className="adm-am-sect" aria-labelledby="sp-messages">
        <div className="adm-am-head">
          <h2 id="sp-messages">Messages</h2>
          <span>le formulaire « {SUPPORT_SUBJECT} »</span>
        </div>
        <p className="hs-note">Ils arrivent dans ta boîte Gmail. Kairo n’en garde aucune copie : il ne sait pas combien attendent.</p>
        <p className="hs-note">
          <a className="hs-out sp-out" href={SUPPORT_INBOX_HREF} target="_blank" rel="noopener noreferrer">
            Ouvrir les messages dans Gmail <span aria-hidden="true">↗</span>
            <span className="sr-only"> (nouvel onglet)</span>
          </a>
        </p>
        <p className="hs-note sp-quiet">{supportRateSentence()}</p>
      </section>

      <section className="adm-am-sect" aria-labelledby="sp-find">
        <div className="adm-am-head">
          <h2 id="sp-find">Trouver un compte</h2>
          <span>puis lui écrire, voir ses messages, ouvrir sa fiche</span>
        </div>
        <AccountFinder labelledBy="sp-find" />
      </section>

      <div className="adm-money-split">
        <section className="adm-am-sect" aria-labelledby="sp-deletions">
          <div className="adm-am-head">
            <h2 id="sp-deletions">Suppressions de compte</h2>
            <span>en cours ou arrêtées</span>
          </div>
          {supportRead ? <DeletionsList list={deletions} now={now} /> : <p className="hs-note">{notRead("Les suppressions")}</p>}
          {stopped ? (
            <p className="hs-note sp-quiet">Arrêtée : relance-la depuis la fiche du compte.</p>
          ) : null}
        </section>

        <section className="adm-am-sect" aria-labelledby="sp-blocked">
          <div className="adm-am-head">
            <h2 id="sp-blocked">Comptes suspendus</h2>
            <span>et leur raison</span>
          </div>
          {!supportRead ? (
            <p className="hs-note">{notRead("Les comptes suspendus")}</p>
          ) : support ? (
            <SuspendedList list={support.blocked} now={now.toISOString()} />
          ) : (
            <p className="adm-quiet hs-note">Les comptes suspendus ne sont pas encore lisibles en base.</p>
          )}
        </section>
      </div>

      <section className="adm-am-sect" aria-labelledby="sp-gestures">
        <div className="adm-am-head">
          <h2 id="sp-gestures">Gestes récents</h2>
          <span>mois offerts, suspensions, vues lecture seule, suppressions</span>
        </div>
        {!gestures ? (
          <p className="hs-note">Le journal n’a pas pu être lu. Recharge la page dans un instant.</p>
        ) : gestures.length === 0 ? (
          <p className="adm-quiet hs-note">{supportGesturesEmpty(audit?.length ?? 0)}</p>
        ) : (
          <ul className="adm-rows sp-gestures">
            {gestures.map((g) => (
              <li key={g.key}>
                <span className="hs-who">
                  {g.text}
                  <span className="hs-sub">
                    {g.target?.href ? (
                      <Link href={g.target.href} className="sp-who">
                        {g.target.label}
                      </Link>
                    ) : (
                      (g.target?.label ?? "sans compte")
                    )}
                  </span>
                </span>
                <span className="adm-rows-fact">
                  <time dateTime={g.at} title={g.full}>
                    {g.when}
                  </time>
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="hs-note">
          <Link className="hs-out sp-out" href={ADMIN_HREF.journal}>
            Tout le journal
          </Link>
        </p>
      </section>
    </main>
  );
}
