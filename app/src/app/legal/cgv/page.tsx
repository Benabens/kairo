import type { Metadata } from "next";
import { CONTACT_EMAIL, PUBLISHER } from "@/lib/legal";
import { LIMITS, PRICES } from "@/lib/plans";

export const metadata: Metadata = { title: "Conditions générales" };

export default function CgvPage() {
  return (
    <>
      <h1>Conditions générales de vente et d&apos;utilisation</h1>
      <section>
        <h2>1. Objet</h2>
        <p>
          Kairo est un service en ligne qui rassemble des offres de stages, d&apos;emplois et de programmes,
          les note à l&apos;aide de règles et d&apos;une intelligence artificielle, et aide à suivre ses
          candidatures. Les présentes conditions régissent l&apos;utilisation du service et la souscription
          du plan Pro. Elles sont conclues entre l&apos;utilisateur et {PUBLISHER} (« l&apos;éditeur »).
        </p>
      </section>
      <section>
        <h2>2. Plans et prix</h2>
        <ul>
          <li>
            <b>Free</b> — gratuit : {LIMITS.free.llm_scores_per_day} offres notées par l&apos;IA et{" "}
            {LIMITS.free.deadline_extractions_per_day} échéances extraites par jour, {LIMITS.free.apply_dossiers_per_month} dossiers
            de candidature par mois ; pipeline, relances et sources sans limite.
          </li>
          <li>
            <b>Pro</b> — {PRICES.monthlyEur} € par mois ou {PRICES.yearlyEur} € par an, toutes taxes comprises :{" "}
            {LIMITS.pro.llm_scores_per_day} offres notées et {LIMITS.pro.deadline_extractions_per_day} échéances par jour,{" "}
            {LIMITS.pro.apply_dossiers_per_month} dossiers par mois.
          </li>
        </ul>
        <p>
          Les prix sont affichés toutes taxes comprises. TVA non applicable, art. 293 B du CGI (franchise en base de l&apos;éditeur, micro-entrepreneur). Le paiement est confié à Stripe ; l&apos;éditeur ne
          conserve aucune donnée de carte.
        </p>
      </section>
      <section>
        <h2>3. Essai gratuit, durée, résiliation</h2>
        <p>
          Le plan Pro commence par un essai gratuit de {PRICES.trialDays} jours ; une carte est demandée à la souscription et
          n&apos;est débitée qu&apos;à la fin de l&apos;essai. L&apos;abonnement se renouvelle tacitement (mois ou année). Il peut
          être résilié à tout moment depuis le portail Stripe (Réglages → Abonnement → Gérer) ; l&apos;accès Pro reste ouvert
          jusqu&apos;à la fin de la période déjà payée, sans remboursement de la période en cours.
        </p>
      </section>
      <section>
        <h2>4. Droit de rétractation</h2>
        <p>
          Le service est un contenu numérique dont l&apos;exécution commence immédiatement après la souscription. En cochant
          la case d&apos;acceptation lors du paiement, l&apos;utilisateur demande cette exécution immédiate et reconnaît
          renoncer à son droit de rétractation de quatorze jours, conformément à la réglementation applicable.
        </p>
      </section>
      <section>
        <h2>5. Quotas et usage raisonnable</h2>
        <p>
          Les quotas du plan s&apos;appliquent par jour ou par mois. Un plafond de sécurité de 4 $ de coût d&apos;intelligence
          artificielle par utilisateur et par mois s&apos;applique à tous les plans : au-delà, la notation repasse en mode
          « règles seules » (sans IA) jusqu&apos;au mois suivant, et un bandeau le signale dans l&apos;application. Aucun montant
          n&apos;est jamais facturé au-delà du prix du plan.
        </p>
      </section>
      <section>
        <h2>6. Nature du service et responsabilité</h2>
        <p>
          Les notes, échéances et dossiers produits par l&apos;IA sont <b>indicatifs</b> : ils peuvent être incomplets ou
          erronés et ne remplacent pas la lecture de l&apos;annonce d&apos;origine. Kairo ne garantit ni l&apos;exactitude des
          annonces, ni l&apos;obtention d&apos;un entretien ou d&apos;un poste. Toute candidature préparée avec Kairo est relue et
          validée par l&apos;utilisateur avant envoi ; il en reste seul responsable. La responsabilité de l&apos;éditeur est
          limitée, dans la mesure permise par la loi, au montant payé au cours des douze derniers mois.
        </p>
      </section>
      <section>
        <h2>7. Compte, disponibilité, évolution</h2>
        <p>
          L&apos;utilisateur garde son identifiant confidentiel. Le service est fourni « en l&apos;état », avec des interruptions
          possibles pour maintenance. L&apos;éditeur peut faire évoluer les fonctionnalités et les présentes conditions ; un
          changement de prix est annoncé au moins trente jours avant le renouvellement suivant.
        </p>
      </section>
      <section>
        <h2>8. Droit applicable</h2>
        <p>
          Les présentes conditions sont soumises au droit français. À défaut d&apos;accord amiable, les tribunaux
          compétents sont ceux de Strasbourg, sous réserve des règles protectrices du consommateur.
          Conformément aux articles L.612-1 et suivants du Code de la consommation, le consommateur peut recourir
          gratuitement à un médiateur de la consommation (médiateur en cours de désignation, ses coordonnées seront
          indiquées ici avant l&apos;ouverture des paiements), après une réclamation écrite préalable auprès de l&apos;éditeur restée sans solution.
          Contact : <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
        </p>
      </section>
    </>
  );
}
