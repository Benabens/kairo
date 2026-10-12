#!/usr/bin/env node
/**
 * Enregistre un formulaire témoin du banc (spec § 14.1) : la vraie page publique, VIDE, sans
 * cookie, avec ses scripts — de quoi la rejouer hors ligne (`replay.ts`).
 *
 *   node bench/record.mjs <url> <nom> [--note "piège"]… [--ats <ats> --board <board>] [--headed]
 *   node bench/record.mjs --dom <nom>     hors ligne, depuis l'archive : refait dom.html et le décompte,
 *                                         retire de l'archive ce que blocked.json coupe désormais
 *
 * `--ats` / `--board` : seulement pour le formulaire maison d'un employeur, hors du domaine de
 * l'ATS (Jane Street : la page de l'annonce sur janestreet.com, board Greenhouse `janestreet`).
 *
 * Écrit `fixtures/<ats>/<nom>/` : `form.har` (échanges réseau ; les corps sont dans le dossier
 * commun `fixtures/<ats>/_resources/`, un fichier par empreinte), `dom.html` (DOM hydraté, styles
 * en ligne, sans script ni réseau), `api.json` (description publique du formulaire) et
 * `meta.json`.
 *
 * Garde-fous, dans le code et pas seulement dans le README :
 *  - rien n'est saisi, sauf les requêtes du profil FICTIF dans les listes à recherche distante,
 *    puis effacées ; jamais de touche Entrée, jamais de clic sur un bouton ;
 *  - toute requête autre que GET est coupée : un formulaire ne peut pas partir ;
 *  - captcha et mesure d'audience coupés (`blocked.json`), absents de l'archive ; ni cookie, ni
 *    jeton d'envoi de fichier dans l'archive ;
 *  - rythme humain : 3 s entre deux chargements de page, 40 par 24 h (`.loads.log`) ; une adresse
 *    que le robots.txt de son hôte interdit n'est pas ouverte.
 *
 * Ashby (`jobs.ashbyhq.com`) — DÉCISION EXPLICITE DE BEN DU 12/10/2026, et elle seule : la page
 * publique de candidature d'Ashby n'a pas de formulaire dans son HTML, elle le lit par deux
 * appels POST à `/api/non-user-graphql` (`ApiOrganizationFromHostedJobsPageName`,
 * `ApiJobPosting`), chemin que le robots.txt d'Ashby interdit aux robots. Ben a décidé de les
 * enregistrer quand même pour le banc, à ces conditions, tenues ici dans le code :
 *  - formulaires PUBLICS seulement (la page que tout visiteur ouvre, sans compte) ;
 *  - ces deux LECTURES et rien d'autre : tout autre appel non-GET reste coupé (un envoi, un
 *    dépôt de fichier, une recherche ne peuvent pas partir) ;
 *  - navigateur IDENTIFIÉ (`kairo-bench/1.0`, avec l'adresse de Kairo) : jamais déguisé ;
 *  - débit faible : le même rythme que les autres (3 s entre deux pages, 40 par 24 h), et
 *    rien n'est tapé ni cliqué dans la page ;
 *  - un défi anti-robot arrête l'enregistrement : il n'est jamais contourné.
 */
import { chromium } from "@playwright/test";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(HERE, "fixtures");
const LEDGER = path.join(HERE, ".loads.log");
const PACE_MS = 3000;
const DAILY_CAP = 40;
// 30 → 40 le 13/10/2026 : troisième plateforme au banc (Ashby, ~5 Mo, son paquet de 3,9 Mo n'est gardé qu'une fois).
const BUDGET_MB = 40;
const VIEWPORT = { width: 1280, height: 900 };

/** Le seul profil du banc : fictif (« Ada Martin », EPFL, Lausanne, Suisse). */
const PROFILE = { city: ["Lausanne"], school: ["Ecole Polytechnique Fédérale de Lausanne", "EPFL"] };

const BLOCKED = JSON.parse(fs.readFileSync(path.join(HERE, "blocked.json"), "utf8")).patterns.map((source) => new RegExp(source, "i"));
const isBlocked = (url) => {
  try {
    const u = new URL(url);
    return BLOCKED.some((re) => re.test(u.hostname + u.pathname));
  } catch {
    return false;
  }
};

/** En-têtes de réponse gardés dans l'archive : ce qui change le comportement de la page, rien d'autre. */
const KEPT_HEADERS = /^(content-type|location|content-security-policy|access-control-.*|cross-origin-.*|x-frame-options|referrer-policy|content-disposition)$/i;

/** Ashby : les deux lectures que sa page publique fait pour s'afficher (voir l'en-tête). */
const ASHBY_READS = /^Api(OrganizationFromHostedJobsPageName|JobPosting)$/;
const isAshbyRead = (request) => {
  const u = new URL(request.url());
  return request.method() === "POST" && u.hostname === "jobs.ashbyhq.com" && u.pathname === "/api/non-user-graphql" && ASHBY_READS.test(u.searchParams.get("op") ?? "");
};
/** Ce que le banc ajoute à la signature du navigateur quand il lit Ashby : qui il est, où le joindre. */
const IDENTIFIED = "kairo-bench/1.0 (+https://kairocareer.app; banc de tests, lecture seule)";
/** Le conteneur des champs : un `form`, sauf chez Ashby (un panneau `#form`, sans élément `form`). */
const rootOf = (ats) => (ats === "ashby" ? "#form" : "form");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const log = (...args) => console.log("[record]", ...args);

/** ATS d'une adresse. Un formulaire hébergé par l'employeur (Jane Street) se déclare : `--ats greenhouse`. */
function atsOf(url, declared) {
  const host = new URL(url).hostname;
  if (/(^|\.)(linkedin|licdn|indeed)\.[a-z.]+$/.test(host)) throw new Error(`jamais LinkedIn ni Indeed : ${host}`);
  if (/(^|\.)greenhouse\.io$/.test(host)) return "greenhouse";
  // Lever : formulaire rendu par le serveur, robots.txt ouvert (« Allow: / », constaté le 12/10/2026).
  if (/^jobs\.(eu\.)?lever\.co$/.test(host)) return "lever";
  // Ashby : application à page unique ; ses deux lectures sont admises par décision de Ben (en-tête).
  if (host === "jobs.ashbyhq.com") return "ashby";
  if (declared && /^[a-z0-9]+$/.test(declared)) return declared;
  throw new Error(`${host} n'est pas un ATS connu du banc : si c'est le formulaire maison d'un employeur, précise --ats <ats> --board <board>`);
}

/** `?for=<board>&token=<id>` (adresse embarquée), `/<board>/jobs/<id>`, ou `gh_jid` / dernier nombre du chemin. */
function target(declaredBoard, ...urls) {
  for (const raw of urls) {
    const u = new URL(raw);
    // Lever : `/<société>/<identifiant>[/apply]`.
    const lever = /^jobs\.(eu\.)?lever\.co$/.test(u.hostname) ? u.pathname.match(/^\/([a-z0-9_-]+)\/([0-9a-f-]{36})(?:\/apply)?\/?$/i) : null;
    if (lever) return { board: lever[1].toLowerCase(), jobId: lever[2].toLowerCase() };
    // Ashby : `/<organisation>/<identifiant>[/application]` (l'organisation peut porter un point : `mistral.ai`).
    const ashby = u.hostname === "jobs.ashbyhq.com" ? u.pathname.match(/^\/([a-z0-9][a-z0-9._-]*)\/([0-9a-f-]{36})(?:\/application)?\/?$/i) : null;
    if (ashby) return { board: ashby[1].toLowerCase(), jobId: ashby[2].toLowerCase() };
    const board = u.searchParams.get("for");
    const token = u.searchParams.get("token");
    if (board && token) return { board, jobId: token };
    const m = u.pathname.match(/^\/([^/]+)\/jobs\/(\d+)/);
    if (m) return { board: m[1], jobId: m[2] };
    const id = u.searchParams.get("gh_jid") || (u.pathname.match(/\/(\d{6,})\/?$/) || [])[1];
    if (declaredBoard && id) return { board: declaredBoard, jobId: id };
  }
  return { board: declaredBoard || "", jobId: "" };
}

/** La page demandée n'est pas interdite aux robots par le robots.txt de son hôte (`User-agent: *`). */
async function allowed(url) {
  const u = new URL(url);
  let text = "";
  try {
    const res = await fetch(`${u.origin}/robots.txt`, { headers: { "User-Agent": "kairo-bench" } });
    if (res.ok) text = await res.text();
  } catch {
    return true;
  }
  const rules = [];
  let applies = false;
  let previous = "";
  for (const raw of text.split("\n")) {
    const m = raw.replace(/#.*/, "").trim().match(/^(user-agent|allow|disallow)\s*:\s*(.*)$/i);
    if (!m) continue;
    const field = m[1].toLowerCase();
    if (field === "user-agent") applies = (previous === "user-agent" && applies) || m[2].trim() === "*";
    else if (applies && m[2].trim()) rules.push({ allow: field === "allow", path: m[2].trim() });
    previous = field;
  }
  const target = u.pathname + u.search;
  const matches = (pattern) => {
    const anchored = pattern.endsWith("$");
    const body = (anchored ? pattern.slice(0, -1) : pattern).split("*").map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*");
    return new RegExp(`^${body}${anchored ? "$" : ""}`).test(target);
  };
  const best = rules.filter((rule) => matches(rule.path)).sort((a, b) => b.path.length - a.path.length || Number(b.allow) - Number(a.allow))[0];
  return !best || best.allow;
}

/** Rythme humain : attend 3 s depuis le dernier chargement, refuse le 41e de la journée. */
async function pace(url) {
  const lines = fs.existsSync(LEDGER) ? fs.readFileSync(LEDGER, "utf8").split("\n").filter(Boolean) : [];
  const times = lines.map((line) => Date.parse(line.split(" ")[0])).filter(Number.isFinite);
  const day = times.filter((t) => Date.now() - t < 24 * 3600e3);
  if (day.length >= DAILY_CAP) throw new Error(`${DAILY_CAP} chargements de page en 24 h : on s'arrête là (${LEDGER})`);
  const wait = times.length ? PACE_MS - (Date.now() - Math.max(...times)) : 0;
  if (wait > 0) await sleep(wait);
  fs.appendFileSync(LEDGER, `${new Date().toISOString()} ${url}\n`);
  log(`chargement ${day.length + 1}/${DAILY_CAP} : ${url}`);
}

// ───────────────────────────── fonctions évaluées DANS la page ─────────────────────────────

/** Gabarit du formulaire, et s'il est prêt (React : hydraté — les nœuds portent leurs props). */
function probe(root = "form") {
  const forms = root === "form" ? [...document.forms].sort((a, b) => b.elements.length - a.elements.length) : [document.querySelector(root)].filter(Boolean);
  const form = forms.find((f) => f.querySelector("#first_name, [name*='first_name']")) || forms[0];
  const fields = form ? [...form.querySelectorAll("input:not([type=hidden]), textarea, select")] : [];
  const reacted = (el) => Object.keys(el).some((k) => k.startsWith("__reactProps$") || k.startsWith("__reactFiber$"));
  const react = fields.some(reacted);
  const custom = !!document.querySelector(".standard-dropdown");
  const variant = react ? "react" : custom ? "custom" : "classic";
  return { form: !!form, fields: fields.length, variant, ready: fields.length > 0 && document.readyState === "complete" };
}

/** Contrôles visibles du formulaire, par nature. */
function census(root = "form") {
  const forms = root === "form" ? [...document.forms].sort((a, b) => b.elements.length - a.elements.length) : [document.querySelector(root)].filter(Boolean);
  const form = forms.find((f) => f.querySelector("#first_name, [name*='first_name']")) || forms[0];
  // Visible pour de bon : une boîte, ni transparente ni masquée, pas dans un conteneur replié.
  const shown = (n) => {
    if (!n || n.getClientRects().length === 0 || !n.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false;
    const box = n.getBoundingClientRect();
    for (let p = n.parentElement; p && p !== document.body; p = p.parentElement) {
      const style = getComputedStyle(p);
      if (!/hidden|clip/.test(style.overflowX + style.overflowY)) continue;
      const frame = p.getBoundingClientRect();
      if (frame.height < 1 || frame.width < 1 || box.bottom <= frame.top || box.top >= frame.bottom) return false;
    }
    return true;
  };
  const out = { text: 0, textarea: 0, select: 0, react_select: 0, react_select_multi: 0, combobox_remote: 0, dropdown_custom: 0, file: 0, checkbox: 0, radio: 0 };
  const remote = (id) => id === "candidate-location" || /^school--\d+$/.test(id);
  const groups = new Set();
  const comboboxes = [];
  for (const el of form ? form.querySelectorAll("input, textarea, select") : []) {
    const type = (el.getAttribute("type") || "text").toLowerCase();
    const tag = el.tagName.toLowerCase();
    if (el.disabled) continue;
    if (tag === "input" && type === "hidden") {
      if (el.classList.contains("dropdown-selection") && shown(el.closest(".preview-box") || el.closest(".standard-dropdown"))) out.dropdown_custom++;
      continue;
    }
    if (tag === "input" && type === "file") {
      out.file++;
      continue;
    }
    if (el.getAttribute("role") === "combobox" && el.closest(".select__control")) {
      const control = el.closest(".select__control");
      if (!shown(control)) continue;
      const multi = !!control.querySelector(".select__value-container--is-multi");
      comboboxes.push({ id: el.id, multi, remote: remote(el.id) });
      if (remote(el.id)) out.combobox_remote++;
      else if (multi) out.react_select_multi++;
      else out.react_select++;
      continue;
    }
    if (el.closest(".standard-dropdown, .select2-container, .chosen-container")) continue; // champ de recherche d'une liste
    if (tag === "input" && (type === "checkbox" || type === "radio")) {
      const label = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : el.closest("label");
      if (!shown(el) && !shown(label)) continue;
      const group = type === "radio" ? `radio:${el.name}` : el.closest("fieldset") || el;
      if (groups.has(group)) continue;
      groups.add(group);
      out[type]++;
      continue;
    }
    if (!shown(el) && !(tag === "select" && shown(document.getElementById(`${el.id}_chosen`) || document.getElementById(`s2id_${el.id}`)))) continue;
    if (tag === "textarea") out.textarea++;
    else if (tag === "select") out.select++;
    else out.text++;
  }
  const submits = form ? [...form.querySelectorAll("button[type=submit], input[type=submit], button:not([type]), #submit_app")].map((b) => (b.innerText || b.value || "").trim()) : [];
  return {
    controls: { total: Object.values(out).reduce((a, b) => a + b, 0), ...out },
    comboboxes,
    phoneCountry: !!document.querySelector(".phone-input__country, input[name*='country_code']"),
    submits,
    title: document.title,
    heading: (document.querySelector("h1") || {}).innerText || "",
  };
}

/**
 * Le DOM tel qu'il est, sérialisé : styles du CSSOM en `<style>`, scripts retirés, plus aucune
 * adresse distante à charger (petites images en `data:`, polices et autres images retirées).
 * `assets` vient de Node : texte des feuilles d'une autre origine, images vues passer.
 */
function serialize(assets) {
  const inert = (css, base) =>
    css.replace(/@font-face\s*\{[^}]*\}/g, "").replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^'")\s][^)]*?))\s*\)/g, (whole, a, b, c) => {
      const ref = a ?? b ?? c ?? "";
      if (/^(data:|#)/.test(ref)) return whole;
      try {
        return `url("${assets.data[new URL(ref, base).href] || "data:,"}")`;
      } catch {
        return 'url("data:,")';
      }
    });
  const cssOf = (sheet) => {
    const base = sheet.href || document.baseURI;
    let rules;
    try {
      rules = sheet.cssRules;
    } catch {
      return inert(assets.css[sheet.href] || "", base); // feuille d'une autre origine : illisible d'ici
    }
    const out = [];
    for (const rule of rules) {
      if (rule instanceof CSSFontFaceRule) continue;
      if (rule instanceof CSSImportRule) {
        const inner = rule.styleSheet ? cssOf(rule.styleSheet) : inert(assets.css[new URL(rule.href, base).href] || "", base);
        const media = rule.media && rule.media.mediaText;
        out.push(media ? `@media ${media} {\n${inner}\n}` : inner);
      } else out.push(inert(rule.cssText, base));
    }
    return out.join("\n");
  };

  const sheets = [...document.styleSheets];
  sheets.forEach((sheet, i) => sheet.ownerNode && sheet.ownerNode.setAttribute("data-kairo-sheet", String(i)));
  const clone = document.documentElement.cloneNode(true);
  sheets.forEach((sheet) => sheet.ownerNode && sheet.ownerNode.removeAttribute("data-kairo-sheet"));

  // L'état des champs vit dans des propriétés : on le reporte en attributs (formulaire vide, en principe).
  const live = document.documentElement.querySelectorAll("input, textarea, select");
  const copy = clone.querySelectorAll("input, textarea, select");
  live.forEach((el, i) => {
    const twin = copy[i];
    if (!twin || twin.tagName !== el.tagName) return;
    if (el instanceof HTMLInputElement) {
      if (el.type === "checkbox" || el.type === "radio") el.checked ? twin.setAttribute("checked", "") : twin.removeAttribute("checked");
      else if (el.type !== "file" && el.type !== "password" && el.value) twin.setAttribute("value", el.value);
    } else if (el instanceof HTMLTextAreaElement) twin.textContent = el.value;
    else if (el instanceof HTMLSelectElement) [...el.options].forEach((o, j) => (o.selected ? twin.options[j].setAttribute("selected", "") : twin.options[j].removeAttribute("selected")));
  });

  for (const node of clone.querySelectorAll("[data-kairo-sheet]")) {
    const sheet = sheets[Number(node.getAttribute("data-kairo-sheet"))];
    if (sheet.disabled) {
      node.remove();
      continue;
    }
    const style = document.createElement("style");
    if (sheet.href) style.setAttribute("data-href", sheet.href);
    if (sheet.media.mediaText) style.setAttribute("media", sheet.media.mediaText);
    style.textContent = cssOf(sheet);
    node.replaceWith(style);
  }
  const head = clone.querySelector("head");
  for (const sheet of document.adoptedStyleSheets || []) {
    const style = document.createElement("style");
    style.setAttribute("data-adopted", "");
    style.textContent = cssOf(sheet);
    head.appendChild(style);
  }

  clone.querySelectorAll("script, noscript, iframe, object, embed, base, link, template, meta[http-equiv], meta[charset]").forEach((n) => n.remove());
  for (const el of clone.querySelectorAll("*")) for (const attr of [...el.attributes]) if (/^on/i.test(attr.name)) el.removeAttribute(attr.name);
  for (const el of clone.querySelectorAll("img, source, video, audio, track, input[type=image]")) {
    const src = el.getAttribute("src");
    if (src && !src.startsWith("data:")) {
      const url = new URL(src, document.baseURI).href;
      if (el.tagName === "IMG" && assets.data[url]) el.setAttribute("src", assets.data[url]);
      else {
        el.removeAttribute("src");
        el.setAttribute("data-kairo-src", url);
      }
    }
    for (const name of ["srcset", "poster"]) el.removeAttribute(name);
  }
  for (const el of clone.querySelectorAll("[style*='url(']")) el.setAttribute("style", inert(el.getAttribute("style"), document.baseURI));
  for (const el of clone.querySelectorAll("use, image")) {
    for (const name of ["href", "xlink:href"]) if (/^(?!#|data:)/.test(el.getAttribute(name) || "#")) el.removeAttribute(name);
  }

  // Garde : ouvert dans un navigateur, le fichier ne peut rien demander au réseau.
  const csp = "style-src 'unsafe-inline'; img-src data:; font-src data:; media-src 'none'; connect-src 'none'; frame-src 'none'; object-src 'none'";
  head.insertAdjacentHTML("afterbegin", `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}">`);
  clone.setAttribute("data-kairo-url", location.href);
  return "<!doctype html>\n" + clone.outerHTML + "\n";
}

// ───────────────────────────────────── pilotage de la page ─────────────────────────────────────

/** Attend le formulaire et son hydratation ; rend le gabarit reconnu. */
async function ready(page, root = "form") {
  await page.waitForSelector(`${root} input:not([type=hidden])`, { state: "attached", timeout: 30000 });
  await page.waitForLoadState("load");
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  let state = await page.evaluate(probe, root);
  for (const deadline = Date.now() + 15000; !state.ready && Date.now() < deadline; state = await page.evaluate(probe, root)) await sleep(300);
  if (!state.ready) throw new Error(`formulaire introuvable ou jamais prêt : ${JSON.stringify(state)}`);
  // Un formulaire React rendu côté serveur ressemble à un « classique » tant qu'il n'est pas hydraté.
  for (const grace = Date.now() + 6000; state.variant === "classic" && Date.now() < grace; state = await page.evaluate(probe, root)) await sleep(300);
  return state;
}

/** Retient ce que la sérialisation ne peut pas lire depuis la page : feuilles d'une autre origine, petites images. */
function watch(page) {
  const assets = { css: {}, data: {} };
  const pending = [];
  page.on("response", (response) => {
    const type = response.request().resourceType();
    if (type === "stylesheet") pending.push(response.text().then((text) => (assets.css[response.url()] = text), () => {}));
    else if (type === "image") {
      const mime = (response.headers()["content-type"] || "image/png").split(";")[0];
      pending.push(response.body().then((body) => body.length <= 16e3 && (assets.data[response.url()] = `data:${mime};base64,${body.toString("base64")}`), () => {}));
    }
  });
  return { assets, settled: () => Promise.allSettled(pending) };
}

async function snapshot(page, watched) {
  await watched.settled();
  return page.evaluate(serialize, watched.assets);
}

const controlOf = (input) => input.locator("xpath=ancestor::*[contains(concat(' ', normalize-space(@class), ' '), ' select__control ')][1]");
const optionsOf = (page, id) => page.locator(`[id="react-select-${id}-listbox"] [role=option]`);

/** Ouvre une liste react-select par un vrai clic (deux essais : le premier clic se perd parfois). */
async function openList(page, id) {
  const input = page.locator(`[id="${id}"]`);
  for (let attempt = 0; attempt < 2; attempt++) {
    if ((await input.getAttribute("aria-expanded")) !== "true") await controlOf(input).click();
    try {
      await optionsOf(page, id).first().waitFor({ timeout: 3000 });
      return (await optionsOf(page, id).allInnerTexts()).map((t) => t.trim());
    } catch {
      /* nouvel essai */
    }
  }
  return [];
}

async function closeList(page, id) {
  await page.keyboard.press("Escape");
  await page.locator(`[id="${id}"]`).evaluate((el) => el.blur());
}

/**
 * Preuve que les contrôles répondent : chaque liste s'ouvre sur un vrai clic et montre ses
 * options — rien n'est choisi. Les ouvrir TOUTES sert aussi l'archive : certaines ne chargent
 * leurs options (ou leurs images) qu'à la première ouverture ; `lazy` les nomme.
 */
async function responds(page, state, info) {
  if (state.variant === "react") {
    const lists = info.comboboxes.filter((c) => !c.remote);
    if (!lists.length) return { text: "aucune liste fixe : hydratation prouvée par les props React seulement", lazy: [] };
    const lazy = [];
    const empty = [];
    for (const list of lists) {
      let asked = false;
      const onRequest = (request) => (asked ||= ["xhr", "fetch"].includes(request.resourceType()));
      page.on("request", onRequest);
      const options = await openList(page, list.id);
      await closeList(page, list.id);
      page.off("request", onRequest);
      if (asked) lazy.push(list.id);
      if (!options.length) empty.push(list.id);
    }
    if (empty.length === lists.length) throw new Error("aucune liste ne s'ouvre : formulaire non hydraté ?");
    return { text: `${lists.length - empty.length} liste(s) sur ${lists.length} ouvertes${empty.length ? ` (sans option : ${empty.join(", ")})` : ""}${lazy.length ? `, chargées à l'ouverture : ${lazy.join(", ")}` : ""}`, lazy };
  }
  const box = page.locator(".standard-dropdown .preview-box").first();
  if (!(await box.count())) return { text: "aucune liste à ouvrir", lazy: [] };
  const open = page.locator(".standard-dropdown.open").first();
  try {
    await box.click({ timeout: 5000 });
  } catch {
    await box.evaluate((el) => el.click()); // un bandeau couvre la liste : clic par le DOM
  }
  const opened = await open.waitFor({ timeout: 5000 }).then(() => true, () => false);
  await page.evaluate(() => document.body.click()); // Échap ne referme pas ces listes
  await open.waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
  return { text: opened ? "liste « maison » : s'ouvre et se referme" : "ATTENTION, la liste « maison » ne s'est pas ouverte", lazy: [] };
}

/**
 * Charge les polices que la page DÉCLARE sans les avoir encore demandées (elle ne le fait qu'à
 * l'affichage du premier caractère qui en a besoin : un bloc révélé plus tard, une icône).
 * Seulement celles qui couvrent le latin de base ou tout Unicode (polices d'icônes).
 */
function loadDeclaredFonts() {
  const covers = (face) => {
    const range = face.unicodeRange || "";
    if (!range || /^U\+0-10FFFF$/i.test(range.trim())) return true;
    return range.split(",").some((part) => {
      const m = part.trim().match(/^U\+([0-9A-F?]+)(?:-([0-9A-F]+))?$/i);
      if (!m) return false;
      const low = parseInt(m[1].replace(/\?/g, "0"), 16);
      const high = parseInt(m[2] || m[1].replace(/\?/g, "F"), 16);
      return low <= 0x41 && high >= 0x41;
    });
  };
  const faces = [...document.fonts].filter((face) => face.status === "unloaded" && covers(face));
  return Promise.allSettled(faces.map((face) => face.load())).then((done) => `${done.filter((d) => d.status === "fulfilled").length}/${faces.length}`);
}

/**
 * Pose une requête du profil fictif à une liste distante, relève les suggestions, efface.
 * La page ne cherche qu'après une pause de frappe : selon le rythme, n'importe quel préfixe peut
 * partir. On les pose donc TOUS, un par un, en attendant chaque réponse — sans quoi le rejeu
 * tombe sur un préfixe inconnu, et une recherche qui échoue désactive le champ ville.
 */
async function ask(page, id, query) {
  const input = page.locator(`[id="${id}"]`);
  const search = (request) => ["xhr", "fetch"].includes(request.resourceType());
  await controlOf(input).click();
  for (let n = 1; n <= query.length; n++) {
    if (await input.isDisabled()) return { options: [], disabled: true };
    const asked = page.waitForRequest(search, { timeout: 1500 }).catch(() => null);
    await input.fill(query.slice(0, n));
    const request = await asked;
    if (request) await request.response().catch(() => null);
    await sleep(150);
  }
  let options = [];
  for (let i = 0; i < 32 && !options.length; i++) {
    await sleep(250);
    options = (await optionsOf(page, id).allInnerTexts()).map((t) => t.trim()).filter(Boolean);
  }
  if (await input.isDisabled()) return { options, disabled: true };
  await input.fill("");
  await sleep(1000);
  await closeList(page, id);
  return { options, disabled: false };
}

/** Listes à recherche distante : leurs réponses doivent être dans l'archive. */
async function exerciseRemote(page, info) {
  const remote = {};
  for (const list of info.comboboxes.filter((c) => c.remote)) {
    const kind = list.id === "candidate-location" ? "city" : "school";
    const queries = {};
    let disabled = false;
    for (const query of PROFILE[kind]) {
      const answer = await ask(page, list.id, query);
      queries[query] = answer.options;
      log(`  ${kind} « ${query} » → ${answer.options.length} suggestion(s)${answer.options.length ? ` : ${answer.options.slice(0, 3).join(" | ")}` : ""}`);
      if (answer.disabled) {
        log(`  ${kind} : le champ s'est désactivé pendant la recherche, on s'arrête là pour cette liste`);
        disabled = true;
        break;
      }
    }
    if (!remote[kind]) remote[kind] = { selector: `[id="${list.id}"]`, queries, ...(disabled ? { disabled } : {}) };
  }
  return remote;
}

/** Rien ne doit rester saisi : ni texte, ni valeur de liste, ni case cochée. */
function leftovers(root = "form") {
  const out = [];
  for (const el of document.querySelectorAll(`${root} input, ${root} textarea`)) {
    const type = (el.getAttribute("type") || "text").toLowerCase();
    if (["hidden", "submit", "button", "file"].includes(type)) continue;
    if (type === "checkbox" || type === "radio") {
      if (el.checked && !el.defaultChecked) out.push(`${el.name || el.id} coché`);
    } else if (el.value && el.value !== el.defaultValue) out.push(`${el.name || el.id} = « ${el.value} »`);
  }
  for (const el of document.querySelectorAll(".select__single-value, .select__multi-value")) out.push(`liste : « ${el.innerText.trim()} »`);
  return out;
}

// ─────────────────────────────────── archive et fichiers ───────────────────────────────────

async function fetchApi(board, jobId) {
  if (!board || !jobId) return null;
  const url = `https://boards-api.greenhouse.io/v1/boards/${board}/jobs/${jobId}?questions=true`;
  try {
    const res = await fetch(url, { headers: { "User-Agent": "kairo-bench" } });
    if (!res.ok) return null;
    return { url, text: await res.text(), contentType: res.headers.get("content-type") || "application/json", cors: res.headers.get("access-control-allow-origin") || "*" };
  } catch {
    return null;
  }
}

/** Pièges que la description publique et la page laissent voir. */
function pitfalls(api, info, remote, lazy, variant) {
  const notes = [];
  if (info.phoneCountry) notes.push("téléphone à indicatif séparé (liste des pays)");
  if (remote.city) notes.push("ville : liste à recherche distante (géocodeur) ; une recherche qui échoue désactive le champ");
  if (remote.city?.disabled) notes.push("ville : le champ s'est désactivé pendant l'enregistrement");
  if (remote.school) {
    const found = Object.entries(remote.school.queries).map(([query, options]) => `« ${query} » → ${options.length ? options.map((o) => `« ${o} »`).join(", ") : "rien"}`);
    notes.push(`école : liste à recherche distante, propre au board (${found.join(" ; ")})`);
  }
  if (lazy.length) notes.push(`options chargées du réseau à la première ouverture : ${lazy.join(", ")} (y taper lance une recherche absente de l'archive)`);
  if (info.controls.react_select_multi) notes.push(`${info.controls.react_select_multi} liste(s) multiple(s)`);
  if (info.controls.checkbox) notes.push(`${info.controls.checkbox} groupe(s) de cases`);
  if (info.controls.dropdown_custom) notes.push(`${info.controls.dropdown_custom} liste(s) « maison »`);
  if (info.controls.select) notes.push(`${info.controls.select} liste(s) native(s)`);
  if (info.controls.radio) notes.push(`${info.controls.radio} groupe(s) de boutons radio`);
  if (info.controls.file > 1) notes.push(`${info.controls.file} dépôts de fichier`);
  if (!api || variant === "custom") return notes; // un formulaire maison ne suit pas la description publique
  if (api.language && api.language !== "en") notes.push(`formulaire en « ${api.language} » (libellés traduits)`);
  const fields = (api.questions || []).flatMap((q) => q.fields.map((f) => ({ ...f, label: q.label })));
  if (fields.some((f) => f.name === "cover_letter")) notes.push("lettre de motivation (second fichier)");
  for (const f of fields.filter((x) => x.type === "input_file" && !["resume", "cover_letter"].includes(x.name))) notes.push(`autre fichier demandé : « ${f.label} »`);
  if (api.compliance?.length) notes.push(`questions EEO (${api.compliance.length} bloc(s))`);
  const demo = api.demographic_questions?.questions || [];
  if (demo.length) {
    const free = demo.filter((q) => (q.answer_options || []).some((o) => o.free_form)).length;
    const multi = demo.filter((q) => q.type === "multi_value_multi_select").length;
    notes.push(`questions démographiques (${demo.length}${multi ? `, ${multi} à choix multiples` : ""}${free ? `, ${free} avec réponse libre conditionnelle` : ""})`);
  }
  const consent = (api.data_compliance || []).flatMap((c) => ["requires_consent", "requires_processing_consent", "requires_retention_consent"].filter((k) => c[k]));
  if (consent.length) notes.push(`consentement RGPD à cocher (${consent.map((k) => k.replace("requires_", "").replace(/_/g, " ")).join(", ")})`);
  if (api.education && !info.controls.combobox_remote) notes.push(`section Education (${api.education})`);
  return notes;
}

const REDACTED = "CAVIARDE-PAR-LE-BANC";

/**
 * La page reçoit de quoi poster un fichier directement dans le stockage de l'ATS (formulaire
 * S3 présigné, valable un mois) : ce jeton d'envoi n'entre pas dans le dépôt. Les champs
 * restent, leurs valeurs sont remplacées — le rejeu n'envoie rien, il n'en a pas besoin.
 */
function redact(url, text) {
  if (!/\/presigned_fields(\?|$)/.test(url)) return text;
  try {
    const data = JSON.parse(text);
    for (const part of Object.values(data)) {
      if (!part || typeof part !== "object" || !part.fields) continue;
      for (const name of Object.keys(part.fields)) if (/policy|signature|credential|security-token/i.test(name)) part.fields[name] = REDACTED;
    }
    return JSON.stringify(data);
  } catch {
    return text;
  }
}

/** Archive épurée : ni domaine coupé, ni requête sans réponse, ni cookie ; corps dans le dossier commun. */
function prune(tmp, resources) {
  const har = JSON.parse(fs.readFileSync(path.join(tmp, "form.har"), "utf8"));
  const seen = new Map();
  const lost = [];
  for (const entry of har.log.entries) {
    const { method, url } = entry.request;
    // Tout sauf GET est écarté — sauf les deux lectures d'Ashby (décision de Ben, en-tête) ; leur
    // corps de requête n'est pas gardé : le rejeu les reconnaît à leur adresse.
    const ashbyRead = method === "POST" && /^https:\/\/jobs\.ashbyhq\.com\/api\/non-user-graphql\?op=Api(OrganizationFromHostedJobsPageName|JobPosting)$/.test(url);
    if (!/^https?:/.test(url) || isBlocked(url) || (method !== "GET" && !ashbyRead)) continue;
    if (entry.response.status <= 0) {
      lost.push(url);
      continue;
    }
    const id = `${method} ${url.split("#")[0]}`;
    const ok = entry.response.status < 400;
    if (seen.has(id) && (seen.get(id).ok || !ok)) continue; // la première bonne réponse fait foi
    const content = entry.response.content || {};
    const kept = {
      request: { method, url: url.split("#")[0], headers: [] },
      response: {
        status: entry.response.status,
        statusText: entry.response.statusText || "",
        headers: entry.response.headers.filter((h) => KEPT_HEADERS.test(h.name)),
        content: { size: content.size ?? 0, mimeType: content.mimeType || "" },
        redirectURL: entry.response.redirectURL || "",
      },
    };
    if (content._file) {
      const from = path.join(tmp, content._file);
      let file = path.basename(content._file);
      const text = /json|text|javascript|xml/.test(content.mimeType || "") ? fs.readFileSync(from, "utf8") : null;
      const clean = text == null ? null : redact(url, text);
      if (clean != null && clean !== text) {
        file = `${createHash("sha1").update(clean).digest("hex")}${path.extname(file)}`;
        if (!fs.existsSync(path.join(resources, file))) fs.writeFileSync(path.join(resources, file), clean);
      } else {
        if (text != null && /x-amz-signature|X-Amz-Signature=/.test(text)) log(`ATTENTION, signature d'envoi non caviardée dans la réponse de ${url}`);
        if (!fs.existsSync(path.join(resources, file))) fs.copyFileSync(from, path.join(resources, file));
      }
      kept.response.content._file = `../_resources/${file}`;
    } else if (content.text) {
      kept.response.content.text = content.text;
      if (content.encoding) kept.response.content.encoding = content.encoding;
    }
    seen.set(id, { ok, kept });
  }
  const missing = lost.filter((url) => !seen.has(`GET ${url.split("#")[0]}`));
  if (missing.length) log(`requêtes restées sans réponse, absentes de l'archive : ${[...new Set(missing)].join(" ; ")}`);
  return [...seen.values()].map((v) => v.kept);
}

/** Supprime du dossier commun les corps qu'aucune archive ne cite plus. */
function collect(ats) {
  const root = path.join(FIXTURES, ats);
  const resources = path.join(root, "_resources");
  const cited = new Set();
  for (const name of fs.readdirSync(root)) {
    const har = path.join(root, name, "form.har");
    if (!fs.existsSync(har)) continue;
    for (const entry of JSON.parse(fs.readFileSync(har, "utf8")).log.entries) {
      const file = entry.response.content._file;
      if (file) cited.add(path.basename(file));
    }
  }
  let removed = 0;
  for (const file of fs.readdirSync(resources)) {
    if (cited.has(file)) continue;
    fs.rmSync(path.join(resources, file));
    removed++;
  }
  return removed;
}

function sizeOf(dir) {
  let total = 0;
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, item.name);
    total += item.isDirectory() ? sizeOf(full) : fs.statSync(full).size;
  }
  return total;
}

const writeJson = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 1) + "\n");

// ───────────────────────────────────────── commandes ─────────────────────────────────────────

async function record(url, name, { notes: manualNotes, headed, ats: declaredAts, board: declaredBoard }) {
  const ats = atsOf(url, declaredAts);
  if (!(await allowed(url))) {
    throw new Error(`le robots.txt de ${new URL(url).hostname} interdit ce chemin : ouvre l'adresse finale du formulaire (Greenhouse : https://job-boards.greenhouse.io/embed/job_app?for=<board>&token=<id>, ou la page de l'annonce)`);
  }
  const tmp = path.join(HERE, ".tmp", `${name}-${process.pid}`);
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });

  const browser = await chromium.launch({ headless: !headed });
  const fieldsRoot = rootOf(ats);
  // Ashby : le navigateur dit qui il est (signature ordinaire de Chrome + celle du banc).
  const major = browser.version().split(".")[0];
  const identified = ats === "ashby" ? { userAgent: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36 ${IDENTIFIED}` } : {};
  const context = await browser.newContext({ locale: "en-US", viewport: VIEWPORT, serviceWorkers: "block", ...identified, recordHar: { path: path.join(tmp, "form.har"), content: "attach" } });
  const cut = [];
  await context.route(/^https?:\/\//, (route) => {
    const request = route.request();
    if (isBlocked(request.url())) return route.abort("blockedbyclient");
    // Ashby : ses deux lectures passent (décision de Ben, en-tête) ; tout autre non-GET reste coupé.
    if (ats === "ashby" && isAshbyRead(request)) return route.continue();
    if (!["GET", "HEAD", "OPTIONS"].includes(request.method())) {
      cut.push(`${request.method()} ${request.url()}`);
      return route.abort("blockedbyclient"); // rien ne s'envoie depuis le banc
    }
    return route.continue();
  });
  const page = await context.newPage();
  const watched = watch(page);

  let closed = false;
  try {
    await pace(url);
    const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
    if (!response || response.status() >= 400) throw new Error(`réponse ${response ? response.status() : "absente"} pour ${url}`);
    const state = await ready(page, fieldsRoot);
    const finalUrl = page.url().split("#")[0];
    atsOf(finalUrl, declaredAts);
    log(`gabarit ${state.variant}, ${state.fields} champs, adresse finale ${finalUrl}`);
    // Un défi anti-robot à la place du formulaire : on s'arrête, on ne le contourne jamais.
    if (await page.evaluate(() => /verify (that )?you are (a )?human|checking your browser|attention required/i.test(document.body.innerText.slice(0, 2000)))) {
      throw new Error("la page affiche un défi anti-robot : enregistrement arrêté");
    }

    const info = await page.evaluate(census, fieldsRoot);
    const dom = await snapshot(page, watched); // avant toute interaction : la page telle qu'elle arrive
    log(`contrôles : ${JSON.stringify(info.controls)} ; bouton(s) final(aux) : ${JSON.stringify(info.submits)}`);
    // Ashby : rien n'est tapé ni cliqué (en-tête) — l'hydratation se lit dans les props React.
    const answer = ats === "ashby" ? { text: "Ashby : aucun contrôle touché, hydratation lue dans les props React", lazy: [] } : await responds(page, state, info);
    log(`les contrôles répondent — ${answer.text}`);
    const remote = state.variant === "react" && ats !== "ashby" ? await exerciseRemote(page, info) : {};
    log(`polices déclarées et pas encore demandées : ${await page.evaluate(loadDeclaredFonts)} chargées`);
    await page.waitForLoadState("networkidle", { timeout: 10000 }).catch(() => {});
    await sleep(1000);

    const left = await page.evaluate(leftovers, fieldsRoot);
    if (left.length) throw new Error(`le formulaire n'est pas resté vide : ${left.join(" ; ")}`);
    if (page.url().split("#")[0] !== finalUrl) throw new Error(`la page a changé d'adresse : ${page.url()}`);
    if (cut.length) log(`requêtes coupées par la garde (autres que GET) : ${cut.join(" ; ")}`);

    await context.close(); // écrit l'archive
    closed = true;

    const { board, jobId } = target(declaredBoard, finalUrl, url);
    // Seul Greenhouse a une API publique du formulaire ; ailleurs, la page est la seule source.
    const api = ats === "greenhouse" ? await fetchApi(board, jobId) : null;
    const description = api ? JSON.parse(api.text) : null;
    const root = path.join(FIXTURES, ats);
    const resources = path.join(root, "_resources");
    const dir = path.join(root, name);
    fs.mkdirSync(resources, { recursive: true });
    const entries = prune(tmp, resources);
    if (!entries.some((e) => e.request.url === finalUrl && e.response.status === 200)) throw new Error(`l'archive ne contient pas la page ${finalUrl}`);
    // (Lever : sa liste de villes vient du réseau à la frappe, d'une adresse qui refuse un robot
    // déclaré — rien n'en est enregistré, le rejeu y répond par une liste fabriquée, voir replay.ts.)
    if (api) {
      entries.push({
        request: { method: "GET", url: api.url, headers: [] },
        response: {
          status: 200,
          statusText: "OK",
          headers: [{ name: "content-type", value: api.contentType }, { name: "access-control-allow-origin", value: api.cors }],
          content: { size: Buffer.byteLength(api.text), mimeType: api.contentType, _file: "api.json" },
          redirectURL: "",
        },
      });
    }

    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    writeJson(path.join(dir, "form.har"), { log: { version: "1.2", creator: { name: "kairo-bench", version: "1" }, pages: [], entries } });
    fs.writeFileSync(path.join(dir, "dom.html"), dom);
    if (api) fs.writeFileSync(path.join(dir, "api.json"), api.text);
    const auto = pitfalls(description, info, remote, answer.lazy, state.variant);
    const meta = {
      url: finalUrl,
      recordedAt: new Date().toISOString(),
      board,
      jobId,
      variant: state.variant,
      title: description?.title || info.heading || info.title,
      company: description?.company_name || board,
      notes: [...auto, ...manualNotes.filter((n) => !auto.includes(n))],
      ...(finalUrl !== url ? { requestedUrl: url } : {}),
      controls: info.controls,
      ...(Object.keys(remote).length ? { remote } : {}),
      ...(answer.lazy.length ? { lazy: answer.lazy } : {}),
    };
    writeJson(path.join(dir, "meta.json"), meta);

    const removed = collect(ats);
    const mb = sizeOf(FIXTURES) / 1e6;
    log(`écrit ${path.relative(process.cwd(), dir)} : ${entries.length} échanges, dom.html ${(dom.length / 1e3).toFixed(0)} Ko${removed ? `, ${removed} corps orphelin(s) supprimé(s)` : ""}`);
    log(`notes : ${meta.notes.join(" · ") || "aucune"}`);
    log(`fixtures : ${mb.toFixed(1)} Mo sur ${BUDGET_MB}${mb > BUDGET_MB ? " — BUDGET DÉPASSÉ" : ""}`);
    fs.rmSync(tmp, { recursive: true, force: true });
  } catch (error) {
    if (!closed) {
      await page.screenshot({ path: path.join(tmp, "echec.png"), fullPage: true }).catch(() => {});
      await page.content().then((html) => fs.writeFileSync(path.join(tmp, "echec.html"), html), () => {});
    }
    console.error(`[record] ÉCHEC, rien n'est écrit dans fixtures/ (traces : ${tmp})`);
    throw error;
  } finally {
    if (!closed) await context.close().catch(() => {});
    await browser.close();
  }
}

/** Refait `dom.html` et le décompte d'un témoin depuis son archive : aucun chargement réel. */
async function redom(name) {
  const { replay, witnesses } = await import("./replay.ts");
  const witness = witnesses().find((w) => w.name === name);
  if (!witness) throw new Error(`témoin inconnu : ${name}`);
  const harFile = path.join(witness.dir, "form.har");
  const har = JSON.parse(fs.readFileSync(harFile, "utf8"));
  const kept = har.log.entries.filter((entry) => !isBlocked(entry.request.url));
  if (kept.length !== har.log.entries.length) {
    log(`${name} : ${har.log.entries.length - kept.length} échange(s) désormais coupé(s) par blocked.json, retiré(s) de l'archive`);
    writeJson(harFile, { log: { ...har.log, entries: kept } });
    collect(witness.ats);
  }
  const browser = await chromium.launch({ args: ["--host-resolver-rules=MAP * ~NOTFOUND"] }); // rien ne sort, même par accident
  try {
    const context = await browser.newContext({ locale: "en-US", viewport: VIEWPORT, serviceWorkers: "block" });
    const live = await replay(context, name);
    const page = await context.newPage();
    const watched = watch(page);
    await page.goto(live.url, { waitUntil: "domcontentloaded" });
    const state = await ready(page, rootOf(witness.ats));
    const info = await page.evaluate(census, rootOf(witness.ats));
    const dom = await snapshot(page, watched);
    const dir = witness.dir;
    const meta = JSON.parse(fs.readFileSync(path.join(dir, "meta.json"), "utf8"));
    fs.writeFileSync(path.join(dir, "dom.html"), dom);
    writeJson(path.join(dir, "meta.json"), { ...meta, variant: state.variant, controls: info.controls });
    log(`${name} : dom.html ${(dom.length / 1e3).toFixed(0)} Ko, contrôles ${JSON.stringify(info.controls)}`);
    if (live.missed.length) log(`ATTENTION, l'archive n'a pas su servir : ${live.missed.join(" ; ")}`);
  } finally {
    await browser.close();
  }
}

async function main() {
  const args = process.argv.slice(2);
  const options = { notes: [], headed: false, ats: "", board: "" };
  const rest = [];
  let dom = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--note") options.notes.push(args[++i]);
    else if (args[i] === "--ats") options.ats = args[++i];
    else if (args[i] === "--board") options.board = args[++i];
    else if (args[i] === "--headed") options.headed = true;
    else if (args[i] === "--dom") dom = true;
    else rest.push(args[i]);
  }
  const name = rest[dom ? 0 : 1];
  if (!name || !/^[a-z0-9][a-z0-9-]*$/.test(name) || rest.length !== (dom ? 1 : 2)) {
    console.error('usage : node bench/record.mjs <url> <nom> [--note "piège"]… [--ats <ats> --board <board>] [--headed]\n        node bench/record.mjs --dom <nom>\n(nom : minuscules, chiffres et tirets)');
    process.exit(2);
  }
  if (dom) await redom(name);
  else await record(rest[0], name, options);
}

main().catch((error) => {
  console.error(`[record] ${error.message}`);
  process.exit(1);
});
