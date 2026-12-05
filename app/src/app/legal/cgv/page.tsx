import type { Metadata } from "next";
import Link from "next/link";
import { MediatorLine } from "@/components/legal/mediator";
import { CONTACT_EMAIL, EDITOR, editorAddress, editorSiret, LEGAL_PATHS_EN } from "@/lib/legal";
import { LIMITS, PRICES, SPEND_CAP_USD_PER_MONTH } from "@/lib/plans";
import { PAYWALL_PATH } from "@/lib/paywall";

export const metadata: Metadata = { title: "Terms of sale" };

export default function CgvPage() {
  return (
    <>
      <h1>Terms of sale</h1>
      <p className="legal-lede">
        These terms govern the subscription to Kairo Pro, Kairo&apos;s only offer. Use of the service itself is
        governed by the <Link href={LEGAL_PATHS_EN.cgu}>terms of use</Link>.
      </p>
      <section>
        <h2>1. Seller</h2>
        <p>
          {EDITOR.legalName}, individual entrepreneur (micro-enterprise), {editorAddress("en")}. SIREN{" "}
          {EDITOR.siren}, SIRET {editorSiret("en")}. Contact: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
        </p>
      </section>
      <section>
        <h2>2. Offer and price</h2>
        <p>
          Access to Kairo is reserved for subscribers. <b>Kairo Pro</b> — €{PRICES.monthlyEur} per month, or €
          {PRICES.yearlyEur} per year: {LIMITS.llm_scores_per_day} listings scored by AI per day; unlimited
          pipeline, follow-ups and network.
        </p>
        <p>
          The price is the total amount payable. VAT not applicable, Article 293 B of the French General Tax Code:
          no tax is added to it. The quotas in force are those shown on the{" "}
          <Link href={PAYWALL_PATH}>subscription page</Link> at the time of subscribing.
        </p>
      </section>
      <section>
        <h2>3. Order and payment</h2>
        <p>
          Subscribing happens from the application&apos;s subscription page, on a payment page hosted by Stripe. It
          summarises the price and the amount charged that same day; the order is concluded once you confirm this
          page after ticking the acceptance box. You then receive by e-mail the order confirmation, with a link to
          these terms; your invoices remain available in the subscription management portal. The publisher never
          receives nor retains your card number.
        </p>
      </section>
      <section>
        <h2>4. Billing and renewal</h2>
        <p>
          The subscription is payable from the moment you subscribe: your payment method is charged on the day of
          the order, €{PRICES.monthlyEur} (monthly plan) or €{PRICES.yearlyEur} (yearly plan). The subscription then
          renews each month or each year, on the same date, by automatic renewal and at the then-current price,
          until cancelled. There is no trial period.
        </p>
      </section>
      <section>
        <h2>5. Cancellation</h2>
        <p>
          You may cancel at any time, without reason or charge, from Settings → Subscription → Manage subscription,
          or by writing to <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. Cancellation takes effect at the
          end of the current period: access remains open until then, and then closes. Your data is retained: you can
          export it at any time from the subscription page, and you find it again if you resubscribe. A payment
          that fails after Stripe&apos;s retries ends the subscription in the same way. The period already started
          is not refunded, except where the law provides otherwise.
        </p>
      </section>
      <section>
        <h2>6. Right of withdrawal</h2>
        <p>
          Consumers generally have fourteen days to withdraw from a distance contract. Kairo supplies digital
          content and a digital service whose performance begins as soon as you subscribe: by ticking the
          acceptance box on the payment page, you expressly request this immediate performance and acknowledge that
          you waive your right of withdrawal (Article L. 221-28 of the French Consumer Code). This waiver is
          confirmed to you by e-mail with the order.
        </p>
      </section>
      <section>
        <h2>7. Quotas and usage cap</h2>
        <p>
          Subscription quotas apply per day or per month. A safety cap additionally limits each account&apos;s
          artificial-intelligence cost to {SPEND_CAP_USD_PER_MONTH.toLocaleString("en-GB")} US$ per month. Beyond
          that, scoring reverts to &quot;rules only&quot; (no AI) until the following month, and the application
          flags this. A cap shared across all accounts may also suspend AI for a few hours. No amount is ever
          charged beyond the subscription price.
        </p>
      </section>
      <section>
        <h2>8. Change of price or offer</h2>
        <p>
          Any change to the price or quotas of an ongoing subscription is announced by e-mail at least thirty days
          before the renewal concerned. You may then cancel free of charge before it applies.
        </p>
      </section>
      <section>
        <h2>9. Legal guarantees</h2>
        <p>
          Consumers benefit from the legal guarantee of conformity for digital content and services (Articles L.
          224-25-12 et seq. of the French Consumer Code) for the entire duration of the subscription. In the event
          of a defect, write to the contact address: the publisher brings the service back into conformity or,
          failing that, reduces the price or refunds the period concerned.
        </p>
      </section>
      <section>
        <h2>10. Complaints, mediation, applicable law</h2>
        <p>
          Any complaint should first be addressed to <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. If it
          remains unresolved for more than two months, the consumer may refer the matter free of charge to the
          consumer mediator (Articles L. 612-1 et seq. of the French Consumer Code): <MediatorLine lang="en" />. They
          may also use the remedies available in their country of residence.
        </p>
        <p>
          These terms are governed by French law. Consumers residing in another country of the European Union or in
          Switzerland retain the benefit of the mandatory rules of their own country. Failing an amicable
          agreement, the competent courts are those of the consumer&apos;s domicile or, at their choice, those with jurisdiction over the
          publisher&apos;s registered office, under the French Code of Civil Procedure.
        </p>
      </section>
    </>
  );
}
