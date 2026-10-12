/**
 * Les deux paquets à distribuer, dans `release/` (hors dépôt) :
 *
 *   node package.mjs
 *
 *   kairo-copilot-<version>-webstore.zip   à téléverser dans le tableau de bord du Chrome Web
 *                                          Store (manifeste à la racine, sans `key`)
 *   kairo-copilot-<version>-unpacked.zip   à décompresser puis charger par « Charger l'extension
 *                                          non empaquetée » (chrome://extensions, mode
 *                                          développeur) — identifiant fixe, connu de l'app
 *
 * Les deux parlent à l'app en ligne (build.mjs, APP_ONLINE). Rien d'autre que le build n'entre
 * dans un paquet : ni sources, ni tests, ni carte de sources.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const { version } = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const release = path.join(root, "release");
const env = { ...process.env };
delete env.KAIRO_API_BASE; // un paquet distribué ne vise jamais une adresse de dev

const README = `Kairo — copilote de candidature ${version}

Installer (2 minutes) :
1. Décompresse ce fichier : tu obtiens le dossier « kairo-copilot ».
2. Dans Chrome, ouvre chrome://extensions et active « Mode développeur » (en haut à droite).
3. Clique « Charger l'extension non empaquetée » et choisis le dossier « kairo-copilot ».
4. Épingle l'icône Kairo, clique dessus : le panneau s'ouvre et demande un code.
5. Dans Kairo : Réglages > Copilote > « Connecter l'extension », puis tape le code affiché.

Ensuite : ouvre une offre dans Kairo et clique « Candidater avec le copilote ».
Garde le dossier : Chrome relit l'extension depuis lui à chaque démarrage.
`;

function zip(dir, archive, entries) {
  fs.rmSync(archive, { force: true });
  // -X : pas d'attributs propres à la machine ; -r : récursif ; chemins relatifs à `dir`.
  execFileSync("zip", ["-X", "-r", "-q", archive, ...entries], { cwd: dir, stdio: "inherit" });
}

fs.rmSync(release, { recursive: true, force: true });
fs.mkdirSync(release, { recursive: true });

execFileSync("node", ["build.mjs", "--store"], { cwd: root, env, stdio: "inherit" });
const webstore = path.join(release, `kairo-copilot-${version}-webstore.zip`);
zip(path.join(root, "dist-store"), webstore, ["."]);

execFileSync("node", ["build.mjs"], { cwd: root, env, stdio: "inherit" });
const stage = path.join(release, "stage");
fs.cpSync(path.join(root, "dist"), path.join(stage, "kairo-copilot"), { recursive: true });
fs.writeFileSync(path.join(stage, "LISEZ-MOI.txt"), README);
const unpacked = path.join(release, `kairo-copilot-${version}-unpacked.zip`);
zip(stage, unpacked, ["kairo-copilot", "LISEZ-MOI.txt"]);
fs.rmSync(stage, { recursive: true, force: true });

for (const file of [webstore, unpacked]) {
  console.log(`${path.relative(root, file)} — ${(fs.statSync(file).size / 1024).toFixed(0)} Ko`);
}
