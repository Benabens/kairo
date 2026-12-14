import { AdminSearchButton } from "./admin-command-menu";

/**
 * En-tête d'une page de l'administration (admin v3) : une rangée, le titre, une ligne de contexte, puis
 * les actions de la page à droite. La navigation est dans la barre latérale ; au téléphone, la loupe
 * ouvre la palette (la barre du bas n'a pas de ligne « Chercher ou agir »).
 */
export function AdminPageHead({ title, sub, actions }: { title: string; sub?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <header className="adm-head adm-pagehead">
      <h1>{title}</h1>
      {sub ? <p className="adm-pagehead-sub">{sub}</p> : null}
      <div className="adm-pagehead-actions">
        {actions}
        <AdminSearchButton />
      </div>
    </header>
  );
}
