"use client";

/**
 * Sidebar « C » de la DA « AIApply » (choix de Ben du 26/10, capture design-refs/aiapply/choix-ben-26-10/
 * 3-sidebar-C.jpg ; docs/refonte-aiapply/RAPPORT.md) : un panneau blanc flottant de 216 px, libellés en
 * ligne — le logo, « Rechercher ⌘K », une entrée par écran, des pastilles violettes là où quelque chose
 * attend (Aujourd'hui : les échéances du jour ; Inbox : signaux nouveaux depuis ton dernier
 * passage), l'état du scan et l'avatar en pied (menu : thème, Réglages, Aide, déconnexion).
 * ≤ 920 px : rail d'icônes de 64 px, le libellé en bulle au survol et au focus (le nom du lien est porté
 * par `aria-label`, qui commence par le libellé visible). Chaque entrée mène à un écran qui existe.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { SPACES } from "@/lib/constants";
import { inProgressCount } from "@/lib/pipeline-funnel";
import { formatCount, formatDateShort, formatRelative } from "@/lib/format";
import { selectInboxCounts, selectLastRun, selectTracked, useAppState } from "@/lib/store";
import { useSpace } from "@/lib/space";
import { useNetworkState } from "@/lib/reseau/store";
import { supabaseConfigured } from "@/lib/supabase";
import { setTheme, useTheme } from "@/lib/theme-client";
import { userInitials, userPrimaryLine, userSecondaryLine } from "@/lib/user";
import { useAgendaEntries } from "@/components/agenda/use-agenda";
import { upcomingOf } from "@/lib/agenda/agenda";
import { useClickOutside } from "@/components/reseau/ui";
import { Switch } from "@/components/ui/switch";
import { Icon, type IconName } from "@/components/ui/icons";
import { KairoMark } from "./brand";

/** Pastille au-delà de 99 : « 99+ » (la valeur exacte reste dans le nom du lien). */
function badgeText(n: number): string {
  return n > 99 ? "99+" : String(n);
}

function RailLink({ href, icon, label, active, badge, hint, title }: { href: string; icon: IconName; label: string; active: boolean; badge?: number; hint?: string; title?: string }) {
  // Le nom du lien commence par le libellé visible et porte le compteur en clair (« Inbox, 3 nouveaux ») :
  // la pastille est décorative.
  const name = badge ? `${label}, ${formatCount(badge)} ${hint ?? ""}`.trim() : label;
  return (
    <Link className={`side-link${active ? " active" : ""}`} href={href} aria-current={active ? "page" : undefined} aria-label={name} title={title}>
      <Icon name={icon} size={18} />
      <span className="side-label" aria-hidden="true">{label}</span>
      {badge ? <span className="rail-badge" aria-hidden="true">{badgeText(badge)}</span> : null}
    </Link>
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

  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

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
    <aside className="sidebar sbar" aria-label="Navigation principale">
      <Link className="brand" href="/" aria-label="Kairo — accueil">
        <KairoMark className="mark" size={32} />
      </Link>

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

      <span className="rail-sep" aria-hidden="true" />
      <nav className="side-sec" aria-label="Analyse">
        {/* Les deux écrans d'analyse vivent dans Réglages (sections) : on y mène directement. */}
        <RailLink href="/reglages#candidater-plateformes" icon="chart" label="Candidatures" active={false} title="Réussite du copilote par plateforme (Réglages)" />
        <RailLink href="/reglages#sources" icon="sources" label="Sources" active={false} title="Entreprises suivies et historique des scans (Réglages)" />
      </nav>

      <div className="side-foot">
        <nav className="side-sec" aria-label="Support">
          <RailLink href="/aide/extension" icon="help" label="Aide" active={isActive("/aide")} />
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
              <Link className="side-menu-item" href="/aide/extension">
                <Icon name="help" size={15} />
                Aide
              </Link>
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
