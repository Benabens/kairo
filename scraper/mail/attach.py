"""Le rattachement d'un message de recruteur à UNE candidature du compte (glossaire :
CONTEXT.md). Jamais par ressemblance — règle du Réseau, reprise ici.

Deux preuves, et rien d'autre :
- l'EXPÉDITEUR : le domaine de l'employeur (son nom collé, `janestreet.com` pour « Jane
  Street » ; le domaine de l'annonce quand elle est sur le site de l'employeur), ou une
  plateforme de recrutement, ou un relais connu (LinkedIn « jobs-noreply ») ;
- le NOM : la clé de l'entreprise, ou d'un alias que la personne a déclaré dans son Réseau,
  écrite en mots entiers dans le nom affiché, l'objet ou le texte.

Plateforme ou relais : il faut le nom. Domaine qui reprend seulement le DÉBUT du nom
(`citadel.com` pour « Citadel Securities ») : candidature possible, sûre seulement avec le nom.
Plusieurs candidatures chez l'employeur : l'intitulé du poste écrit dans le message départage ;
sinon le rattachement est ambigu et la personne choisit. Un message rattaché à rien n'est pas
un message de recruteur pour ce compte : il n'est ni gardé, ni lu par le modèle.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from urllib.parse import urlsplit

from mail import platforms
from mail.message import Message
from mail.text import compact, contains_words, key_of

# Le nom se cherche dans le début du texte (en-tête de la lettre, première phrase) : une
# signature ou un pied de page qui cite d'autres entreprises n'y entre pas.
NAME_WINDOW = 4000


@dataclass(frozen=True, slots=True)
class Candidate:
    """Une candidature du compte, telle que la rend `mail_candidates` (migration 155)."""

    application_id: str
    status: str
    company: str
    title: str
    url: str | None
    keys: tuple[str, ...]
    last_event_at: datetime | None = None


@dataclass(frozen=True, slots=True)
class Attachment:
    application_id: str | None  # rattachement sûr ; None = la personne choisit
    candidates: tuple[str, ...]  # les candidatures possibles (au moins une)
    company: str | None


def _employer_host(url: str | None) -> str | None:
    if not url:
        return None
    try:
        host = urlsplit(url).hostname or ""
    except ValueError:
        return None
    reg = platforms.registrable(host)
    if not reg or platforms.is_platform(host) or reg in platforms.NOT_EMPLOYER:
        return None
    return reg


def _prefixes(key: str) -> set[str]:
    """Les débuts d'un nom, mots collés : « citadel securities » → citadel, citadelsecurities."""
    words = key.split()
    return {"".join(words[:n]) for n in range(1, len(words) + 1)}


def _sender_evidence(msg: Message, c: Candidate) -> str | None:
    """'domain' (l'employeur), 'prefix' (le début de son nom), 'platform', ou None."""
    host = msg.sender_domain
    if not host:
        return None
    reg = platforms.registrable(host)
    if platforms.is_platform(host) or platforms.relays_for(host, msg.sender_local):
        return "platform"
    if reg in platforms.NOT_EMPLOYER:
        return None
    lab = compact(key_of(platforms.label(host)))
    if reg == _employer_host(c.url) or any(lab == compact(k) for k in c.keys):
        return "domain"
    if any(lab in _prefixes(k) for k in c.keys):
        return "prefix"
    return None


def attach(msg: Message, candidates: list[Candidate]) -> Attachment | None:
    """La candidature du message ; None si le message n'est pas d'un recruteur de ce compte."""
    where = key_of(" ".join([msg.display_name, msg.subject, msg.text[:NAME_WINDOW]]))
    sure: list[Candidate] = []
    maybe: list[Candidate] = []
    for c in candidates:
        evidence = _sender_evidence(msg, c)
        named = any(contains_words(where, k) for k in c.keys)
        if evidence == "domain" or (evidence in ("prefix", "platform") and named):
            sure.append(c)
        elif evidence == "prefix":
            maybe.append(c)
    if not sure and not maybe:
        return None
    pool = sure or maybe
    if sure and len(sure) > 1:
        titled = [c for c in sure if c.title and contains_words(where, key_of(c.title))]
        if len(titled) == 1:
            pool = titled
    chosen = pool[0].application_id if sure and len(pool) == 1 else None
    return Attachment(
        application_id=chosen,
        candidates=tuple(c.application_id for c in pool),
        company=pool[0].company,
    )
