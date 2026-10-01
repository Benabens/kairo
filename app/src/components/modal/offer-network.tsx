"use client";

/**
 * « Ton réseau ici » — les contacts de Ben liés à l'entreprise de l'offre :
 * y travaille, y a fait un stage, y a travaillé, y connaît quelqu'un (RPC v2,
 * migration 023). Chargé à l'ouverture de la fiche, mis en cache par
 * entreprise dans le store.
 *
 * Règles (18/09, fusion 28/09) : aucun bloc vide ; rapprochement par alias
 * explicites uniquement ; sans correspondance, « Lier à une organisation »
 * remplit la table d'alias à l'usage ; rapprochement indisponible → rien. Un clic sur un
 * contact ouvre sa fiche dans l'espace Réseau.
 * Épure (28/09) : sans contact, rien ne s'affiche ; « Lier » vit dans le menu
 * « Plus » de la fiche et n'ouvre son sélecteur que sur demande (`linkOpen`).
 */
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useAppState, useAppStore } from "@/lib/store";
import { todayIso } from "@/lib/reseau/labels";
import { metPhrase, relationPhrase } from "@/lib/reseau/relations";
import { lastContactLine, offerNetworkCacheKey } from "@/lib/reseau/offer-network";
import { selectContact, useNetworkState, useNetworkStore } from "@/lib/reseau/store";
import { Avatar } from "@/components/reseau/ui";
import type { AppState } from "@/lib/store";
import type { OpportunityWithApplication, OfferContact, LinkableOrganization } from "@/lib/types";

/** Lier l'entreprise au Réseau a un sens : rapprochement disponible, contacts chargés, aucun trouvé. */
export function canLinkNetwork(state: AppState, opp: Pick<OpportunityWithApplication, "company">): boolean {
  const key = offerNetworkCacheKey(opp.company);
  return state.offerNetwork.available !== false && key !== "" && state.offerNetwork.contacts[key]?.length === 0;
}

export function OfferNetwork({
  opp,
  linkOpen = false,
  onLinkClose,
}: {
  opp: OpportunityWithApplication;
  linkOpen?: boolean;
  onLinkClose?: () => void;
}) {
  const state = useAppState();
  const store = useAppStore();
  const network = useNetworkStore();
  const key = offerNetworkCacheKey(opp.company);
  const contacts = state.offerNetwork.contacts[key];

  useEffect(() => {
    void store.loadOfferContacts(opp.id);
  }, [opp.id, store]);

  if (state.offerNetwork.available === false || key === "" || contacts === undefined) return null;
  if (contacts.length === 0) return linkOpen ? <LinkCompany opp={opp} onClose={onLinkClose} /> : null;

  const org = contacts[0].organizationName;
  const viaAlias = offerNetworkCacheKey(org) !== key;
  const people = new Set(contacts.map((c) => c.personId)).size;

  async function unlink() {
    const res = await store.unlinkOfferCompany(opp.id);
    if (res.ok) {
      toast.success(`« ${opp.company} » délié de ${org}.`);
      // Le Réseau relu vide le cache par entreprise : on relit tout de suite celle de la fiche ouverte.
      await network.refresh();
      await store.loadOfferContacts(opp.id, true);
    } else toast.error(res.error);
  }

  return (
    <div className="m-sect net" aria-label="Ton réseau ici">
      <h3>Ton réseau ici</h3>
      <ul className="net-list">
        {contacts.map((c) => (
          <ContactRow key={`${c.personId}-${c.relationKind}-${c.startDate ?? ""}`} c={c} />
        ))}
      </ul>
      <p className="net-foot">
        <span>
          {people} contact{people > 1 ? "s" : ""} lié{people > 1 ? "s" : ""} à {org}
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

function ContactRow({ c }: { c: OfferContact }) {
  const app = useAppStore();
  const network = useNetworkStore();
  const known = selectContact(useNetworkState(), c.personId);
  const today = todayIso();
  const phrase = relationPhrase(
    { relation: c.relationKind, role: c.relationKind === "current" ? c.role : null, startDate: c.startDate, endDate: c.endDate },
    today,
  );
  const met = metPhrase(c);
  const last = lastContactLine(c);
  function open() {
    app.closeDrawer();
    network.openContact(c.personId);
  }
  return (
    <li className="net-row">
      {/* L'avatar du Réseau : « ? » pour un contact connu seulement par un descripteur. */}
      <Avatar contact={known ?? { name: c.name, nameKnown: false }} size="sm" />
      <div className="net-body">
        <div className="net-name">
          <span className="net-line">
            <button type="button" className="net-open" onClick={open} title="Ouvrir la fiche du contact">
              {c.name}
            </button>
            <span className="net-phrase">
              {" "}
              — {phrase}
              {met ? `, ${met}` : ""}
            </span>
          </span>
        </div>
        {c.isPrimary && c.relationKind === "current" ? (
          <div className="net-tags">
            <span className="net-tag">poste principal</span>
          </div>
        ) : null}
        {c.evidence ? <blockquote className="r-quote">« {c.evidence} »</blockquote> : null}
        {last ? <div className="net-meta dim">{last}</div> : null}
      </div>
    </li>
  );
}

/** Aucun alias ne correspond : proposer de lier l'employeur à une organisation du Réseau. */
function LinkCompany({ opp, onClose }: { opp: OpportunityWithApplication; onClose?: () => void }) {
  const store = useAppStore();
  const network = useNetworkStore();
  // undefined = pas encore chargé ; null = illisible (≠ aucune organisation).
  const [orgs, setOrgs] = useState<LinkableOrganization[] | null | undefined>(undefined);
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void store.loadLinkableOrganizations().then((list) => {
      if (cancelled) return;
      setOrgs(list);
      if (list?.length) setChoice((c) => c || list[0].id);
    });
    return () => {
      cancelled = true;
    };
  }, [store]);

  async function link() {
    if (!choice) return;
    setBusy(true);
    const res = await store.linkOfferCompany(opp.id, choice);
    setBusy(false);
    if (res.ok) {
      const name = orgs?.find((o) => o.id === choice)?.name ?? "l'organisation";
      toast.success(`« ${opp.company} » lié à ${name}.`);
      onClose?.();
      // Le rapprochement change : les offres ouvertes du Réseau aussi (le cache par entreprise
      // est vidé par la relecture : on relit celle de la fiche ouverte).
      await network.refresh();
      await store.loadOfferContacts(opp.id, true);
    } else {
      toast.error(res.error);
    }
  }

  return (
    <div className="m-sect net-link" role="group" aria-label={`Lier « ${opp.company} » à une organisation du Réseau`}>
      <h3>Lier « {opp.company} » au Réseau</h3>
      {orgs === undefined ? (
        <span className="net-hint" role="status">Chargement…</span>
      ) : orgs === null ? (
        <span className="net-hint">Organisations illisibles pour l&apos;instant : réessaie dans un moment.</span>
      ) : orgs.length === 0 ? (
        <span className="net-hint">Aucune organisation dans ton Réseau : ajoute-la sur la fiche d&apos;un contact.</span>
      ) : (
        <div className="net-link-row">
          <select
            className="field-in net-select"
            aria-label="Organisation du Réseau"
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
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            Annuler
          </button>
        </div>
      )}
    </div>
  );
}
