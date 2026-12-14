"use client";

/**
 * Santé : le geste de la page, couper ou rallumer un interrupteur. Le bouton déplie l'aperçu (ce qui va
 * se passer), « Confirmer » appelle l'action serveur existante (gardée et journalisée en base), Échap ou
 * « Annuler » replie. `Confirm` sert aussi à Support. Les échecs se rejouent dans IA et par la palette.
 */
import { useEffect, useRef, useState, useTransition } from "react";
import { setSwitchAction, type ActionResult } from "@/app/admin/actions";
import { switchPreview, whenLabel, type SwitchRow } from "@/lib/admin/health";

/** Un geste en trois temps : le bouton déplie l'aperçu, « Confirmer » lance l'action (qui journalise). */
export function Confirm({
  label,
  preview,
  confirm,
  danger = false,
  disabled = false,
  run,
  onResult,
}: {
  label: string;
  preview: string;
  confirm: string;
  danger?: boolean;
  disabled?: boolean;
  run: () => Promise<ActionResult>;
  onResult: (r: ActionResult) => void;
}) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const trigger = useRef<HTMLButtonElement>(null);
  const ok = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (open) ok.current?.focus();
  }, [open]);

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="btn btn-ghost btn-sm"
        aria-expanded={open}
        disabled={disabled || pending}
        onClick={() => setOpen((o) => !o)}
      >
        {label}
      </button>
      {open ? (
        <div
          className="hs-confirm"
          role="group"
          aria-label={confirm}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              close();
            }
          }}
        >
          <p>{preview}</p>
          <div className="hs-confirm-do">
            <button
              ref={ok}
              type="button"
              className={danger ? "btn btn-sm adm-danger" : "btn btn-primary btn-sm"}
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await run();
                  close();
                  onResult(r);
                })
              }
            >
              {pending ? "En cours…" : confirm}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" disabled={pending} onClick={close}>
              Annuler
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}

function Result({ result }: { result: ActionResult | null }) {
  if (!result) return null;
  return (
    <p className={result.ok ? "adm-done hs-result" : "adm-error hs-result"} role={result.ok ? "status" : "alert"}>
      {result.message}
    </p>
  );
}

/** Les quatre interrupteurs : état, raison, date ; couper ou rallumer après l'aperçu. */
export function SwitchList({ switches, now, writable }: { switches: SwitchRow[]; now: string; writable: boolean }) {
  const [result, setResult] = useState<ActionResult | null>(null);
  const at = new Date(now);
  return (
    <>
      <ul className="adm-rows hs-switches">
        {switches.map((s) => (
          <li key={s.name} className={s.enabled ? undefined : "is-off"}>
            <span className="hs-switch-name">
              {s.label}
              {!s.enabled && (s.reason || s.updatedAt) ? (
                <span className="hs-switch-why">
                  {s.reason ? `« ${s.reason} »` : null}
                  {s.reason && s.updatedAt ? " · " : null}
                  {s.updatedAt ? <time dateTime={s.updatedAt}>{whenLabel(s.updatedAt, at)}</time> : null}
                </span>
              ) : null}
            </span>
            <span className="adm-rows-fact">
              <span className={`health-mark ${s.enabled ? "is-ok" : "is-fail"}`}>{s.enabled ? "Allumé" : "Coupé"}</span>
            </span>
            {writable ? (
              <Confirm
                label={s.enabled ? "Couper…" : "Rallumer…"}
                preview={switchPreview(s.name, !s.enabled)}
                confirm={s.enabled ? "Couper" : "Rallumer"}
                danger={s.enabled}
                run={() => setSwitchAction(s.name, !s.enabled)}
                onResult={setResult}
              />
            ) : null}
          </li>
        ))}
      </ul>
      <Result result={result} />
    </>
  );
}
