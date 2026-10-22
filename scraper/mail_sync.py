"""Suivi des e-mails — la boîte Gmail de Ben, en lecture seule, depuis son Mac (migration 155,
docs/MAILSYNC.md, docs/adr/0001). Réservé au propriétaire : son abonnement (claude-cli) lit.

  uv run python mail_sync.py auth                 # une fois : autoriser la lecture (navigateur)
  uv run python mail_sync.py run [--days 14] [--limit 40] [--dry-run]
  uv run python mail_sync.py backfill [--since 2026-07-01] [--limit 200] [--dry-run]
  uv run python mail_sync.py status               # autorisation, dernière lecture, erreur
  uv run python mail_sync.py forget               # retirer l'autorisation (Google + jeton local)

`backfill` relit les mois passés (par défaut depuis le 1er juillet de l'année en cours) avec les
mêmes règles qu'une passe — candidatures trouvées comprises (migration 176) —, semaine par
semaine, du plus ancien au plus récent. Reprenable : la dernière semaine finie est notée dans
~/.config/kairo/gmail-backfill.json, avec les empreintes (sha-256 d'identifiants de messages)
déjà lues de la semaine en cours — rien d'autre ; relancer la même commande reprend là.
Idempotent : un message déjà en base n'est ni relu ni rejoué.

Le client OAuth (« application de bureau », projet Google à part) est lu dans
~/.config/kairo/gmail-client.json, le jeton écrit dans ~/.config/kairo/gmail-token.json (0600) —
`KAIRO_GMAIL_DIR` pour un autre dossier, jamais le dépôt. Rien du contenu d'un message n'est
imprimé : seulement des nombres.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import UTC, date, datetime, time, timedelta
from pathlib import Path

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


RECONNECT = "Boîte Gmail à reconnecter depuis le Mac"


def _failed(sb, owner: str, error: str, *, dry_run: bool, detail: str) -> int:
    """Une passe qui n'a pas pu lire : l'erreur, en clair, pour l'écran Courrier (rien en essai)."""
    if not dry_run:
        sb.rpc(
            "mail_seen", {"p_user": owner, "p_channel": CHANNEL, "p_cursor": None, "p_error": error}
        ).execute()
    print(detail, file=sys.stderr)
    return 1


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
        return _failed(sb, owner, RECONNECT, dry_run=args.dry_run, detail=str(exc))
    cursor = source.get("cursor_at") if source else None
    since = (
        (datetime.fromisoformat(cursor) - OVERLAP)
        if cursor
        else datetime.now(UTC) - timedelta(days=args.days)
    )
    try:
        model = routing.resolve_for_user(owner_email, failure_mode="none").client
    except (routing.RoutingError, routing.BackendUnavailable):
        return _failed(
            sb,
            owner,
            "Claude indisponible sur ce Mac : lecture reportée",
            dry_run=args.dry_run,
            detail="Claude indisponible : passe reportée.",
        )
    try:
        report = sync.run(
            sb, box, model, owner, since=since, limit=args.limit, dry_run=args.dry_run
        )
    except gmail.AuthError as exc:
        return _failed(sb, owner, RECONNECT, dry_run=args.dry_run, detail=str(exc))
    except httpx.HTTPError as exc:
        return _failed(
            sb,
            owner,
            "Gmail injoignable : nouvelle tentative à la prochaine passe",
            dry_run=args.dry_run,
            detail=f"Gmail injoignable ({type(exc).__name__}).",
        )
    print(
        f"{report.fetched} message(s) vu(s) depuis {since:%Y-%m-%d %H:%M} UTC : "
        + _counts(report, dry_run=args.dry_run)
    )
    return 0


def _counts(report: sync.Report, *, dry_run: bool) -> str:
    """Le bilan d'une passe, en nombres seulement."""
    trouvees = f", {report.found} candidature(s) trouvée(s) dont {report.found_sure} sûre(s)" + (
        "" if dry_run else f" et {report.created} créée(s)"
    )
    return (
        f"{report.read} lu(s), {report.recorded} enregistré(s), {report.already} déjà lu(s), "
        f"{report.skipped} hors candidatures, {report.failed} illisible(s)"
        + (trouvees if report.found else "")
        + (" — arrêt : Claude indisponible" if report.stopped else "")
        + (" (essai à blanc : rien écrit)" if dry_run else "")
    )


# Rattrapage des mois passés : une semaine à la fois, la dernière finie notée hors du dépôt.
BACKFILL_FILE = gmail.CONFIG_DIR / "gmail-backfill.json"
BACKFILL_WEEK = timedelta(days=7)
BACKFILL_LIMIT = 200


def default_since(today: date | None = None) -> date:
    """Le 1er juillet de l'année en cours (le début de la saison des stages d'été)."""
    return date((today or datetime.now(UTC).date()).year, 7, 1)


def _checkpoint(path: Path, since: date) -> tuple[datetime | None, set[str]]:
    """Jusqu'où le rattrapage depuis `since` est allé, et les empreintes déjà lues de la semaine
    en cours (un message lu sans rien garder ne repart pas au modèle à la reprise)."""
    try:
        state = json.loads(path.read_text(encoding="utf-8")).get(since.isoformat()) or {}
        until = datetime.fromisoformat(state["until"]) if state.get("until") else None
        return until, {str(k) for k in state.get("seen") or []}
    except (OSError, ValueError, AttributeError, TypeError, KeyError):
        return None, set()


def _save_checkpoint(path: Path, since: date, until: datetime, seen: set[str]) -> None:
    try:
        state = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(state, dict):
            state = {}
    except (OSError, ValueError):
        state = {}
    state[since.isoformat()] = {"until": until.isoformat(), "seen": sorted(seen)}
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(state, f)


def backfill(
    sb,
    box,
    model,
    user_id: str,
    *,
    since: date,
    now: datetime,
    limit: int = BACKFILL_LIMIT,
    dry_run: bool = False,
    checkpoint: Path = BACKFILL_FILE,
) -> tuple[sync.Report, datetime, bool]:
    """Relit la boîte depuis `since`, semaine par semaine. Rend le bilan, jusqu'où, et si tout
    est fait. Ne touche pas au curseur des passes régulières (`mail_source`)."""
    discover = sync.discovery_on(sb, user_id)
    start = datetime.combine(since, time.min, tzinfo=UTC)
    resumed, seen = (None, set()) if dry_run else _checkpoint(checkpoint, since)
    a = max(start, resumed) if resumed else start
    report = sync.Report()
    while a < now:
        b = min(a + BACKFILL_WEEK, now)
        cands = sync.candidates_of(sb, user_id)
        messages = sync.fetch(box, cands, a, b, found=discover)
        before = len(report.done)
        sync.read_all(
            sb,
            model,
            user_id,
            cands,
            messages,
            report,
            channel=CHANNEL,
            limit=limit,
            dry_run=dry_run,
            discover=discover,
            seen=seen,
            unavailable="Claude indisponible sur ce Mac : rattrapage interrompu",
        )
        read_now = {m.key for m in report.done[before:]}
        if report.stopped or len(read_now) < len(messages):
            if not dry_run:
                _save_checkpoint(checkpoint, since, a, seen | read_now)
            return report, a, False
        if not dry_run:
            _save_checkpoint(checkpoint, since, b, set())
        seen = set()
        a = b
    return report, a, True


def cmd_backfill(args) -> int:
    sb, owner, owner_email = _owner_or_exit()
    try:
        _source(sb, owner)
    except Exception:  # noqa: BLE001 — table absente : la 155 n'est pas appliquée
        print("Migration 155 absente : rien à lire.")
        return 0
    if not sync.discovery_on(sb, owner):
        print(
            "Migration 176 absente : seuls les e-mails de tes candidatures déjà dans Kairo "
            "seront relus (aucune candidature trouvée)."
        )
    try:
        box = gmail.Mailbox(gmail.load_token(), gmail.load_client())
        model = routing.resolve_for_user(owner_email, failure_mode="none").client
    except gmail.AuthError as exc:
        print(str(exc), file=sys.stderr)
        return 1
    except (routing.RoutingError, routing.BackendUnavailable):
        print("Claude indisponible sur ce Mac : rattrapage reporté.", file=sys.stderr)
        return 1
    since = args.since or default_since()
    try:
        report, until, finished = backfill(
            sb,
            box,
            model,
            owner,
            since=since,
            now=datetime.now(UTC),
            limit=args.limit,
            dry_run=args.dry_run,
        )
    except gmail.AuthError as exc:
        print(str(exc), file=sys.stderr)
        return 1
    except httpx.HTTPError as exc:
        print(
            f"Gmail injoignable ({type(exc).__name__}) : relance la même commande.", file=sys.stderr
        )
        return 1
    print(
        f"Rattrapage depuis le {since:%Y-%m-%d} : {report.fetched} message(s) vu(s), "
        + _counts(report, dry_run=args.dry_run)
    )
    if not finished:
        print(
            f"Arrêté au {until:%Y-%m-%d} (limite de {args.limit} lectures ou Claude "
            "indisponible) : relance la même commande pour continuer."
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
    back = sub.add_parser("backfill")
    back.add_argument(
        "--since",
        type=date.fromisoformat,
        default=None,
        help="relire depuis ce jour (AAAA-MM-JJ ; défaut : 1er juillet de l'année en cours)",
    )
    back.add_argument(
        "--limit", type=int, default=BACKFILL_LIMIT, help="lectures par le modèle au plus (200)"
    )
    back.add_argument("--dry-run", action="store_true", help="lire sans rien écrire en base")
    back.set_defaults(fn=cmd_backfill)
    sub.add_parser("status").set_defaults(fn=cmd_status)
    sub.add_parser("forget").set_defaults(fn=cmd_forget)
    args = parser.parse_args(argv)
    return args.fn(args)


if __name__ == "__main__":
    raise SystemExit(main())
