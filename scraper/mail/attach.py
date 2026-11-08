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

Rattacher n'est pas PROUVER (revue de sécurité du 20/10) : un domaine qui reprend le nom
(`janestreet.careers`, que n'importe qui peut enregistrer) dit de quelle candidature il s'agit,
pas que l'employeur écrit. Prouvé (`trusted`, `mail/proof.py`, élargi le 28/10) : une
plateforme ou un relais, le domaine de l'annonce, un domaine que la personne a déjà appliqué
pour cette entreprise (`domains`, rendu par `mail_candidates`), un domaine officiel du dépôt, ou
un domaine dont le libellé EST le nom de l'entreprise (pinterest.com). Sinon l'effet attend la
personne (« domaine inconnu »).
Plusieurs candidatures chez l'employeur : l'intitulé du poste écrit dans le message départage ;
sinon le rattachement est ambigu et la personne choisit. Un message rattaché à rien n'est pas
un message de recruteur pour ce compte : il n'est ni gardé, ni lu par le modèle.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime
from urllib.parse import unquote, urlsplit

from mail import platforms, proof
from mail.message import Message
from mail.text import compact, contains_words, key_of

# Le nom se cherche dans le début du texte (en-tête de la lettre, première phrase) : une
# signature ou un pied de page qui cite d'autres entreprises n'y entre pas.
NAME_WINDOW = 4000
_POSTING_ID = re.compile(
    r"(?i)\b(?:job\s*(?:id|number|no\.?|#)|req(?:uisition)?\s*"
    r"(?:id|number|no\.?|#)?|id)\s*[:#-]?\s*([a-z0-9][a-z0-9._-]{3,})\b"
    r"|\b(jr\d{5,})\b"
)


def _posting_ids(text: str) -> set[str]:
    return {next(g for g in m.groups() if g).lower() for m in _POSTING_ID.finditer(text or "")}


def _url_has_id(url: str | None, wanted: set[str]) -> bool:
    if not url or not wanted:
        return False
    try:
        haystack = unquote(urlsplit(url).path + "?" + urlsplit(url).query).lower()
    except ValueError:
        return False
    return any(
        re.search(rf"(?<![a-z0-9]){re.escape(value)}(?![a-z0-9])", haystack)
        for value in wanted
    )


@dataclass(frozen=True, slots=True)
class Candidate:
    """Une candidature du compte, telle que la rend `mail_candidates` (migration 155)."""

    application_id: str
    status: str
    company: str
    title: str
    url: str | None
    keys: tuple[str, ...]
    # Domaines connus de l'entreprise : ceux des e-mails que la personne a appliqués elle-même.
    domains: tuple[str, ...] = ()
    last_event_at: datetime | None = None
    # Les domaines officiels de l'entreprise au dépôt (`proof.index`, sous tous les noms de sa
    # firme dans `top_firms.yaml`) — pour la PREUVE seulement, jamais pour rattacher.
    official: tuple[str, ...] = ()
    # Les noms qui la RECONNAISSENT dans un message (rattacher, retrouver ses cartes) : ses clés et
    # les alias explicites de sa firme au catalogue (`top_firms.yaml`, décision de Ben du 04/11 :
    # « JPMorgan Chase & Co. » est JPMorganChase). Jamais pour prouver un domaine (`name` ne lit
    # que `keys`) : `hrt.com` ne prouve pas Hudson River Trading.
    names: tuple[str, ...] = ()
    # Demande à un labo (211) : les adresses EXACTES que la personne a saisies. Non vide, elles
    # sont la seule preuve admise — ni le domaine ni le nom de l'université.
    senders: tuple[str, ...] = ()

    @property
    def known_as(self) -> tuple[str, ...]:
        return self.names or self.keys


@dataclass(frozen=True, slots=True)
class Attachment:
    application_id: str | None  # rattachement sûr ; None = la personne choisit
    candidates: tuple[str, ...]  # les candidatures possibles (au moins une)
    company: str | None
    # L'expéditeur est-il PROUVÉ pour cet employeur (plateforme, annonce, domaine connu) ?
    trusted: bool = False
    # L'intitulé de la candidature choisie est-il écrit dans le message ? Sinon, une seule
    # candidature chez l'employeur ne prouve pas que le message parle d'ELLE (un autre poste ?).
    titled: bool = False
    # La preuve (`proof.KINDS`) quand l'expéditeur est prouvé ; gardée en base pour l'audit.
    proof: str | None = None


@dataclass(frozen=True, slots=True)
class Employer:
    """Un employeur CITÉ par un message rattaché à aucune carte, vu des cartes du compte :
    `keys` cherchent ses domaines officiels ; `names` (les clés de SES cartes, alias du Réseau
    compris — vide sans carte) et `known` (domaines appliqués par la personne pour lui) prouvent.
    Le nom cité seul ne prouve jamais (revue de sécurité du 28/10)."""

    keys: tuple[str, ...]
    names: tuple[str, ...]
    known: tuple[str, ...]


def related(cands: list[Candidate], company: str | None) -> Employer:
    key = key_of(company or "")
    # Le nom cité et ceux de sa firme au catalogue (alias explicites) ; jamais une ressemblance.
    called = {key, *proof.index().names.get(key, frozenset())} - {""}
    mine = [c for c in cands if key and called & set(c.known_as)]
    names = tuple(sorted({k for c in mine for k in c.keys}))
    keys = tuple(sorted({key, *names} - {""}))
    return Employer(keys, names, tuple(sorted({d for c in mine for d in c.domains})))


def _prefixes(key: str) -> set[str]:
    """Les débuts d'un nom, mots collés : « citadel securities » → citadel, citadelsecurities."""
    words = key.split()
    return {"".join(words[:n]) for n in range(1, len(words) + 1)}


def proof_for(host: str, local: str, c: Candidate) -> str | None:
    """La preuve que l'expéditeur (`host`, partie locale `local`) écrit pour l'employeur de
    cette candidature (`proof.of`). Demande à un labo (211) : l'adresse EXACTE saisie par la
    personne, sinon rien — gardée comme `known` (une adresse qu'elle a donnée elle-même) ; sans la
    partie locale (rejeu de la 196), un labo n'est jamais prouvé."""
    if c.senders:
        address = f"{local}@{host}".lower() if host and local else ""
        return "known" if address and address in c.senders else None
    return proof.of(
        host,
        local,
        posting=c.url,
        known=c.domains,
        official=c.official,
        names=c.keys,
    )


# Les preuves par le domaine de l'employeur : elles rattachent sans que le nom soit écrit.
_OWN_DOMAIN = {"posting", "known", "official", "name"}


def _sender_evidence(msg: Message, c: Candidate) -> str | None:
    """Une preuve de `proof.KINDS` ; sinon 'agenda' (un outil d'agenda : il rattache avec le
    nom, sans prouver), 'label' (le domaine reprend le nom sans le prouver : `.careers`, service
    partagé), 'prefix' (il reprend le début du nom), ou None."""
    if c.senders:  # demande à un labo : l'adresse saisie, ni plateforme, ni nom, ni préfixe
        return proof_for(msg.sender_domain, msg.sender_local, c)
    host = msg.sender_domain
    if not host:
        return None
    reg = platforms.registrable(host)
    found = proof_for(host, msg.sender_local, c)
    if found is not None:
        return found
    if platforms.is_platform(host):
        return "agenda"
    if reg in platforms.NOT_EMPLOYER:
        return None
    lab = compact(key_of(platforms.label(host)))
    if any(lab == compact(k) for k in c.keys):
        return "label"
    if any(lab in _prefixes(k) for k in c.keys):
        return "prefix"
    return None


def could_attach(msg: Message, candidates: list[Candidate]) -> bool:
    """Le message PEUT-il se rattacher à une candidature ? Faux seulement quand l'expéditeur ne
    donne de preuve pour aucune : `attach` rend alors None quel que soit le texte. Ne lit que
    l'expéditeur — l'en-tête suffit, le corps n'est pas demandé à Gmail pour rien (22/10)."""
    return any(_sender_evidence(msg, c) is not None for c in candidates)


def attach(msg: Message, candidates: list[Candidate]) -> Attachment | None:
    """La candidature du message ; None si le message n'est pas d'un recruteur de ce compte."""
    where = key_of(" ".join([msg.display_name, msg.subject, msg.text[:NAME_WINDOW]]))
    sure: list[Candidate] = []
    maybe: list[Candidate] = []
    proven: dict[str, str] = {}
    for c in candidates:
        evidence = _sender_evidence(msg, c)
        named = any(contains_words(where, k) for k in c.known_as)
        if evidence in _OWN_DOMAIN or evidence == "label":
            sure.append(c)
        elif evidence == "prefix" and not named:
            maybe.append(c)
        elif evidence in ("prefix", "platform", "agenda") and named:
            sure.append(c)
        if evidence in proof.KINDS:
            proven[c.application_id] = evidence
    if not sure and not maybe:
        return None
    # Demande à un labo (211) : l'adresse exacte que la personne a saisie désigne SA demande,
    # comme un intitulé cité — jamais partagée avec une autre carte de l'établissement.
    labs = [c for c in sure if c.senders]
    if labs:
        chosen = labs[0].application_id if len(labs) == 1 else None
        return Attachment(
            application_id=chosen,
            candidates=tuple(c.application_id for c in labs),
            company=labs[0].company,
            trusted=True,
            titled=chosen is not None,
            proof=proven[labs[0].application_id],
        )
    pool = sure or maybe
    # Un identifiant d'annonce explicitement cité est plus précis qu'un intitulé homonyme ou
    # qu'un lieu absent du message. Il doit être présent tel quel dans l'URL officielle gardée.
    posting_ids = _posting_ids(" ".join([msg.subject, msg.text[:NAME_WINDOW]]))
    by_posting = [c for c in pool if _url_has_id(c.url, posting_ids)]
    if len(by_posting) == 1:
        pool = by_posting
    titled = [c for c in pool if c.title and contains_words(where, key_of(c.title))]
    if sure and len(sure) > 1 and len(titled) == 1:
        pool = titled
    chosen = pool[0].application_id if sure and len(pool) == 1 else None
    trusted = all(c.application_id in proven for c in pool)
    return Attachment(
        application_id=chosen,
        candidates=tuple(c.application_id for c in pool),
        company=pool[0].company,
        trusted=trusted,
        titled=chosen is not None and any(c.application_id == chosen for c in titled),
        proof=proven[pool[0].application_id] if trusted else None,
    )
