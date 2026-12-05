import type { Metadata } from "next";
import Link from "next/link";
import { MCP_PAGE_URL } from "@/lib/mcp/page";
import { CONTACT_EMAIL, LEGAL_PATHS } from "@/lib/legal";

export const metadata: Metadata = { title: "Support · Kairo" };

/**
 * Page de support publique (annuaires d'apps : `supportURL` exigé par OpenAI, fiche Claude).
 * Bilingue : anglais d'abord (relecteurs des annuaires), français ensuite.
 */
export default function SupportPage() {
  return (
    <>
      <h1>Support</h1>
      <p className="legal-lede">
        Kairo is a career CRM for internship and job search. Questions, a bug, a request about your data:
        write to <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. We answer within 2 business days.
      </p>
      <section>
        <h2>Kairo in ChatGPT, Claude and other assistants</h2>
        <ul>
          <li>
            <b>Connect.</b> Add the Kairo app (or the MCP server <code>https://mcp.kairocareer.app/mcp</code>),
            sign in with your Kairo account and allow access. Full guide: <a href={MCP_PAGE_URL}>Kairo in your assistant</a>.
          </li>
          <li>
            <b>Writes.</b> By default every change asks for your confirmation first, and most changes can be
            undone for 7 days (ask your assistant to undo it).
          </li>
          <li>
            <b>Revoke access</b> at any time in Kairo: Settings › Connections › Connected applications.
          </li>
          <li>Kairo never sends an application or a message on your behalf.</li>
        </ul>
      </section>
      <section>
        <h2>Your data</h2>
        <p>
          Export or delete your account from Kairo&apos;s settings, or ask us by e-mail. Details in the{" "}
          <Link href={LEGAL_PATHS.privacy}>privacy policy</Link> and the <Link href={LEGAL_PATHS.cgu}>terms of use</Link>.
        </p>
      </section>
      <section>
        <h2>En français</h2>
        <p>
          Une question, un bug, une demande sur vos données : écrivez à{" "}
          <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> (réponse sous 2 jours ouvrés). Pour retirer
          l&apos;accès d&apos;un assistant : Réglages › Connexions › Applications connectées.
        </p>
      </section>
    </>
  );
}
