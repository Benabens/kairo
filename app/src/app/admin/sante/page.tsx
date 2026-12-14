import Link from "next/link";
import { notYet, unreadLine, unreadOf } from "@/lib/admin/admin-core";
import { baseMargin, healthReading, queueTone } from "@/lib/admin/health";
import { ADMIN_HREF, anchorId, navEntry } from "@/lib/admin/nav";
import { adminSupabase, loadHealth } from "@/lib/admin/server";
import { AdminPageHead } from "@/components/admin/admin-page-head";
import { AdminState } from "@/components/admin/block-state";
import { SwitchList } from "@/components/admin/health-actions";
import { ErrorsSection, MarginBlock, QueueFigures, TasksTable } from "@/components/admin/health-sections";
import "@/styles/admin-sante.css";

export const dynamic = "force-dynamic";

const ANCHORS = navEntry("sante").anchors;

/**
 * Santé (admin v3) : les tâches planifiées (relevées par la sentinelle et la base, jamais chez Railway),
 * les interrupteurs juste dessous, l'état de la file de l'IA en une ligne (les échecs se rejouent dans
 * IA, et là seulement), la marge de la base, puis le lien vers Sentry. Les suppressions de compte et les
 * comptes suspendus sont dans Support. Un appel (`admin_health`). Illisible : la page le dit en tête et
 * garde le lien vers Sentry, jamais une table de tâches « non vérifiées » à la place d'une erreur.
 */
export default async function AdminHealthPage() {
  const sb = await adminSupabase();
  const now = new Date();
  const read = await loadHealth(sb);

  if (read.kind !== "read") {
    return (
      <main className="adm hs">
        <AdminPageHead title="Santé" sub="Heures de Zurich." />
        <AdminState kind={unreadOf(read)} lead>
          {unreadLine(unreadOf(read), "L’état du service", "lu")}
        </AdminState>
        <ErrorsSection />
      </main>
    );
  }

  const health = read.value;
  const reading = healthReading(health, now);
  const tone = health.queue ? queueTone(health.queue, now) : "ok";

  return (
    <main className="adm hs">
      <AdminPageHead title="Santé" sub="Heures de Zurich." />

      {/* Le sommaire, là où la barre ne le montre pas (rail, téléphone) : les trois mêmes ancres. */}
      <nav className="adm-chips" aria-label="Dans cette page">
        {ANCHORS.map((a) => (
          <a key={a.href} className="adm-chip" href={`#${anchorId(a)}`}>
            {a.label}
          </a>
        ))}
      </nav>

      <p className={`adm-reading hs-reading is-${reading.tone}`} role="status">
        {reading.text}
      </p>

      <section className="adm-am-sect" aria-labelledby="hs-tasks">
        <div className="adm-am-head">
          <h2 id="hs-tasks" className="adm-anchor">
            Tâches du jour
          </h2>
          <span>relevées par la base et le contrôle horaire</span>
        </div>
        <TasksTable tasks={health.tasks} now={now} />
        {health.sentinelCut ? (
          <p className="adm-quiet hs-note">
            Le contrôle horaire a vu plus de retards que sa phrase n’en nomme : chaque tâche est jugée sur son dernier passage
            mesuré, celles qu’il ne mesure pas restent « Non vérifiée ».
          </p>
        ) : null}
      </section>

      <section className="adm-am-sect" aria-labelledby="hs-switches">
        <div className="adm-am-head">
          <h2 id="hs-switches" className="adm-anchor">
            Interrupteurs
          </h2>
          <span>effet en une minute au plus</span>
        </div>
        {health.switches ? (
          <SwitchList switches={health.switches} now={now.toISOString()} writable={health.complete} />
        ) : (
          <AdminState kind="missing">{notYet("Les interrupteurs", "lus")}</AdminState>
        )}
      </section>

      <section className="adm-am-sect" aria-labelledby="hs-queue">
        <div className="adm-am-head">
          <h2 id="hs-queue">Travaux en attente</h2>
          <span>IA, tous comptes</span>
        </div>
        <QueueFigures queue={health.queue} failed={health.failed.total} tone={tone} now={now} />
        <p className="hs-note">
          Les travaux en échec ou bloqués se rejouent dans IA.{" "}
          <Link className="hs-out hs-more" href={`${ADMIN_HREF.ia}#adm-jobs`}>
            Voir les travaux à reprendre
          </Link>
        </p>
      </section>

      <section className="adm-am-sect" aria-labelledby="hs-margin">
        <div className="adm-am-head">
          <h2 id="hs-margin" className="adm-anchor">
            Marge de la base
          </h2>
          <span>quota mensuel de Supabase</span>
        </div>
        <MarginBlock margin={baseMargin(health.quota, now)} now={now} />
      </section>

      <ErrorsSection />
    </main>
  );
}
