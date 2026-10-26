/**
 * Réseau › carnet — lecture des exports de la personne (20/10/2026). Logique pure.
 *
 * Trois formats, tous tirés par la personne de SES comptes :
 *   - LinkedIn « Obtenir une copie de vos données » → Connections.csv (nom, profil, e-mail
 *     quand la relation l'autorise, entreprise, poste, date de connexion) ;
 *   - Google Contacts → « Google CSV » ;
 *   - vCard (.vcf : Google, Apple, Outlook).
 * Kairo ne lit jamais LinkedIn lui-même et ne devine aucun 2e degré : il n'a que ce fichier.
 *
 * Le fichier est lu DANS LE NAVIGATEUR : n'en sortent que le nom, l'entreprise, le poste, la
 * date de connexion, le profil LinkedIn (https seulement) et l'e-mail — jamais un téléphone,
 * une adresse, un anniversaire, une note, un libellé. Le serveur relit tout (`cleanCarnetRows`).
 */
import type { CarnetSource } from "./paths";

export interface CarnetImportRow {
  firstName: string | null;
  lastName: string | null;
  /** Nom affiché : prénom + nom, sinon le nom complet du fichier. */
  name: string;
  company: string | null;
  position: string | null;
  /** AAAA-MM-JJ (LinkedIn seulement). */
  connectedOn: string | null;
  linkedinUrl: string | null;
  email: string | null;
}

export interface CarnetParse {
  source: CarnetSource | null;
  rows: CarnetImportRow[];
  /** Lignes sans nom, ou déjà lues dans le même fichier. */
  skipped: number;
  error: string | null;
}

/** Bornes : un export LinkedIn dépasse rarement 30 000 relations ; au-delà, on coupe et on le dit. */
export const CARNET_MAX_ROWS = 30_000;
export const CARNET_MAX_BYTES = 8 * 1024 * 1024;
/** Un import part par lots : le serveur n'accepte pas plus d'un millier de personnes par appel. */
export const CARNET_CHUNK = 1000;

const LIMITS = { name: 120, full: 200, company: 200, position: 200, email: 254 } as const;

const clip = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const s = v.replace(/\s+/g, " ").trim();
  return s ? s.slice(0, max) : null;
};

/** Un profil LinkedIn de personne (`/in/<identifiant>`), en https, sans pistage — sinon null. */
export function linkedinProfileUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (!/^([a-z]{2,3}\.)?linkedin\.com$/i.test(u.hostname) && !/^www\.linkedin\.com$/i.test(u.hostname)) return null;
  const m = u.pathname.match(/^\/in\/([^/]+)\/?$/);
  if (!m) return null;
  const slug = decodeURIComponent(m[1]).toLowerCase();
  if (!/^[\p{L}\p{N}_-]{2,100}$/u.test(slug)) return null;
  return `https://www.linkedin.com/in/${encodeURIComponent(slug)}`;
}

export function cleanEmail(raw: unknown): string | null {
  const s = clip(raw, LIMITS.email)?.toLowerCase() ?? null;
  return s && /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[a-z]{2,}$/i.test(s) ? s : null;
}

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const validIso = (y: number, m: number, d: number): string | null => {
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d || y < 2003 || y > 2100) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
};

const MONTHS: Record<string, number> = {
  jan: 1, janv: 1, feb: 2, fev: 2, févr: 2, fevr: 2, mar: 3, mars: 3, apr: 4, avr: 4, may: 5, mai: 5, jun: 6, juin: 6,
  jul: 7, juil: 7, aug: 8, aou: 8, août: 8, aout: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12, déc: 12,
};

/** « 12 Mar 2024 », « 03 oct. 2025 », « 2024-03-12 » → AAAA-MM-JJ ; sinon null (jamais deviné). */
export function connectedOnOf(raw: unknown): string | null {
  const s = clip(raw, 40);
  if (!s) return null;
  const iso = s.match(ISO);
  if (iso) return validIso(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const m = s.match(/^(\d{1,2})\s+([\p{L}]+)\.?\s+(\d{4})$/u);
  if (!m) return null;
  const month = MONTHS[m[2].toLowerCase()];
  return month ? validIso(Number(m[3]), month, Number(m[1])) : null;
}

function rowOf(first: unknown, last: unknown, full: unknown, rest: Omit<CarnetImportRow, "firstName" | "lastName" | "name">): CarnetImportRow | null {
  const firstName = clip(first, LIMITS.name);
  const lastName = clip(last, LIMITS.name);
  const name = [firstName, lastName].filter(Boolean).join(" ") || clip(full, LIMITS.full);
  return name ? { firstName, lastName, name, ...rest } : null;
}

/** Le serveur relit chaque ligne venue du navigateur : clés connues, bornes, formats. */
export function cleanCarnetRows(input: unknown): CarnetImportRow[] {
  if (!Array.isArray(input)) return [];
  const out: CarnetImportRow[] = [];
  for (const r of input.slice(0, CARNET_MAX_ROWS)) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const row = rowOf(o.firstName, o.lastName, o.name, {
      company: clip(o.company, LIMITS.company),
      position: clip(o.position, LIMITS.position),
      connectedOn: connectedOnOf(o.connectedOn),
      linkedinUrl: linkedinProfileUrl(o.linkedinUrl),
      email: cleanEmail(o.email),
    });
    if (row) out.push(row);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* CSV (RFC 4180 : guillemets, guillemets doublés, retours à la ligne) */
/* ------------------------------------------------------------------ */

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"' && cell === "") quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

const norm = (h: string) => h.trim().toLowerCase();

function column(header: string[], ...names: string[]): number {
  const h = header.map(norm);
  for (const n of names) {
    const i = h.indexOf(n);
    if (i >= 0) return i;
  }
  return -1;
}

function fromCsv(text: string): { source: CarnetSource; rows: (CarnetImportRow | null)[] } | null {
  const table = parseCsv(text);
  const start = table.findIndex((r) => {
    const h = r.map(norm);
    return (h.includes("first name") || h.includes("given name") || h.includes("name")) && h.length >= 3;
  });
  if (start < 0) return null;
  const header = table[start];
  const at = (r: string[], i: number) => (i >= 0 ? r[i] : undefined);
  const lines = table.slice(start + 1).filter((r) => r.some((c) => c.trim() !== ""));
  const h = header.map(norm);

  if (h.includes("connected on") && h.includes("company")) {
    const [fn, ln, url, mail, co, pos, on] = [
      column(header, "first name"), column(header, "last name"), column(header, "url"), column(header, "email address"),
      column(header, "company"), column(header, "position"), column(header, "connected on"),
    ];
    return {
      source: "linkedin",
      rows: lines.map((r) =>
        rowOf(at(r, fn), at(r, ln), null, {
          company: clip(at(r, co), LIMITS.company),
          position: clip(at(r, pos), LIMITS.position),
          connectedOn: connectedOnOf(at(r, on)),
          linkedinUrl: linkedinProfileUrl(at(r, url)),
          email: cleanEmail(at(r, mail)),
        }),
      ),
    };
  }

  const co = column(header, "organization name", "organization 1 - name", "company");
  const mail = column(header, "e-mail 1 - value", "e-mail address", "email address", "email");
  if (co < 0 && mail < 0) return null;
  const [fn, ln, full, pos] = [
    column(header, "first name", "given name"), column(header, "last name", "family name"),
    column(header, "name", "file as"), column(header, "organization title", "organization 1 - title", "job title"),
  ];
  return {
    source: "google",
    rows: lines.map((r) =>
      rowOf(at(r, fn), at(r, ln), at(r, full), {
        company: clip(at(r, co), LIMITS.company),
        position: clip(at(r, pos), LIMITS.position),
        connectedOn: null,
        linkedinUrl: null,
        email: cleanEmail(at(r, mail)),
      }),
    ),
  };
}

/* ------------------------------------------------------------------ */
/* vCard (2.1, 3.0, 4.0)                                              */
/* ------------------------------------------------------------------ */

function decodeQuotedPrintable(s: string): string {
  const bytes: number[] = [];
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "=" && /^[0-9A-F]{2}$/i.test(s.slice(i + 1, i + 3))) {
      bytes.push(parseInt(s.slice(i + 1, i + 3), 16));
      i += 2;
    } else bytes.push(s.charCodeAt(i));
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

const unescapeV = (s: string) => s.replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1");
/** Composants d'une valeur structurée (`N`, `ORG`), séparés par un `;` non échappé. */
const parts = (s: string) => s.split(/(?<!\\);/).map(unescapeV);

/** Lignes repliées (RFC 6350 § 3.2), puis le « = » final du quoted-printable — sur ses seules propriétés : une photo
 *  en base64 finit aussi par « = », et recoller la ligne suivante y avalerait la fin de la carte. */
function unfoldVcard(text: string): string[] {
  const out: string[] = [];
  let qp = false;
  for (const line of text.replace(/\r?\n[ \t]/g, "").split(/\r?\n/)) {
    if (qp && out.length) out[out.length - 1] = out[out.length - 1].slice(0, -1) + line;
    else out.push(line);
    const last = out[out.length - 1];
    qp = /^[^:]*ENCODING=QUOTED-PRINTABLE[^:]*:/i.test(last) && last.endsWith("=");
  }
  return out;
}

function fromVcard(text: string): (CarnetImportRow | null)[] {
  const lines = unfoldVcard(text);
  const out: (CarnetImportRow | null)[] = [];
  let card: Record<string, string> | null = null;
  for (const line of lines) {
    if (/^BEGIN:VCARD$/i.test(line.trim())) {
      card = {};
      continue;
    }
    if (/^END:VCARD$/i.test(line.trim())) {
      if (card) {
        const n = card.N ? parts(card.N) : [];
        const org = card.ORG ? parts(card.ORG)[0] : null;
        out.push(
          rowOf(n[1], n[0], card.FN ? unescapeV(card.FN) : null, {
            company: clip(org, LIMITS.company),
            position: clip(card.TITLE ? unescapeV(card.TITLE) : null, LIMITS.position),
            connectedOn: null,
            linkedinUrl: card.URL ? linkedinProfileUrl(unescapeV(card.URL)) : null,
            email: card.EMAIL ? cleanEmail(card.EMAIL) : null,
          }),
        );
      }
      card = null;
      continue;
    }
    if (!card) continue;
    const m = line.match(/^(?:[\w-]+\.)?([A-Za-z-]+)((?:;[^:]*)?):(.*)$/);
    if (!m) continue;
    const prop = m[1].toUpperCase();
    if (!["FN", "N", "ORG", "TITLE", "EMAIL", "URL"].includes(prop)) continue;
    let value = m[3];
    if (/ENCODING=QUOTED-PRINTABLE/i.test(m[2])) value = decodeQuotedPrintable(value);
    // Une seule valeur par propriété (le premier e-mail), sauf une URL LinkedIn trouvée plus loin.
    if (prop === "URL") {
      if (!card.URL || !linkedinProfileUrl(unescapeV(card.URL))) card.URL = value;
    } else card[prop] ??= value;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Entrée                                                             */
/* ------------------------------------------------------------------ */

const dedupeKey = (r: CarnetImportRow) =>
  r.linkedinUrl ?? r.email ?? `${r.name.toLowerCase()}|${(r.company ?? "").toLowerCase()}`;

export function parseCarnet(fileName: string, text: string): CarnetParse {
  const body = text.replace(/^﻿/, "");
  let source: CarnetSource | null = null;
  let raw: (CarnetImportRow | null)[] = [];
  if (/BEGIN:VCARD/i.test(body) || /\.vcf$/i.test(fileName)) {
    source = "vcard";
    raw = fromVcard(body);
  } else {
    const csv = fromCsv(body);
    if (csv) {
      source = csv.source;
      raw = csv.rows;
    }
  }
  if (!source) {
    return {
      source: null,
      rows: [],
      skipped: 0,
      error: "Ce fichier n'est ni un export LinkedIn (Connections.csv), ni un export Google Contacts (CSV), ni une vCard (.vcf).",
    };
  }
  const seen = new Set<string>();
  const rows: CarnetImportRow[] = [];
  let skipped = 0;
  for (const r of raw) {
    if (!r || seen.has(dedupeKey(r)) || rows.length >= CARNET_MAX_ROWS) {
      skipped++;
      continue;
    }
    seen.add(dedupeKey(r));
    rows.push(r);
  }
  return { source, rows, skipped, error: rows.length === 0 ? "Aucune personne lisible dans ce fichier." : null };
}
