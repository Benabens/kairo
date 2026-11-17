"use client";

/**
 * La préparation d'une entreprise : ce qu'on sait de son recrutement, tour par tour (catalogue
 * public, sourcé), puis ce qui est à moi (privé) : mes entretiens chez eux, le tour que j'ai
 * passé, mon plan. Une entreprise sans fiche propre montre ce que dit sa catégorie. Mes exercices
 * qui ne sont pas encore rangés dans un tour (entretien non relié, ou pas de fiche) restent visibles.
 */
import Link from "next/link";
import { useMemo, useState } from "react";
import { localToday } from "@/lib/company-process";
import { formatDateFull, formatDateShort } from "@/lib/format";
import { companyHue, companyInitials } from "@/lib/logo";
import { KIND_LABELS, OUTCOME_LABELS, isKind, isOutcome } from "@/lib/interviews/model";
import { commonGround, exercisesFor, resolveCompany, roundKey, type CompanyEntry } from "@/lib/prep/catalog";
import type { CompanyPrep } from "@/lib/prep/actions";
import type { MyCompanyWork } from "@/lib/prep/db";
import { reminderFor, roundStanding } from "@/lib/prep/logic";
import { useAppState } from "@/lib/store";
import { Icon } from "@/components/ui/icons";
import { CommonKinds, LevelBadge, SourceLinks } from "./levels";
import { MyEntries } from "./my-entries";
import { MyExercises } from "./my-exercises";
import { PlanCard } from "./plan-card";
import { RoundCard } from "./round-card";
import { ExerciseRows } from "./exercise-rows";

const day = (iso: string) => formatDateShort(`${iso.slice(0, 10)}T12:00:00Z`);
const commonOf = (category: CompanyEntry["category"]) => {
  const { sheets, kinds } = commonGround(category);
  return { sheets: sheets.length, kinds };
};

export function CompanyPrepView({ entry, prep }: { entry: CompanyEntry; prep: CompanyPrep }) {
  const state = useAppState();
  const [work, setWork] = useState<MyCompanyWork>(prep.work);
  const { sheet, category } = entry;
  const today = localToday();

  // Le rappel proposé : l'ouverture officielle, sinon celle de mon offre chez eux, sinon mon test.
  const reminder = useMemo(() => {
    const openings = Object.values(state.applications).flatMap((a) => {
      const opp = state.opportunities[a.opportunityId];
      return opp && opp.postedAt && resolveCompany(opp.company)?.key === entry.key ? [opp.postedAt.slice(0, 10)] : [];
    });
    const tests = work.interviews.filter((i) => i.kind === "online_test").map((i) => i.heldOn);
    return reminderFor({ opensOn: sheet?.opensOn, openings, tests }, today);
  }, [state.applications, state.opportunities, entry.key, sheet, work.interviews, today]);

  // Mes exercices à savoir réexpliquer : ceux de mes tests en ligne chez eux.
  const explainIds = useMemo(() => {
    const tests = new Set(work.interviews.filter((i) => i.kind === "online_test").map((i) => i.id));
    return work.exercises.filter((e) => tests.has(e.interviewId)).map((e) => e.id);
  }, [work]);

  // Mes exercices hors d'un tour passé de la fiche : ils ne seraient montrés nulle part ailleurs.
  const unplaced = useMemo(() => {
    const placed = new Set((sheet?.rounds ?? []).filter((r) => !r.final).map((r) => roundKey(entry.key, r)));
    const loose = new Set(work.interviews.filter((i) => !i.prepRoundKey || !placed.has(i.prepRoundKey)).map((i) => i.id));
    return work.exercises.filter((e) => loose.has(e.interviewId));
  }, [sheet, entry.key, work]);

  const checkedOn = sheet
    ? [...sheet.rounds.flatMap((r) => [...r.sources, ...r.facts.flatMap((f) => f.sources)]), ...sheet.facts.flatMap((f) => f.sources), ...(sheet.period?.sources ?? [])]
        .map((s) => s.checkedOn)
        .sort()
        .at(-1)
    : null;

  return (
    <div className="scroll">
      <div className="page iv-page">
        <nav className="iv-crumbs" aria-label="Fil d'Ariane">
          <Link href="/entrainement">Entraînement</Link>
          <span className="slash" aria-hidden="true">/</span>
          <Link href="/entrainement/preparation">Préparation</Link>
          <span className="slash" aria-hidden="true">/</span>
          <span aria-current="page">{entry.name}</span>
        </nav>
        <header className="iv-header">
          <div className="iv-title">
            <span className="tile tile-38" style={{ ["--th" as string]: companyHue(entry.name) }} aria-hidden="true">
              {companyInitials(entry.name)}
            </span>
            <h1>{entry.name}</h1>
          </div>
          <p className="iv-sub">
            <Link className="prep-cat-link" href={`/entrainement/preparation/categorie/${category.key}`}>{category.name}</Link>
            {sheet ? <> · {sheet.summary}</> : null}
          </p>
        </header>

        <div className="iv-detail prep-detail">
          <div className="iv-main">
            {sheet?.period ? (
              <section className="dcard" aria-labelledby="period-h">
                <div className="dcard-head">
                  <Icon name="clock" size={16} className="dcard-ico" />
                  <h2 id="period-h">Calendrier</h2>
                  <span className="iv-push"><LevelBadge standing={{ level: sheet.period.reliability }} /></span>
                </div>
                <div className="iv-pad prep-fact-line">
                  <span>{sheet.period.text}</span>
                  <SourceLinks sources={sheet.period.sources} />
                </div>
              </section>
            ) : null}

            {sheet ? (
              <section aria-labelledby="rounds-h">
                <h2 id="rounds-h" className="prep-h2">Le processus, tour par tour</h2>
                <ol className="prep-rounds">
                  {sheet.rounds.map((round, i) => (
                    <RoundCard
                      key={round.slug}
                      companyKey={entry.key}
                      round={round}
                      index={i}
                      standing={roundStanding(round, entry.key, work.interviews)}
                      work={work}
                      explainIds={explainIds}
                      variants={prep.variants}
                      onWorkChange={setWork}
                    />
                  ))}
                </ol>
                {checkedOn ? <p className="prep-foot">Sources lues le {formatDateFull(`${checkedOn}T12:00:00Z`)}.</p> : null}
              </section>
            ) : (
              <section className="dcard" aria-labelledby="inherit-h">
                <div className="dcard-head">
                  <Icon name="grid" size={16} className="dcard-ico" />
                  <h2 id="inherit-h">Pas encore de fiche pour {entry.name}</h2>
                </div>
                <div className="iv-pad">
                  <p className="iv-prose">
                    Rien de vérifié pour l&apos;instant sur son recrutement. Voici ce que dit sa catégorie, {category.name.toLowerCase()} :{" "}
                    {category.definition}
                  </p>
                  <p className="iv-prose">
                    <Link className="tlink-btn" href={`/entrainement/preparation/categorie/${category.key}`}>Voir ce qu&apos;on sait de la catégorie</Link>
                  </p>
                </div>
                <p className="prep-h3 iv-pad-x">Ce qui est commun aux fiches de la catégorie</p>
                <CommonKinds {...commonOf(category)} />
                {category.practiceTags.length ? (
                  <>
                    <p className="prep-h3 iv-pad-x">Pour t&apos;y préparer <span className="prep-badge">Inventés par Kairo</span></p>
                    <ExerciseRows exercises={exercisesFor(category.practiceTags)} from={entry.key} />
                  </>
                ) : null}
              </section>
            )}

            <MyEntries entries={prep.entries} companyName={entry.name} roundTitles={new Map((sheet?.rounds ?? []).map((r) => [r.slug, r.title]))} />

            {unplaced.length ? (
              <section className="dcard" aria-labelledby="loose-h">
                <div className="dcard-head">
                  <Icon name="code" size={16} className="dcard-ico" />
                  <h2 id="loose-h">Tes exercices chez {entry.name}</h2>
                  <span className="dcount">{unplaced.length}</span>
                </div>
                <div className="iv-pad prep-practice prep-practice-card">
                  {sheet ? <p className="prep-empty">Relie ton entretien à son tour pour les ranger dans le processus.</p> : null}
                  <MyExercises exercises={unplaced} variants={prep.variants} />
                </div>
              </section>
            ) : null}
          </div>

          <aside className="iv-side prep-side" aria-label="Ma préparation">
            <PlanCard
              companyKey={entry.key}
              companyName={entry.name}
              initial={prep.plan}
              suggestions={sheet?.planSuggestions.length ? sheet.planSuggestions : category.planSuggestions}
              reminder={reminder}
              available={prep.available}
            />

            <section className="dcard" aria-labelledby="mine-h">
              <div className="dcard-head">
                <Icon name="interview" size={16} className="dcard-ico" />
                <h2 id="mine-h">Mes exemples</h2>
                <span className="dcount">{work.interviews.length}</span>
              </div>
              {work.interviews.length === 0 ? (
                <p className="dempty iv-dempty">
                  Aucun entretien noté chez {entry.name}. Quand tu en passes un, ajoute-le dans Mes entretiens : il apparaîtra ici.
                </p>
              ) : (
                <div className="dlist">
                  {[...work.interviews].sort((a, b) => b.heldOn.localeCompare(a.heldOn)).map((i) => (
                    <Link key={i.id} href={`/entretiens/${i.id}`} className="ag-row prep-mine">
                      <span className="t">
                        <b>{isKind(i.kind) ? KIND_LABELS[i.kind] : "Entretien"}</b>
                        <span className="hint">{[i.title, i.role].filter(Boolean).join(" · ") || "—"}</span>
                      </span>
                      <span className="hint">
                        {day(i.heldOn)}
                        {isOutcome(i.outcome) ? ` · ${OUTCOME_LABELS[i.outcome]}` : ""}
                        {` · ${work.exercises.filter((e) => e.interviewId === i.id).length} exercice(s)`}
                      </span>
                      {i.takeaways ? <span className="prep-takeaway">« {i.takeaways} »</span> : null}
                    </Link>
                  ))}
                </div>
              )}
            </section>

            {sheet?.facts.length ? (
              <section className="dcard" aria-labelledby="know-h">
                <div className="dcard-head">
                  <Icon name="flag" size={16} className="dcard-ico" />
                  <h2 id="know-h">Bon à savoir</h2>
                </div>
                <ul className="prep-facts iv-pad">
                  {sheet.facts.map((f) => (
                    <li key={f.text}>
                      <span>
                        {f.text}
                        {f.reliability === "candidates" ? <span className="lv lv-candidates lv-inline">non officiel</span> : null}
                      </span>
                      <SourceLinks sources={f.sources} />
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {sheet?.resources.length ? (
              <section className="dcard" aria-labelledby="res-h">
                <div className="dcard-head">
                  <Icon name="link" size={16} className="dcard-ico" />
                  <h2 id="res-h">Ressources officielles</h2>
                </div>
                <div className="dlist">
                  {sheet.resources.map((r) => (
                    <div key={r.url} className="iv-res">
                      <Icon name="link" size={15} className="ico" />
                      <span className="iv-min0">
                        <a href={r.url} target="_blank" rel="noopener noreferrer">{r.title}<span className="sr-only"> (nouvel onglet)</span></a>
                        <small>{r.note ? `${r.note} · ` : ""}lue le {formatDateShort(`${r.checkedOn}T12:00:00Z`)}</small>
                      </span>
                      <span />
                    </div>
                  ))}
                </div>
              </section>
            ) : null}
          </aside>
        </div>
      </div>
    </div>
  );
}

