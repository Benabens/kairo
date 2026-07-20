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

export const metadata: Metadata = {
  title: "Kairo — Career CRM",
  description:
    "CRM personnel de recherche d'opportunités — stages, jobs, programmes.",
  applicationName: "Kairo",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/logo/favicon.svg", type: "image/svg+xml" },
      { url: "/favicon.ico", sizes: "48x48 32x32 16x16" },
    ],
    apple: [{ url: "/logo/apple-touch-icon.png", sizes: "180x180" }],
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
