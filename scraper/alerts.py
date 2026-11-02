"""Alertes e-mail : les offres récentes d'un compte qui atteignent son seuil → un récap Resend.

Qui la reçoit : les comptes abonnés qui l'ont demandée (`profile.alert_email`, migration
101, éteinte par défaut ; plus de plan gratuit depuis le 19/10/2026), chacun à son adresse
et à son seuil, le propriétaire d'abord, dans la limite de `MAX_MAILS` e-mails par scan (le
plafond d'envoi est partagé avec les liens de connexion, `docs/EMAIL.md`).

Ce qu'une alerte porte, pour TOUT compte (la règle ne connaît personne) :

- **des annonces récentes seulement** : vues pour la première fois depuis moins de
  `RECENT_HOURS` (plus la marge d'un scan). Un arriéré ne part jamais — ni celui d'un compte
  qui vient de s'inscrire, ni celui d'une période sans clé d'envoi, ni celui d'une source
  qu'on vient d'ajouter : une annonce déjà connue sous une autre source n'est pas une
  nouvelle ;
- **la note corrigée** par la faisabilité du compte (`rank_version` posé) : une note
  d'intérêt brute attend le recalcul du classement, et part ensuite si l'offre est encore
  récente ;
- **jamais une copie cachée** : ni une ligne rangée derrière une autre source
  (`duplicate_of`), ni deux lignes de la même annonce dans le même e-mail ;
- ni une offre écartée par les règles du compte, ni une offre qu'il a ajoutée lui-même, ni
  une offre qu'il a déjà triée (Wishlist, Ignorer : elle n'est plus dans son Inbox) ;
- au plus `MAX_LISTED` lignes, les mieux notées, puis le décompte du reste.

Une offre n'est annoncée qu'UNE fois : l'envoi réel pose `alerted_at` sur tout ce qu'il
annonce ou compte. Sans RESEND_API_KEY : SIMULATION — rien ne part, rien n'est marqué, le
run n'échoue jamais pour une clé manquante. Le journal du scan ne porte que des nombres :
jamais une adresse, un identifiant de compte, ni le contenu d'une lecture.

    uv run python alerts.py          # l'étape du scan : après le recalcul du classement
    uv run python alerts.py --test   # aperçu pour le compte courant, sans envoyer ni marquer
"""

from __future__ import annotations

import html
import os
from collections.abc import Callable
from datetime import UTC, datetime, timedelta

import httpx

import personal
from scoring import routing

RESEND_API = "https://api.resend.com/emails"
# Sans domaine vérifié, Resend n'autorise que onboarding@resend.dev → son propre compte.
DEFAULT_FROM = "Kairo <onboarding@resend.dev>"
DEFAULT_THRESHOLD = 75  # celui de `profile.alert_threshold` (migration 001)
RECENT_HOURS = 48  # un scan par jour : le scan, la notation de la nuit, deux scans suivants
# Un scan ne part pas à l'heure dite et dure : sans cette marge, l'offre de l'avant-veille
# tomberait d'un côté ou de l'autre de la limite selon le jour.
_SCAN_SLACK = timedelta(hours=3)
MAX_LISTED = 20
MAX_MAILS = 50  # par scan ; `KAIRO_ALERT_MAX_MAILS` le règle
# Resend gratuit : 100 e-mails par jour, alertes et liens de connexion confondus
# (`docs/EMAIL.md`). À partir de DAILY_WARN sur 24 h, le scan le dit dans son journal.
DAILY_QUOTA = 100
DAILY_WARN = 80
_QUOTA_LINE = "e-mails : environ"  # début de la ligne du journal (une seule par run)
_PAGE = 1000
_CHUNK = 80
_RUN_WINDOW = timedelta(hours=3)  # le run du jour : celui que l'étape d'avant vient d'écrire

_ACCENT = "#5e6ad2"  # accent Kairo (voir app/globals.css)
_COLUMNS = "id,title,company,location,score,score_reason,url,deadline,cluster_key"


def _offer_line(o: dict) -> str:
    bits = [f"[{o.get('score')}] {o.get('title')} — {o.get('company')}"]
    if o.get("location"):
        bits.append(f"  {o['location']}")
    if o.get("deadline"):
        bits.append(f"  ⏳ deadline {o['deadline']}")
    if o.get("score_reason"):
        bits.append(f"  ↳ {o['score_reason']}")
    if o.get("url"):
        bits.append(f"  {o['url']}")
    return "\n".join(bits)


def _offer_html(o: dict) -> str:
    esc = html.escape
    deadline = (
        f'<div style="color:#b3452f;font-size:13px;">⏳ deadline {esc(str(o["deadline"]))}</div>'
        if o.get("deadline")
        else ""
    )
    reason = (
        f'<div style="color:#555;font-size:13px;">{esc(o["score_reason"])}</div>'
        if o.get("score_reason")
        else ""
    )
    link = (
        f'<a href="{esc(o["url"], quote=True)}" style="color:{_ACCENT};font-size:13px;">'
        "Voir l’annonce ↗</a>"
        if o.get("url")
        else ""
    )
    return (
        '<td style="padding:12px 0;border-bottom:1px solid #eee;">'
        f'<span style="display:inline-block;min-width:34px;font-weight:700;color:{_ACCENT};">'
        f'{esc(str(o.get("score")))}</span> '
        f'<strong>{esc(o.get("title") or "")}</strong>'
        f' — {esc(o.get("company") or "")}'
        f'<div style="color:#777;font-size:13px;">{esc(o.get("location") or "")}</div>'
        f"{deadline}{reason}{link}</td>"
    )


def build_email(offers: list[dict], threshold: int, app_url: str) -> tuple[str, str, str]:
    """(sujet, texte, html) : les `MAX_LISTED` premières offres, puis le décompte du reste."""
    n = len(offers)
    count = f"{n} nouvelle{'s' if n > 1 else ''} offre{'s' if n > 1 else ''}"
    subject = f"Kairo : {count} à {threshold} ou plus"
    listed = offers[:MAX_LISTED]
    extra = n - len(listed)
    more = f"Et {extra} autre{'s' if extra > 1 else ''} dans ton Inbox." if extra > 0 else ""
    inbox, settings = f"{app_url}/inbox", f"{app_url}/reglages"
    why = "Tu as demandé cet e-mail : ces offres atteignent ton seuil d’alerte"

    text = "\n\n".join(_offer_line(o) for o in listed)
    if more:
        text += f"\n\n{more}"
    text += (
        f"\n\nOuvrir l’Inbox : {inbox}\n\n{why} ({threshold}). "
        f"Changer le seuil ou ne plus le recevoir : {settings}"
    )

    esc = html.escape
    rows = "".join(f"<tr>{_offer_html(o)}</tr>" for o in listed)
    body_html = (
        '<div style="font-family:-apple-system,BlinkMacSystemFont,sans-serif;max-width:560px;'
        'margin:0 auto;padding:24px;color:#16181d;">'
        '<p style="font-weight:700;letter-spacing:0.02em;">kaıro</p>'
        f"<p>{count} à {threshold} ou plus, ton seuil d’alerte.</p>"
        f'<table style="width:100%;border-collapse:collapse;">{rows}</table>'
        + (f'<p style="color:#555;">{more}</p>' if more else "")
        + f'<p style="margin-top:20px;"><a href="{esc(inbox, quote=True)}" '
        f'style="color:#fff;background:{_ACCENT};padding:9px 14px;border-radius:8px;'
        'text-decoration:none;font-size:14px;">Ouvrir l’Inbox</a></p>'
        f'<p style="color:#777;font-size:12px;margin-top:24px;">{why} ({threshold}). '
        f'<a href="{esc(settings, quote=True)}" style="color:#777;">'
        "Changer le seuil ou ne plus le recevoir</a></p>"
        "</div>"
    )
    return subject, text, body_html


def _rows(build: Callable[[], object]) -> list[dict]:
    """Toutes les lignes d'une requête, par pages triées sur l'identifiant."""
    rows: list[dict] = []
    while True:
        query = build()
        if rows:
            query = query.gt("id", rows[-1]["id"])
        page = query.order("id").limit(_PAGE).execute().data
        rows.extend(page)
        if len(page) < _PAGE:
            return rows


def window_start(now: datetime) -> datetime:
    """Avant cet instant, une annonce n'est plus récente."""
    return now - timedelta(hours=RECENT_HOURS) - _SCAN_SLACK


def candidates(client, threshold: int, since: datetime) -> list[dict]:
    """Les lignes qu'une alerte peut porter pour le compte du client (voir l'en-tête)."""
    return _rows(
        lambda: personal.without_copies(
            client.table(personal.VIEW)
            .select(_COLUMNS)
            .gte("score", threshold)
            .is_("alerted_at", "null")
            .not_.is_("rank_version", "null")
            .is_("added_by", "null")
            .gte("scraped_at", since.isoformat())
            .or_(personal.NOT_DROPPED)
        )
    )


def known(client, ids: list[str], since: datetime) -> set[str]:
    """Parmi ces lignes, celles dont l'annonce n'est pas une nouvelle pour ce compte : une
    copie — la même annonce, sous une autre source — est déjà partie en alerte, ou il la
    voyait déjà avant la fenêtre (une page carrière qui rejoint une reprise ancienne)."""
    found: set[str] = set()
    for i in range(0, len(ids), _CHUNK):
        copies = (
            client.table(personal.VIEW)
            .select("duplicate_of,alerted_at,scraped_at")
            .in_("duplicate_of", ids[i : i + _CHUNK])
            .execute()
            .data
        )
        for copy in copies:
            seen = datetime.fromisoformat(str(copy["scraped_at"]))
            if copy.get("alerted_at") or seen < since:
                found.add(copy["duplicate_of"])
    return found


def triaged(client, ids: list[str]) -> set[str]:
    """Parmi ces lignes, celles que le compte a déjà triées : une candidature existe (carte
    du Pipeline ou offre ignorée), l'offre a quitté son Inbox."""
    found: set[str] = set()
    account = personal.user_of(client)
    for i in range(0, len(ids), _CHUNK):
        rows = (
            client.table("application")
            .select("opportunity_id")
            .eq("user_id", account)
            .in_("opportunity_id", ids[i : i + _CHUNK])
            .execute()
            .data
        )
        found.update(r["opportunity_id"] for r in rows)
    return found


def pick(rows: list[dict], repeats: set[str]) -> tuple[list[dict], list[dict]]:
    """(offres à annoncer, lignes à marquer sans les annoncer).

    Une ligne par annonce, la mieux notée : deux lignes de même clé (`cluster_key`) sont la
    même annonce sous deux sources ; `repeats` = lignes qui ne sont pas une nouvelle pour
    le compte (`known`, `triaged`). Une clé vide (pas assez pour comparer) ne rapproche rien.
    """
    fresh: list[dict] = []
    silent: list[dict] = []
    seen: set[str] = set()
    for row in sorted(rows, key=lambda r: (-(r.get("score") or 0), str(r["id"]))):
        key = row.get("cluster_key") or ""
        if row["id"] in repeats or (key and key in seen):
            silent.append(row)
            continue
        if key:
            seen.add(key)
        fresh.append(row)
    return fresh, silent


def recipient(client) -> str | None:
    """L'adresse du compte pour lequel ce client agit. `KAIRO_ALERT_TO` ne redirige que le
    courrier du propriétaire : les offres d'un compte ne partent jamais chez un autre."""
    if getattr(client, "kairo_is_owner", False) and os.environ.get("KAIRO_ALERT_TO"):
        return os.environ["KAIRO_ALERT_TO"]
    found = (
        client.table("kairo_users")
        .select("email")
        .eq("id", personal.user_of(client))
        .limit(1)
        .execute()
        .data
    )
    return found[0]["email"] if found else None


def send_alerts(
    client,
    threshold: int,
    *,
    now: datetime | None = None,
    log: Callable[[str], None] = print,
    preview: bool = False,
) -> tuple[int, list[str]]:
    """Envoie au compte du client l'alerte de ses offres récentes de note ≥ seuil, et pose
    `alerted_at` dans SA lecture. Retourne (offres annoncées, erreurs) ; aucune erreur ne
    fait échouer le run. `preview` (aperçu demandé à la main) : rien ne part, l'e-mail est
    affiché en entier — jamais dans le journal d'un scan."""
    now = now or datetime.now(UTC)
    since = window_start(now)
    try:
        rows = candidates(client, threshold, since)
        ids = [r["id"] for r in rows]
        fresh, silent = pick(rows, known(client, ids, since) | triaged(client, ids))
        to = recipient(client) if fresh else None
    except Exception as exc:  # noqa: BLE001
        return 0, [f"alertes (sélection) — {type(exc).__name__}: {exc}"]
    if not fresh:
        log(f"▸ alertes : aucune offre récente à {threshold} ou plus")
        return 0, []
    if not to:
        return 0, ["alertes — aucune adresse pour ce compte, rien n'est parti"]
    # `or` (pas de défaut de get) : en CI, une variable non posée arrive en "".
    app_url = os.environ.get("KAIRO_APP_URL") or "http://localhost:3000"
    subject, text, body_html = build_email(fresh, threshold, app_url)

    api_key = None if preview else os.environ.get("RESEND_API_KEY")
    if not api_key:
        why = "aperçu" if preview else "RESEND_API_KEY absent → SIMULATION"
        log(f"▸ alertes : {why} ({len(fresh)} offre(s), alerted_at intact)")
        if preview:
            log(f"Sujet : {subject}\n\n{text}")
        return 0, []

    try:
        resp = httpx.post(
            RESEND_API,
            timeout=20,
            headers={"Authorization": f"Bearer {api_key}"},
            json={
                "from": os.environ.get("KAIRO_ALERT_FROM") or DEFAULT_FROM,
                "to": [to],
                "subject": subject,
                "text": text,
                "html": body_html,
            },
        )
        resp.raise_for_status()
    except Exception as exc:  # noqa: BLE001 — l'alerte ne doit jamais faire échouer le run
        return 0, [f"alerte email — {type(exc).__name__}: {exc}"]

    try:
        personal.mark(
            client, [r["id"] for r in (*fresh, *silent)], {"alerted_at": now.isoformat()}
        )
    except Exception as exc:  # noqa: BLE001
        # Email déjà parti : sans marquage complet, le prochain run peut renvoyer
        # ces offres — un doublon d'email vaut mieux qu'une alerte perdue, et
        # l'incident est journalisé dans scrape_run.errors.
        return len(fresh), [f"alertes (marquage alerted_at) — {type(exc).__name__}: {exc}"]
    log(f"▸ alertes : e-mail envoyé ({len(fresh)} offre(s) à {threshold} ou plus)")
    return len(fresh), []


def threshold_of(client) -> int:
    """Le seuil réglé par le compte dans l'app ; celui de la base à défaut de profil."""
    rows = (
        client.table("profile")
        .select("alert_threshold")
        .eq("user_id", personal.user_of(client))
        .limit(1)
        .execute()
        .data
    )
    return int(rows[0]["alert_threshold"]) if rows else DEFAULT_THRESHOLD


def turn(accounts: list[tuple[str, int]], first: str | None, cap: int, day: int) -> list:
    """L'ordre de service du jour : le compte du scan d'abord, puis les autres en tournant
    d'un plafond par jour — au-delà du plafond, ce ne sont jamais les mêmes qui attendent."""
    head = [a for a in accounts if a[0] == first]
    rest = [a for a in accounts if a[0] != first]
    start = (day * max(cap, 1)) % len(rest) if rest else 0
    return [*head, *rest[start:], *rest[:start]]


def same_day(accounts: list[tuple[str, int]], scan_account: str | None) -> list:
    """La passe de la journée (`--scan-account-only`) : le seul compte du scan, s'il a demandé
    l'e-mail. Les autres comptes ont demandé un e-mail PAR JOUR : il part au scan quotidien,
    avec ce que la journée a apporté."""
    return [account for account in accounts if scan_account and account[0] == scan_account]


def asked(client) -> list[tuple[str, int]]:
    """(compte, seuil) de ceux qui ont demandé l'e-mail du jour, par identifiant de profil.

    Avant la migration 101 (colonne absente), personne n'a pu le demander : seul le compte
    du scan le reçoit, comme avant elle."""
    scan_account = getattr(client, "kairo_user_id", None)
    try:
        rows = _rows(
            lambda: client.table("profile")
            .select("id,user_id,alert_threshold")
            .eq("alert_email", True)
        )
    except Exception as exc:  # noqa: BLE001
        if "alert_email" not in str(exc):
            raise
        return [(str(scan_account), threshold_of(client))] if scan_account else []
    wanted = [(str(r["user_id"]), int(r["alert_threshold"])) for r in rows if r.get("user_id")]
    # Plus de plan gratuit (paywall du 19/10/2026) : l'e-mail du jour part aux abonnés en
    # cours, et au compte du scan (le propriétaire).
    paying = routing.subscribed_users(client, {user for user, _ in wanted})
    # Les comptes internes (la sentinelle, migration 197) ne reçoivent jamais l'e-mail du jour.
    internal = routing.internal_users(client) if wanted else set()
    return [
        (user, t)
        for user, t in wanted
        if user not in internal and (user == str(scan_account) or user in paying)
    ]


def _max_mails() -> int:
    raw = os.environ.get("KAIRO_ALERT_MAX_MAILS") or ""
    return int(raw) if raw.isdigit() else MAX_MAILS


def sign_ins(client, now: datetime) -> int:
    """Comptes dont la dernière connexion a moins de 24 h. Un INDICE des liens de connexion
    envoyés, pas un compteur : une connexion par Google n'envoie rien, un lien demandé sans
    suite n'est pas vu, deux liens pour un même compte comptent pour un. Seul le tableau de
    bord de Resend dit le vrai chiffre. 0 si la vue n'est pas lisible."""
    since = (now - timedelta(hours=24)).isoformat()
    try:
        rows = (
            client.table("kairo_user_activity")
            .select("id", count="exact")
            .gte("last_sign_in_at", since)
            .limit(1)
            .execute()
        )
    except Exception:  # noqa: BLE001 — vue absente (041) : pas d'estimation, pas d'alerte
        return 0
    return int(rows.count or 0)


def quota_warning(mails: int, logins: int) -> str | None:
    """La ligne du journal quand le volume estimé du jour approche le quota gratuit, sinon
    None. `logins` : `sign_ins`."""
    if mails + logins < DAILY_WARN:
        return None
    return (
        f"{_QUOTA_LINE} {mails + logins} sur 24 h, estimation ({mails} alerte(s) de ce scan, "
        f"{logins} compte(s) connecté(s) depuis 24 h) — le quota gratuit de Resend est de "
        f"{DAILY_QUOTA} par jour"
    )


def _journal(
    client, sent: int, errors: list[str], now: datetime, *, season: bool = False
) -> None:
    """Reporte l'envoi du compte du scan dans le run du jour (`scrape_run`), que l'ingestion
    vient d'écrire. Rien à reporter : le run n'est pas touché. `season` : la passe de la
    journée n'écrit que dans le run d'une passe saison (`source_metrics.scope`) — sans rien
    de nouveau elle n'en a pas, et le run du scan quotidien garde ses propres nombres."""
    if not sent and not errors:
        return
    since = (now - _RUN_WINDOW).isoformat()
    query = client.table("scrape_run").select("id,errors").gte("started_at", since)
    if season:
        query = query.eq("source_metrics->>scope", "season")
    runs = query.order("started_at", desc=True).limit(1).execute().data
    if not runs:
        return
    # Rien d'annoncé cette fois : le compte déjà reporté par une passe d'avant reste.
    fields: dict = {"alerts_sent": sent} if sent else {}
    if errors:
        # Une étape relancée ne répète ni ses lignes ni l'estimation d'avant.
        before = [
            line
            for line in runs[0].get("errors") or []
            if line not in errors and not str(line).startswith(_QUOTA_LINE)
        ]
        fields["errors"] = [*before, *errors][:30]
    client.table("scrape_run").update(fields).eq("id", runs[0]["id"]).execute()


def run(
    client,
    *,
    client_for: Callable[[str], object],
    now: datetime | None = None,
    log: Callable[[str], None] = print,
    scan_account_only: bool = False,
) -> int:
    """L'étape du scan : une alerte par compte qui l'a demandée, dans la limite du plafond.
    `scan_account_only` : la passe de la journée, qui n'écrit qu'au compte du scan (`same_day`).

    `client` agit pour le compte du scan ; `client_for(compte)` rend le client d'un compte.
    Retourne le nombre d'e-mails partis. Le journal du scan (`scrape_run`) ne reçoit que le
    compte du scan ; des autres comptes, l'étape n'écrit que des nombres. L'échec d'un
    compte n'arrête pas les suivants."""
    now = now or datetime.now(UTC)
    scan_account = getattr(client, "kairo_user_id", None)
    cap = _max_mails()
    try:
        accounts = turn(asked(client), scan_account, cap, now.toordinal())
        if scan_account_only:
            accounts = same_day(accounts, scan_account)
    except Exception as exc:  # noqa: BLE001 — pas de compte, base injoignable : rien ne part
        log(f"▸ alertes : ignorées ({type(exc).__name__}: {exc})")
        return 0
    if not accounts:
        log("▸ alertes : aucun compte n'a demandé l'e-mail du jour")
    mails = failed = scan_sent = 0
    scan_errors: list[str] = []
    for position, (user_id, threshold) in enumerate(accounts):
        if mails >= cap:
            log(
                f"▸ alertes : plafond de {cap} e-mail(s) atteint, "
                f"{len(accounts) - position} compte(s) remis à un autre jour"
            )
            break
        mine = user_id == scan_account
        try:
            sent, errors = send_alerts(
                client_for(user_id), threshold, now=now, log=log if mine else _silent
            )
        except Exception as exc:  # noqa: BLE001 — un compte en échec n'arrête pas les autres
            sent, errors = 0, [f"alertes — {type(exc).__name__}: {exc}"]
        mails += bool(sent)
        failed += bool(errors) and not mine
        if mine:
            scan_sent, scan_errors = sent, errors
    for error in scan_errors:
        log(f"▸ {error}")
    if failed:
        log(f"▸ alertes : {failed} autre(s) compte(s) en échec")
    if accounts:
        log(f"▸ alertes : {mails} e-mail(s) pour {len(accounts)} compte(s) qui l'ont demandé")
    # Même sans abonné : les liens de connexion entament le même quota.
    warning = quota_warning(mails, sign_ins(client, now))
    if warning:
        log(f"▸ {warning}")
        if os.environ.get("GITHUB_ACTIONS") == "true":  # annotation visible sur la page du run
            log(f"::warning title=Kairo — quota d'e-mails::{warning}")
    try:
        noted = [*scan_errors, *([warning] if warning else [])]
        _journal(client, scan_sent, noted, datetime.now(UTC), season=scan_account_only)
    except Exception as exc:  # noqa: BLE001 — le journal ne fait pas échouer l'étape
        log(f"▸ alertes : journal du run non mis à jour ({type(exc).__name__}: {exc})")
    return mails


def _silent(_message: str) -> None:
    """Le journal d'un autre compte que celui du scan : rien."""


if __name__ == "__main__":
    import argparse

    import db

    ap = argparse.ArgumentParser(description="Alertes e-mail : les offres récentes des comptes.")
    ap.add_argument("--test", action="store_true", help="aperçu : rien n'est envoyé ni marqué")
    ap.add_argument(
        "--scan-account-only",
        action="store_true",
        help="la passe de la journée : le seul compte du scan, s'il a demandé l'e-mail",
    )
    args = ap.parse_args()

    c = db.get_client()
    if args.test:
        send_alerts(c, threshold_of(c), preview=True)
    else:
        run(
            c,
            client_for=lambda user_id: db.get_client(acting_for=user_id),
            scan_account_only=args.scan_account_only,
        )
