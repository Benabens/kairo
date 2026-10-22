"""« Connecter Gmail » (migration 177, docs/MAIL-CONNECT.md) : la boîte d'un compte, en lecture
seule, lue par le worker de la file (job `mail_gmail`) — le propriétaire par son Mac (abonnement
Claude), les autres par le worker Railway (API, quota du plan). Les mêmes règles que
`mail_sync.py` (rattachement, lecture, candidatures trouvées, `mail_record` / `mail_discover`) :
seule la façon d'ouvrir la boîte change.

- Le jeton de rafraîchissement est SCELLÉ par l'app à la connexion (AES-256-GCM, clé
  `KAIRO_MAIL_TOKEN_KEY`, `user_id` en donnée associée, format de `apply/sealed.py`) ; la base ne
  garde que le scellé, le worker le descelle le temps de la lecture, jamais dans un journal.
- Le client OAuth est le client WEB du projet Google « Kairo Gmail » (`GOOGLE_MAIL_CLIENT_ID`,
  `GOOGLE_MAIL_CLIENT_SECRET`), distinct de la connexion à Kairo.
- Une lecture : la passe régulière (depuis la dernière lecture, 14 jours la première fois), puis,
  tant qu'il n'est pas fini, le rattrapage depuis le 1er juillet, semaine par semaine, dans la
  même limite de lectures par le modèle. Sa progression et la dernière erreur (en clair, jamais
  un contenu) vont en base pour Courrier.
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta

from apply import sealed
from mail import gmail, sync

KIND = "mail_gmail"
CHANNEL = "gmail"
TOKEN_KEY_ENV = "KAIRO_MAIL_TOKEN_KEY"
CLIENT_ID_ENV = "GOOGLE_MAIL_CLIENT_ID"
CLIENT_SECRET_ENV = "GOOGLE_MAIL_CLIENT_SECRET"
# Lectures par le modèle au plus par job (passe + rattrapage) ; le rattrapage reprend au job
# suivant, enfilé tout de suite tant qu'il n'est pas fini.
LIMIT = 40
FIRST_PASS = timedelta(days=14)
OVERLAP = timedelta(hours=2)
RECONNECT = "Autorisation Gmail retirée ou expirée : reconnecte Gmail dans Courrier"
UNCONFIGURED = "Lecture de Gmail non configurée sur ce worker"


@dataclass(frozen=True, slots=True)
class Account:
    """Une boîte connectée, telle que la rend `mail_gmail_accounts` (177)."""

    user_id: str
    token_sealed: str
    connected_at: datetime
    backfill_since: date | None = None
    backfill_until: datetime | None = None
    backfill_done_at: datetime | None = None
    backfill_seen: tuple[str, ...] = field(default_factory=tuple)


def _dt(value) -> datetime | None:
    return datetime.fromisoformat(value) if isinstance(value, str) and value else None


def _account(row: dict) -> Account:
    since = row.get("backfill_since")
    return Account(
        user_id=str(row["user_id"]),
        token_sealed=str(row["token_sealed"]),
        connected_at=_dt(row.get("connected_at")) or datetime.now(UTC),
        backfill_since=date.fromisoformat(since) if isinstance(since, str) and since else None,
        backfill_until=_dt(row.get("backfill_until")),
        backfill_done_at=_dt(row.get("backfill_done_at")),
        backfill_seen=tuple(str(k) for k in row.get("backfill_seen") or []),
    )


def account_of(sb, user_id: str) -> Account | None:
    """La boîte connectée de ce compte, s'il a accès ; sinon None (déconnectée, ou paywall)."""
    rows = sb.rpc("mail_gmail_accounts", {}).execute().data or []
    return next((_account(r) for r in rows if str(r.get("user_id")) == str(user_id)), None)


def web_client(env: dict | None = None) -> dict:
    """Le client OAuth web du projet Google « Kairo Gmail »."""
    env = os.environ if env is None else env
    cid, secret = env.get(CLIENT_ID_ENV, "").strip(), env.get(CLIENT_SECRET_ENV, "").strip()
    if not cid or not secret:
        raise gmail.AuthError(UNCONFIGURED)
    return {"client_id": cid, "client_secret": secret}


def token_of(account: Account, key: bytes) -> dict:
    """Le jeton de rafraîchissement, descellé pour la lecture ; jamais dans un journal."""
    try:
        token = sealed.unseal(account.token_sealed, account.user_id, key)
    except sealed.SealError as exc:
        raise gmail.AuthError(RECONNECT) from exc
    if not token.get("refresh_token"):
        raise gmail.AuthError(RECONNECT)
    gmail.check_scope(str(token.get("scope") or gmail.SCOPE))
    return token


def _cursor(sb, user_id: str) -> datetime | None:
    rows = (
        sb.table("mail_source")
        .select("cursor_at")
        .eq("user_id", user_id)
        .eq("channel", CHANNEL)
        .execute()
        .data
        or []
    )
    return _dt(rows[0].get("cursor_at")) if rows else None


def _progress(sb, user_id: str, **values) -> None:
    payload = {"p_user": user_id}
    for k, v in values.items():
        payload[f"p_{k}"] = v.isoformat() if isinstance(v, datetime) else v
    sb.rpc("mail_gmail_progress", payload).execute()


@dataclass(slots=True)
class Outcome:
    """Une lecture : la passe, le rattrapage, et s'il reste du rattrapage à faire."""

    report: sync.Report
    backfill: sync.Report | None = None
    more: bool = False
    error: str | None = None

    @property
    def read(self) -> int:
        return self.report.read + (self.backfill.read if self.backfill else 0)


def run_account(
    sb,
    model,
    account: Account,
    *,
    now: datetime,
    limit: int = LIMIT,
    box=None,
    key: bytes | None = None,
) -> Outcome:
    """Une lecture de la boîte : la passe régulière, puis le rattrapage dans ce qui reste de
    `limit`. Une autorisation retirée ou expirée est dite en clair (Courrier), sans exception."""
    user = account.user_id
    try:
        if box is None:
            token = token_of(account, key or sealed.load_key(env=TOKEN_KEY_ENV))
            box = gmail.Mailbox(token, web_client())
    except (gmail.AuthError, sealed.SealError) as exc:
        error = str(exc) if isinstance(exc, gmail.AuthError) else UNCONFIGURED
        _progress(sb, user, error=error)
        return Outcome(report=sync.Report(error=error), error=error)

    report = sync.Report()
    cursor = _cursor(sb, user)
    since = (cursor - OVERLAP) if cursor else now - FIRST_PASS
    try:
        cands = sync.candidates_of(sb, user)
        discover = sync.discovery_on(sb, user)
        if cands or discover:
            sync.read_all(
                sb,
                model,
                user,
                cands,
                sync.fetch(box, cands, since, found=discover),
                report,
                channel=CHANNEL,
                limit=limit,
                discover=discover,
            )
    except gmail.AuthError:
        report.error = RECONNECT
        sync.finish(sb, user, CHANNEL, report)
        _progress(sb, user, error=RECONNECT)
        return Outcome(report=report, error=RECONNECT)
    sync.finish(sb, user, CHANNEL, report)

    if account.backfill_done_at or not account.backfill_since or report.stopped:
        return Outcome(report=report)
    left = limit - report.read
    if left <= 0:
        return Outcome(report=report, more=True)
    # Jusqu'où la première passe a lu : le rattrapage s'arrête là (rien n'est lu deux fois).
    bound = min(now, account.connected_at - FIRST_PASS)
    start = datetime.combine(account.backfill_since, time.min, tzinfo=UTC)
    state = sync.Backfill(
        until=max(start, account.backfill_until or start), seen=set(account.backfill_seen)
    )
    back = sync.Report()
    try:
        state = sync.backfill_weeks(
            sb,
            box,
            model,
            user,
            back,
            state,
            now=bound,
            channel=CHANNEL,
            limit=left,
            on_week=lambda s: _progress(sb, user, until=s.until, seen=[]),
        )
    except gmail.AuthError:
        _progress(sb, user, error=RECONNECT)
        return Outcome(report=report, backfill=back, error=RECONNECT)
    _progress(
        sb,
        user,
        until=state.until,
        done=state.done,
        read=back.read,
        found=back.found,
        seen=sorted(state.seen),
        error=back.error,
    )
    return Outcome(report=report, backfill=back, more=not state.done and not back.stopped)
