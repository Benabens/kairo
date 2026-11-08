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
- `proof_kind` : l'employeur est PROUVÉ par une plateforme de recrutement ou un relais (leur
  domaine est authentifié à la réception), par le domaine d'une annonce de cet employeur que
  le compte voit, ou par son propre domaine (officiel au dépôt, ou dont le libellé est son nom,
  28/10) — `mail/proof.py`. `janestreet.careers` ne prouve rien (revue du 20/10).
- `offer_of` : l'offre du catalogue seulement si l'annonce est prouvée — un lien du message qui
  porte sa clé d'annonce, ou employeur + intitulé exacts — et seulement s'il n'y en a qu'une.
"""

from __future__ import annotations

import re

from mail import platforms, proof
from mail.attach import Employer
from mail.message import Message
from mail.text import compact, contains_words, fold, key_of, squash

# Les objets qui parlent d'une candidature (minuscules, sans accents). Large exprès : le modèle
# lit ensuite, et un message qui ne parle d'aucune candidature n'est pas gardé.
_SUBJECT = re.compile(
    r"\b(your (job )?application|job application|application (to|for|received|update|status"
    r"|submitted|was sent)"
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
    r"|hiring team|people team|human resources|ressources humaines"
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
    hosted = platforms.hosted_ats(host)
    if hosted:
        names.add(compact(key_of(platforms.HOSTED_ATS[hosted])))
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


def proof_kind(msg: Message, offers: list[dict], employer: Employer | None = None) -> str | None:
    """La preuve de l'employeur cité (`proof.KINDS`) ou None : une plateforme, le domaine d'une
    annonce de cet employeur que le compte voit, un domaine que la personne a appliqué pour lui
    (`known`), un domaine officiel du dépôt, ou un domaine qui porte le nom d'une entreprise où la
    personne a déjà une carte (`attach.Employer`) — règles de `mail/proof.py`."""
    return host_kind(msg.sender_domain, msg.sender_local, offers, employer)


def host_kind(
    host: str, local: str, offers: list[dict], employer: Employer | None = None
) -> str | None:
    """`proof_kind` sur le seul expéditeur (le rejeu n'a que le domaine gardé en base)."""
    who = employer or Employer((), (), ())
    common = {
        "known": who.known,
        "official": proof.index().official_of(who.keys),
        "names": who.names,
    }
    if any(proof.of(host, local, posting=o.get("url"), **common) == "posting" for o in offers):
        return "posting"
    return proof.of(host, local, **common)


def firm_names(company: str | None) -> list[str]:
    """Les clés des noms de la firme de l'employeur cité au catalogue (`top_firms.yaml` : alias
    EXPLICITES, relus à la main), lui compris ; vide hors catalogue. Remises à la base
    (`found_names`, migration 200) pour qu'elle retrouve ses cartes sous un autre nom."""
    return sorted(proof.index().names.get(key_of(company or ""), frozenset()))


# L'intitulé DEVINÉ (migration 200, décision 2 de Ben du 04/11) : un employeur prouvé dont le
# message n'écrit pas l'intitulé d'un poste — l'invitation à un test (« Your HackerRank IMC
# Amsterdam SWE 2026/2027 Assessment Invitation »), un accusé sans poste (« Thank you for applying
# to Scale AI »). La candidature est créée quand même, son intitulé « à confirmer ».
_REPLY = re.compile(r"(?i)^\s*(re|fwd?|tr|aw|wg)\s*:\s*")
_PIECES = re.compile(r"[^\s\-–—|:·,;!?()\[\]«»\"]+")
_EDGE_START = {"your", "the", "re", "fwd", "fw"}
_EDGE_END = {"invitation", "invite", "reminder"}
_GENERIC = {
    "thank", "thanks", "you", "for", "your", "application", "applications", "applying", "applied",
    "apply", "to", "at", "the", "a", "an", "of", "with", "and", "in", "on", "update", "updates",
    "status", "confirmation", "confirm", "received", "receipt", "we", "have", "has", "next", "step",
    "steps", "complete", "completed", "invitation", "invite", "invited", "reminder", "important",
    "interest", "job", "is", "are", "our", "re", "fwd", "fw", "votre", "ta", "candidature", "merci",
    "pour", "de", "chez", "la", "le", "les",
}  # fmt: skip


def subject_title(
    subject: str | None, company: str | None, *, platform: str | None = None
) -> str | None:
    """L'intitulé d'une candidature trouvée sans intitulé écrit : l'objet sans l'employeur (et
    les noms de sa firme au catalogue), la plateforme, ni les mots d'invitation — « EMEA SEP 2027 »
    pour « Your HackerRank JPMorganChase - EMEA SEP - 2027 Invitation » ; s'il ne reste que des
    mots d'accusé, l'objet tel quel. Toujours des mots écrits dans l'objet ; None sans objet."""
    text = squash(subject or "")
    while (stripped := _REPLY.sub("", text)) != text:
        text = stripped
    text = text.strip()
    if not text:
        return None
    pieces = _PIECES.findall(text)
    keys = [key_of(p) for p in pieces]
    employer = {key_of(company or ""), *proof.index().names.get(key_of(company or ""), ())}
    named = {compact(key_of(n)) for n in [*platforms.TEST_PLATFORMS.values(), platform or ""]}
    keep = [True] * len(pieces)
    for i in range(len(pieces)):
        for j in range(len(pieces), i, -1):
            if " ".join(k for k in keys[i:j] if k) in employer - {""}:
                keep[i:j] = [False] * (j - i)
                break
        if keep[i] and compact(keys[i]) in named - {""}:
            keep[i] = False
    rest = [p for p, k in zip(pieces, keep, strict=True) if k and key_of(p)]
    while rest and key_of(rest[0]) in _EDGE_START:
        rest.pop(0)
    while rest and key_of(rest[-1]) in _EDGE_END:
        rest.pop()
    meaningful = any(w not in _GENERIC for p in rest for w in key_of(p).split())
    title = " ".join(rest) if meaningful else text
    return title[:300]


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
