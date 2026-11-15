"""Une passe de lecture d'une boîte pour UN compte : ses candidatures, les messages de recruteurs
reçus depuis la dernière passe, la lecture de chacun, et `mail_record`.

Un message qui ne se rattache à aucune candidature est TROUVÉ quand il peut en parler
(migration 176, `found.candidate`) : le modèle recopie employeur et intitulé, le code les
vérifie, `mail_discover` rattache, crée ou laisse « à vérifier ». Sinon — ou sans la 176 — il
n'est ni lu par le modèle ni gardé : il est oublié dès la passe finie. Le même chemin sert toutes
les sources (boîte Gmail lue depuis le Mac, adresse de suivi lue par le worker). Un message déjà
en base (même empreinte) ne repart pas au modèle. Rien du contenu d'un message n'est imprimé ni
journalisé : seulement des nombres.

Gmail (bug du 22/10) : la boîte rend d'abord les EN-TÊTES de chaque message (20 unités de quota) ;
le message entier (60) n'est demandé qu'à celui qui peut se rattacher à une candidature ou en
parler — décision prise sur l'expéditeur et l'objet seuls, la même qu'avec le message entier —,
et seulement jusqu'à la limite de lectures de la passe.
"""

from __future__ import annotations

import os
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from datetime import datetime, timedelta

from mail import found, gmail, proof, read
from mail.attach import Attachment, Candidate, attach, could_attach, related
from mail.message import Message
from mail.record import found_payload, payload
from scoring.routing import BackendUnavailable, RoutingError

# Lectures par le modèle au plus par passe : le reste attend la suivante (le curseur s'arrête
# au dernier message lu).
LIMIT = 40


@dataclass(slots=True)
class Report:
    fetched: int = 0
    skipped: int = 0  # pas des messages de recruteurs (jamais lus par le modèle)
    already: int = 0
    read: int = 0
    recorded: int = 0
    failed: int = 0
    # Candidatures trouvées (176) : lues comme telles, dont sûres (créées seules sauf si la même
    # est déjà là), dont créées par la base ; les autres attendent la personne dans Courrier.
    found: int = 0
    found_sure: int = 0
    created: int = 0
    stopped: bool = False
    # Arrêtée parce que Gmail limitait encore le débit après toutes les attentes.
    throttled: bool = False
    # Messages en attente dont le rejeu de fin de passe a changé le sort (196, `redecide`).
    redecided: int = 0
    cursor: datetime | None = None
    error: str | None = None
    done: list[Message] = field(default_factory=list)


def candidates_of(sb, user_id: str) -> list[Candidate]:
    """Les candidatures du compte (`mail_candidates`), avec ce que le dépôt sait de leur
    entreprise : ses domaines officiels au dépôt (`proof.index`)."""
    rows = sb.rpc("mail_candidates", {"p_user": user_id}).execute().data or []
    repo = proof.index()
    out = []
    for r in rows:
        last = r.get("last_event_at")
        keys = tuple(k for k in r.get("keys") or [] if k)
        out.append(
            Candidate(
                application_id=str(r["application_id"]),
                status=str(r.get("status") or ""),
                company=str(r.get("company") or ""),
                title=str(r.get("title") or ""),
                url=r.get("url"),
                keys=keys,
                domains=tuple(d for d in r.get("domains") or [] if d),
                last_event_at=datetime.fromisoformat(last) if isinstance(last, str) else None,
                official=tuple(sorted(repo.official_of(keys))),
                names=tuple(sorted(repo.names_of(keys))),
                senders=tuple(str(a).strip().lower() for a in r.get("senders") or [] if a),
            )
        )
    return [c for c in out if c.keys or c.senders]


def _already(sb, user_id: str, channel: str, keys: list[str]) -> set[str]:
    seen: set[str] = set()
    for i in range(0, len(keys), 100):
        chunk = keys[i : i + 100]
        rows = (
            sb.table("mail_message")
            .select("message_key")
            .eq("user_id", user_id)
            .eq("channel", channel)
            .in_("message_key", chunk)
            .execute()
            .data
            or []
        )
        seen |= {r["message_key"] for r in rows}
    return seen


# Une fonction absente de la base (migration pas appliquée) : PostgREST le dit par ces codes.
_MISSING = ("PGRST202", "42883")


def discovery_on(sb, user_id: str) -> bool:
    """La 176 est-elle appliquée ? Sans elle, un message rattaché à rien reste oublié. Toute
    autre erreur (réseau, base) remonte : la passe échoue en le disant, la découverte ne
    s'éteint pas en silence."""
    try:
        sb.rpc("mail_offers_of", {"p_user": user_id, "p_company": "", "p_links": []}).execute()
    except Exception as exc:
        if getattr(exc, "code", None) in _MISSING or any(c in str(exc) for c in _MISSING):
            return False
        raise
    return True


def retry_on(sb, user_id: str) -> bool:
    """La 200 est-elle appliquée (réessai, alias du catalogue, intitulé deviné) ? Sans elle, aucun
    intitulé deviné ne part : l'ancienne base créerait la carte sans la marquer « à confirmer ».
    Un compte sans accès (42501) l'a aussi : rien ne se créera pour lui de toute façon."""
    try:
        sb.rpc(
            "mail_retry", {"p_user": user_id, "p_items": [], "p_new": [], "p_dry": True}
        ).execute()
    except Exception as exc:
        if getattr(exc, "code", None) in _MISSING or any(c in str(exc) for c in _MISSING):
            return False
        if getattr(exc, "code", None) == "42501":
            return True
        raise
    return True


def offers_of(sb, user_id: str, company: str, links: list[str], *, names: list[str]) -> list[dict]:
    """Les offres que le compte voit chez l'employeur cité — sous les noms de sa firme au
    catalogue quand la 200 est là (`mail_firm_offers`), sinon sous le seul nom cité (176)."""
    if names:
        try:
            return (
                sb.rpc(
                    "mail_firm_offers",
                    {"p_user": user_id, "p_company": company, "p_links": links, "p_names": names},
                )
                .execute()
                .data
                or []
            )
        except Exception as exc:
            if not (getattr(exc, "code", None) in _MISSING or any(c in str(exc) for c in _MISSING)):
                raise
    return (
        sb.rpc("mail_offers_of", {"p_user": user_id, "p_company": company, "p_links": links})
        .execute()
        .data
        or []
    )


def fetch(
    box, cands: list[Candidate], since: datetime, until: datetime | None = None, *, found: bool
) -> list[Message]:
    """Les messages des requêtes, du plus ancien au plus récent, réduits à leurs en-têtes : à
    passer à `read_all` avec `load=loader(box)`."""
    ids: list[str] = []
    for q in gmail.queries(cands, since, until, found=found):
        ids += [i for i in box.list_ids(q) if i not in ids]
    return sorted((box.head(i) for i in ids), key=lambda m: m.received_at)


def loader(box) -> Callable[[Message], Message]:
    """Le message entier d'un en-tête rendu par `fetch`."""
    return lambda head: box.get(head.ref)


def throttle(report: Report, exc: gmail.RateLimited) -> None:
    """Gmail limite encore le débit après toutes les attentes : la passe s'arrête en le disant,
    ce qui est lu reste lu et le curseur reste où il en est ; jamais « reconnecter »."""
    report.stopped = report.throttled = True
    report.error = str(exc)


def _done(report: Report, m: Message) -> None:
    report.cursor = m.received_at
    report.done.append(m)


def _first(data) -> dict:
    row = data[0] if isinstance(data, list) and data else data
    return row if isinstance(row, dict) else {}


def _discover(
    sb,
    user_id: str,
    m: Message,
    hit: read.Found,
    report: Report,
    *,
    dry_run: bool,
    cands: list[Candidate],
    attached: Attachment | None = None,
    guess: bool = False,
    collect: list[dict] | None = None,
) -> bool:
    """Remet une candidature trouvée à la base. Vrai si une carte a été créée ou rejointe (les
    candidatures du compte sont alors à relire). `attached` : le rattachement du message, dont la
    preuve vaut pour cet employeur (domaine connu de la personne, officiel…). `guess` (200) :
    l'intitulé n'est pas écrit, celui du test ou l'objet le remplace, « à confirmer »."""
    names = found.firm_names(hit.company) if guess else []
    offers = offers_of(sb, user_id, hit.company or "", list(m.links)[:30], names=names)
    kind = found.proof_kind(m, offers, related(cands, hit.company)) or (
        attached.proof if attached is not None and attached.trusted else None
    )
    guessed = guess and not hit.title
    if guessed:
        hit = replace(
            hit, title=found.subject_title(m.subject, hit.company, platform=hit.reading.platform)
        )
    offer = None if guessed else found.offer_of(hit.title, offers)
    report.found += 1
    if hit.reading.sure and kind and hit.title and hit.reading.reading != "offer":
        report.found_sure += 1
    msg = found_payload(m, hit, offer=offer, proof=kind)
    if guess:
        msg |= {"found_names": names, "title_guess": guessed}
    if collect is not None:
        collect.append({"kind": "discover", "msg": msg})
        return False
    if dry_run:
        return False
    row = _first(sb.rpc("mail_discover", {"p_user": user_id, "p_msg": msg}).execute().data)
    report.recorded += 1
    if row.get("created_application"):
        report.created += 1
    return bool(row.get("application_id"))


def _record(
    sb,
    user_id: str,
    m: Message,
    attachment: Attachment,
    reading,
    report: Report,
    *,
    dry_run: bool,
    collect: list[dict] | None = None,
) -> None:
    if collect is not None:
        collect.append({"kind": "record", "msg": payload(m, attachment, reading)})
    elif not dry_run:
        sb.rpc(
            "mail_record", {"p_user": user_id, "p_msg": payload(m, attachment, reading)}
        ).execute()
        report.recorded += 1


def _on_card(attachment: Attachment, cands: list[Candidate], title: str) -> Attachment | None:
    """Le message parle-t-il d'une des candidatures possibles ? Celle(s) dont l'intitulé est le
    poste cité ; None : d'aucune — un autre poste chez cet employeur."""
    by_id = {c.application_id: c for c in cands}
    same = [
        i for i in attachment.candidates if i in by_id and found.same_post(title, by_id[i].title)
    ]
    if not same:
        return None
    return replace(
        attachment,
        application_id=same[0] if len(same) == 1 else None,
        candidates=tuple(same),
        titled=len(same) == 1,
    )


def read_all(
    sb,
    model,
    user_id: str,
    cands: list[Candidate],
    messages: list[Message],
    report: Report,
    *,
    channel: str,
    limit: int = LIMIT,
    dry_run: bool = False,
    unavailable: str = "Claude indisponible : lecture reportée à la prochaine passe",
    discover: bool = False,
    seen: set[str] | None = None,
    load: Callable[[Message], Message] | None = None,
    guess: bool | None = None,
    collect: list[dict] | None = None,
) -> Report:
    """Lit des messages déjà récupérés, du plus ancien au plus récent. `report.done` : ceux
    dont on a fini (lus, déjà lus, hors candidatures, illisibles) — pas ceux laissés pour la
    passe suivante (limite atteinte, Claude ou Gmail indisponible). `seen` : des empreintes déjà
    lues par un rattrapage interrompu, qui ne repartent pas au modèle.

    `load` : les messages ne sont que des en-têtes (`fetch`). Celui que rien ne peut rattacher
    (`could_attach`) et qui ne peut pas parler d'une candidature (`found.candidate`) est écarté
    sur ses en-têtes : ces deux règles ne lisent que l'expéditeur et l'objet. Les autres sont
    lus en entier juste avant leur lecture, dans la limite.

    Avec `discover` (176), trois chemins :
    - rattaché à une candidature dont l'intitulé est écrit dans le message : lu pour elle (155) ;
    - rattaché sans que l'intitulé le confirme (une seule carte chez l'employeur, ou plusieurs) :
      lu avec l'intitulé cité ; le poste d'une des cartes → elle ; un autre poste → trouvé
      (`mail_discover` : la même candidature, sinon « à vérifier », jamais créée seule) ; pas
      d'intitulé écrit → comme avant ;
    - rattaché à rien mais il peut parler d'une candidature : trouvé.
    `cands` est relu quand une carte naît ou est rejointe, pour que le message suivant s'y
    rattache.

    `guess` (200, décision de Ben du 04/11) : une candidature trouvée chez un employeur prouvé
    sans intitulé écrit part quand même, avec celui du test ou l'objet (« à confirmer »), et sous
    les noms de sa firme au catalogue ; None : selon que la 200 est appliquée.

    `collect` (rejeu d'un compte, `mail_replay.py`) : rien n'est écrit, chaque message lu y est
    remis tel que la passe l'aurait envoyé ({kind: record | discover, msg}) — la base le décidera
    avec les messages en attente, dans l'ordre des dates (`mail_retry`)."""
    report.fetched += len(messages)
    if guess is None:
        guess = discover and bool(messages) and retry_on(sb, user_id)
    known = _already(sb, user_id, channel, [m.key for m in messages]) | (seen or set())
    for m in messages:
        if m.key in known:
            report.already += 1
            _done(report, m)
            continue
        if load is not None:
            if not (could_attach(m, cands) or (discover and found.candidate(m))):
                report.skipped += 1
                _done(report, m)
                continue
            if report.read >= limit:
                break
            try:
                head, m = m, load(m)
            except gmail.RateLimited as exc:
                throttle(report, exc)
                break
            # Le même message, si ses en-têtes entiers donnent une autre empreinte.
            if m.key != head.key and (m.key in known or _already(sb, user_id, channel, [m.key])):
                report.already += 1
                _done(report, m)
                continue
        attachment = attach(m, cands)
        if attachment is None and not (discover and found.candidate(m)):
            report.skipped += 1
            _done(report, m)
            continue
        if report.read >= limit:
            break
        # Une demande à un labo (211) ne passe jamais par la découverte : sa réponse est à elle.
        lab = attachment is not None and any(
            c.senders for c in cands if c.application_id in attachment.candidates
        )
        by_title = attachment is None or (discover and not attachment.titled and not lab)
        try:
            hit = read.find(model, m) if by_title else read.read(model, m, attachment)
        except (BackendUnavailable, RoutingError):
            report.stopped = True
            report.error = unavailable
            break
        except Exception:  # noqa: BLE001 — réponse hors contrat : le message est compté, pas relu
            report.read += 1
            report.failed += 1
            _done(report, m)
            continue
        report.read += 1
        try:
            if not by_title:
                _record(sb, user_id, m, attachment, hit, report, dry_run=dry_run, collect=collect)
            elif attachment is not None and (hit.reading.reading == "other" or not hit.title):
                _record(
                    sb,
                    user_id,
                    m,
                    attachment,
                    hit.reading,
                    report,
                    dry_run=dry_run,
                    collect=collect,
                )
            elif attachment is not None and (mine := _on_card(attachment, cands, hit.title)):
                _record(sb, user_id, m, mine, hit.reading, report, dry_run=dry_run, collect=collect)
            elif hit.company and hit.reading.reading != "other":
                if _discover(
                    sb,
                    user_id,
                    m,
                    hit,
                    report,
                    dry_run=dry_run,
                    cands=cands,
                    attached=attachment,
                    guess=guess,
                    collect=collect,
                ):
                    cands[:] = candidates_of(sb, user_id)
            elif attachment is not None:
                _record(
                    sb,
                    user_id,
                    m,
                    attachment,
                    hit.reading,
                    report,
                    dry_run=dry_run,
                    collect=collect,
                )
        except Exception:  # noqa: BLE001 — la base refuse ce message : compté, la passe continue
            report.failed += 1
        _done(report, m)
    return report


# Le rattrapage avance par semaines : une semaine finie est un point de reprise.
WEEK = timedelta(days=7)


@dataclass(slots=True)
class Backfill:
    """Où en est un rattrapage : la semaine à reprendre, les empreintes déjà lues de cette
    semaine (un message lu sans rien garder ne repart pas au modèle), et s'il est fini."""

    until: datetime
    seen: set[str] = field(default_factory=set)
    done: bool = False


def backfill_weeks(
    sb,
    box,
    model,
    user_id: str,
    report: Report,
    state: Backfill,
    *,
    now: datetime,
    channel: str,
    limit: int,
    dry_run: bool = False,
    unavailable: str = "Claude indisponible : rattrapage interrompu",
    on_week=None,
) -> Backfill:
    """Relit la boîte semaine par semaine depuis `state.until`, du plus ancien au plus récent,
    avec les règles d'une passe (candidatures trouvées comprises). Ne touche pas au curseur des
    passes régulières. `on_week(state)` est appelé après chaque semaine finie (point de reprise).
    Rend où il s'est arrêté : la limite de lectures atteinte ou Claude indisponible."""
    discover = discovery_on(sb, user_id)
    a, seen = state.until, set(state.seen)
    while a < now:
        b = min(a + WEEK, now)
        cands = candidates_of(sb, user_id)
        try:
            messages = fetch(box, cands, a, b, found=discover)
        except gmail.RateLimited as exc:
            throttle(report, exc)
            return Backfill(until=a, seen=seen)
        before = len(report.done)
        read_all(
            sb,
            model,
            user_id,
            cands,
            messages,
            report,
            channel=channel,
            limit=limit,
            dry_run=dry_run,
            discover=discover,
            seen=seen,
            unavailable=unavailable,
            load=loader(box),
        )
        read_now = {m.key for m in report.done[before:]}
        if report.stopped or len(read_now) < len(messages):
            return Backfill(until=a, seen=seen | read_now)
        a, seen = b, set()
        if on_week is not None:
            on_week(Backfill(until=a))
    return Backfill(until=a, done=True)


# Le réessai en fin de passe (200, décision 3 de Ben du 04/11) : ALLUMÉ par défaut — chaque
# e-mail en attente dont l'essai est dû est repris par la décision de toujours, annulable ;
# `0` l'éteint (interrupteur d'urgence).
REDECIDE_ENV = "KAIRO_MAIL_REDECIDE"


def _settle(sb, user_id: str, report: Report) -> None:
    """Le réessai des messages en attente (200 ; 196 sans elle) : un domaine que la personne
    vient d'appliquer, une carte ajoutée ou une règle plus récente tranchent aussi ceux d'avant.
    Jamais il ne fait échouer la passe."""
    from mail import redecide

    if os.environ.get(REDECIDE_ENV, "1") == "0":
        return
    try:
        report.redecided = redecide.settle(sb, user_id)
    except Exception as exc:  # noqa: BLE001 — dit au journal de la passe, réessayé à la suivante
        # 42501 : compte sans accès (paywall) — rien à rejouer pour lui, rien à dire.
        if getattr(exc, "code", None) != "42501" and not report.error:
            report.error = "E-mails en attente non rejoués : réessai à la prochaine passe"


def finish(sb, user_id: str, channel: str, report: Report, *, dry_run: bool = False) -> Report:
    """Rejoue les messages en attente qu'une règle tranche désormais, puis note la passe
    (`mail_seen`) : jusqu'où, et la dernière erreur en clair."""
    if report.failed and not report.error:
        s = "s" if report.failed > 1 else ""
        report.error = f"{report.failed} message{s} non lu{s} (réponse du modèle illisible)"
    if not dry_run:
        _settle(sb, user_id, report)
        sb.rpc(
            "mail_seen",
            {
                "p_user": user_id,
                "p_channel": channel,
                "p_cursor": report.cursor.isoformat() if report.cursor else None,
                "p_error": report.error,
            },
        ).execute()
    return report


def run(
    sb,
    box,
    model,
    user_id: str,
    *,
    since: datetime,
    limit: int = LIMIT,
    channel: str = "gmail",
    dry_run: bool = False,
) -> Report:
    """Une passe sur la boîte Gmail du propriétaire."""
    report = Report()
    cands = candidates_of(sb, user_id)
    discover = discovery_on(sb, user_id)
    if cands or discover:
        try:
            messages = fetch(box, cands, since, found=discover)
        except gmail.RateLimited as exc:
            throttle(report, exc)
            return finish(sb, user_id, channel, report, dry_run=dry_run)
        read_all(
            sb,
            model,
            user_id,
            cands,
            messages,
            report,
            channel=channel,
            limit=limit,
            dry_run=dry_run,
            unavailable="Claude indisponible sur ce Mac : lecture reportée à la prochaine passe",
            discover=discover,
            load=loader(box),
        )
    return finish(sb, user_id, channel, report, dry_run=dry_run)
