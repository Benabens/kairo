"use client";

/**
 * « Noter une rencontre » dans le shell (bouton du Réseau, ⌘K, touche n) :
 * la Capture dans une fenêtre, même cadre que les fiches. Après
 * l'enregistrement, « Voir la fiche » ouvre la fiche du contact sur place.
 */
import { useEffect, useRef } from "react";
import { useNetworkState, useNetworkStore } from "@/lib/reseau/store";
import { CaptureFlow } from "./capture-flow";
import { Icon } from "./ui";

export function CaptureModal() {
  const net = useNetworkState();
  const store = useNetworkStore();
  const open = net.captureOpen;
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const shell = document.querySelector<HTMLElement>(".app");
    if (shell) shell.inert = true;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !(e.target as HTMLElement).matches("textarea, input")) store.closeCapture();
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (shell) shell.inert = false;
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open, store]);

  return (
    <>
      <div className={`scrim${open ? " open" : ""}`} onClick={() => store.closeCapture()} />
      <div className={`modal-wrap${open ? " open" : ""}`} onClick={(e) => e.target === e.currentTarget && store.closeCapture()}>
        {open ? (
          <div className="modal cap-modal" role="dialog" aria-modal="true" aria-labelledby="cap-title">
            <div className="modal-head">
              <span className="crumb">
                <span>Réseau</span>
                <span className="slash">/</span>
                <span className="co" id="cap-title">
                  Noter une rencontre
                </span>
              </span>
              <div className="grow" />
              <button type="button" className="iconbtn" ref={closeRef} onClick={() => store.closeCapture()} aria-label="Fermer (Échap)">
                <Icon name="close" size={16} strokeWidth={2} />
              </button>
            </div>
            <div className="cap-body">
              <CaptureFlow
                seed={net.captureSeed}
                onSave={(d) => store.saveCapture(d)}
                onOpen={({ id }) => store.openContact(id)}
                onClose={() => store.closeCapture()}
              />
            </div>
          </div>
        ) : null}
      </div>
    </>
  );
}
