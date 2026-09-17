"use client";

/**
 * « Ton réseau ici » — les contacts que Ben connaît dans l'entreprise de
 * l'offre (pont Kairo ↔ Trame, migration 013). Chargé à l'ouverture de la
 * fiche seulement, mis en cache par entreprise dans le store.
 *
 * Règles du brief (18/09) : aucun bloc vide ; rapprochement par alias
 * explicites uniquement ; sans correspondance, une action discrète « lier une
 * entreprise » pour remplir la table d'alias à l'usage ; si le pont est absent
 * (schéma trame pas en place), rien du tout — la fiche ne dépend jamais de Trame.
 */
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useAppState, useAppStore } from "@/lib/store";
import {
  trameCompanyKey,
  trameContactUrl,
  trameInitials,
  trameLastContactLine,
  trameMetLine,
} from "@/lib/trame";
import type { OpportunityWithApplication, TrameContact, TrameOrganization } from "@/lib/types";

export function TrameNetwork({ opp }: { opp: OpportunityWithApplication }) {
  const state = useAppState();
  const store = useAppStore();
  const key = trameCompanyKey(opp.company);
  const contacts = state.trame.contacts[key];

  useEffect(() => {
    void store.loadTrameContacts(opp.id);
  }, [opp.id, store]);

  if (state.trame.available === false || key === "" || contacts === undefined) return null;
  if (contacts.length === 0) return <LinkCompany opp={opp} />;

  const org = contacts[0].organizationName;
  const viaAlias = trameCompanyKey(org) !== key;

  async function unlink() {
    const res = await store.unlinkTrameCompany(opp.id);
    if (res.ok) toast.success(`« ${opp.company} » délié de ${org}.`);
    else toast.error(res.error);
  }

  return (
    <div className="m-sect net" aria-label="Ton réseau ici">
      <h3>Ton réseau ici</h3>
      <ul className="net-list">
        {contacts.map((c) => (
          <ContactRow key={c.personId} c={c} />
        ))}
      </ul>
      <p className="net-foot">
        <span>
          {contacts.length} contact{contacts.length > 1 ? "s" : ""} chez {org} · Trame
        </span>
        {viaAlias ? (
          <button type="button" className="btn btn-ghost btn-sm" onClick={unlink}>
            Délier « {opp.company} »
          </button>
        ) : null}
      </p>
    </div>
  );
}

function ContactRow({ c }: { c: TrameContact }) {
  const url = trameContactUrl(c.slug);
  const met = trameMetLine(c);
  const last = trameLastContactLine(c);
  const role = [c.role, c.organizationName].filter(Boolean).join(" · ");
  return (
    <li className="net-row">
      <span className="net-avatar" aria-hidden="true">{trameInitials(c.name)}</span>
      <div className="net-body">
        <div className="net-name">
          {url ? (
            <a href={url} target="_blank" rel="noreferrer" title="Ouvrir dans Trame">
              {c.name}
            </a>
          ) : (
            c.name
          )}
          {c.isPrimary ? <span className="net-tag">poste principal</span> : null}
        </div>
        {role ? <div className="net-meta">{role}</div> : null}
        {met ? <div className="net-meta dim">{met}</div> : null}
        {last ? <div className="net-meta dim">{last}</div> : null}
      </div>
    </li>
  );
}

/** Aucun alias ne correspond : proposer de lier l'employeur à une organisation Trame. */
function LinkCompany({ opp }: { opp: OpportunityWithApplication }) {
  const store = useAppStore();
  const [open, setOpen] = useState(false);
  const [orgs, setOrgs] = useState<TrameOrganization[] | null>(null);
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);

  async function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    const list = await store.loadTrameOrganizations();
    setOrgs(list);
    if (list.length && !choice) setChoice(list[0].id);
  }

  async function link() {
    if (!choice) return;
    setBusy(true);
    const res = await store.linkTrameCompany(opp.id, choice);
    setBusy(false);
    if (res.ok) {
      const name = orgs?.find((o) => o.id === choice)?.name ?? "l'organisation";
      toast.success(`« ${opp.company} » lié à ${name}.`);
      setOpen(false);
    } else {
      toast.error(res.error);
    }
  }

  return (
    <div className="net-link">
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        onClick={toggle}
        aria-expanded={open}
        title="Aucun contact connu : lier cette entreprise à une organisation de Trame"
      >
        Lier « {opp.company} » à une organisation Trame
      </button>
      {open ? (
        orgs === null ? (
          <span className="net-hint">Chargement…</span>
        ) : orgs.length === 0 ? (
          <span className="net-hint">Aucune organisation dans Trame : crée-la d&apos;abord là-bas.</span>
        ) : (
          <>
            <select
              className="field-in net-select"
              aria-label="Organisation Trame"
              value={choice}
              onChange={(e) => setChoice(e.target.value)}
            >
              {orgs.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                  {o.contactCount ? ` (${o.contactCount})` : ""}
                </option>
              ))}
            </select>
            <button type="button" className="btn btn-sm" onClick={link} disabled={busy || !choice}>
              Lier
            </button>
          </>
        )
      ) : null}
    </div>
  );
}
