"""Rejouer le courrier d'UN compte avec les règles d'aujourd'hui (migrations 200 et 207,
briefs « mail-pending » du 04/11 et « courrier-acks » du 08/11, docs/MAILSYNC.md § 1 ter) :

1. relire sa boîte Gmail connectée, semaine par semaine, depuis le début de son rattrapage (ou
   `--since`) — les messages que les anciens filtres écartaient (Oracle HCM, objets « your job
   application »…) et les fenêtres que rien n'avait relues (`connect.missing_windows`), dans le
   budget Gmail (`gmail.Mailbox`, docs/MAIL-CONNECT.md § 8) ; un message déjà en base n'est jamais
   relu par le modèle ;
2. réessayer TOUS ses e-mails en attente, quelle que soit leur raison ;
3. le tout remis à la base en UNE fois (`mail_retry`), dans l'ordre des dates : un accusé relu fait
   partir la carte, le test en attente qui suit s'y rattache.

  uv run python mail_replay.py --user <id> --dry-run [--since AAAA-MM-JJ] [--details]
  uv run python mail_replay.py --user <id> --apply

L'essai à blanc lit la boîte et le modèle, puis la base fait tout et le défait (point de
sauvegarde) : rien n'est écrit. Il garde ce qu'il a lu dans `~/.config/kairo/mail-replay-<x>.json`
(0600, hors du dépôt, ce que la base garderait : objet, citation, jamais le corps) ; `--apply`
applique CE plan s'il a moins de 24 h (sinon il relit) — ce qui a été vu à blanc est ce qui
s'applique — puis l'efface. Annulable dans Courrier, comme toujours ; idempotent.

N'imprime que des nombres ; `--details` (le propriétaire seulement, dans son terminal) dit aussi
l'employeur et le sort de chaque e-mail qui change. Service_role (scraper/.env) ; la boîte est
lue par le jeton scellé de « Connecter Gmail » (KAIRO_MAIL_TOKEN_KEY, GOOGLE_MAIL_CLIENT_*).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import time
from collections import Counter
from datetime import UTC, date, datetime
from datetime import time as dtime
from pathlib import Path

import db
from mail import connect, gmail, redecide, sync
from scoring import routing

PLAN_DIR = Path.home() / ".config" / "kairo"
# Répétition (`--rehearse-db`) : ces fonctions de la 200 tournent sur une COPIE locale de la base ;
# tout le reste est lu en prod, sans rien y écrire.
REHEARSED = ("mail_retry", "mail_firm_offers")


class Rehearsal:
    """Le client Supabase de la prod, sauf les fonctions de la 200, appelées sur une copie locale
    (Postgres de répétition, `tests/pg/embedded.sh` + les données du compte) : l'essai à blanc
    d'avant la migration, quand elle n'est pas encore en prod."""

    def __init__(self, sb, url: str) -> None:
        import psycopg

        self.sb = sb
        self.conn = psycopg.connect(url, autocommit=True)

    def __getattr__(self, name):
        return getattr(self.sb, name)

    def rpc(self, name: str, params: dict | None = None):
        if name not in REHEARSED:
            return self.sb.rpc(name, params)
        p = params or {}
        with self.conn.cursor() as cur:
            cur.execute("set role service_role")
            cur.execute(
                "select set_config('request.jwt.claims', '{\"role\":\"service_role\"}', false)"
            )
            if name == "mail_retry":
                cur.execute(
                    "select public.mail_retry(%s, %s::jsonb, %s::jsonb, %s, %s)",
                    (
                        p["p_user"],
                        json.dumps(p.get("p_items", [])),
                        json.dumps(p.get("p_new", [])),
                        p.get("p_dry", True),
                        p.get("p_due", True),
                    ),
                )
                data = cur.fetchone()[0]
            else:
                cur.execute(
                    "select to_jsonb(o) from public.mail_firm_offers(%s, %s, %s, %s) o",
                    (p["p_user"], p["p_company"], p.get("p_links") or [], p.get("p_names") or []),
                )
                data = [r[0] for r in cur.fetchall()]
            cur.execute("reset role")
        return type("Q", (), {"execute": lambda _self: type("R", (), {"data": data})()})()


PLAN_TTL_S = 24 * 3600
# `mail_retry` reprend 500 messages relus au plus en une fois.
MAX_NEW = 500


def plan_path(user_id: str) -> Path:
    return PLAN_DIR / f"mail-replay-{hashlib.sha256(user_id.encode()).hexdigest()[:8]}.json"


def save_plan(path: Path, user_id: str, new: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    body = json.dumps({"user": user_id, "at": time.time(), "new": new})
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as handle:
        handle.write(body)


def load_plan(path: Path, user_id: str) -> list[dict] | None:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if data.get("user") != user_id or time.time() - float(data.get("at") or 0) > PLAN_TTL_S:
        return None
    return list(data.get("new") or [])


def reread(sb, box, model, user_id: str, since: datetime, now: datetime, *, limit: int):
    """Relit la boîte de `since` à `now`, semaine par semaine, sans rien écrire : les messages
    lus, tels que la passe les aurait remis à la base."""
    report = sync.Report()
    new: list[dict] = []
    discover = sync.discovery_on(sb, user_id)
    a = since
    while a < now and not report.stopped:
        b = min(a + sync.WEEK, now)
        cands = sync.candidates_of(sb, user_id)
        try:
            messages = sync.fetch(box, cands, a, b, found=discover)
        except gmail.RateLimited as exc:
            sync.throttle(report, exc)
            break
        sync.read_all(
            sb,
            model,
            user_id,
            cands,
            messages,
            report,
            channel=connect.CHANNEL,
            limit=limit,
            discover=discover,
            load=sync.loader(box),
            unavailable="Claude indisponible : rejeu interrompu",
            collect=new,
        )
        a = b
    return report, new


def _counts(counter: Counter) -> str:
    return ", ".join(f"{k} {n}" for k, n in sorted(counter.items(), key=lambda kv: (-kv[1], kv[0])))


def _sort(r: dict) -> str:
    if r.get("error"):
        return f"erreur {r['error']}"
    fate = str(r.get("fate"))
    return f"{fate} ({r.get('why')})" if fate == "pending" else fate


def report_lines(
    out: redecide.Outcome, new: list[dict], read: sync.Report | None, *, apply: bool, details: dict
) -> list[str]:
    lines: list[str] = []
    if read is not None:
        lines.append(
            f"boîte : {read.fetched} listés, {read.already} déjà en base, {read.skipped} hors "
            f"candidatures, {read.read} lus par le modèle, {len(new)} à remettre à la base"
            + (f" — arrêt : {read.error}" if read.stopped and read.error else "")
        )
    lines.append(f"en attente avant : {sum(out.waiting.values())} ({_counts(out.waiting)})")
    if out.results is None:
        lines.append("migration 200 absente : rien n'a été décidé")
        return lines
    done = [r for r in out.results if not r.get("skipped")]
    olds = [r for r in done if not r.get("new")]
    news = [r for r in done if r.get("new")]
    lines.append(f"e-mails en attente, après : {_counts(Counter(_sort(r) for r in olds))}")
    moved = Counter(f"{r.get('before')} → {_sort(r)}" for r in olds)
    lines.append(f"  passages : {_counts(moved)}")
    if news:
        lines.append(f"e-mails relus, sort : {_counts(Counter(_sort(r) for r in news))}")
    created = sum(1 for r in done if r.get("created_application"))
    if created:
        lines.append(f"cartes créées : {created}")
    left = [r for r in olds + news if r.get("fate") == "pending"]
    retrying = sum(1 for r in left if r.get("next_try_at"))
    lines.append(
        f"restent en attente : {len(left)} (Kairo réessaie : {retrying} ; à vérifier par la "
        f"personne : {len(left) - retrying})"
    )
    lines.append("appliqué (annulable dans Courrier)" if apply else "essai à blanc : rien écrit")
    if details:
        lines.append("détail (propriétaire) :")
        for r in done:
            who = details.get(str(r.get("id"))) or details.get(str(r.get("message_key"))) or "?"
            what = "relu" if r.get("new") else f"attendait ({r.get('before')})"
            lines.append(f"  · {who} — {r.get('reading') or ''} — {what} → {_sort(r)}")
    return lines


def _details(sb, user_id: str, rows: list[dict], new: list[dict]) -> dict:
    """L'employeur de chaque message (propriétaire seulement) : celui cité, ou celui de sa carte."""
    cards = {c.application_id: c.company for c in sync.candidates_of(sb, user_id)}
    out: dict[str, str] = {}
    for r in rows:
        app = r.get("application_id") or next(iter(r.get("candidates") or []), None)
        name = r.get("found_company") or cards.get(str(app)) or r.get("sender_domain") or "?"
        out[str(r["id"])] = f"{name} · {(r.get('received_at') or '')[:10]}"
    for n in new:
        m = n["msg"]
        app = m.get("application_id") or next(iter(m.get("candidates") or []), None)
        name = m.get("found_company") or cards.get(str(app)) or m.get("sender_domain") or "?"
        out[str(m["message_key"]).lower()] = f"{name} · {(m.get('received_at') or '')[:10]}"
    return out


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--dry-run", action="store_true", help="dire ce qui changerait")
    mode.add_argument("--apply", action="store_true", help="appliquer")
    parser.add_argument("--user", required=True, help="le compte (identifiant)")
    parser.add_argument("--since", type=date.fromisoformat, help="relire depuis (AAAA-MM-JJ)")
    parser.add_argument("--limit", type=int, default=400, help="lectures par le modèle au plus")
    parser.add_argument("--no-mailbox", action="store_true", help="réessayer sans relire la boîte")
    parser.add_argument("--fresh", action="store_true", help="relire même si un plan existe")
    parser.add_argument(
        "--reuse-plan", action="store_true", help="essai à blanc sur le plan déjà lu (24 h)"
    )
    parser.add_argument("--details", action="store_true", help="employeurs (propriétaire seul)")
    parser.add_argument(
        "--rehearse-db", help="essai à blanc : décider sur cette copie locale (200 pas en prod)"
    )
    args = parser.parse_args(argv)
    if args.rehearse_db and args.apply:
        print("--rehearse-db : essai à blanc seulement")
        return 2

    sb = db.get_client()
    if args.rehearse_db:
        sb = Rehearsal(sb, args.rehearse_db)
    owner = db.owner_id(sb)
    user = args.user
    if args.details and user != owner:
        print("--details : réservé au compte du propriétaire")
        return 2
    path = plan_path(user)
    reuse = args.reuse_plan or (args.apply and not args.fresh)
    new: list[dict] | None = load_plan(path, user) if reuse else None
    read: sync.Report | None = None
    if new is None and not args.no_mailbox:
        account = connect.account_of(sb, user)
        if account is None:
            print("Aucune boîte Gmail connectée (ou pas d'accès) : réessai seulement.")
            new = []
        else:
            now = datetime.now(UTC)
            start = account.backfill_since or (account.connected_at - connect.FIRST_PASS).date()
            since = datetime.combine(args.since or start, dtime.min, tzinfo=UTC)
            for a, b in connect.missing_windows(sb, account):
                print(
                    f"fenêtre jamais relue : {a:%Y-%m-%d %H:%M} → {b:%Y-%m-%d %H:%M} UTC"
                    + (" (comprise dans la relecture)" if a >= since else "")
                )
            token = connect.token_of(account, connect.sealed.load_key(name=connect.TOKEN_KEY_ENV))
            box = gmail.Mailbox(token, connect.web_client())
            rows = sb.table("kairo_users").select("email").eq("id", user).execute().data
            email = rows[0]["email"] if rows else None
            model = routing.resolve_for_user(email, failure_mode="none").client
            read, new = reread(sb, box, model, user, since, now, limit=args.limit)
            print(f"Gmail : {box.usage()}")
            # Ce qui a été lu est gardé AVANT la décision : `--apply` (ou `--reuse-plan`) s'en sert.
            save_plan(path, user, new)
    new = new or []
    if len(new) > MAX_NEW:
        print(f"{len(new)} messages relus : plus de {MAX_NEW}, relance avec un --since plus récent")
        return 2
    try:
        rows = redecide.waiting(sb, user, due=False)
    except redecide.Without200:
        rows = []
    details = _details(sb, user, rows, new) if args.details else {}
    out = redecide.retry(sb, user, rows, apply=args.apply, due=False, new=new)
    print("\n".join(report_lines(out, new, read, apply=args.apply, details=details)))
    if args.dry_run:
        print(f"plan gardé pour --apply (24 h) : {path}")
    elif out.results is not None:
        path.unlink(missing_ok=True)
    return 0 if out.results is not None else 1


if __name__ == "__main__":
    sys.exit(main())
