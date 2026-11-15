/**
 * Le faux scanner, de bout en bout, dans un vrai Chromium, contre un faux Kairo local qui joue les
 * deux versions de `/auth/confirm` : celle du 29/10 (le GET consomme le jeton) et celle attendue
 * du chantier lien-scanner (le GET montre une page « Se connecter », seul le POST consomme). La
 * sentinelle doit voir rouge sur la première, vert sur la seconde ; et le code de l'e-mail, tapé
 * dans /login, doit connecter. Ignoré si Chromium n'est pas installé (`npx playwright install chromium`).
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { type Browser, chromium } from "playwright";
import { newContext } from "./browser.js";
import { loadConfig } from "./config.js";
import { RunContext } from "./context.js";
import { loginByCode, loginByEmail, requestLoginEmail } from "./login.js";
import { ResendInbox } from "./mail.js";
import { emptyState } from "./state.js";

const ADDRESS = "libre@sentinelle.resend.app";
type Mode = "29-10" | "lien-scanner";

interface Fake {
  mode: Mode;
  tokens: Map<string, { used: boolean; code: string }>;
  mails: Array<{ id: string; to: string[]; from: string; created_at: string; subject: string; html: string; text: null }>;
}

function body(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (c) => {
      data += c;
    });
    req.on("end", () => resolve(data));
  });
}

function page(res: ServerResponse, html: string, status = 200): void {
  res.writeHead(status, { "content-type": "text/html; charset=utf-8" });
  res.end(`<!doctype html><html lang="fr"><body><main>${html}</main></body></html>`);
}

function redirect(res: ServerResponse, to: string, cookie?: string): void {
  res.writeHead(303, { location: to, ...(cookie ? { "set-cookie": `${cookie}; Path=/; SameSite=Lax` } : {}) });
  res.end();
}

function startFake(fake: Fake): Promise<Server> {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const origin = `http://${req.headers.host}`;
    const signed = (req.headers.cookie ?? "").includes("sb-fake-auth-token=");
    if (url.pathname === "/login" && req.method === "GET") {
      const error = url.searchParams.get("error");
      return page(
        res,
        `${error ? `<p class="login-msg error" role="alert">Lien invalide (${error})</p>` : ""}
        ${
          fake.mode === "29-10"
            ? '<form method="post" action="/login"><input type="email" name="email" required><button>Recevoir le lien de connexion</button></form>'
            : // Comme /login depuis le 02/11 : un seul formulaire, le code s'ouvre par « J'ai déjà un code ».
              `<form method="post" action="/login"><input type="email" name="email" required>
               <div id="c" hidden><input name="code" autocomplete="one-time-code" inputmode="numeric"><button formaction="/login/code">Se connecter avec le code</button></div>
               <button>Recevoir un lien et un code</button>
               <button type="button" onclick="document.getElementById('c').hidden=false">J'ai déjà un code</button></form>`
        }`,
      );
    }
    if (url.pathname === "/login" && req.method === "POST") {
      const email = new URLSearchParams(await body(req)).get("email") ?? "";
      const token = randomBytes(12).toString("hex");
      const code = String(100000 + Math.floor(Math.random() * 899999));
      fake.tokens.set(token, { used: false, code });
      const codeLine = fake.mode === "lien-scanner" ? `<p>Ou entre ce code : <b>${code}</b></p>` : "";
      fake.mails.push({
        id: randomBytes(8).toString("hex"),
        to: [email],
        from: "Kairo <connexion@kairocareer.app>",
        created_at: new Date().toISOString(),
        subject: "Ton lien de connexion à Kairo",
        html: `<p><a href="${origin}/auth/confirm?token_hash=${token}&amp;type=email">Ouvrir Kairo</a></p>${codeLine}`,
        text: null,
      });
      const said =
        fake.mode === "29-10"
          ? "Lien envoyé. Ouvre ta boîte mail : il expire vite."
          : "C'est envoyé. Ouvre l'e-mail et clique sur le lien, ou entre ici le code qu'il contient.";
      return page(res, `<form><p class="login-msg ok" role="status">${said}</p></form>`);
    }
    if (url.pathname === "/login/code" && req.method === "POST") {
      const code = new URLSearchParams(await body(req)).get("code");
      const hit = [...fake.tokens.values()].find((t) => t.code === code && !t.used);
      if (!hit) return redirect(res, "/login?error=code");
      hit.used = true;
      return redirect(res, "/", "sb-fake-auth-token=ok");
    }
    if (url.pathname === "/auth/confirm") {
      const consume = (token: string | null) => {
        const t = token ? fake.tokens.get(token) : undefined;
        if (!t || t.used) return redirect(res, "/login?error=invalid");
        t.used = true;
        return redirect(res, "/", "sb-fake-auth-token=ok");
      };
      if (fake.mode === "29-10" && (req.method === "GET" || req.method === "HEAD")) return consume(url.searchParams.get("token_hash"));
      if (req.method === "POST") return consume(new URLSearchParams(await body(req)).get("token_hash"));
      return page(
        res,
        `<h1>Se connecter à Kairo</h1><form method="post" action="/auth/confirm"><input type="hidden" name="token_hash" value="${url.searchParams.get("token_hash") ?? ""}"><button>Se connecter</button></form>`,
      );
    }
    if (url.pathname === "/") return signed ? redirect(res, "/abonnement") : redirect(res, "/login");
    if (url.pathname === "/abonnement") return signed ? page(res, "<h1>Abonnement</h1>") : redirect(res, "/login");
    if (url.pathname === "/resend/emails/receiving") {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ object: "list", data: fake.mails.map(({ html: _h, text: _t, ...m }) => m) }));
    }
    if (url.pathname.startsWith("/resend/emails/receiving/")) {
      const mail = fake.mails.find((m) => m.id === url.pathname.split("/").pop());
      res.writeHead(mail ? 200 : 404, { "content-type": "application/json" });
      return res.end(JSON.stringify(mail ?? {}));
    }
    res.writeHead(404);
    res.end();
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

const installed = (() => {
  try {
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
})();

describe("faux scanner devant le lien de connexion", {
  skip: installed ? false : "Chromium absent (npx playwright install chromium)",
}, () => {
  let browser: Browser;
  let server: Server;
  const fake: Fake = { mode: "29-10", tokens: new Map(), mails: [] };
  let run: RunContext;

  before(async () => {
    browser = await chromium.launch({ headless: true });
    server = await startFake(fake);
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const cfg = loadConfig({
      KAIRO_APP_URL: origin,
      KAIRO_LANDING_URL: origin,
      SENTINELLE_LIBRE_EMAIL: ADDRESS,
      SENTINELLE_DELIVERY_MAX_MS: "10000",
    });
    run = new RunContext(cfg, browser, emptyState(), new ResendInbox("re_test", fetch, `${origin}/resend`), new Date());
  });
  after(async () => {
    await browser?.close();
    server?.close();
  });

  it("lien du 29/10 (GET consommé) : la sentinelle voit rouge et nomme le bug", async () => {
    fake.mode = "29-10";
    const ctx = await newContext(browser);
    const outcome = await loginByEmail(run, ctx, "libre", { scanner: true });
    assert.equal(outcome.loggedIn, false);
    assert.match(outcome.detail, /faux scanner/);
    assert.match(outcome.detail, /bug du 29\/10/);
    assert.match(outcome.detail, /\/login\?error=invalid/);
    await ctx.close();
  });

  it("même lien sans scanner : la personne entre (le défaut ne se voit qu'avec le scanner)", async () => {
    fake.mode = "29-10";
    const ctx = await newContext(browser);
    const outcome = await loginByEmail(run, ctx, "libre", { scanner: false });
    assert.equal(outcome.loggedIn, true, outcome.detail);
    assert.match(outcome.detail, /\/abonnement/);
    await ctx.close();
  });

  it("lien corrigé (page « Se connecter », POST) : vert malgré le scanner", async () => {
    fake.mode = "lien-scanner";
    const ctx = await newContext(browser);
    const outcome = await loginByEmail(run, ctx, "libre", { scanner: true });
    assert.equal(outcome.loggedIn, true, outcome.detail);
    assert.match(outcome.detail, /après le passage d'un faux scanner via la page « Se connecter »/);
    assert.ok(outcome.parsed?.code);
    await ctx.close();
  });

  it("le code de l'e-mail, tapé dans /login, connecte", async () => {
    fake.mode = "lien-scanner";
    const ctx = await newContext(browser);
    const p = await ctx.newPage();
    const req = await requestLoginEmail(run, p, "libre");
    assert.ok(req.parsed.code);
    const outcome = await loginByCode(run, ctx, p, ADDRESS, req.parsed.code as string);
    assert.equal(outcome.loggedIn, true, outcome.detail);
    assert.equal(outcome.how, "écran");
    await ctx.close();
  });

  it("chaque e-mail demandé compte dans le plafond", () => {
    assert.ok(run.loginEmails >= 4);
  });

  it("état non durable : une session perdue ne se refait pas par e-mail (le plafond ne compterait rien)", async () => {
    const amnesic = new RunContext(run.cfg, browser, emptyState(), run.inbox, new Date(), false);
    const before = fake.mails.length;
    await assert.rejects(amnesic.session("libre"), (err: Error & { status?: string }) => {
      assert.equal(err.status, "skip");
      assert.match(err.message, /état non durable/);
      return true;
    });
    assert.equal(fake.mails.length, before, "aucun e-mail demandé");
    assert.equal(amnesic.loginEmails, 0);
    await amnesic.close();
  });
});
