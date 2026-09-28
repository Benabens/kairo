import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async rewrites() {
    return {
      // Capture : au téléphone, /capture sert la page légère hors shell (pas de
      // bootstrap des 15 000 offres) ; ailleurs, la page Capture du shell (sidebar).
      // L'adresse reste /capture (raccourci PWA, partage, redirection de Trame).
      beforeFiles: [
        {
          source: "/capture",
          has: [{ type: "header", key: "user-agent", value: ".*(iPhone|iPod|Android.*Mobile|Windows Phone).*" }],
          destination: "/capture/rapide",
        },
      ],
    };
  },
};

export default nextConfig;
