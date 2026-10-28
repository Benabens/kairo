/**
 * Une catégorie : ce qu'elle est, ce qui est commun à ses fiches (déduit, jamais affirmé, avec
 * chez combien c'est vérifié), les différences entreprise par entreprise (un tour non officiel
 * reste marqué), et les exercices inventés qui la préparent.
 */
import Link from "next/link";
import { allCompanies, commonGround, exercisesFor } from "@/lib/prep/catalog";
import type { Category, Round } from "@/lib/prep/types";
import { Icon } from "@/components/ui/icons";
import { ExerciseRows } from "./exercise-rows";
import { CommonKinds } from "./levels";

export function CategoryPage({ category }: { category: Category }) {
  const { sheets, kinds } = commonGround(category);
  const members = allCompanies().filter((c) => c.category.key === category.key);
  const exercises = exercisesFor(category.practiceTags);
  return (
    <div className="scroll">
      <div className="page iv-page">
        <nav className="iv-crumbs" aria-label="Fil d'Ariane">
          <Link href="/entrainement">Entraînement</Link>
          <span className="slash" aria-hidden="true">/</span>
          <Link href="/entrainement/preparation">Préparation</Link>
          <span className="slash" aria-hidden="true">/</span>
          <span aria-current="page">{category.name}</span>
        </nav>
        <header className="iv-header">
          <h1 className="prep-h1">{category.name}</h1>
          <p className="iv-sub">{category.definition}</p>
        </header>

        <div className="prep-stack">
          <section className="dcard" aria-labelledby="common-h">
            <div className="dcard-head">
              <Icon name="grid" size={16} className="dcard-ico" />
              <h2 id="common-h">Ce qui est commun</h2>
            </div>
            <CommonKinds sheets={sheets.length} kinds={kinds} />
          </section>

          <section className="dcard" aria-labelledby="each-h">
            <div className="dcard-head">
              <Icon name="table" size={16} className="dcard-ico" />
              <h2 id="each-h">Entreprise par entreprise</h2>
              <span className="dcount">{members.length}</span>
            </div>
            <div className="dlist">
              {members.map((entry) => {
                const sheet = entry.sheet;
                return (
                  <Link key={entry.key} href={`/entrainement/preparation/${entry.key}`} className="ag-row prep-mine prep-cat-row">
                    <span className="t">
                      <b>{entry.name}</b>
                      <span className="hint prep-trail">
                        {sheet ? <RoundTrail rounds={sheet.rounds.filter((r) => !r.final)} /> : "Pas encore de fiche"}
                      </span>
                    </span>
                    <span className="hint prep-when">
                      {sheet?.period ? sheet.period.text : sheet ? "Calendrier non publié" : ""}
                    </span>
                  </Link>
                );
              })}
            </div>
            <p className="prep-foot prep-legend iv-pad-x">
              <span className="prep-unoff">Souligné en pointillé</span> : d&apos;après des retours de candidats, non officiel.
            </p>
          </section>

          <section className="dcard" aria-labelledby="train-h">
            <div className="dcard-head">
              <Icon name="code" size={16} className="dcard-ico" />
              <h2 id="train-h">S&apos;entraîner pour cette catégorie</h2>
              <span className="prep-badge iv-push">Inventés par Kairo</span>
            </div>
            {exercises.length ? (
              <ExerciseRows exercises={exercises} />
            ) : (
              <p className="dempty iv-dempty">Pas encore d&apos;exercice inventé pour cette catégorie.</p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

/** Les tours d'une fiche à la suite ; un tour non officiel est souligné en pointillé et le dit aux lecteurs d'écran. */
function RoundTrail({ rounds }: { rounds: Round[] }) {
  return (
    <>
      {rounds.map((r, i) => (
        <span key={r.slug}>
          {i > 0 ? " → " : null}
          {r.reliability === "official" ? r.title : <span className="prep-unoff">{r.title}<span className="sr-only"> (non officiel)</span></span>}
        </span>
      ))}
    </>
  );
}
