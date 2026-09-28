import type { Metadata } from "next";
import { CONTACT_EMAIL, HOSTS, PUBLISHER, SITE_URL } from "@/lib/legal";

export const metadata: Metadata = { title: "Mentions légales" };

export default function MentionsPage() {
  return (
    <>
      <h1>Mentions légales</h1>
      <section>
        <h2>Éditeur</h2>
        <p>
          Kairo ({SITE_URL}) est édité par <b>Benabens — {PUBLISHER} EI</b>, entrepreneur individuel (micro-entreprise), 8 rue du Général Ducrot, 67000 Strasbourg, France.
          <br />
          Contact : <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. SIREN : 130 707 144 (RNE) · code APE 5829C. TVA non applicable, art. 293 B du CGI.
        </p>
        <p>Directeur de la publication : {PUBLISHER}.</p>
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
      </section>
      <section>
        <h2>Propriété intellectuelle</h2>
        <p>
          Le code, les textes et l&apos;interface de Kairo appartiennent à l&apos;éditeur. Les annonces affichées
          restent la propriété de leurs auteurs : Kairo n&apos;en reproduit qu&apos;un extrait et renvoie vers
          la page d&apos;origine.
        </p>
      </section>
      <section>
        <h2>Contact</h2>
        <p>Toute question, réclamation ou demande relative à vos données : <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
      </section>
    </>
  );
}
