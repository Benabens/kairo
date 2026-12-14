import type { CSSProperties, ReactNode } from "react";
import { ACCOUNT_COLUMNS, ACCOUNT_VIEWS } from "@/lib/admin/accounts";
import { FUNNEL_STEPS } from "@/lib/admin/funnel";
import { METRIC_LABELS, SWITCHES, TASKS } from "@/lib/admin/health";
import { MOVEMENT_ROW_LABELS, MOVEMENTS } from "@/lib/admin/money";
import { AdminPageHead } from "./admin-page-head";
import { ErrorsSection } from "./health-sections";

/**
 * Une page de l'administration en cours de lecture (admin v3, finition 1). Le squelette a la forme de la
 * page : ce qui ne dépend pas de la base est déjà là pour de bon (titre, têtes de section, en-têtes de
 * colonnes, libellés fixes), seul ce qui en vient est une barre. Chaque barre est posée dans le même
 * balisage et les mêmes classes que le texte qu'elle remplace : la ligne a donc sa hauteur, et rien ne
 * bouge quand la page arrive. Les barres n'apparaissent qu'après 190 ms (styles/admin-etats.css) : une
 * page plus rapide ne les montre jamais.
 */
export function Bar({ w, className }: { w: string; className?: string }) {
  return <span className={className ? `adm-sk ${className}` : "adm-sk"} style={{ "--sk-w": w } as CSSProperties} aria-hidden="true" />;
}

/** `main` occupé, l'en-tête pour de bon, et la phrase qu'un lecteur d'écran entend pendant la lecture. */
function Shell({ title, sub, className, reading, children }: { title: string; sub?: ReactNode; className: string; reading: string; children: ReactNode }) {
  return (
    <main className={`adm ${className}`} aria-busy="true" data-skeleton="">
      <AdminPageHead title={title} sub={sub} />
      <p className="sr-only" role="status">
        {reading}
      </p>
      {children}
    </main>
  );
}

/** La phrase de tête : sa place, sur une ou deux lignes (deux au téléphone, où elle passe toujours à la ligne). */
function Lead({ w = "62%" }: { w?: string }) {
  return (
    <p className="adm-reading adm-sk-lead" aria-hidden="true">
      <Bar w={w} />
    </p>
  );
}

function Sect({ id, title, hint, children }: { id: string; title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <section className="adm-am-sect" aria-labelledby={id}>
      <div className="adm-am-head">
        <h2 id={id}>{title}</h2>
        {hint ? <span>{hint}</span> : null}
      </div>
      {children}
    </section>
  );
}

/** Des chiffres : le libellé s'il est fixe, sinon une barre ; la valeur et sa sous-ligne en barres. */
function Nums({ labels, className, meterAt }: { labels: readonly (string | null)[]; className?: string; meterAt?: number }) {
  return (
    <dl className={className ? `adm-nums ${className}` : "adm-nums"} aria-hidden="true">
      {labels.map((label, i) => (
        <div key={i}>
          <dt>{label ?? <Bar w="9ch" />}</dt>
          <dd className="adm-num">
            <Bar w="5ch" />
          </dd>
          {meterAt === i ? <dd className="adm-meter" /> : null}
          <dd className="adm-num-sub">
            <Bar w="70%" />
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Un pli fermé (« Voir les valeurs… ») : son vrai titre, à sa place, pas encore ouvrable. */
function Fold({ className, children }: { className: string; children: ReactNode }) {
  return (
    <details className={className} aria-hidden="true">
      <summary tabIndex={-1}>{children}</summary>
    </details>
  );
}

const ROW_W = ["46%", "58%", "38%", "52%", "44%", "62%", "40%", "50%"];
/** Dans un tableau, des largeurs fixes : une largeur en pourcentage ne pèse rien dans le partage des colonnes,
    et les têtes de colonnes glisseraient à l'arrivée des vraies lignes. */
const CELL_W = ["18ch", "22ch", "14ch", "20ch", "16ch", "24ch", "15ch", "19ch"];

/** Un tableau dense : ses vrais en-têtes, puis des lignes de barres (la première colonne peut être fixe). */
function Table({
  className,
  head,
  rows,
  first,
  foot,
}: {
  className: string;
  head: readonly { label: string; num?: boolean; link?: string }[];
  rows: number;
  first?: readonly string[];
  foot?: string;
}) {
  const n = first ? first.length : rows;
  const cells = (i: number, lead: ReactNode) => (
    <>
      <th scope="row">{lead}</th>
      {head.slice(1).map((h, j) => (
        <td key={j} className={h.num ? "num" : undefined}>
          {h.link ? (
            i < 0 ? null : <Bar w={h.link} />
          ) : h.label ? (
            <Bar w={h.num ? "5ch" : CELL_W[(Math.max(i, 0) + j) % CELL_W.length]} />
          ) : null}
        </td>
      ))}
    </>
  );
  return (
    <div className="stats-scroll" aria-hidden="true">
      <table className={`stats adm-table ${className}`}>
        <thead>
          <tr>
            {head.map((h, j) => (
              <th key={j} scope="col" className={h.num ? "num" : undefined}>
                {h.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: n }, (_, i) => (
            <tr key={i}>{cells(i, first ? first[i] : <Bar w={CELL_W[i % CELL_W.length]} />)}</tr>
          ))}
        </tbody>
        {foot ? (
          <tfoot>
            <tr>{cells(-1, foot)}</tr>
          </tfoot>
        ) : null}
      </table>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Les sept pages
// ---------------------------------------------------------------------------------------------

/** Vue d'ensemble : la phrase-relevé, la file à vider, les quatre chiffres. */
export function OverviewSkeleton() {
  return (
    <Shell title="Vue d’ensemble" sub={<Bar w="24ch" />} className="adm-morning" reading="Lecture de la vue d’ensemble…">
      <Lead w="88%" />
      <Sect id="adm-treat-h" title="À traiter">
        <ul className="adm-treat" aria-hidden="true">
          {["54%", "42%"].map((w) => (
            <li key={w} className="adm-treat-row">
              <span className="adm-treat-topic">
                <Bar w="7ch" />
              </span>
              <div className="adm-treat-text">
                <p className="adm-treat-title">
                  <Bar w={w} />
                </p>
                <p className="adm-treat-detail">
                  <Bar w="70%" />
                </p>
              </div>
              <div className="adm-treat-do">
                <span className="btn btn-ghost btn-sm adm-sk-btn">
                  <Bar w="6ch" />
                </span>
              </div>
            </li>
          ))}
        </ul>
        <p className="adm-support">
          <span className="adm-support-k">Support</span>
          <span>Les messages du formulaire « Un souci, une idée ? » arrivent dans ta boîte Gmail.</span>
          <span className="adm-sk-link">Ouvrir Support</span>
        </p>
      </Sect>
      <Sect id="adm-figures-h" title="Les chiffres" hint="variation sur 30 jours">
        <Nums labels={[null, null, null, null]} />
      </Sect>
    </Shell>
  );
}

/** Comptes : les totaux, les vues et la recherche, puis le registre sous ses vraies colonnes. */
export function AccountsSkeleton() {
  return (
    <Shell title="Comptes" className="adm-comptes" reading="Lecture des comptes…">
      <div className="acc">
        <div className="acc-main">
          <p className="acc-totals" aria-hidden="true">
            <Bar w="38ch" />
          </p>
          <div className="acc-bar" aria-hidden="true">
            <div className="acc-views">
              {ACCOUNT_VIEWS.map((v) => (
                <span key={v.key} className="acc-view">
                  {v.label}
                  <span className="acc-view-n">
                    <Bar w="1.6ch" />
                  </span>
                </span>
              ))}
            </div>
            <span className="acc-search">
              <input type="search" className="field-in" placeholder="Chercher une adresse" disabled tabIndex={-1} />
            </span>
          </div>
          <div className="acc-sortbar" aria-hidden="true">
            {ACCOUNT_COLUMNS.map((c) => (
              <span key={c.key} className="acc-sortbtn">
                {c.label}
              </span>
            ))}
          </div>
          <table className="acc-table" aria-hidden="true">
            <thead>
              <tr>
                {ACCOUNT_COLUMNS.map((c) => (
                  <th key={c.key} scope="col" className={`acc-col-${c.key}${c.num ? " num" : ""}`}>
                    <span className="acc-sort">{c.label}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ROW_W.map((w, i) => (
                <tr key={i} className="acc-row">
                  <th scope="row" className="acc-col-adresse">
                    <span className="acc-link">
                      <Bar w={w} />
                    </span>
                  </th>
                  <td className="acc-col-abonnement">
                    <Bar w="8ch" />
                  </td>
                  <td className="acc-col-activite">
                    <Bar w="9ch" />
                  </td>
                  <td className="acc-col-ia num">
                    <Bar w="4ch" />
                  </td>
                  <td className="acc-col-revenu num">
                    <Bar w="4ch" />
                  </td>
                  <td className="acc-col-signal">{i % 3 === 0 ? <Bar w="10ch" /> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Shell>
  );
}

/** Argent : cinq chiffres, la courbe, ce qui a changé et ce qui est à surveiller, les sources, le parcours. */
export function MoneySkeleton() {
  return (
    <Shell title="Argent" sub="Depuis la base, tenue à jour par Stripe à chaque paiement." className="adm-sk-page" reading="Lecture de l’argent…">
      <Sect id="adm-money-figures" title="Les chiffres" hint="ce mois-ci, variation sur 30 jours">
        <Nums className="adm-nums-5" labels={[null, null, null, null, null]} />
      </Sect>
      <Sect id="adm-money-curve" title="Revenu mensuel" hint="90 derniers jours">
        <div className="adm-chart" aria-hidden="true">
          <div className="adm-sk-chart">
            <Bar w="100%" />
          </div>
          <Fold className="adm-chart-table">Voir les valeurs jour par jour</Fold>
        </div>
      </Sect>
      <div className="adm-money-split">
        <Sect id="adm-money-moves" title="Ce qui a changé" hint="30 derniers jours">
          <Table
            className="adm-moves"
            head={[{ label: "Mouvement" }, { label: "Comptes", num: true }, { label: "Revenu mensuel", num: true }, { label: "", link: "12ch" }]}
            rows={0}
            first={MOVEMENTS.map((k) => MOVEMENT_ROW_LABELS[k])}
            foot="Au total"
          />
        </Sect>
        <Sect id="adm-money-watch" title="À surveiller">
          {["Paiements refusés", "Renouvellements annuels sous 30 jours", "Offerts"].map((t) => (
            <div key={t} className="adm-named">
              <h3>{t}</h3>
              <p className="adm-state" aria-hidden="true">
                <Bar w="48%" />
              </p>
            </div>
          ))}
        </Sect>
      </div>
      <Sect id="adm-money-sources" title="D’où viennent les abonnés" hint="première visite avant l’inscription">
        <Table className="adm-mini" head={[{ label: "Venus par" }, { label: "Abonnés", num: true }, { label: "Revenu mensuel", num: true }]} rows={3} />
      </Sect>
      <Sect id="adm-money-funnel" title="Parcours des inscrits" hint="12 dernières semaines, part des inscrits">
        <ol className="adm-funnel" aria-hidden="true">
          {FUNNEL_STEPS.map((s) => (
            <li key={s.key}>
              <span className="adm-funnel-step">{s.label}</span>
              <span className="adm-funnel-bar" />
              <span className="adm-funnel-n">
                <Bar w="3ch" />
              </span>
              <span className="adm-funnel-share" />
            </li>
          ))}
        </ol>
        <p className="adm-quiet adm-money-note" aria-hidden="true">
          <Bar w="38ch" /> Les parts se lisent sur les inscrits ; une semaine récente n’a pas fini son parcours.
        </p>
        <Fold className="adm-chart-table">Semaine par semaine</Fold>
      </Sect>
      <section className="adm-am-sect">
        <Fold className="adm-fold">Détail des paiements</Fold>
      </section>
    </Shell>
  );
}

/** IA : trois chiffres, l'usage et les plus coûteux, le plafond et les échecs, puis les travaux à reprendre. */
export function AiSkeleton() {
  return (
    <Shell title="IA" sub="Montants en euros ; le coût réel, en dollars, au survol." className="adm-sk-page" reading="Lecture de l’IA…">
      <Sect id="adm-ai-figures" title="Les chiffres" hint="depuis le 1er, tous comptes">
        <Nums className="adm-nums-3" labels={["IA ce mois-ci", "Échecs du mois", "Au plafond"]} meterAt={0} />
      </Sect>
      <div className="adm-money-split">
        <Sect id="adm-ai-usage" title="Par usage" hint="depuis le 1er du mois">
          <Table
            className=""
            head={[{ label: "Usage" }, { label: "Appels", num: true }, { label: "Coût", num: true }, { label: "Par appel", num: true }]}
            rows={4}
          />
        </Sect>
        <Sect id="adm-ai-costly" title="Les plus coûteux" hint="coût d’IA face au revenu du compte">
          <Table
            className="adm-costly"
            head={[{ label: "Compte" }, { label: "Coût d’IA", num: true }, { label: "Revenu", num: true }, { label: "Marge", num: true }]}
            rows={4}
          />
        </Sect>
      </div>
      <div className="adm-money-split">
        <Sect id="adm-ai-cap" title="Au plafond" hint="plafond de chaque compte, ce mois-ci">
          <p className="adm-state" aria-hidden="true">
            <Bar w="46%" />
          </p>
        </Sect>
        <Sect
          id="adm-ai-failed"
          title="Échecs"
          hint={
            <>
              <Bar w="9ch" />, par cause
            </>
          }
        >
          <p className="adm-state" aria-hidden="true">
            <Bar w="34%" />
          </p>
        </Sect>
      </div>
      <section className="adm-sect" aria-labelledby="adm-jobs">
        <div className="adm-sect-head">
          <h2 id="adm-jobs">Travaux à reprendre</h2>
          <p>En échec depuis 14 jours ou bloqués, tous comptes.</p>
        </div>
        <p className="adm-state" aria-hidden="true">
          <Bar w="52%" />
        </p>
      </section>
    </Shell>
  );
}

/** Santé : le sommaire, la phrase d'état, les six tâches sous leurs noms, les interrupteurs, la file, la marge, Sentry. */
export function HealthSkeleton({ anchors }: { anchors: readonly { label: string }[] }) {
  return (
    <Shell title="Santé" sub="Heures de Zurich." className="hs" reading="Lecture de l’état du service…">
      <div className="adm-chips" aria-hidden="true">
        {anchors.map((a) => (
          <span key={a.label} className="adm-chip">
            {a.label}
          </span>
        ))}
      </div>
      <Lead w="56%" />
      <Sect id="hs-tasks" title="Tâches du jour" hint="relevées par la base et le contrôle horaire">
        <table className="hs-tasks" aria-hidden="true">
          <thead>
            <tr>
              <th scope="col">Tâche</th>
              <th scope="col">État</th>
              <th scope="col">Dernier passage</th>
              <th scope="col">Prochain</th>
            </tr>
          </thead>
          <tbody>
            {TASKS.map((t) => (
              <tr key={t.key}>
                <th scope="row">{t.label}</th>
                <td>
                  <span className="health-mark">
                    <Bar w="8ch" />
                  </span>
                </td>
                <td data-label="Dernier">
                  <Bar w="12ch" />
                </td>
                <td data-label="Prochain">
                  <Bar w="10ch" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Sect>
      <Sect id="hs-switches" title="Interrupteurs" hint="effet en une minute au plus">
        <ul className="adm-rows hs-switches" aria-hidden="true">
          {SWITCHES.map((s) => (
            <li key={s.name}>
              <span className="hs-switch-name">{s.label}</span>
              <span className="adm-rows-fact">
                <span className="health-mark">
                  <Bar w="6ch" />
                </span>
              </span>
              <span className="btn btn-ghost btn-sm adm-sk-btn">
                <Bar w="7ch" />
              </span>
            </li>
          ))}
        </ul>
      </Sect>
      <Sect id="hs-queue" title="Travaux en attente" hint="IA, tous comptes">
        <Nums className="hs-queue" labels={["En file", "En cours", "Bloqués", "Échecs"]} />
        <p className="hs-note">
          Les travaux en échec ou bloqués se rejouent dans IA. <span className="hs-out hs-more adm-sk-link">Voir les travaux à reprendre</span>
        </p>
      </Sect>
      <Sect id="hs-margin" title="Marge de la base" hint="quota mensuel de Supabase">
        <div className="hs-margin" aria-hidden="true">
          <p className="hs-margin-head">
            <span className="adm-num">
              <Bar w="4ch" />
            </span>
            <span className="hs-margin-of"> du quota utilisé</span>
          </p>
          <ul className="hs-meters">
            {Object.values(METRIC_LABELS).map((label) => (
              <li key={label}>
                <span className="hs-meter-label">{label}</span>
                <span className="hs-meter" />
                <span className="hs-meter-fact">
                  <Bar w="16ch" />
                </span>
              </li>
            ))}
          </ul>
          <p className="hs-margin-foot">
            <span>
              Mode sobre{" "}
              <span className="health-mark">
                <Bar w="5ch" />
              </span>
            </span>
            <span className="adm-quiet">
              <Bar w="34ch" />
            </span>
          </p>
        </div>
      </Sect>
      <ErrorsSection />
    </Shell>
  );
}

/** Support : la phrase d'état, les messages (texte fixe), la recherche, les deux listes, les gestes récents. */
export function SupportSkeleton({ subject, rate }: { subject: string; rate: string }) {
  return (
    <Shell title="Support" sub="Heures de Zurich." className="hs adm-page-col" reading="Lecture du support…">
      <Lead w="64%" />
      <Sect id="sp-messages" title="Messages" hint={`le formulaire « ${subject} »`}>
        <p className="hs-note">Ils arrivent dans ta boîte Gmail. Kairo n’en garde aucune copie : il ne sait pas combien attendent.</p>
        <p className="hs-note">
          <span className="hs-out sp-out adm-sk-link">
            Ouvrir les messages dans Gmail <span aria-hidden="true">↗</span>
          </span>
        </p>
        <p className="hs-note sp-quiet">{rate}</p>
      </Sect>
      <Sect id="sp-find" title="Trouver un compte" hint="puis lui écrire, voir ses messages, ouvrir sa fiche">
        <div className="sp-find" aria-hidden="true">
          <input type="search" className="field-in sp-find-in" placeholder="lea@exemple.org, ou Léa" disabled tabIndex={-1} />
          <p className="hs-note sp-find-status">Par adresse ou par nom. La fiche du compte porte tous les gestes.</p>
        </div>
      </Sect>
      <div className="adm-money-split">
        <Sect id="sp-deletions" title="Suppressions de compte" hint="en cours ou arrêtées">
          <p className="adm-state" aria-hidden="true">
            <Bar w="58%" />
          </p>
        </Sect>
        <Sect id="sp-blocked" title="Comptes suspendus" hint="et leur raison">
          <p className="adm-state" aria-hidden="true">
            <Bar w="44%" />
          </p>
        </Sect>
      </div>
      <Sect id="sp-gestures" title="Gestes récents" hint="mois offerts, suspensions, vues lecture seule, suppressions">
        <ul className="adm-rows sp-gestures" aria-hidden="true">
          {CELL_W.slice(0, 4).map((w, i) => (
            <li key={i}>
              <span className="hs-who">
                <Bar w={w} />
                <span className="hs-sub">
                  <Bar w="21ch" />
                </span>
              </span>
              <span className="adm-rows-fact">
                <Bar w="13ch" />
              </span>
            </li>
          ))}
        </ul>
        <p className="hs-note">
          <span className="hs-out sp-out adm-sk-link">Tout le journal</span>
        </p>
      </Sect>
    </Shell>
  );
}

/** Journal : la phrase de tête, les familles de gestes, puis un jour de lignes (heure, geste, compte). */
export function JournalSkeleton({ views }: { views: readonly string[] }) {
  return (
    <Shell title="Journal" sub="Heures de Zurich." className="adm-page-col" reading="Lecture du journal…">
      <Lead w="48%" />
      <div className="acc-views jr-views" aria-hidden="true">
        {views.map((label) => (
          <span key={label} className="acc-view">
            {label}{" "}
            <span className="acc-view-n">
              <Bar w="1.6ch" />
            </span>
          </span>
        ))}
      </div>
      <section className="adm-am-sect jr-day" aria-hidden="true">
        <div className="adm-am-head">
          <h2>
            <Bar w="9ch" />
          </h2>
          <span>
            <Bar w="6ch" />
          </span>
        </div>
        <ol className="jr-lines">
          {ROW_W.slice(0, 6).map((w, i) => (
            <li key={i}>
              <time>
                <Bar w="4ch" />
              </time>
              <span className="jr-what">
                <Bar w={w} />
              </span>
              <span className="jr-who">
                <Bar w="14ch" />
              </span>
            </li>
          ))}
        </ol>
      </section>
    </Shell>
  );
}
