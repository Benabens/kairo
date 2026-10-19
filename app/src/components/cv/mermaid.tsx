"use client";

/**
 * Un diagramme Mermaid dessiné dans la page. Mermaid n'est chargé qu'au premier diagramme
 * affiché ; niveau de sécurité « strict » (ni script, ni lien cliquable, libellés nettoyés).
 * Les couleurs suivent les tokens de l'app (cv.css), pas le thème de Mermaid.
 */
import { useEffect, useId, useState } from "react";

type Mermaid = (typeof import("mermaid"))["default"];
let loading: Promise<Mermaid> | null = null;

function mermaid(): Promise<Mermaid> {
  loading ??= import("mermaid").then(({ default: m }) => {
    m.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      theme: "base",
      fontFamily: "inherit",
      flowchart: { htmlLabels: false, curve: "basis" },
    });
    return m;
  });
  return loading;
}

export function MermaidView({ source, title }: { source: string; title: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [svg, setSvg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    setFailed(false);
    mermaid()
      .then(async (m) => {
        await m.parse(source);
        const { svg: drawn } = await m.render(`mmd${id}${Date.now().toString(36)}`, source);
        if (alive) setSvg(drawn);
      })
      .catch(() => {
        if (alive) {
          setSvg(null);
          setFailed(true);
        }
      });
    return () => {
      alive = false;
    };
  }, [source, id]);
  if (failed) return <p className="cv-diagram-error">Ce diagramme ne se dessine pas : vérifie la syntaxe Mermaid.</p>;
  if (!svg) return <div className="cv-diagram cv-diagram-wait" aria-hidden="true" />;
  // Le SVG sort de Mermaid en mode strict (DOMPurify) : pas de script, pas de lien.
  return <figure className="cv-diagram" role="img" aria-label={title || "Diagramme"} dangerouslySetInnerHTML={{ __html: svg }} />;
}
