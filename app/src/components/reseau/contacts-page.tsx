"use client";

/**
 * Espace Réseau — la liste des contacts (28/09/2026).
 *
 * Même grammaire que l'Inbox : en-tête + résumé, rangée de facettes (groupes),
 * barre d'outils (recherche, organisation, tag, tri), rangées denses dans un
 * panneau, j/k pour parcourir, ↵ pour ouvrir la fiche. La logique vit dans
 * `lib/reseau/contacts.ts` (pure, testée).
 */
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { openOnKey, useEntrance } from "@/components/ui/atoms";
import { formatCount } from "@/lib/format";
import {
  applyFilter,
  daysSinceContact,
  freshnessOf,
  FRESHNESS_LABELS,
  lastContactLabel,
  orgFacets,
  roleLine,
  SORT_LABELS,
  sortContacts,
  tagFacets,
  type ContactSort,
} from "@/lib/reseau/contacts";
import { offerCountByContact } from "@/lib/reseau/network-offers";
import {
  selectContactBySlug,
  selectReminders,
  todayIso,
  useNetworkState,
  useNetworkStore,
} from "@/lib/reseau/store";
import type { Contact, Group } from "@/lib/reseau/types";
import { useAppState, useAppStore } from "@/lib/store";
import { Avatar, DropMenu, Icon, ReseauTabs, useClickOutside } from "./ui";

const SORTS: ContactSort[] = ["recent", "cold", "name"];
const ALL = "__all";

export function ContactsPage() {
  const net = useNetworkState();
  const { owner } = useAppState();
  const store = useNetworkStore();
  const app = useAppStore();
  const router = useRouter();
  const params = useSearchParams();
  const entering = useEntrance();
  const today = todayIso();

  const [query, setQuery] = useState("");
  const [groupId, setGroupId] = useState<string | null>(null);
  const [orgId, setOrgId] = useState<string>(ALL);
  const [tag, setTag] = useState<string>(ALL);
  const [sort, setSort] = useState<ContactSort>("recent");
  const [selId, setSelId] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  // Liens profonds : ?c=<slug> ouvre la fiche (« Voir la fiche » depuis /capture),
  // ?tri=cold (« à réchauffer » depuis Aujourd'hui), ?groupe=<id>.
  useEffect(() => {
    const slug = params.get("c");
    const tri = params.get("tri");
    const g = params.get("groupe");
    if (tri && (SORTS as string[]).includes(tri)) setSort(tri as ContactSort);
    if (g) setGroupId(g);
    if (slug) {
      const c = selectContactBySlug(net, slug);
      if (c) store.openContact(c.id);
      router.replace("/reseau", { scroll: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  const reminders = useMemo(() => selectReminders(net), [net]);
  const dueByPerson = useMemo(() => {
    const m = new Map<string, (typeof reminders)[number]>();
    for (const r of reminders) if (r.section !== "later" && !m.has(r.personId)) m.set(r.personId, r);
    return m;
  }, [reminders]);
  const offers = useMemo(() => offerCountByContact(net.links), [net.links]);

  const group = net.groups.find((g) => g.id === groupId) ?? null;
  // La frappe d'abord, la liste ensuite : filtrer et redessiner des centaines de contacts ne retient plus le champ.
  const deferredQuery = useDeferredValue(query);
  const filtered = useMemo(
    () =>
      sortContacts(
        applyFilter(net.contacts, {
          query: deferredQuery,
          groupId,
          orgId: orgId === ALL ? null : orgId,
          tag: tag === ALL ? null : tag,
        }),
        sort,
        today,
      ),
    [net.contacts, deferredQuery, groupId, orgId, tag, sort, today],
  );

  const orgOptions = useMemo(
    () => [{ id: ALL, label: "Toutes" }, ...orgFacets(net.contacts).map((f) => ({ id: f.id, label: f.label, hint: String(f.count) }))],
    [net.contacts],
  );
  const tagOptions = useMemo(
    () => [{ id: ALL, label: "Tous" }, ...tagFacets(net.contacts).map((f) => ({ id: f.id, label: f.label, hint: String(f.count) }))],
    [net.contacts],
  );

  const cold = net.contacts.filter((c) => freshnessOf(daysSinceContact(c, today)) === "cold").length;
  const soon = reminders.filter((r) => r.section !== "later").length;
  const filtersActive = query !== "" || groupId !== null || orgId !== ALL || tag !== ALL;

  // Sélection clavier : toujours sur une ligne visible.
  useEffect(() => {
    if (filtered.length === 0) setSelId(null);
    else if (!selId || !filtered.some((c) => c.id === selId)) setSelId(filtered[0].id);
  }, [filtered, selId]);

  // j / k / ↵ / « / » / n — hors saisie et fiche fermée.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement;
      if (el.matches("input, textarea, select, [contenteditable]")) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (store.getState().openId || app.getState().drawerId) return;
      if (e.key === "/") {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === "j" || e.key === "k") {
        e.preventDefault();
        const i = filtered.findIndex((c) => c.id === selId);
        const next = filtered[Math.max(0, Math.min(filtered.length - 1, i + (e.key === "j" ? 1 : -1)))];
        if (next) {
          setSelId(next.id);
          listRef.current?.querySelector<HTMLElement>(`[data-id="${next.id}"]`)?.scrollIntoView({ block: "nearest" });
        }
      } else if (e.key === "Enter" && selId && el === document.body) {
        store.openContact(selId);
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [filtered, selId, store, app]);

  // Une seule poignée pour toutes les lignes : une ligne mémoïsée ne se rend que si son contact change.
  const openRow = useCallback(
    (id: string) => {
      setSelId(id);
      store.openContact(id);
    },
    [store],
  );

  function resetFilters() {
    setQuery("");
    setGroupId(null);
    setOrgId(ALL);
    setTag(ALL);
  }

  if (!net.available) {
    return (
      <div className="scroll">
        <main className="inbox reseau">
          <div className="inbox-head">
            <h1>Réseau</h1>
          </div>
          <div className="panel empty">
            <b>Le Réseau n&apos;a pas pu être lu.</b>
            <p>Les contacts n&apos;ont pas pu être lus.{" "}
              <button type="button" className="tlink-btn" onClick={() => window.location.reload()}>Recharger la page</button>
            </p>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="scroll">
      <main className="inbox reseau">
        <div className="inbox-head r-head">
          <div>
            <h1>Réseau</h1>
            <p className="page-sum">
              <b>{formatCount(net.contacts.length)} contact{net.contacts.length > 1 ? "s" : ""}</b>
              <span className="sep">·</span>
              {cold} à réchauffer
              <span className="sep">·</span>
              {soon} rappel{soon > 1 ? "s" : ""} cette semaine
            </p>
          </div>
          <div className="c-headacts">
            <ReseauTabs current="contacts" />
            <Link className="btn btn-primary" href="/capture">
              <Icon name="plus" size={13} strokeWidth={2.2} />
              Noter une rencontre
            </Link>
          </div>
        </div>

        <GroupBar groups={net.groups} available={net.groupsAvailable} total={net.contacts.length} active={groupId} onPick={setGroupId} />

        <div className="toolbar r-toolbar">
          <label className="r-search">
            <Icon name="search" />
            <span className="sr-only">Rechercher un contact</span>
            <input
              ref={searchRef}
              className="field-in"
              type="search"
              placeholder="Nom, organisation, tag, lieu de rencontre…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setQuery("");
                  (e.target as HTMLInputElement).blur();
                }
              }}
            />
          </label>
          <DropMenu label="Organisation" value={orgId} options={orgOptions} onChange={setOrgId} isDefault={orgId === ALL} />
          <DropMenu label="Tag" value={tag} options={tagOptions} onChange={setTag} isDefault={tag === ALL} />
          <DropMenu
            label="Tri"
            value={sort}
            options={SORTS.map((s) => ({ id: s, label: SORT_LABELS[s] }))}
            onChange={setSort}
            isDefault={sort === "recent"}
          />
          <span className="right">
            <b>{filtered.length}</b> affiché{filtered.length > 1 ? "s" : ""}
            {filtersActive ? (
              <button type="button" className="tiers-reset" onClick={resetFilters}>
                Effacer les filtres
              </button>
            ) : null}
          </span>
        </div>

        {group ? <GroupHeader key={group.id} group={group} contacts={net.contacts} onDeleted={() => setGroupId(null)} /> : null}

        <div className="panel feed">
          {filtered.length === 0 ? (
            <div className="empty">
              <b>{net.contacts.length === 0 ? "Aucun contact pour l'instant." : "Personne avec ces filtres."}</b>
              <p>
                {net.contacts.length === 0
                  ? owner
                    ? "Note ta prochaine rencontre : l'IA en tire une fiche que tu valides."
                    : "Note ta prochaine rencontre : elle devient une fiche que tu complètes."
                  : group && group.memberIds.length === 0
                    ? "Ce groupe est vide : « Ajouter des contacts » ci-dessus."
                    : "Élargis la recherche ou efface les filtres."}
              </p>
              {net.contacts.length === 0 ? (
                <Link className="btn btn-primary r-empty-cta" href="/capture">
                  Noter une rencontre
                </Link>
              ) : null}
            </div>
          ) : (
            <ul className="r-list" ref={listRef} aria-label="Contacts">
              {filtered.map((c, i) => (
                <ContactRow
                  key={c.id}
                  c={c}
                  today={today}
                  selected={c.id === selId}
                  offerCount={offers.get(c.id) ?? 0}
                  due={dueByPerson.get(c.id) ?? null}
                  groups={net.groups}
                  index={i}
                  entering={entering}
                  onOpen={openRow}
                />
              ))}
            </ul>
          )}
        </div>
      </main>
    </div>
  );
}

/** Le rang ne compte que pendant l'entrée (décalage) : hors entrée, filtrer ne redessine pas les lignes restées. */
const ContactRow = memo(ContactRowView, (a, b) =>
  a.c === b.c &&
  a.today === b.today &&
  a.selected === b.selected &&
  a.offerCount === b.offerCount &&
  a.due === b.due &&
  a.groups === b.groups &&
  a.entering === b.entering &&
  (!a.entering || a.index === b.index) &&
  a.onOpen === b.onOpen,
);

function ContactRowView({
  c,
  today,
  selected,
  offerCount,
  due,
  groups,
  index,
  entering,
  onOpen: openContact,
}: {
  c: Contact;
  today: string;
  selected: boolean;
  offerCount: number;
  due: { when: string; title: string; days: number } | null;
  groups: Group[];
  index: number;
  entering: boolean;
  onOpen: (id: string) => void;
}) {
  const onOpen = () => openContact(c.id);
  const style = entering ? ({ animationDelay: `calc(${Math.min(index, 8)} * var(--t-stagger))` } as CSSProperties) : undefined;
  const days = daysSinceContact(c, today);
  const fresh = freshnessOf(days);
  const role = roleLine(c, today);
  const inGroups = groups.filter((g) => c.groupIds.includes(g.id));
  return (
    <li
      className={`feed-row r-row${selected ? " sel" : ""}${entering ? " list-in" : ""}`}
      style={style}
      data-id={c.id}
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={openOnKey(onOpen)}
      aria-label={`${c.name}${role ? `, ${role}` : ""}`}
    >
      <Avatar contact={c} />
      <div className="f-body">
        <div className="f-title r-name">
          {c.name}
          {!c.nameKnown ? <span className="r-flag">nom à compléter</span> : null}
        </div>
        <div className="f-meta">
          {role ? <span className="r-ellip">{role}</span> : <span className="r-dim">Poste inconnu</span>}
          {c.location ? (
            <>
              <span className="sep">·</span>
              <span className="full">{c.location}</span>
            </>
          ) : null}
          {inGroups.map((g) => (
            <span key={g.id} className="r-gtag full" style={{ "--gt": `var(--grp-${g.tone})` } as CSSProperties}>
              {g.name}
            </span>
          ))}
          {c.tags.slice(0, 3).map((t) => (
            <span key={t} className="r-tag full">
              {t}
            </span>
          ))}
        </div>
      </div>
      <div className="r-side">
        {due ? (
          <span className={`r-due${due.days < 0 ? " danger" : due.days === 0 ? " warn" : ""}`} title={due.title}>
            Rappel {due.when}
          </span>
        ) : null}
        {offerCount > 0 ? (
          <span className="r-offers" title="Offres ouvertes chez ses organisations">
            {offerCount} offre{offerCount > 1 ? "s" : ""}
          </span>
        ) : null}
        <span className={`r-when r-${fresh}`} title={FRESHNESS_LABELS[fresh]}>
          <i aria-hidden="true" />
          {lastContactLabel(c, today)}
        </span>
      </div>
    </li>
  );
}

/* ------------------------------------------------------------------ */
/* Groupes                                                            */
/* ------------------------------------------------------------------ */

function GroupBar({
  groups,
  available,
  total,
  active,
  onPick,
}: {
  groups: Group[];
  available: boolean;
  total: number;
  active: string | null;
  onPick: (id: string | null) => void;
}) {
  const store = useNetworkStore();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  if (!available) return null;

  async function create() {
    const label = name.trim();
    if (!label) return setAdding(false);
    setBusy(true);
    const r = await store.createGroup(label);
    setBusy(false);
    if (r.ok) {
      setName("");
      setAdding(false);
      if (r.id) onPick(r.id);
      toast.success(`Groupe « ${label} » créé.`);
    }
  }

  return (
    <div className="tiers r-groups" role="group" aria-label="Groupes">
      <button type="button" className={`tier r-group${active === null ? " on" : ""}`} aria-pressed={active === null} onClick={() => onPick(null)}>
        Tous <span className="n">{total}</span>
      </button>
      {groups.map((g) => (
        <button
          key={g.id}
          type="button"
          className={`tier r-group${active === g.id ? " on" : ""}`}
          style={{ "--tc": `var(--grp-${g.tone})` } as CSSProperties}
          aria-pressed={active === g.id}
          onClick={() => onPick(active === g.id ? null : g.id)}
        >
          {g.name} <span className="n">{g.memberIds.length}</span>
        </button>
      ))}
      {adding ? (
        <form
          className="r-newgroup"
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          <input
            autoFocus
            className="field-in"
            aria-label="Nom du nouveau groupe"
            placeholder="Nom du groupe"
            maxLength={48}
            value={name}
            disabled={busy}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setAdding(false);
                setName("");
              }
            }}
            onBlur={() => {
              if (!name.trim()) setAdding(false);
            }}
          />
          <button type="submit" className="btn btn-sm btn-ghost" disabled={busy || !name.trim()}>
            Créer
          </button>
        </form>
      ) : (
        <button type="button" className="tiers-reset r-addgroup" onClick={() => setAdding(true)}>
          <Icon name="plus" size={12} strokeWidth={2.2} /> Nouveau groupe
        </button>
      )}
    </div>
  );
}

function GroupHeader({ group, contacts, onDeleted }: { group: Group; contacts: Contact[]; onDeleted: () => void }) {
  const store = useNetworkStore();
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(group.name);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [picking, setPicking] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const pickRef = useRef<HTMLDivElement>(null);
  useClickOutside(pickRef, () => setPicking(false), picking);

  useEffect(() => setName(group.name), [group.name]);
  useEffect(() => {
    if (!confirmDelete) return;
    const t = setTimeout(() => setConfirmDelete(false), 4000);
    return () => clearTimeout(t);
  }, [confirmDelete]);

  async function rename() {
    const label = name.trim();
    setRenaming(false);
    if (!label || label === group.name) return setName(group.name);
    const r = await store.renameGroup(group.id, label);
    if (!r.ok) setName(group.name);
  }

  async function remove() {
    if (!confirmDelete) return setConfirmDelete(true);
    const r = await store.deleteGroup(group.id);
    if (r.ok) {
      toast.success(`Groupe « ${group.name} » supprimé — ses contacts restent dans le Réseau.`);
      onDeleted();
    }
  }

  async function toggle(c: Contact) {
    setBusyId(c.id);
    await store.setMembership(group.id, c.id, !group.memberIds.includes(c.id));
    setBusyId(null);
  }

  const shown = contacts.filter((c) => !q.trim() || c.name.toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <div className="r-grouphead" style={{ "--tc": `var(--grp-${group.tone})` } as CSSProperties}>
      <span className="r-gdot" aria-hidden="true" />
      {renaming ? (
        <input
          autoFocus
          className="field-in r-rename"
          aria-label="Nouveau nom du groupe"
          value={name}
          maxLength={48}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => void rename()}
          onKeyDown={(e) => {
            if (e.key === "Enter") void rename();
            if (e.key === "Escape") {
              setName(group.name);
              setRenaming(false);
            }
          }}
        />
      ) : (
        <button type="button" className="r-gname" onClick={() => setRenaming(true)} title="Renommer le groupe">
          {group.name}
          <Icon name="pen" size={12} />
        </button>
      )}
      <span className="r-gcount">
        {group.memberIds.length} membre{group.memberIds.length > 1 ? "s" : ""}
      </span>
      <div className="grow" />
      <div className="dd" ref={pickRef}>
        <button type="button" className="btn btn-sm btn-ghost" aria-expanded={picking} onClick={() => setPicking((v) => !v)}>
          <Icon name="plus" size={12} strokeWidth={2.2} /> Ajouter des contacts
        </button>
        {picking ? (
          <div className="menu r-picker r-menu-right" role="dialog" aria-label={`Membres de ${group.name}`}>
            <input
              autoFocus
              className="field-in"
              placeholder="Filtrer…"
              aria-label="Filtrer les contacts"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && setPicking(false)}
            />
            <ul>
              {shown.map((c) => {
                const member = group.memberIds.includes(c.id);
                return (
                  <li key={c.id}>
                    <label className={`r-pick${member ? " on" : ""}`}>
                      <input type="checkbox" checked={member} disabled={busyId === c.id} onChange={() => void toggle(c)} />
                      <Avatar contact={c} size="sm" />
                      <span className="r-ellip">{c.name}</span>
                    </label>
                  </li>
                );
              })}
              {shown.length === 0 ? <li className="r-dim r-pick-empty">Aucun contact.</li> : null}
            </ul>
          </div>
        ) : null}
      </div>
      <button type="button" className={`btn btn-sm ${confirmDelete ? "btn-ghost r-danger" : "btn-subtle"}`} onClick={() => void remove()}>
        {confirmDelete ? "Confirmer la suppression" : "Supprimer le groupe"}
      </button>
    </div>
  );
}
