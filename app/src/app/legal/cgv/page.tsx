import type { Metadata } from "next";
import Link from "next/link";
import { Todo } from "@/components/legal/todo";
import { CONTACT_EMAIL, EDITOR, LEGAL_PATHS } from "@/lib/legal";
import { LIMITS, PRICES, SPEND_CAP_USD_PER_MONTH } from "@/lib/plans";

export const metadata: Metadata = { title: "Conditions générales de vente" };

export default function CgvPage() {
  return (
    <>
      <h1>Conditions générales de vente</h1>
      <p className="legal-lede">
        Ces conditions régissent la souscription du plan Pro de Kairo. L&apos;usage du service lui-même, gratuit ou
        payant, relève des <Link href={LEGAL_PATHS.cgu}>conditions d&apos;utilisation</Link>.
      </p>
      <section>
        <h2>1. Vendeur</h2>
        <p>
          {EDITOR.legalName}, {EDITOR.form}, {EDITOR.address}. SIREN {EDITOR.siren}, SIRET {EDITOR.siret}.
          Contact : <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
        </p>
      </section>
      <section>
        <h2>2. Plans et prix</h2>
        <ul>
          <li>
            <b>Free</b> — gratuit : {LIMITS.free.llm_scores_per_day} offres notées par l&apos;IA et{" "}
            {LIMITS.free.deadline_extractions_per_day} échéances extraites par jour,{" "}
            {LIMITS.free.apply_dossiers_per_month} dossiers de candidature par mois ; pipeline, relances et
            réseau sans limite.
          </li>
          <li>
            <b>Pro</b> — {PRICES.monthlyEur} € par mois : {LIMITS.pro.llm_scores_per_day} offres notées et{" "}
            {LIMITS.pro.deadline_extractions_per_day} échéances par jour, {LIMITS.pro.apply_dossiers_per_month}{" "}
            dossiers par mois.
          </li>
        </ul>
        <p>
          Le prix est le prix total à payer. {EDITOR.vat} : aucune taxe ne s&apos;y ajoute. Les quotas en vigueur
          sont ceux affichés dans Réglages → Abonnement au moment de la souscription.
        </p>
      </section>
      <section>
        <h2>3. Commande et paiement</h2>
        <p>
          La souscription se fait depuis Réglages → Abonnement, sur une page de paiement hébergée par Stripe. Elle
          récapitule le prix, la durée de l&apos;essai et la date du premier prélèvement ; la commande est conclue
          quand vous validez cette page après avoir coché la case d&apos;acceptation. Vous recevez ensuite par
          e-mail la confirmation de la commande, avec un lien vers ces conditions ; vos factures restent
          disponibles dans le portail de gestion de l&apos;abonnement. L&apos;éditeur ne reçoit ni ne conserve
          votre numéro de carte.
        </p>
      </section>
      <section>
        <h2>4. Essai gratuit et renouvellement</h2>
        <p>
          Le plan Pro commence par un essai gratuit de {PRICES.trialDays} jours. Un moyen de paiement est demandé
          à la souscription ; il est débité de {PRICES.monthlyEur} € à la fin de l&apos;essai, sauf résiliation avant
          cette date. L&apos;abonnement se renouvelle ensuite chaque mois, par tacite reconduction, au prix en
          vigueur. Un seul essai par personne.
        </p>
      </section>
      <section>
        <h2>5. Résiliation</h2>
        <p>
          Vous pouvez résilier à tout moment, sans motif ni frais, depuis Réglages → Abonnement → Gérer
          l&apos;abonnement, ou en écrivant à <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. La
          résiliation prend effet à la fin de la période en cours : l&apos;accès Pro reste ouvert jusque-là, puis
          le compte repasse au plan Free et vos données sont conservées. La période entamée n&apos;est pas
          remboursée, sauf dans les cas prévus par la loi.
        </p>
      </section>
      <section>
        <h2>6. Droit de rétractation</h2>
        <p>
          Le consommateur dispose en principe de quatorze jours pour se rétracter d&apos;un contrat conclu à
          distance. Kairo fournit un contenu et un service numériques dont l&apos;exécution commence dès la
          souscription : en cochant la case d&apos;acceptation sur la page de paiement, vous demandez
          expressément cette exécution immédiate et vous reconnaissez renoncer à votre droit de rétractation
          (article L. 221-28 du Code de la consommation). Cette renonciation vous est confirmée par e-mail avec
          la commande.
        </p>
        <p>
          L&apos;essai gratuit de {PRICES.trialDays} jours reste entièrement libre : une résiliation pendant
          l&apos;essai n&apos;entraîne aucun prélèvement.
        </p>
      </section>
      <section>
        <h2>7. Quotas et plafond d&apos;usage</h2>
        <p>
          Les quotas du plan s&apos;appliquent par jour ou par mois. Un plafond de sécurité limite en plus le coût
          d&apos;intelligence artificielle de chaque compte :{" "}
          {SPEND_CAP_USD_PER_MONTH.free.toLocaleString("fr-FR")} $ par mois en Free,{" "}
          {SPEND_CAP_USD_PER_MONTH.pro.toLocaleString("fr-FR")} $ par mois en Pro. Au-delà, la notation repasse en
          « règles seules » (sans IA) jusqu&apos;au mois suivant, et l&apos;application le signale. Un plafond
          commun à tous les comptes peut aussi suspendre l&apos;IA quelques heures. Aucun montant n&apos;est
          jamais facturé au-delà du prix du plan.
        </p>
      </section>
      <section>
        <h2>8. Changement de prix ou d&apos;offre</h2>
        <p>
          Tout changement de prix ou de quotas d&apos;un abonnement en cours est annoncé par e-mail au moins
          trente jours avant le renouvellement concerné. Vous pouvez alors résilier sans frais avant qu&apos;il
          s&apos;applique.
        </p>
      </section>
      <section>
        <h2>9. Garanties légales</h2>
        <p>
          Le consommateur bénéficie de la garantie légale de conformité des contenus et services numériques
          (articles L. 224-25-12 et suivants du Code de la consommation) pendant toute la durée de
          l&apos;abonnement. En cas de défaut, écrivez à l&apos;adresse de contact : l&apos;éditeur remet le
          service en conformité ou, à défaut, réduit le prix ou rembourse la période concernée.
        </p>
      </section>
      <section>
        <h2>10. Réclamation, médiation, droit applicable</h2>
        <p>
          Toute réclamation s&apos;adresse d&apos;abord à <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
          Si elle reste sans solution pendant plus de deux mois, le consommateur peut saisir gratuitement le
          médiateur de la consommation (articles L. 612-1 et suivants du Code de la consommation) :{" "}
          <Todo k="mediator" />. Il peut aussi utiliser les voies de recours de son pays de résidence.
        </p>
        <p>
          Ces conditions sont soumises au droit français. Le consommateur qui réside dans un autre pays de
          l&apos;Union européenne ou en Suisse garde le bénéfice des règles impératives de son pays. À défaut
          d&apos;accord amiable, les tribunaux compétents sont ceux du domicile du consommateur ou, à son choix,
          ceux de {EDITOR.court}.
        </p>
      </section>
    </>
  );
}
