"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { legalCounterpart } from "@/lib/legal";

/** « Version française » / « English version » : la même page légale dans l'autre langue. */
export function LegalLangSwitch({ to }: { to: "fr" | "en" }) {
  const pathname = usePathname() ?? "/legal/mentions";
  return (
    <Link className="legal-lang" href={legalCounterpart(pathname)} hrefLang={to} lang={to}>
      {to === "fr" ? "Version française" : "English version"}
    </Link>
  );
}
