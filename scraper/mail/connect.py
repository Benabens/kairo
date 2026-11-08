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
- Gmail limite le débit (bug du 22/10) : la boîte attend et reprend d'elle-même (`gmail.Mailbox`) ;
  s'il refuse encore, la lecture s'arrête en le disant (passe et job, pas l'erreur de la boîte que
  Courrier montre avec « Reconnecter »), ce qui est lu reste lu, et le job repart après
  `THROTTLED_RETRY` — jamais un échec, jamais « reconnecter ».
"""

from __future__ import annotations

import os
from contextlib import suppress
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta

import httpx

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
# Le propriétaire (son Mac, son abonnement Claude) : de plus gros lots.
OWNER_LIMIT = 200
FIRST_PASS = timedelta(days=14)
OVERLAP = timedelta(hours=2)
RECONNECT = "Autorisation Gmail retirée ou expirée : reconnecte Gmail dans Courrier"
# L'usage marqué dans le scellé d'un jeton (app/src/lib/mail-gmail-server.ts › sealToken).
TOKEN_USE = "gmail_token"
REVOKE_URL = "https://oauth2.googleapis.com/revoke"
UNCONFIGURED = "Lecture de Gmail non configurée sur ce worker"
THROTTLED_RETRY = timedelta(minutes=15)
RESEND_API = "https://api.resend.com/emails"
DEFAULT_FROM = "Kairo <onboarding@resend.dev>"


def notify_reconnect(sb, user_id: str, *, post=httpx.post) -> bool:
    """Réserve puis envoie une seule alerte par incident. Aucun destinataire n'est journalisé."""
    try:
        claim = sb.rpc("mail_gmail_incident_claim", {"p_user": user_id}).execute().data
    except Exception:  # migration absente : l'incident reste visible dans l'app
        return False
    key = os.environ.get("RESEND_API_KEY")
    if not (isinstance(claim, dict) and claim.get("email") and claim.get("incident") and key):
        if isinstance(claim, dict) and claim.get("incident"):
            sb.rpc(
                "mail_gmail_incident_release",
                {"p_user": user_id, "p_incident": claim["incident"]},
            ).execute()
        return False
    try:
        post(
            RESEND_API,
            timeout=20,
            headers={
                "Authorization": f"Bearer {key}",
                "Idempotency-Key": f"gmail-expired-{user_id}-{claim['incident']}",
            },
            json={
                "from": os.environ.get("KAIRO_ALERT_FROM") or DEFAULT_FROM,
                "to": [claim["email"]],
                "subject": "Reconnecte Gmail dans Kairo",
                "text": (
                    "Ton autorisation Gmail a été retirée ou a expiré. "
                    "Reconnecte Gmail dans Courrier : Kairo rattrapera automatiquement "
                    "la période manquée.\n\nhttps://app.kairocareer.app/courrier"
                ),
            },
        ).raise_for_status()
        return True
    except Exception:  # l'alerte ne doit jamais faire échouer la lecture
        with suppress(Exception):
            sb.rpc(
                "mail_gmail_incident_release",
                {"p_user": user_id, "p_incident": claim["incident"]},
            ).execute()
        return False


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
    """La boîte connectée de CE compte, s'il a accès ; sinon None (déconnectée, à reconnecter, ou
    paywall). Seule sa ligne est lue."""
    rows = sb.rpc("mail_gmail_accounts", {"p_user": user_id}).execute().data or []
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
    # Un scellé de jeton (pas l'état d'une autorisation : même clé, même compte, autre usage).
    if token.get("use") != TOKEN_USE or not token.get("refresh_token"):
        raise gmail.AuthError(RECONNECT)
    gmail.check_scope(str(token.get("scope") or ""))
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
    # Gmail limitait encore le débit : le job repart après ce délai (ni échec, ni reconnexion).
    retry_after: timedelta | None = None
    # Ce que la boîte a coûté (`Mailbox.usage`, des nombres) ; None pour une fausse boîte.
    usage: dict | None = None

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
            token = token_of(account, key or sealed.load_key(name=TOKEN_KEY_ENV))
            box = gmail.Mailbox(token, web_client())
    except (gmail.AuthError, sealed.SealError) as exc:
        error = str(exc) if isinstance(exc, gmail.AuthError) else UNCONFIGURED
        _progress(sb, user, error=error, reconnect=error == RECONNECT)
        if error == RECONNECT:
            notify_reconnect(sb, user)
        return Outcome(report=sync.Report(error=error), error=error)

    usage = box.usage if isinstance(box, gmail.Mailbox) else lambda: None
    report = sync.Report()
    cursor = _cursor(sb, user)
    # Première passe : depuis la connexion moins `FIRST_PASS`, là où le rattrapage s'arrête —
    # jamais « maintenant moins 14 jours » : le 22/10, neuf échecs de débit d'affilée ont fait
    # glisser ce départ de 16 h 30, un trou que personne n'a relu (brief du 04/11).
    since = (cursor - OVERLAP) if cursor else min(now, account.connected_at) - FIRST_PASS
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
                load=sync.loader(box),
            )
    except gmail.AuthError:
        report.error = RECONNECT
        sync.finish(sb, user, CHANNEL, report)
        _progress(sb, user, error=RECONNECT, reconnect=True)
        notify_reconnect(sb, user)
        return Outcome(report=report, error=RECONNECT, usage=usage())
    except gmail.RateLimited as exc:
        sync.throttle(report, exc)
    sync.finish(sb, user, CHANNEL, report)
    # Pas dans l'erreur de la boîte : Courrier y lit « reconnecte Gmail », ce que ce n'est pas.
    if report.throttled:
        return Outcome(
            report=report, error=report.error, retry_after=THROTTLED_RETRY, usage=usage()
        )

    if account.backfill_done_at or not account.backfill_since or report.stopped:
        return Outcome(report=report, usage=usage())
    left = limit - report.read
    if left <= 0:
        return Outcome(report=report, more=True, usage=usage())
    # Jusqu'où la première passe a lu : le rattrapage s'arrête là (rien n'est lu deux fois).
    bound = min(now, account.connected_at - FIRST_PASS)
    start = datetime.combine(account.backfill_since, time.min, tzinfo=UTC)
    state = sync.Backfill(
        until=max(start, account.backfill_until or start), seen=set(account.backfill_seen)
    )
    back = sync.Report()
    # Ce que le rattrapage a déjà compté en base : chaque semaine finie y porte ses lectures, pour
    # qu'un job interrompu plus loin (réseau) ne les perde pas.
    counted = {"read": 0, "found": 0}

    def tally() -> dict:
        delta = {"read": back.read - counted["read"], "found": back.found - counted["found"]}
        counted.update(read=back.read, found=back.found)
        return delta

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
            on_week=lambda s: _progress(sb, user, until=s.until, seen=[], **tally()),
        )
    except gmail.AuthError:
        _progress(sb, user, error=RECONNECT, reconnect=True, **tally())
        return Outcome(report=report, backfill=back, error=RECONNECT, usage=usage())
    _progress(
        sb,
        user,
        until=state.until,
        done=state.done,
        seen=sorted(state.seen),
        error=None if back.throttled else back.error,
        **tally(),
    )
    if back.throttled:
        return Outcome(
            report=report,
            backfill=back,
            error=back.error,
            retry_after=THROTTLED_RETRY,
            usage=usage(),
        )
    return Outcome(
        report=report, backfill=back, more=not state.done and not back.stopped, usage=usage()
    )


# Le jour où la première passe a cessé de partir de « maintenant moins 14 jours » : avant lui,
# une première passe en retard laissait un trou derrière le rattrapage (brief du 04/11).
SLIDING_FIRST_PASS_UNTIL = datetime(2026, 11, 5, tzinfo=UTC)


def missing_windows(sb, account: Account) -> list[tuple[datetime, datetime]]:
    """Les fenêtres de la boîte que rien n'a relues, calculées pour CE compte : entre la fin du
    rattrapage (connexion moins `FIRST_PASS`) et le départ de la première passe régulière — son
    premier job réussi moins `FIRST_PASS`, quand il a tourné avec l'ancienne règle. Chaque bord
    prend `OVERLAP` de recouvrement (un message déjà lu n'est jamais relu par le modèle)."""
    if not account.backfill_until:
        return []
    rows = (
        sb.table("llm_job")
        .select("started_at")
        .eq("kind", KIND)
        .eq("user_id", account.user_id)
        .eq("status", "done")
        .order("started_at")
        .limit(1)
        .execute()
        .data
        or []
    )
    first = _dt(rows[0].get("started_at")) if rows else None
    if first is None or first >= SLIDING_FIRST_PASS_UNTIL:
        return []
    start = first - FIRST_PASS
    if start <= account.backfill_until:
        return []
    return [(account.backfill_until - OVERLAP, start + OVERLAP)]


def revoke_pending(sb, *, http=None, key: bytes | None = None, limit: int = 50) -> int:
    """Révoque chez Google les jetons des boîtes déconnectées, remplacées ou des comptes supprimés
    (`mail_gmail_revoke`, 177), puis les efface. Un jeton illisible ou déjà révoqué est effacé
    aussi : rien ne reste. Rend le nombre traité ; rien du jeton dans un journal."""
    import httpx

    rows = (
        sb.table("mail_gmail_revoke").select("id,user_id,token_sealed").limit(limit).execute().data
        or []
    )
    if not rows:
        return 0
    key = key or sealed.load_key(name=TOKEN_KEY_ENV)
    client = http or httpx.Client(timeout=gmail.TIMEOUT_S)
    for row in rows:
        try:
            token = sealed.unseal(str(row["token_sealed"]), str(row["user_id"]), key)
            refresh = token.get("refresh_token") if token.get("use") == TOKEN_USE else None
            if refresh:
                client.post(REVOKE_URL, data={"token": refresh})
        except (sealed.SealError, httpx.HTTPError):
            pass  # illisible, ou Google injoignable : effacé quand même
        sb.table("mail_gmail_revoke").delete().eq("id", row["id"]).execute()
    return len(rows)
