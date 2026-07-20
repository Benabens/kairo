"""Alertes email (Étape 4, chantier 3) : nouvelles offres ≥ seuil → récap Resend.

Une offre n'est alertée qu'UNE fois : l'envoi réel pose `alerted_at`
(migration 004) et la sélection exclut toute ligne déjà marquée.

Sans RESEND_API_KEY : mode SIMULATION — l'email est imprimé dans les logs,
`alerted_at` n'est PAS posé (l'offre partira réellement quand la clé existera)
et alerts_sent reste à 0. Le run n'échoue jamais pour une clé manquante.

    uv run python alerts.py --test   # aperçu (simulation) sur le top de la base
"""

from __future__ import annotations

import html
import os
from datetime import UTC, datetime

import httpx

RESEND_API = "https://api.resend.com/emails"
DEFAULT_TO = "abensur.benjamin@gmail.com"
# Sans domaine vérifié, Resend n'autorise que onboarding@resend.dev → son propre compte.
DEFAULT_FROM = "Kairo <onboarding@resend.dev>"
MAX_LISTED = 20
_CHUNK = 80

_ACCENT = "#5e6ad2"  # accent Kairo (voir app/globals.css)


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
    """(sujet, texte, html) — français, sobre, identité Kairo."""
    n = len(offers)
    s = "s" if n > 1 else ""
    subject = f"Kairo — {n} nouvelle{s} opportunité{s} ≥ {threshold}"
    listed = offers[:MAX_LISTED]
    extra = n - len(listed)

    text = "\n\n".join(_offer_line(o) for o in listed)
    if extra > 0:
        text += f"\n\n… et {extra} autre(s) dans l’app."
    text += f"\n\nOuvrir l’inbox : {app_url}/inbox"

    rows = "".join(f"<tr>{_offer_html(o)}</tr>" for o in listed)
    more = (
        f'<p style="color:#777;">… et {extra} autre(s) dans l’app.</p>' if extra > 0 else ""
    )
    body_html = (
        '<div style="font-family:Inter,-apple-system,sans-serif;max-width:560px;'
        'margin:0 auto;padding:24px;color:#16181d;">'
        f'<p style="font-weight:700;letter-spacing:0.02em;">kaıro</p>'
        f"<p>{n} nouvelle{'s' if n > 1 else ''} opportunité{'s' if n > 1 else ''} "
        f"au-dessus de ton seuil d’alerte ({threshold}).</p>"
        f'<table style="width:100%;border-collapse:collapse;">{rows}</table>'
        f"{more}"
        f'<p style="margin-top:20px;"><a href="{html.escape(app_url, quote=True)}/inbox" '
        f'style="color:#fff;background:{_ACCENT};padding:9px 14px;border-radius:8px;'
        'text-decoration:none;font-size:14px;">Ouvrir l’inbox Kairo</a></p>'
        "</div>"
    )
    return subject, text, body_html


def send_alerts(client, threshold: int) -> tuple[int, list[str]]:
    """Alerte TOUTES les offres jamais alertées (alerted_at NULL) de score ≥ seuil.

    La sélection est globale, pas limitée aux insertions du run courant : une
    offre entrée pendant une période sans clé Resend, ou ingérée sans score
    puis notée par un run LLM ultérieur, est rattrapée au run suivant — puis
    marquée `alerted_at`, donc alertée UNE seule fois. Retourne
    (nb d'offres alertées, erreurs) ; aucune erreur ne fait échouer le run.
    """
    try:
        res = (
            client.table("opportunity")
            .select("dedupe_hash,title,company,location,score,score_reason,url,deadline")
            .gte("score", threshold)
            .is_("alerted_at", "null")
            .order("score", desc=True)
            .limit(500)
            .execute()
        )
        rows: list[dict] = res.data
    except Exception as exc:  # noqa: BLE001
        return 0, [f"alertes (sélection) — {type(exc).__name__}: {exc}"]
    if not rows:
        print(f"▸ alertes : aucune offre en attente ≥ {threshold}")
        return 0, []
    # `or` (pas de défaut de get) : en CI, une variable non posée arrive en "".
    app_url = os.environ.get("KAIRO_APP_URL") or "http://localhost:3000"
    subject, text, body_html = build_email(rows, threshold, app_url)
    to = os.environ.get("KAIRO_ALERT_TO") or DEFAULT_TO

    api_key = os.environ.get("RESEND_API_KEY")
    if not api_key:
        print(
            "▸ alertes : RESEND_API_KEY absent → SIMULATION "
            f"({len(rows)} offre(s) en attente, alerted_at intact — "
            "rattrapées dès que la clé existe)"
        )
        print(f"  À : {to}\n  Sujet : {subject}")
        for line in text.splitlines()[:14]:
            print(f"  | {line}")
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

    now = datetime.now(UTC).isoformat()
    hashes = [r["dedupe_hash"] for r in rows]
    try:
        for i in range(0, len(hashes), _CHUNK):
            client.table("opportunity").update({"alerted_at": now}).in_(
                "dedupe_hash", hashes[i : i + _CHUNK]
            ).execute()
    except Exception as exc:  # noqa: BLE001
        # Email déjà parti : sans marquage complet, le prochain run peut renvoyer
        # ces offres — un doublon d'email vaut mieux qu'une alerte perdue, et
        # l'incident est journalisé dans scrape_run.errors.
        return len(rows), [f"alertes (marquage alerted_at) — {type(exc).__name__}: {exc}"]
    print(f"▸ alertes : email envoyé ({len(rows)} offre(s) ≥ {threshold}) → {to}")
    return len(rows), []


if __name__ == "__main__":
    # Aperçu sans effet de bord : simule l'email sur le top actuel de la base.
    import argparse

    import db

    ap = argparse.ArgumentParser(description="Aperçu (simulation) de l'email d'alerte.")
    ap.add_argument("--test", action="store_true", required=True)
    ap.parse_args()

    c = db.get_client()
    top = (
        c.table("opportunity")
        .select("dedupe_hash,title,company,location,score,score_reason,url,deadline")
        .order("score", desc=True)
        .limit(3)
        .execute()
        .data
    )
    subject, text, _ = build_email(top, 70, os.environ.get("KAIRO_APP_URL") or "http://localhost:3000")
    print(f"Sujet : {subject}\n\n{text}")
