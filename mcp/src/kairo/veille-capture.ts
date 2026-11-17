/**
 * La capture d'une fiche de veille (222) : une image PNG, JPEG ou WebP de 4 Mo au plus, donnée en
 * base64 ou par son adresse. Le MCP en ligne n'a aucun droit sur Storage : il inscrit le chemin sur
 * la fiche et dépose les octets dans `skill_post_image_inbox` ; l'app les range dans le bucket
 * privé `skill-post-images` à la lecture de la page Veille (`app/src/lib/leviers/veille-db.ts`).
 *
 * Adresse : https seulement, hôte public (aucune adresse privée, locale ou réservée, vérifiée AU
 * MOMENT de la connexion, redirections comprises), 3 redirections au plus, 10 s, 4 Mo lus au plus,
 * type reconnu aux octets (jamais à l'en-tête seul).
 */
import { createHash } from "node:crypto";
import { lookup } from "node:dns";
import { request } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import type { SupabaseClient } from "@supabase/supabase-js";
import { KairoError } from "../core/errors.js";
import { type CaptureMime, sniffImage } from "./saisie.js";

/** Le plafond de la boîte (`skill_post_image_inbox_bytes_check`, 222). */
export const IMAGE_MAX_BYTES = 4 * 1024 * 1024;
/** 4 Mo en base64 (4 caractères pour 3 octets), plus un éventuel préfixe `data:`. */
export const IMAGE_BASE64_MAX = Math.ceil(IMAGE_MAX_BYTES / 3) * 4 + 64;
const EXT: Record<CaptureMime, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 3;

export interface Image {
  bytes: Uint8Array;
  mime: CaptureMime;
}

/** Le chemin imposé par la base (`skill_post_image_check`) : `<compte>/<fiche>.<ext>`. */
export const imagePath = (userId: string, postId: string, mime: CaptureMime) => `${userId}/${postId}.${EXT[mime]}`;

/** Le base64 de l'image (préfixe `data:` et blancs admis) → ses octets, type reconnu aux octets. */
export function decodeImage(raw: string): Image {
  const m = raw.trim().match(/^data:([a-z/+.-]+);base64,(.*)$/is);
  const body = (m ? m[2] : raw).replace(/\s+/g, "");
  if (!body || !/^[A-Za-z0-9+/]+={0,2}$/.test(body) || body.length % 4 === 1) {
    throw new KairoError("entree_invalide", "image_base64 n'est pas du base64 : envoie le contenu de l'image encodé en base64.");
  }
  return checked(new Uint8Array(Buffer.from(body, "base64")));
}

function checked(bytes: Uint8Array): Image {
  if (bytes.length === 0) throw new KairoError("entree_invalide", "L'image est vide.");
  if (bytes.length > IMAGE_MAX_BYTES) throw new KairoError("entree_invalide", "L'image dépasse 4 Mo : envoie une capture plus petite.");
  const mime = sniffImage(bytes.subarray(0, 16));
  if (!mime) throw new KairoError("entree_invalide", "Ce n'est pas une image PNG, JPEG ou WebP.");
  return { bytes, mime };
}

// ------------------------------------------------------------------ adresse

/** Ce qu'aucune adresse d'image ne vise : réseaux privés, locaux, réservés, multicast. */
const BLOCKED = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const)
  BLOCKED.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [
  ["::", 127],
  ["64:ff9b::", 96],
  ["100::", 64],
  ["2001:db8::", 32],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const)
  BLOCKED.addSubnet(net, bits, "ipv6");

export function blockedAddress(address: string): boolean {
  const v = isIP(address);
  if (v === 4) return BLOCKED.check(address, "ipv4");
  if (v !== 6) return true;
  const mapped = address.toLowerCase().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  return mapped ? BLOCKED.check(mapped[1], "ipv4") : BLOCKED.check(address, "ipv6");
}

const REFUSED = "Cette adresse ne mène pas à une image publique : envoie la capture en base64 (image_base64) à la place.";

/** Résolution qui refuse une adresse non publique, au moment même de la connexion (pas de rebinding possible). */
const safeLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "", 4);
    const list = addresses as { address: string; family: number }[];
    if (!list.length || list.some((a) => blockedAddress(a.address))) {
      return callback(Object.assign(new Error("adresse non publique"), { code: "EKAIRO_BLOCKED" }), "", 4);
    }
    if ((options as { all?: boolean }).all) return (callback as unknown as (e: null, a: typeof list) => void)(null, list);
    callback(null, list[0].address, list[0].family);
  });
};

/** Une adresse d'image acceptable : https, nom d'hôte (pas une adresse non publique écrite en chiffres), port standard. */
export function imageUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw new KairoError("entree_invalide", "image_url n'est pas une adresse.");
  }
  if (u.protocol !== "https:") throw new KairoError("entree_invalide", "image_url doit commencer par https://.");
  if (u.username || u.password || (u.port && u.port !== "443")) throw new KairoError("entree_invalide", REFUSED);
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) ? blockedAddress(host) : !host.includes(".") || /\.(local|internal|localhost)$/i.test(host)) {
    throw new KairoError("entree_invalide", REFUSED);
  }
  return u;
}

type Get = (url: URL, signal: AbortSignal) => Promise<{ status: number; location: string | null; bytes: Uint8Array }>;

/** Un GET https borné : 10 s, 4 Mo lus au plus, résolution sûre. */
const httpsGet: Get = (url, signal) =>
  new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        method: "GET",
        lookup: safeLookup,
        signal,
        timeout: TIMEOUT_MS,
        headers: { "user-agent": "Kairo/1.0 (+https://kairocareer.app)", accept: "image/png,image/jpeg,image/webp;q=0.9,*/*;q=0.1" },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          res.resume();
          return resolve({ status, location: res.headers.location ?? null, bytes: new Uint8Array() });
        }
        if (Number(res.headers["content-length"] ?? 0) > IMAGE_MAX_BYTES) {
          res.destroy();
          return reject(new KairoError("entree_invalide", "L'image dépasse 4 Mo : envoie une capture plus petite."));
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (c: Buffer) => {
          size += c.length;
          if (size > IMAGE_MAX_BYTES) {
            res.destroy();
            reject(new KairoError("entree_invalide", "L'image dépasse 4 Mo : envoie une capture plus petite."));
          } else chunks.push(c);
        });
        res.on("end", () => resolve({ status, location: null, bytes: new Uint8Array(Buffer.concat(chunks)) }));
        res.on("error", reject);
      },
    );
    req.on("timeout", () => req.destroy(new Error("délai dépassé")));
    req.on("error", reject);
    req.end();
  });

/** Le transport des images, remplaçable par les tests. */
export const transport: { get: Get } = { get: httpsGet };

/** L'image à cette adresse, redirections suivies à la main (chacune revérifiée). */
export async function fetchImage(raw: string, signal: AbortSignal): Promise<Image> {
  let url = imageUrl(raw);
  for (let hop = 0; ; hop++) {
    let res: Awaited<ReturnType<Get>>;
    try {
      res = await transport.get(url, signal);
    } catch (e) {
      if (e instanceof KairoError) throw e;
      if ((e as { code?: string }).code === "EKAIRO_BLOCKED") throw new KairoError("entree_invalide", REFUSED);
      throw new KairoError("entree_invalide", "L'image n'a pas pu être téléchargée à cette adresse : envoie-la en base64 (image_base64).");
    }
    if (res.status >= 300 && res.status < 400 && res.location) {
      if (hop >= MAX_REDIRECTS) throw new KairoError("entree_invalide", "Trop de redirections vers l'image.");
      url = imageUrl(new URL(res.location, url).toString());
      continue;
    }
    if (res.status !== 200) {
      throw new KairoError(
        "entree_invalide",
        `Le site de l'image a refusé de la donner (code ${res.status}) : envoie-la en base64 (image_base64), ou garde la fiche sans capture.`,
      );
    }
    return checked(res.bytes);
  }
}

// ------------------------------------------------------------------ dépôt

/**
 * Dépose les octets d'une capture pour la fiche `postId` (une seule en attente par fiche : la
 * précédente est remplacée). La fiche porte déjà le chemin ; l'app range l'image à la prochaine
 * visite de la page Veille.
 */
export async function depositImage(sb: SupabaseClient, postId: string, image: Image): Promise<void> {
  const del = await sb.from("skill_post_image_inbox").delete().eq("post_id", postId);
  if (del.error) throw del.error;
  const { error } = await sb.from("skill_post_image_inbox").insert({
    post_id: postId,
    mime: image.mime,
    bytes: image.bytes.length,
    data: `\\x${Buffer.from(image.bytes).toString("hex")}`,
    sha256: createHash("sha256").update(image.bytes).digest("hex"),
  });
  if (error) {
    if (/skill_post_image_inbox_cap/.test(error.message ?? "")) {
      throw new KairoError("quota_depasse", "Vingt captures attendent déjà d'être rangées : ouvre la page Veille de Kairo, puis réessaie.");
    }
    throw error;
  }
}
