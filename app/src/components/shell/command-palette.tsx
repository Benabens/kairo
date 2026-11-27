"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Command } from "cmdk";
import { useMarkOf } from "@/components/history/company-history";
import { offerMark, standingOf, type OfferMark } from "@/lib/company-history";
import { entreprisesHref } from "@/lib/company-book";
import { localToday } from "@/lib/company-process";
import { compareByScore, isProvisionalScore, SPACE_LABELS, SPACES } from "@/lib/constants";

import { foldText, matchesWords, SEARCH_LIMIT, SEARCH_MIN_CHARS, searchWords, splitRetired } from "@/lib/search";
import { leaveOverlay } from "@/lib/offer-nav";
import { offerHref, opensElsewhere } from "@/lib/offer-route";
import { cityOf } from "@/lib/inbox";
import { EXPIRED_BADGE } from "@/lib/offer-health";
import { ScoreBadge } from "@/components/ui/atoms";
import { openOfferInNewTab } from "@/components/ui/offer-link";
import { selectHistoryIndex, useAppState, useAppStore } from "@/lib/store";
import { useSpace } from "@/lib/space";
import { matchesQuery } from "@/lib/reseau/contacts";
import { useNetworkState, useNetworkStore } from "@/lib/reseau/store";
import type { Opportunity } from "@/lib/types";
import { read } from "@/lib/read";

/** Délai après la dernière frappe avant d'interroger le serveur. */
const REMOTE_DEBOUNCE_MS = 180;

/** Résultats serveur d'une requête (ids : les lignes vivent dans le store). */
interface RemoteResult {
  key: string;
  ids: string[];
}

/** L'offre choisie au clavier (Cmd / Ctrl + Entrée) : lue sur l'élément sélectionné de la palette. */
function selectedOfferId(): string | null {
  return document.querySelector<HTMLElement>(".cmdk [cmdk-item][data-selected='true'][data-offer]")?.dataset.offer ?? null;
}

/**
 * La palette elle-même (⌘K), chargée à part : cmdk et la recherche ne pèsent pas sur le premier
 * chargement des écrans (chantier chargement, 27/11/2026). Montée seulement ouverte ; l'ouverture,
 * les raccourcis et le préchargement vivent dans `command-menu.tsx`.
 */
export function CommandPalette({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState("");
  const router = useRouter();
  const pathname = usePathname();
  const store = useAppStore();
  const state = useAppState();
  const { space, setSpace } = useSpace();
  const network = useNetworkState();
  const networkStore = useNetworkStore();
  const markOf = useMarkOf();
  // Le focus revient à l'élément qui avait ouvert la palette (une ligne de l'Inbox, le bouton Chercher), sauf si
  // l'action choisie l'a déjà posé ailleurs (une fiche qui s'ouvre prend le sien) : sans ça, Échap le laissait sur <body>.
  const [opener] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null));
  useEffect(
    () => () => {
      const now = document.activeElement;
      if (opener?.isConnected && (!now || now === document.body || !now.isConnected)) opener.focus({ preventScroll: true });
    },
    [opener],
  );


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
  // Annonces retirées vues par la recherche (125) : elles descendent sous les offres ouvertes.
  const [retiredIds, setRetiredIds] = useState<ReadonlySet<string>>(() => new Set());
  const seq = useRef(0);
  // Montée seulement dans le navigateur, à l'ouverture (`command-menu.tsx`) : la plateforme se lit tout de suite,
  // sans afficher « ⌘ » le temps d'une image sous Windows.
  const [mac] = useState(() => /Mac|iPhone|iPad/.test(navigator.platform));

  useEffect(() => {
    if (!active) {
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
        const { rows, expired } = await read("search-offers", key);
        // Réponse valide pour sa requête, même dépassée : on la garde en cache.
        store.absorb(rows);
        const gone = Object.keys(expired);
        if (gone.length) setRetiredIds((prev) => new Set([...prev, ...gone]));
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
  }, [active, key, store]);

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
  // Une offre suivie retirée est connue dès le chargement ; les autres, par la recherche.
  const { open: openResults, retired: retiredResults } = useMemo(
    () => splitRetired(results, new Set([...retiredIds, ...Object.keys(state.offerExpiries)])),
    [results, retiredIds, state.offerExpiries],
  );

  // Entrées statiques : filtrées sur le libellé, sans accents ni casse.
  const folded = foldText(query.trim());
  const showsStatic = (label: string) => folded === "" || foldText(label).includes(folded);

  function run(action: () => void) {
    onClose();
    action();
  }

  /**
   * Navigation seulement si la route change : un `push` vers la route
   * courante rejoue tout le layout serveur (bootstrap Supabase, ~2,5 s) pour
   * rien — et le rendu qui en résulte volait le focus à la palette.
   * Une fiche ouverte se ferme : sur le même écran par le retour arrière (son adresse s'en va),
   * vers un autre écran en remplaçant son adresse (pas d'entrée d'historique en trop).
   */
  function go(href: string) {
    if (store.getState().drawerId) {
      if (pathname === href) return store.closeDrawer();
      leaveOverlay();
      store.closeDrawer();
      router.replace(href);
      return;
    }
    if (pathname !== href) router.push(href);
  }

  /**
   * L'offre s'ouvre en fiche par-dessus l'écran courant, son adresse suit (`/offres/<id>`) : le
   * retour arrière y ramène. Plus de saut vers l'Inbox ou le Pipeline (refonte du 21/10).
   */
  function openOpportunity(opp: Opportunity) {
    // Une seule fenêtre à la fois : la fiche d'offre remplace une fiche contact ou la Capture.
    networkStore.closeContact();
    store.openDrawer(opp.id);
  }

  const nav: { label: string; href: string }[] = [
    { label: "Aller à Aujourd'hui", href: "/" },
    { label: "Aller à l'Inbox", href: "/inbox" },
    { label: "Aller au Pipeline", href: "/pipeline" },
    { label: "Aller aux Entreprises", href: "/entreprises" },
    { label: "Aller aux Échéances", href: "/echeances" },
    { label: "Aller aux Entretiens", href: "/entretiens" },
    { label: "Aller à l'Entraînement : où j'en suis", href: "/entrainement" },
    { label: "S'entraîner : lancer une séance", href: "/entrainement/serie" },
    { label: "Entraînement : Entretien technique", href: "/entrainement/technique" },
    { label: "Entraînement : Entretien fit", href: "/entrainement/fit" },
    { label: "Entraînement : Code", href: "/entrainement/code" },
    { label: "Entraînement : toutes les questions", href: "/entrainement/questions" },
    { label: "Entraînement : préparation par entreprise", href: "/entrainement/preparation" },
    { label: "Aller aux Leviers", href: "/leviers" },
    { label: "Leviers : veille compétences", href: "/leviers/veille" },
    { label: "Leviers : questions vues en vrai", href: "/leviers/vues-en-vrai" },
    { label: "Aller au Réseau", href: "/reseau" },
    { label: "Chercher un chemin vers une entreprise", href: "/reseau/chemins" },
    { label: "Aller à la Capture", href: "/capture" },
    { label: "Aller aux Réglages", href: "/reglages" },
  ];
  const navShown = nav.filter((n) => showsStatic(n.label));
  // Capture : aussi trouvée par « capture », « contact », « rencontre ».
  const captureShown =
    network.available && ["Noter une rencontre", "capture contact réseau"].some((l) => showsStatic(l));
  const contacts = network.available && active ? network.contacts.filter((c) => matchesQuery(c, query)).slice(0, 8) : [];
  const spacesShown = SPACES.filter((s) => showsStatic(`Espace : ${s.label}`));
  // Les entreprises où une candidature est partie, par leur nom ou un alias explicite : vers la page Entreprises.
  const companies = active ? companiesMatching(selectHistoryIndex(state), words) : [];
  const pendingRemote = searching && remote?.key !== key;

  return (
    <>
      <div className="cmdk-back" onClick={() => onClose()} />
      <Command
        className="cmdk"
        label="Palette de commandes"
        loop
        shouldFilter={false}
        onKeyDown={(e) => {
          // Échap ferme la palette seule : marqué traité, il ne ferme plus la fiche ouverte dessous
          // (use-modal-accessibility ignore une touche déjà traitée).
          if (e.key === "Escape") {
            e.preventDefault();
            onClose();
          }
          // Cmd / Ctrl + Entrée sur une offre : sa page dans un nouvel onglet (la palette reste ouverte).
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            const id = selectedOfferId();
            if (id) {
              e.preventDefault();
              openOfferInNewTab(id);
            }
          }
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
                : "Aucun résultat. Élargis ta requête."}
          </Command.Empty>

          {navShown.length > 0 ? (
            <Command.Group heading="Navigation">
              {navShown.map((n) => (
                <CmdItem key={n.href} label={n.label} onSelect={() => run(() => go(n.href))} go />
              ))}
            </Command.Group>
          ) : null}

          {captureShown || spacesShown.length > 0 ? (
            <Command.Group heading="Actions">
              {captureShown ? (
                <CmdItem label="Noter une rencontre" value="capture noter une rencontre contact" go onSelect={() => run(() => go("/capture"))} />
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

          {companies.length > 0 ? (
            <Command.Group heading="Entreprises">
              {companies.map((c) => (
                <CmdItem
                  key={c.key}
                  label={c.name}
                  value={`entreprise ${c.key}`}
                  mark={c.mark}
                  go
                  onSelect={() => run(() => go(entreprisesHref(c.name)))}
                />
              ))}
            </Command.Group>
          ) : null}

          {openResults.length > 0 ? (
            <Command.Group heading={pendingRemote ? "Offres · recherche dans tout le catalogue…" : "Offres"}>
              {openResults.map((opp) => (
                <OfferItem key={opp.id} opp={opp} space={space} mark={markOf(opp)} onOpen={() => run(() => openOpportunity(opp))} />
              ))}
            </Command.Group>
          ) : null}
          {retiredResults.length > 0 ? (
            <Command.Group heading="Annonces retirées">
              {retiredResults.map((opp) => (
                <OfferItem key={opp.id} opp={opp} space={space} mark={markOf(opp)} retired onOpen={() => run(() => openOpportunity(opp))} />
              ))}
            </Command.Group>
          ) : null}
        </Command.List>
        {results.length > 0 ? (
          <p className="cmdk-foot" aria-hidden="true">
            <span><kbd>↵</kbd> ouvrir la fiche</span>
            <span><kbd>{mac ? "⌘" : "Ctrl"}</kbd><kbd>↵</kbd> nouvel onglet</span>
          </p>
        ) : null}
      </Command>
    </>
  );
}

/** Les entreprises de l'historique dont le nom (ou un alias explicite) contient tous les mots ; cinq au plus. */
function companiesMatching(index: ReturnType<typeof selectHistoryIndex>, typed: string[]): { key: string; name: string; mark: OfferMark | null }[] {
  const today = localToday();
  // Sans casse ni accents, comme les noms comparés (« générale » trouve Société Générale).
  const words = typed.map(foldText);
  const out: { key: string; name: string; mark: OfferMark | null }[] = [];
  for (const history of new Set(index.byKey.values())) {
    if (out.length >= 5) break;
    const names = [foldText(history.name), ...history.keys];
    if (!words.every((w) => names.some((n) => n.includes(w)))) continue;
    // Le nom sous lequel on la cherche (« amazon » → Amazon, pas AWS), sinon le plus récent.
    const spelled = [...new Set(history.applications.map((p) => p.company))].find((n) => words.every((w) => foldText(n).includes(w))) ?? history.name;
    const standing = standingOf(spelled, null, index);
    if (!standing || standing.sent.length === 0) continue;
    out.push({ key: history.keys[0], name: spelled, mark: offerMark(standing, today) });
  }
  return out;
}

function CmdItem({
  label,
  value,
  hint,
  mark,
  go,
  onSelect,
}: {
  label: string;
  value?: string;
  hint?: string;
  /** L'historique de l'entreprise (« Refus le 12/03 pour … ») : dit, jamais cliquable à part. */
  mark?: OfferMark | null;
  go?: boolean;
  onSelect: () => void;
}) {
  return (
    <Command.Item className="cmdk-item" value={value ?? label} onSelect={onSelect}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        {go ? <path d="M5 12h14m-6-6 6 6-6 6" /> : <path d="m13 2-9 13h7l-1 7 9-13h-7z" />}
      </svg>
      <span className="cmdk-label">{label}</span>
      {mark ? <span className={`hist-mark cmdk-mark ${mark.tone}`} title={mark.detail}>{mark.text}</span> : null}
      {hint ? <span className="hint">{hint}</span> : null}
    </Command.Item>
  );
}

/**
 * Une offre trouvée : une ligne, dans cet ordre — la note (alignée), le titre (rogné), l'entreprise
 * et le lieu, l'historique de l'entreprise (« Refus le 12/03 pour … »), l'espace quand ce n'est
 * pas celui de l'écran, « Retirée » quand l'annonce l'est.
 * L'élément est un vrai lien vers la page de l'offre : clic = la fiche, Cmd / Ctrl / Maj + clic,
 * molette ou « Ouvrir dans un nouvel onglet » = la page complète, comme tout lien.
 */
function OfferItem({
  opp,
  space,
  mark = null,
  retired = false,
  onOpen,
}: {
  opp: Opportunity;
  space: Opportunity["space"];
  mark?: OfferMark | null;
  retired?: boolean;
  onOpen: () => void;
}) {
  const place = opp.remote || opp.location.trim() ? cityOf(opp) : "";
  const otherSpace = opp.space !== space;
  const label = [
    opp.title,
    opp.company,
    place,
    opp.score === null ? "pas encore noté" : `score ${opp.score}`,
    mark ? mark.text.toLowerCase() : "",
    otherSpace ? `espace ${SPACE_LABELS[opp.space]}` : "",
    retired ? "annonce retirée" : "",
  ].filter(Boolean).join(", ");
  return (
    <Command.Item asChild value={`opp ${opp.id}`} onSelect={onOpen}>
      <a
        className={`cmdk-item cmdk-offer${retired ? " retired" : ""}`}
        href={offerHref(opp.id)}
        data-offer={opp.id}
        aria-label={label}
        draggable={false}
        // Avant le clic de cmdk (qui choisit l'élément) : un clic modifié reste au navigateur
        // (nouvel onglet), un clic simple n'y va pas (la fiche s'ouvre par `onSelect`).
        onClickCapture={(e) => {
          if (opensElsewhere(e)) e.stopPropagation();
          else e.preventDefault();
        }}
      >
        <ScoreBadge score={opp.score} provisional={isProvisionalScore(opp)} />
        <span className="cmdk-title">{opp.title}</span>
        <span className="cmdk-meta">
          {opp.company}
          {place ? <span className="cmdk-place"> · {place}</span> : null}
        </span>
        {mark ? <span className={`hist-mark cmdk-mark ${mark.tone}`} title={mark.detail}>{mark.text}</span> : null}
        {otherSpace ? <span className="cmdk-space">{SPACE_LABELS[opp.space]}</span> : null}
        {retired ? <span className="state-badge retired">{EXPIRED_BADGE}</span> : null}
      </a>
    </Command.Item>
  );
}
