import type { Metadata } from "next";
import Link from "next/link";
import { MediatorLine } from "@/components/legal/mediator";
import { addressEn, CONTACT_EMAIL, EDITOR, editorAddress, editorSiret, HOSTS, LEGAL_PATHS_EN, PUBLISHER } from "@/lib/legal";
import { siteUrl } from "@/lib/site-url";

export const metadata: Metadata = { title: "Legal notice" };

export default function MentionsPage() {
  return (
    <>
      <h1>Legal notice</h1>
      <section>
        <h2>Publisher</h2>
        <p>
          Kairo ({siteUrl()}) is published by <b>{EDITOR.legalName}</b>, individual entrepreneur (micro-enterprise),{" "}
          {editorAddress("en")}.
        </p>
        <ul>
          <li>SIREN: {EDITOR.siren} (French national business register) · SIRET: {editorSiret("en")}</li>
          <li>APE code: {EDITOR.ape} (software publishing)</li>
          <li>VAT not applicable, Article 293 B of the French General Tax Code</li>
          <li>Contact: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a></li>
          <li>Publication director: {PUBLISHER}</li>
        </ul>
      </section>
      <section>
        <h2>Hosting</h2>
        <ul>
          {HOSTS.map((h) => (
            <li key={h.name}>
              <b>{h.name}</b> — {h.en.role}. {addressEn(h.address)}. <a href={h.url}>{h.url}</a>
            </li>
          ))}
        </ul>
        <p>
          The full list of providers that process data for Kairo is in the{" "}
          <Link href={LEGAL_PATHS_EN.privacy}>privacy policy</Link>.
        </p>
      </section>
      <section>
        <h2>Consumer mediation</h2>
        <p>
          After a written complaint that remains unresolved, the consumer may refer the matter free of charge to the
          consumer mediator the publisher belongs to: <MediatorLine lang="en" />. Details are set out in the{" "}
          <Link href={LEGAL_PATHS_EN.cgv}>terms of sale</Link>.
        </p>
      </section>
      <section>
        <h2>Intellectual property</h2>
        <p>
          The code, text and interface of Kairo belong to the publisher. The listings displayed remain the property
          of their authors: Kairo reproduces only an excerpt and links back to the original page. The trademarks and
          logos of the employers mentioned belong to their respective owners.
        </p>
      </section>
      <section>
        <h2>Report content</h2>
        <p>
          An incorrect listing, data about you, unlawful content: write to{" "}
          <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. We reply within seven days.
        </p>
      </section>
    </>
  );
}
