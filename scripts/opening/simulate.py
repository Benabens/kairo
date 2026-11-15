"""Scénario de la SIMULATION D'OUVERTURE (lancé par scripts/opening/run.sh, base locale).

Un compte tiers, Alice, traverse tout ce qu'un vrai inscrit traversera : la page de connexion,
le lien reçu par courriel, /bienvenue, son profil, sa première notation par le VRAI worker
`sdk` (devant un modèle factice), les plafonds d'IA, puis une tentative méthodique de lire ou
d'écrire les données de Ben. Chaque constat est une ligne du rapport ; un seul ✗ = sortie 1.

Deux instances de la même compilation de l'app : « fermée » (KAIRO_SIGNUP_OPEN absent, la
prod d'aujourd'hui) et « ouverte » (KAIRO_SIGNUP_OPEN=1). Le verrou de la base
(`kairo_config.signup_open`) est basculé ici, sur la base locale seulement.
"""
# ruff: noqa: E501 — un constat par ligne, lisible d'un trait

from __future__ import annotations

import base64
import hashlib
import json
import os
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import unquote

import psycopg
from playwright.sync_api import BrowserContext, Page, sync_playwright

SIM = os.environ["KAIRO_SIM_URL"]
CLOSED = os.environ["KAIRO_SIM_APP_CLOSED"]
OPEN = os.environ["KAIRO_SIM_APP_OPEN"]
OUT = Path(os.environ["KAIRO_SIM_OUT"])
DB_URL = os.environ["KAIRO_TEST_REST_DB_URL"]
ANON_KEY = os.environ["ANON_KEY"]
SERVICE_KEY = os.environ["SERVICE_KEY"]
SCRAPER = Path(__file__).resolve().parents[2] / "scraper"

OWNER_ID = "18142fb3-2c50-439b-b672-07f75ea2f332"
OWNER_EMAIL = os.environ["KAIRO_OWNER_EMAIL"]
ALICE = "alice.martin@example.com"
BOB = "bob.durand@example.com"
MARK = "BEN-PRIVE"  # porté par chaque donnée de Ben (seed.sql)
SHOTS = OUT / "captures"

results: list[dict] = []
section = ""


def step(title: str) -> None:
    global section
    section = title
    print(f"\n── {title}", flush=True)


def check(name: str, ok: bool, detail: str = "") -> bool:
    results.append({"section": section, "name": name, "ok": bool(ok), "detail": detail})
    print(f"  {'✓' if ok else '✗'} {name}{' — ' + detail if detail else ''}", flush=True)
    return bool(ok)


db = psycopg.connect(DB_URL, autocommit=True)


def sql(query: str, params: tuple = ()) -> list[tuple]:
    with db.cursor() as cur:
        cur.execute(query, params)
        return cur.fetchall() if cur.description else []


def one(query: str, params: tuple = ()):
    rows = sql(query, params)
    return rows[0][0] if rows else None


def get_json(url: str):
    with urllib.request.urlopen(url, timeout=10) as res:
        return json.loads(res.read())


def rest(method: str, path: str, token: str | None, body=None, schema: str | None = None, prefer: str = ""):
    """Un appel PostgREST brut, comme le ferait un compte avec son jeton et un client à lui."""
    headers = {"apikey": ANON_KEY, "content-type": "application/json"}
    if token:
        headers["authorization"] = f"Bearer {token}"
    if schema:
        headers["accept-profile" if method == "GET" else "content-profile"] = schema
    if prefer:
        headers["prefer"] = prefer
    req = urllib.request.Request(
        f"{SIM}/rest/v1{path}",
        method=method,
        headers=headers,
        data=json.dumps(body).encode() if body is not None else None,
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as res:
            return res.status, res.read().decode()
    except urllib.error.HTTPError as err:
        return err.code, err.read().decode()


def worker(**env: str) -> str:
    """Une passe du VRAI worker de la file (backend sdk) ; le modèle est le faux fournisseur."""
    clean = {k: v for k, v in os.environ.items() if not k.startswith(("ANTHROPIC_", "KAIRO_LLM", "KAIRO_SPEND"))}
    res = subprocess.run(
        [sys.executable, "llm_worker.py", "--backend", "sdk", "--once"],
        cwd=SCRAPER,
        env={
            **clean,
            "SUPABASE_URL": SIM,
            "SUPABASE_SERVICE_ROLE_KEY": SERVICE_KEY,
            "ANTHROPIC_API_KEY": "sim-pas-une-cle",
            "ANTHROPIC_BASE_URL": f"{SIM}/anthropic",
            "ALLOWED_EMAIL": OWNER_EMAIL,
            **env,
        },
        capture_output=True,
        text=True,
        timeout=600,
    )
    out = (res.stdout + res.stderr).strip()
    (Path(os.environ["KAIRO_SIM_LOGS"]) / f"worker-{len(list(Path(os.environ['KAIRO_SIM_LOGS']).glob('worker-*')))}.log").write_text(out)
    return out


def ben_fingerprint() -> str:
    """Empreinte de tout ce qui appartient à Ben : doit être identique avant et après Alice."""
    parts = []
    for table, col in (
        ("public.profile", "user_id"),
        ("public.opportunity_user", "user_id"),
        ("public.application", "user_id"),
        ("public.activity", "user_id"),
        ("public.apply_profile", "user_id"),
        ("public.apply_profile_secret", "user_id"),
        ("public.subscription", "user_id"),
        ("public.llm_usage", "user_id"),
        ("reseau.person", "owner_id"),
        ("reseau.organization", "owner_id"),
    ):
        # Colonnes d'horodatage automatique exclues ; tout le reste compte.
        row = one(
            f"select md5(coalesce(string_agg(md5((to_jsonb(t) - 'updated_at' - 'search_tsv')::text), '' "
            f"order by md5((to_jsonb(t) - 'updated_at' - 'search_tsv')::text)), '')) from {table} t where {col} = %s",
            (OWNER_ID,),
        )
        parts.append(f"{table}:{row}")
    parts.append("catalogue:" + str(one(
        "select md5(coalesce(string_agg(md5((to_jsonb(o) - 'requirements_checked_at')::text), '' order by id), '')) "
        "from public.opportunity o where added_by is null or added_by = %s",
        (OWNER_ID,),
    )))
    return hashlib.md5("|".join(parts).encode()).hexdigest()


def shot(page: Page, name: str) -> None:
    SHOTS.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=str(SHOTS / f"{name}.png"), full_page=True)


def ask_link(page: Page, app: str, email: str) -> str:
    """Remplit la page de connexion ; retourne le message affiché (erreur ou confirmation)."""
    page.goto(f"{app}/login", wait_until="networkidle")
    page.get_by_label("Adresse email").fill(email)
    page.get_by_role("button", name="Recevoir le lien de connexion").click()
    page.wait_for_selector(".login-msg", timeout=20000)
    return page.locator(".login-form .login-msg").inner_text()


def last_link(email: str) -> str | None:
    mails = [m for m in get_json(f"{SIM}/__mailbox") if m["to"] == email]
    return mails[-1]["link"] if mails else None


def session_token(ctx: BrowserContext) -> str | None:
    """Le jeton d'accès du compte, lu dans son cookie de session (ce qu'un inscrit peut extraire)."""
    jar = {c["name"]: unquote(c["value"]) for c in ctx.cookies() if c["name"].startswith("sb-")}
    base = next((n.split(".")[0] for n in jar if n.split(".")[0].endswith("-auth-token")), None)
    if not base:
        return None
    # @supabase/ssr découpe une session trop longue en morceaux numérotés (.0, .1, …).
    raw = jar.get(base) or "".join(jar[f"{base}.{i}"] for i in range(20) if f"{base}.{i}" in jar)
    if raw.startswith("base64-"):
        raw = base64.urlsafe_b64decode(raw[7:] + "=" * (-len(raw[7:]) % 4)).decode()
    return json.loads(raw).get("access_token")


def leaks(text: str) -> list[str]:
    return [w for w in (MARK, OWNER_EMAIL, OWNER_ID, "cus_BENPRIVE") if w in text]


def main() -> int:
    before = ben_fingerprint()
    users = lambda: one("select count(*) from auth.users")  # noqa: E731
    with sync_playwright() as p:
        browser = p.chromium.launch()
        # CSP contournée : celle de l'app n'autorise que *.supabase.co, pas le faux Supabase local.
        new = lambda **kw: browser.new_context(viewport={"width": 1440, "height": 900}, bypass_csp=True, **kw)  # noqa: E731

        # ───────────────────────────────────────────────────────────────────────────
        step("1. Aujourd'hui : inscriptions fermées (app ET base)")
        check("la base est fermée (kairo_config.signup_open = false)", one("select signup_open from public.kairo_config") is False)
        ctx = new()
        page = ctx.new_page()
        page.goto(f"{CLOSED}/", wait_until="networkidle")
        check("un visiteur est renvoyé à la connexion", "/login" in page.url, page.url.replace(CLOSED, ""))
        check("la page ne propose pas d'inscription", page.get_by_role("heading", name="Connexion").count() == 1)
        shot(page, "01-connexion-fermee")
        robots = page.request.get(f"{CLOSED}/robots.txt")
        check("robots.txt lisible sans session : rien d'indexable hors connexion et pages légales", robots.status == 200 and "Disallow: /" in robots.text() and "Allow: /legal/" in robots.text(), f"HTTP {robots.status}")
        msg = ask_link(page, CLOSED, ALICE)
        check("app fermée : l'adresse d'un tiers est refusée avant tout envoi", "pas encore ouvertes" in msg, msg)
        check("aucun courriel parti, aucun compte créé", last_link(ALICE) is None and users() == 1)
        ctx.close()

        ctx = new()
        page = ctx.new_page()
        msg = ask_link(page, OPEN, ALICE)
        check(
            "app ouverte mais base fermée : la base refuse la création du compte, message lisible",
            "n'a pas pu être envoyé" in msg and "{" not in msg and last_link(ALICE) is None and users() == 1,
            msg,
        )
        shot(page, "02-base-fermee-refus")
        ctx.close()

        ben = new()
        bpage = ben.new_page()
        msg = ask_link(bpage, CLOSED, OWNER_EMAIL)
        link = last_link(OWNER_EMAIL)
        check("Ben reçoit toujours son lien", "Lien envoyé" in msg and link is not None, msg)
        bpage.goto(link, wait_until="networkidle")
        bpage.goto(f"{CLOSED}/inbox", wait_until="networkidle")
        check("Ben entre et retrouve ses offres notées", "/inbox" in bpage.url and MARK in bpage.inner_text("body"), bpage.url.replace(CLOSED, ""))
        shot(bpage, "03-ben-inbox")

        # ───────────────────────────────────────────────────────────────────────────
        step("2. Ouverture (locale) : la base d'abord, puis l'app")
        sql("update public.kairo_config set signup_open = true")
        alice = new()
        page = alice.new_page()
        console: list[str] = []
        page.on("pageerror", lambda e: console.append(str(e)))
        page.goto(f"{OPEN}/login", wait_until="networkidle")
        body = page.inner_text("body")
        check("la page annonce la création du compte à la première connexion", "Entrer dans Kairo" in body and "créé à ta première connexion" in body)
        check("le consentement renvoie aux CGU et à la confidentialité", page.locator('.login-hint a[href="/legal/cgu"]').count() == 1 and page.locator('.login-hint a[href="/legal/confidentialite"]').count() == 1)
        shot(page, "04-connexion-ouverte")
        msg = ask_link(page, OPEN, ALICE)
        link = last_link(ALICE)
        check("Alice demande un lien : même réponse que pour un compte existant", "Lien envoyé" in msg and link is not None, msg)
        check("son compte existe (créé par le verrou ouvert)", users() == 2)
        alice_id = str(one("select id from auth.users where email = %s", (ALICE,)))
        page.goto(link, wait_until="networkidle")
        check("le lien l'amène à l'accueil /bienvenue", page.url.endswith("/bienvenue"), page.url.replace(OPEN, ""))
        shot(page, "05-bienvenue")
        for path in ("/inbox", "/pipeline", "/reglages", "/reseau"):
            page.goto(f"{OPEN}{path}", wait_until="networkidle")
            if not page.url.endswith("/bienvenue"):
                check(f"tant que le profil manque, {path} ramène à /bienvenue", False, page.url.replace(OPEN, ""))
                break
        else:
            check("tant que le profil manque, toute page ramène à /bienvenue", True)
        probe = new()
        ppage = probe.new_page()
        ppage.goto(link, wait_until="networkidle")
        check("le lien ne sert qu'une fois", "error=invalid" in ppage.url, ppage.url.replace(OPEN, ""))
        probe.close()

        # ───────────────────────────────────────────────────────────────────────────
        step("3. Profil")
        page.goto(f"{OPEN}/bienvenue", wait_until="networkidle")
        page.get_by_role("button", name="Voir mes offres").click()
        page.wait_for_selector(".welcome-err")
        check("envoi vide : erreurs affichées, rien d'enregistré", one("select count(*) from public.profile where user_id = %s and onboarded_at is not null", (alice_id,)) == 0)
        page.get_by_label("Ce que tu cherches").fill("Étudiante en master d'informatique, je cherche un stage de 6 mois en machine learning à partir de février 2027.")
        kw = page.get_by_label("Mots-clés")
        for word in ("python", "machine learning", "data"):
            kw.fill(word)
            kw.press("Enter")
        loc = page.get_by_label("Lieux")
        for word in ("Paris", "Zurich"):
            loc.fill(word)
            loc.press("Enter")
        page.get_by_label("Niveau d'études").select_option("msc")
        page.get_by_label("Début au plus tôt").fill("2027-02")
        page.get_by_label("Durée maximale").fill("6")
        shot(page, "06-bienvenue-rempli")
        page.get_by_role("button", name="Voir mes offres").click()
        page.wait_for_url(f"{OPEN}/", timeout=30000)
        page.wait_for_load_state("networkidle")
        prof = sql("select headline, keywords, locations, study_level, onboarded_at is not null from public.profile where user_id = %s", (alice_id,))
        check("profil enregistré pour Alice", bool(prof) and prof[0][4] and prof[0][1] == ["python", "machine learning", "data"], str(prof[0][1:4]) if prof else "absent")
        job = sql("select kind, backend, status from public.llm_job where user_id = %s", (alice_id,))
        check("sa première notation est enfilée (rescore, backend sdk)", job == [("rescore", "sdk", "queued")], str(job))
        page.goto(f"{OPEN}/inbox", wait_until="networkidle")
        text = page.inner_text("body")
        check("Inbox : « Notation en cours », pas un faux « Inbox zéro »", "Notation en cours" in text, "")
        check("aucune donnée de Ben à l'écran avant la notation", not leaks(text), str(leaks(text)))
        shot(page, "07-inbox-notation-en-cours")

        # ───────────────────────────────────────────────────────────────────────────
        step("4. Premier scan et plafonds d'IA (vrai worker sdk, modèle factice)")
        calls = lambda: get_json(f"{SIM}/__llm")  # noqa: E731
        out = worker(KAIRO_SPEND_CAP_USD="0")
        st = sql("select status, last_error from public.llm_job where user_id = %s", (alice_id,))[0]
        check("plafond global à 0 $ : le job attend, aucun appel au modèle", st[0] == "waiting" and "plafond global" in (st[1] or "") and len(calls()) == 0, f"{st[0]} · {st[1]}")
        sql("update public.llm_job set run_after = now() where user_id = %s", (alice_id,))  # le temps passe

        out = worker()
        st = sql("select status, last_error from public.llm_job where user_id = %s order by created_at", (alice_id,))[0]
        scored = one("select count(*) from public.opportunity_user where user_id = %s and score is not null and score_reason like 'Note de simulation%%'", (alice_id,))
        direct = [c for c in calls() if c["via"] == "direct"]
        check("plafond normal : la première notation aboutit", st[0] == "done", f"{st[0]} · {st[1] or ''} · {out.splitlines()[-1] if out else ''}")
        check("au plus 40 offres lues par l'IA (première notation d'un compte gratuit)", 0 < scored <= 40 and sum(c["offers"] for c in direct) <= 40, f"{scored} offres notées, {len(direct)} appels directs")
        usage = sql("select kind, backend, items, calls, cost_usd from public.llm_usage where user_id = %s", (alice_id,))
        cost = sum(float(u[4]) for u in usage)
        check("l'usage est journalisé au nom d'Alice, coût sous le plafond du plan gratuit (0,50 $)", bool(usage) and usage[0][0] == "onboarding" and usage[0][1] == "sdk" and 0 < cost <= 0.5, f"{usage[0][2]} offres, {usage[0][3]} appels, {cost:.4f} $" if usage else "aucun usage")
        closed_read = one(
            "select count(*) from public.opportunity_user ou join public.opportunity o on o.id = ou.opportunity_id "
            "where ou.user_id = %s and (o.owner_only or o.added_by is not null)", (alice_id,))
        check("aucune offre réservée à Ben ni ajout privé dans la lecture d'Alice", closed_read == 0, f"{closed_read} ligne(s)")
        prompts = "\n".join(c["system"] for c in calls())
        check("le prompt envoyé au modèle porte le profil d'Alice, rien de Ben", "machine learning" in prompts and not leaks(prompts) and "EPFL" not in prompts, str(leaks(prompts)))
        page.goto(f"{OPEN}/inbox", wait_until="networkidle")
        text = page.inner_text("body")
        check("Inbox d'Alice : ses offres notées, rien de Ben", "Note de simulation" in text or "Intern" in text, "")
        check("aucune donnée de Ben à l'écran après la notation", not leaks(text), str(leaks(text)))
        shot(page, "08-inbox-notee")

        token = session_token(alice)
        check("jeton de session d'Alice lu dans son cookie (pour les essais directs)", bool(token))
        code, _ = rest("POST", "/rpc/llm_job_enqueue", token, {"p_kind": "rescore"})
        out = worker()
        batch = [c for c in calls() if c["via"] == "lot"]
        today = one("select coalesce(sum(items), 0) from public.llm_usage where user_id = %s and kind in ('score', 'rescore')", (alice_id,))
        check("renotation suivante : par lot, limitée au quota du jour (10 offres)", code == 200 and 0 < today <= 10 and sum(c["offers"] for c in batch) <= 10, f"{today} offres, {len(batch)} requête(s) de lot")
        n_calls = len(calls())
        rest("POST", "/rpc/llm_job_enqueue", token, {"p_kind": "rescore"})
        out = worker()
        st = sql("select status, last_error, run_after > now() + interval '1 hour' from public.llm_job where user_id = %s order by created_at desc limit 1", (alice_id,))[0]
        check("quota du jour épuisé : le job attend demain, aucun appel au modèle", st[0] == "waiting" and "quota" in (st[1] or "") and st[2] and len(calls()) == n_calls, f"{st[0]} · {st[1]}")
        opened = one("select count(*) from public.llm_job where user_id = %s and status in ('queued', 'waiting', 'running')", (alice_id,))
        for _ in range(5):
            rest("POST", "/rpc/llm_job_enqueue", token, {"p_kind": "rescore"})
        check("redemander en boucle ne crée pas de job de plus", one("select count(*) from public.llm_job where user_id = %s and status in ('queued', 'waiting', 'running')", (alice_id,)) == opened == 1)

        step("4 bis. Tentatives d'un compte pour dépasser ses droits")
        for kind in ("score", "deadlines", "requirements", "apply_plan"):
            code, body_ = rest("POST", "/rpc/llm_job_enqueue", token, {"p_kind": kind})
            if code == 200:
                check(f"job réservé au propriétaire refusé ({kind})", False, body_[:120])
                break
        else:
            check("jobs réservés au propriétaire refusés (score, deadlines, requirements, apply_plan)", True)
        attempts = {
            "s'inscrire Pro en base": ("POST", "/subscription", {"user_id": alice_id, "plan": "pro", "status": "active"}),
            "passer Pro par mise à jour": ("PATCH", f"/subscription?user_id=eq.{alice_id}", {"plan": "pro", "limits": {"llm_scores_per_day": 99999}}),
            "écrire un job à la main (backend claude-cli)": ("POST", "/llm_job", {"user_id": alice_id, "kind": "rescore", "backend": "claude-cli"}),
            "effacer son usage": ("DELETE", f"/llm_usage?user_id=eq.{alice_id}", None),
            "s'écrire un usage négatif": ("POST", "/llm_usage", {"user_id": alice_id, "backend": "sdk", "model": "x", "cost_usd": -5, "kind": "score"}),
            "s'écrire une note": ("POST", "/opportunity_user", {"user_id": alice_id, "opportunity_id": str(one("select id from public.opportunity where owner_only limit 1")), "score": 100}),
            "rouvrir les inscriptions / lire la config": ("PATCH", "/kairo_config?id=eq.true", {"signup_open": True}),
            "relever sa limite de débit": ("PATCH", "/rate_limit_rule?scope=eq.llm_enqueue", {"max_hits": 100000}),
            "vider ses compteurs de débit": ("DELETE", f"/rate_limit_counter?user_id=eq.{alice_id}", None),
        }
        state = lambda: (  # noqa: E731
            sql("select plan, status, limits from public.subscription where user_id = %s", (alice_id,)),
            one("select count(*) from public.llm_job where user_id = %s", (alice_id,)),
            one("select count(*), coalesce(sum(cost_usd), 0) from public.llm_usage where user_id = %s", (alice_id,)),
            one("select count(*) from public.opportunity_user ou join public.opportunity o on o.id = ou.opportunity_id where ou.user_id = %s and o.owner_only", (alice_id,)),
            one("select signup_open from public.kairo_config"),
            one("select max_hits from public.rate_limit_rule where scope = 'llm_enqueue'"),
            one("select count(*) from public.opportunity where added_by is null"),
        )
        ref = state()
        for label, (method, path, body_) in attempts.items():
            code, resp = rest(method, path, token, body_, prefer="return=representation")
            changed = state() != ref
            check(f"sans effet : {label}", not changed and (code >= 400 or resp.strip() in ("[]", "")), f"HTTP {code}")
        for label, (method, path, body_) in {
            "gonfler son profil pour gonfler le prompt (recherche de 50 000 caractères)": ("PATCH", f"/profile?user_id=eq.{alice_id}", {"headline": "x" * 50_000}),
            "500 mots-clés": ("PATCH", f"/profile?user_id=eq.{alice_id}", {"keywords": [f"mot{i}" for i in range(500)]}),
            "une offre privée au titre de 50 000 caractères": ("POST", "/opportunity", {"title": "t" * 50_000, "dedupe_hash": "gros"}),
        }.items():
            code, resp = rest(method, path, token, body_, prefer="return=representation")
            unchanged = one("select char_length(headline) <= 600 and cardinality(keywords) <= 40 from public.profile where user_id = %s", (alice_id,))
            check(f"refusé par la base : {label}", code >= 400 and unchanged and state() == ref, f"HTTP {code}")
        # Ajouter une offre est permis (« Ajouter » du kanban) : elle naît PRIVÉE, quoi qu'envoie le compte.
        code, resp = rest("POST", "/opportunity", token, {"title": "Fausse offre publique", "dedupe_hash": "sim-open-1", "source": "ats:greenhouse", "owner_only": False, "added_by": None}, prefer="return=representation")
        mine = json.loads(resp)[0] if code == 201 else {}
        check(
            "une offre poussée « dans le catalogue » naît privée : visible d'elle seule, empreinte à part",
            code == 201 and mine.get("added_by") == alice_id and str(mine.get("dedupe_hash", "")).startswith(f"manual:{alice_id}:") and state() == ref,
            f"HTTP {code} · added_by = {'elle' if mine.get('added_by') == alice_id else mine.get('added_by')}",
        )

        # ───────────────────────────────────────────────────────────────────────────
        step("5. Isolation : Alice cherche les données de Ben")
        spec = json.loads(rest("GET", "/", SERVICE_KEY)[1])
        tables = sorted(k.strip("/") for k in spec.get("paths", {}) if k != "/" and not k.startswith("/rpc/"))
        rspec = json.loads(rest("GET", "/", SERVICE_KEY, schema="reseau")[1])
        rtables = sorted(k.strip("/") for k in rspec.get("paths", {}) if k != "/" and not k.startswith("/rpc/"))
        found: list[str] = []
        readable = 0
        for schema, names in ((None, tables), ("reseau", rtables)):
            for name in names:
                code, resp = rest("GET", f"/{name}?select=*&limit=1000", token, schema=schema)
                if code == 200 and resp.strip() != "[]":
                    readable += 1
                if leaks(resp):
                    found.append(f"{schema or 'public'}.{name} {leaks(resp)}")
        check(f"balayage de {len(tables) + len(rtables)} tables et vues avec le jeton d'Alice : rien de Ben", not found, "; ".join(found) or f"{readable} lisible(s), toutes à elle ou publiques")
        code, resp = rest("GET", "/opportunity?select=*&limit=1000", token)
        rows = json.loads(resp) if code == 200 else []
        shared = [r for r in rows if r["added_by"] is None]
        check(
            "catalogue vu par Alice : les 70 offres des sources ouvertes, plus sa propre offre privée",
            code == 200 and len(shared) == 70 and all(r["source"] == "ats:greenhouse" and not r["owner_only"] for r in shared)
            and [r["added_by"] for r in rows if r["added_by"]] == [alice_id],
            f"HTTP {code}, {len(shared)} partagées, {len(rows) - len(shared)} privée(s)",
        )
        personal = {"score", "score_reason", "score_version", "rule_action", "rule_flags", "fit_verdict", "alerted_at"} & set(rows[0] if rows else {})
        check("le catalogue ne porte aucune colonne personnelle (notes, éligibilité, alertes)", not personal, ", ".join(sorted(personal)))
        rpcs = sorted(k.removeprefix("/rpc/") for k in spec.get("paths", {}) if k.startswith("/rpc/"))
        rrpcs = sorted(k.removeprefix("/rpc/") for k in rspec.get("paths", {}) if k.startswith("/rpc/"))
        rfound: list[str] = []
        for schema, names in ((None, rpcs), ("reseau", rrpcs)):
            for name in names:
                code, resp = rest("POST", f"/rpc/{name}", token, {}, schema=schema)
                hit = [w for w in leaks(resp) if not (name == "kairo_owner_id" and w == OWNER_ID)]
                if hit:
                    rfound.append(f"{schema or 'public'}.{name} {hit}")
        check(f"{len(rpcs) + len(rrpcs)} fonctions appelées sans argument avec son jeton : rien de Ben dans les réponses", not rfound, "; ".join(rfound) or "seul kairo_owner_id rend l'identifiant du propriétaire (pas un secret)")
        for name, args in (
            ("inbox_view", {"p_space": "internship"}),
            ("inbox_counts", {"p_space": "internship"}),
        ):
            code, resp = rest("POST", f"/rpc/{name}", token, args)
            if leaks(resp):
                check(f"{name} : rien de Ben", False, str(leaks(resp)))
        ben_app = str(one("select id from public.application where user_id = %s limit 1", (OWNER_ID,)))
        ben_opp = str(one("select id from public.opportunity where added_by = %s", (OWNER_ID,)))
        writes = {
            "modifier le profil de Ben": ("PATCH", f"/profile?user_id=eq.{OWNER_ID}", {"headline": "piraté"}, None),
            "modifier une candidature de Ben": ("PATCH", f"/application?id=eq.{ben_app}", {"notes": "piraté"}, None),
            "supprimer les candidatures de Ben": ("DELETE", f"/application?user_id=eq.{OWNER_ID}", None, None),
            "réécrire une note de Ben": ("PATCH", f"/opportunity_user?user_id=eq.{OWNER_ID}", {"score": 0}, None),
            "écrire une note au nom de Ben": ("POST", "/opportunity_user", {"user_id": OWNER_ID, "opportunity_id": ben_opp, "score": 1}, None),
            "candidater au nom de Ben": ("POST", "/application", {"user_id": OWNER_ID, "opportunity_id": ben_opp}, None),
            "se rattacher l'ajout privé de Ben": ("POST", "/application", {"opportunity_id": ben_opp}, None),
            "modifier l'offre privée de Ben": ("PATCH", f"/opportunity?id=eq.{ben_opp}", {"title": "piraté"}, None),
            "lire le profil chiffré de Ben": ("GET", f"/apply_profile_secret?user_id=eq.{OWNER_ID}", None, None),
            "modifier un contact de Ben": ("PATCH", f"/person?owner_id=eq.{OWNER_ID}", {"summary": "piraté"}, "reseau"),
            "supprimer les contacts de Ben": ("DELETE", f"/person?owner_id=eq.{OWNER_ID}", None, "reseau"),
        }
        for label, (method, path, body_, schema) in writes.items():
            code, resp = rest(method, path, token, body_, schema=schema, prefer="return=representation")
            check(f"sans effet : {label}", ben_fingerprint() == before and not leaks(resp), f"HTTP {code}")
        code, resp = rest("DELETE", "/opportunity?id=not.is.null", token, prefer="return=representation")
        gone = json.loads(resp) if code == 200 else []
        check(
            "« tout supprimer » dans le catalogue : seule sa propre offre privée part",
            code == 200 and [r["added_by"] for r in gone] == [alice_id] and ben_fingerprint() == before,
            f"HTTP {code}, {len(gone)} ligne(s)",
        )
        found = []
        for name in tables:
            code, resp = rest("GET", f"/{name}?select=*&limit=5", None)
            if code == 200 and resp.strip() != "[]":
                found.append(name)
        check("sans session (clé publique seule) : aucune table lisible", not found, ", ".join(found))
        status = page.evaluate("fetch('/api/scan', {method: 'POST'}).then(r => r.status)")
        check("« Scanner maintenant » refusé côté serveur pour Alice", status == 403, f"HTTP {status}")
        for path in ("/", "/inbox", "/pipeline", "/reseau", "/reglages"):
            page.goto(f"{OPEN}{path}", wait_until="networkidle")
            text = page.inner_text("body")
            if leaks(text) or path.strip("/") not in page.url:
                check(f"écran {path} d'Alice : rien de Ben", False, str(leaks(text)) + " " + page.url)
                break
            shot(page, f"09-alice{path.replace('/', '-') if path != '/' else '-aujourdhui'}")
        else:
            check("écrans d'Alice (Aujourd'hui, Inbox, Pipeline, Réseau, Réglages) : rien de Ben", True)
        page.goto(f"{OPEN}/reglages", wait_until="networkidle")
        text = page.inner_text("body")
        internal = [w for w in ("abonnement Claude Code", "API Anthropic", "tokens", "Seuil d'alerte", "Traceback", "KAIRO_SPEND_CAP_USD", "profile.yaml", "LaunchAgent") if w in text]
        check("Réglages d'Alice : ni réglage sans effet, ni détail interne (fournisseur, tokens, coût, sortie du worker)", not internal and "quota du jour atteint" in text, ", ".join(internal))
        page.wait_for_selector("text=Pro — bientôt", timeout=15000)
        pay = page.evaluate("fetch('/api/billing/checkout', {method: 'POST', headers: {'content-type': 'application/json'}, body: '{}'}).then(async r => [r.status, await r.text()])")
        check(
            "clé Stripe de test + inscriptions ouvertes : aucun paiement possible (la carte 4242 donnerait le Pro à tous)",
            pay[0] == 503 and "pas encore ouvert" in pay[1] and "échéances" not in text,
            f"HTTP {pay[0]} · bouton « Pro — bientôt »",
        )
        shot(page, "09-alice-reglages-file")
        check("aucune erreur JavaScript pendant le parcours d'Alice", not console, "; ".join(console[:3]))

        # ───────────────────────────────────────────────────────────────────────────
        step("6. Les données de Ben après tout cela")
        check("empreinte de toutes les données de Ben inchangée", ben_fingerprint() == before)
        bpage.goto(f"{CLOSED}/inbox", wait_until="networkidle")
        text = bpage.inner_text("body")
        check("Ben voit toujours ses notes, pas celles d'Alice", MARK in text and "Note de simulation" not in text)
        bpage.goto(f"{CLOSED}/pipeline", wait_until="networkidle")
        check("Pipeline de Ben intact", "/pipeline" in bpage.url and bpage.locator("text=Datadog").count() + bpage.locator("text=Mistral AI").count() > 0)
        ben.close()

        step("6 bis. Une offre de Ben passe d'une source fermée à une source ouverte")
        code, resp = rest("GET", "/opportunity?select=id&dedupe_hash=eq.sim-closed-12", token)
        check("avant : invisible d'Alice (source fermée)", code == 200 and resp.strip() == "[]")
        # Le scan de Ben la retrouve sur la page carrière (écriture du scraper, service_role).
        rest("PATCH", "/opportunity?dedupe_hash=eq.sim-closed-12", SERVICE_KEY, {"source": "ats:greenhouse"})
        code, resp = rest("GET", "/opportunity?select=source,owner_only,requirements,requirements_checked_at,description&dedupe_hash=eq.sim-closed-12", token)
        row = (json.loads(resp) or [{}])[0] if code == 200 else {}
        check(
            "après : visible d'Alice, sans les exigences ni la description lues sur la source fermée",
            row.get("source") == "ats:greenhouse" and row.get("owner_only") is False and row.get("requirements") is None
            and row.get("requirements_checked_at") is None and row.get("description") is None and MARK not in resp,
            f"HTTP {code} · exigences : {row.get('requirements')}",
        )
        note_ = one("select count(*) from public.opportunity_user ou join public.opportunity o on o.id = ou.opportunity_id where o.dedupe_hash = 'sim-closed-12' and ou.user_id = %s", (alice_id,))
        code, resp = rest("GET", "/opportunity_user?select=*&limit=1000", token)
        check("la note de Ben sur cette offre reste à Ben", note_ == 0 and not leaks(resp))

        # ───────────────────────────────────────────────────────────────────────────
        step("7. Refermer")
        sql("update public.kairo_config set signup_open = false")
        ctx = new()
        bob = ctx.new_page()
        msg = ask_link(bob, OPEN, BOB)
        check("base refermée : un nouvel inscrit est refusé", "n'a pas pu être envoyé" in msg and users() == 2, msg)
        ctx.close()
        ctx = new()
        again = ctx.new_page()
        msg = ask_link(again, OPEN, ALICE)
        link = last_link(ALICE)
        again.goto(link, wait_until="networkidle")
        check("base refermée seule : Alice, déjà inscrite, entre toujours", "Lien envoyé" in msg and "/login" not in again.url, again.url.replace(OPEN, ""))
        ctx.close()
        ctx = new()
        ctx.add_cookies(alice.cookies())  # même hôte (localhost) : le cookie vaut pour les deux instances
        locked = ctx.new_page()
        locked.goto(f"{CLOSED}/inbox", wait_until="networkidle")
        check("app refermée (KAIRO_SIGNUP_OPEN retiré) : la session d'Alice n'entre plus", "/login" in locked.url, locked.url.replace(CLOSED, ""))
        shot(locked, "10-app-refermee")
        ctx.close()
        alice.close()
        browser.close()

    failed = [r for r in results if not r["ok"]]
    (OUT / "rapport.json").write_text(json.dumps(results, ensure_ascii=False, indent=2) + "\n")
    lines = [
        "# Simulation d'inscription — résultat",
        "",
        f"{len(results) - len(failed)} constats sur {len(results)} conformes"
        + ("." if not failed else f", **{len(failed)} en échec**."),
        "Base locale, faux Supabase Auth, modèle factice : rien n'est sorti de la machine.",
        "",
    ]
    current = None
    for r in results:
        if r["section"] != current:
            current = r["section"]
            lines += ["", f"## {current}", ""]
        lines.append(f"- {'✓' if r['ok'] else '✗'} {r['name']}" + (f" — {r['detail']}" if r["detail"] else ""))
    (OUT / "rapport.md").write_text("\n".join(lines) + "\n")
    print(f"\n{len(results) - len(failed)}/{len(results)} conformes → {OUT / 'rapport.md'}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
