import type { Metadata } from "next";
import Link from "next/link";
import { CONTACT_EMAIL, LANDING_HOST, LEGAL_PATHS_EN } from "@/lib/legal";

export const metadata: Metadata = { title: "Cookies" };

export default function CookiesPage() {
  return (
    <>
      <h1>Cookies</h1>
      <p className="legal-lede">
        Kairo sets only cookies strictly necessary for it to work. No advertising tracker, no sharing with social
        networks, and audience measurement that sets no cookie at all: which is why no consent banner is shown.
      </p>
      <section>
        <h2>Cookies set by Kairo</h2>
        <ul>
          <li>
            <b>Session</b> (<code>sb-…-auth-token</code>) — keeps your sign-in open. Set at sign-in, renewed for as
            long as you use Kairo, deleted at sign-out.
          </li>
          <li>
            <b>Sign-in in progress</b> (<code>sb-…-auth-token-code-verifier</code>) — secures the round trip of the
            sign-in link or of Google sign-in. A few minutes.
          </li>
          <li>
            <b>Last space shown</b> (<code>kairo-space</code>) — remembers the space you last had open (Listings or
            Network). One year.
          </li>
          <li>
            <b>Source of a Google sign-up</b> (<code>kairo-attr</code>) — only if you arrive through a campaign link
            and choose &quot;Continue with Google&quot;: remembers the campaign name for the duration of the round
            trip, then is erased on return. One hour at most. It is used only to count sign-ups per channel, without
            tracking you anywhere else.
          </li>
        </ul>
      </section>
      <section>
        <h2>Browser storage</h2>
        <p>
          Kairo also keeps in your browser, without sending them anywhere else, a few display preferences (Inbox
          filters, open space). They disappear when you clear the site&apos;s data.
        </p>
      </section>
      <section>
        <h2>Audience measurement</h2>
        <p>
          Kairo counts its visits, on the application and on {LANDING_HOST}, with Vercel Web Analytics. This tool
          sets no cookie and keeps no identifier beyond 24 hours: it produces only anonymous, aggregated statistics
          (pages viewed, referring site, country, region and city, device type, operating system and browser).
          Details are in the <Link href={LEGAL_PATHS_EN.privacy}>privacy policy</Link>.
        </p>
      </section>
      <section>
        <h2>Third-party services</h2>
        <p>
          Two steps take place on a third party&apos;s site, which sets its own cookies there, necessary for the
          security of the operation: &quot;Continue with Google&quot; sign-in (accounts.google.com) and payment for
          the Pro plan (checkout.stripe.com, billing.stripe.com). They are governed by Google&apos;s and
          Stripe&apos;s policies.
        </p>
      </section>
      <section>
        <h2>Refusing them</h2>
        <p>
          You can block or delete cookies in your browser&apos;s settings. Without the session cookie, signing in to
          Kairo is not possible. For any question:{" "}
          <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. The rest of the processing is described in the{" "}
          <Link href={LEGAL_PATHS_EN.privacy}>privacy policy</Link>.
        </p>
      </section>
    </>
  );
}
