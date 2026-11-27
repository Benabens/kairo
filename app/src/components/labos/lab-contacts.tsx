"use client";

/**
 * Labos › Écrire à un labo (CONTEXT.md : demande à un labo, responsable de labo) — la personne
 * ajoute le ou la responsable d'un labo qu'elle a trouvé ; Kairo lit ses publications récentes
 * (OpenAlex, par l'identifiant qu'elle colle) et écrit un premier e-mail court, vérifié par le
 * code. Rien ne part : elle copie, ou ouvre sa messagerie. La demande est une carte du Pipeline
 * (offre privée `lab_request`) ; la relance est une échéance qu'elle date elle-même.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { agendaToday } from "@/components/agenda/use-agenda";
import { OfferLink } from "@/components/ui/offer-link";
import {
  addLabContact,
  addLabContactToReseau,
  removeLabContact,
  requestLabDraft,
  requestLabPapers,
} from "@/lib/labs/actions";
import {
  DRAFT_ERROR_LABEL,
  draftsOpen,
  labPending,
  labState,
  mailtoHref,
  MAX_PAPERS,
  PAPERS_ERROR_LABEL,
  type LabContact,
  type LabContactRaw,
  type LabField,
} from "@/lib/labs/contact";
import type { LabRead } from "@/lib/labs/db";
import { useAppState, useAppStore } from "@/lib/store";
import { read as readLecture } from "@/lib/read";

const POLL_MS = 4000;
const POLL_MAX_MS = 5 * 60_000;

const EMPTY: LabContactRaw = {
  firstName: "",
  lastName: "",
  labName: "",
  institution: "",
  pageUrl: "",
  email: "",
  authorRef: "",
  period: "",
  language: "fr",
};

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${what} copié : colle-le où tu veux, rien n'est envoyé.`);
  } catch {
    toast.error("Copie refusée par le navigateur. Réessaie, onglet au premier plan.");
  }
}

export function LabContacts({ read: initial }: { read: LabRead }) {
  const [read, setRead] = useState<LabRead>(initial);
  const [adding, setAdding] = useState(false);
  const contacts = useMemo(() => ("contacts" in read ? read.contacts : []), [read]);
  const pending = labPending(contacts);
  const since = useRef<number | null>(null);

  async function refresh() {
    const next = await readLecture("lab-contacts");
    if ("contacts" in next) setRead(next);
  }

  // Revenu sur l'onglet : la base a pu changer depuis le chargement de la page (ajout, worker).
  useEffect(() => {
    void refresh();
  }, []);

  // Ce qui attend le worker : la base est relue toutes les 4 s, cinq minutes au plus.
  useEffect(() => {
    if (!pending) {
      since.current = null;
      return;
    }
    since.current ??= Date.now();
    const timer = window.setInterval(() => {
      if (since.current !== null && Date.now() - since.current > POLL_MAX_MS) {
        window.clearInterval(timer);
        return;
      }
      void refresh();
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [pending]);

  function replace(contact: LabContact) {
    setRead((r) => ("contacts" in r ? { contacts: r.contacts.some((c) => c.id === contact.id) ? r.contacts.map((c) => (c.id === contact.id ? contact : c)) : [contact, ...r.contacts] } : r));
  }

  if ("error" in read) {
    return (
      <div className="panel ent-empty" role={read.error === "failed" ? "alert" : undefined}>
        <p>
          <b>{read.error === "missing" ? "« Écrire à un labo » n'est pas encore ouvert." : "Tes responsables de labo n'ont pas pu être lus."}</b>
        </p>
        <p>{read.error === "missing" ? "La fonction arrive avec la prochaine mise à jour de Kairo." : "Recharge la page dans un instant."}</p>
      </div>
    );
  }

  return (
    <section className="lc" aria-label="Écrire à un labo">
      <div className="lc-intro">
        <p>
          Tu as trouvé un labo qui t&apos;intéresse ? Ajoute son ou sa responsable : Kairo lit ses publications récentes et t&apos;écrit un premier e-mail
          court. Tu le relis et tu l&apos;envoies toi-même — rien ne part sans toi.
        </p>
        {!adding ? (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setAdding(true)}>
            Ajouter un responsable
          </button>
        ) : null}
      </div>

      {adding ? (
        <LabContactForm
          onCancel={() => setAdding(false)}
          onAdded={(contact) => {
            replace(contact);
            setAdding(false);
          }}
        />
      ) : null}

      {contacts.length === 0 && !adding ? (
        <div className="panel ent-empty">
          <p>
            <b>Aucun responsable de labo pour l&apos;instant.</b>
          </p>
          <p>Kairo ne cherche jamais de noms lui-même : ajoute la personne que tu as trouvée sur la page de son labo.</p>
        </div>
      ) : null}

      <ol className="lc-list">
        {contacts.map((c) => (
          <LabCard key={c.id} contact={c} onChanged={refresh} onRemoved={() => setRead((r) => ("contacts" in r ? { contacts: r.contacts.filter((x) => x.id !== c.id) } : r))} />
        ))}
      </ol>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Ajouter un responsable                                              */
/* ------------------------------------------------------------------ */
function LabContactForm({ onCancel, onAdded }: { onCancel: () => void; onAdded: (c: LabContact) => void }) {
  const store = useAppStore();
  const [raw, setRaw] = useState<LabContactRaw>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<LabField, string>>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: LabField) => (e: React.ChangeEvent<HTMLInputElement>) => setRaw((r) => ({ ...r, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await addLabContact(raw);
    setBusy(false);
    if (!r.ok) {
      setErrors(r.errors ?? {});
      toast.error(r.error);
      return;
    }
    if (r.added) store.absorbAdded(r.added);
    toast.success("Responsable ajouté : sa demande est au Pipeline, dans « Repéré ».");
    onAdded(r.contact);
  }

  const field = (k: LabField, label: string, opts: { help?: string; type?: string; placeholder?: string; required?: boolean; wide?: boolean } = {}) => (
    <label className={`lc-field${opts.wide ? " is-wide" : ""}`}>
      <span className="lc-label">
        {label}
        {opts.required ? null : <i> · facultatif</i>}
      </span>
      <input
        className="field-in"
        type={opts.type ?? "text"}
        value={raw[k]}
        onChange={set(k)}
        placeholder={opts.placeholder}
        required={opts.required}
        aria-invalid={errors[k] ? true : undefined}
        aria-describedby={errors[k] ? `lc-err-${k}` : undefined}
      />
      {errors[k] ? (
        <span className="lc-err" id={`lc-err-${k}`}>
          {errors[k]}
        </span>
      ) : opts.help ? (
        <span className="lc-help">{opts.help}</span>
      ) : null}
    </label>
  );

  return (
    <form className="panel lc-form" onSubmit={submit} noValidate>
      <div className="lc-grid">
        {field("firstName", "Prénom", { required: true })}
        {field("lastName", "Nom", { required: true })}
        {field("labName", "Labo", { placeholder: "Le nom affiché sur sa page" })}
        {field("institution", "Établissement", { required: true, placeholder: "EPFL" })}
        {field("pageUrl", "Page du labo ou du responsable", { required: true, type: "url", placeholder: "https://", wide: true })}
        {field("email", "E-mail", { type: "email", help: "Pour ouvrir le brouillon dans ta messagerie, et reconnaître sa réponse dans Courrier (de cette adresse seulement)." })}
        {field("authorRef", "ORCID ou OpenAlex", {
          placeholder: "0000-0002-1825-0097",
          help: "Sans lui, pas de publications : Kairo ne cherche jamais un chercheur par son nom.",
        })}
        {field("period", "Période souhaitée", { placeholder: "juin à août 2027", help: "Le brouillon demande exactement cette période." })}
        <div className="lc-field">
          <span className="lc-label">Langue de l&apos;e-mail</span>
          <div className="seg" role="group" aria-label="Langue de l'e-mail">
            {(["fr", "en"] as const).map((l) => (
              <button key={l} type="button" className={raw.language === l ? "on" : undefined} aria-pressed={raw.language === l} onClick={() => setRaw((r) => ({ ...r, language: l }))}>
                {l === "fr" ? "Français" : "Anglais"}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="lc-actions">
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
          {busy ? "Ajout…" : "Ajouter"}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel} disabled={busy}>
          Annuler
        </button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Une demande                                                         */
/* ------------------------------------------------------------------ */
function LabCard({ contact: c, onChanged, onRemoved }: { contact: LabContact; onChanged: () => Promise<void>; onRemoved: () => void }) {
  const state = useAppState();
  const store = useAppStore();
  const today = agendaToday();
  const phase = labState(c);
  const latest = c.drafts[0] ?? null;
  const [chosen, setChosen] = useState<string[]>(() => latest?.papers.filter((w) => c.papers.some((p) => p.workId === w)) ?? []);
  const [busy, setBusy] = useState(false);
  const [relance, setRelance] = useState("");
  const app = c.opportunityId ? state.applications[c.opportunityId] : undefined;
  const followUps = (state.echeances ?? []).filter((e) => e.sourceKey?.startsWith(`lab:${c.id}:`) && !e.doneAt);
  const name = `${c.firstName} ${c.lastName}`;
  const canDraft = draftsOpen(state.owner, process.env.NEXT_PUBLIC_KAIRO_LAB_PUBLIC);

  async function act(run: () => Promise<{ ok: true } | { ok: false; error: string }>, done: string) {
    setBusy(true);
    const r = await run();
    setBusy(false);
    if (!r.ok) {
      toast.error(r.error);
      return;
    }
    toast.success(done);
    await onChanged();
  }

  function toggle(workId: string) {
    setChosen((list) => (list.includes(workId) ? list.filter((w) => w !== workId) : list.length < MAX_PAPERS ? [...list, workId] : list));
  }

  function planRelance() {
    if (!relance) return;
    const e = store.addEcheance({
      kind: "relance",
      title: `Relancer ${name}`,
      company: c.institution,
      applicationId: app?.id ?? null,
      timing: "at",
      precision: "day",
      dueDay: relance,
      dueAt: null,
      durationMin: null,
      planDay: null,
      platform: null,
      language: null,
      link: c.pageUrl,
      note: null,
      source: "manual",
      sourceKey: `lab:${c.id}:${relance}`,
      quote: null,
    });
    if (!e) {
      toast.error("Les échéances ne sont pas disponibles ici pour l'instant : ajoute la relance depuis la page Échéances.");
      return;
    }
    setRelance("");
    toast.success("Relance ajoutée à tes échéances.");
  }

  return (
    <li className="panel lc-card">
      <header className="lc-head">
        <div className="lc-who">
          <b>{name}</b>
          <span>
            {c.labName ? <>{c.labName} · </> : null}
            {c.institution}
            {c.period ? <> · {c.period}</> : null}
          </span>
        </div>
        <div className="lc-links">
          <a className="tlink-btn" href={c.pageUrl} target="_blank" rel="noopener noreferrer">
            Page du labo
          </a>
          {c.opportunityId ? (
            <OfferLink id={c.opportunityId} className="tlink-btn">
              Carte au Pipeline
            </OfferLink>
          ) : null}
        </div>
      </header>

      <div className="lc-step">
        <h3>Ses publications</h3>
        {phase === "no_author" ? (
          <p className="lc-help">{PAPERS_ERROR_LABEL.no_author}</p>
        ) : c.papersRequestedAt ? (
          <p className="lc-wait" role="status">
            Lecture de ses publications dans OpenAlex…
          </p>
        ) : c.papers.length === 0 ? (
          <div className="lc-row">
            {c.papersError ? <p className="lc-err">{PAPERS_ERROR_LABEL[c.papersError]}</p> : <p className="lc-help">Ses dernières publications, lues dans OpenAlex (données ouvertes).</p>}
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => act(() => requestLabPapers(c.id), "Lecture demandée.")}>
              {c.papersError ? "Réessayer" : "Lire ses publications"}
            </button>
          </div>
        ) : (
          <>
            <p className="lc-help">
              Coche celles qui t&apos;intéressent vraiment, {MAX_PAPERS} au plus : le brouillon les cite par leur titre exact.{" "}
              <button type="button" className="tlink-btn" disabled={busy} onClick={() => act(() => requestLabPapers(c.id), "Relecture demandée.")}>
                Relire
              </button>
            </p>
            <ul className="lc-papers">
              {c.papers.map((p) => {
                const on = chosen.includes(p.workId);
                return (
                  <li key={p.workId}>
                    <label className="lc-paper">
                      <input type="checkbox" checked={on} disabled={!on && chosen.length >= MAX_PAPERS} onChange={() => toggle(p.workId)} />
                      <span>
                        <span className="lc-paper-title">{p.title}</span>
                        <span className="lc-paper-meta">
                          {[p.year, p.venue].filter(Boolean).join(" · ")}
                          {" · "}
                          <a className="tlink-btn" href={p.url} target="_blank" rel="noopener noreferrer">
                            Lire
                          </a>
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>

      {c.papers.length > 0 ? (
        <div className="lc-step">
          <h3>Le brouillon</h3>
          {!canDraft && !latest ? (
            <p className="lc-help">
              Les brouillons ne sont pas encore ouverts sur ton compte : appuie-toi sur ses publications pour écrire ton
              e-mail toi-même.
            </p>
          ) : phase === "writing" ? (
            <p className="lc-wait" role="status">
              Brouillon en cours d&apos;écriture…
            </p>
          ) : !canDraft ? null : (
            <div className="lc-row">
              {latest?.status === "failed" && latest.error ? <p className="lc-err">{DRAFT_ERROR_LABEL[latest.error]}</p> : null}
              <button
                type="button"
                className={latest?.status === "ready" ? "btn btn-ghost btn-sm" : "btn btn-primary btn-sm"}
                disabled={busy || chosen.length === 0}
                onClick={() => act(() => requestLabDraft(c.id, chosen), "Brouillon demandé.")}
              >
                {latest ? "Réécrire le brouillon" : "Écrire le brouillon"}
              </button>
              <span className="lc-help">
                {chosen.length === 0 ? "Coche au moins une publication." : "Seulement ton profil et les lignes validées de ton CV, aucun chiffre inventé."}
              </span>
            </div>
          )}
          {latest?.status === "ready" && latest.subject && latest.body ? (
            <div className="lc-draft">
              <p className="lc-subject">
                <span>Objet</span> {latest.subject}
              </p>
              <p className="lc-body">{latest.body}</p>
              <div className="lc-actions">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => copy(`${latest.subject}\n\n${latest.body}`, "E-mail")}>
                  Copier l&apos;e-mail
                </button>
                {mailtoHref(c.email, { subject: latest.subject, body: latest.body }) ? (
                  <a className="btn btn-ghost btn-sm" href={mailtoHref(c.email, { subject: latest.subject, body: latest.body }) ?? undefined}>
                    Ouvrir dans ma messagerie
                  </a>
                ) : null}
                {latest.linkedin ? (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => copy(latest.linkedin ?? "", "Message LinkedIn")}>
                    Copier pour LinkedIn
                  </button>
                ) : null}
              </div>
              {latest.linkedin ? (
                <p className="lc-linkedin">
                  <span>LinkedIn · {latest.linkedin.length} car.</span> {latest.linkedin}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="lc-step">
        <h3>Le suivi</h3>
        <div className="lc-row">
          {app && app.status === "saved" ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => c.opportunityId && store.setStatus(c.opportunityId, "applied")}>
              J&apos;ai envoyé
            </button>
          ) : app ? (
            <span className="lc-help">Envoyée{app.appliedAt ? ` le ${frDay(app.appliedAt)}` : ""} — elle avance au Pipeline.</span>
          ) : null}
          <label className="lc-inline">
            <span>Relancer le</span>
            <input className="field-in" type="date" min={today} value={relance} onChange={(e) => setRelance(e.target.value)} aria-label="Date de relance" />
          </label>
          <button type="button" className="btn btn-ghost btn-sm" disabled={!relance} onClick={planRelance}>
            Programmer
          </button>
          {c.reseauPersonId ? (
            <span className="lc-help">Au Réseau.</span>
          ) : (
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => act(() => addLabContactToReseau(c.id), "Ajouté au Réseau.")}>
              Ajouter au Réseau
            </button>
          )}
          <button
            type="button"
            className="btn btn-subtle btn-sm lc-remove"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const r = await removeLabContact(c.id);
              setBusy(false);
              if (!r.ok) toast.error(r.error);
              else {
                toast.success("Responsable retiré ; sa carte reste au Pipeline.");
                onRemoved();
              }
            }}
          >
            Retirer
          </button>
        </div>
        {followUps.length > 0 ? <p className="lc-help">Relance prévue le {followUps.map((e) => frDay(e.dueDay ?? "")).join(", ")}.</p> : null}
        {c.email ? <p className="lc-help">Une fois envoyée, une réponse venue de {c.email} se rattache à cette demande dans Courrier.</p> : null}
      </div>
    </li>
  );
}

function frDay(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone: "UTC" });
}
