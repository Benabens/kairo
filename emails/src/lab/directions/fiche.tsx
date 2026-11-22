/**
 * Direction C · « Fiche » — une carte blanche posée sur un fond neutre, comme un panneau du thème clair de
 * l'app : en-tête au logo complet, pastilles de note par palier, étiquette d'échéance, bouton pleine largeur.
 * Sombre là où le client l'accepte (prefers-color-scheme, Outlook).
 */
import type { Asset } from "../kit";
import { Btn, darkCss, DualImg, FONT, Shell, T, T1 } from "../kit";
import { EDITOR_LINE, LAB_NOTE, LAB_NOTE_LOGIN, type Digest, type Login, type Row } from "../model";

const L = T.light;
const D = T.dark;
const tint = (hex: string, a: number) => `${hex}${Math.round(a * 255).toString(16).padStart(2, "0")}`;

const CSS = darkCss([
  ["cv", `background:${D.canvas}`, "bg"],
  ["cd", `background:${D.panel};border-color:${D.line}`, "bg"],
  ["i1", `color:${D.ink}`, "fg"],
  ["i2", `color:${D.ink2}`, "fg"],
  ["i3", `color:${D.ink3}`, "fg"],
  ["ln", `border-color:${D.line}`, "fg"],
  ["hi", `color:${D.hi};background:${tint(D.hi, 0.14)}`, "fg"],
  ["mid", `color:${D.mid};background:${tint(D.mid, 0.14)}`, "fg"],
  ["low", `color:${D.low};background:${tint(D.low, 0.14)}`, "fg"],
  ["min", `color:${D.min};background:${tint(D.min, 0.14)}`, "fg"],
  ["wn", `color:${D.warn};background:${tint(D.warn, 0.14)}`, "fg"],
  ["code", `background:${D.card};color:${D.ink};border-color:${D.line}`, "bg"],
]);

function Frame(props: { asset: Asset; preheader: string; lab?: string; aside?: string; children: React.ReactNode; foot: React.ReactNode }) {
  return (
    <Shell preheader={props.preheader} scheme="light dark" css={CSS} bodyStyle={{ background: L.canvas, color: L.ink }}>
      <T1 className="cv" style={{ background: L.canvas }}>
        <tr>
          <td align="center" className="cv" style={{ padding: "28px 12px 36px", background: L.canvas }}>
            <T1 width={560} style={{ maxWidth: 560, width: "100%" }}>
              {props.lab ? (
                <tr>
                  <td className="i3" style={{ padding: "0 6px 12px", fontSize: 12, lineHeight: "17px", color: L.ink3 }}>{props.lab}</td>
                </tr>
              ) : null}
              <tr>
                <td className="cd" style={{ background: L.app, border: `1px solid ${L.line}`, borderRadius: 14 }}>
                  <T1>
                    <tr>
                      <td className="px ln" style={{ padding: "18px 28px", borderBottom: `1px solid ${L.line}` }}>
                        <T1>
                          <tr>
                            <td>
                              <DualImg light={props.asset("lockup-accent")} dark={props.asset("lockup-light")} alt="Kairo" width={96} height={27} />
                            </td>
                            <td align="right" className="i3" style={{ fontSize: 13, color: L.ink3 }}>{props.aside}</td>
                          </tr>
                        </T1>
                      </td>
                    </tr>
                    {props.children}
                  </T1>
                </td>
              </tr>
              <tr>
                <td className="i3" align="center" style={{ padding: "20px 24px 0", fontSize: 12.5, lineHeight: "19px", color: L.ink3 }}>{props.foot}</td>
              </tr>
            </T1>
          </td>
        </tr>
      </T1>
    </Shell>
  );
}

function Chip({ cls, color, children }: { cls: string; color: string; children: React.ReactNode }) {
  return (
    <span className={cls} style={{ display: "inline-block", padding: "2px 9px", borderRadius: 999, background: tint(color, 0.1), color, fontSize: 12.5, lineHeight: "18px", fontWeight: 600, whiteSpace: "nowrap" }}>
      {children}
    </span>
  );
}

function OfferRow({ r }: { r: Row }) {
  return (
    <tr>
      <td className="px" style={{ padding: "0 28px" }}>
        <T1 className="ln" style={{ borderBottom: `1px solid ${L.line}` }}>
          <tr>
            <td valign="top" style={{ padding: "16px 0" }}>
              <T1>
                <tr>
                  <td valign="top">
                    <div className="i3" style={{ fontSize: 13, lineHeight: "18px", color: L.ink3 }}>
                      {r.company}{r.place ? ` · ${r.place}` : ""}
                    </div>
                    <a className="i1" href={r.href} style={{ display: "block", marginTop: 2, fontSize: 15, lineHeight: "21px", fontWeight: 600, color: L.ink, textDecoration: "none" }}>{r.title}</a>
                  </td>
                  <td width={52} valign="top" align="right">
                    <Chip cls={r.tier} color={L[r.tier]}>{r.score}</Chip>
                  </td>
                </tr>
              </T1>
              <div className="i2" style={{ marginTop: 6, fontSize: 14, lineHeight: "20px", color: L.ink2 }}>{r.sentence}</div>
              {r.closing ? <div style={{ marginTop: 8 }}><Chip cls="wn" color={L.warn}>{r.closing}</Chip></div> : null}
            </td>
          </tr>
        </T1>
      </td>
    </tr>
  );
}

function Label({ children }: { children: string }) {
  return (
    <tr>
      <td className="px i3" style={{ padding: "22px 28px 0", fontSize: 13, lineHeight: "18px", fontWeight: 600, color: L.ink3 }}>{children}</td>
    </tr>
  );
}

function Intro({ title, sub }: { title: string; sub: string }) {
  return (
    <tr>
      <td className="px" style={{ padding: "24px 28px 0" }}>
        <h1 className="h1 i1" style={{ margin: 0, fontFamily: FONT, fontSize: 22, lineHeight: "28px", fontWeight: 600, letterSpacing: "-0.01em", color: L.ink }}>{title}</h1>
        <p className="i2" style={{ margin: "6px 0 0", fontSize: 15, lineHeight: "22px", color: L.ink2 }}>{sub}</p>
      </td>
    </tr>
  );
}

export function FicheDigest({ d, asset, lab }: { d: Digest; asset: Asset; lab?: boolean }) {
  const foot = (
    <>
      {d.footer.why}{" "}
      <a className="u i2" href={d.footer.settings} style={{ color: L.ink2 }}>Changer le seuil</a>
      {" · "}
      <a className="u i2" href={d.footer.unsubscribe} style={{ color: L.ink2 }}>Ne plus le recevoir</a>
      <br />
      {EDITOR_LINE}
    </>
  );
  return (
    <Frame asset={asset} preheader={d.preheader} lab={lab ? LAB_NOTE : undefined} aside={d.date} foot={foot}>
      <Intro title={d.heading} sub={d.why} />
      {d.soon.length ? <Label>Clôture bientôt</Label> : null}
      {d.soon.map((r) => <OfferRow key={r.href} r={r} />)}
      {d.best.length ? <Label>Les mieux notées</Label> : null}
      {d.best.map((r) => <OfferRow key={r.href} r={r} />)}
      <tr>
        <td className="px" style={{ padding: "22px 28px 26px" }}>
          <Btn href={d.cta.href} label={d.cta.label} bg={L.accentSolid} fg={L.accentInk} radius={999} full />
        </td>
      </tr>
    </Frame>
  );
}

export function FicheLogin({ l, asset, lab }: { l: Login; asset: Asset; lab?: boolean }) {
  const foot = (
    <>
      {l.footer}
      <br />
      {EDITOR_LINE}
    </>
  );
  return (
    <Frame asset={asset} preheader={l.preheader} lab={lab ? LAB_NOTE_LOGIN : undefined} foot={foot}>
      <Intro title={l.heading} sub={l.why} />
      <tr>
        <td className="px" style={{ padding: "20px 28px 0" }}>
          <div className="code" style={{ background: L.inset, border: `1px solid ${L.line}`, borderRadius: 10, padding: "16px 0", textAlign: "center", fontSize: 34, lineHeight: "40px", fontWeight: 600, letterSpacing: "0.18em", color: L.ink, fontVariantNumeric: "tabular-nums" }}>
            {l.code}
          </div>
        </td>
      </tr>
      <tr>
        <td className="px i2" style={{ padding: "16px 28px 0", fontSize: 14, lineHeight: "21px", color: L.ink2 }}>{l.detail}</td>
      </tr>
      <tr>
        <td className="px" style={{ padding: "20px 28px 26px" }}>
          <Btn href={l.cta.href} label={l.cta.label} bg={L.accentSolid} fg={L.accentInk} radius={999} full />
        </td>
      </tr>
    </Frame>
  );
}
