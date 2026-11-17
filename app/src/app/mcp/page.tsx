import type { Metadata } from "next";
import Link from "next/link";
import { LegalFooter } from "@/components/legal/legal-footer";
import { CopyButton } from "@/components/mcp/copy-button";
import { KairoLockup } from "@/components/shell/brand";
import { CONTACT_EMAIL } from "@/lib/legal";
import {
  APP_ORIGIN,
  MCP_APPLY_TEXT,
  MCP_ASSISTANT_PROMPT,
  MCP_CAN,
  MCP_CANNOT,
  MCP_CLIENTS,
  MCP_DESCRIPTION,
  MCP_FIRST_TRIES,
  MCP_LIMITS_TEXT,
  MCP_MARKDOWN_PATH,
  MCP_PAGE_URL,
  MCP_PROMPTS,
  MCP_READ_TOOLS,
  MCP_REVOKE,
  MCP_SERVER_CARD_PATH,
  MCP_SERVER_VERSION,
  MCP_TITLE,
  MCP_TRAINING_CODE,
  MCP_TRAINING_INTRO,
  MCP_TRAINING_STEPS,
  MCP_URL,
  MCP_WRITE_TOOLS,
  MCP_WRITES,
  type Line,
} from "@/lib/mcp/guide";
import { PAYWALL_PATH } from "@/lib/paywall";

export const metadata: Metadata = {
  title: MCP_TITLE,
  description: MCP_DESCRIPTION,
  // Absolus : `metadataBase` vaut l'adresse du déploiement, pas toujours le domaine public.
  alternates: { canonical: MCP_PAGE_URL, types: { "text/markdown": `${APP_ORIGIN}${MCP_MARKDOWN_PATH}` } },
  robots: { index: true, follow: true },
  openGraph: { title: `${MCP_TITLE} · Kairo`, description: MCP_DESCRIPTION, url: MCP_PAGE_URL },
};

/** JSON-LD : l'application, sa page d'aide, son prix (schema.org SoftwareApplication). */
const JSON_LD = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "Kairo",
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web",
  url: APP_ORIGIN,
  sameAs: ["https://kairocareer.app"],
  description: MCP_DESCRIPTION,
  inLanguage: "fr",
  offers: { "@type": "Offer", price: "9", priceCurrency: "EUR", category: "subscription" },
  featureList: ["Serveur MCP distant (Streamable HTTP, OAuth 2.1)", ...MCP_CAN],
  softwareHelp: { "@type": "WebPage", url: MCP_PAGE_URL },
};

function RichLine({ line }: { line: Line }) {
  return (
    <>
      {line.map((r, i) =>
        typeof r === "string" ? (
          <span key={i}>{r}</span>
        ) : "code" in r ? (
          <code key={i}>{r.code}</code>
        ) : r.href.startsWith("/") ? (
          <Link key={i} href={r.href}>
            {r.text}
          </Link>
        ) : (
          <a key={i} href={r.href} rel="noopener noreferrer">
            {r.text}
          </a>
        ),
      )}
    </>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/**
 * « Kairo dans ton assistant IA » : page PUBLIQUE (auth-guard.ts) et indexable (robots.ts), lue
 * avant d'avoir un compte, par une personne ou par un assistant (même contenu en Markdown sur
 * /mcp.md). Aucune donnée du compte, aucune capture : les chemins de menu sont dits en mots.
 * Tout le texte vient de lib/mcp/guide.ts ; la liste des outils, du registre du serveur.
 */
export default function McpPage() {
  return (
    <main className="legal-wrap">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD).replace(/</g, "\\u003c") }} />
      <article className="legal panel mcp-page">
        <header className="legal-head">
          <Link href="/" aria-label="Kairo — ouvrir l'app">
            <KairoLockup height={22} />
          </Link>
          <a className="mcp-md-link" href={MCP_MARKDOWN_PATH} type="text/markdown">
            Version Markdown
          </a>
        </header>

        <h1>{MCP_TITLE}</h1>
        <p className="legal-lede">
          Connecte Kairo à Claude, ChatGPT ou ton éditeur : ton assistant lit ton compte quand tu le lui demandes (« mes trois
          meilleures offres de la semaine », « qu&apos;est-ce qui tombe avant vendredi », « prépare-moi l&apos;entretien de mardi »),
          cite les notes de Kairo telles quelles et met ton compte à jour sur ta demande. Il faut un{" "}
          <Link href={PAYWALL_PATH}>abonnement Kairo</Link> en cours.
        </p>

        <section className="mcp-server" aria-labelledby="mcp-adresse">
          <h2 id="mcp-adresse">Adresse du serveur</h2>
          <div className="mcp-url">
            <code>{MCP_URL}</code>
            <CopyButton text={MCP_URL} what="l'adresse du serveur" />
          </div>
          <p className="mcp-facts">
            Streamable HTTP · OAuth 2.1 · aucune clé ni mot de passe à copier. À la première utilisation, ton application ouvre une
            page Kairo : connecte-toi, relis ce qu&apos;elle demande, clique « Autoriser l&apos;accès ».
          </p>
        </section>

        <nav className="mcp-index" aria-label="Choisir son application">
          {MCP_CLIENTS.map((c) => (
            <a key={c.id} href={`#${c.id}`}>
              {c.name}
            </a>
          ))}
        </nav>

        <section id="assistant" aria-labelledby="mcp-assistant">
          <h2 id="mcp-assistant">Demande à ton assistant</h2>
          <p>
            Dans un assistant qui sait ajouter un serveur MCP (Claude Code, Codex, Cursor…), colle ce texte : il a tout ce qu&apos;il
            faut pour installer Kairo, lancer l&apos;autorisation et vérifier que ça marche.
          </p>
          <div className="mcp-code is-prompt">
            <div className="mcp-code-bar">
              <span>Prompt</span>
              <CopyButton text={MCP_ASSISTANT_PROMPT} what="le prompt" />
            </div>
            <pre>
              <code>{MCP_ASSISTANT_PROMPT}</code>
            </pre>
          </div>
        </section>

        <section id="applications" aria-labelledby="mcp-apps">
          <h2 id="mcp-apps">Étapes par application</h2>
          {MCP_CLIENTS.map((c) => (
            <section key={c.id} id={c.id} className="mcp-client" aria-labelledby={`mcp-${c.id}`}>
              <h3 id={`mcp-${c.id}`}>
                {c.name} <span>{c.where}</span>
              </h3>
              <ol>
                {c.steps.map((s, i) => (
                  <li key={i}>
                    <RichLine line={s} />
                  </li>
                ))}
              </ol>
              {c.install ? (
                <p>
                  <a className="btn btn-sm btn-ghost mcp-install" href={c.install.href}>
                    {c.install.label}
                  </a>
                </p>
              ) : null}
              {c.code ? (
                <div className="mcp-code">
                  <div className="mcp-code-bar">
                    <span>{c.code.label}</span>
                    <CopyButton text={c.code.text} what={`${c.code.label.toLowerCase()} pour ${c.name}`} />
                  </div>
                  <pre>
                    <code>{c.code.text}</code>
                  </pre>
                </div>
              ) : null}
              {c.note ? (
                <p className="mcp-note">
                  <RichLine line={c.note} />
                </p>
              ) : null}
              <p className="mcp-doc">
                Documentation officielle : <a href={c.doc} rel="noopener noreferrer">{hostOf(c.doc)}</a>
              </p>
            </section>
          ))}
        </section>

        <section id="essayer" aria-labelledby="mcp-essayer">
          <h2 id="mcp-essayer">À essayer une fois connecté</h2>
          <ul>
            {MCP_FIRST_TRIES.map((t) => (
              <li key={t}>« {t} »</li>
            ))}
          </ul>
        </section>

        <section id="entrainement" aria-labelledby="mcp-entrainement">
          <h2 id="mcp-entrainement">S&apos;entraîner avec ton assistant</h2>
          <p>{MCP_TRAINING_INTRO}</p>
          <ol>
            {MCP_TRAINING_STEPS.map((l, i) => (
              <li key={i}>
                <RichLine line={l} />
              </li>
            ))}
          </ol>
          <p>
            <RichLine line={MCP_TRAINING_CODE} />
          </p>
        </section>

        <section id="ce-que-l-assistant-peut-faire" className="consent-rights" aria-labelledby="mcp-can">
          <h2 id="mcp-can">Ce que l&apos;assistant peut faire</h2>
          <ul>
            {MCP_CAN.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          <h2 id="jamais">Ce qu&apos;il ne fera jamais</h2>
          <ul className="consent-never">
            {MCP_CANNOT.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          <p>{MCP_APPLY_TEXT}</p>
        </section>

        <section id="confirmation" aria-labelledby="mcp-confirmation">
          <h2 id="mcp-confirmation">Modifications : avec ou sans confirmation</h2>
          {MCP_WRITES.map((l, i) => (
            <p key={i}>
              <RichLine line={l} />
            </p>
          ))}
        </section>

        <section id="outils" aria-labelledby="mcp-outils">
          <h2 id="mcp-outils">
            Outils du serveur <span className="mcp-count">{MCP_READ_TOOLS.length + MCP_WRITE_TOOLS.length} · version {MCP_SERVER_VERSION}</span>
          </h2>
          <div className="mcp-tools">
            <div>
              <h3>Lire ({MCP_READ_TOOLS.length})</h3>
              <ul>
                {MCP_READ_TOOLS.map((t) => (
                  <li key={t.name}>
                    <code>{t.name}</code>
                    <span>{t.title}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3>Modifier ton compte ({MCP_WRITE_TOOLS.length})</h3>
              <ul>
                {MCP_WRITE_TOOLS.map((t) => (
                  <li key={t.name}>
                    <code>{t.name}</code>
                    <span>{t.title}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          {MCP_PROMPTS.length ? (
            <p className="mcp-note">
              Prompts prêts à l&apos;emploi :{" "}
              {MCP_PROMPTS.map((p, i) => (
                <span key={p.name}>
                  {i ? " · " : ""}
                  <code>{p.name}</code> ({p.title})
                </span>
              ))}
              .
            </p>
          ) : null}
          <p className="mcp-note">
            Pour un annuaire ou un client : <a href={MCP_SERVER_CARD_PATH}>fiche du serveur</a> (MCP Server Card) et{" "}
            <a href="/llms.txt">llms.txt</a>.
          </p>
        </section>

        <section id="limites" aria-labelledby="mcp-limites">
          <h2 id="mcp-limites">Ce qui reste dans l&apos;app</h2>
          <p>{MCP_LIMITS_TEXT}</p>
        </section>

        <section id="retirer" aria-labelledby="mcp-retirer">
          <h2 id="mcp-retirer">Retirer l&apos;accès</h2>
          {MCP_REVOKE.map((l, i) => (
            <p key={i}>
              <RichLine line={l} />
            </p>
          ))}
          <p>
            Une question, un souci : <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
          </p>
        </section>

        <footer className="legal-foot">
          <LegalFooter />
        </footer>
      </article>
    </main>
  );
}
