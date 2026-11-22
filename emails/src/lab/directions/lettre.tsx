/**
 * Direction B · « Lettre » — clair éditorial : aucune boîte, une colonne de texte comme une lettre,
 * la note en grand chiffre dans la marge, des filets fins. La typographie fait la hiérarchie.
 * Sombre là où le client l'accepte (prefers-color-scheme, Outlook).
 */
import type { Asset } from "../kit";
import { Btn, darkCss, DualImg, FONT, Shell, T, T1 } from "../kit";
import { EDITOR_LINE, LAB_NOTE, LAB_NOTE_LOGIN, type Digest, type Login, type Row } from "../model";

const L = T.light;
const D = T.dark;

const CSS = darkCss([
  ["bg", `background:${D.app}`, "bg"],
  ["i1", `color:${D.ink}`, "fg"],
  ["i2", `color:${D.ink2}`, "fg"],
  ["i3", `color:${D.ink3}`, "fg"],
  ["ln", `border-color:${D.line}`, "fg"],
  ["hi", `color:${D.hi}`, "fg"],
  ["mid", `color:${D.mid}`, "fg"],
  ["low", `color:${D.low}`, "fg"],
  ["min", `color:${D.min}`, "fg"],
  ["wn", `color:${D.warn}`, "fg"],
  ["ac", `color:${D.accentBright}`, "fg"],
  ["ul", `text-decoration-color:${D.lineStrong}`, "fg"],
]);

function Frame(props: { asset: Asset; preheader: string; lab?: string; children: React.ReactNode }) {
  return (
    <Shell preheader={props.preheader} scheme="light dark" css={CSS} bodyStyle={{ background: L.app, color: L.ink }}>
      <T1 className="bg" style={{ background: L.app }}>
        <tr>
          <td align="center" className="bg" style={{ padding: "36px 12px 44px", background: L.app }}>
            <T1 width={560} style={{ maxWidth: 560, width: "100%" }}>
              {props.lab ? (
                <tr>
                  <td className="px i3" style={{ padding: "0 24px 18px", fontSize: 12, lineHeight: "17px", color: L.ink3 }}>{props.lab}</td>
                </tr>
              ) : null}
              <tr>
                <td className="px" style={{ padding: "0 24px" }}>
                  <DualImg light={props.asset("wordmark-accent")} dark={props.asset("wordmark-light")} alt="Kairo" width={78} height={24} />
                </td>
              </tr>
              {props.children}
            </T1>
          </td>
        </tr>
      </T1>
    </Shell>
  );
}

function Head({ title, sub, aside }: { title: string; sub: string; aside?: string }) {
  return (
    <tr>
      <td className="px" style={{ padding: "40px 24px 0" }}>
        {aside ? <div className="i3" style={{ fontSize: 14, lineHeight: "20px", color: L.ink3, marginBottom: 8 }}>{aside}</div> : null}
        <h1 className="h1 i1" style={{ margin: 0, fontFamily: FONT, fontSize: 32, lineHeight: "38px", fontWeight: 600, letterSpacing: "-0.02em", color: L.ink }}>{title}</h1>
        <p className="i2" style={{ margin: "12px 0 0", fontSize: 17, lineHeight: "26px", color: L.ink2, maxWidth: 480 }}>{sub}</p>
      </td>
    </tr>
  );
}

function Section({ label, tone }: { label: string; tone?: "warn" }) {
  return (
    <tr>
      <td className="px" style={{ padding: "34px 24px 0" }}>
        <div className={`${tone === "warn" ? "wn" : "i2"} ln`} style={{ fontSize: 14, lineHeight: "20px", fontWeight: 600, color: tone === "warn" ? L.warn : L.ink2, paddingBottom: 10, borderBottom: `1px solid ${L.ink}` }}>
          {label}
        </div>
      </td>
    </tr>
  );
}

function OfferRow({ r }: { r: Row }) {
  return (
    <tr>
      <td className="px" style={{ padding: "0 24px" }}>
        <T1 className="ln" style={{ borderBottom: `1px solid ${L.line}` }}>
          <tr>
            <td width={64} valign="top" style={{ padding: "18px 0 20px" }}>
              <span className={r.tier} style={{ fontSize: 30, lineHeight: "30px", fontWeight: 500, letterSpacing: "-0.02em", color: L[r.tier], fontVariantNumeric: "tabular-nums" }}>{r.score}</span>
            </td>
            <td valign="top" style={{ padding: "18px 0 20px" }}>
              <div className="i1" style={{ fontSize: 16, lineHeight: "22px", fontWeight: 600, color: L.ink }}>
                {r.company}
                <span className="i3" style={{ fontWeight: 400, color: L.ink3 }}>{r.place ? ` · ${r.place}` : ""}</span>
              </div>
              <a className="i1 ul" href={r.href} style={{ display: "block", marginTop: 3, fontSize: 15, lineHeight: "21px", color: L.ink, textDecoration: "underline", textDecorationColor: L.lineStrong, textUnderlineOffset: 3 }}>{r.title}</a>
              <div className="i2" style={{ marginTop: 6, fontSize: 15, lineHeight: "22px", color: L.ink2 }}>
                {r.closing ? <strong className="wn" style={{ color: L.warn, fontWeight: 600 }}>{r.closing}. </strong> : null}
                {r.sentence}
              </div>
            </td>
          </tr>
        </T1>
      </td>
    </tr>
  );
}

function Footer({ children }: { children: React.ReactNode }) {
  return (
    <tr>
      <td className="px i3" style={{ padding: "40px 24px 0", fontSize: 13, lineHeight: "20px", color: L.ink3 }}>{children}</td>
    </tr>
  );
}

export function LettreDigest({ d, asset, lab }: { d: Digest; asset: Asset; lab?: boolean }) {
  return (
    <Frame asset={asset} preheader={d.preheader} lab={lab ? LAB_NOTE : undefined}>
      <Head title={d.heading} sub={d.why} aside={d.date[0].toUpperCase() + d.date.slice(1)} />
      {d.soon.length ? <Section label="Clôture bientôt" tone="warn" /> : null}
      {d.soon.map((r) => <OfferRow key={r.href} r={r} />)}
      {d.best.length ? <Section label="Les mieux notées" /> : null}
      {d.best.map((r) => <OfferRow key={r.href} r={r} />)}
      <tr>
        <td className="px" style={{ padding: "32px 24px 0" }}>
          <Btn href={d.cta.href} label={d.cta.label} bg={L.accentSolid} fg={L.accentInk} radius={8} />
        </td>
      </tr>
      <Footer>
        {d.footer.why}{" "}
        <a className="u i2" href={d.footer.settings} style={{ color: L.ink2 }}>Changer le seuil</a>
        {" · "}
        <a className="u i2" href={d.footer.unsubscribe} style={{ color: L.ink2 }}>Ne plus le recevoir</a>
        <br />
        {EDITOR_LINE}
      </Footer>
    </Frame>
  );
}

export function LettreLogin({ l, asset, lab }: { l: Login; asset: Asset; lab?: boolean }) {
  return (
    <Frame asset={asset} preheader={l.preheader} lab={lab ? LAB_NOTE_LOGIN : undefined}>
      <Head title={l.heading} sub={l.why} />
      <tr>
        <td className="px" style={{ padding: "28px 24px 0" }}>
          <div className="i1 ln" style={{ fontSize: 48, lineHeight: "52px", fontWeight: 500, letterSpacing: "0.12em", color: L.ink, fontVariantNumeric: "tabular-nums", padding: "18px 0", borderTop: `1px solid ${L.ink}`, borderBottom: `1px solid ${L.line}` }}>
            {l.code}
          </div>
        </td>
      </tr>
      <tr>
        <td className="px i2" style={{ padding: "18px 24px 0", fontSize: 15, lineHeight: "23px", color: L.ink2 }}>{l.detail}</td>
      </tr>
      <tr>
        <td className="px" style={{ padding: "24px 24px 0" }}>
          <Btn href={l.cta.href} label={l.cta.label} bg={L.accentSolid} fg={L.accentInk} radius={8} />
        </td>
      </tr>
      <Footer>
        {l.footer}
        <br />
        {EDITOR_LINE}
      </Footer>
    </Frame>
  );
}
