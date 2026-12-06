import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Outfit } from "next/font/google";
import { Toaster } from "sonner";
import { Analytics } from "@/components/analytics";
import { ScreenCache } from "@/components/shell/screen-cache";
import { siteUrl } from "@/lib/site-url";
import { DEFAULT_THEME, THEME_BOOT } from "@/lib/theme";
import { SIDEBAR_BOOT } from "@/lib/sidebar";
import "./globals.css";
// DA « AIApply » (proposition du 25/10, choix de Ben du 26/10 — docs/refonte-aiapply/RAPPORT.md) : chargée
// APRÈS globals.css, elle en reprend les composants dans la DA de la référence.
import "../styles/aiapply.css";
// Entretiens › Questions (27/10) : colonne secondaire d'Entretiens, banque, type d'épreuve.
import "../styles/questions.css";
import "../styles/training.css";
// La fiche d'un entretien : exercices et transcription à deux volets.
import "../styles/entretien.css";
// Mes compétences (26/11) : le Carnet des sujets, la page d'un sujet en onglets.
import "../styles/subjects.css";
// Accueil d'un nouveau compte (15/11, assistant en étapes choisi le 16/11) : connexion, paiement, étapes.
import "../styles/onboarding.css";
import "../styles/entry-hero.css";

// Outfit partout, chiffres compris (choix de Ben du 26/10 : DA « AIApply », la police de la référence) ;
// JetBrains Mono ne sert plus qu'au code (éditeur des Entretiens, extraits, commandes : `--font-code`).
const outfit = Outfit({
  variable: "--font-outfit",
  subsets: ["latin"],
  display: "swap",
});
// Pas préchargée (chantier chargement, 27/11/2026) : elle ne sert qu'aux blocs de code, absents du premier écran ;
// la précharger mettait 32 Ko de plus en tête de chaque page, connexion comprise, devant la CSS et le JS.
const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jbmono",
  subsets: ["latin"],
  display: "swap",
  preload: false,
});

// URL de base pour résoudre les chemins Open Graph en absolu (og:image doit être
// une URL complète) — domaine custom, sinon domaine de prod Vercel (site-url.ts).
const baseUrl = siteUrl();

// Le même ton et la même image de partage que la landing (kairocareer.app/fr, 27/11/2026) : l'image porte son empreinte
// dans son nom (LinkedIn garde une image par adresse), copiée de la landing (publication/og-card.mjs).
const title = "Kairo — Trouvez votre prochain stage";
const description =
  "Kairo trouve les stages adaptés à votre profil et vous aide à préparer vos candidatures. Offres, candidatures, échéances et contacts au même endroit.";
const ogImage = {
  url: "/og/home-fr.24021404.jpg",
  type: "image/jpeg",
  width: 1200,
  height: 630,
  alt: "Le logo de Kairo et la phrase « le bon stage, au bon moment. » à côté d’une bille dorée posée sur une lame sombre, sur un fond vert forêt.",
};

export const metadata: Metadata = {
  metadataBase: new URL(baseUrl),
  // Template d'onglet cohérent : les pages posent leur nom, « · Kairo » est ajouté.
  title: { default: title, template: "%s · Kairo" },
  description,
  applicationName: "Kairo",
  manifest: "/manifest.webmanifest",
  // Favicons monochromes cohérents avec le mark de la sidebar (fond sombre
  // #0a0b0e, i-comète clair). Si l'ancien logo violet persiste dans l'onglet,
  // c'est le cache navigateur : vider le cache / hard-reload le règle (rien à
  // corriger côté code — les fichiers servis sont bien la version sombre).
  icons: {
    icon: [
      { url: "/logo/favicon.svg", type: "image/svg+xml" },
      { url: "/favicon.ico", sizes: "48x48 32x32 16x16" },
    ],
    apple: [{ url: "/logo/apple-touch-icon.png", sizes: "180x180" }],
  },
  openGraph: {
    type: "website",
    locale: "fr_FR",
    siteName: "Kairo",
    title,
    description,
    url: "/",
    images: [ogImage],
  },
  twitter: {
    card: "summary_large_image",
    title,
    description,
    images: [ogImage],
  },
};

export const viewport: Viewport = {
  themeColor: "#0a0b0e",
};

/**
 * Layout racine minimal : html/body, fonts, toasts, mesure d'audience. Le shell de l'app
 * (sidebar, topbar, store) vit dans le route group `(shell)` — la page
 * /login et les routes /auth/* en sont exclues.
 */
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    // `data-theme` : sombre par défaut ; le script inline le remplace par le choix du compte avant le
    // premier rendu (lib/theme.ts) — d'où suppressHydrationWarning sur <html> seulement.
    <html lang="fr" className={`${outfit.variable} ${jetbrainsMono.variable}`} data-theme={DEFAULT_THEME} suppressHydrationWarning>
      <body>
        {/* Thème et barre latérale repliée posés avant le premier rendu (lib/theme.ts, lib/sidebar.ts). */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT + ";" + SIDEBAR_BOOT }} />
        {children}
        {/* Le cache des écrans, vidé par toute écriture du compte, où qu'elle parte (shell ou non). */}
        <ScreenCache />
        <Toaster
          position="bottom-center"
          gap={8}
          toastOptions={{
            unstyled: true,
            // Classes à tokens (globals.css, .toast*) : aucune valeur en dur ici.
            classNames: {
              toast: "toast",
              title: "toast-title",
              description: "toast-desc",
              actionButton: "toast-action",
            },
          }}
        />
        <Analytics />
      </body>
    </html>
  );
}
