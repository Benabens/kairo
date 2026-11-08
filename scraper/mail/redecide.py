"""Rejouer la décision des messages restés « à vérifier » faute de preuve de l'employeur
(`domain`) ou de lecture sûre (`reading`), avec les règles d'aujourd'hui (migration 196,
docs/MAILSYNC.md § 1 bis) — plainte de Ben du 28/10/2026 : les refus de Pinterest restaient
« domaine inconnu ».

Le worker refait ce qu'il sait refaire sans relire le message (le corps n'est jamais gardé) :
- la PREUVE de l'expéditeur, par son domaine gardé en base (`proof.of` : domaine de l'annonce,
  appliqué par la personne, officiel au dépôt, ou qui porte le nom de l'entreprise) ;
- la LECTURE, par la citation gardée en base — celle qui a été retrouvée mot pour mot dans le
  message (`read.supports`). Un message en attente pour l'une de ces deux raisons venait d'un
  expéditeur authentifié (sinon il attendrait pour « expéditeur non prouvé »).
La base décide du sort, par la décision de toujours (`mail_redecide` → `mail_decide`,
`mail_found_settle`), dans l'ordre des dates, sur l'état réel des candidatures ; annulable dans
Courrier. Rien du contenu d'un message n'est imprimé ni journalisé : des nombres.

Depuis la 200 (décision 3 de Ben du 04/11 : « plus aucun pending silencieux »), TOUS les
messages en attente sont réessayés, quelle que soit leur raison (`attempt` → `mail_retry`) :
compteur d'essais, prochain essai (15 min, 1 h, 6 h, 24 h, 72 h), puis la personne (« À vérifier »).
Le réessai clôt chaque passe de lecture (`sync.finish`, allumé par défaut, `KAIRO_MAIL_REDECIDE=0`
l'éteint) : un domaine que la personne vient d'appliquer, une carte ajoutée, vaut aussi pour les
autres e-mails de cette entreprise en attente. Sans la 200 : le rejeu de la 196, tel quel.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime

from mail import found, read
from mail.attach import Candidate, proof_for, related
from mail.text import contains_words, key_of

WHYS = ("domain", "reading")
# Les lectures qui peuvent attendre (jamais « autre ») : `read.supports` en connaît les mots.
READINGS = ("ack", "rejection", "assessment", "interview", "offer")
COLUMNS = "id,user_id,received_at,reading,quote,sender_domain,application_id,found_company,why"
# Ce que le réessai de la 200 relit d'un message en attente (jamais le corps : il n'est pas gardé).
_READ = f"{COLUMNS},subject,candidates,found_title,found_proof,platform"
RETRY_COLUMNS = f"{_READ},tries,next_try_at,title_guess"
# Une colonne absente (la 200 pas appliquée) : PostgREST le dit par ce code.
_MISSING_COLUMN = ("42703",)
PAGE = 500
# Une fonction absente de la base (196 pas appliquée) : PostgREST le dit par ces codes.
_MISSING = ("PGRST202", "42883")


@dataclass(frozen=True, slots=True)
class Item:
    """Ce que le worker remet pour un message : sa lecture et la preuve de son expéditeur."""

    id: str
    reading: str
    before: str  # la raison d'attendre, avant
    sure: bool
    why: str | None  # None, ou 'reading' (la citation ne dit toujours pas la lecture)
    proof: str | None  # preuve (`proof.KINDS`) ; None : celle, en base, d'une trouvée
    found: bool  # une candidature trouvée (sans carte)

    def payload(self) -> dict:
        return {"id": self.id, "sure": self.sure, "why": self.why, "proof": self.proof}


def missing(exc: Exception) -> bool:
    return getattr(exc, "code", None) in _MISSING or any(c in str(exc) for c in _MISSING)


class Without200(Exception):
    """Les colonnes du réessai (200) n'existent pas : la base n'a que le rejeu de la 196."""


def _no_column(exc: Exception) -> bool:
    return getattr(exc, "code", None) in _MISSING_COLUMN


def pending(sb, user_id: str | None = None) -> list[dict]:
    """Les messages en attente d'une preuve ou d'une lecture, du plus ancien au plus récent ; d'un
    compte, ou de tous (service_role)."""
    rows: list[dict] = []
    start = 0
    while True:
        query = (
            sb.table("mail_message").select(COLUMNS).eq("fate", "pending").in_("why", list(WHYS))
        )
        if user_id:
            query = query.eq("user_id", user_id)
        page = query.order("received_at").order("id").range(start, start + PAGE - 1).execute()
        got = page.data or []
        rows += got
        if len(got) < PAGE:
            return rows
        start += PAGE


def waiting(sb, user_id: str, *, due: bool) -> list[dict]:
    """TOUS les messages en attente d'un compte (200), du plus ancien au plus récent ; `due` :
    seulement ceux dont l'essai est dû (jamais ceux qui attendent la personne)."""
    rows: list[dict] = []
    start = 0
    now = datetime.now(UTC).isoformat()
    columns = RETRY_COLUMNS
    while True:
        query = (
            sb.table("mail_message").select(columns).eq("fate", "pending").eq("user_id", user_id)
        )
        if due:
            query = query.lte("next_try_at", now)
        try:
            page = query.order("received_at").order("id").range(start, start + PAGE - 1).execute()
        except Exception as exc:
            # Sans la 200 : rien n'est dû (la passe garde le rejeu de la 196) ; pour un rejeu
            # complet (`due` faux, répétition sur une copie), les messages sans leurs essais.
            if not _no_column(exc):
                raise
            if due or columns == _READ:
                raise Without200() from exc
            columns = _READ
            continue
        got = page.data or []
        rows += got
        if len(got) < PAGE:
            return rows
        start += PAGE


def attempt(
    row: dict, cands: list[Candidate], offers_of: Callable[[str, list[str]], list[dict]]
) -> dict:
    """Ce que le worker refait d'un message en attente, quelle que soit sa raison (200) — sans le
    relire : la preuve de l'expéditeur par son domaine gardé, la lecture par sa citation gardée,
    la carte dont l'intitulé est écrit dans l'objet, l'intitulé du test ou de l'objet et les alias
    de l'employeur d'une trouvée. La base décide (`mail_retry`)."""
    item: dict = {"id": str(row["id"])}
    reading = str(row.get("reading") or "")
    quote = row.get("quote")
    if reading == "assessment" and read.thanked_for_test(quote):
        item["reading"] = "other"  # un remerciement après un test : rien à appliquer
        return item
    sure = reading in READINGS and read.supports(reading, quote)
    host = str(row.get("sender_domain") or "")
    company = row.get("found_company")
    app = row.get("application_id")
    if company:
        names = found.firm_names(str(company))
        kind = found.host_kind(host, "", offers_of(str(company), names), related(cands, company))
        item |= {"sure": sure, "why": None if sure else "reading", "proof": kind, "names": names}
        if not row.get("found_title"):
            item["title"] = found.subject_title(
                row.get("subject"), str(company), platform=row.get("platform")
            )
        return item
    ids = [str(app)] if app else [str(c) for c in row.get("candidates") or []]
    cards = [c for c in cands if c.application_id in ids]
    if not app and cards:
        if len(cards) == 1:
            item["application_id"] = cards[0].application_id
        else:
            where = key_of(" ".join([str(row.get("subject") or ""), str(quote or "")]))
            titled = [c for c in cards if c.title and contains_words(where, key_of(c.title))]
            if len(titled) == 1:
                item["application_id"] = titled[0].application_id
                cards = titled
    proofs = [proof_for(host, "", c) for c in cards]
    kind = proofs[0] if proofs and all(proofs) else None
    item |= {
        "sure": sure and kind is not None,
        "why": "domain" if kind is None else (None if sure else "reading"),
        "proof": kind,
    }
    return item


def verdict(
    row: dict,
    cands: list[Candidate],
    offers_of: Callable[[str], list[dict]],
) -> Item | None:
    """Ce que les règles d'aujourd'hui disent d'un message en attente ; None : rien de neuf (pas
    de preuve, lecture toujours incertaine, carte hors des candidatures du compte)."""
    before = str(row.get("why") or "")
    reading = str(row.get("reading") or "")
    if before not in WHYS or reading not in READINGS:
        return None
    if reading == "assessment" and read.thanked_for_test(row.get("quote")):
        return None  # un remerciement après un test : lu « autre » aujourd'hui, rien à appliquer
    sure = read.supports(reading, row.get("quote"))
    host = str(row.get("sender_domain") or "")
    app, company = row.get("application_id"), row.get("found_company")
    kind = None
    if app:
        card = next((c for c in cands if c.application_id == str(app)), None)
        if card is None:
            return None
        # Une lecture en attente aussi : sa preuve est refaite, jamais supposée (revue du 28/10).
        kind = proof_for(host, "", card)
        if kind is None:
            return None
    elif company:
        if before == "domain":
            employer = related(cands, str(company))
            kind = found.host_kind(host, "", offers_of(str(company)), employer)
            if kind is None:
                return None
        # Une trouvée qui attend sa lecture a sa preuve en base (`found_proof`, 176) : la base
        # la vérifie.
    else:
        return None
    if before == "reading" and not sure:
        return None
    return Item(
        id=str(row["id"]),
        reading=reading,
        before=before,
        sure=sure,
        why=None if sure else "reading",
        proof=kind,
        found=not app,
    )


@dataclass(slots=True)
class Outcome:
    """Le rejeu d'un compte : combien attendaient, ce que le worker remet, ce que la base a
    décidé (`results` ; None : la 196 n'est pas appliquée)."""

    user_id: str
    waiting: Counter = field(default_factory=Counter)  # par raison d'attendre
    items: list[Item] = field(default_factory=list)
    results: list[dict] | None = None
    # Ce que le réessai de la 200 a remis à la base, un par message en attente.
    attempts: list[dict] = field(default_factory=list)

    @property
    def changed(self) -> int:
        """Les messages dont le sort a changé (appliqués, notés, ou en attente pour une AUTRE
        raison)."""
        if not self.results:
            return 0
        done = [r for r in self.results if not r.get("skipped")]
        return sum(1 for r in done if r.get("fate") != "pending" or r.get("why") != r.get("before"))


def retry(
    sb,
    user_id: str,
    rows: list[dict] | None = None,
    *,
    apply: bool,
    due: bool = True,
    new: list[dict] | None = None,
) -> Outcome:
    """Le réessai d'un compte (200) : tous ses messages en attente (`due` : ceux dont l'essai est
    dû), et `new` — des messages relus dans la boîte ({kind, msg}, rattrapage) — intercalés à leur
    date dans la même transaction. `apply` faux : essai à blanc (la base fait, puis défait).
    `results` None : la 200 n'est pas appliquée."""
    from mail.sync import candidates_of
    from mail.sync import offers_of as firm_offers

    try:
        rows = waiting(sb, user_id, due=due) if rows is None else rows
    except Without200:
        return Outcome(user_id=user_id)
    out = Outcome(user_id=user_id, waiting=Counter(str(r.get("why")) for r in rows))
    new = new or []
    if not rows and not new:
        out.results = []
        return out
    cands = candidates_of(sb, user_id)
    offers: dict[str, list[dict]] = {}

    def offers_of(company: str, names: list[str]) -> list[dict]:
        if company not in offers:
            offers[company] = firm_offers(sb, user_id, company, [], names=names)
        return offers[company]

    items = [attempt(r, cands, offers_of) for r in rows]
    out.attempts = items
    results: list[dict] = []
    try:
        data = (
            sb.rpc(
                "mail_retry",
                {
                    "p_user": user_id,
                    "p_items": items,
                    "p_new": new,
                    "p_dry": not apply,
                    "p_due": due,
                },
            )
            .execute()
            .data
        )
        results += list(data or [])
    except Exception as exc:
        if missing(exc):
            return out
        raise
    out.results = results
    return out


def run(sb, user_id: str, rows: list[dict] | None = None, *, apply: bool) -> Outcome:
    """Le rejeu d'un compte (196) ; `apply` faux : essai à blanc (la base fait, puis défait)."""
    from mail.sync import candidates_of

    rows = pending(sb, user_id) if rows is None else rows
    out = Outcome(user_id=user_id, waiting=Counter(str(r.get("why")) for r in rows))
    if not rows:
        out.results = []
        return out
    cands = candidates_of(sb, user_id)
    offers: dict[str, list[dict]] = {}

    def offers_of(company: str) -> list[dict]:
        if company not in offers:
            offers[company] = (
                sb.rpc("mail_offers_of", {"p_user": user_id, "p_company": company, "p_links": []})
                .execute()
                .data
                or []
            )
        return offers[company]

    out.items = [i for i in (verdict(r, cands, offers_of) for r in rows) if i is not None]
    if not out.items:
        out.results = []
        return out
    results: list[dict] = []
    try:
        for start in range(0, len(out.items), PAGE):
            chunk = out.items[start : start + PAGE]
            data = (
                sb.rpc(
                    "mail_redecide",
                    {
                        "p_user": user_id,
                        "p_items": [i.payload() for i in chunk],
                        "p_dry": not apply,
                    },
                )
                .execute()
                .data
            )
            results += list(data or [])
    except Exception as exc:
        if missing(exc):
            return out  # 196 absente : `results` reste None
        raise
    out.results = results
    return out


def settle(sb, user_id: str) -> int:
    """Le réessai en fin de passe : les messages en attente dont l'essai est dû (200) — sans elle,
    le rejeu de la 196. Rend le nombre de messages dont le sort a changé. Une erreur remonte ;
    `sync.finish` l'attrape, la passe n'échoue jamais pour lui."""
    try:
        out = retry(sb, user_id, apply=True, due=True)
    except Exception as exc:
        if not missing(exc):
            raise
        out = Outcome(user_id=user_id)
    if out.results is None:
        return run(sb, user_id, apply=True).changed
    return out.changed
