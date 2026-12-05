import type { Metadata } from "next";
import Link from "next/link";
import { CONTACT_EMAIL, EDITOR, LEGAL_PATHS_EN } from "@/lib/legal";

export const metadata: Metadata = { title: "Chrome extension privacy" };

/**
 * Privacy policy of the extension (Chrome Web Store listing: "Privacy policy URL").
 * Faithful English translation of fr/legal/extension; every sentence describes what the
 * `extension/` code does.
 */
export default function ExtensionPrivacyPage() {
  return (
    <>
      <h1>Kairo Chrome extension: privacy</h1>
      <p className="legal-lede">
        The &quot;Kairo — application copilot&quot; extension fills in, in your browser, the application form of a
        listing you are tracking in Kairo. You review, you correct, and you are the one who sends it. This page
        states what the extension reads, what it transmits, and what it never does. It supplements Kairo&apos;s{" "}
        <Link href={LEGAL_PATHS_EN.privacy}>privacy policy</Link>.
      </p>
      <section>
        <h2>1. Who is responsible</h2>
        <p>
          {EDITOR.brand}, the publisher of Kairo (full identity and contact details in the{" "}
          <Link href={LEGAL_PATHS_EN.mentions}>legal notice</Link>). Contact:{" "}
          <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
        </p>
      </section>
      <section>
        <h2>2. What the extension reads</h2>
        <ul>
          <li>
            <b>The application form, and only that.</b> On the application sites it knows how to fill in, and on a
            tab where you yourself click its icon, the extension reads the form&apos;s questions: labels, field
            type, options offered, whether required, and what you have already entered in that form.
          </li>
          <li>
            <b>On a site it does not know</b>, it reads and writes nothing until you have confirmed that site in
            its panel, and it then fills in only your identity, your contact details, your studies, your CV and
            your links. It never acts on LinkedIn or on Indeed.
          </li>
          <li>
            <b>Submission confirmation.</b> After you click the site&apos;s submit button, it checks that the page
            confirms the application, in order to move your card to &quot;Applied&quot; in Kairo.
          </li>
        </ul>
        <p>
          The extension reads neither your browsing history, nor your other tabs, nor your passwords, nor your
          cookies, nor the content of other sites. It has no permanent access outside the declared application
          sites and Kairo.
        </p>
      </section>
      <section>
        <h2>3. What it transmits, and to whom</h2>
        <ul>
          <li>
            <b>To Kairo only</b> (app.kairocareer.app): the questions read, the result of each write to the page,
            your corrections, and the confirmation of submission. This data joins the application&apos;s file in
            your account; it is used to prepare your answers and keep track of your application.
          </li>
          <li>
            <b>To the employer</b>: nothing is sent by the extension. It writes your answers into the form shown;
            sending is your own action, on the employer&apos;s site.
          </li>
          <li>
            <b>To an AI</b>: to suggest an answer to certain multiple-choice questions or draft a response, Kairo
            may send the question, its options and the relevant elements of your profile to Anthropic&apos;s Claude
            model, which commits not to train its models on this data. Your answers about the right to work,
            identity, optional demographic questions, your academic results and your consents are never sent to an
            AI.
          </li>
        </ul>
        <p>
          No data is sold, used for advertising, or passed to third parties outside the subprocessors listed in the{" "}
          <Link href={LEGAL_PATHS_EN.privacy}>privacy policy</Link>. The use of data received by the extension
          complies with the Chrome Web Store&apos;s rules on user data, including their Limited Use requirements.
        </p>
      </section>
      <section>
        <h2>4. What stays on your device</h2>
        <ul>
          <li>The extension&apos;s session, created when you connect it to your account with the code shown in Kairo.</li>
          <li>
            The CV you choose in its panel: it stays in Chrome and is only placed into the form you are filling in.
          </li>
          <li>
            The CV and the transcript stored in your Kairo account are not kept on the device: the extension reads
            them through a short-lived link when a form requires them, and places them only in that form.
          </li>
          <li>
            Which tab serves which copilot fill-in: the tab number, the fill-in identifier in Kairo, the listing
            targeted and, for an employer site, the site you authorised; the current &quot;To send&quot; queue; and,
            on the final button click, what the copilot had written, field by field (yes/no flags, never an
            answer). So the submission can be seen even if the extension was updated in the meantime. Erased on
            Chrome restart (the click marker, as soon as the submission is seen).
          </li>
          <li>Your panel display preferences.</li>
        </ul>
        <p>Uninstalling the extension erases this data.</p>
      </section>
      <section>
        <h2>5. What it never does</h2>
        <ul>
          <li>Send an application on your behalf: the final button remains yours.</li>
          <li>
            Tick a consent box without the rule you wrote for that type of box in Settings.
          </li>
          <li>Bypass an anti-bot protection or create an account on an employer&apos;s site.</li>
          <li>
            Invent a qualification, an experience or a work authorisation: a question with no answer in your
            profile is asked of you.
          </li>
        </ul>
      </section>
      <section>
        <h2>6. Permissions requested from Chrome</h2>
        <ul>
          <li><b>Side panel</b>: show your answers alongside the form.</li>
          <li>
            <b>Storage</b>: keep the session, the CV chosen on the device, your preferences, and which tab serves
            which fill-in.
          </li>
          <li>
            <b>Active tab and scripting</b>: act on the tab where you click the icon, when the form is hosted by
            the employer.
          </li>
          <li>
            <b>Declared application sites and Kairo</b>: read and fill in the form, exchange with your account.
          </li>
        </ul>
      </section>
      <section>
        <h2>7. Durations and rights</h2>
        <p>
          Data transmitted to Kairo follows the retention periods of the{" "}
          <Link href={LEGAL_PATHS_EN.privacy}>privacy policy</Link>: it is erased with the application or with your
          account. You can disconnect the extension at any time from Settings › Copilot. To exercise your rights of
          access, rectification, erasure or objection:{" "}
          <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
        </p>
      </section>
    </>
  );
}
