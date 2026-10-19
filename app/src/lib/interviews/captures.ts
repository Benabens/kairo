/**
 * Une capture avant son envoi — pur : une vraie image JPG, PNG ou WebP (lue à ses premiers
 * octets, pas à son nom), dont le type annoncé est celui du contenu, de 5 Mo au plus. Le bucket
 * redit les mêmes règles (taille, types) ; ceci évite un envoi pour rien et dit pourquoi.
 */
import { CAPTURE_MAX_BYTES, type CaptureMime } from "./model";

/** Le type d'une image d'après ses premiers octets (12 suffisent). */
export function sniffImage(head: Uint8Array): CaptureMime | null {
  const at = (i: number, bytes: number[]) => bytes.every((b, k) => head[i + k] === b);
  if (at(0, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (at(0, [0x52, 0x49, 0x46, 0x46]) && at(8, [0x57, 0x45, 0x42, 0x50])) return "image/webp";
  return null;
}

export function captureProblem(file: { name: string; size: number; type: string }, head: Uint8Array): string | null {
  const sniffed = sniffImage(head);
  if (!sniffed || sniffed !== file.type) return `« ${file.name} » n'est pas une image JPG, PNG ou WebP.`;
  if (file.size > CAPTURE_MAX_BYTES) return `« ${file.name} » dépasse 5 Mo.`;
  return null;
}
