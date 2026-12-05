import type { Metadata } from "next";
import Link from "next/link";
import { MCP_PAGE_URL } from "@/lib/mcp/page";
import { CONTACT_EMAIL, LEGAL_PATHS_EN } from "@/lib/legal";

export const metadata: Metadata = { title: "Support · Kairo" };

/**
 * Public support page (app directories: `supportURL` required by OpenAI, Claude listing).
 * English counterpart of fr/legal/support (chantier compte-legal, 05/12/2026): that page is
 * itself written in English first (directory reviewers), with a closing French section — here
 * the closing section points French speakers to that page instead of repeating it.
 */
export default function SupportPage() {
  return (
    <>
      <h1>Support</h1>
      <p className="legal-lede">
        Kairo is a career CRM for internship and job search. Questions, a bug, a request about your data: write to{" "}
        <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. We answer within 2 business days.
      </p>
      <section>
        <h2>Kairo in ChatGPT, Claude and other assistants</h2>
        <ul>
          <li>
            <b>Connect.</b> Add the Kairo app (or the MCP server <code>https://mcp.kairocareer.app/mcp</code>), sign
            in with your Kairo account and allow access. Full guide:{" "}
            <a href={MCP_PAGE_URL}>Kairo in your assistant</a>.
          </li>
          <li>
            <b>Writes.</b> By default every change asks for your confirmation first, and most changes can be undone
            for 7 days (ask your assistant to undo it).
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
          <Link href={LEGAL_PATHS_EN.privacy}>privacy policy</Link> and the{" "}
          <Link href={LEGAL_PATHS_EN.cgu}>terms of use</Link>.
        </p>
      </section>
      <section>
        <h2>En français</h2>
        <p>
          Cette page existe aussi en français : <Link href="/fr/legal/support">Support, en français</Link>.
        </p>
      </section>
    </>
  );
}
