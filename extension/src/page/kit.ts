/**
 * Entrée de TEST du script de page : expose les modules à un monde isolé (comme un script
 * d'extension) pour les tests Playwright. N'est jamais livré dans l'extension.
 */
import type { FieldValue } from "@kairo/lib/copilot";
import { createGreenhouseAdapter } from "./adapters/greenhouse";
import { greenhouseRecipe } from "./adapters/greenhouse-recipe";
import { pickAdapter } from "./adapters/pick";
import { anchorOf, driverFor, readControl, writeControl, type WriteHints } from "./drivers";
import { closeList, isReactSelect, openList } from "./drivers/react_select";
import { surveyForm } from "./survey";

function one(selector: string): Element {
  const el = document.querySelector(selector);
  if (!el) throw new Error(`fixture : aucun élément pour ${selector}`);
  return el;
}

interface FileSpec { name: string; type: string; text: string }

/** L'adaptateur de la page où tourne le test, tel que `content.ts` le crée. */
const adapter = () => createGreenhouseAdapter({ url: new URL(location.href), doc: document });

const kit = {
  adapter: {
    match: () => adapter().match(),
    ready: () => adapter().ready(),
    survey: () => adapter().survey(),
    /** Le relevé à l'instant où l'adaptateur se dit prêt ; null : il ne l'est jamais devenu. */
    surveyWhenReady: async () => {
      const a = adapter();
      return (await a.ready()) ? a.survey() : null;
    },
    advance: () => adapter().advance(),
    /** Écrit par l'adaptateur, après son relevé (c'est lui qui retrouve chaque contrôle). */
    write: (fills: { key: string; value: FieldValue; hints?: WriteHints }[]) => {
      const a = adapter();
      a.survey();
      return a.write(fills);
    },
  },
  /** Le relevé de la page par SON adaptateur (celui que le script de page choisirait) ; null : page non reconnue. */
  pageSurvey: async () => {
    const found = pickAdapter({ url: new URL(location.href), doc: document });
    return found && (await found.ready()) ? found.survey() : null;
  },
  widget: (selector: string) => driverFor(one(selector))?.widget ?? null,
  read: (selector: string) => readControl(one(selector)),
  options: (selector: string) => driverFor(one(selector))?.options(one(selector)) ?? null,
  write: (selector: string, value: FieldValue, hints: WriteHints & { fileSpec?: FileSpec } = {}) => {
    const { fileSpec, ...rest } = hints;
    const file = fileSpec ? new File([fileSpec.text], fileSpec.name, { type: fileSpec.type }) : undefined;
    return writeControl(one(selector), value, { ...rest, ...(file ? { file } : {}) });
  },
  /** Relevé du formulaire `form` avec la recette Greenhouse. */
  survey: (form = "form") => surveyForm(one(form), greenhouseRecipe).survey,
  /** Sélecteur-témoin du contrôle d'une question : son id, ou son nom (pour vérifier `locate`). */
  locate: (key: string, form = "form") => {
    const el = surveyForm(one(form), greenhouseRecipe).locate(key);
    return el ? { tag: el.tagName.toLowerCase(), id: (el as HTMLElement).id, name: (el as HTMLInputElement).name ?? "" } : null;
  },
  /** Options d'une liste react-select : ouverte, lue, refermée (essai comparé des modes d'entrée). */
  listOptions: async (selector: string) => {
    const el = one(selector);
    if (!isReactSelect(el)) return null;
    const options = await openList(el);
    closeList(el);
    return options;
  },
  anchorRect: (selector: string) => {
    const a = anchorOf(one(selector));
    if (!a) return null;
    const r = a.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  },
};

export type Kit = typeof kit;
// Chaque module peut ajouter sa propre entrée de test (`src/page/<module>/kit.ts`) : même objet.
const root = globalThis as unknown as { __kairo?: Record<string, unknown> };
root.__kairo = Object.assign(root.__kairo ?? {}, kit);
