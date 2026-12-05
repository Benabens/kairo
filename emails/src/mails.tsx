/**
 * Les 9 e-mails sur le gabarit « Nuit ». Chacun est rendu UNE fois en gabarit à emplacements
 * (`{{nom}}`) par `build.tsx`, puis rempli au moment de l'envoi par le code qui l'envoie (Supabase,
 * l'app, le scraper, la sentinelle). Une liste (offres, étapes) = un fragment rendu à part et répété ;
 * sa place dans l'e-mail est un marqueur `Slot`, remplacé par `{{<nom>_html}}`.
 */
import type { ReactNode } from "react";
import { ACCOUNT, type AccountKey, AUTH, authLink, type AuthKey, DIGEST, GMAIL, OPS, RECEIPT } from "./copy";
import { Button, Closing, CodeBox, Facts, Heading, Ink, Item, Label, OfferRow, Para, RULE, Shell, TextLink } from "./kit";
import { C } from "./tokens";

/** Marqueur d'une liste insérée à l'envoi : devient `{{<name>_html}}` dans le gabarit. */
export function Slot({ name, inline }: { name: string; inline?: boolean }) {
  return inline ? <span data-slot={name} /> : <tr data-slot={name} />;
}

export function AuthMail({ k }: { k: AuthKey }) {
  const m = AUTH[k];
  return (
    <Shell preheader={m.preheader} footer={<Ink>{m.footer}</Ink>}>
      <Heading title={m.title} why={m.why} />
      {m.code ? <CodeBox code="{{ .Token }}" /> : null}
      <Button href={authLink(m.type)} label={m.cta} />
      <Para top={16} bottom={26}>
        <Ink>{m.detail}</Ink>
      </Para>
    </Shell>
  );
}

export function ReceiptMail() {
  const r = RECEIPT;
  return (
    <Shell preheader={r.preheader} footer={<Ink>{r.editor}</Ink>}>
      <Heading title={r.title} why={r.why} />
      <Facts rows={r.facts} />
      <Para top={16}>
        <Ink>{r.billing}</Ink> <Ink>{"{{vat}}"}</Ink>
      </Para>
      <Button href="{{manage_url}}" label={r.cta} />
      <Label text={r.legalTitle} top={30} />
      <Para top={6} small>
        <Ink>{r.cancel}</Ink>
      </Para>
      <Para top={8} small>
        <Ink>{r.withdrawal}</Ink>
      </Para>
      <Para top={8} bottom={26} small>
        <TextLink href="{{cgv_url}}" color={C.ink3}>
          {r.cgv}
        </TextLink>
        <Ink>{" · "}</Ink>
        <TextLink href="{{cgu_url}}" color={C.ink3}>
          {r.cgu}
        </TextLink>
        <br />
        <Ink>{r.contact}</Ink>
        <TextLink href="mailto:{{contact}}" color={C.ink3}>
          {"{{contact}}"}
        </TextLink>
      </Para>
    </Shell>
  );
}

/** Un e-mail du compte ou de l'abonnement (`ACCOUNT`) : titre, pourquoi, détails, au plus un bouton. */
export function AccountMail({ k }: { k: AccountKey }) {
  const m = ACCOUNT[k];
  return (
    <Shell preheader={m.preheader} footer={<Ink>{m.footer}</Ink>}>
      <Heading title={m.title} why={m.why} />
      {m.facts.length ? <Facts rows={m.facts} /> : null}
      <Para top={16} bottom={m.cta ? 0 : 26}>
        <Ink>{m.detail}</Ink>
      </Para>
      {m.cta && m.url ? <Button href={`{{${m.url}}}`} label={m.cta} bottom={28} /> : null}
    </Shell>
  );
}

export function DigestMail() {
  const d = DIGEST;
  return (
    <Shell
      preheader="{{preheader}}"
      aside="{{date}}"
      footer={
        <>
          <Ink>{d.footer}</Ink>{" "}
          <TextLink href="{{settings_url}}" color={C.ink2}>
            {d.settings}
          </TextLink>
          <Ink>{" · "}</Ink>
          <TextLink href="{{unsubscribe_url}}" color={C.ink2}>
            {d.unsubscribe}
          </TextLink>
        </>
      }
    >
      <Heading title={d.title} why="{{why}}" />
      <Slot name="sections" />
      <Button href="{{inbox_url}}" label={d.cta} top={14} bottom={28} />
    </Shell>
  );
}

export const DigestLabel = () => <Label text="{{text}}" />;
export const DigestOffer = () => (
  <OfferRow
    href="{{href}}"
    score="{{score}}"
    scoreFg="{{score_fg}}"
    scoreBg="{{score_bg}}"
    title="{{title}}"
    meta="{{meta}}"
    closing={<Slot name="closing" inline />}
    sentence="{{sentence}}"
    rule={RULE}
  />
);
export const DigestClosing = () => <Closing text="{{text}}" />;
export const DigestMore = () => (
  <Para top={12}>
    <Ink>{"{{text}}"}</Ink>
  </Para>
);

export function GmailMail() {
  const g = GMAIL;
  return (
    <Shell preheader={g.preheader} footer={<Ink>{g.footer}</Ink>}>
      <Heading title={g.title} why={g.why} />
      <Para top={16}>
        <Ink>{g.detail}</Ink>
      </Para>
      <Button href="{{courrier_url}}" label={g.cta} bottom={28} />
    </Shell>
  );
}

/** Un e-mail technique : titre, pourquoi, éléments (étapes), une action facultative, une note. */
export function OpsMail() {
  return (
    <Shell
      preheader="{{preheader}}"
      aside="{{aside}}"
      footer={
        <>
          <Ink>{"{{note}}"}</Ink>
          <br />
          <Ink>{OPS.footer}</Ink>
        </>
      }
    >
      <Heading title="{{title}}" why="{{why}}" />
      <tr>
        <td style={{ height: 10, lineHeight: "10px", fontSize: 0 }}>&nbsp;</td>
      </tr>
      <Slot name="body" />
      <Slot name="button" />
      <tr>
        <td style={{ height: 26, lineHeight: "26px", fontSize: 0 }}>&nbsp;</td>
      </tr>
    </Shell>
  );
}

export const OpsItem = () => <Item label="{{label}}" lines={<Slot name="lines" inline />} rule={RULE} />;
export const OpsLine = () => (
  <div>
    <Ink>{"{{text}}"}</Ink>
  </div>
);
export const OpsLink = () => (
  <div>
    <TextLink href="{{href}}" color={C.accentBright}>
      {"{{text}}"}
    </TextLink>
  </div>
);
export const OpsPara = () => (
  <Para top={10}>
    <Ink>{"{{text}}"}</Ink>
  </Para>
);
export const ButtonRow = () => <Button href="{{href}}" label="{{label}}" top={20} />;

export type Fragment = () => ReactNode;
