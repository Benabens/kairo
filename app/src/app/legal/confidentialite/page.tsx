import type { Metadata } from "next";
import Link from "next/link";
import { CONTACT_EMAIL, EDITOR, LANDING_HOST, LEGAL_PATHS_EN, SUBPROCESSORS } from "@/lib/legal";
import { MCP_PAGE_URL } from "@/lib/mcp/page";

export const metadata: Metadata = { title: "Privacy policy" };

export default function ConfidentialitePage() {
  return (
    <>
      <h1>Privacy policy</h1>
      <p className="legal-lede">
        What data Kairo processes, why, with whom, for how long, and how to exercise your rights. This policy
        applies the General Data Protection Regulation (GDPR), the French Data Protection Act and, for people in
        Switzerland, the Federal Act on Data Protection (nFADP).
      </p>
      <section>
        <h2>1. Data controller</h2>
        <p>
          {EDITOR.brand}, the publisher of Kairo (full identity and contact details in the{" "}
          <Link href={LEGAL_PATHS_EN.mentions}>legal notice</Link>). For any request:{" "}
          <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. The publisher has not appointed a data protection
          officer, as its size does not require it.
        </p>
      </section>
      <section>
        <h2>2. Data processed, purposes and legal bases</h2>
        <ul>
          <li>
            <b>Account</b> — e-mail address, Google identifier if you use it, sign-in dates. To identify you and
            secure access. Basis: performance of the contract. And, if you asked for it on the home page or in
            Settings, to send you the daily e-mail (basis: your consent, which you can withdraw at any time in
            Settings).
          </li>
          <li>
            <b>Search profile</b> — target titles, keywords, locations, target companies (dream or target), level of
            study, dates, alert settings. To sort and score listings. Basis: performance of the contract.
          </li>
          <li>
            <b>Applications and tracking</b> — tracked listings, statuses, personal notes, follow-ups, events. Basis:
            performance of the contract.
          </li>
          <li>
            <b>Candidate profile and files</b> — CV, contact details, background, answers to employers&apos;
            questions, screenshots of the filled-in form. To prepare the application and, once you validate it, to
            send it to the employer you chose. Basis: performance of the contract.
          </li>
          <li>
            <b>Kairo Chrome extension</b> — if you install it, it reads the questions of the application form you
            are filling in and writes your answers into it; details are on the{" "}
            <Link href={LEGAL_PATHS_EN.extension}>extension page</Link>. Basis: performance of the contract.
          </li>
          <li>
            <b>Sensitive answers in a file</b> — some listings ask optional questions (disability, origin, gender,
            veteran status). Only you decide whether to answer; the answer is passed on only to the employer
            concerned, is never sent to an AI and never appears in any log. Basis: your explicit consent, which you
            withdraw by deleting the answer.
          </li>
          <li>
            <b>Network</b> — the contacts and exchanges you record (see article 3).
          </li>
          <li>
            <b>Interviews and practice</b> — your interviews (company, date, questions, your answers, the
            screenshots you add and, if you import one, the transcript of an interview: what you and the people you
            spoke with said, with no name added by Kairo, never the audio), the notes from your practice sessions (from 1 to 4, the date, the feedback written
            by you or by the assistant you connected) and what you add to a company&apos;s preparation, with its
            source, and your courses (what you write on each topic, in Kairo, with the connected assistant, or taken
            from your own notes if you start their sync yourself). To help you practise and decide when a question
            comes up again; Kairo calls no AI to grade; it calls one to write the reference answer to a
            question, when you ask for it. Recording or transcribing a conversation requires the consent of the people
            present: obtaining it is up to you. Basis: performance of the contract.
          </li>
          <li>
            <b>Skills watch</b> — the posts you keep: your summary, the skills they mention, their link, their date
            and the name of their author as published; for a target, the role aimed for, priorities, projects to do,
            cited sources, your notes and, if you add it, the post&apos;s screenshot (kept in a private area of your
            account, shown by a link that expires after one hour). To spot the skills in demand; you remove an entry
            or its screenshot at any time. Basis: performance of the contract.
          </li>
          <li>
            <b>Recruiter e-mail tracking</b> — if you forward your recruiter e-mails to your tracking address: for
            each e-mail concerning one of your applications, the sender&apos;s domain, the subject, the date, the
            sentence that justified reading it (300 characters at most) and what Kairo did with it. The rest of the
            e-mail and the sender&apos;s address are never kept. An e-mail that may announce an application missing
            from Kairo (acknowledgement, rejection, test, interview) is read to find it: Kairo then also keeps the
            employer&apos;s name and the job title as written in the e-mail, and adds the application to your
            Pipeline, or suggests it to you. An e-mail that does not relate to any application is not kept. The
            subject or the cited sentence may name a recruiter. To keep your applications up to date and find those
            you did not enter yourself. Basis: performance of the contract, for a feature you enable and can stop at
            any time.
          </li>
          <li id="gmail">
            <b>Connected Gmail inbox</b> — if you connect Gmail: <b>read-only</b> access to your inbox (Google&apos;s
            &quot;gmail.readonly&quot; authorisation, nothing else), through an encrypted token (AES-256-GCM) with a
            key kept outside the database, never sent to your browser; the inbox address; how far the re-read of
            past months has gone (dates and numbers). Kairo only opens e-mails that may relate to an application
            (recruiting platforms, your employers&apos; domains, subjects that mention an application) and keeps
            only what the previous point says, never the body; it never writes, sends or deletes anything in your
            inbox. &quot;Disconnect&quot; removes the access at Google and erases the token; you can also remove it
            from your Google account. Basis: performance of the contract, for a feature you enable and can stop at
            any time.
          </li>
          <li>
            <b>My CV</b> — the lines of your CV (never the header nor your contact details), what you write to
            prepare them, the model&apos;s suggestions and your interview preparations. To get you ready for
            interviews. The PDF is read in your browser; only the lines you validate are stored. For a suggestion,
            the AI reads these lines, what you wrote for the line and your candidate profile&apos;s background,
            never your notes nor your contact details. To adapt your CV to a listing: a copy of the lines of your
            CV, what the AI finds against that listing, your decisions, and the PDF header (the name and contact
            details you write in it), which is used only for the PDF and is never sent to the AI; the PDF is stored
            in a private area of your account, for your application to that listing. Discussing a line: what you
            write or dictate about it, what you add to it from your assistant through the Kairo connector, and the
            note the AI draws from it (each element refers back to what you said); only the text reaches us: dictation
            is done by your browser, on your device when it supports it, otherwise by its speech-recognition
            service (Google for Chrome, Apple for Safari), which the page tells you before the first dictation. To
            review your CV against your targets (without a listing): your target title, your keywords and your
            target companies, and, if you apply the corrections, a record of your lines before and after, so you can
            go back. Basis: performance of the contract.
          </li>
          <li>
            <b>Studies</b> — the school you are enrolled at, its country, your nationalities and your year of study,
            if you provide them (Settings › Studies). To tell you which research programmes you can apply to and
            rank them accordingly, by a calculation without AI. Only your school, your level and your year of study
            are sent to a model, and only for a &quot;Write to a lab&quot; draft (below); your nationalities and
            country never are. They never appear in any log. Basis: performance of the contract, for an optional
            feature.
          </li>
          <li>
            <b>Write to a lab</b> — the lab heads you add (name, institution, page, and their e-mail and ORCID or
            OpenAlex identifier if you give them), their public publications, the period you request and the drafts
            written for you. To help you write a first outreach message. Kairo never searches for a name itself and
            sends nothing: you copy the draft. Publications are read in OpenAlex (open data, OurResearch) using only
            the head&apos;s identifier; nothing of yours is sent there. For a draft, the AI reads the chosen
            publications, the head&apos;s name (to address them), the period, your school, your level and your year
            of study, and the facts from the validated lines of your CV, never your contact details nor the
            head&apos;s. Bases: performance of the contract (optional feature); for the head&apos;s public
            professional data, the legitimate interest of your outreach.
          </li>
          <li>
            <b>AI usage and billing</b> — number of requests, estimated cost, plan, Stripe customer and subscription
            identifiers, proof of your acceptance of the terms. To apply quotas, bill and keep accounts. Bases:
            performance of the contract, legal obligation, legitimate interest (abuse prevention).
          </li>
          <li>
            <b>Audience measurement</b> — pages viewed, referring site, country, region and city, device type,
            operating system and browser, as anonymous and aggregated statistics, with no cookie and no persistent
            identifier (Vercel Web Analytics, on the application and on {LANDING_HOST}). To know which pages are
            used and where visits come from. Basis: legitimate interest.
          </li>
          <li>
            <b>Technical logs</b> — IP address, browser, errors. For security and diagnosis. Basis: legitimate
            interest.
          </li>
          <li>
            <b>Sign-up source</b> — if you arrive through a campaign link, its name (for example &quot;linkedin&quot;
            or &quot;invite&quot;), kept once with your account. To know which channels make Kairo known, in
            aggregated figures only. No address, no page visited, no free text. Basis: legitimate interest. Erased
            with your account.
          </li>
        </ul>
        <p>
          The listings displayed are public listings collected from their original sites; they may mention a
          recruiter&apos;s name, taken as published. Kairo carries out no prospecting, sells no data and builds no
          advertising profile.
        </p>
        <p>
          The Companies page shows an employer&apos;s public site icon when Kairo knows that site from its listing:
          your browser requests it directly from that site, without telling it where the request comes from; that
          site then sees your IP address, as it would when you open the listing. Nothing is copied or kept by Kairo.
        </p>
      </section>
      <section>
        <h2>3. The contacts you record in the Network</h2>
        <p>
          The Network holds data about other people: name, role, organisation, professional contact details, links
          between contacts, notes on your exchanges. It comes from you: typed in, through Capture of a text, or by
          importing your own exports (your LinkedIn connections file, your Google contacts or a vCard).
        </p>
        <ul>
          <li>
            <b>Roles.</b> You decide what you record and why: for strictly personal use of your address book, the
            law does not require any formality. The publisher hosts this data on your behalf and makes no use of it
            itself.
          </li>
          <li>
            <b>Legal basis.</b> Legitimate interest: keeping a book of professional contacts for your internship or
            job search, with data limited to the professional sphere.
          </li>
          <li>
            <b>Separation.</b> Your contacts are visible only to you. They are never matched against another
            user&apos;s contacts, nor used to contact these people on your behalf.
          </li>
          <li>
            <b>Capture.</b> The text you paste is sent to Anthropic&apos;s Claude model to extract the contact from
            it. Kairo keeps it only for the time it takes to read it, fifteen minutes at most, then erases it.
          </li>
          <li>
            <b>Dictation.</b> If you dictate a note instead of typing it, your browser&apos;s speech recognition
            transcribes your voice (in Chrome, by Google&apos;s service; in Safari, by Apple&apos;s). Kairo never
            receives the sound, only the text you send.
          </li>
          <li>
            <b>Importing your contacts (address book).</b> The file is read in your browser; Kairo keeps only the
            name, company, role, date you connected, LinkedIn profile address and e-mail — never a phone number, a
            postal address, a birthday or a note. These people are used only to show you, and only you, who might
            open a door into a company (&quot;Paths&quot;); they are never sent to any AI model, and Kairo never
            reads LinkedIn itself. You can erase an entire address book from Network › Paths; &quot;Ignore&quot;
            excludes a person from your paths and remembers it on the next import.
          </li>
          <li>
            <b>Nothing guessed.</b> Kairo never infers from a name or a clue either a link between two people, or a
            membership (community, origin, religion or any other sensitive data): only the links and groups you
            yourself set up count.
          </li>
          <li>
            <b>Duration.</b> For as long as you keep the contact or the address book; everything is erased with your
            account.
          </li>
          <li>
            <b>Rights of recorded individuals.</b> If you believe you appear in a user&apos;s Network, write to{" "}
            <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>: the publisher tells you whether that is the
            case, forwards your request to the user and, at your request, erases or corrects this data within a
            month.
          </li>
        </ul>
      </section>
      <section>
        <h2>4. Artificial intelligence</h2>
        <p>
          Scoring, extracting deadlines and requirements, preparing files, reading Capture notes, reading a summary
          pasted into the Deadlines page, reading recruiter e-mails, the suggestions and discussion in &quot;My
          CV&quot;, reviewing your CV against a listing or against your targets, and &quot;Write to a lab&quot;
          drafts go through Anthropic&apos;s Claude model. Only the elements needed for the task are sent. A pasted
          summary is kept only for the time it takes to read it, fifteen minutes at most, then erased: only the
          deadlines you validate are stored, with the sentence from the summary that states them. These providers
          commit contractually not to train their models on this data. No decision producing a legal effect is
          taken automatically: a score ranks listings for you, you decide whether to apply. A recruiter e-mail only
          changes an application&apos;s status, or adds one to your Pipeline, if the reading is certain (sentence,
          employer and job title matched word for word, sender authenticated, employer verified); this change is
          shown in Mail and you can undo it with one click. Kairo never replies to an e-mail and never follows a
          link it contains.
        </p>
        <p id="assistant-connecte">
          <b>Connected assistant (MCP server).</b> If you connect Kairo to an assistant (Claude, ChatGPT, a code
          editor… see <a href={MCP_PAGE_URL}>Kairo in your assistant</a>), that assistant reads, at your request and
          within your conversation, the account data it needs: listings, applications, deadlines, Network, My CV.
          What you share with it is then governed by the terms of the assistant you chose, not by Kairo. By
          default, it writes nothing without your confirmation; you can waive this in Settings › Connected
          applications. It never receives your contact details printed on the CV nor your answers to sensitive form
          questions. So that a change made from the assistant can be undone, Kairo keeps the prior state for seven
          days. You can remove access at any time in Settings › Connected applications.
        </p>
        <p id="google-limited-use">
          Kairo&apos;s use and transfer to any other application of information received from Google APIs complies
          with the{" "}
          <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer">
            Google API Services User Data Policy
          </a>
          , including the Limited Use requirements. Data from your Gmail inbox is used only to update and find your
          applications in Kairo; it is passed only to the model that reads an e-mail for that task; it is never
          sold, never used for advertising, never used to train an AI model; no one reads it, except with your
          explicit consent, for security, or where the law requires it.
        </p>
      </section>
      <section>
        <h2>5. Recipients and subprocessors</h2>
        <p>
          Your data is accessible only to you, to the publisher for support and security, to the employers you
          decide to send an application to, and to the following providers, bound by a data-processing agreement:
        </p>
        <ul>
          {SUBPROCESSORS.map((s) => (
            <li key={s.name}>
              <b>{s.name}</b> — {s.en.role}. Data: {s.en.data}. Location: {s.en.location}.
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2>6. Transfers outside the European Union and Switzerland</h2>
        <p>
          The database is hosted in Ireland. Some providers are based in the United States: these transfers rely on
          the Data Privacy Framework adequacy decision where the provider adheres to it, and on the European
          Commission&apos;s standard contractual clauses, recognised by the Swiss Federal Data Protection and
          Information Commissioner, in other cases. You may request a copy at the contact address.
        </p>
      </section>
      <section>
        <h2>7. Retention periods</h2>
        <ul>
          <li>
            Account, profile, applications, files, Network, interviews, practice, watch: for as long as the account
            exists, then erasure within thirty days after it is deleted.
          </li>
          <li>Screenshots of filled-in forms: ninety days.</li>
          <li>
            Account inactive for two years: erasure after a warning e-mail that goes unanswered for thirty days.
          </li>
          <li>Invoices and accounting records: ten years (legal obligation).</li>
          <li>Technical logs: ninety days at most.</li>
          <li>
            Mail log (domain, subject, date, cited sentence): four hundred days at most, or until you delete the
            line; e-mails received at your tracking address and not yet read: seven days at most in Kairo&apos;s
            queue.
          </li>
          <li>
            Access to your Gmail inbox (encrypted token, inbox address): until you disconnect Gmail or delete your
            account.
          </li>
          <li>Collected listings: for as long as they remain useful to the service.</li>
        </ul>
      </section>
      <section>
        <h2>8. Your rights</h2>
        <p>
          You may access your data, have it corrected or erased, restrict its processing, object to it, retrieve it
          in a reusable format, withdraw consent and give instructions about its fate after your death. Write to{" "}
          <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> from your account address: reply within a month,
          free of charge.
        </p>
        <p>
          Without waiting for a reply, &quot;Export my data&quot; (Settings › Account &amp; subscription) downloads,
          whether subscribed or not, a JSON file of your account data — applications, profile, My CV, Interviews and
          practice, Mail, Levers, Network, labs, listing scores, logs of calculations made for you — and a link to
          each of your uploaded files. The file also states what is not included, and why: sign-in secrets (tokens,
          fingerprints), a few internal counters and your sensitive answers, kept encrypted, which we send you on
          written request at the address above. Three exports per day at most.
        </p>
        <p>
          You may also refer the matter to the supervisory authority: in France the CNIL (
          <a href="https://www.cnil.fr">cnil.fr</a>), in Switzerland the Federal Data Protection and Information
          Commissioner (<a href="https://www.edoeb.admin.ch">edoeb.admin.ch</a>), or that of your country of
          residence.
        </p>
      </section>
      <section>
        <h2>9. Security</h2>
        <p>
          Encrypted connection (HTTPS), per-account data separation in the database, passwordless sign-in, secrets
          kept outside the code, publisher access limited to what is necessary. In the event of a data breach
          presenting a risk to you, the publisher notifies the competent authority within seventy-two hours and
          informs you of it.
        </p>
      </section>
      <section>
        <h2>10. Cookies, minors, updates</h2>
        <p>
          Kairo uses only cookies necessary for it to work, and audience measurement sets none at all: see the{" "}
          <Link href={LEGAL_PATHS_EN.cookies}>cookies page</Link>. The service is intended for people aged at least
          sixteen. Any material change to this policy is announced by e-mail or within the application before it
          takes effect.
        </p>
      </section>
    </>
  );
}
