"use client";

/**
 * Briques de l'espace Réseau, dans le vocabulaire de Kairo (`.filter`,
 * `.menu`, `.tag`, `.btn`) : avatar d'initiales, menu de filtre accessible,
 * puce de type de lien, fermeture au clic extérieur.
 */
import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from "react";
import { companyHue } from "@/lib/logo";
import { initialsOf } from "@/lib/reseau/contacts";
import { relationLabel } from "@/lib/reseau/relations";
import type { Contact, OrgKind, RelationKind } from "@/lib/reseau/types";
import { RELATION_KINDS } from "@/lib/reseau/types";

export function useClickOutside(ref: RefObject<HTMLElement | null>, onOut: () => void, active = true) {
  useEffect(() => {
    if (!active) return;
    function onDown(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onOut();
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [ref, onOut, active]);
}

/** Initiales sur fond teinté dérivé du nom ; « ? » quand seul un descripteur est connu. */
export function Avatar({ contact, size = "md" }: { contact: Pick<Contact, "name" | "nameKnown">; size?: "sm" | "md" | "lg" }) {
  return (
    <span
      className={`r-avatar r-avatar-${size}${contact.nameKnown ? "" : " unknown"}`}
      style={{ "--th": companyHue(contact.name) } as CSSProperties}
      aria-hidden="true"
    >
      {initialsOf(contact)}
    </span>
  );
}

/** Puce du type de lien (Y travaille / Stage / Y a travaillé / Connaît quelqu'un). */
export function RelationChip({ relation, orgKind }: { relation: RelationKind | null; orgKind?: OrgKind }) {
  return (
    <span className={`r-rel r-rel-${relation ?? "unknown"}`}>{relationLabel(relation, orgKind)}</span>
  );
}

/** La puce du lien, éditable : un vrai <select> habillé en puce (une seule chose à lire, une seule à changer). */
export function RelationSelect({
  value,
  orgKind,
  onChange,
  label,
  disabled,
  allowUnknown = false,
  id,
}: {
  value: RelationKind | null;
  orgKind?: OrgKind;
  onChange: (v: RelationKind | null) => void;
  label: string;
  disabled?: boolean;
  allowUnknown?: boolean;
  id?: string;
}) {
  return (
    <span className={`r-rel r-rel-select r-rel-${value ?? "unknown"}`}>
      <select id={id} aria-label={label} value={value ?? ""} disabled={disabled} onChange={(e) => onChange((e.target.value || null) as RelationKind | null)}>
        {allowUnknown || value === null ? <option value="">À préciser</option> : null}
        {RELATION_KINDS.map((k) => (
          <option key={k} value={k}>
            {relationLabel(k, orgKind)}
          </option>
        ))}
      </select>
      <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" aria-hidden="true">
        <path d="m6 9 6 6 6-6" />
      </svg>
    </span>
  );
}

export interface MenuOption<T extends string> {
  id: T;
  label: string;
  hint?: string;
}

/**
 * Menu de filtre (même comportement que l'Inbox) : l'option courante prend le
 * focus à l'ouverture, ↑/↓ circulent, Échap referme et rend le focus au bouton.
 */
export function DropMenu<T extends string>({
  label,
  value,
  options,
  onChange,
  isDefault,
  align = "left",
}: {
  label: string;
  value: T;
  options: MenuOption<T>[];
  onChange: (v: T) => void;
  isDefault: boolean;
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useClickOutside(ref, () => setOpen(false), open);
  const current = options.find((o) => o.id === value)?.label ?? value;

  useEffect(() => {
    // L'option courante d'abord (un sélecteur « a, b » rend le premier dans l'ordre du DOM, pas « a »).
    if (open) (menuRef.current?.querySelector<HTMLButtonElement>("button.on") ?? menuRef.current?.querySelector<HTMLButtonElement>("button"))?.focus();
  }, [open]);

  function onMenuKey(e: ReactKeyboardEvent<HTMLDivElement>) {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const i = items.indexOf(document.activeElement as HTMLButtonElement);
      items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
    } else if (e.key === "Escape") {
      e.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    }
  }

  return (
    <div className="dd" ref={ref}>
      <button
        ref={triggerRef}
        type="button"
        className={`filter${isDefault ? "" : " on"}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${label} : ${current}`}
        onClick={() => setOpen((v) => !v)}
      >
        {label} <i>{current}</i>
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open ? (
        <div className={`menu r-menu${align === "right" ? " r-menu-right" : ""}`} role="menu" aria-label={label} ref={menuRef} onKeyDown={onMenuKey}>
          {options.map((o) => (
            <button
              key={o.id}
              type="button"
              role="menuitemradio"
              aria-checked={o.id === value}
              className={o.id === value ? "on" : ""}
              onClick={() => {
                onChange(o.id);
                setOpen(false);
                triggerRef.current?.focus();
              }}
            >
              <span className="r-menu-label">{o.label}</span>
              {o.hint ? <span className="r-menu-hint">{o.hint}</span> : null}
              <svg className="check" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                <path d="m5 13 4 4L19 7" />
              </svg>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Icônes monolignes du Réseau (grille 24, trait 1.7 à 16 px), comme la sidebar. */
export const ICONS = {
  users: (
    <>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  close: <path d="M18 6 6 18M6 6l12 12" />,
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-4.2-4.2" />
    </>
  ),
  pen: <path d="M12 20h9M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4z" />,
  message: <path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.8 8.8 0 0 1-4-.9L3 20l1.1-4.3A8.4 8.4 0 1 1 21 11.5z" />,
  arrow: <path d="M5 12h14m-6-6 6 6-6 6" />,
  check: <path d="m5 13 4 4L19 7" />,
  trash: <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />,
};

export function Icon({ name, size = 14, strokeWidth = 1.9 }: { name: keyof typeof ICONS; size?: number; strokeWidth?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

/** Section de fiche avec titre en casse normale (13 / 600 / ink-2) et action à droite. */
export function Section({ title, action, children, id }: { title: string; action?: ReactNode; children: ReactNode; id?: string }) {
  return (
    <section className="m-sect r-sect" aria-labelledby={id}>
      <div className="r-sect-head">
        <h3 id={id}>{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Contacts · Chemins : les deux écrans du Réseau. */
export function ReseauTabs({ current }: { current: "contacts" | "chemins" }) {
  return (
    <nav className="c-tabs" aria-label="Réseau">
      <Link href="/reseau" className={current === "contacts" ? "on" : undefined} aria-current={current === "contacts" ? "page" : undefined}>
        Contacts
      </Link>
      <Link href="/reseau/chemins" className={current === "chemins" ? "on" : undefined} aria-current={current === "chemins" ? "page" : undefined}>
        Chemins
      </Link>
    </nav>
  );
}
