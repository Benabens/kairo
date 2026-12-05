import type { Metadata } from "next";
import Link from "next/link";
import { MediatorLine } from "@/components/legal/mediator";
import { CONTACT_EMAIL, EDITOR, editorAddress, HOSTS, LEGAL_PATHS, PUBLISHER } from "@/lib/legal";
import { siteUrl } from "@/lib/site-url";

export const metadata: Metadata = { title: "Mentions légales" };

export default function MentionsPage() {
  return (
    <>
      <h1>Mentions légales</h1>
      <section>
        <h2>Éditeur</h2>
        <p>
          Kairo ({siteUrl()}) est édité par <b>{EDITOR.legalName}</b>, {EDITOR.form}, {editorAddress()}.
        </p>
        <ul>
          <li>SIREN : {EDITOR.siren} (Registre national des entreprises) · SIRET : {EDITOR.siret}</li>
          <li>Code APE : {EDITOR.ape} (édition de logiciels applicatifs)</li>
          <li>{EDITOR.vat}</li>
          <li>Contact : <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a></li>
          <li>Directeur de la publication : {PUBLISHER}</li>
        </ul>
      </section>
      <section>
        <h2>Hébergement</h2>
        <ul>
          {HOSTS.map((h) => (
            <li key={h.name}>
              <b>{h.name}</b> — {h.role}. {h.address}. <a href={h.url}>{h.url}</a>
            </li>
          ))}
        </ul>
        <p>
          La liste complète des prestataires qui traitent des données pour Kairo figure dans la{" "}
          <Link href={LEGAL_PATHS.privacy}>politique de confidentialité</Link>.
        </p>
      </section>
      <section>
        <h2>Médiation de la consommation</h2>
        <p>
          Après une réclamation écrite restée sans solution, le consommateur peut saisir gratuitement le médiateur
          de la consommation dont relève l&apos;éditeur : <MediatorLine />. Les modalités figurent dans les{" "}
          <Link href={LEGAL_PATHS.cgv}>conditions générales de vente</Link>.
        </p>
      </section>
      <section>
        <h2>Propriété intellectuelle</h2>
        <p>
          Le code, les textes et l&apos;interface de Kairo appartiennent à l&apos;éditeur. Les annonces affichées
          restent la propriété de leurs auteurs : Kairo n&apos;en reproduit qu&apos;un extrait et renvoie vers
          la page d&apos;origine. Les marques et logos des employeurs cités appartiennent à leurs titulaires.
        </p>
      </section>
      <section>
        <h2>Signaler un contenu</h2>
        <p>
          Une annonce erronée, une donnée vous concernant, un contenu illicite : écrivez à{" "}
          <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. Réponse sous sept jours.
        </p>
      </section>
    </>
  );
}
