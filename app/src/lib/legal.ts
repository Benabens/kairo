/**
 * Pages légales — données partagées (dates, éditeur, hébergeurs, points à compléter).
 * Les `[À COMPLÉTER PAR BEN]` sont listés dans docs/LEGAL-TODO.md et surlignés en dev.
 */
export const LEGAL_UPDATED = "2026-09-27";
export const CONTACT_EMAIL = "abensur.benjamin@gmail.com";
export const PUBLISHER = "Benjamin Abensur";
export const SITE_URL = "https://app-liart-one-13.vercel.app";

export const HOSTS = [
  { name: "Vercel Inc.", role: "hébergement de l'application", address: "440 N Barranca Ave #4133, Covina, CA 91723, États-Unis", url: "https://vercel.com" },
  { name: "Supabase Inc.", role: "base de données et authentification (projet hébergé sur AWS, région eu-west-1 — Irlande)", address: "970 Toa Payoh North #07-04, Singapour 318992", url: "https://supabase.com" },
] as const;

export const TODO_KEYS = {
  status: "statut juridique de l'éditeur (particulier, auto-entrepreneur, société…)",
  address: "adresse postale de l'éditeur",
  law: "droit applicable et juridiction (France ou Suisse)",
  vat: "régime de TVA (franchise en base ou Stripe Tax) et mention sur les prix",
  siren: "numéro d'immatriculation (SIREN / IDE) si applicable",
  dpo: "responsable du traitement (nom, adresse de contact dédiée si différente)",
} as const;
export type TodoKey = keyof typeof TODO_KEYS;

export const LEGAL_LINKS = [
  { href: "/legal/mentions", label: "Mentions légales" },
  { href: "/legal/cgv", label: "CGV / CGU" },
  { href: "/legal/confidentialite", label: "Confidentialité" },
] as const;
