"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  ADMIN_HREF,
  ADMIN_NAV,
  ADMIN_SIDE_KEY,
  PHONE_BAR,
  PHONE_MORE,
  activeSection,
  anchorId,
  entryName,
  goChord,
  moreBadge,
  navEntry,
  refreshDue,
  type AdminAnchor,
  type AdminNavEntry,
  type AdminSection,
  type NavBadge,
} from "@/lib/admin/nav";
import { typingIn } from "@/lib/questions/keys";
import { SIDEBAR_WIDE, isSidebarShortcut } from "@/lib/sidebar";
import { supabaseConfigured } from "@/lib/supabase-env";
import { setTheme, useTheme } from "@/lib/theme-client";
import { userInitials, type SessionUser } from "@/lib/user";
import { KairoMark } from "@/components/shell/brand";
import { onPressLight, usePendingTarget } from "@/components/shell/nav-pending";
import { Icon } from "@/components/ui/icons";
import { Switch } from "@/components/ui/switch";
import { PALETTE_TRIGGER, openAdminShortcuts } from "./admin-command-menu";
import { useMac } from "./use-mac";

/**
 * La barre de l'administration (admin v3) : jumelle de celle de l'app, sans la toucher. Sept entrées
 * lues dans `lib/admin/nav.ts` (le même modèle que la palette), leurs pastilles tirées de la vue
 * d'ensemble que la mise en page a déjà lue : la barre n'appelle rien elle-même.
 *
 * Repli : `data-admin-side="collapsed"` sur <html>, gardé sur l'appareil à part de celui de l'app,
 * posé avant le premier rendu par le script de la mise en page. Bouton ou ⌘\ (jamais pendant une
 * saisie) ; au clavier le repli est immédiat, à la souris il glisse (admin-shell.css). De 641 à 920 px
 * la barre est un rail ; à 640 px et moins, une barre du bas et la feuille « Plus ».
 *
 * Clavier : G puis la lettre d'une section, « ? » pour la liste des raccourcis. Les liens sont dans un
 * <nav> : `ScreenCache` (layout racine) les précharge à l'intention, jamais à l'apparition.
 */
const SIDE_EVENT = "kairo:admin-side";
const SIDE_ID = "kairo-admin-side";
const SHEET_ID = "kairo-admin-more";
const MENU_ID = "kairo-admin-account";
const NO_ANCHORS: readonly AdminAnchor[] = [];

const root = () => document.documentElement;
const readCollapsed = () => root().dataset.adminSide === "collapsed";
function subscribeSide(cb: () => void): () => void {
  window.addEventListener(SIDE_EVENT, cb);
  return () => window.removeEventListener(SIDE_EVENT, cb);
}

/** Le glissement de la colonne de contenu en cours, s'il y en a un (un seul à la fois). */
let glide: Animation | null = null;

/**
 * Pose l'état sur <html>. `instant` : sans glissement (clavier, arrivée dans l'admin).
 *
 * À la souris, la colonne de contenu suit la barre : sa marge change une seule fois (une mise en page),
 * puis la page rejoint sa place en `transform` (FLIP), au pas de la barre. Durée et courbe sont lues sur la
 * transition de la barre elle-même, donc sur les tokens, et raccourcies comme elle quand un second geste
 * la retourne en route : le départ se fait de la place à l'écran, sans saut. Sans ce glissement, le
 * contenu passait sous la barre le temps du repli. Rien au repos : l'animation ne laisse aucun transform.
 * Pas de glissement quand la barre ne glisse pas (clavier, mouvement réduit, rail imposé), ni quand la
 * fiche d'un compte est ouverte : elle est `position: fixed` dans la colonne, un transform sur son
 * ancêtre la ré-ancrerait le temps du trajet. Ouverte en route, elle arrête le glissement.
 */
function applySide(collapsed: boolean, instant: boolean): void {
  const el = root();
  const wrap = document.querySelector<HTMLElement>(".adm-shell > .adm-wrap");
  const page = wrap?.querySelector<HTMLElement>(":scope > .adm") ?? wrap;
  const canGlide = typeof CSSTransition !== "undefined" && typeof wrap?.animate === "function";
  const column = !instant && canGlide && wrap && page && !wrap.querySelector(".acc-panel") ? { wrap, page } : null;
  const from = column ? column.page.getBoundingClientRect().left : 0; // la place à l'écran, glissement en cours compris
  if (instant) el.dataset.adminSideInstant = "";
  if (collapsed) el.dataset.adminSide = "collapsed";
  else delete el.dataset.adminSide;
  glide?.cancel();
  glide = null;
  if (column) {
    const dx = from - column.page.getBoundingClientRect().left; // la mise en page, une fois
    const barMove = document
      .querySelector(".adm-side-clip")
      ?.getAnimations()
      .find((a): a is CSSTransition => a instanceof CSSTransition && a.transitionProperty === "transform");
    const duration = barMove?.effect?.getComputedTiming().duration;
    if (barMove?.effect && typeof duration === "number" && duration > 1 && Math.abs(dx) >= 1) {
      const run = column.wrap.animate([{ transform: `translateX(${dx}px)` }, { transform: "none" }], {
        duration,
        easing: barMove.effect.getTiming().easing,
      });
      // Une fiche ouverte pendant le trajet : la colonne est rendue avant l'image suivante.
      const watch = new MutationObserver(() => column.wrap.querySelector(".acc-panel") && run.cancel());
      watch.observe(column.wrap, { childList: true, subtree: true });
      const done = () => {
        watch.disconnect();
        if (glide === run) glide = null;
      };
      run.onfinish = done;
      run.oncancel = done;
      glide = run;
    }
  }
  window.dispatchEvent(new Event(SIDE_EVENT));
  if (instant) {
    void el.offsetWidth; // l'état est appliqué sans transition avant de les rendre
    requestAnimationFrame(() => requestAnimationFrame(() => delete el.dataset.adminSideInstant));
  }
}

function setSide(collapsed: boolean, instant: boolean): void {
  applySide(collapsed, instant);
  try {
    localStorage.setItem(ADMIN_SIDE_KEY, collapsed ? "collapsed" : "expanded");
  } catch {
    /* navigation privée : le choix ne survit pas au rechargement */
  }
}

/** La barre est-elle un rail à cet instant (repliée, ou imposée par la largeur) ? Lu dans le CSS, seule source. */
const railOn = () => getComputedStyle(root()).getPropertyValue("--adm-rail-on").trim() === "1";

interface Tip {
  text: string;
  keys: readonly string[];
  top: number;
  instant: boolean;
}

type Badges = Partial<Record<AdminSection, NavBadge>>;

function Badge({ badge, at }: { badge: NavBadge; at?: "end" | "corner" }) {
  // « unread » : la vue d'ensemble n'a pas pu être lue, un point neutre (styles/admin-etats.css), jamais un nombre.
  const cls = `adm-badge ${badge.kind === "count" ? "is-count" : "is-dot"}${badge.kind === "unread" ? " is-unread" : ""}${at ? ` at-${at}` : ""}`;
  return (
    <span className={cls} data-tone={badge.kind === "dot" ? badge.tone : undefined} aria-hidden="true">
      {badge.kind === "count" ? (badge.count > 99 ? "99+" : badge.count) : null}
    </span>
  );
}

/** L'ancre où l'on en est dans la page courante : la dernière dont le titre a passé le tiers haut de l'écran. */
function useCurrentAnchor(anchors: readonly AdminAnchor[]): string | null {
  const [current, setCurrent] = useState<string | null>(null);
  useEffect(() => {
    if (anchors.length === 0) return;
    const ids = anchors.map(anchorId);
    let io: IntersectionObserver | null = null;
    let mo: MutationObserver | null = null;
    const measure = () => {
      let cur: string | null = null;
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= window.innerHeight * 0.35) cur = id;
      }
      setCurrent(cur);
    };
    const connect = () => {
      const els = ids.map((id) => document.getElementById(id)).filter((el): el is HTMLElement => el !== null);
      if (els.length < ids.length) return false;
      io = new IntersectionObserver(measure, { rootMargin: "0px 0px -65% 0px", threshold: [0, 1] });
      for (const el of els) io.observe(el);
      return true;
    };
    // La page peut arriver après la barre (lecture en cours) : on attend ses titres.
    if (!connect()) {
      mo = new MutationObserver(() => {
        if (connect()) mo?.disconnect();
      });
      mo.observe(document.body, { childList: true, subtree: true });
    }
    return () => {
      io?.disconnect();
      mo?.disconnect();
      setCurrent(null);
    };
  }, [anchors]);
  return current;
}

export function AdminSidebar({ badges, user }: { badges: Badges; user: SessionUser }) {
  const pathname = usePathname();
  const router = useRouter();
  const mac = useMac();
  const theme = useTheme();
  const collapsed = useSyncExternalStore(subscribeSide, readCollapsed, () => false);

  const active = activeSection(pathname);
  // La barre montre où l'on va dès l'appui ; `aria-current` reste sur la page affichée.
  const pending = usePendingTarget();
  const lit = (pending ? activeSection(pending.split("?")[0]) : null) ?? active;
  const anchors = active ? navEntry(active).anchors : NO_ANCHORS;
  const anchor = useCurrentAnchor(anchors);

  const who = user.name?.trim() || user.email || "Compte";
  const whoSub = user.name?.trim() && user.email ? user.email : null;
  const mod = mac ? "⌘" : "Ctrl";

  // ---- Arrivée dans l'admin par un lien de l'app : le script de la mise en page n'a pas tourné. ----
  useLayoutEffect(() => {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(ADMIN_SIDE_KEY);
    } catch {
      /* stockage fermé : dépliée */
    }
    if ((stored === "collapsed") !== readCollapsed()) applySide(stored === "collapsed", true);
  }, []);

  // ---- Les pastilles se relisent au retour sur l'onglet, au plus une fois par minute. ----
  const lastRead = useRef(0);
  useEffect(() => {
    lastRead.current = Date.now(); // `badges` change d'identité à chaque lecture de la mise en page
  }, [badges]);
  useEffect(() => {
    function onVisible() {
      if (document.visibilityState !== "visible" || !refreshDue(lastRead.current, Date.now())) return;
      lastRead.current = Date.now();
      router.refresh();
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [router]);

  // ---- Bulle du rail : une seule, 300 ms à la première, immédiate ensuite et au clavier. ----
  const sideRef = useRef<HTMLElement>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  const [tipOpen, setTipOpen] = useState(false);
  const tipTimer = useRef<number | undefined>(undefined);
  const tipClosedAt = useRef(0);
  const tipShown = useRef(false);
  const hideTip = useCallback(() => {
    window.clearTimeout(tipTimer.current);
    if (tipShown.current) tipClosedAt.current = Date.now();
    tipShown.current = false;
    setTipOpen(false);
  }, []);
  const showTip = useCallback((el: HTMLElement, text: string, keys: readonly string[], now: boolean) => {
    const side = sideRef.current;
    if (!side || !railOn()) return;
    const r = el.getBoundingClientRect();
    const warm = now || tipShown.current || Date.now() - tipClosedAt.current < 400;
    const next: Tip = { text, keys, top: r.top + r.height / 2 - side.getBoundingClientRect().top, instant: warm };
    window.clearTimeout(tipTimer.current);
    const open = () => {
      tipShown.current = true;
      setTip(next);
      setTipOpen(true);
    };
    if (warm) open();
    else tipTimer.current = window.setTimeout(open, 300);
  }, []);
  useEffect(() => () => window.clearTimeout(tipTimer.current), []);
  const tipFor = (text: string, keys: readonly string[] = []) => ({
    onPointerEnter: (e: React.PointerEvent<HTMLElement>) => {
      if (e.pointerType !== "touch") showTip(e.currentTarget, text, keys, false);
    },
    onPointerLeave: hideTip,
    onFocus: (e: React.FocusEvent<HTMLElement>) => {
      if (e.currentTarget.matches(":focus-visible")) showTip(e.currentTarget, text, keys, true);
    },
    onBlur: hideTip,
  });

  // ---- Menu du compte : Échap, clic ou focus ailleurs le ferment ; Échap rend le focus au compte. ----
  const [menuOpen, setMenuOpen] = useState(false);
  const meRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    menuRef.current?.querySelector<HTMLElement>("input, a[href], button")?.focus();
    const inside = (t: EventTarget | null) => t instanceof Node && (menuRef.current?.contains(t) || meRef.current?.contains(t));
    function onDown(e: PointerEvent) {
      if (!inside(e.target)) setMenuOpen(false);
    }
    function onFocusIn(e: FocusEvent) {
      if (!inside(e.target)) setMenuOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      setMenuOpen(false);
      meRef.current?.focus();
    }
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  // ---- Téléphone : la feuille « Plus ». ----
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetKeyed, setSheetKeyed] = useState(false); // ouverte ou fermée au clavier : sans trajet
  const moreRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!sheetOpen) return;
    const sheet = sheetRef.current;
    const focusables = () => Array.from(sheet?.querySelectorAll<HTMLElement>("a[href], button, input") ?? []);
    focusables()[0]?.focus();
    const wide = window.matchMedia("(min-width: 641px)");
    const onWide = () => wide.matches && setSheetOpen(false);
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.stopPropagation();
        setSheetKeyed(true);
        setSheetOpen(false);
        moreRef.current?.focus();
        return;
      }
      if (e.key !== "Tab") return;
      const list = focusables();
      const first = list[0];
      const last = list[list.length - 1];
      if (!first || !last) return;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey, true);
    wide.addEventListener("change", onWide);
    return () => {
      document.body.style.overflow = before;
      document.removeEventListener("keydown", onKey, true);
      wide.removeEventListener("change", onWide);
    };
  }, [sheetOpen]);

  // Changer de page ferme ce qui était ouvert.
  useEffect(() => {
    setMenuOpen(false);
    setSheetOpen(false);
    hideTip();
  }, [pathname, hideTip]);

  // ---- Clavier : ⌘\ replie, G puis une lettre mène à une section, « ? » liste les raccourcis. ----
  // En phase de capture : accord armé, la touche suivante appartient à la barre avant tout écouteur de la
  // page (sur Comptes, le registre écoute aussi J et K, et s'attache parfois avant, parfois après).
  const armed = useRef<number | null>(null);
  const held = useRef<string | null>(null); // le `code` de la touche que l'accord vient de prendre : ses répétitions aussi
  useEffect(() => {
    const busy = () => Boolean(document.querySelector('[aria-modal="true"]')); // palette ou feuille ouverte
    function onKey(e: KeyboardEvent) {
      if (isSidebarShortcut(e, mac)) {
        if (e.defaultPrevented || typingIn(e.target) || busy() || !window.matchMedia(SIDEBAR_WIDE).matches) return;
        e.preventDefault();
        if (e.repeat) return; // touche tenue : un seul repli, pas un clignotement
        hideTip();
        setSide(!readCollapsed(), true);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // Une saisie, une fenêtre ouverte, ou une touche déjà prise par un écouteur de capture placé avant
      // celui-ci : l'accord tombe.
      if (e.defaultPrevented || typingIn(e.target) || busy()) {
        armed.current = null;
        held.current = null;
        return;
      }
      // Touche tenue : ses répétitions n'arment ni ne finissent un accord ; celles de la touche que
      // l'accord vient de prendre restent à la barre (`code` : relâcher Maj en route ne change rien).
      if (e.repeat) {
        if (held.current !== e.code) return;
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      held.current = null;
      if (e.key === "?") {
        e.preventDefault();
        openAdminShortcuts();
        return;
      }
      if (e.key.length !== 1) return; // Maj seule, flèches : l'accord tient
      const next = goChord(armed.current, e.key, Date.now());
      armed.current = next.armedAt;
      if (next.taken) {
        e.preventDefault();
        e.stopPropagation(); // pas seulement preventDefault : tous les écouteurs de page ne le regardent pas
        held.current = e.code;
      }
      if (next.go) router.push(ADMIN_HREF[next.go]);
    }
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [mac, router, hideTip]);

  const sectionRow = (e: AdminNavEntry, inSheet = false) => {
    const badge = badges[e.key];
    return (
      <Link
        key={e.key}
        href={e.href}
        prefetch={false}
        className={lit === e.key ? "adm-row is-lit" : "adm-row"}
        aria-current={active === e.key ? "page" : undefined}
        aria-label={entryName(e, badge)}
        onPointerDown={onPressLight}
        {...(inSheet ? {} : tipFor(entryName(e, badge), ["G", e.letter]))}
      >
        <i className="adm-row-bg" aria-hidden="true" />
        <Icon name={e.icon} size={18} />
        <span className="adm-lab" aria-hidden="true">
          {e.label}
        </span>
        {badge ? <Badge badge={badge} at="end" /> : null}
        {badge && !inSheet ? <Badge badge={badge} at="corner" /> : null}
      </Link>
    );
  };

  const more = moreBadge(badges);
  const moreLit = PHONE_MORE.some((e) => e.key === lit);
  const themeSwitch = (
    <Switch label="Thème clair" hint="Sombre par défaut" checked={theme === "light"} onChange={(e) => setTheme(e.currentTarget.checked ? "light" : "dark")} />
  );

  return (
    <>
      <aside className="adm-side" id={SIDE_ID} ref={sideRef} aria-label="Administration">
        <div className="adm-side-bg" aria-hidden="true">
          <i className="p" />
          <i className="cap" />
        </div>
        <div className="adm-side-clip">
          <div className="adm-side-in">
            <Link href={ADMIN_HREF.vue} prefetch={false} className="adm-brand-row" aria-label="Kairo, administration : vue d’ensemble">
              <KairoMark size={28} />
              <span className="adm-lab" aria-hidden="true">
                Kairo <span>· Administration</span>
              </span>
            </Link>

            <button
              type="button"
              className="adm-row apal-open"
              aria-label="Chercher ou agir"
              aria-keyshortcuts={mac ? "Meta+K" : "Control+K"}
              aria-haspopup={PALETTE_TRIGGER["aria-haspopup"]}
              onClick={PALETTE_TRIGGER.onClick}
              onPointerEnter={(e) => {
                PALETTE_TRIGGER.onPointerEnter();
                if (e.pointerType !== "touch") showTip(e.currentTarget, "Chercher ou agir", [mod, "K"], false);
              }}
              onPointerLeave={hideTip}
              onFocus={(e) => {
                PALETTE_TRIGGER.onFocus();
                if (e.currentTarget.matches(":focus-visible")) showTip(e.currentTarget, "Chercher ou agir", [mod, "K"], true);
              }}
              onBlur={hideTip}
            >
              <i className="adm-row-bg" aria-hidden="true" />
              <Icon name="search" size={18} />
              <span className="adm-lab" aria-hidden="true">
                Chercher ou agir
              </span>
              <kbd aria-hidden="true">{mac ? "⌘K" : "Ctrl K"}</kbd>
            </button>

            <nav
              className="adm-side-list"
              aria-label="Sections de l’administration"
              style={anchors.length > 0 ? ({ "--adm-subs-n": anchors.length } as React.CSSProperties) : undefined}
            >
              {ADMIN_NAV.map((e) => [
                e.ruleBefore ? <hr key={`${e.key}-rule`} className="adm-side-rule" /> : null,
                sectionRow(e),
                e.anchors.length > 0 && active === e.key ? (
                  <div key={`${e.key}-subs`} className="adm-subs">
                    {e.anchors.map((a) => (
                      <a key={a.href} href={a.href} className="adm-anc" data-in-place="" aria-current={anchor === anchorId(a) ? "true" : undefined}>
                        {a.label}
                      </a>
                    ))}
                  </div>
                ) : null,
              ])}
            </nav>

            <div className="adm-side-foot">
              <Link href="/" prefetch={false} className="adm-row" aria-label="Retour à Kairo" {...tipFor("Retour à Kairo")}>
                <i className="adm-row-bg" aria-hidden="true" />
                <Icon name="reply" size={18} />
                <span className="adm-lab" aria-hidden="true">
                  Retour à Kairo
                </span>
              </Link>
              <button
                ref={meRef}
                type="button"
                className="adm-row adm-me"
                aria-expanded={menuOpen}
                aria-controls={menuOpen ? MENU_ID : undefined}
                aria-label={`Compte : ${who}`}
                onClick={() => {
                  hideTip();
                  setMenuOpen((v) => !v);
                }}
                {...tipFor(who)}
              >
                <i className="adm-row-bg" aria-hidden="true" />
                <span className="avatar" aria-hidden="true">
                  {userInitials(user)}
                </span>
                <span className="adm-lab" aria-hidden="true">
                  {who}
                </span>
              </button>
              <button
                type="button"
                className="adm-side-toggle"
                aria-label={collapsed ? "Déplier la barre" : "Replier la barre"}
                aria-expanded={!collapsed}
                aria-controls={SIDE_ID}
                aria-keyshortcuts={mac ? "Meta+\\" : "Control+\\"}
                onClick={(e) => {
                  hideTip();
                  setSide(!readCollapsed(), e.detail === 0); // activé au clavier : immédiat
                }}
                {...tipFor(collapsed ? "Déplier la barre" : "Replier la barre", [mod, "\\"])}
              >
                <Icon name="sidebar" size={18} />
              </button>
            </div>
          </div>
        </div>

        <div className="adm-tip" aria-hidden="true" data-open={tipOpen} data-instant={tip?.instant ? "" : undefined} style={{ top: tip?.top ?? 0 }}>
          {tip?.text}
          {tip && tip.keys.length > 0 ? (
            <kbd>
              {tip.keys.map((k) => (
                <span key={k}>{k}</span>
              ))}
            </kbd>
          ) : null}
        </div>

        {menuOpen ? (
          <div className="side-menu adm-side-menu" id={MENU_ID} role="group" aria-label="Compte" ref={menuRef}>
            <div className="side-menu-who">
              <b>{who}</b>
              {whoSub ? <span>{whoSub}</span> : null}
            </div>
            {themeSwitch}
            {supabaseConfigured ? (
              <a className="side-menu-item" href="/auth/signout">
                <Icon name="logout" size={15} />
                Se déconnecter
              </a>
            ) : null}
          </div>
        ) : null}
      </aside>

      <nav className="adm-bar" aria-label="Sections de l’administration">
        {PHONE_BAR.map((e) => {
          const badge = badges[e.key];
          return (
            <Link
              key={e.key}
              href={e.href}
              prefetch={false}
              className={lit === e.key ? "adm-bar-link is-lit" : "adm-bar-link"}
              aria-current={active === e.key ? "page" : undefined}
              aria-label={entryName(e, badge)}
            >
              <span className="adm-bar-ico" aria-hidden="true">
                <Icon name={e.icon} size={20} />
                {badge ? <Badge badge={badge} /> : null}
              </span>
              <span aria-hidden="true">{e.short}</span>
            </Link>
          );
        })}
        <button
          ref={moreRef}
          type="button"
          className={moreLit ? "adm-bar-link is-lit" : "adm-bar-link"}
          aria-expanded={sheetOpen}
          aria-haspopup="dialog"
          aria-controls={SHEET_ID}
          aria-label={more ? `Plus, ${more.text}` : "Plus"}
          onClick={(e) => {
            setSheetKeyed(e.detail === 0); // Entrée ou Espace sur le bouton : `detail` vaut 0
            setSheetOpen((v) => !v);
          }}
        >
          <span className="adm-bar-ico" aria-hidden="true">
            <Icon name="more" size={20} />
            {more ? <Badge badge={more} /> : null}
          </span>
          <span aria-hidden="true">Plus</span>
        </button>
      </nav>

      <div
        className="adm-scrim"
        data-open={sheetOpen}
        data-instant={sheetKeyed ? "" : undefined}
        aria-hidden="true"
        onClick={() => {
          setSheetKeyed(false);
          setSheetOpen(false);
        }}
      />
      {/* Suivre un lien ferme la feuille, même vers la section déjà ouverte (le chemin ne change pas). */}
      <div
        className="adm-sheet"
        id={SHEET_ID}
        ref={sheetRef}
        role="dialog"
        aria-modal={sheetOpen ? "true" : undefined}
        aria-label="Plus"
        data-open={sheetOpen}
        data-instant={sheetKeyed ? "" : undefined}
        onClick={(e) => {
          if (!(e.target instanceof Element && e.target.closest("a[href]"))) return;
          setSheetKeyed(e.detail === 0);
          setSheetOpen(false);
        }}
      >
        <nav className="adm-sheet-nav" aria-label="Autres sections">
          {PHONE_MORE.map((e) => sectionRow(e, true))}
        </nav>
        <hr className="adm-side-rule" />
        <Link href="/" prefetch={false} className="adm-row">
          <i className="adm-row-bg" aria-hidden="true" />
          <Icon name="reply" size={18} />
          <span className="adm-lab">Retour à Kairo</span>
        </Link>
        <hr className="adm-side-rule" />
        <div className="adm-sheet-who">
          <b>{who}</b>
          {whoSub ? <span>{whoSub}</span> : null}
        </div>
        {themeSwitch}
        {supabaseConfigured ? (
          <a className="adm-row" href="/auth/signout">
            <i className="adm-row-bg" aria-hidden="true" />
            <Icon name="logout" size={18} />
            <span className="adm-lab">Se déconnecter</span>
          </a>
        ) : null}
      </div>
    </>
  );
}
