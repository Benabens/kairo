import { test } from "node:test";
import assert from "node:assert/strict";
import { captureProblem } from "../interviews/captures.ts";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]);
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0, 0, 0, 0]);

test("une capture est une vraie image JPG, PNG ou WebP de 5 Mo au plus, quoi que dise son nom", () => {
  assert.equal(captureProblem({ name: "a.jpg", size: 480_000, type: "image/jpeg" }, JPEG), null);
  assert.equal(captureProblem({ name: "a.png", size: 1_000, type: "image/png" }, PNG), null);
  assert.equal(captureProblem({ name: "a.webp", size: 1_000, type: "image/webp" }, WEBP), null);
  assert.equal(captureProblem({ name: "faux.jpg", size: 1_000, type: "image/jpeg" }, PDF), "« faux.jpg » n'est pas une image JPG, PNG ou WebP.");
  assert.equal(captureProblem({ name: "a.gif", size: 1_000, type: "image/gif" }, JPEG), "« a.gif » n'est pas une image JPG, PNG ou WebP.");
  assert.equal(captureProblem({ name: "lourde.png", size: 6_000_000, type: "image/png" }, PNG), "« lourde.png » dépasse 5 Mo.");
  // Le type annoncé doit être celui du contenu : un PNG présenté comme JPEG est refusé.
  assert.equal(captureProblem({ name: "a.jpg", size: 1_000, type: "image/jpeg" }, PNG), "« a.jpg » n'est pas une image JPG, PNG ou WebP.");
});
