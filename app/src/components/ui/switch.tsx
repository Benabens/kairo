"use client";

import { useId, type InputHTMLAttributes, type KeyboardEvent, type ReactNode } from "react";

/**
 * Interrupteur partagé (demande de Ben du 17/10) : un vrai `<input type="checkbox" role="switch">`,
 * donc clavier, formulaires (`name`, `defaultChecked`) et `:checked` / `:active` natifs ; le dessin et le
 * mouvement sont dans globals.css (« Switch »). La pastille glisse (translateX), s'étire en largeur du
 * côté où elle va (le bord avant part, le bord arrière suit), rebondit d'un pixel et s'élargit dès
 * l'appui ; sortir le pointeur de l'étiquette avant de relâcher annule. Mouvement réduit : bascule nette.
 */
type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "role" | "children"> & {
  /** Libellé visible, toujours là : c'est lui qui nomme l'interrupteur. */
  label: ReactNode;
  /** Ligne secondaire sous le libellé (ce que le choix fait). */
  hint?: ReactNode;
  /** Classe(s) en plus sur le `<label>` (ex. `cap-inter`). */
  className?: string;
};

export function Switch({ label, hint, className, id, disabled, onKeyDown, ...rest }: Props) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <label className={className ? `switch ${className}` : "switch"} htmlFor={inputId} data-disabled={disabled ? "" : undefined}>
      <input
        {...rest}
        id={inputId}
        type="checkbox"
        role="switch"
        disabled={disabled}
        onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
          onKeyDown?.(e);
          // Entrée bascule aussi (Espace est natif) ; jamais la soumission implicite du formulaire.
          if (e.key === "Enter" && !e.defaultPrevented) {
            e.preventDefault();
            e.currentTarget.click();
          }
        }}
      />
      <span className="sw-track" aria-hidden="true">
        <span className="sw-thumb" />
      </span>
      <span className="sw-text">
        {label}
        {hint ? <small>{hint}</small> : null}
      </span>
    </label>
  );
}
