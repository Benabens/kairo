import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { Toaster } from "sonner";
import "./globals.css";

// Décisions actées : Inter (UI) + JetBrains Mono (données), dark uniquement.
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});
const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jbmono",
  subsets: ["latin"],
  display: "swap",
});

// URL de base pour résoudre les chemins Open Graph en absolu (og:image doit être
// une URL complète). Vercel expose VERCEL_URL ; en local on retombe sur localhost.
const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_URL}`
    : "http://localhost:3000");

const description =
  "CRM personnel de recherche d'opportunités — stages, jobs, programmes.";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  // Template d'onglet cohérent : les pages posent leur nom, « · Kairo » est ajouté.
  title: { default: "Kairo — Career CRM", template: "%s · Kairo" },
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
    title: "Kairo — Career CRM",
    description,
    url: "/",
    images: [
      {
        url: "/logo/og.png",
        width: 1200,
        height: 630,
        alt: "Kairo — Career CRM personnel",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Kairo — Career CRM",
    description,
    images: ["/logo/og.png"],
  },
};

export const viewport: Viewport = {
  themeColor: "#0a0b0e",
};

/**
 * Layout racine minimal : html/body, fonts, toasts. Le shell de l'app
 * (sidebar, topbar, store) vit dans le route group `(shell)` — la page
 * /login et les routes /auth/* en sont exclues.
 */
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="fr" className={`${inter.variable} ${jetbrainsMono.variable}`}>
      <body>
        {children}
        <Toaster
          position="bottom-center"
          gap={8}
          toastOptions={{
            unstyled: true,
            classNames: {
              toast:
                "flex items-center gap-3.5 rounded-[10px] border border-line-strong bg-raised px-[15px] py-[11px] text-[12.5px] text-ink shadow-[0_8px_24px_oklch(0_0_0/0.36)]",
              title: "font-medium",
              description: "text-[11.5px] text-ink-2",
              actionButton:
                "ml-3 shrink-0 font-semibold text-accent-bright hover:text-accent",
            },
          }}
        />
      </body>
    </html>
  );
}
