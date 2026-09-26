import { TODO_KEYS, type TodoKey } from "@/lib/legal";

/** Point à compléter par Ben : surligné en jaune hors production, discret en prod. */
export function Todo({ k, children }: { k: TodoKey; children?: React.ReactNode }) {
  const dev = process.env.NODE_ENV !== "production";
  return (
    <mark className={dev ? "legal-todo dev" : "legal-todo"} title={TODO_KEYS[k]}>
      {children ?? "[À COMPLÉTER PAR BEN]"}
    </mark>
  );
}
