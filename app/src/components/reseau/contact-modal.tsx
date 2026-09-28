"use client";

/**
 * Fiche contact — même cadre que la fiche d'offre (`.modal`, colonne
 * principale + colonne méta 264 px, Échap ferme, focus rendu à l'ouvreur,
 * shell `inert`). Colonne principale : organisations (actuelles ET passées,
 * type de lien, citation), offres ouvertes chez elles, faits à garder en tête,
 * interactions, rappels, personnes liées. Méta : dernier échange, rencontre,
 * cadence, coordonnées, groupes, tags.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ScoreBadge, Tile, TitleLink } from "@/components/ui/atoms";
import { isProvisionalScore } from "@/lib/constants";
import { daysSinceContact, freshnessOf, FRESHNESS_LABELS, orderedAffiliations } from "@/lib/reseau/contacts";
import { dayMonth, periodToISO, shortDate } from "@/lib/reseau/dates";
import { offersForContact } from "@/lib/reseau/network-offers";
import { displayPhone } from "@/lib/reseau/phone";
import { periodLabel, relationLabel, relationPhrase } from "@/lib/reseau/relations";
import { FACT_LABELS, INTERACTION_LABELS, ORG_KIND_LABELS, todayIso } from "@/lib/reseau/labels";
import { selectContact, useNetworkState, useNetworkStore } from "@/lib/reseau/store";
import { useAppState, useAppStore } from "@/lib/store";
import type {
  Affiliation,
  Contact,
  ContactDetail,
  FactKind,
  InteractionKind,
  OrgKind,
  RelationKind,
} from "@/lib/reseau/types";
import { FACT_KINDS, INTERACTION_KINDS, ORG_KINDS, RELATION_KINDS } from "@/lib/reseau/types";
import { Avatar, Icon, RelationSelect, Section, useClickOutside } from "./ui";

const CADENCES = [0, 1, 2, 3, 6, 12];

export function ContactModal() {
  const net = useNetworkState();
  const store = useNetworkStore();
  const id = net.openId;
  const open = id !== null;
  const live = selectContact(net, id);
  const shownRef = useRef<Contact | null>(null);
  if (live) shownRef.current = live;
  const c = live ?? shownRef.current;
  const closeRef = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState(false);

  useEffect(() => setEditing(false), [id]);

  // Le focus d'origine est rendu par le store (closeContact) ; ici : focus initial, shell inerte, Échap.
  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const shell = document.querySelector<HTMLElement>(".app");
    if (shell) shell.inert = true;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !(e.target as HTMLElement).closest(".menu")) store.closeContact();
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      // Une autre fenêtre (fiche d'offre, Capture) peut avoir pris le relais : le shell reste inerte.
      if (shell && !document.querySelector(".modal-wrap.open")) shell.inert = false;
    };
  }, [open, store]);

  if (!c) {
    return (
      <>
        <div className="scrim" />
        <div className="modal-wrap" />
      </>
    );
  }

  const detail = net.details[c.id];
  const today = todayIso();
  const head = orderedAffiliations(c).find((a) => a.relation === "current");

  return (
    <>
      <div className={`scrim${open ? " open" : ""}`} onClick={() => store.closeContact()} />
      <div className={`modal-wrap${open ? " open" : ""}`} inert={!open} onClick={(e) => e.target === e.currentTarget && store.closeContact()}>
        <div className="modal r-modal" role="dialog" aria-modal="true" aria-label={`Fiche de ${c.name}`}>
          <div className="modal-head">
            <Avatar contact={c} size="sm" />
            <span className="crumb">
              <span>Réseau</span>
              {head ? (
                <>
                  <span className="slash">/</span>
                  <span className="co">{head.orgName}</span>
                </>
              ) : null}
            </span>
            <div className="grow" />
            <ContactMenu c={c} />
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing((v) => !v)} aria-pressed={editing}>
              <Icon name="pen" size={12} /> {editing ? "Fermer l'édition" : "Modifier"}
            </button>
            <button type="button" className="iconbtn" ref={closeRef} onClick={() => store.closeContact()} aria-label="Fermer (Échap)">
              <Icon name="close" size={16} strokeWidth={2} />
            </button>
          </div>

          <div className="modal-body">
            <div className="m-main">
              <h2 className="m-title">
                {c.name}
                {!c.nameKnown ? <span className="r-flag r-flag-lg">nom à compléter</span> : null}
              </h2>
              <p className="r-subline">
                {[c.title, c.location].filter(Boolean).join(" · ") || "Poste et lieu inconnus"}
              </p>

              {editing ? <IdentityForm c={c} onDone={() => setEditing(false)} /> : null}

              {c.summary && !editing ? (
                <div className="reason r-summary">
                  <Icon name="users" size={14} />
                  <div>
                    <span className="lab">Ce que tu sais</span>
                    {c.summary}
                  </div>
                </div>
              ) : null}

              <Organizations c={c} today={today} />
              <OpenOffers c={c} today={today} />

              {detail === undefined || detail === "loading" ? (
                <p className="block-empty r-loading" role="status">Chargement de la fiche…</p>
              ) : detail === "error" ? (
                <p className="block-empty">
                  Fiche incomplète : faits et interactions illisibles.{" "}
                  <button type="button" className="r-linkbtn" onClick={() => void store.loadDetail(c.id, true)}>
                    Réessayer
                  </button>
                </p>
              ) : (
                <>
                  <Facts c={c} detail={detail} />
                  <Interactions c={c} detail={detail} today={today} />
                  <Reminders c={c} detail={detail} today={today} />
                  <Related detail={detail} />
                </>
              )}
            </div>

            <Meta c={c} today={today} />
          </div>
        </div>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* En-tête : contacter                                                */
/* ------------------------------------------------------------------ */

function ContactMenu({ c }: { c: Contact }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, () => setOpen(false), open);
  const digits = c.phone?.replace(/[^\d]/g, "") ?? "";
  const items = [
    digits ? { label: "WhatsApp", href: `https://wa.me/${digits}` } : null,
    c.phone ? { label: "SMS", href: `sms:${c.phone}` } : null,
    c.phone ? { label: "Appeler", href: `tel:${c.phone}` } : null,
    c.email ? { label: "E-mail", href: `mailto:${c.email}` } : null,
    c.linkedinUrl ? { label: "LinkedIn", href: c.linkedinUrl } : null,
  ].filter((x): x is { label: string; href: string } => x !== null);
  if (items.length === 0) return null;
  return (
    <div className="dd" ref={ref}>
      <button type="button" className="btn btn-ghost btn-sm" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Icon name="message" size={12} /> Contacter
      </button>
      {open ? (
        <div className="menu r-menu-right" role="menu" aria-label={`Contacter ${c.name}`} onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
          {items.map((it) => (
            <a key={it.label} role="menuitem" className="r-menulink" href={it.href} target={it.href.startsWith("http") ? "_blank" : undefined} rel="noreferrer" onClick={() => setOpen(false)}>
              {it.label}
            </a>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Identité (édition)                                                 */
/* ------------------------------------------------------------------ */

function IdentityForm({ c, onDone }: { c: Contact; onDone: () => void }) {
  const store = useNetworkStore();
  const [initial] = useState(() => ({
    firstName: c.firstName ?? "",
    lastName: c.lastName ?? "",
    descriptor: c.descriptor ?? "",
    title: c.title ?? "",
    location: c.location ?? "",
    phone: c.phone ? displayPhone(c.phone) : "",
    email: c.email ?? "",
    linkedinUrl: c.linkedinUrl ?? "",
    birthday: c.birthday ?? "",
    birthdayHasYear: c.birthdayHasYear,
    metAt: c.metAt ?? "",
    metContext: c.metContext ?? "",
    summary: c.summary ?? "",
  }));
  const [f, setF] = useState({
    firstName: c.firstName ?? "",
    lastName: c.lastName ?? "",
    descriptor: c.descriptor ?? "",
    title: c.title ?? "",
    location: c.location ?? "",
    phone: c.phone ? displayPhone(c.phone) : "",
    email: c.email ?? "",
    linkedinUrl: c.linkedinUrl ?? "",
    birthday: c.birthday ?? "",
    birthdayHasYear: c.birthdayHasYear,
    metAt: c.metAt ?? "",
    metContext: c.metContext ?? "",
    summary: c.summary ?? "",
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function save() {
    if (!f.firstName.trim() && !f.descriptor.trim()) {
      toast.error("Un prénom ou un descripteur est nécessaire.");
      return;
    }
    // Seuls les champs modifiés partent : un numéro jamais touché n'est jamais renormalisé.
    const changed = Object.fromEntries(
      (Object.keys(f) as (keyof typeof f)[]).filter((k) => f[k] !== initial[k]).map((k) => [k, k === "birthday" ? f.birthday || null : f[k]]),
    );
    if (Object.keys(changed).length === 0) return onDone();
    setBusy(true);
    const r = await store.updateContact(c.id, changed);
    setBusy(false);
    if (r.ok) {
      toast.success("Fiche enregistrée.");
      onDone();
    }
  }

  const field = (k: keyof typeof f, label: string, opts: { type?: string; placeholder?: string } = {}) => (
    <label className="r-field">
      <span>{label}</span>
      <input className="field-in" type={opts.type ?? "text"} value={String(f[k])} placeholder={opts.placeholder} onChange={set(k)} />
    </label>
  );

  return (
    <form
      className="r-form r-identity"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="r-grid">
        {field("firstName", "Prénom")}
        {field("lastName", "Nom")}
        {field("descriptor", "Descripteur (sans nom)", { placeholder: "Recruteuse Pictet du forum" })}
        {field("title", "Poste actuel")}
        {field("location", "Lieu")}
        {field("phone", "Téléphone", { type: "tel" })}
        {field("email", "E-mail", { type: "email" })}
        {field("linkedinUrl", "LinkedIn", { placeholder: "linkedin.com/in/…" })}
        <label className="r-field">
          <span>Anniversaire</span>
          <input className="field-in" type="date" value={f.birthday} onChange={set("birthday")} />
        </label>
        <label className="r-check">
          <input type="checkbox" checked={f.birthdayHasYear} onChange={(e) => setF({ ...f, birthdayHasYear: e.target.checked })} />
          Année de naissance connue
        </label>
        {field("metAt", "Rencontré·e", { placeholder: "Au forum EPFL" })}
        {field("metContext", "Contexte de la rencontre")}
      </div>
      <label className="r-field">
        <span>Ce que tu sais</span>
        <textarea className="field-in" rows={3} value={f.summary} onChange={set("summary")} />
      </label>
      <div className="r-formbar">
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
          {busy ? "Enregistrement…" : "Enregistrer"}
        </button>
        <button type="button" className="btn btn-subtle btn-sm" onClick={onDone}>
          Annuler
        </button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Organisations                                                      */
/* ------------------------------------------------------------------ */

function Organizations({ c, today }: { c: Contact; today: string }) {
  const [adding, setAdding] = useState(false);
  const list = orderedAffiliations(c);
  return (
    <Section
      title="Organisations"
      id="r-orgs"
      action={
        <button type="button" className="r-linkbtn" onClick={() => setAdding((v) => !v)} aria-expanded={adding}>
          {adding ? "Annuler" : "Ajouter"}
        </button>
      }
    >
      {list.length === 0 && !adding ? <p className="block-empty">Aucune organisation : ajoute son employeur, son école, son club.</p> : null}
      <ul className="r-orgs">
        {list.map((a) => (
          <OrgRow key={a.linkId} a={a} today={today} />
        ))}
      </ul>
      {adding ? <AddOrg c={c} onDone={() => setAdding(false)} /> : null}
    </Section>
  );
}

function OrgRow({ a, today }: { a: Affiliation; today: string }) {
  const store = useNetworkStore();
  const [busy, setBusy] = useState(false);
  const period = periodLabel(a);
  // La puce dit déjà le type de lien : la ligne ne donne que poste, période, nature.
  const meta = [a.role, period, a.orgKind !== "entreprise" ? ORG_KIND_LABELS[a.orgKind] : null].filter(Boolean).join(" · ");
  async function act(p: Promise<{ ok: boolean }>, msg: string) {
    setBusy(true);
    const r = await p;
    setBusy(false);
    if (r.ok) toast.success(msg);
  }
  return (
    <li className={`r-org${a.relation === "past" ? " past" : ""}`}>
      <Tile company={a.orgName} size={24} />
      <div className="r-org-body">
        <div className="r-org-name">
          {a.orgName}
          <RelationSelect
            id={`rel-${a.linkId}`}
            label={`Lien avec ${a.orgName}`}
            value={a.relation}
            orgKind={a.orgKind}
            disabled={busy}
            onChange={(v) =>
              v &&
              void act(
                store.updateAffiliation(a.linkId, { relation: v, ...(v === "past" && !a.endDate ? { endDate: today } : {}) }),
                "Lien mis à jour.",
              )
            }
          />
          {a.isPrimary && a.relation === "current" ? <span className="net-tag">poste principal</span> : null}
        </div>
        {meta ? <div className="r-org-meta">{meta}</div> : null}
        {a.evidence ? <blockquote className="r-quote">« {a.evidence} »</blockquote> : null}
      </div>
      <div className="r-org-acts">
        <button
          type="button"
          className="iconbtn r-x"
          disabled={busy}
          aria-label={`Retirer le lien avec ${a.orgName}`}
          title="Retirer ce lien (l'organisation reste)"
          onClick={() => void act(store.removeAffiliation(a.linkId), `Lien avec ${a.orgName} retiré.`)}
        >
          <Icon name="close" size={13} strokeWidth={2} />
        </button>
      </div>
    </li>
  );
}

function AddOrg({ c, onDone }: { c: Contact; onDone: () => void }) {
  const net = useNetworkState();
  const store = useNetworkStore();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<OrgKind>("entreprise");
  const [relation, setRelation] = useState<RelationKind>("current");
  const [role, setRole] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [busy, setBusy] = useState(false);
  const known = net.organizations.find((o) => o.name.toLowerCase() === name.trim().toLowerCase()) ?? null;
  async function submit() {
    if (!name.trim()) return;
    setBusy(true);
    const r = await store.addAffiliation(c.id, {
      orgId: known?.id ?? null,
      orgName: name.trim(),
      orgKind: known?.kind ?? kind,
      relation,
      role: role || null,
      startDate: periodToISO(start),
      endDate: periodToISO(end),
    });
    setBusy(false);
    if (r.ok) {
      toast.success(`${name.trim()} ajouté à la fiche.`);
      onDone();
    }
  }
  return (
    <form
      className="r-form"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="r-grid">
        <label className="r-field">
          <span>Organisation</span>
          <input className="field-in" list="r-org-names" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Société Générale" />
          <datalist id="r-org-names">
            {net.organizations.map((o) => (
              <option key={o.id} value={o.name} />
            ))}
          </datalist>
        </label>
        <label className="r-field">
          <span>Lien</span>
          <select className="field-in" value={relation} onChange={(e) => setRelation(e.target.value as RelationKind)}>
            {RELATION_KINDS.map((k) => (
              <option key={k} value={k}>
                {relationLabel(k, known?.kind ?? kind)}
              </option>
            ))}
          </select>
        </label>
        {!known ? (
          <label className="r-field">
            <span>Type</span>
            <select className="field-in" value={kind} onChange={(e) => setKind(e.target.value as OrgKind)}>
              {ORG_KINDS.map((k) => (
                <option key={k} value={k}>
                  {ORG_KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="r-field">
          <span>Poste</span>
          <input className="field-in" value={role} onChange={(e) => setRole(e.target.value)} placeholder="Analyste" />
        </label>
        <label className="r-field">
          <span>Début</span>
          <input className="field-in" type="month" value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label className="r-field">
          <span>Fin</span>
          <input className="field-in" type="month" value={end} onChange={(e) => setEnd(e.target.value)} />
        </label>
      </div>
      <div className="r-formbar">
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !name.trim()}>
          Ajouter
        </button>
        <span className="r-hint">{known ? "Organisation existante réutilisée." : name.trim() ? "Nouvelle organisation." : ""}</span>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Offres ouvertes chez ses organisations                             */
/* ------------------------------------------------------------------ */

function OpenOffers({ c, today }: { c: Contact; today: string }) {
  const net = useNetworkState();
  const state = useAppState();
  const app = useAppStore();
  const store = useNetworkStore();
  const list = useMemo(() => offersForContact(net.links, c.id, state.opportunities), [net.links, c.id, state.opportunities]);
  const hasCompany = c.affiliations.some((a) => a.orgKind === "entreprise");
  if (!net.linksAvailable || (!hasCompany && list.length === 0)) return null;
  const shown = list.slice(0, 6);
  return (
    <Section title="Offres ouvertes chez ses organisations" id="r-offers">
      {shown.length === 0 ? (
        <p className="block-empty">
          Aucune offre ouverte rapprochée. Une entreprise écrite autrement dans une offre se relie depuis la fiche de l&apos;offre : « Lier à une organisation ».
        </p>
      ) : (
        <div className="agenda r-agenda">
          {shown.map(({ opportunity: o, organizationName, relation }) => {
            const open = () => {
              store.closeContact();
              app.openDrawer(o.id);
            };
            return (
              <div key={o.id} className="ag-row ag-row-sm r-offer" tabIndex={0} onClick={open} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && e.target === e.currentTarget && (e.preventDefault(), open())}>
                <Tile company={o.company} size={24} />
                <div className="ag-body">
                  <div className="ag-title">
                    <TitleLink url={o.url}>{o.title}</TitleLink>
                  </div>
                  <div className="ag-meta">
                    {organizationName}
                    <span className="sep">·</span>
                    {relationPhrase({ relation, role: null, startDate: null, endDate: null }, today)}
                    {o.deadline ? (
                      <>
                        <span className="sep">·</span>
                        avant le {shortDate(o.deadline, today)}
                      </>
                    ) : null}
                  </div>
                </div>
                <ScoreBadge score={o.score} provisional={isProvisionalScore(o)} />
              </div>
            );
          })}
          {list.length > shown.length ? <p className="r-hint r-more">+ {list.length - shown.length} autres offres ouvertes</p> : null}
        </div>
      )}
    </Section>
  );
}

/* ------------------------------------------------------------------ */
/* Faits                                                              */
/* ------------------------------------------------------------------ */

function Facts({ c, detail }: { c: Contact; detail: ContactDetail }) {
  const store = useNetworkStore();
  const [kind, setKind] = useState<FactKind>("topic");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  async function add() {
    if (!text.trim()) return;
    setBusy(true);
    const r = await store.addFact(c.id, kind, text);
    setBusy(false);
    if (r.ok) setText("");
  }
  return (
    <Section title="À garder en tête" id="r-facts">
      {detail.facts.length === 0 ? <p className="block-empty">Rien encore : un sujet, une préférence, une private joke.</p> : null}
      <ul className="r-facts">
        {detail.facts.map((f) => (
          <li key={f.id} className="r-fact">
            <span className={`r-kind r-kind-${f.kind}`}>{FACT_LABELS[f.kind]}</span>
            <span className="r-fact-text">{f.content}</span>
            <button type="button" className="iconbtn r-x" aria-label="Supprimer ce fait" onClick={() => void store.deleteFact(c.id, f.id)}>
              <Icon name="close" size={12} strokeWidth={2} />
            </button>
          </li>
        ))}
      </ul>
      <form
        className="r-inline"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <select className="field-in net-select" aria-label="Type de fait" value={kind} onChange={(e) => setKind(e.target.value as FactKind)}>
          {FACT_KINDS.map((k) => (
            <option key={k} value={k}>
              {FACT_LABELS[k]}
            </option>
          ))}
        </select>
        <input className="field-in" aria-label="Nouveau fait" placeholder="Ajouter un fait…" value={text} onChange={(e) => setText(e.target.value)} />
        <button type="submit" className="btn btn-ghost btn-sm" disabled={busy || !text.trim()}>
          Ajouter
        </button>
      </form>
    </Section>
  );
}

/* ------------------------------------------------------------------ */
/* Interactions                                                       */
/* ------------------------------------------------------------------ */

function Interactions({ c, detail, today }: { c: Contact; detail: ContactDetail; today: string }) {
  const store = useNetworkStore();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<InteractionKind>("message");
  const [date, setDate] = useState(today);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [busy, setBusy] = useState(false);
  async function add() {
    setBusy(true);
    const r = await store.addInteraction(c.id, { kind, title: title || INTERACTION_LABELS[kind], content, happenedAt: date });
    setBusy(false);
    if (r.ok) {
      setTitle("");
      setContent("");
      setOpen(false);
    }
  }
  return (
    <Section
      title="Interactions"
      id="r-inter"
      action={
        <button type="button" className="r-linkbtn" data-add-interaction onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {open ? "Annuler" : "Noter une interaction"}
        </button>
      }
    >
      {open ? (
        <form
          className="r-form"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <div className="r-grid">
            <label className="r-field">
              <span>Type</span>
              <select className="field-in" value={kind} onChange={(e) => setKind(e.target.value as InteractionKind)}>
                {INTERACTION_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {INTERACTION_LABELS[k]}
                  </option>
                ))}
              </select>
            </label>
            <label className="r-field">
              <span>Date</span>
              <input className="field-in" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
            </label>
            <label className="r-field r-span2">
              <span>Titre</span>
              <input className="field-in" autoFocus value={title} placeholder={INTERACTION_LABELS[kind]} onChange={(e) => setTitle(e.target.value)} />
            </label>
          </div>
          <label className="r-field">
            <span>Ce qui s&apos;est dit</span>
            <textarea className="field-in" rows={3} value={content} onChange={(e) => setContent(e.target.value)} />
          </label>
          <div className="r-formbar">
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
              Enregistrer
            </button>
            <span className="r-hint">{kind === "note" ? "Une note ne change pas le dernier échange." : "Met à jour le dernier échange."}</span>
          </div>
        </form>
      ) : null}
      {detail.interactions.length === 0 ? (
        <p className="block-empty">Aucune interaction notée.</p>
      ) : (
        <div className="timeline">
          {detail.interactions.map((i, n) => (
            <div key={i.id} className={`tl-event r-tl${n === 0 ? " fresh" : ""}`}>
              <b>{i.title ?? INTERACTION_LABELS[i.kind]}</b>
              <time dateTime={i.happenedAt}>
                {shortDate(i.happenedAt, today)} · {INTERACTION_LABELS[i.kind]}
              </time>
              <button type="button" className="iconbtn r-x r-tl-x" aria-label="Supprimer cette interaction" onClick={() => void store.deleteInteraction(c.id, i.id)}>
                <Icon name="close" size={12} strokeWidth={2} />
              </button>
              {i.content ? <p>{i.content}</p> : null}
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}

/* ------------------------------------------------------------------ */
/* Rappels                                                            */
/* ------------------------------------------------------------------ */

function Reminders({ c, detail, today }: { c: Contact; detail: ContactDetail; today: string }) {
  const store = useNetworkStore();
  const [date, setDate] = useState("");
  const [angle, setAngle] = useState("");
  const pending = detail.reminders.filter((r) => r.status === "pending");
  async function add() {
    if (!date) return;
    const r = await store.createReminder(c.id, { kind: "follow_up", dueDate: date, angle: angle || null });
    if (r.ok) {
      setDate("");
      setAngle("");
      toast.success(`Rappel posé pour le ${shortDate(date, today)}.`);
    }
  }
  return (
    <Section title="Rappels" id="r-rem">
      {pending.length === 0 ? <p className="block-empty">Aucun rappel en attente.</p> : null}
      <ul className="r-rems">
        {pending.map((r) => (
          <li key={r.id} className="r-rem">
            <span className="mono r-rem-date">{r.dueDate ? shortDate(r.dueDate, today) : "sans date"}</span>
            <span className="r-fact-text">{r.angle ?? (r.kind === "birthday" ? "Anniversaire" : "Relance")}</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void store.setReminderStatus(r.id, "done", c.id)}>
              Fait
            </button>
            <button type="button" className="btn btn-subtle btn-sm" onClick={() => void store.snoozeReminder(r.id, c.id)}>
              Demain
            </button>
          </li>
        ))}
      </ul>
      <form
        className="r-inline"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <input className="field-in r-date" type="date" aria-label="Date du rappel" min={today} value={date} onChange={(e) => setDate(e.target.value)} />
        <input className="field-in" aria-label="Pourquoi" placeholder="Pourquoi le relancer…" value={angle} onChange={(e) => setAngle(e.target.value)} />
        <button type="submit" className="btn btn-ghost btn-sm" disabled={!date}>
          Poser
        </button>
      </form>
    </Section>
  );
}

function Related({ detail }: { detail: ContactDetail }) {
  const store = useNetworkStore();
  const net = useNetworkState();
  if (detail.related.length === 0) return null;
  return (
    <Section title="Personnes liées" id="r-related">
      <ul className="r-related">
        {detail.related.map((r) => (
          <li key={r.personId}>
            <button type="button" className="r-linkbtn" onClick={() => store.openContact(r.personId)}>
              {selectContact(net, r.personId)?.name ?? r.name}
            </button>
            {r.how ? <span className="r-hint"> · {r.how}</span> : null}
          </li>
        ))}
      </ul>
    </Section>
  );
}

/* ------------------------------------------------------------------ */
/* Colonne méta                                                       */
/* ------------------------------------------------------------------ */

function Meta({ c, today }: { c: Contact; today: string }) {
  const net = useNetworkState();
  const store = useNetworkStore();
  const router = useRouter();
  const days = daysSinceContact(c, today);
  const fresh = freshnessOf(days);
  const [tag, setTag] = useState("");
  const met = [c.metAt, c.metContext].filter(Boolean).join(" — ");

  function setTags(tags: string[]) {
    void store.updateContact(c.id, { tags });
  }

  return (
    <aside className="m-meta r-meta">
      <div className={`m-score r-fresh r-${fresh}`}>
        <span className="big">{days === null ? "—" : days}</span>
        <span className="r-fresh-lab">
          {days === null ? "jamais contacté" : `jour${days > 1 ? "s" : ""} depuis le dernier échange`}
          <b>{FRESHNESS_LABELS[fresh]}</b>
        </span>
      </div>
      <div className="m-props">
        <div className="m-prop">
          <label>Rencontré·e</label>
          <span className="val r-wrap">{met ? `${met}${c.metOn ? ` · ${shortDate(c.metOn, today)}` : ""}` : "—"}</span>
        </div>
        <div className="m-prop">
          <label htmlFor={`cad-${c.id}`}>Cadence</label>
          <span className="val">
            <select
              id={`cad-${c.id}`}
              className="field-in net-select r-cadence"
              value={c.followUpEveryMonths ?? 0}
              onChange={(e) => void store.updateContact(c.id, { followUpEveryMonths: Number(e.target.value) || null })}
            >
              {CADENCES.map((m) => (
                <option key={m} value={m}>
                  {m === 0 ? "Aucune" : m === 1 ? "Tous les mois" : `Tous les ${m} mois`}
                </option>
              ))}
            </select>
          </span>
        </div>
        {c.birthday ? (
          <div className="m-prop">
            <label>Anniversaire</label>
            <span className="val">{dayMonth(c.birthday, c.birthdayHasYear)}</span>
          </div>
        ) : null}
        {c.phone ? (
          <div className="m-prop">
            <label>Téléphone</label>
            <span className="val mono">{c.phone.startsWith("+") ? displayPhone(c.phone) : c.phone}</span>
          </div>
        ) : null}
        {c.email ? (
          <div className="m-prop">
            <label>E-mail</label>
            <span className="val r-wrap">
              <a className="tlink" href={`mailto:${c.email}`}>
                {c.email}
              </a>
            </span>
          </div>
        ) : null}
        {c.location ? (
          <div className="m-prop">
            <label>Lieu</label>
            <span className="val">{c.location}</span>
          </div>
        ) : null}
      </div>

      {net.groupsAvailable ? <GroupsPicker c={c} /> : null}

      <div className="r-meta-sect">
        <h4>Tags</h4>
        <div className="taglist">
          {c.tags.map((t) => (
            <span key={t} className="tag">
              {t}
              <button type="button" aria-label={`Retirer le tag ${t}`} onClick={() => setTags(c.tags.filter((x) => x !== t))}>
                <Icon name="close" size={10} strokeWidth={2.4} />
              </button>
            </span>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const v = tag.trim().toLowerCase();
            if (v && !c.tags.includes(v)) setTags([...c.tags, v]);
            setTag("");
          }}
        >
          <input className="field-in r-tagin" aria-label="Ajouter un tag" placeholder="Ajouter un tag…" value={tag} onChange={(e) => setTag(e.target.value)} />
        </form>
      </div>

      <div className="m-actions">
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => document.querySelector<HTMLButtonElement>("[data-add-interaction]")?.click()}
        >
          Noter une interaction
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => {
            store.closeContact();
            router.push(`/capture?text=${encodeURIComponent(`${c.name} : `)}`);
          }}
        >
          Capture sur ce contact
        </button>
      </div>
      <div className="m-hint">
        <span className="kbd">Échap</span> fermer
      </div>
    </aside>
  );
}

function GroupsPicker({ c }: { c: Contact }) {
  const net = useNetworkState();
  const store = useNetworkStore();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, () => setOpen(false), open);
  const mine = net.groups.filter((g) => c.groupIds.includes(g.id));
  async function toggle(id: string, member: boolean) {
    setBusy(id);
    await store.setMembership(id, c.id, member);
    setBusy(null);
  }
  async function create() {
    if (!name.trim()) return;
    setBusy("new");
    const r = await store.createGroup(name.trim(), [c.id]);
    setBusy(null);
    if (r.ok) setName("");
  }
  return (
    <div className="r-meta-sect" ref={ref}>
      <h4>
        Groupes
        <button type="button" className="r-linkbtn" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? "Fermer" : "Gérer"}
        </button>
      </h4>
      {mine.length === 0 && !open ? <p className="r-hint">Dans aucun groupe.</p> : null}
      <div className="taglist">
        {mine.map((g) => (
          <span key={g.id} className="tag r-gchip" style={{ "--gt": `var(--grp-${g.tone})` } as CSSProperties}>
            {g.name}
          </span>
        ))}
      </div>
      {open ? (
        <div className="r-gpick">
          {net.groups.map((g) => {
            const member = c.groupIds.includes(g.id);
            return (
              <label key={g.id} className={`r-pick${member ? " on" : ""}`}>
                <input type="checkbox" checked={member} disabled={busy === g.id} onChange={() => void toggle(g.id, !member)} />
                <span className="r-gdot" style={{ "--tc": `var(--grp-${g.tone})` } as CSSProperties} aria-hidden="true" />
                {g.name}
              </label>
            );
          })}
          <form
            className="r-inline"
            onSubmit={(e) => {
              e.preventDefault();
              void create();
            }}
          >
            <input className="field-in" aria-label="Nouveau groupe" placeholder="Nouveau groupe…" maxLength={48} value={name} onChange={(e) => setName(e.target.value)} />
            <button type="submit" className="btn btn-ghost btn-sm" disabled={!name.trim() || busy === "new"}>
              Créer
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
