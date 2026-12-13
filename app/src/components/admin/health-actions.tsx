"use client";

/**
 * Santé : les deux gestes de l'onglet, sous une seule forme — le bouton déplie l'aperçu (ce qui va se
 * passer), « Confirmer » appelle l'action serveur existante (gardée et journalisée en base), Échap ou
 * « Annuler » replie. Rejouer une cause ou tout ; couper ou rallumer un interrupteur.
 */
import { useEffect, useRef, useState, useTransition } from "react";
import { replayJobsAction, setSwitchAction, type ActionResult } from "@/app/admin/actions";
import { switchPreview, whenLabel, type FailureGroup, type SwitchRow } from "@/lib/admin/health";
import { replayPlan } from "@/lib/admin/palette";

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

/** Échecs sur 14 jours par cause : « Rejouer » par cause, et tout d'un coup. */
export function FailureGroups({ rows, total, replayable }: { rows: FailureGroup[]; total: number; replayable: boolean }) {
  const [result, setResult] = useState<ActionResult | null>(null);
  if (rows.length === 0) {
    return (
      <>
        <p className="adm-quiet hs-note">Aucun travail en échec sur les 14 derniers jours.</p>
        <Result result={result} />
      </>
    );
  }
  const all = replayPlan({ rows, total });
  return (
    <>
      <ul className="adm-rows hs-causes">
        {rows.map((g) => {
          const plan = replayPlan({ rows: [g], total: g.count });
          return (
            <li key={g.kind}>
              <span className="hs-cause">{g.label}</span>
              <span className="adm-rows-fact">{g.count}</span>
              {replayable && plan.kind === "confirm" ? (
                <Confirm label="Rejouer" preview={plan.preview} confirm={plan.confirm} run={() => replayJobsAction(plan.jobIds)} onResult={setResult} />
              ) : null}
            </li>
          );
        })}
        <li className="hs-causes-total">
          <span className="hs-cause">Au total</span>
          <span className="adm-rows-fact">{total}</span>
          {replayable && all.kind === "confirm" && rows.length > 1 ? (
            <Confirm label="Tout rejouer" preview={all.preview} confirm={all.confirm} run={() => replayJobsAction(all.jobIds)} onResult={setResult} />
          ) : null}
        </li>
      </ul>
      {replayable ? null : <p className="adm-quiet hs-note">Rejouer par cause n’est pas encore possible ici : un par un, dans le détail plus bas.</p>}
      <Result result={result} />
    </>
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
