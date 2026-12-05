"use client";

/**
 * Sidebar « C » de la DA « AIApply » (choix de Ben du 26/10, capture design-refs/aiapply/choix-ben-26-10/
 * 3-sidebar-C.jpg ; docs/refonte-aiapply/RAPPORT.md) : un panneau blanc flottant de 216 px, libellés en
 * ligne — le logo, « Rechercher ⌘K », une entrée par écran, des pastilles violettes là où quelque chose
 * attend (Aujourd'hui : les échéances du jour ; Inbox : signaux nouveaux depuis ton dernier
 * passage), l'état du scan et l'avatar en pied (menu : thème, Réglages, Aide, déconnexion).
 * ≤ 920 px : rail d'icônes de 64 px, le libellé en bulle au survol et au focus (le nom du lien est porté
 * par `aria-label`, qui commence par le libellé visible). Chaque entrée mène à un écran qui existe,
 * jamais à une section d'un autre écran.
 * Au-dessus de 920 px, la barre se replie en ce même rail (17/11) : bouton en tête, ou ⌘\ (Ctrl+\
 * ailleurs) ; le choix est gardé sur l'appareil et posé avant le premier rendu (`lib/sidebar.ts`).
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { SPACES } from "@/lib/constants";
import { MCP_PAGE_URL_FR } from "@/lib/mcp/page";
import { inProgressCount } from "@/lib/pipeline-funnel";
import { formatCount, formatDateShort, formatRelative } from "@/lib/format";
import { selectInboxCounts, selectLastRun, selectTracked, useAppState } from "@/lib/store";
import { useSpace } from "@/lib/space";
import { useNetworkState } from "@/lib/reseau/store";
import { supabaseConfigured } from "@/lib/supabase-env";
import { setTheme, useTheme } from "@/lib/theme-client";
import { isSidebarShortcut, SIDEBAR_WIDE } from "@/lib/sidebar";
import { getSidebar, setSidebar, useSidebar } from "@/lib/sidebar-client";
import { typingIn } from "@/lib/questions/keys";
import { userInitials, userPrimaryLine, userSecondaryLine } from "@/lib/user";
import { useAgendaEntries } from "@/components/agenda/use-agenda";
import { onPressLight, usePendingTarget } from "@/components/shell/nav-pending";
import { upcomingOf } from "@/lib/agenda/agenda";
import { useClickOutside } from "@/components/reseau/ui";
import { Switch } from "@/components/ui/switch";
import { Icon, type IconName } from "@/components/ui/icons";
import { KairoMark } from "./brand";
import { SupportButton } from "./support-button";

/** Pastille au-delà de 99 : « 99+ » (la valeur exacte reste dans le nom du lien). */
function badgeText(n: number): string {
  return n > 99 ? "99+" : String(n);
}

/** `lit` : allumé (la page affichée, ou celle qu'on vient de presser) ; `current` : la page affichée. */
type LinkState = { lit: boolean; current: boolean };

function RailLink({ href, icon, label, active, badge, hint, title }: { href: string; icon: IconName; label: string; active: LinkState; badge?: number; hint?: string; title?: string }) {
  // Le nom du lien commence par le libellé visible et porte le compteur en clair (« Inbox, 3 nouveaux ») :
  // la pastille est décorative.
  const name = badge ? `${label}, ${formatCount(badge)} ${hint ?? ""}`.trim() : label;
  return (
    <Link
      className={`side-link${active.lit ? " active" : ""}`}
      href={href}
      aria-current={active.current ? "page" : undefined}
      aria-label={name}
      title={title}
      onPointerDown={onPressLight}
    >
      <Icon name={icon} size={18} />
      <span className="side-label" aria-hidden="true">{label}</span>
      {badge ? <span className="rail-badge" aria-hidden="true">{badgeText(badge)}</span> : null}
    </Link>
  );
}

/** Mac (⌘) ou autre (Ctrl) : lu dans le navigateur, « Mac » au rendu serveur. */
function isMacPlatform(): boolean {
  return /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);
}
const noSubscribe = () => () => {};

/**
 * Replier / déplier la barre (au-dessus de 920 px). Un clic glisse ; ⌘\ (Ctrl+\) change d'un coup,
 * jamais pendant une saisie. `aria-expanded` dit l'état de la barre qu'il commande.
 */
function SidebarToggle({ controls }: { controls: string }) {
  const state = useSidebar();
  const mac = useSyncExternalStore(noSubscribe, isMacPlatform, () => true);
  const keys = mac ? "⌘\\" : "Ctrl+\\";

  useEffect(() => {
    const onMac = isMacPlatform();
    function onKey(e: KeyboardEvent) {
      if (e.defaultPrevented || e.repeat || !isSidebarShortcut(e, onMac) || typingIn(e.target)) return;
      if (!window.matchMedia(SIDEBAR_WIDE).matches) return;
      e.preventDefault();
      setSidebar(getSidebar() === "collapsed" ? "expanded" : "collapsed");
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const collapsed = state === "collapsed";
  const label = collapsed ? "Déplier la barre latérale" : "Replier la barre latérale";
  return (
    <button
      type="button"
      className="side-toggle"
      aria-label={label}
      aria-expanded={!collapsed}
      aria-controls={controls}
      aria-keyshortcuts={mac ? "Meta+\\" : "Control+\\"}
      onClick={(e) => {
        // La bulle s'éteint au clic et ne revient qu'une fois le pointeur sorti (aiapply.css).
        if (e.detail > 0) e.currentTarget.dataset.tipOff = "";
        setSidebar(collapsed ? "expanded" : "collapsed", { animate: true });
      }}
      onPointerLeave={(e) => delete e.currentTarget.dataset.tipOff}
    >
      <Icon name="sidebar" size={16} />
      <span className="side-tip" aria-hidden="true">
        {collapsed ? "Déplier" : "Replier"} <kbd>{keys}</kbd>
      </span>
    </button>
  );
}

export function Sidebar() {
  const pathname = usePathname();
  const state = useAppState();
  const { space } = useSpace();
  const network = useNetworkState();
  const lastRun = selectLastRun(state);
  const theme = useTheme();

  const spaceLabel = SPACES.find((s) => s.id === space)?.label ?? space;
  // Le compteur du Pipeline dit ce qui est en cours avec un employeur, pas le tas des envoyées (28/10/2026).
  const moving = inProgressCount(selectTracked(state, space).map((o) => o.application!.status));
  // Pied : lu depuis la session et la table `profile`, jamais en dur.
  const primary = userPrimaryLine(state.user, state.profile.headline);
  const secondary = userSecondaryLine(state.user, state.profile.headline);

  // Pastilles : seulement ce qui attend une action. Aujourd'hui : les échéances du jour, comme le
  // bloc Échéances les montre (plus de relances déduites ni de « en retard », décisions de Ben du
  // 28/10) ; Inbox : les signaux pertinents arrivés depuis ton dernier passage, dans l'espace courant.
  const agenda = useAgendaEntries({ prep: false });
  const dueNow = useMemo(() => upcomingOf(agenda.entries, agenda.today).filter((x) => x.day === agenda.today).length, [agenda]);
  const fresh = selectInboxCounts(state, space).fresh;

  const matches = (path: string, href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  // La barre montre où l'on va dès l'appui, avant que la page suivante n'arrive (une page hors de la
  // barre, une offre : aucun lien, comme à l'arrivée) ; `aria-current` reste sur la page affichée.
  const litPath = usePendingTarget()?.split("?")[0] ?? pathname;
  const isActive = (href: string): LinkState => ({ lit: matches(litPath, href), current: matches(pathname, href) });

  // Menu du compte : Échap et clic extérieur le ferment, le focus revient à l'avatar.
  const [menuOpen, setMenuOpen] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  useClickOutside(cardRef, () => setMenuOpen(false), menuOpen);
  useEffect(() => {
    if (!menuOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setMenuOpen(false);
        moreRef.current?.focus();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menuOpen]);
  useEffect(() => setMenuOpen(false), [pathname]);

  const scanText = state.scanning ? "Scan en cours…" : lastRun ? `Dernier scan ${formatRelative(lastRun.startedAt)}` : "Aucun scan pour l'instant";

  return (
    <aside className="sidebar sbar" id="kairo-sidebar" aria-label="Navigation principale">
      <div className="side-top">
        <Link className="brand" href="/" aria-label="Kairo — accueil">
          <KairoMark className="mark" size={32} />
        </Link>
        <SidebarToggle controls="kairo-sidebar" />
      </div>

      <button className="side-search" type="button" onClick={() => window.dispatchEvent(new Event("kairo:open-cmdk"))} aria-label="Rechercher (Cmd K)">
        <Icon name="search" size={18} />
        <span className="side-label" aria-hidden="true">Rechercher</span>
        <kbd aria-hidden="true">⌘K</kbd>
      </button>

      <nav className="side-sec" aria-label="Navigation">
        <RailLink href="/" icon="today" label="Aujourd'hui" active={isActive("/")} badge={dueNow} hint={dueNow > 1 ? "échéances aujourd'hui" : "échéance aujourd'hui"} />
        <RailLink href="/inbox" icon="inbox" label="Inbox" active={isActive("/inbox")} badge={fresh} hint={fresh > 1 ? `nouveaux dans ${spaceLabel}` : `nouveau dans ${spaceLabel}`} />
        <RailLink href="/pipeline" icon="pipeline" label={moving ? `Pipeline · ${formatCount(moving)}` : "Pipeline"} active={isActive("/pipeline")} title={`${formatCount(moving)} candidature${moving > 1 ? "s" : ""} en cours (Réponse, Entretien, Offre)`} />
        <RailLink href="/entreprises" icon="table" label="Entreprises" active={isActive("/entreprises")} />
        <RailLink href="/labos" icon="flask" label="Labos" active={isActive("/labos")} title="Programmes de recherche d'été en labo, et ton éligibilité" />
        <RailLink href="/echeances" icon="flag" label="Échéances" active={isActive("/echeances")} />
        <RailLink href="/entretiens" icon="interview" label="Entretiens" active={isActive("/entretiens")} />
        <RailLink href="/entrainement" icon="level" label="Entraînement" active={isActive("/entrainement")} />
        <RailLink href="/competences" icon="book" label="Mes compétences" active={isActive("/competences")} />
        <RailLink href="/leviers" icon="rise" label="Leviers" active={isActive("/leviers")} />
        <RailLink href="/cv" icon="cv" label="Mon CV" active={isActive("/cv")} />
        <RailLink href="/reseau" icon="users" label={network.available ? `Réseau · ${formatCount(network.contacts.length)}` : "Réseau"} active={isActive("/reseau")} />
        <RailLink href="/capture" icon="pen" label="Capture" active={isActive("/capture")} />
        {/* Courrier (155-156) : la boîte Gmail du propriétaire ; pour les autres comptes, seulement
            quand l'adresse de suivi est ouverte (NEXT_PUBLIC_KAIRO_MAIL_FORWARD, miroir de KAIRO_MAIL_FORWARD) ou
            « Connecter Gmail » (NEXT_PUBLIC_KAIRO_MAIL_GMAIL, posé par scripts/setup-mail-oauth.sh, 177). */}
        {state.owner || process.env.NEXT_PUBLIC_KAIRO_MAIL_FORWARD === "1" || process.env.NEXT_PUBLIC_KAIRO_MAIL_GMAIL === "1" ? (
          <RailLink href="/courrier" icon="mail" label="Courrier" active={isActive("/courrier")} />
        ) : null}
      </nav>

      {/* Plus de rubrique « Analyse » (retour de Ben du 02/11 : « Candidatures » et « Sources » ne
          disaient pas où elles menaient — deux sections de Réglages) : Entreprises suivies vit dans
          Réglages › Profil de recherche, la réussite par plateforme dans Réglages › Avancé. */}

      <div className="side-foot">
        <nav className="side-sec" aria-label="Support">
          {/* Aide = le guide du connecteur MCP (landing) : depuis le retrait du copilote (02/12), Claude ou
              ChatGPT remplit les candidatures. Un <a>, jamais un <Link> : la page vit hors de l'app. */}
          <a className="side-link" href={MCP_PAGE_URL_FR} aria-label="Aide">
            <Icon name="help" size={18} />
            <span className="side-label" aria-hidden="true">Aide</span>
          </a>
          <SupportButton />
          <RailLink href="/reglages" icon="settings" label="Réglages" active={isActive("/reglages")} />
        </nav>

        {/* État du scraper seulement : la commande « Scanner » vit dans l'en-tête de l'Inbox et ⌘K. */}
        <p className={`scan-last${state.scanning ? " scanning" : ""}`} aria-live="polite">
          <span className="scan-dot" aria-hidden="true" />
          <span className="side-label">
            {lastRun && !state.scanning ? (
              <>
                Dernier scan <time dateTime={lastRun.startedAt} title={formatDateShort(lastRun.startedAt)}>{formatRelative(lastRun.startedAt)}</time>
              </>
            ) : (
              scanText
            )}
          </span>
        </p>

        <div className="side-card" ref={cardRef}>
          <button
            ref={moreRef}
            type="button"
            className="side-me"
            aria-expanded={menuOpen}
            aria-haspopup="true"
            aria-label={`Compte : ${[primary, secondary].filter(Boolean).join(" · ")}`}
            onClick={() => setMenuOpen((v) => !v)}
          >
            <span className="avatar" aria-hidden="true">{userInitials(state.user)}</span>
          </button>
          {menuOpen ? (
            <div className="side-menu" role="group" aria-label="Compte">
              <div className="side-menu-who">
                <b>{primary}</b>
                {secondary ? <span>{secondary}</span> : null}
                {state.owner ? <span className="plan" title="Compte du propriétaire : abonnement Claude, jamais facturé">Owner</span> : null}
              </div>
              <Switch
                label="Thème clair"
                hint="Sombre par défaut"
                checked={theme === "light"}
                onChange={(e) => setTheme(e.currentTarget.checked ? "light" : "dark")}
              />
              <Link className="side-menu-item" href="/reglages">
                <Icon name="settings" size={15} />
                Réglages
              </Link>
              <a className="side-menu-item" href={MCP_PAGE_URL_FR}>
                <Icon name="help" size={15} />
                Aide
              </a>
              {supabaseConfigured ? (
                <a className="side-menu-item" href="/auth/signout">
                  <Icon name="logout" size={15} />
                  Se déconnecter
                </a>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </aside>
  );
}
