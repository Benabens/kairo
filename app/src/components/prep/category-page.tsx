/**
 * Une catégorie : ce qu'elle est, ce qui est commun à ses fiches (déduit, jamais affirmé), les
 * différences entreprise par entreprise, et les exercices inventés qui la préparent.
 */
import Link from "next/link";
import { KIND_LABELS } from "@/lib/interviews/model";
import { allCompanies, commonGround, exercisesFor } from "@/lib/prep/catalog";
import type { Category } from "@/lib/prep/types";
import { Icon } from "@/components/ui/icons";
import { ExerciseRows } from "./exercise-rows";

export function CategoryPage({ category }: { category: Category }) {
  const { sheets, kinds } = commonGround(category);
  const members = allCompanies().filter((c) => c.category.key === category.key);
  const exercises = exercisesFor(category.practiceTags);
  return (
    <div className="scroll">
      <div className="page iv-page">
        <nav className="iv-crumbs" aria-label="Fil d'Ariane">
          <Link href="/entretiens">Entretiens</Link>
          <span className="slash" aria-hidden="true">/</span>
          <Link href="/entretiens/preparation">Préparation</Link>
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
            <p className="iv-pad iv-prose">
              {sheets.length < 2
                ? "Une seule fiche pour l'instant : rien de commun à montrer encore."
                : kinds.length
                  ? `Toutes les fiches de la catégorie ont : ${kinds.map((k) => KIND_LABELS[k].toLowerCase()).join(", ")}.`
                  : "Aucun type de tour ne se retrouve dans toutes les fiches."}
            </p>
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
                  <Link key={entry.key} href={`/entretiens/preparation/${entry.key}`} className="ag-row prep-mine">
                    <span className="t">
                      <b>{entry.name}</b>
                      <span className="hint">
                        {sheet
                          ? sheet.rounds.filter((r) => !r.final).map((r) => r.title).join(" → ")
                          : "Pas encore de fiche"}
                      </span>
                    </span>
                    <span className="hint">
                      {sheet?.period ? sheet.period.text : sheet ? "Calendrier non publié" : ""}
                    </span>
                  </Link>
                );
              })}
            </div>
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
