/**
 * Le Markdown d'un cours rendu en éléments React (jamais en HTML brut : le texte est celui de la
 * personne, ou repris de son vault). Les liens n'ouvrent que https, http ou obsidian.
 */
import { Fragment, type ReactNode } from "react";
import { parseInline, parseMarkdown, type Block } from "@/lib/courses/markdown";

function inline(text: string): ReactNode {
  return text.split("\n").map((line, i) => (
    <Fragment key={i}>
      {i > 0 ? <br /> : null}
      {parseInline(line).map((n, j) => {
        switch (n.type) {
          case "strong":
            return <strong key={j}>{n.text}</strong>;
          case "em":
            return <em key={j}>{n.text}</em>;
          case "code":
            return <code key={j}>{n.text}</code>;
          case "mark":
            return <mark key={j}>{n.text}</mark>;
          case "link":
            return (
              <a key={j} href={n.href} target={n.href.startsWith("obsidian:") ? undefined : "_blank"} rel="noopener noreferrer">
                {n.text}
              </a>
            );
          default:
            return <Fragment key={j}>{n.text}</Fragment>;
        }
      })}
    </Fragment>
  ));
}

function blocks(list: Block[]): ReactNode {
  return list.map((b, i) => {
    switch (b.type) {
      case "heading": {
        // Dans un panneau, les titres du cours restent sous le titre du panneau (h3, h4).
        const H = b.level <= 2 ? "h3" : "h4";
        return <H key={i}>{inline(b.text)}</H>;
      }
      case "paragraph":
        return <p key={i}>{inline(b.text)}</p>;
      case "list": {
        const L = b.ordered ? "ol" : "ul";
        return (
          <L key={i}>
            {b.items.map((it, j) => (
              <li key={j}>
                {inline(it.text)}
                {it.children.length ? blocks(it.children) : null}
              </li>
            ))}
          </L>
        );
      }
      case "code":
        return (
          <pre key={i} tabIndex={0} aria-label={b.lang ? `Code ${b.lang}` : "Code"}>
            <code>{b.text}</code>
          </pre>
        );
      case "quote":
        return (
          <blockquote key={i}>
            {b.title ? <p className="crs-quote-title">{inline(b.title)}</p> : null}
            {blocks(b.blocks)}
          </blockquote>
        );
      case "rule":
        return <hr key={i} />;
    }
  });
}

export function CourseMarkdown({ source }: { source: string }) {
  return <div className="crs-md">{blocks(parseMarkdown(source))}</div>;
}
