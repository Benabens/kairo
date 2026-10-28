"""Une candidature TROUVÉE dans un message qui ne se rattache à aucune (migration 176,
docs/MAILSYNC.md § 7) — demande de Ben du 22/10/2026 : « que ça capte tout ce à quoi j'ai
postulé ». Les règles du code, ici ; ce que le modèle lit, dans `read.find` ; ce que la base
décide (même candidature, créée seule, à vérifier), dans `mail_discover`.

- `candidate` : un message part au modèle seulement s'il PEUT parler d'une candidature — d'une
  plateforme de recrutement ou d'un relais connu, ou d'un domaine qui n'est pas un service grand
  public et dont l'objet parle d'une candidature. Le reste n'est ni lu ni gardé.
- `employer_of`, `title_of` : l'employeur et l'intitulé que le modèle a recopiés, retrouvés en
  mots entiers dans le message (casse, accents, ponctuation neutralisés) — sinon jetés. Jamais
  la plateforme qui envoie le message à la place de l'employeur.
- `proof_of` : l'employeur est PROUVÉ par une plateforme de recrutement ou un relais (leur
  domaine est authentifié à la réception), par le domaine d'une annonce de cet employeur que
  le compte voit, ou par son propre domaine (officiel au dépôt, ou dont le libellé est son nom,
  28/10) — `mail/proof.py`. `janestreet.careers` ne prouve rien (revue du 20/10).
- `offer_of` : l'offre du catalogue seulement si l'annonce est prouvée — un lien du message qui
  porte sa clé d'annonce, ou employeur + intitulé exacts — et seulement s'il n'y en a qu'une.
"""

from __future__ import annotations

import re

from mail import platforms, proof
from mail.message import Message
from mail.text import compact, contains_words, fold, key_of, squash

# Les objets qui parlent d'une candidature (minuscules, sans accents). Large exprès : le modèle
# lit ensuite, et un message qui ne parle d'aucune candidature n'est pas gardé.
_SUBJECT = re.compile(
    r"\b(your application|application (to|for|received|update|status|submitted|was sent)"
    r"|thanks? (you )?for (applying|your application|your interest)|applying (to|for)"
    r"|applied (to|for)|(votre|ta) candidature|candidature (au|a|pour|chez|de|d)\b|postul"
    r"|bewerbung|interview|entretien|assessment|coding (challenge|test|exercise)|online test"
    r"|test en ligne|hackerrank|codesignal|codility|hirevue|offer letter|next steps"
    r"|prochaines etapes)"
)

# Ce qui suit le nom d'un employeur dans un nom affiché ou une signature, retiré du nom cité
# (ce qui reste est toujours écrit dans le message).
_SUFFIX = re.compile(
    r"(?i)[\s,|:\-–—]*\b(university recruiting|campus recruiting|early careers?"
    r"|graduate recruitment|talent acquisition|talent team|recruiting team|recruitment team"
    r"|hiring team|people team"
    r"|recruiting|recruitment|recrutement|careers?|carrieres|talent|team|hr|rh|jobs|no-?reply)\s*$"
)
_PREFIX = re.compile(r"(?i)^\s*(the|l'|la|le|les)\s+")
_TRIM = " \t.,;:!?\"'«»<>"


def candidate(msg: Message) -> bool:
    """Ce message peut-il parler d'une candidature (avant tout appel au modèle) ?"""
    host = msg.sender_domain
    if not host:
        return False
    if platforms.is_platform(host) or platforms.relays_for(host, msg.sender_local):
        return True
    if platforms.registrable(host) in platforms.NOT_EMPLOYER:
        return False
    return _SUBJECT.search(fold(squash(msg.subject))) is not None


def _where(msg: Message, window: int, *, display: bool) -> str:
    parts = [msg.display_name] if display else []
    return key_of(" ".join([*parts, msg.subject, msg.text[:window]]))


def _sender_names(msg: Message) -> set[str]:
    """Les noms de la plateforme qui envoie (premier mot de son domaine, nom d'une plateforme de
    test) : jamais pris pour l'employeur."""
    host = msg.sender_domain
    if not (platforms.is_platform(host) or platforms.relays_for(host, msg.sender_local)):
        return set()
    names = {key_of(platforms.label(host)).split(" ")[0]}
    named = platforms.TEST_PLATFORMS.get(platforms.registrable(host))
    if named:
        names.add(compact(key_of(named)))
    return names


def employer_of(raw: object, msg: Message, window: int) -> str | None:
    """L'employeur recopié par le modèle, s'il est écrit dans le message ; sinon None."""
    if not isinstance(raw, str):
        return None
    name = squash(raw).strip(_TRIM)
    if not name or not contains_words(_where(msg, window, display=True), key_of(name)):
        return None
    while (trimmed := _SUFFIX.sub("", name).strip(_TRIM)) != name:
        if not trimmed:
            return None  # « Recruiting », « Careers » : pas un nom d'employeur
        name = trimmed
    name = _PREFIX.sub("", name).strip(_TRIM)
    key = key_of(name)
    if len(compact(key)) < 2 or len(name) > 200:
        return None
    first = key.split(" ")[0]
    if (
        compact(key) in platforms.JOB_BOARDS
        or first in platforms.JOB_BOARDS
        or first in _sender_names(msg)
    ):
        return None
    return name


def title_of(raw: object, msg: Message, company: str, window: int) -> str | None:
    """L'intitulé du poste recopié par le modèle, s'il est écrit dans le message ; sinon None."""
    if not isinstance(raw, str):
        return None
    title = squash(raw).strip(_TRIM)
    key = key_of(title)
    if len(compact(key)) < 2 or len(title) > 300 or key == key_of(company):
        return None
    return title if contains_words(_where(msg, window, display=False), key) else None


def proof_kind(
    msg: Message,
    offers: list[dict],
    *,
    keys: tuple[str, ...] = (),
    known: tuple[str, ...] = (),
) -> str | None:
    """La preuve de l'employeur cité (`proof.KINDS`) ou None : une plateforme, le domaine d'une
    annonce de cet employeur que le compte voit, un domaine que la personne a appliqué pour lui
    (`known`), un domaine officiel du dépôt, ou un domaine qui porte son nom (`keys` : la clé du
    nom cité et ses alias explicites) — règles de `mail/proof.py`."""
    return host_kind(msg.sender_domain, msg.sender_local, offers, keys=keys, known=known)


def host_kind(
    host: str,
    local: str,
    offers: list[dict],
    *,
    keys: tuple[str, ...] = (),
    known: tuple[str, ...] = (),
) -> str | None:
    """`proof_kind` sur le seul expéditeur (le rejeu n'a que le domaine gardé en base)."""
    names = proof.index().names_of(keys)
    common = {"known": known, "official": proof.index().official_of(names), "names": names}
    if any(proof.of(host, local, posting=o.get("url"), **common) == "posting" for o in offers):
        return "posting"
    return proof.of(host, local, **common)


def proof_of(msg: Message, offers: list[dict], **kw) -> str | None:
    """'platform', 'domain' ou None : la preuve telle que `mail_message.found_proof` la garde."""
    kind = proof_kind(msg, offers, **kw)
    return None if kind is None else "platform" if kind == "platform" else "domain"


_YEAR = re.compile(r"^(19|20)\d\d$")
_GENDER = re.compile(r"(?i)\(?\b(?:[hfmwdxn](?:/[hfmwdxn]){1,2}|all genders?)\b\)?")


def post_words(title: str) -> str:
    """L'intitulé comparable : sans casse, accents, ponctuation, mention de genre ni année (la
    règle de `mail_post_key`, 176)."""
    return " ".join(w for w in key_of(_GENDER.sub(" ", title or "")).split() if not _YEAR.match(w))


def same_post(cited: str, card: str) -> bool:
    """Le poste cité est-il celui de la carte ? Même intitulé comparable, ou l'un écrit en mots
    entiers dans l'autre (« Software Engineer Intern » dans « Software Engineer Intern, London »)
    quand il a au moins deux mots. Sert à garder un message sur SA carte, jamais à en créer une."""
    a, b = post_words(cited), post_words(card)
    if not a or not b:
        return False
    if a == b:
        return True
    short, long_ = (a, b) if len(a) <= len(b) else (b, a)
    return len(short.split()) >= 2 and contains_words(long_, short)


def offer_of(title: str | None, offers: list[dict]) -> str | None:
    """L'offre du catalogue dont l'annonce est prouvée, s'il n'y en a qu'une ; sinon None.

    Il faut un intitulé cité. Un lien du message qui porte sa clé d'annonce (`by_link`, rendu par
    `mail_offers_of`) désigne l'offre si l'intitulé cité est écrit dans le sien : un « autres
    offres qui pourraient te plaire » en pied de message ne la désigne pas. Sinon employeur +
    intitulé exacts (les offres rendues sont déjà celles de cet employeur).
    """
    if not title:
        return None
    cited = key_of(title)
    linked = [o for o in offers if o.get("by_link")]
    if len(linked) == 1:
        offer_key = key_of(str(linked[0].get("title") or ""))
        enough = offer_key == cited or (
            len(cited.split()) >= 2 and contains_words(offer_key, cited)
        )
        return str(linked[0]["id"]) if enough else None
    if linked:
        return None
    same = {str(o["id"]) for o in offers if key_of(str(o.get("title") or "")) == cited}
    return same.pop() if len(same) == 1 else None
