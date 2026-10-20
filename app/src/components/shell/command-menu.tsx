"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Command } from "cmdk";
import { compareByScore, SPACES } from "@/lib/constants";
import { searchOpportunities } from "@/lib/data-actions";
import { runScan } from "@/lib/scan";
import { foldText, matchesWords, SEARCH_LIMIT, SEARCH_MIN_CHARS, searchWords } from "@/lib/search";
import { useAppState, useAppStore } from "@/lib/store";
import { useSpace } from "@/lib/space";
import { matchesQuery } from "@/lib/reseau/contacts";
import { useNetworkState, useNetworkStore } from "@/lib/reseau/store";
import type { Opportunity } from "@/lib/types";

const SPACE_LABEL = Object.fromEntries(SPACES.map((s) => [s.id, s.label])) as Record<
  Opportunity["space"],
  string
>;

/** Délai après la dernière frappe avant d'interroger le serveur. */
const REMOTE_DEBOUNCE_MS = 180;

/** Résultats serveur d'une requête (ids : les lignes vivent dans le store). */
interface RemoteResult {
  key: string;
  ids: string[];
}

export function CommandMenu() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const router = useRouter();
  const pathname = usePathname();
  const store = useAppStore();
  const state = useAppState();
  const { space, setSpace } = useSpace();
  const network = useNetworkState();
  const networkStore = useNetworkStore();

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
        return;
      }
      // « n » partout : noter une rencontre (page Capture) — hors saisie, fenêtre ou palette ouverte.
      const el = e.target as HTMLElement;
      if (e.key !== "n" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (el.matches("input, textarea, select, [contenteditable]")) return;
      if (document.querySelector(".modal-wrap.open, .cmdk")) return;
      e.preventDefault();
      if (window.location.pathname === "/capture") document.getElementById("cap-note")?.focus();
      else router.push("/capture");
    }
    function onOpen() {
      setOpen(true);
    }
    document.addEventListener("keydown", onKey);
    window.addEventListener("kairo:open-cmdk", onOpen);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("kairo:open-cmdk", onOpen);
    };
  }, [router]);

  // Les 15 000 offres ne tiennent pas dans cmdk : on filtre nous-mêmes
  // (`shouldFilter={false}`), sur au moins 2 caractères, plafonné, meilleurs
  // scores d'abord. Deux sources fusionnées :
  // 1. les offres déjà chargées (pertinentes, suivies, espaces passés sur
  //    « Tous ») — résultat instantané à la frappe ;
  // 2. le serveur, qui cherche dans TOUT le catalogue (écartées et non scorées
  //    comprises, tous espaces) après un court délai — les lignes trouvées
  //    entrent dans le store pour que la fiche puisse s'ouvrir dessus.
  const opportunities = useMemo(
    () => Object.values(state.opportunities).sort(compareByScore),
    [state.opportunities],
  );
  const words = useMemo(() => searchWords(query), [query]);
  const key = words.join(" ");
  const active = key.length >= SEARCH_MIN_CHARS;

  const [remote, setRemote] = useState<RemoteResult | null>(null);
  const [searching, setSearching] = useState(false);
  const [remoteError, setRemoteError] = useState(false);
  const cache = useRef(new Map<string, string[]>());
  const seq = useRef(0);

  useEffect(() => {
    if (open) return;
    // Fermeture : on repart propre (requête, résultats, cache de la session).
    setQuery("");
    setRemote(null);
    setSearching(false);
    cache.current.clear();
    seq.current += 1;
  }, [open]);

  useEffect(() => {
    if (!open || !active) {
      setSearching(false);
      return;
    }
    const cached = cache.current.get(key);
    if (cached) {
      setRemote({ key, ids: cached });
      setSearching(false);
      return;
    }
    const id = ++seq.current;
    setSearching(true);
    setRemoteError(false);
    const timer = setTimeout(async () => {
      try {
        const rows = await searchOpportunities(key);
        // Réponse valide pour sa requête, même dépassée : on la garde en cache.
        store.absorb(rows);
        const ids = rows.map((o) => o.id);
        cache.current.set(key, ids);
        if (id === seq.current) setRemote({ key, ids });
      } catch (err) {
        console.error("[cmdk] recherche serveur échouée", err);
        // Les résultats locaux restent affichés, et on le dit.
        if (id === seq.current) setRemoteError(true);
      } finally {
        if (id === seq.current) setSearching(false);
      }
    }, REMOTE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [open, active, key, store]);

  const results = useMemo(() => {
    if (!active) return [];
    const byId = new Map<string, Opportunity>();
    for (const o of opportunities) {
      if (byId.size >= SEARCH_LIMIT) break;
      if (matchesWords(o, words)) byId.set(o.id, o);
    }
    if (remote?.key === key) {
      for (const id of remote.ids) {
        const o = state.opportunities[id];
        if (o) byId.set(id, o);
      }
    }
    return Array.from(byId.values()).sort(compareByScore).slice(0, SEARCH_LIMIT);
  }, [active, opportunities, words, remote, key, state.opportunities]);

  // Entrées statiques : filtrées sur le libellé, sans accents ni casse.
  const folded = foldText(query.trim());
  const showsStatic = (label: string) => folded === "" || foldText(label).includes(folded);

  function run(action: () => void) {
    setOpen(false);
    action();
  }

  /**
   * Navigation seulement si la route change : un `push` vers la route
   * courante rejoue tout le layout serveur (bootstrap Supabase, ~2,5 s) pour
   * rien — et le rendu qui en résulte volait le focus à la palette.
   */
  function go(href: string) {
    if (pathname !== href) router.push(href);
  }

  function openOpportunity(opp: Opportunity) {
    const tracked = !!state.applications[opp.id];
    // Une seule fenêtre à la fois : la fiche d'offre remplace une fiche contact ou la Capture.
    networkStore.closeContact();
    setSpace(opp.space);
    store.openDrawer(opp.id);
    go(tracked ? "/pipeline" : "/inbox");
  }

  if (!open) return null;

  const nav: { label: string; href: string }[] = [
    { label: "Aller à Aujourd'hui", href: "/" },
    { label: "Aller à l'Inbox", href: "/inbox" },
    { label: "Aller au Pipeline", href: "/pipeline" },
    { label: "Aller aux Échéances", href: "/echeances" },
    { label: "Aller aux Entretiens", href: "/entretiens" },
    { label: "Aller au Réseau", href: "/reseau" },
    { label: "Chercher un chemin vers une entreprise", href: "/reseau/chemins" },
    { label: "Aller à la Capture", href: "/capture" },
    { label: "Aller aux Réglages", href: "/reglages" },
  ];
  const navShown = nav.filter((n) => showsStatic(n.label));
  const scanShown = state.owner && showsStatic("Scanner maintenant");
  // Capture : aussi trouvée par « capture », « contact », « rencontre ».
  const captureShown =
    network.available && ["Noter une rencontre", "capture contact réseau"].some((l) => showsStatic(l));
  const contacts = network.available && active ? network.contacts.filter((c) => matchesQuery(c, query)).slice(0, 8) : [];
  const spacesShown = SPACES.filter((s) => showsStatic(`Espace : ${s.label}`));
  const pendingRemote = searching && remote?.key !== key;

  return (
    <>
      <div className="cmdk-back" onClick={() => setOpen(false)} />
      <Command
        className="cmdk"
        label="Palette de commandes"
        loop
        shouldFilter={false}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
        }}
      >
        <Command.Input
          placeholder="Rechercher une offre, un contact ou lancer une action…"
          autoFocus
          value={query}
          onValueChange={setQuery}
        />
        <Command.List className="cmdk-list">
          <Command.Empty className="cmdk-empty" role="status">
            {pendingRemote
              ? "Recherche dans tout le catalogue…"
              : remoteError
                ? "Catalogue injoignable : résultats locaux seulement. Réessaie dans un instant."
                : "Aucun résultat. Élargis ta requête, ou lance un scan."}
          </Command.Empty>

          {navShown.length > 0 ? (
            <Command.Group heading="Navigation">
              {navShown.map((n) => (
                <CmdItem key={n.href} label={n.label} onSelect={() => run(() => go(n.href))} go />
              ))}
            </Command.Group>
          ) : null}

          {scanShown || captureShown || spacesShown.length > 0 ? (
            <Command.Group heading="Actions">
              {captureShown ? (
                <CmdItem label="Noter une rencontre" value="capture noter une rencontre contact" go onSelect={() => run(() => go("/capture"))} />
              ) : null}
              {scanShown ? (
                <CmdItem label="Scanner maintenant" onSelect={() => run(() => runScan(store))} />
              ) : null}
              {spacesShown.map((s) => (
                <CmdItem
                  key={s.id}
                  label={`Espace : ${s.label}`}
                  value={`espace ${s.label}`}
                  onSelect={() => run(() => setSpace(s.id))}
                />
              ))}
            </Command.Group>
          ) : null}

          {contacts.length > 0 ? (
            <Command.Group heading="Contacts">
              {contacts.map((c) => (
                <CmdItem
                  key={c.id}
                  label={c.name}
                  value={`contact ${c.id}`}
                  hint={c.affiliations.find((a) => a.relation === "current")?.orgName}
                  go
                  onSelect={() => run(() => networkStore.openContact(c.id))}
                />
              ))}
            </Command.Group>
          ) : null}

          {results.length > 0 ? (
            <Command.Group heading={pendingRemote ? "Offres · recherche dans tout le catalogue…" : "Offres"}>
              {results.map((opp) => (
                <CmdItem
                  key={opp.id}
                  label={`${opp.company} — ${opp.title}`}
                  value={`opp ${opp.id}`}
                  hint={
                    (opp.score === null ? "—" : String(opp.score)) +
                    (opp.space === space ? "" : ` · ${SPACE_LABEL[opp.space]}`)
                  }
                  go
                  onSelect={() => run(() => openOpportunity(opp))}
                />
              ))}
            </Command.Group>
          ) : null}
        </Command.List>
      </Command>
    </>
  );
}

function CmdItem({
  label,
  value,
  hint,
  go,
  onSelect,
}: {
  label: string;
  value?: string;
  hint?: string;
  go?: boolean;
  onSelect: () => void;
}) {
  return (
    <Command.Item className="cmdk-item" value={value ?? label} onSelect={onSelect}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        {go ? <path d="M5 12h14m-6-6 6 6-6 6" /> : <path d="m13 2-9 13h7l-1 7 9-13h-7z" />}
      </svg>
      {label}
      {hint ? <span className="hint">{hint}</span> : null}
    </Command.Item>
  );
}
