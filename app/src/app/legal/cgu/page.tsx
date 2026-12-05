import type { Metadata } from "next";
import Link from "next/link";
import { CONTACT_EMAIL, EDITOR, LEGAL_PATHS_EN } from "@/lib/legal";

export const metadata: Metadata = { title: "Terms of use" };

export default function CguPage() {
  return (
    <>
      <h1>Terms of use</h1>
      <p className="legal-lede">
        These terms apply to anyone who creates a Kairo account. Access to the service is reserved for Kairo Pro
        subscribers, whose subscription is additionally governed by the{" "}
        <Link href={LEGAL_PATHS_EN.cgv}>terms of sale</Link>.
      </p>
      <section>
        <h2>1. The service</h2>
        <p>
          Kairo gathers internship, job and programme listings published on third-party sites, scores them using
          rules and artificial intelligence, helps you track your applications and your network, and prepares
          application files. It is published by {EDITOR.brand} (&quot;the publisher&quot;), identified in the{" "}
          <Link href={LEGAL_PATHS_EN.mentions}>legal notice</Link>.
        </p>
      </section>
      <section>
        <h2>2. Account</h2>
        <p>
          The account is personal: one person, one e-mail address. You must be at least sixteen to create one, and
          of legal age or authorised by your legal representative to subscribe to the Pro plan. You keep access to
          your e-mail inbox and your Google account under your control: any action taken from your session is
          deemed to come from you. You may delete your account at any time by writing to{" "}
          <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
        </p>
      </section>
      <section>
        <h2>3. Listings and AI-generated scores</h2>
        <p>
          Listings come from third-party sites; Kairo displays only an excerpt and links back to the original
          page, which alone is authoritative. Scores, deadlines, requirements and eligibility opinions are produced
          by rules and by AI: they are <b>indicative</b>, may be incomplete or wrong, and do not replace reading the
          listing itself. Kairo is neither an employer, nor a recruitment agency, nor a placement intermediary, and
          guarantees neither an interview nor a position.
        </p>
      </section>
      <section>
        <h2>4. Apply</h2>
        <p>
          The Apply feature prepares a file from your profile, then fills in the employer&apos;s form on your
          behalf. It follows four rules:
        </p>
        <ul>
          <li>
            <b>You validate every submission.</b> No application is sent without you having reviewed the file and
            confirmed the submission, listing by listing.
          </li>
          <li>
            <b>You are responsible for your answers.</b> The information in the file (background, qualifications,
            right to work, availability, answers to the employer&apos;s questions) is yours: you guarantee its
            accuracy and remain solely responsible for it to the employer, including when an answer was suggested
            by AI.
          </li>
          <li>
            <b>Attestations are never ticked for you.</b> Sworn statements, consents and legal attestations on the
            form remain for you to tick.
          </li>
          <li>
            <b>Kairo stops when it does not know.</b> Faced with an anti-bot check or an unfamiliar question,
            filling in stops and control is handed back to you.
          </li>
        </ul>
        <p>
          You use Apply to apply under your own name, for listings that genuinely interest you. Employers&apos;
          sites have their own terms: if they refuse or block a submission, the publisher is not liable for it. A
          submission accepted by the form does not guarantee the application will be read.
        </p>
      </section>
      <section>
        <h2>5. Network and Capture</h2>
        <p>
          The Network space is for noting your professional contacts and exchanges. You are responsible for the
          information you enter about other people: enter only data obtained fairly, useful to your search, and
          nothing sensitive (health, opinions, private life). Capture sends the text or image you paste to an AI
          model to extract a contact from it. Details are in the{" "}
          <Link href={LEGAL_PATHS_EN.privacy}>privacy policy</Link>.
        </p>
      </section>
      <section>
        <h2>6. Prohibited uses</h2>
        <ul>
          <li>Applying in bulk, on behalf of someone else, or with false information.</li>
          <li>Extracting the listings catalogue by a bot, reselling it or republishing it.</li>
          <li>Sharing an account, bypassing quotas, creating several accounts to accumulate trials.</li>
          <li>Using the Network for commercial prospecting or to build a file of people.</li>
          <li>Attempting to access another account&apos;s data or to disrupt the service.</li>
        </ul>
        <p>
          In the event of a serious breach, the publisher may suspend the account after writing to you, or without
          delay if the security of the service or a third party&apos;s rights are at stake. An ongoing subscription
          is then refunded for the unused period, except in the case of fraud.
        </p>
      </section>
      <section>
        <h2>7. Your content</h2>
        <p>
          Your CV, your notes, your files and your contacts remain yours. You grant the publisher only the right to
          host and process them to provide you with the service. They are never sold, shown to other users, or
          used to train an AI model.
        </p>
      </section>
      <section>
        <h2>8. Availability and changes</h2>
        <p>
          The publisher does its best to keep Kairo available, with no commitment to continuity: interruptions are
          possible for maintenance or because of a provider. Features may change. Any material change to these
          terms is announced by e-mail or within the application at least fifteen days before it takes effect; you
          may then close your account if it does not suit you.
        </p>
      </section>
      <section>
        <h2>9. Liability</h2>
        <p>
          The publisher is liable for direct damage caused by its fault. It is not liable for the content of
          listings, employers&apos; decisions, or the consequences of inaccurate information provided by the user.
          For a professional user, its liability is limited to the amount paid over the previous twelve months.
          Nothing here limits the rights the law guarantees to consumers.
        </p>
      </section>
      <section>
        <h2>10. Applicable law</h2>
        <p>
          These terms are governed by French law, subject to the mandatory rules of the consumer&apos;s country of
          residence. Complaints, mediation and competent courts: see the{" "}
          <Link href={LEGAL_PATHS_EN.cgv}>terms of sale</Link>, article 10.
        </p>
      </section>
    </>
  );
}
