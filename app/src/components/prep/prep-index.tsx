/**
 * Préparation — l'index : mes entreprises (celles de mes entretiens), puis le catalogue public,
 * catégorie par catégorie. Une entreprise sans fiche propre renvoie à sa catégorie.
 */
import Link from "next/link";
import { companyHue, companyInitials } from "@/lib/logo";
import { allCompanies, CATALOG, type CompanyEntry } from "@/lib/prep/catalog";
import { Icon } from "@/components/ui/icons";
import { PrepTabs } from "./prep-tabs";

function CompanyRow({ entry, count }: { entry: CompanyEntry; count?: number }) {
  const sheet = entry.sheet;
  const official = sheet ? sheet.rounds.filter((r) => r.reliability === "official").length : 0;
  return (
    <Link href={`/entretiens/preparation/${entry.key}`} className="feed-row iv-row prep-row">
      <span className="tile" style={{ ["--th" as string]: companyHue(entry.name) }} aria-hidden="true">
        {companyInitials(entry.name)}
      </span>
      <span className="f-body">
        <span className="f-title"><b>{entry.name}</b></span>
        <span className="f-meta">
          {sheet ? (
            <span>
              {sheet.rounds.length} tour{sheet.rounds.length > 1 ? "s" : ""}
              <span className="sep" aria-hidden="true"> · </span>
              {official} vérifié{official > 1 ? "s" : ""} par une source officielle
            </span>
          ) : (
            <span>Pas encore de fiche : ce que dit la catégorie</span>
          )}
        </span>
      </span>
      <span className="iv-right">
        {count ? <span className="hint">{count} entretien{count > 1 ? "s" : ""}</span> : null}
        <Icon name="chevronRight" size={15} />
      </span>
    </Link>
  );
}

export function PrepIndex({ mine }: { mine: { entry: CompanyEntry; count: number }[] }) {
  const companies = allCompanies();
  return (
    <div className="scroll">
      <div className="page iv-page">
        <header className="iv-head">
          <div>
            <h1>Préparation</h1>
            <p className="page-sum">Ce qu&apos;on sait du recrutement de chaque entreprise, tour par tour, et ton plan pour arriver prêt.</p>
          </div>
          <PrepTabs current="prep" />
        </header>

        {mine.length ? (
          <section className="panel feed prep-block" aria-labelledby="mine-h">
            <h2 id="mine-h" className="group-head">Tes entreprises <span className="n">{mine.length}</span></h2>
            {mine.map(({ entry, count }) => <CompanyRow key={entry.key} entry={entry} count={count} />)}
          </section>
        ) : null}

        {CATALOG.categories.map((category) => {
          const members = companies.filter((c) => c.category.key === category.key);
          return (
            <section key={category.key} className="panel feed prep-block" aria-labelledby={`cat-${category.key}`}>
              <div className="group-head prep-cat-head">
                <h2 id={`cat-${category.key}`}>{category.name}</h2>
                <span className="n">{members.length}</span>
                <Link className="prep-cat-more" href={`/entretiens/preparation/categorie/${category.key}`}>Voir la catégorie</Link>
              </div>
              {members.map((entry) => <CompanyRow key={entry.key} entry={entry} />)}
            </section>
          );
        })}

        <p className="prep-foot">
          Tout ce qui est ici est public et sourcé : ce que disent les entreprises elles-mêmes, et, à part, des retours de
          candidats. Tes entretiens, ton plan et tes essais restent à toi.
        </p>
      </div>
    </div>
  );
}
