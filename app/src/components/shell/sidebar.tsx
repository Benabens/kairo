"use client";

/**
 * Sidebar (refonte « Kravio », 17/10/2026 — docs/refonte/RAPPORT.md) : logo, recherche ⌘K,
 * trois sections titrées (Navigation, Analyse, Support), le Pipeline déplié en arborescence
 * par étape, et la carte du compte en pied (avatar, nom, e-mail, menu : thème, Réglages,
 * Aide, déconnexion). Rien de nouveau n'est inventé : chaque entrée mène à un écran qui existe.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { KANBAN_COLUMNS, SPACES } from "@/lib/constants";
import { formatCount, formatDateShort, formatRelative } from "@/lib/format";
import { selectLastRun, selectTracked, useAppState } from "@/lib/store";
import { useSpace } from "@/lib/space";
import { useNetworkState } from "@/lib/reseau/store";
import { supabaseConfigured } from "@/lib/supabase";
import { setTheme, useTheme } from "@/lib/theme-client";
import { userInitials, userPrimaryLine, userSecondaryLine } from "@/lib/user";
import { useClickOutside } from "@/components/reseau/ui";
import { Switch } from "@/components/ui/switch";
import { Icon, type IconName } from "@/components/ui/icons";
import { KairoMark, KairoWordmark } from "./brand";

function SideLink({ href, icon, label, active, count, title, children }: { href: string; icon: IconName; label: string; active: boolean; count?: number | null; title?: string; children?: React.ReactNode }) {
  return (
    <Link className={`side-link${active ? " active" : ""}`} href={href} aria-current={active ? "page" : undefined} title={title}>
      <Icon name={icon} />
      <span className="side-label">{label}</span>
      {count != null ? <span className="side-count">{formatCount(count)}</span> : null}
      {children}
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
  const tracked = selectTracked(state, space);
  const byColumn = KANBAN_COLUMNS.map((c) => ({ col: c, n: tracked.filter((o) => o.application && c.statuses.includes(o.application.status)).length }));
  // Pied : lu depuis la session et la table `profile`, jamais en dur.
  const primary = userPrimaryLine(state.user, state.profile.headline);
  const secondary = userSecondaryLine(state.user, state.profile.headline);

  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));
  const onPipeline = isActive("/pipeline");
  // L'arborescence du Pipeline s'ouvre d'elle-même sur le Pipeline, se replie ailleurs ; le chevron la commande.
  const [treeOpen, setTreeOpen] = useState<boolean | null>(null);
  const expanded = treeOpen ?? onPipeline;

  // Menu du compte : Échap et clic extérieur le ferment, le focus revient au bouton.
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

  return (
    <aside className="sidebar">
      <Link className="brand" href="/" aria-label="Kairo — accueil">
        <KairoMark className="mark" size={32} />
        <KairoWordmark className="wordmark" height={23} />
      </Link>

      <button className="side-search" type="button" onClick={() => window.dispatchEvent(new Event("kairo:open-cmdk"))} aria-label="Rechercher (Cmd K)">
        <Icon name="search" size={15} />
        <span className="side-label">Rechercher…</span>
        <kbd aria-hidden="true">⌘K</kbd>
      </button>

      <nav className="side-sec" aria-label="Navigation">
        <p className="side-title" aria-hidden="true">Navigation</p>
        <SideLink href="/" icon="today" label="Aujourd'hui" active={isActive("/")} />
        <SideLink href="/inbox" icon="inbox" label="Inbox" active={isActive("/inbox")} />
        {/* Pipeline : le lien navigue, le chevron déplie les étapes (une par colonne du tableau). */}
        <div className="side-parent">
          <SideLink href="/pipeline" icon="pipeline" label="Pipeline" active={onPipeline} count={tracked.length} title={`${formatCount(tracked.length)} candidatures suivies dans ${spaceLabel}`} />
          <button
            type="button"
            className="side-chev"
            aria-expanded={expanded}
            aria-controls="side-pipeline-tree"
            aria-label={expanded ? "Replier les étapes du Pipeline" : "Déplier les étapes du Pipeline"}
            onClick={() => setTreeOpen(!expanded)}
          >
            <Icon name="chevron" size={13} strokeWidth={2} />
          </button>
        </div>
        <ul id="side-pipeline-tree" className="side-tree" hidden={!expanded}>
          {byColumn.map(({ col, n }) => (
            <li key={col.status}>
              <Link className="side-sub" href={`/pipeline?col=${col.status}`} title={`${col.label} : ${formatCount(n)} dans ${spaceLabel}`}>
                <span className="side-label">{col.label}</span>
                <span className="side-sub-n">{formatCount(n)}</span>
              </Link>
            </li>
          ))}
        </ul>
        <SideLink href="/entreprises" icon="table" label="Entreprises" active={isActive("/entreprises")} title="Chaque entreprise où tu as postulé : jusqu'où c'est allé, quand repostuler" />
        <SideLink href="/echeances" icon="flag" label="Échéances" active={isActive("/echeances")} title="Entretiens, tests et dates limites, jour par jour" />
        <SideLink href="/entretiens" icon="interview" label="Entretiens" active={isActive("/entretiens")} title="Tes entretiens et tests passés, et t'y entraîner" />
        <SideLink href="/leviers" icon="rise" label="Leviers" active={isActive("/leviers")} title="Compétitions, recherche, préparation des tests, projets : ce qui renforce ton dossier" />
        <SideLink href="/cv" icon="cv" label="Mon CV" active={isActive("/cv")} title="Chaque ligne de ton CV, prête pour l'entretien" />
        <SideLink href="/reseau" icon="users" label="Réseau" active={isActive("/reseau")} count={network.available ? network.contacts.length : null} title={network.available ? `${formatCount(network.contacts.length)} contacts dans ton réseau` : undefined} />
        <SideLink href="/capture" icon="pen" label="Capture" active={isActive("/capture")} title="Noter une rencontre (n)" />
        {/* Courrier (155-156) : la boîte Gmail du propriétaire ; pour les autres comptes, seulement
            quand l'adresse de suivi est ouverte (NEXT_PUBLIC_KAIRO_MAIL_FORWARD, miroir de KAIRO_MAIL_FORWARD) ou
            « Connecter Gmail » (NEXT_PUBLIC_KAIRO_MAIL_GMAIL, posé par scripts/setup-mail-oauth.sh, 177). */}
        {state.owner || process.env.NEXT_PUBLIC_KAIRO_MAIL_FORWARD === "1" || process.env.NEXT_PUBLIC_KAIRO_MAIL_GMAIL === "1" ? (
          <SideLink href="/courrier" icon="mail" label="Courrier" active={isActive("/courrier")} title="E-mails de recruteurs lus par Kairo" />
        ) : null}
      </nav>

      <nav className="side-sec" aria-label="Analyse">
        <p className="side-title" aria-hidden="true">Analyse</p>
        {/* Les deux écrans d'analyse vivent dans Réglages (sections) : on y mène directement. */}
        <SideLink href="/reglages#candidater-plateformes" icon="chart" label="Candidatures" active={false} title="Réussite du copilote par plateforme (Réglages)" />
        <SideLink href="/reglages#sources" icon="sources" label="Sources" active={false} title="Entreprises suivies et historique des scans (Réglages)" />
      </nav>

      <div className="side-foot">
        <nav className="side-sec" aria-label="Support">
          <p className="side-title" aria-hidden="true">Support</p>
          <SideLink href="/aide/extension" icon="help" label="Aide" active={isActive("/aide")} />
          <SideLink href="/reglages" icon="settings" label="Réglages" active={isActive("/reglages")} />
        </nav>

        {/* État du scraper seulement : la commande « Scanner » vit dans la topbar et ⌘K. */}
        <p className={`scan-last${state.scanning ? " scanning" : ""}`} aria-live="polite">
          <span className="scan-dot" aria-hidden="true" />
          <span className="txt">
            {state.scanning ? (
              "Scan en cours…"
            ) : lastRun ? (
              <>
                Dernier scan{" "}
                <time dateTime={lastRun.startedAt} title={formatDateShort(lastRun.startedAt)}>{formatRelative(lastRun.startedAt)}</time>
              </>
            ) : (
              "Aucun scan pour l'instant"
            )}
          </span>
        </p>

        <div className="side-card" ref={cardRef}>
          <Link className="side-me" href="/reglages" title={`Réglages — ${[primary, secondary].filter(Boolean).join(" · ")}`}>
            <span className="avatar" aria-hidden="true">{userInitials(state.user)}</span>
            <span className="who">
              <b>{primary}</b>
              {secondary ? <span>{secondary}</span> : null}
            </span>
            <span className="sr-only">Réglages</span>
          </Link>
          {state.owner ? <span className="plan" title="Compte du propriétaire : abonnement Claude, jamais facturé">Owner</span> : null}
          <button ref={moreRef} type="button" className="side-more" aria-expanded={menuOpen} aria-haspopup="true" aria-label="Menu du compte" onClick={() => setMenuOpen((v) => !v)}>
            <Icon name="updown" size={14} strokeWidth={2} />
          </button>
          {menuOpen ? (
            <div className="side-menu" role="group" aria-label="Compte">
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
