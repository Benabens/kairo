import type { Metadata } from "next";
import Link from "next/link";
import { KairoMark } from "@/components/shell/brand";

export const metadata: Metadata = { title: "Page introuvable" };

/** 404 global (hors shell) — sobre, aux couleurs Kairo. */
export default function NotFound() {
  return (
    <main className="status-wrap">
      <div className="status-card">
        <KairoMark className="status-mark" size={40} />
        <span className="status-code mono">404</span>
        <h1>Page introuvable</h1>
        <p className="status-lede">
          Ce lien ne mène nulle part — l&apos;opportunité a peut-être glissé sous
          l&apos;horizon.
        </p>
        <div className="status-actions">
          <Link className="btn btn-primary" href="/">
            Retour à Aujourd&apos;hui
          </Link>
          <Link className="btn btn-ghost" href="/inbox">
            Ouvrir l&apos;Inbox
          </Link>
        </div>
      </div>
    </main>
  );
}
