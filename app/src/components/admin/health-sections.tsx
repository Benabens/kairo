import { ago, cellNote, notYet } from "@/lib/admin/admin-core";
import {
  deletionRows,
  SENTRY_ISSUES_URL,
  TASK_STATE,
  taskRow,
  whenLabel,
  type BaseMargin,
  type Deletion,
  type Queue,
  type TaskFactsRow,
} from "@/lib/admin/health";
import { AccountLink } from "./account-link";
import { AdminState } from "./block-state";

const NOT_READ = cellNote("missing");

function Mark({ tone, children }: { tone: "ok" | "warn" | "fail" | "none"; children: React.ReactNode }) {
  return <span className={`health-mark${tone === "none" ? "" : ` is-${tone}`}`}>{children}</span>;
}

/** Les six tâches planifiées : dernier passage, état, prochain créneau. Heures de Zurich. */
export function TasksTable({ tasks, now }: { tasks: TaskFactsRow[]; now: Date }) {
  const rows = tasks.map((t) => taskRow(t, now));
  return (
    <table className="hs-tasks">
      <thead>
        <tr>
          <th scope="col">Tâche</th>
          <th scope="col">État</th>
          <th scope="col">Dernier passage</th>
          <th scope="col">Prochain</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const state = TASK_STATE[r.state];
          return (
            <tr key={r.key} className={r.state === "late" ? "is-late" : undefined}>
              <th scope="row">{r.label}</th>
              <td>
                <Mark tone={state.tone}>{state.label}</Mark>
              </td>
              <td data-label="Dernier">{r.lastIso ? <time dateTime={r.lastIso}>{r.last}</time> : <span className="adm-quiet">{r.last}</span>}</td>
              <td data-label="Prochain">{r.nextIso ? <time dateTime={r.nextIso}>{r.next}</time> : r.next}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** La file de l'IA en quatre chiffres. */
export function QueueFigures({ queue, failed, tone, now }: { queue: Queue | null; failed: number; tone: "ok" | "warn"; now: Date }) {
  return (
    <dl className="adm-nums hs-queue">
      <div className={queue && tone === "warn" && !queue.stuck ? "is-warn" : undefined}>
        <dt>En file</dt>
        <dd className="adm-num">{queue ? queue.waiting : "—"}</dd>
        <dd className="adm-num-sub">
          {!queue ? NOT_READ : queue.oldestAt ? <>le plus ancien {ago(queue.oldestAt, now)}</> : "rien n’attend"}
        </dd>
      </div>
      <div>
        <dt>En cours</dt>
        <dd className="adm-num">{queue ? queue.running : "—"}</dd>
        <dd className="adm-num-sub">{queue ? "travaux qui tournent" : NOT_READ}</dd>
      </div>
      <div className={queue?.stuck ? "is-fail" : undefined}>
        <dt>Bloqués</dt>
        <dd className="adm-num">{queue ? queue.stuck : "—"}</dd>
        <dd className="adm-num-sub">{queue ? "en file ou en cours trop longtemps" : NOT_READ}</dd>
      </div>
      <div className={failed ? "is-warn" : undefined}>
        <dt>Échecs</dt>
        <dd className="adm-num">{failed}</dd>
        <dd className="adm-num-sub">sur 14 jours</dd>
      </div>
    </dl>
  );
}

/**
 * Marge de la base : la part du quota utilisée, chaque mesure face au temps écoulé du cycle (le trait
 * vertical) : une barre qui dépasse le trait consomme plus vite que le cycle n'avance.
 */
export function MarginBlock({ margin, now }: { margin: BaseMargin | null; now: Date }) {
  if (!margin) return <AdminState kind="empty">Aucun relevé du quota pour l’instant. Le résumé du matin en fait un chaque jour.</AdminState>;
  const pace = Math.round(margin.cycleElapsed * 100);
  return (
    <div className="hs-margin">
      <p className="hs-margin-head">
        <span className="adm-num">{margin.used}</span>
        <span className="hs-margin-of"> du quota utilisé</span>
      </p>
      <ul className="hs-meters">
        {margin.rows.map((r) => (
          <li key={r.key}>
            <span className="hs-meter-label">{r.label}</span>
            <span className={`hs-meter is-${r.tone}`} role="img" aria-label={`${r.label} : ${r.used} utilisés, ${pace}\u202f% du cycle écoulé`}>
              <span className="hs-meter-fill" style={{ inlineSize: `${Math.min(100, Math.round(r.ratio * 100))}%` }} />
              <span className="hs-meter-pace" style={{ insetInlineStart: `${pace}%` }} />
            </span>
            <span className="hs-meter-fact">
              {r.used} · <span className="adm-quiet">{r.projected}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="hs-margin-foot">
        <span>
          Mode sobre <Mark tone={margin.sober ? "warn" : "none"}>{margin.sober ? "allumé" : "éteint"}</Mark>
        </span>
        <span className="adm-quiet">
          {`${pace}\u202f%`} du cycle écoulé, fin le {margin.cycleEnds}
          {margin.at ? <> · relevé {whenLabel(margin.at, now)}</> : null}
        </span>
      </p>
    </div>
  );
}

/** Les plantages : le lien vers Sentry. Rien ne vient de la base : la page, son squelette et sa lecture ratée le montrent tel quel. */
export function ErrorsSection() {
  return (
    <section className="adm-am-sect" aria-labelledby="hs-errors">
      <div className="adm-am-head">
        <h2 id="hs-errors">Erreurs</h2>
        <span>app, MCP et contrôle horaire</span>
      </div>
      <p className="hs-note">
        Les plantages et leurs traces sont dans Sentry.{" "}
        <a className="hs-out" href={SENTRY_ISSUES_URL} target="_blank" rel="noopener noreferrer">
          Ouvrir Sentry <span aria-hidden="true">↗</span>
          <span className="sr-only"> (nouvel onglet)</span>
        </a>
      </p>
    </section>
  );
}

const ACTOR: Record<Deletion["actor"], string> = { self: "demandée par la personne", owner: "lancée par toi" };

export function DeletionsList({ list, now }: { list: Deletion[] | null; now: Date }) {
  if (!list) return <AdminState kind="missing">{notYet("Les suppressions", "lues")}</AdminState>;
  if (list.length === 0) return <AdminState kind="empty">Aucune suppression en cours ni arrêtée.</AdminState>;
  return (
    <ul className="adm-rows">
      {deletionRows(list, now).map((d) => (
        <li key={d.accountId}>
          <span className="hs-who">
            <AccountLink id={d.accountId} email={d.email} />
            <span className="hs-sub">{ACTOR[d.actor]}</span>
          </span>
          <span className="adm-rows-fact">
            <time dateTime={d.startedAt}>{ago(d.startedAt, now)}</time> <Mark tone={d.stopped ? "fail" : "none"}>{d.state}</Mark>
          </span>
        </li>
      ))}
    </ul>
  );
}

