"""Suivi des e-mails — la boîte Gmail de Ben, en lecture seule, depuis son Mac (migration 155,
docs/MAILSYNC.md, docs/adr/0001). Réservé au propriétaire : son abonnement (claude-cli) lit.

  uv run python mail_sync.py auth                 # une fois : autoriser la lecture (navigateur)
  uv run python mail_sync.py run [--days 14] [--limit 40] [--dry-run]
  uv run python mail_sync.py status               # autorisation, dernière lecture, erreur
  uv run python mail_sync.py forget               # retirer l'autorisation (Google + jeton local)

Le client OAuth (« application de bureau », projet Google à part) est lu dans
~/.config/kairo/gmail-client.json, le jeton écrit dans ~/.config/kairo/gmail-token.json (0600) —
`KAIRO_GMAIL_DIR` pour un autre dossier, jamais le dépôt. Rien du contenu d'un message n'est
imprimé : seulement des nombres.
"""

from __future__ import annotations

import argparse
import sys
from datetime import UTC, datetime, timedelta

import httpx

import db
from mail import gmail, sync
from scoring import routing

CHANNEL = "gmail"
# Recouvrement d'une passe à l'autre : un message arrivé pendant la passe précédente n'est pas
# perdu ; ceux déjà lus sont reconnus à leur empreinte.
OVERLAP = timedelta(hours=2)


def _owner_or_exit() -> tuple[object, str, str]:
    owner_email = routing.owner_email()
    if "@" not in owner_email:
        sys.exit("ALLOWED_EMAIL manquant : le suivi des e-mails tourne pour le propriétaire seul.")
    if routing.current_user_email() != owner_email:
        sys.exit("La boîte Gmail n'est lue que pour le propriétaire (KAIRO_USER_EMAIL différent).")
    sb = db.get_client()
    owner = db.owner_id(sb)
    if not owner:
        sys.exit("Compte du propriétaire introuvable en base.")
    return sb, owner, owner_email


def _source(sb, owner: str) -> dict | None:
    rows = (
        sb.table("mail_source")
        .select("seen_at,cursor_at,error")
        .eq("user_id", owner)
        .eq("channel", CHANNEL)
        .execute()
        .data
        or []
    )
    return rows[0] if rows else None


def cmd_auth(_args) -> int:
    client = gmail.load_client()
    token = gmail.authorize(client)
    gmail.save_token(gmail.TOKEN_FILE, token)
    print(f"Boîte connectée en lecture seule. Jeton : {gmail.TOKEN_FILE} (lisible par toi seul).")
    return 0


def cmd_run(args) -> int:
    sb, owner, owner_email = _owner_or_exit()
    try:
        source = _source(sb, owner)
    except Exception:  # noqa: BLE001 — table absente : la 155 n'est pas appliquée
        print("Migration 155 absente : rien à lire.")
        return 0
    try:
        box = gmail.Mailbox(gmail.load_token(), gmail.load_client())
    except gmail.AuthError as exc:
        sb.rpc(
            "mail_seen",
            {
                "p_user": owner,
                "p_channel": CHANNEL,
                "p_cursor": None,
                "p_error": "Boîte Gmail à reconnecter depuis le Mac",
            },
        ).execute()
        print(str(exc), file=sys.stderr)
        return 1
    cursor = source.get("cursor_at") if source else None
    since = (
        (datetime.fromisoformat(cursor) - OVERLAP)
        if cursor
        else datetime.now(UTC) - timedelta(days=args.days)
    )
    try:
        model = routing.resolve_for_user(owner_email, failure_mode="none").client
    except (routing.RoutingError, routing.BackendUnavailable):
        sb.rpc(
            "mail_seen",
            {
                "p_user": owner,
                "p_channel": CHANNEL,
                "p_cursor": None,
                "p_error": "Claude indisponible sur ce Mac : lecture reportée",
            },
        ).execute()
        print("Claude indisponible : passe reportée.", file=sys.stderr)
        return 1
    try:
        report = sync.run(
            sb, box, model, owner, since=since, limit=args.limit, dry_run=args.dry_run
        )
    except gmail.AuthError as exc:
        sb.rpc(
            "mail_seen",
            {
                "p_user": owner,
                "p_channel": CHANNEL,
                "p_cursor": None,
                "p_error": "Boîte Gmail à reconnecter depuis le Mac",
            },
        ).execute()
        print(str(exc), file=sys.stderr)
        return 1
    except httpx.HTTPError as exc:
        sb.rpc(
            "mail_seen",
            {
                "p_user": owner,
                "p_channel": CHANNEL,
                "p_cursor": None,
                "p_error": "Gmail injoignable : nouvelle tentative à la prochaine passe",
            },
        ).execute()
        print(f"Gmail injoignable ({type(exc).__name__}).", file=sys.stderr)
        return 1
    if not args.dry_run:
        sb.rpc("mail_purge", {"p_days": 400}).execute()
    print(
        f"{report.fetched} message(s) vu(s) depuis {since:%Y-%m-%d %H:%M} UTC : "
        f"{report.read} lu(s), {report.recorded} enregistré(s), {report.already} déjà lu(s), "
        f"{report.skipped} hors candidatures, {report.failed} illisible(s)"
        + (" — arrêt : Claude indisponible" if report.stopped else "")
        + (" (essai à blanc : rien écrit)" if args.dry_run else "")
    )
    return 0


def cmd_status(_args) -> int:
    try:
        token = gmail.load_token()
        print(f"Autorisation : lecture seule, obtenue le {token.get('obtained_at', '?')[:10]}.")
    except gmail.AuthError as exc:
        print(str(exc))
    sb, owner, _ = _owner_or_exit()
    source = _source(sb, owner)
    if not source:
        print("Aucune passe enregistrée.")
    else:
        print(
            f"Dernière passe : {source.get('seen_at')} · jusqu'à {source.get('cursor_at')} · "
            f"erreur : {source.get('error') or 'aucune'}"
        )
    return 0


def cmd_forget(_args) -> int:
    try:
        token = gmail.load_token()
    except gmail.AuthError:
        print("Aucune autorisation à retirer.")
        return 0
    with httpx.Client(timeout=gmail.TIMEOUT_S) as http_client:
        gmail.revoke(token, http_client)
    gmail.TOKEN_FILE.unlink(missing_ok=True)
    print("Autorisation retirée chez Google, jeton local effacé.")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("auth").set_defaults(fn=cmd_auth)
    run = sub.add_parser("run")
    run.add_argument("--days", type=int, default=14, help="première passe : jours en arrière (14)")
    run.add_argument("--limit", type=int, default=sync.LIMIT, help="lectures par le modèle au plus")
    run.add_argument("--dry-run", action="store_true", help="lire sans rien écrire en base")
    run.set_defaults(fn=cmd_run)
    sub.add_parser("status").set_defaults(fn=cmd_status)
    sub.add_parser("forget").set_defaults(fn=cmd_forget)
    args = parser.parse_args(argv)
    return args.fn(args)


if __name__ == "__main__":
    raise SystemExit(main())
