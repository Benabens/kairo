import type { MetadataRoute } from "next";

// Manifeste PWA — servi sur /manifest.webmanifest.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Kairo",
    short_name: "Kairo",
    description:
      "Kairo trouve les stages adaptés à votre profil et vous aide à préparer vos candidatures.",
    start_url: "/",
    display: "standalone",
    background_color: "#0a0b0e",
    theme_color: "#0a0b0e",
    // Raccourci « Noter une rencontre » (appui long sur l'icône) et partage de
    // texte vers la Capture (Android ; sur iPhone, un Raccourci ouvre /capture?text=…).
    shortcuts: [
      {
        name: "Noter une rencontre",
        short_name: "Capture",
        description: "Une note en vrac devient la fiche d'un contact.",
        url: "/capture",
        icons: [{ src: "/logo/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
      { name: "Réseau", url: "/reseau" },
    ],
    share_target: {
      action: "/capture",
      method: "GET",
      params: { title: "title", text: "text", url: "url" },
    },
    // Fond plein bord à bord (mcp/scripts/icons.mts), glyphe dans la zone sûre : le lanceur
    // découpe lui-même la forme (« maskable ») au lieu de poser l'icône sur un disque blanc.
    icons: [
      { src: "/logo/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/logo/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/logo/icon-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/logo/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      {
        src: "/logo/apple-touch-icon.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  };
}
