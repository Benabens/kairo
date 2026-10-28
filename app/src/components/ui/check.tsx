/**
 * La case d'une échéance : un vrai <input type="checkbox"> (clavier, lecteurs d'écran), dessiné à
 * côté ; la coche se trace. (Née dans « À faire » d'Aujourd'hui, retiré le 28/10 ; ses classes
 * `todo-check` / `todo-box` restent celles de globals.css.)
 */
export function Check({ checked, label, onChange }: { checked: boolean; label: string; onChange: (on: boolean) => void }) {
  return (
    <span className="todo-check">
      <input type="checkbox" checked={checked} aria-label={checked ? `Rouvrir : ${label}` : `Fait : ${label}`} onChange={(e) => onChange(e.currentTarget.checked)} />
      <span className="todo-box" aria-hidden="true">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20 6 9 17l-5-5" pathLength={1} />
        </svg>
      </span>
    </span>
  );
}
