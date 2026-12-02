"""Remplissage des dossiers — publications et recherche (brief du 26/10/2026).

Des formulaires (sociétés quant, labos, programmes de recherche) demandent « publications »,
« lien arXiv », « research experience », « papers / posters ». La personne en tient la liste
dans son profil (`research`, Réglages › Profil candidat › Recherche et publications ; pour le
propriétaire, `apply/profile.yaml`). Ce module y répond, sans modèle.

Règle dure : rien d'inventé.
- liste vide : la question est à elle — jamais « en cours », jamais un « N/A » écrit à sa
  place (que son profil n'en dise rien ne dit pas qu'elle n'a rien) ;
- un travail soumis ou en préparation n'est cité qu'avec son statut, et toujours « à vérifier » ;
- « avez-vous publié ? » : « Yes » seulement d'un article publié ou accepté, ou d'une
  prépublication en ligne ; un poster, un rapport, un mémoire : la question est à elle, avec la
  raison ; jamais « No » parce que la liste est vide.
Rien n'est propre à une personne : tout vient de son profil et du libellé du formulaire.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

DOTTED = "research"
SOURCE = f"profile:{DOTTED}"

# Ce que la question demande de ses travaux.
PUBLICATIONS = "publications"  # ses publications : articles, prépublications, posters
LINK = "link"  # le lien d'une publication (arXiv, DOI…)
SCHOLAR = "scholar"  # son profil de chercheuse (Google Scholar, ORCID…) : pas dans sa liste
RESEARCH = "research"  # son expérience de recherche : tous ses travaux
THESIS = "thesis"  # son mémoire ou sa thèse

_RX_PUBLICATIONS = re.compile(
    r"\bpublications?\b|\bpublished\b[^.?!]{0,40}\b(papers?|articles?|research|work|anything)\b|"
    r"\b(papers?|articles?)\b[^.?!]{0,40}\bpublished\b|\bpre-?prints?\b|\barxiv\b|"
    r"peer[- ]reviewed|\b(research|academic|scientific|conference|journal|workshop) "
    r"(papers?|articles?)\b|\byour (research )?papers?\b|\bposters?\b|^\W*papers?\b|"
    r"\b(co-?)?authored\b[^.?!]{0,30}\b(papers?|articles?|publications?)\b|\bbeen published\b",
    re.I,
)
# Le libellé demande un LIEN vers une publication (« arXiv link », « link to your paper »).
_RX_LINK = re.compile(r"\b(links?|urls?|doi)\b|^\W*arxiv( id)?\W*$", re.I)
# « Publications (please include links) », « … with arXiv or DOI links » : ses travaux, chacun avec
# son lien (`line`) — pas un lien seul.
_RX_WITH_LINKS = re.compile(
    r"\b(includ\w*|with|and|plus)\b[^.?!]{0,25}\b(links?|urls?|doi)\b", re.I
)
_RX_SCHOLAR = re.compile(
    r"google scholar|semantic scholar|\borcid\b|researchgate|\bdblp\b|scholar profile", re.I
)
_RX_RESEARCH = re.compile(
    r"\bresearch (experience|background|projects?|work|output|activit\w*|record)\b|"
    r"\b(experience|involvement)\b[^.?!]{0,20}\b(in|with) research\b|"
    r"\b(done|conducted|carried out|participated in|been involved in)\s+(any\s+|some\s+)?"
    r"(prior\s+|previous\s+|academic\s+|scientific\s+)?research\b|"
    r"\bresearch\b[^.?!]{0,30}\byou (have )?(done|conducted|carried out)\b|"
    r"\b(worked|interned)\b[^.?!]{0,20}\b(in|at|with) (a |an |the )?research "
    r"(lab|laboratory|group|institute)\b|\bexpérience de recherche\b|\bprojets? de recherche\b",
    re.I,
)
_RX_THESIS = re.compile(r"\b(thesis|dissertation|mémoire|thèse)\b", re.I)
# Ce que la notice d'un mémoire ne dit pas : sa date de soutenance, sa note, son encadrant.
_RX_THESIS_OTHER = re.compile(
    r"\b(dates?|when|grades?|marks?|scores?|supervisors?|advis[oe]rs?|defen[cs]e|soutenance|"
    r"encadr\w*|directeur|directrice)\b",
    re.I,
)
# Ce qui n'est pas d'elle : les publications de l'employeur, la date de l'annonce.
_RX_NOT_HERS = re.compile(
    r"\bour\b[^.?!]{0,30}\b(publications?|papers?|research|posters?)\b|"
    r"\b(visit|attend)\w*\b[^.?!]{0,30}\bposters?\b|"
    r"\byou\b[^.?!]{0,20}\b(read|follow|subscribe)\w*\b|"
    r"\b(job|position|vacancy|offer|ad)\s+(publication|posting)|"
    r"\bpublication (date|of (the|this) (job|position|offer|vacancy|ad))",
    re.I,
)
# Un lien qui n'est pas celui d'un travail (GitHub, site, portfolio) : la question a sa règle.
_RX_OTHER_LINK = re.compile(
    r"\bgithub\b|\blinkedin\b|\bportfolio\b|\bwebsite\b|\bpersonal (site|page)\b|\btwitter\b",
    re.I,
)
# Une envie ou un projet n'est pas un fait de son profil.
_RX_WISH = re.compile(
    r"would (you )?like|interested in|want to|plan(ning)? to|hope to|intend to|willing to",
    re.I,
)


def asked(label: str) -> str | None:
    """Ce que la question demande de ses travaux de recherche — None : pas une question de
    recherche. Seul le libellé en décide : l'aide d'un champ cite volontiers des exemples
    (« e.g. publications, projects… ») sans demander ses publications."""
    if _RX_WISH.search(label) or _RX_NOT_HERS.search(label) or _RX_OTHER_LINK.search(label):
        return None
    if _RX_SCHOLAR.search(label):
        return SCHOLAR
    if _RX_PUBLICATIONS.search(label):
        if _RX_LINK.search(label) and not _RX_WITH_LINKS.search(label):
            return LINK
        return PUBLICATIONS
    if _RX_THESIS.search(label):
        return THESIS
    if _RX_RESEARCH.search(label):
        return RESEARCH
    return None


KINDS = ("paper", "preprint", "workshop", "poster", "report", "thesis")
STATUSES = ("published", "accepted", "submitted", "in_preparation")
# Ce que la ligne dit du type et du statut, dans la langue des formulaires. Un article publié
# n'a pas de mot : son lieu le dit.
_KIND_EN = {
    "paper": "",
    "preprint": "Preprint",
    "workshop": "Workshop paper",
    "poster": "Poster",
    "report": "Research project report",
    "thesis": "Thesis",
}
_STATUS_EN = {
    "published": "",
    "accepted": "accepted",
    "submitted": "submitted",
    "in_preparation": "in preparation",
}
_MONTHS_EN = (
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
)


def _text(value: object) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()


# Au plus, comme Réglages (`RESEARCH_MAX`, app/src/lib/apply-profile.ts) : le fichier du
# propriétaire n'est pas nettoyé par l'app.
MAX_ITEMS = 15


def _web_link(value: object) -> str:
    """Une adresse web (« arxiv.org/abs/… » est lue en https) ; autre chose : rien — miroir de
    `webLink` (app/src/lib/apply-profile.ts)."""
    raw = _text(value)
    full = raw if re.match(r"[a-z][a-z0-9+.-]*:", raw, re.I) else f"https://{raw}"
    ok = re.fullmatch(r"https?://[^\s/?#]+\.[^\s/?#]+(?:[/?#]\S*)?", full, re.I)
    return full if raw and ok and len(full) <= 300 else ""


def items(profile: dict) -> list[dict]:
    """Ses travaux, tels qu'elle les a écrits : un type connu et un titre, sinon ignoré — jamais
    réparé. Un statut, un rang, une date, un lien hors de leur forme : tus."""
    raw = profile.get(DOTTED)
    out = []
    for entry in raw if isinstance(raw, list) else []:
        if len(out) == MAX_ITEMS:
            break
        if not isinstance(entry, dict) or entry.get("kind") not in KINDS:
            continue
        title = _text(entry.get("title"))
        if not title:
            continue
        given = entry.get("authors")
        authors = [_text(a) for a in given if _text(a)] if isinstance(given, list) else []
        position = entry.get("position")
        out.append(
            {
                "kind": entry["kind"],
                "title": title,
                "authors": authors,
                # (`True` n'est pas un rang : en Python, c'est un entier.)
                "position": position
                if type(position) is int and 1 <= position <= len(authors)
                else None,
                "venue": _text(entry.get("venue")),
                "date": _text(entry.get("date")),
                "status": entry.get("status") if entry.get("status") in STATUSES else "",
                "link": _web_link(entry.get("link")),
                "supervisor": _text(entry.get("supervisor")),
            }
        )
    return out


def _when(date: str) -> str:
    """« 2026-07 » → « July 2026 » ; « 2026 » tel quel ; autre chose : rien."""
    at = re.fullmatch(r"(\d{4})(?:-(\d{2}))?", date)
    if not at:
        return ""
    month = int(at.group(2) or 0)
    return f"{_MONTHS_EN[month - 1]} {at.group(1)}" if 1 <= month <= 12 else at.group(1)


def line(item: dict) -> str:
    """Un travail en une ligne, dans l'ordre d'une bibliographie : titre, auteurs (et son rang
    quand elle est première), lieu et date, statut, encadrant, lien. Rien n'y est ajouté."""
    kind = _KIND_EN[item["kind"]]
    parts = [f"{kind}: {item['title']}" if kind else item["title"]]
    if item["authors"]:
        authors = ", ".join(item["authors"])
        if item["position"] == 1 and len(item["authors"]) > 1:
            authors += " (first author)"
        parts.append(authors)
    where = ", ".join(x for x in (item["venue"], _when(item["date"])) if x)
    if where:
        parts.append(where)
    if _STATUS_EN.get(item["status"]):
        parts.append(_STATUS_EN[item["status"]])
    if item["supervisor"]:
        parts.append(f"supervised by {item['supervisor']}")
    if item["link"]:
        parts.append(item["link"])
    return " — ".join(parts)


# Un nombre : il se compte sur une liste qu'elle sait complète, pas sur la sienne ici.
_RX_COUNT = re.compile(r"\bhow many\b|\bnumber of\b|\bcombien\b|\bnombre de\b", re.I)
# La question appelle un texte, pas une liste : la sienne sert de matière, elle écrit autour.
_RX_ESSAY = re.compile(
    r"\b(describe|tell|explain|discuss|walk|elaborate|décri|racont|expliqu)", re.I
)
# Le libellé demande le TITRE d'un mémoire, pas sa notice.
_RX_TITLE = re.compile(r"\b(title|titre|topic|sujet|subject)\b", re.I)
# La convention du formulaire pour « rien » (« write N/A if none ») : c'est elle qui est proposée.
_RX_NOTHING = re.compile(
    r"\b(?:write|enter|put|type|answer|state|respond with|indicate|fill in|say)\s*[\"“«']?\s*"
    r"(N/?A|None|Not applicable)\b|\b(N/?A|None|Not applicable)[\"”»']?\s*(?:if|when)\b",
    re.I,
)
NOTHING = "N/A"
# Ce que le panneau propose pour compléter la liste (`ADD_LINKS` de l'ancien panneau du copilote).
ADD_PUBLICATION, ADD_WORK = "publication", "work"

_PUBLISHABLE = ("paper", "preprint", "workshop", "poster")
_ARTICLES = ("paper", "workshop")
_KIND_FR = {
    "paper": "un article",
    "preprint": "une prépublication",
    "workshop": "un article de workshop",
    "poster": "un poster",
    "report": "un rapport de projet",
    "thesis": "un mémoire",
}
_SCHOLAR_NAMES = {
    "google scholar": "Google Scholar",
    "semantic scholar": "Semantic Scholar",
    "orcid": "ORCID",
    "researchgate": "ResearchGate",
    "dblp": "DBLP",
    "scholar profile": "Google Scholar",
}

WHY_EMPTY = (
    "Ta liste « Recherche et publications » est vide : réponds ici, ou complète-la dans Réglages."
)
WHY_EMPTY_OPTIONAL = (
    "Ta liste « Recherche et publications » est vide : laisse ce champ vide, réponds ici, ou "
    "complète-la dans Réglages."
)
WHY_LISTED = "Tirée de ta liste « Recherche et publications » : relis la mise en forme."
WHY_ESSAY = " La question appelle un texte : écris autour de cette liste."
# Ce que la raison dit d'un travail qui n'est pas (encore) paru, ou dont le statut manque.
_STATUS_NOTE = {
    "accepted": "est accepté, pas encore paru",
    "submitted": "est soumis, pas encore accepté",
    "in_preparation": "est en préparation",
    "": "n'a pas de statut dans ta liste",
}
_STATUS_FR = {
    "published": "",
    "accepted": "accepté",
    "submitted": "soumis",
    "in_preparation": "en préparation",
}
# Une raison reste sous ce que l'ancien panneau du copilote affichait (400, `MAX_WHY_CHARS`).
_WHY_LIMIT = 380


@dataclass(frozen=True, slots=True)
class Field:
    """Ce que la réponse doit savoir du champ. `yes` : l'option « Yes » de sa liste, quand elle
    se répond par oui ou non ; `wants_link` : son libellé ou sa section attend un lien
    (`expects.wanted`) — il ne reçoit alors jamais un texte."""

    label: str
    required: bool
    listed: bool
    many: bool
    multiline: bool
    help_text: str = ""
    yes: str | None = None
    wants_link: bool = False


def answer(topic: str, profile: dict, field: Field) -> dict:
    """La réponse du champ : `kind`, `value`, `confidence`, `flag`, `advice` (avec, quand sa
    liste ne répond pas, de quoi la compléter et la façon de dire « rien » d'un clic)."""
    mine = items(profile)
    if topic == SCHOLAR:
        found = _RX_SCHOLAR.search(field.label)
        name = (
            _SCHOLAR_NAMES.get(found.group(0).lower(), "Google Scholar") if found else "ce profil"
        )
        then = " ou laisse vide" if not field.required else ""
        return _to_her(f"Ton profil n'a pas de lien {name} : colle-le ici{then}.", field)
    if not mine:
        why = WHY_EMPTY if field.required else WHY_EMPTY_OPTIONAL
        add = ADD_WORK if topic in (RESEARCH, THESIS) else ADD_PUBLICATION
        return _missing(why, field, add)
    if _RX_COUNT.search(field.label):
        return _to_her(_why_count(mine), field)
    if topic == LINK or (field.wants_link and not field.listed):
        # Le lien d'un de ses travaux — de ceux que la question demande.
        works = {
            THESIS: [i for i in mine if i["kind"] == "thesis"],
            RESEARCH: mine,
        }.get(topic, [i for i in mine if i["kind"] in _PUBLISHABLE])
        return _link(works, mine, field, asked_link=topic == LINK)
    if topic == THESIS:
        return _thesis(mine, field)
    if topic == RESEARCH:
        return _research(mine, field)
    return _publications(mine, field)


def _publications(mine: list[dict], field: Field) -> dict:
    """Ses publications : articles, prépublications, posters — jamais un rapport ni un mémoire.
    Un poster est cité, et signalé quand la question ne demande pas de posters."""
    works = [i for i in mine if i["kind"] in _PUBLISHABLE]
    if not works:
        why = f"Ta liste cite {_kinds(mine)}, pas de publication : à toi de dire si ça compte."
        return _missing(why, field, ADD_PUBLICATION)
    if field.yes is not None:
        return _has_published(works, field)
    if field.listed:
        return _choose(works, field)
    why = _why_listed(works)
    posters = [i for i in works if i["kind"] == "poster"]
    if posters and not re.search(r"\bposters?\b", field.label, re.I):
        why = _more(
            why,
            f" « {_short(posters[0]['title'])} » est un poster : retire-le si le formulaire ne "
            "veut que des articles.",
        )
    return _check(_lines(works, field), why, field)


# « Oui ou non » qui ne demande QUE cela : as-tu publié ? Toute précision (premier auteur, une
# conférence, une période, un contenu) est une autre question — sa liste n'y répond pas.
_RX_PLAIN_PUBLISHED = re.compile(
    r"^\W*(?:(?:have|did) you (?:ever )?(?:been )?publish(?:ed)?(?: any)?"
    r"(?: (?:research|academic|scientific|peer[- ]reviewed|conference|journal))?"
    r"(?: (?:papers?|articles?|work|research|publications?))?"
    r"|do you have (?:any )?(?:peer[- ]reviewed |research |academic |scientific )?"
    r"(?:publications?|papers?|published (?:papers?|work|articles?))"
    r"|(?:have you )?(?:co-?)?authored (?:any )?(?:research |academic )?"
    r"(?:papers?|publications?|articles?))\W*$",
    re.I,
)
_RX_PLAIN_RESEARCH = re.compile(
    r"^\W*(?:(?:do|did) you have (?:any )?(?:prior |previous |academic )?research experience"
    r"|have you (?:ever )?(?:done|conducted|been involved in|participated in) (?:any )?"
    r"(?:academic |scientific )?research"
    r"|have you (?:ever )?worked in (?:a |an )?research (?:lab|laboratory|group))\W*$",
    re.I,
)


def _asks_more(works: list[dict], field: Field) -> dict:
    """Une question oui / non qui précise ce que sa liste ne dit pas (premier auteur, une
    conférence, une période) : à elle, avec ce que sa liste cite."""
    why = f"La question demande plus que ce que dit ta liste ({_titles(works)}) : réponds ici."
    return _to_her(why, field)


def _has_published(works: list[dict], field: Field) -> dict:
    """« Avez-vous publié ? » : oui d'un article paru ; oui « à vérifier » d'un article accepté
    ou d'une prépublication en ligne (soumise ailleurs, elle reste lisible) ; sinon la question
    est à elle, avec ce que dit sa liste — jamais « non » : sa liste n'est peut-être pas
    complète."""
    yes = str(field.yes)
    if not _RX_PLAIN_PUBLISHED.search(field.label):
        return _asks_more(works, field)
    if any(i["kind"] in _ARTICLES and i["status"] == "published" for i in works):
        return _sure(yes, field)
    accepted = next(
        (i for i in works if i["kind"] in _ARTICLES and i["status"] == "accepted"), None
    )
    if accepted:
        why = (
            f"« {_short(accepted['title'])} » est accepté, pas encore paru : vérifie que ça compte."
        )
        return _check(yes, why, field)
    online = next(
        (
            i
            for i in works
            if i["kind"] == "preprint" and i["status"] in ("published", "accepted", "submitted")
        ),
        None,
    )
    if online:
        why = (
            f"« {_short(online['title'])} » est une prépublication, pas un article relu par des "
            "pairs : vérifie que le formulaire la compte."
        )
        return _check(yes, why, field)
    if all(i["kind"] == "poster" for i in works):
        why = f"Ta liste cite {_kinds(works)}, pas d'article : à toi de dire si ça compte."
        return _to_her(why, field)
    first = next(i for i in works if i["kind"] != "poster")
    if first["status"] == "":
        return _to_her(
            f"« {_short(first['title'])} » n'a pas de statut dans ta liste : réponds ici.", field
        )
    return _to_her(
        f"« {_short(first['title'])} » {_STATUS_NOTE[first['status']]} : réponds ici.", field
    )


def _research(mine: list[dict], field: Field) -> dict:
    """Son expérience de recherche : tous ses travaux, cités tels qu'elle les a écrits. Oui ou
    non : oui « à vérifier » (ce qui compte comme expérience, c'est à elle d'en juger)."""
    if field.yes is not None:
        if not _RX_PLAIN_RESEARCH.search(field.label):
            return _asks_more(mine, field)
        why = (
            f"Ta liste cite {_titles(mine)} : vérifie que ça compte comme expérience de recherche."
        )
        return _check(str(field.yes), why, field)
    if field.listed:
        return _choose(mine, field)
    why = _why_listed(mine)
    if _RX_ESSAY.search(field.label):
        why = _more(why, WHY_ESSAY)
    return _check(_lines(mine, field), why, field)


def _thesis(mine: list[dict], field: Field) -> dict:
    """Son mémoire : ce qu'elle a écrit de lui, « à vérifier » — un type ne dit pas le niveau
    (bachelor ou master), et c'est peut-être d'un autre que la question parle."""
    theses = [i for i in mine if i["kind"] == "thesis"]
    if not theses:
        why = "Ta liste ne cite aucun mémoire : réponds ici, ou ajoute-le dans Réglages."
        return _missing(why, field, ADD_WORK)
    if _RX_THESIS_OTHER.search(field.label):
        why = (
            f"Ta liste cite « {_short(theses[0]['title'])} », pas ce que demande la question "
            "(date, note, encadrant) : réponds ici."
        )
        return _to_her(why, field)
    if field.listed:
        status = _STATUS_FR.get(theses[0]["status"], "")
        said = f"« {_short(theses[0]['title'])} »" + (f" ({status})" if status else "")
        return _to_her(f"Ta liste cite {said} : réponds ici.", field)
    first = theses[0]
    status = "" if first["status"] == "published" else f" {_STATUS_NOTE[first['status']]}"
    why = f"« {_short(first['title'])} »{status} : vérifie que c'est bien le mémoire demandé."
    if _RX_TITLE.search(field.label):
        return _check("; ".join(i["title"] for i in theses), why, field)
    return _check(_lines(theses, field), _more(_why_listed(theses), f" {why}"), field)


def _link(works: list[dict], mine: list[dict], field: Field, *, asked_link: bool) -> dict:
    """Le lien d'un travail, tel qu'elle l'a écrit. Un champ arXiv ne reçoit qu'un lien arXiv ;
    plusieurs liens possibles : à elle de choisir (« titre — lien » n'est pas un lien). Sûr
    seulement quand la question demande CE lien ; un champ de publications qui attend des liens
    (« Publications (please include links) ») reçoit le lien seul, à vérifier."""
    if field.listed:
        return _choose(works or mine, field)
    if not works:
        why = f"Ta liste cite {_kinds(mine)}, pas ce que demande cette question : réponds ici."
        return _missing(why, field, ADD_PUBLICATION)
    linked = [i for i in works if i["link"]]
    if not linked:
        why = "Aucun de ces travaux n'a de lien dans ta liste : colle-le ici."
        return _missing(why, field, ADD_PUBLICATION)
    if re.search(r"\barxiv\b", field.label, re.I):
        linked = [i for i in linked if re.search(r"(^|//|\.)arxiv\.org/", i["link"], re.I)]
        if not linked:
            return _to_her("Aucun de tes liens n'est sur arXiv : colle le bon ici.", field)
    if len(linked) > 1:
        why = (
            f"Plusieurs de tes travaux ont un lien ({_titles(linked)}) : colle ici celui que "
            "ce champ demande."
        )
        return _to_her(why, field)
    (only,) = linked
    published = only["kind"] in _ARTICLES and only["status"] == "published"
    if published and len(works) == 1 and asked_link:
        return _sure(only["link"], field)
    why = f"Le lien de « {_short(only['title'])} »"
    why += (
        " : vérifie que c'est celui demandé."
        if only["status"] == "published"
        else f", qui {_STATUS_NOTE[only['status']]} : vérifie."
    )
    return _check(only["link"], why, field)


def _choose(works: list[dict], field: Field) -> dict:
    """Une liste qui n'est pas « oui / non » : laquelle de ses options dit ses travaux, c'est à
    elle de le dire."""
    return _to_her(f"Ta liste cite {_titles(works)} : choisis ce qui y répond.", field)


def _lines(works: list[dict], field: Field) -> str:
    return ("\n" if field.multiline else "; ").join(line(i) for i in works)


def _kinds(works: list[dict]) -> str:
    """« un rapport de projet (« Market Impact… ») » : ce que sa liste a, dit avec le premier."""
    first = works[0]
    return f"{_KIND_FR[first['kind']]} (« {_short(first['title'])} »)" + (
        " et d'autres travaux" if len(works) > 1 else ""
    )


def _why_count(mine: list[dict]) -> str:
    """Un nombre ne se déduit pas de sa liste : elle n'est peut-être pas complète."""
    said = (
        f"un travail (« {_short(mine[0]['title'])} »)"
        if len(mine) == 1
        else f"{len(mine)} travaux ({_titles(mine)})"
    )
    return f"Ta liste cite {said} : le nombre à donner, c'est à toi de le dire."


def _titles(mine: list[dict], limit: int = 2) -> str:
    shown = ", ".join(f"« {_short(i['title'], 40)} »" for i in mine[:limit])
    return shown + ("…" if len(mine) > limit else "")


def _short(title: str, limit: int = 48) -> str:
    return title if len(title) <= limit else title[: limit - 1].rstrip() + "…"


def _more(why: str, more: str) -> str:
    """La raison et un complément, tant qu'elle reste affichable."""
    if len(why) + len(more) > _WHY_LIMIT:
        return why
    return why + more


def _why_listed(works: list[dict]) -> str:
    """Pourquoi relire : la mise en forme, puis chaque travail qui n'est pas paru — cité avec son
    statut, tel qu'elle l'a écrit ; sans statut, aucun n'est écrit."""
    why = WHY_LISTED
    for item in works:
        if item["status"] == "published":
            continue
        note = f" « {_short(item['title'])} » {_STATUS_NOTE[item['status']]}" + (
            " : aucun n'est écrit." if item["status"] == "" else " : cité avec ce statut."
        )
        if len(why) + len(note) > _WHY_LIMIT:
            break
        why += note
    return why


def _sure(value: str, field: Field) -> dict:
    return {
        "kind": "choice" if field.listed else "known",
        "value": [value] if field.many else value,
        "confidence": "high",
        "flag": None,
        "advice": None,
    }


def _check(value: str, why: str, field: Field) -> dict:
    return {
        "kind": "choice" if field.listed else "known",
        "value": [value] if field.many else value,
        "confidence": "medium",
        "flag": "a_valider",
        "advice": {"why": why},
    }


def _to_her(why: str, field: Field) -> dict:
    return {
        "kind": "unknown",
        "value": [] if field.many else "",
        "confidence": "low",
        "flag": "a_remplir" if field.required else "optionnel",
        "advice": {"why": why},
    }


def _missing(why: str, field: Field, add: str) -> dict:
    """Sa liste ne répond pas : la question est à elle, avec de quoi la compléter (Réglages) et,
    pour un champ de texte obligatoire, la façon de dire « rien » d'un clic — celle du
    formulaire s'il en donne une. Jamais écrite à sa place : que sa liste n'ait rien ne dit pas
    qu'elle n'a rien."""
    out = _to_her(why, field)
    out["advice"]["add"] = add
    if field.required and not field.listed:
        said = _RX_NOTHING.search(f"{field.label} {field.help_text}")
        nothing = next((g for g in said.groups() if g), NOTHING) if said else NOTHING
        out["advice"]["choices"] = [{"label": f"Répondre « {nothing} »", "value": nothing}]
    return out
