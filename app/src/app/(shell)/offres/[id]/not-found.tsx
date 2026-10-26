import Link from "next/link";

/** Offre introuvable pour ce compte : supprimée, réservée, ou ajoutée par une autre personne. */
export default function OffreIntrouvable() {
  return (
    <div className="scroll">
      <div className="page offer-page">
        <div className="offer-missing">
          <h1>Offre introuvable</h1>
          <p>
            Ce lien ne mène à aucune offre visible depuis ton compte : elle a peut-être été retirée du
            catalogue, ou elle appartient à une autre personne.
          </p>
          <div className="offer-missing-acts">
            <Link className="btn btn-primary btn-sm" href="/inbox">Ouvrir l&apos;Inbox</Link>
            <Link className="btn btn-ghost btn-sm" href="/pipeline">Ouvrir le Pipeline</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
