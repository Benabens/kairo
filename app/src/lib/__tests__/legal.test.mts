import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";

const { isPublicPath } = await import("../auth-guard");
const { CONTACT_EMAIL, EDITOR, editorAddress, editorLine, HOSTS, LANDING_HOST, LEGAL_LINKS, LEGAL_LINKS_EN, LEGAL_PATHS, LEGAL_PATHS_EN, LEGAL_UPDATED, legalCounterpart, MEDIATOR, MEDIATOR_PENDING, SUBPROCESSORS, checkoutConsentText, sellingBlockers } = await import("../legal");

const LEGAL_DIR = new URL("../../app/fr/legal/", import.meta.url);
const LEGAL_DIR_EN = new URL("../../app/legal/", import.meta.url);
const page = (slug: string) => readFileSync(new URL(`${slug}/page.tsx`, LEGAL_DIR), "utf8");

describe("pages légales", () => {
  it("sont publiques (hors garde d'auth), pas le reste de l'app", () => {
    for (const l of LEGAL_LINKS) assert.equal(isPublicPath(l.href), true, l.href);
    assert.equal(isPublicPath("/legal"), true);
    assert.equal(isPublicPath("/legalese"), false);
    assert.equal(isPublicPath("/api/billing/webhook"), true, "Stripe poste sans session");
    assert.equal(isPublicPath("/api/billing/checkout"), false, "les autres routes billing exigent la session");
    assert.equal(isPublicPath("/inbox"), false);
    // « Connecter Kairo à Claude » se lit avant d'avoir un compte ; le reste de l'aide, non.
    assert.equal(isPublicPath("/aide/claude"), true);
    for (const p of ["/mcp", "/mcp.md", "/llms.txt", "/.well-known/mcp/server-card.json"]) assert.equal(isPublicPath(p), true, p);
    assert.equal(isPublicPath("/mcpx"), false);
    assert.equal(isPublicPath("/.well-known/other"), false);
    assert.equal(isPublicPath("/aide/extension"), false);
    assert.equal(isPublicPath("/aide/claudex"), false);
  });

  it("chaque lien du pied mène à une page qui existe, et chaque page est liée", () => {
    // `support` : la page anglaise de l'annuaire ChatGPT (supportURL, #204), hors du pied français.
    const slugs = readdirSync(LEGAL_DIR, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== "support").map((d) => d.name).sort();
    assert.deepEqual(LEGAL_LINKS.map((l) => l.href.replace("/fr/legal/", "")).sort(), slugs);
    assert.deepEqual(Object.values(LEGAL_PATHS).sort(), LEGAL_LINKS.map((l) => l.href).sort());
    assert.match(LEGAL_UPDATED, /^\d{4}-\d{2}-\d{2}$/);
  });

  it("existent en anglais (/legal/*, par défaut) et en français (/fr/legal/*), mêmes slugs, liées entre elles", () => {
    const dirs = (u: URL) => readdirSync(u, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
    assert.deepEqual(dirs(LEGAL_DIR_EN), dirs(LEGAL_DIR));
    assert.deepEqual(LEGAL_LINKS_EN.map((l) => l.href.replace("/legal/", "")).sort(), LEGAL_LINKS.map((l) => l.href.replace("/fr/legal/", "")).sort());
    for (const [k, fr] of Object.entries(LEGAL_PATHS)) assert.equal(LEGAL_PATHS_EN[k as keyof typeof LEGAL_PATHS_EN], fr.slice(3), k);
    for (const l of [...LEGAL_LINKS, ...LEGAL_LINKS_EN]) assert.equal(isPublicPath(l.href), true, l.href);
    assert.equal(legalCounterpart("/legal/cgv"), "/fr/legal/cgv");
    assert.equal(legalCounterpart("/fr/legal/confidentialite"), "/legal/confidentialite");
    for (const slug of dirs(LEGAL_DIR_EN)) {
      const en = readFileSync(new URL(`${slug}/page.tsx`, LEGAL_DIR_EN), "utf8");
      assert.doesNotMatch(en, /LEGAL_PATHS\./, `${slug} (EN) : liens vers les pages anglaises`);
      assert.doesNotMatch(en, /Strasbourg|67\d{3}/, `${slug} (EN) : jamais l'adresse de l'éditeur`);
    }
  });

  it("identifient l'éditeur : Benabens EI, SIREN, APE, franchise de TVA, SIRET en attente", () => {
    assert.equal(EDITOR.legalName, "Benabens — Benjamin Abensur EI");
    assert.equal(EDITOR.siren.replace(/\s/g, "").length, 9);
    assert.equal(EDITOR.ape, "5829C");
    assert.equal(EDITOR.vat, "TVA non applicable, art. 293 B du CGI");
    assert.equal(EDITOR.siret, "en cours d'attribution");
    for (const slug of ["mentions", "cgv"]) {
      const src = page(slug);
      for (const field of ["EDITOR.legalName", "editorAddress(", "EDITOR.siren", "EDITOR.siret", "EDITOR.vat"]) assert.ok(src.includes(field), `${slug} : ${field}`);
    }
  });

  it("n'affichent pas l'adresse personnelle de l'éditeur : domiciliation en attente (décision de Ben du 05/12)", () => {
    // L'adresse du siège de la micro-entreprise est celle d'un domicile privé : jamais à l'écran ni
    // dans un e-mail. Tant qu'une adresse de domiciliation n'est pas prise, la mention le dit.
    assert.equal(EDITOR.address, null);
    assert.match(editorAddress(), /domiciliation/);
    assert.match(editorAddress("en"), /registered business address/);
    assert.doesNotMatch(editorLine(), /Strasbourg|67\d{3}/);
    // Ni l'adresse ni la ville du siège, même au détour d'une valeur de lib/legal.ts (tribunal, hébergeur…).
    assert.doesNotMatch(JSON.stringify(EDITOR), /Strasbourg|67\d{3}/);
    for (const slug of ["mentions", "cgv", "confidentialite", "cgu", "cookies"]) assert.doesNotMatch(page(slug), /Strasbourg|67\d{3}/);
  });

  it("n'affichent l'adresse et le nom complet que là où la loi les exige (vie privée de l'éditeur)", () => {
    // Mentions légales et CGV seulement ; les autres pages renvoient vers les mentions légales.
    for (const slug of ["cgu", "confidentialite", "extension", "cookies"]) {
      const src = page(slug);
      assert.ok(!src.includes("EDITOR.address"), `${slug} : pas d'adresse`);
      assert.ok(!src.includes("EDITOR.legalName"), `${slug} : pas de nom complet`);
    }
    assert.match(CONTACT_EMAIL, /@kairocareer\.app$/, "adresse de contact publique, pas une boîte personnelle");
  });

  it("listent tous les sous-traitants, la région de la base, et les hébergeurs", () => {
    const names = SUBPROCESSORS.map((s) => s.name).join(" | ");
    for (const n of ["Vercel", "Supabase", "Railway", "Resend", "Anthropic", "Google", "Stripe", "Sentry", "GitHub"]) assert.ok(names.includes(n), n);
    assert.ok(SUBPROCESSORS.some((s) => s.location.includes("eu-west-1")), "région Supabase indiquée");
    assert.deepEqual(HOSTS.map((h) => h.name), ["Vercel Inc.", "Supabase Inc."]);
    assert.ok(page("confidentialite").includes("SUBPROCESSORS.map"));
    assert.equal(new Set(SUBPROCESSORS.map((s) => s.name)).size, SUBPROCESSORS.length, "un nom par ligne (clé de la liste)");
  });

  it("disent la mesure d'audience : sans cookie, anonyme, sur l'app et la landing — jamais « aucune mesure d'audience »", () => {
    const analytics = SUBPROCESSORS.find((s) => s.name.includes("Web Analytics"));
    assert.ok(analytics, "Vercel Web Analytics dans les sous-traitants");
    assert.match(analytics.role, /anonymes et agrégées, sans cookie ni identifiant persistant/);
    assert.equal(LANDING_HOST, "kairocareer.app");
    assert.ok(analytics.role.includes(LANDING_HOST), "la landing renvoie vers cette politique");
    for (const slug of ["cookies", "confidentialite"]) assert.ok(page(slug).includes("{LANDING_HOST}"), slug);
    assert.match(page("confidentialite"), /Mesure d&apos;audience<\/b>[\s\S]*Base : intérêt légitime/);
    assert.match(page("cookies"), /Vercel Web Analytics/);
    assert.match(page("cookies"), /ne dépose aucun cookie/);
    for (const slug of ["cookies", "confidentialite"]) assert.doesNotMatch(page(slug), /aucune mesure d&apos;audience/, slug);
  });

  it("la page de connexion fait accepter les CGU et la confidentialité (pas les CGV), avec l'âge minimal", () => {
    const login = readFileSync(new URL("../../app/login/page.tsx", import.meta.url), "utf8");
    assert.ok(login.includes("LEGAL_PATHS.cgu") && login.includes("LEGAL_PATHS.privacy"));
    assert.ok(!login.includes("/legal/cgv") && !login.includes("LEGAL_PATHS.cgv"), "les CGV se consentent au paiement");
    assert.match(login, /16 ans/);
    assert.match(page("cgu"), /seize ans/);
  });

  it("le médiateur s'écrit à un seul endroit ; en attendant, les pages disent « adhésion en cours »", () => {
    for (const slug of ["cgv", "mentions"]) assert.ok(page(slug).includes("<MediatorLine />"), slug);
    // État du dépôt : adhésion et SIRET en cours. Plus aucun « à compléter » visible d'un visiteur.
    assert.equal(MEDIATOR, null);
    assert.match(MEDIATOR_PENDING, /adhésion en cours/);
    const line = readFileSync(new URL("../../components/legal/mediator.tsx", import.meta.url), "utf8");
    assert.ok(line.includes("MEDIATOR_PENDING") && !line.includes("Todo"));
    assert.equal(EDITOR.siret, "en cours d'attribution");
    assert.match(page("mentions"), /SIREN : \{EDITOR\.siren\}.*SIRET : \{EDITOR\.siret\}/);
    // La liste de ce qui reste à publier existe toujours, pour mémoire (elle ne ferme plus la vente).
    const mediator = { name: "Médiateur X", address: "1 rue Y, 75000 Paris", url: "https://mediateur.example" };
    assert.equal(sellingBlockers().length, 2);
    assert.deepEqual(sellingBlockers({ siret: "130 707 144 00012" }, mediator), []);
    assert.equal(sellingBlockers({ siret: "130 707 144" }, mediator).length, 1, "un SIREN n'est pas un SIRET");
    assert.equal(sellingBlockers({ siret: "13070714400012" }, { ...mediator, url: "mediateur.example" }).length, 1);
  });

  it("l'offre décrite dans les CGV et dans Réglages est celle qui est livrée : pas de quota d'échéances", () => {
    const settings = readFileSync(new URL("../../components/settings/subscription-section.tsx", import.meta.url), "utf8");
    // Les échéances sont un fait de l'annonce, lu une fois pour tous : aucun compte n'en « consomme ».
    for (const text of [page("cgv"), settings]) assert.doesNotMatch(text, /deadline_extractions_per_day|échéances/);
    assert.match(page("cgv"), /TVA|EDITOR\.vat/);
    assert.equal(EDITOR.vat, "TVA non applicable, art. 293 B du CGI");
  });

  it("couvrent les points exigés : rétractation, Candidater, tiers du Réseau, nLPD, cookies essentiels", () => {
    assert.match(page("cgv"), /L\. 221-28/);
    assert.match(page("cgv"), /PRICES\.monthlyEur/);
    // Pas d'essai gratuit (décision de Ben, 09/10) : ni dans les CGV, ni dans Réglages, ni au paiement.
    const settings = readFileSync(new URL("../../components/settings/subscription-section.tsx", import.meta.url), "utf8");
    for (const text of [page("cgv"), page("cgu"), settings]) assert.doesNotMatch(text, /trialDays|essai gratuit|Essayer Pro|jours d'essai/i);
    assert.match(page("cgv"), /payant dès la souscription/);
    // Plus de plan gratuit (décision de Ben, 19/10) : ni « Free » ni « gratuit » pour Kairo, l'accès est aux abonnés.
    const paywall = readFileSync(new URL("../../app/abonnement/page.tsx", import.meta.url), "utf8");
    for (const text of [page("cgv"), page("cgu"), settings, paywall]) {
      assert.doesNotMatch(text.replace(/saisir gratuitement/g, ""), /\bFree\b|gratuit|LIMITS\.free/);
    }
    assert.match(page("cgv"), /réservé aux abonnés/);
    // Conditions de renouvellement à côté du bouton d'abonnement (checklist Stripe).
    assert.match(paywall, /se renouvelle automatiquement/);
    // La rétractation, elle, ne bouge pas.
    assert.match(page("cgv"), /renoncer à votre droit de rétractation/);
    assert.match(page("cgu"), /Vous validez chaque envoi/);
    assert.match(page("cgu"), /seul responsable/);
    assert.match(page("confidentialite"), /nLPD/);
    assert.match(page("confidentialite"), /Droits des personnes enregistrées/);
    assert.match(page("cookies"), /strictement nécessaires/);
  });

  it("l'extension Chrome a sa page : ce qu'elle lit, à qui elle transmet, ce qu'elle ne fait jamais (fiche du Chrome Web Store)", () => {
    const ext = page("extension");
    assert.match(ext, /ne lit ni votre historique de navigation/);
    assert.match(ext, /Aucune donnée n&apos;est vendue/);
    assert.match(ext, /Limited Use/);
    // Les quatre classes de réponses qui ne passaient jamais par un modèle (ancien scraper/apply/fill.py).
    assert.match(ext, /droit au travail, l&apos;identité, les questions démographiques facultatives, vos résultats\s+scolaires et vos consentements ne sont jamais envoyées à une IA/);
    assert.match(ext, /le bouton final reste le vôtre/);
    assert.match(ext, /Contourner une protection anti-robot/);
    // Chaque autorisation du manifeste publié (activeTab, scripting, sidePanel, storage) y est justifiée.
    for (const said of ["Panneau latéral", "Stockage", "Onglet actif et script"]) assert.ok(ext.includes(said), said);
    assert.match(page("confidentialite"), /LEGAL_PATHS\.extension/);
  });

  it("le texte de la case du paiement pointe vers les CGV et les CGU du site courant", () => {
    const t = checkoutConsentText("https://kairocareer.app");
    assert.ok(t.includes("(https://kairocareer.app/fr/legal/cgv)") && t.includes("(https://kairocareer.app/fr/legal/cgu)"));
  });
});
