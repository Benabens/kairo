/**
 * Direction A · « Nuit » — l'e-mail est un morceau de l'app : la nuit de Kairo, les rangées de l'Inbox,
 * la pastille de note colorée par palier. Toujours sombre, même dans un client en mode clair.
 */
import type { Asset } from "../kit";
import { Btn, FONT, Shell, T, T1 } from "../kit";
import { EDITOR_LINE, LAB_NOTE, LAB_NOTE_LOGIN, type Digest, type Login, type Row } from "../model";

const C = T.dark;
const tint = (hex: string, a: number) => `${hex}${Math.round(a * 255).toString(16).padStart(2, "0")}`;

const CSS = `
:root{color-scheme:dark;supported-color-schemes:dark}
.row a.t:hover{color:${C.accentBright}!important}
`;

function Frame(props: { asset: Asset; preheader: string; lab?: string; aside?: string; children: React.ReactNode }) {
  return (
    <Shell preheader={props.preheader} scheme="dark" css={CSS} bodyStyle={{ background: C.canvas, color: C.ink }}>
      <T1 style={{ background: C.canvas }}>
        <tr>
          <td align="center" style={{ padding: "28px 12px 40px" }}>
            <T1 width={560} style={{ maxWidth: 560, width: "100%" }}>
              {props.lab ? (
                <tr>
                  <td className="px" style={{ padding: "0 4px 14px", fontSize: 12, lineHeight: "17px", color: C.ink3 }}>{props.lab}</td>
                </tr>
              ) : null}
              <tr>
                <td style={{ background: C.app, border: `1px solid ${C.line}`, borderRadius: 16 }}>
                  <T1>
                    <tr>
                      <td className="px" style={{ padding: "22px 28px 0" }}>
                        <T1>
                          <tr>
                            <td>
                              <img src={props.asset("lockup-periwinkle")} alt="Kairo" width={96} height={27} style={{ display: "block", border: 0 }} />
                            </td>
                            <td align="right" style={{ fontSize: 13, color: C.ink3 }}>{props.aside}</td>
                          </tr>
                        </T1>
                      </td>
                    </tr>
                    {props.children}
                  </T1>
                </td>
              </tr>
            </T1>
          </td>
        </tr>
      </T1>
    </Shell>
  );
}

function OfferRow({ r, last }: { r: Row; last: boolean }) {
  const col = C[r.tier];
  return (
    <tr className="row">
      <td className="px" style={{ padding: "0 28px" }}>
        <T1 style={{ borderBottom: last ? "none" : `1px solid ${C.line}` }}>
          <tr>
            <td width={46} valign="top" style={{ padding: "16px 0" }}>
              <span style={{ display: "inline-block", minWidth: 34, padding: "3px 0", borderRadius: 999, background: tint(col, 0.14), color: col, fontSize: 14, lineHeight: "18px", fontWeight: 600, textAlign: "center", fontVariantNumeric: "tabular-nums" }}>
                {r.score}
              </span>
            </td>
            <td valign="top" style={{ padding: "15px 0 16px" }}>
              <a className="t" href={r.href} style={{ color: C.ink, fontSize: 15, lineHeight: "21px", fontWeight: 500, textDecoration: "none" }}>{r.title}</a>
              <div style={{ fontSize: 13.5, lineHeight: "19px", color: C.ink3, marginTop: 2 }}>
                {r.company}{r.place ? ` · ${r.place}` : ""}
                {r.closing ? <span style={{ color: C.warn, fontWeight: 500 }}> · {r.closing}</span> : null}
              </div>
              <div style={{ fontSize: 14, lineHeight: "20px", color: C.ink2, marginTop: 6 }}>{r.sentence}</div>
            </td>
          </tr>
        </T1>
      </td>
    </tr>
  );
}

function Label({ children, first }: { children: string; first?: boolean }) {
  return (
    <tr>
      <td className="px" style={{ padding: `${first ? 22 : 26}px 28px 0`, fontSize: 13, lineHeight: "18px", fontWeight: 600, color: C.ink2 }}>{children}</td>
    </tr>
  );
}

function Footer({ children }: { children: React.ReactNode }) {
  return (
    <tr>
      <td className="px" style={{ padding: "20px 28px 24px", borderTop: `1px solid ${C.line}`, fontSize: 13, lineHeight: "19px", color: C.ink3 }}>{children}</td>
    </tr>
  );
}

export function NuitDigest({ d, asset, lab }: { d: Digest; asset: Asset; lab?: boolean }) {
  return (
    <Frame asset={asset} preheader={d.preheader} lab={lab ? LAB_NOTE : undefined} aside={d.date}>
      <tr>
        <td className="px" style={{ padding: "26px 28px 0" }}>
          <h1 className="h1" style={{ margin: 0, fontFamily: FONT, fontSize: 26, lineHeight: "32px", fontWeight: 600, letterSpacing: "-0.01em", color: C.ink }}>{d.heading}</h1>
          <p style={{ margin: "8px 0 0", fontSize: 15, lineHeight: "22px", color: C.ink2 }}>{d.why}</p>
        </td>
      </tr>
      {d.soon.length ? <Label first>Clôture bientôt</Label> : null}
      {d.soon.map((r, i) => <OfferRow key={r.href} r={r} last={i === d.soon.length - 1} />)}
      {d.best.length ? <Label first={!d.soon.length}>Les mieux notées</Label> : null}
      {d.best.map((r, i) => <OfferRow key={r.href} r={r} last={i === d.best.length - 1} />)}
      <tr>
        <td className="px" style={{ padding: "8px 28px 28px" }}>
          <Btn href={d.cta.href} label={d.cta.label} bg={C.accentSolid} fg={C.accentInk} radius={999} />
        </td>
      </tr>
      <Footer>
        {d.footer.why}{" "}
        <a className="u" href={d.footer.settings} style={{ color: C.ink2 }}>Changer le seuil</a>
        {" · "}
        <a className="u" href={d.footer.unsubscribe} style={{ color: C.ink2 }}>Ne plus le recevoir</a>
        <br />
        {EDITOR_LINE}
      </Footer>
    </Frame>
  );
}

export function NuitLogin({ l, asset, lab }: { l: Login; asset: Asset; lab?: boolean }) {
  return (
    <Frame asset={asset} preheader={l.preheader} lab={lab ? LAB_NOTE_LOGIN : undefined}>
      <tr>
        <td className="px" style={{ padding: "26px 28px 0" }}>
          <h1 className="h1" style={{ margin: 0, fontFamily: FONT, fontSize: 26, lineHeight: "32px", fontWeight: 600, letterSpacing: "-0.01em", color: C.ink }}>{l.heading}</h1>
          <p style={{ margin: "8px 0 0", fontSize: 15, lineHeight: "22px", color: C.ink2 }}>{l.why}</p>
        </td>
      </tr>
      <tr>
        <td className="px" style={{ padding: "20px 28px 0" }}>
          <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 14, padding: "18px 0", textAlign: "center", fontSize: 34, lineHeight: "40px", fontWeight: 600, letterSpacing: "0.18em", color: C.ink, fontVariantNumeric: "tabular-nums" }}>
            {l.code}
          </div>
        </td>
      </tr>
      <tr>
        <td className="px" style={{ padding: "20px 28px 0" }}>
          <Btn href={l.cta.href} label={l.cta.label} bg={C.accentSolid} fg={C.accentInk} radius={999} />
        </td>
      </tr>
      <tr>
        <td className="px" style={{ padding: "16px 28px 26px", fontSize: 14, lineHeight: "21px", color: C.ink2 }}>{l.detail}</td>
      </tr>
      <Footer>
        {l.footer}
        <br />
        {EDITOR_LINE}
      </Footer>
    </Frame>
  );
}
