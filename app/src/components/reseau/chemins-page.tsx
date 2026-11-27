"use client";

/**
 * Réseau › Chemins (20/10/2026) — qui peut t'ouvrir une porte dans une entreprise.
 *
 * Même grammaire que le Réseau (en-tête, barre d'outils, panneaux de rangées denses) ; rien
 * de propre à la page sinon la phrase du chemin. La recherche et les phrases viennent de
 * `lib/reseau/paths.ts` (pure, testée), le brouillon de `path-draft.ts` ; ici, seulement
 * l'affichage. Kairo n'envoie rien : « Écrire à … » ouvre un brouillon que la personne relit,
 * copie et envoie elle-même.
 *
 * Liens profonds : ?entreprise=<nom> lance la recherche, &offre=<id> donne au brouillon
 * l'intitulé de l'offre et l'étape de la candidature (fiche d'offre › « Trouver un contact »).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { coldDraft, draftMessage, draftStage, type Draft, type DraftContext } from "@/lib/reseau/path-draft";
import { keepFicheOverCarnet, dismissCarnetEntry, linkCompanyToOrganization, type SelfSuggestion } from "@/lib/reseau/paths-actions";
import type { CompanyPath, PathPerson, PathResult, Proof, Strength } from "@/lib/reseau/paths";
import type { CarnetSummary, ChemFeatures, SelfTieView } from "@/lib/reseau/paths-server";
import { useNetworkState, useNetworkStore } from "@/lib/reseau/store";
import { useAppState } from "@/lib/store";
import { CheminsAside } from "./chemins-aside";
import { Avatar, Icon, ReseauTabs } from "./ui";
import { read } from "@/lib/read";

type Search =
  | { state: "idle" }
  | { state: "loading"; company: string }
  | { state: "done"; company: string; result: PathResult; features: ChemFeatures; organization: { id: string; name: string } | null }
  | { state: "error"; company: string; error: string };

export interface SideData {
  self: SelfTieView[] | null;
  carnet: CarnetSummary[] | null;
  suggestions: SelfSuggestion[];
}

const DEGREE: Record<number, string> = { 1: "1er", 2: "2e", 3: "3e" };
const WARMTH: Record<Strength, string> = { 3: "lien fort", 2: "lien moyen", 1: "lien faible" };

/** `preload` : la colonne de côté, lue par la page serveur dès la requête (chantier perf-donnees, 27/11). */
export function CheminsPage({ preload }: { preload?: Promise<Awaited<ReturnType<typeof read<"chemins">>>> }) {
  const params = useSearchParams();
  const router = useRouter();
  const app = useAppState();
  const net = useNetworkState();
  const [input, setInput] = useState(params.get("entreprise") ?? "");
  const [search, setSearch] = useState<Search>({ state: "idle" });
  const [side, setSide] = useState<SideData | null>(null);
  const [sideError, setSideError] = useState<string | null>(null);
  const firstSide = useRef(preload);

  const offerId = params.get("offre");
  const offer = offerId ? app.opportunities[offerId] ?? null : null;
  const application = offerId ? app.applications[offerId] ?? null : null;
  /** L'offre de l'adresse vaut pour la recherche seulement si c'est la même entreprise. */
  const sameCompany = (name: string) => offer !== null && offer.company.trim().toLowerCase() === name.trim().toLowerCase();

  const run = useCallback(async (company: string) => {
    const name = company.trim();
    if (!name) return;
    setSearch({ state: "loading", company: name });
    const r = await read("company-paths", name).catch((err: unknown) => ({ ok: false as const, error: err instanceof Error ? err.message : String(err) }));
    setSearch(r.ok ? { state: "done", company: name, result: r.result, features: r.features, organization: r.organization } : { state: "error", company: name, error: r.error });
  }, []);

  const reloadSide = useCallback(async () => {
    const taken = firstSide.current;
    firstSide.current = undefined;
    const r = await (taken ? Promise.resolve(taken).catch(() => read("chemins")) : read("chemins")).catch((err: unknown) => ({ ok: false as const, error: String(err) }));
    if (r.ok) {
      setSide({ self: r.self, carnet: r.carnet, suggestions: r.suggestions });
      setSideError(null);
    } else setSideError(r.error);
  }, []);

  // L'adresse fait foi : ?entreprise= relance la recherche (fiche d'offre, retour arrière).
  const wanted = params.get("entreprise")?.trim() ?? "";
  useEffect(() => {
    setInput(wanted);
    if (wanted) void run(wanted);
    else setSearch({ state: "idle" });
  }, [wanted, run]);

  useEffect(() => {
    void reloadSide();
  }, [reloadSide]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const name = input.trim();
    if (!name) return;
    const q = new URLSearchParams({ entreprise: name });
    if (offerId && sameCompany(name)) q.set("offre", offerId);
    if (name === wanted) void run(name);
    else router.replace(`/reseau/chemins?${q.toString()}`, { scroll: false });
  }

  /** Ton parcours ou ton carnet ont changé : les chemins aussi. */
  const changed = useCallback(async () => {
    await reloadSide();
    if (search.state === "done" || search.state === "error") await run(search.company);
  }, [reloadSide, run, search]);

  const companies = useMemo(() => {
    const names = new Set<string>();
    for (const o of net.organizations) if (o.kind === "entreprise") names.add(o.name);
    for (const id of Object.keys(app.applications)) {
      const o = app.opportunities[id];
      if (o?.company.trim()) names.add(o.company.trim());
    }
    return [...names].sort((a, b) => a.localeCompare(b, "fr")).slice(0, 400);
  }, [net.organizations, app.applications, app.opportunities]);

  const forOffer = search.state !== "idle" && sameCompany(search.company);
  const ctx: DraftContext = {
    company: search.state === "idle" ? "" : search.company,
    offerTitle: forOffer ? offer!.title : null,
    stage: forOffer ? draftStage(application?.status) : null,
  };

  return (
    <div className="scroll">
      <main className="inbox reseau chemins">
        <div className="inbox-head r-head">
          <div>
            <h1>Chemins</h1>
            <p className="page-sum">Qui peut t&apos;ouvrir une porte dans une entreprise, d&apos;après ton Réseau et ton carnet. Rien n&apos;est deviné, rien n&apos;est envoyé.</p>
          </div>
          <ReseauTabs current="chemins" />
        </div>

        <form className="toolbar r-toolbar c-searchbar" role="search" onSubmit={submit}>
          <label className="r-search c-search">
            <Icon name="search" />
            <span className="sr-only">Entreprise</span>
            <input
              className="field-in"
              type="search"
              name="entreprise"
              list="c-companies"
              placeholder="Une entreprise : Optiver, QRT, Jane Street…"
              autoComplete="off"
              value={input}
              onChange={(e) => setInput(e.target.value)}
            />
            <datalist id="c-companies">
              {companies.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </label>
          <button type="submit" className="btn btn-primary btn-sm" disabled={!input.trim() || search.state === "loading"}>
            Chercher
          </button>
          {offer && ctx.offerTitle ? (
            <span className="right c-context">
              Pour l&apos;offre « {offer.title} »{ctx.stage === "entretien" ? " · en entretien" : ""}
            </span>
          ) : null}
        </form>

        <div className="c-layout">
          <div className="c-main">
            <Results search={search} ctx={ctx} onChanged={() => (search.state === "done" ? run(search.company) : Promise.resolve())} />
          </div>
          <CheminsAside side={side} error={sideError} onChanged={changed} />
        </div>
      </main>
    </div>
  );
}


function Results({ search, ctx, onChanged }: { search: Search; ctx: DraftContext; onChanged: () => Promise<void> }) {
  if (search.state === "idle") {
    return (
      <div className="panel empty c-empty">
        <b>Choisis une entreprise.</b>
        <p>
          Kairo cherche qui, dans ton Réseau et ton carnet, y travaille, y est passé ou y connaît quelqu&apos;un, et par qui y arriver :
          d&apos;abord les plus courts, puis les plus proches de toi. Chaque chemin dit d&apos;où il vient.
        </p>
      </div>
    );
  }
  if (search.state === "loading") {
    return (
      <div className="panel empty c-empty" role="status">
        <b>Recherche des chemins vers {search.company}…</b>
      </div>
    );
  }
  if (search.state === "error") {
    return (
      <div className="panel empty c-empty" role="alert">
        <b>La recherche n&apos;a pas abouti.</b>
        <p>{search.error}</p>
      </div>
    );
  }
  const { result, company, organization } = search;
  const nothing = result.paths.length === 0 && result.others.length === 0 && result.toConfirm.length === 0;
  return (
    <>
      <p className="c-sum" aria-live="polite" hidden={!result.target.matched}>
        {result.paths.length > 0 ? (
          <>
            <b>{result.paths.length} chemin{result.paths.length > 1 ? "s" : ""}</b> vers {organization?.name ?? company}
            {result.paths.some((p) => p.degree === 1) ? ` · ${result.paths.filter((p) => p.degree === 1).length} au 1er degré` : ""}
          </>
        ) : (
          <>Aucun chemin vers {organization?.name ?? company} pour l&apos;instant.</>
        )}
      </p>
      {!result.target.matched ? <NoMatch company={company} onLinked={onChanged} /> : null}
      {result.paths.length > 0 ? (
        <section className="panel c-sect" aria-labelledby="c-paths">
          <h2 id="c-paths" className="c-h">Chemins</h2>
          <ul className="c-list">
            {result.paths.map((p) => (
              <PathRow key={`${p.people.map((x) => x.ref.id).join(">")}`} path={p} ctx={ctx} onChanged={onChanged} />
            ))}
          </ul>
        </section>
      ) : null}
      {result.toConfirm.length > 0 ? <ToConfirm items={result.toConfirm} onChanged={onChanged} /> : null}
      {result.others.length > 0 ? <Others items={result.others} ctx={ctx} /> : null}
      {nothing && result.target.matched ? (
        <div className="panel empty c-empty">
          <b>Personne n&apos;est encore lié à {organization?.name ?? company}.</b>
          <p>Importe ton carnet LinkedIn ou tes contacts (à droite) : chaque personne qui y travaille devient un chemin.</p>
        </div>
      ) : null}
    </>
  );
}

function proofLine(path: CompanyPath): string {
  const proofs: Proof[] = [...path.people.flatMap((p) => (p.bridge ? [p.bridge, p.proof] : [p.proof])), path.end.proof];
  return [...new Set(proofs.map((p) => p.label))].join(" · ");
}

function PersonName({ p }: { p: PathPerson }) {
  const store = useNetworkStore();
  if (p.ref.kind === "contact") {
    const id = p.ref.id;
    return (
      <button type="button" className="net-open c-name" onClick={() => store.openContact(id)} title="Ouvrir la fiche du contact">
        {p.name}
      </button>
    );
  }
  return <span className="c-name">{p.name}</span>;
}

function PathRow({ path, ctx, onChanged }: { path: CompanyPath; ctx: DraftContext; onChanged: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const net = useNetworkState();
  const first = path.people[0];
  const known = first.ref.kind === "contact" ? net.contacts.find((c) => c.id === first.ref.id) : undefined;
  const quotes = [...new Set([...path.people.flatMap((p) => [p.bridge?.quote, p.proof.quote]), path.end.proof.quote].filter((q): q is string => Boolean(q)))];
  // Un contact connu seulement par un descripteur (« Recruteur du forum ») : pas de « Écrire à Recruteur… ».
  const writeTo = first.firstName?.trim() || (first.nameKnown ? first.name : null);
  const ask = path.degree > 1 || path.end.relation === "knows_someone";

  async function ignore() {
    if (first.ref.kind !== "carnet") return;
    const r = await dismissCarnetEntry(first.ref.id);
    if (r.ok) {
      toast.success(`${first.name} ne reviendra plus dans tes chemins.`);
      await onChanged();
    } else toast.error(r.error);
  }

  return (
    <li className="c-row">
      <span className={`c-deg c-deg-${path.degree}`} title={`${DEGREE[path.degree] ?? path.degree} degré : ${path.degree} personne${path.degree > 1 ? "s" : ""} entre toi et ${path.end.orgName}`}>
        {DEGREE[path.degree] ?? path.degree}
        <span className="sr-only"> degré</span>
      </span>
      <Avatar contact={known ?? { name: first.name, nameKnown: first.nameKnown }} size="sm" />
      <div className="c-body">
        <p className="c-sentence">
          {path.people.map((p, i) => (
            <span key={p.ref.id} className="c-step">
              {i > 0 ? <span className="c-arrow" aria-hidden="true"> → </span> : null}
              <PersonName p={p} />
              <span className="c-how"> ({p.how})</span>
            </span>
          ))}
          <span className="c-arrow" aria-hidden="true"> → </span>
          <span className="c-end">{path.endText}</span>
        </p>
        <div className="c-meta">
          <span className={`c-warm c-warm-${path.warmth}`}>{WARMTH[path.warmth]}</span>
          <span className="sep">·</span>
          <span>Preuves : {proofLine(path)}</span>
          {path.affinities.map((a) => (
            <span key={a.phrase} className="r-tag c-aff">
              {a.phrase}
            </span>
          ))}
        </div>
        {quotes.map((q) => (
          <blockquote key={q} className="r-quote">
            « {q} »
          </blockquote>
        ))}
        {open ? <DraftPanel make={(formal) => draftMessage(path, { ...ctx, formal })} ctx={ctx} onClose={() => setOpen(false)} /> : null}
      </div>
      <div className="c-acts">
        <button type="button" className="btn btn-ghost btn-sm" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {ask ? (writeTo ? `Demander à ${writeTo}` : "Demander une mise en relation") : writeTo ? `Écrire à ${writeTo}` : "Écrire un message"}
        </button>
        {first.ref.kind === "carnet" ? (
          <button type="button" className="btn btn-ghost btn-sm c-quiet" onClick={ignore} title="Cette personne ne reviendra dans aucun chemin, même après un nouvel import">
            Ignorer
          </button>
        ) : null}
      </div>
    </li>
  );
}

/** Le brouillon d'un chemin ou d'un premier message : `make(undefined)` donne le registre par défaut. */
function DraftPanel({ make, ctx, onClose }: { make: (formal?: boolean) => Draft; ctx: DraftContext; onClose: () => void }) {
  const [formal, setFormal] = useState(() => make(undefined).formal);
  const draft = make(formal);
  const [text, setText] = useState(draft.text);
  const [edited, setEdited] = useState(false);
  useEffect(() => {
    if (!edited) setText(draft.text);
  }, [draft.text, edited]);

  const to = draft.to;
  const linkedin = to.linkedinUrl && /^https:\/\/([a-z]{2,3}\.)?linkedin\.com\//i.test(to.linkedinUrl) ? to.linkedinUrl : null;
  const mail = to.email ? `mailto:${encodeURIComponent(to.email)}?subject=${encodeURIComponent(ctx.company)}&body=${encodeURIComponent(text)}` : null;

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Brouillon copié : colle-le dans ton message.");
    } catch {
      toast.error("Copie refusée par le navigateur : sélectionne le texte et copie-le à la main.");
    }
  }

  return (
    <div className="r-form c-draft" role="group" aria-label={`Brouillon pour ${to.name}`}>
      <div className="c-draft-head">
        <span className="c-draft-to">
          À {to.name}
          <span className="r-dim"> · {to.how}</span>
        </span>
        <div className="seg" role="group" aria-label="Tutoiement ou vouvoiement">
          <button type="button" className={!formal ? "on" : undefined} aria-pressed={!formal} onClick={() => setFormal(false)}>
            Tu
          </button>
          <button type="button" className={formal ? "on" : undefined} aria-pressed={formal} onClick={() => setFormal(true)}>
            Vous
          </button>
        </div>
      </div>
      <label className="r-field">
        <span>Brouillon (modifiable)</span>
        <textarea
          className="field-in c-draft-text"
          rows={5}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setEdited(true);
          }}
        />
      </label>
      <div className="c-draft-acts">
        <button type="button" className="btn btn-primary btn-sm" onClick={copy}>
          Copier
        </button>
        {linkedin ? (
          <a className="btn btn-ghost btn-sm" href={linkedin} target="_blank" rel="noopener noreferrer">
            Ouvrir son profil LinkedIn
          </a>
        ) : null}
        {mail ? (
          <a className="btn btn-ghost btn-sm" href={mail}>
            Écrire un e-mail
          </a>
        ) : null}
        {edited ? (
          <button type="button" className="tlink-btn" onClick={() => { setEdited(false); setText(draft.text); }}>
            Revenir au brouillon
          </button>
        ) : null}
        <button type="button" className="btn btn-ghost btn-sm c-quiet c-push" onClick={onClose}>
          Fermer
        </button>
      </div>
      <p className="net-hint">Kairo n&apos;envoie rien : relis, copie, envoie toi-même.</p>
    </div>
  );
}

function ToConfirm({ items, onChanged }: { items: PathResult["toConfirm"]; onChanged: () => Promise<void> }) {
  const store = useNetworkStore();
  async function keep(carnetId: string, name: string) {
    const r = await keepFicheOverCarnet(carnetId);
    if (r.ok) {
      toast.success(`Fiche de ${name} gardée : l'export ne le proposera plus.`);
      await onChanged();
    } else toast.error(r.error);
  }
  return (
    <section className="panel c-sect" aria-labelledby="c-confirm">
      <h2 id="c-confirm" className="c-h">À confirmer</h2>
      <p className="c-sect-note">Ton carnet contredit ta fiche : rien ne compte tant que tu n&apos;as pas tranché.</p>
      <ul className="c-list">
        {items.map((t) => (
          <li key={t.carnetId} className="c-row c-row-flat">
            <div className="c-body">
              <p className="c-sentence">
                <span className="c-name">{t.contactName}</span> : ton export dit <b>{t.carnetCompany}</b>, sa fiche dit <b>{t.ficheOrgs.join(", ")}</b>.
              </p>
            </div>
            <div className="c-acts">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => store.openContact(t.contactId)}>
                Mettre à jour la fiche
              </button>
              <button type="button" className="btn btn-ghost btn-sm c-quiet" onClick={() => keep(t.carnetId, t.contactName)}>
                Garder la fiche
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Others({ items, ctx }: { items: PathResult["others"]; ctx: DraftContext }) {
  return (
    <section className="panel c-sect" aria-labelledby="c-others">
      <h2 id="c-others" className="c-h">Sans chemin</h2>
      <p className="c-sect-note">
        Liés à l&apos;entreprise, mais Kairo ne connaît aucun lien prouvé entre toi et eux. Ce que vous partagez d&apos;abord : c&apos;est par là
        qu&apos;un premier message a le plus de chances.
      </p>
      <ul className="c-list">
        {items.map((o) => (
          <OtherRow key={o.person.ref.id} o={o} ctx={ctx} />
        ))}
      </ul>
    </section>
  );
}

function OtherRow({ o, ctx }: { o: PathResult["others"][number]; ctx: DraftContext }) {
  const net = useNetworkState();
  const [open, setOpen] = useState(false);
  const known = o.person.ref.kind === "contact" ? net.contacts.find((c) => c.id === o.person.ref.id) : undefined;
  const writeTo = o.person.firstName?.trim() || (o.person.nameKnown ? o.person.name : null);
  return (
    <li className="c-row c-row-flat">
      <Avatar contact={known ?? { name: o.person.name, nameKnown: o.person.nameKnown }} size="sm" />
      <div className="c-body">
        <p className="c-sentence">
          <PersonName p={o.person} />
          <span className="c-arrow" aria-hidden="true"> → </span>
          <span className="c-end">{o.endText}</span>
        </p>
        <div className="c-meta">
          {o.affinities.length > 0 ? (
            o.affinities.map((a) => (
              <span key={a.phrase} className="r-tag c-aff">
                {a.phrase}
              </span>
            ))
          ) : (
            <span>Rien en commun dans ton parcours pour l&apos;instant.</span>
          )}
        </div>
        {open ? <DraftPanel make={(formal) => coldDraft(o, { ...ctx, formal })} ctx={ctx} onClose={() => setOpen(false)} /> : null}
      </div>
      <div className="c-acts">
        <button type="button" className="btn btn-ghost btn-sm" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {writeTo ? `Écrire à ${writeTo}` : "Écrire un message"}
        </button>
      </div>
    </li>
  );
}

/** Rien ne relie l'entreprise au Réseau : la personne peut la lier elle-même à une organisation (alias explicite). */
function NoMatch({ company, onLinked }: { company: string; onLinked: () => Promise<void> }) {
  const net = useNetworkState();
  const store = useNetworkStore();
  const orgs = net.organizations.filter((o) => o.kind === "entreprise");
  // Rien de présélectionné : un clic distrait lierait la mauvaise organisation.
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);
  async function link() {
    if (!choice) return;
    setBusy(true);
    const r = await linkCompanyToOrganization(company, choice);
    setBusy(false);
    if (r.ok) {
      toast.success(`« ${company} » lié à ${orgs.find((o) => o.id === choice)?.name ?? "l'organisation"}.`);
      await store.refresh();
      await onLinked();
    } else toast.error(r.error);
  }
  return (
    <div className="panel c-sect c-nomatch">
      <p className="c-sentence">
        <b>Rien ne relie « {company} » à ton Réseau ni à ton carnet.</b>
      </p>
      <p className="c-sect-note">
        Si tu la connais sous un autre nom (un sigle, une filiale), lie-la à son organisation : Kairo ne rapproche jamais deux noms tout seul.
      </p>
      {orgs.length > 0 ? (
        <div className="net-link-row">
          <select className="field-in net-select" aria-label="Organisation du Réseau" value={choice} onChange={(e) => setChoice(e.target.value)}>
            <option value="">Choisir une organisation…</option>
            {orgs.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
          <button type="button" className="btn btn-ghost btn-sm" onClick={link} disabled={busy || !choice}>
            Lier « {company} »
          </button>
        </div>
      ) : null}
    </div>
  );
}
