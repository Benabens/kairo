"use client";

/**
 * Menu d'actions secondaires, au clavier (↑ ↓, Échap) : « Plus » de la fiche d'une offre, « Exporter »
 * et « Remplacer le CV » au-dessus du CV (Mon CV). Un élément est un bouton, ou un vrai lien quand il
 * mène à une page (Cmd + clic l'ouvre ailleurs). Après un choix, le focus revient au déclencheur.
 */
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useClickOutside } from "@/components/reseau/ui";
import { Icon, type IconName } from "@/components/ui/icons";

export interface MoreItem {
  id: string;
  label: string;
  danger?: boolean;
  icon?: IconName;
  /** Une page : l'élément est un lien. */
  href?: string;
  onSelect?: () => void;
}

export function MoreMenu({
  items,
  label = "Plus",
  triggerClassName = "btn btn-ghost more-trigger",
  disabled = false,
}: {
  items: MoreItem[];
  label?: string;
  triggerClassName?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useClickOutside(ref, close, open);

  useEffect(() => {
    if (open) menuRef.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
  }, [open]);

  if (items.length === 0) return null;

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    const list = Array.from(menuRef.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? []);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const i = list.indexOf(document.activeElement as HTMLElement);
      list[(i + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length]?.focus();
    } else if (e.key === "Escape") {
      // Referme le menu, pas la fiche.
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  }

  return (
    <div className="dd more" ref={ref}>
      <button
        ref={triggerRef}
        type="button"
        className={triggerClassName}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
      >
        {label}
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open ? (
        <div className="menu more-menu" role="menu" aria-label={label === "Plus" ? "Autres actions" : label} ref={menuRef} onKeyDown={onKey}>
          {items.map((it) => {
            const body = (
              <>
                {it.icon ? <Icon name={it.icon} size={15} /> : null}
                {it.label}
              </>
            );
            return it.href ? (
              <a key={it.id} role="menuitem" href={it.href} className={it.danger ? "danger" : undefined} onClick={() => setOpen(false)}>
                {body}
              </a>
            ) : (
              <button
                key={it.id}
                type="button"
                role="menuitem"
                className={it.danger ? "danger" : undefined}
                onClick={() => {
                  setOpen(false);
                  triggerRef.current?.focus();
                  it.onSelect?.();
                }}
              >
                {body}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
