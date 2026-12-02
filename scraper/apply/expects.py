"""Remplissage — ce qu'une question ATTEND quand ce n'est pas un texte.

Test réel du 13/10, point 23.

Constat : chez Lever, les « Prompts » d'une carte « VIDEO PROMPTS… URL » attendaient l'adresse
d'une vidéo non répertoriée ; le copilote y a collé un texte rédigé. Un champ de saisie ne dit pas
ce qu'il attend : c'est son libellé, son aide, ou l'en-tête de sa section (le `group` du relevé)
qui le disent.

- Une VIDÉO à enregistrer : la question est à la personne, toujours. Ni brouillon, ni fait du
  profil, ni modèle.
- Un document du DOSSIER ACADÉMIQUE (programmes de recherche, 26/10) : lettre de
  recommandation, statement of purpose, déclaration de recherche. La question est à la
  personne, toujours : ni brouillon, ni fait du profil, ni mémoire, ni modèle.
- Un LIEN : seul un lien y entre — celui de son profil (LinkedIn, GitHub, site) quand la question
  le demande ; tout autre texte est retiré, et la question lui revient avec sa raison.

Deux forces de preuve (`Expected.strong`). Le LIBELLÉ du champ et le TITRE de sa section disent
ce que le champ attend : ils valent pour tout ce qui pourrait y entrer. L'AIDE d'une question et
l'EXPLICATION sous un titre parlent souvent d'un lien ou d'une vidéo sans en demander (« we
will send you a link », « later you will record a video ») : elles n'écartent qu'un texte
rédigé, jamais un fait du profil (relecture du 13/10 : un e-mail était vidé).

Étroit exprès : une question qui PARLE de vidéo (« your experience with video editing ») ou qui
cite une adresse (« more details here: https://… ») reste une question ordinaire. Dans le doute
la règle ne s'applique pas — et quand elle s'applique à tort, elle demande : elle n'écrit rien.
Rien n'est propre à une plateforme ou à un employeur.
"""

from __future__ import annotations

import re
from typing import NamedTuple

VIDEO, LINK, ACADEMIC = "video", "link", "academic"
_TEXT_TYPES = ("input_text", "textarea")


class Expected(NamedTuple):
    """Ce qu'une question attend (`VIDEO` ou `LINK`), le passage de la page qui le dit, et la
    force de cette preuve : le libellé ou le titre de la section (`strong`), sinon l'aide ou
    l'explication."""

    kind: str
    said: str
    strong: bool


# Une vidéo DEMANDÉE : « vidéo » avec ce qu'on en fait, ou un service où on la dépose AVEC ce
# qu'on en attend (« YouTube URL ») — cité seul, c'est une provenance (« LinkedIn, YouTube… »).
_HOSTS = r"(youtube|vimeo|loom)"
_ASKED = r"(urls?|links?|liens?|vid[eé]os?)"
_RX_VIDEO = re.compile(
    rf"\b{_HOSTS}\b[^.?!]{{0,30}}\b{_ASKED}\b|\b{_ASKED}\b[^.?!]{{0,30}}\b{_HOSTS}\b|"
    r"\bunlisted\b|non[- ]répertoriée?|"
    r"\bvid[eé]os? (prompt|response|introduction|intro|submission|answer|pitch|presentation|"
    r"interview|url|link|de présentation)s?\b|"
    r"\b(record|film|submit|upload|share|send|provide|attach|make|enregistre\w*|envoie\w*|"
    r"partage\w*)\b[^.?!]{0,60}\bvid[eé]os?\b|"
    r"\bvid[eé]os?\b[^.?!]{0,40}\b(url|link|lien)\b|\bscreen ?recording\b",
    re.I,
)
# Une pièce du dossier académique : écrite par d'autres (recommandation) ou par la personne pour
# CE programme (statement). Une lettre de motivation (« cover letter ») reste une pièce du
# candidat, déjà jointe par le copilote quand elle est au profil.
_RX_ACADEMIC = re.compile(
    r"\b(letters? of (recommendation|reference|support)|(recommendation|reference) letters?|"
    r"statement of (purpose|interest|research interests?)|research (statement|proposal)|"
    r"personal statement|lettres? de (recommandation|référence))\b",
    re.I,
)
_ACADEMIC_WHAT = (
    (re.compile(r"recommendation|reference|support|recommandation|référence", re.I),
     "une lettre de recommandation"),
    (re.compile(r"research (statement|proposal)|research interests?", re.I),
     "une déclaration de recherche"),
)  # fmt: skip
# Un lien DEMANDÉ : « URL », « link to… », « share a link », « lien vers… ».
_RX_LINK = re.compile(
    r"\burls?\b|\bhyperlinks?\b|\blinks? to\b|"
    r"\b(share|provide|paste|submit|include|add|insert|enter|send|attach|post|give|drop)\b"
    r"[^.?!]{0,60}\blinks?\b|"
    r"\bliens? (vers|de|du|d['’])|"
    r"\b(colle|indique|partage|ajoute|donne|envoie|insère)\w*\b[^.?!]{0,60}\bliens?\b",
    re.I,
)
# Une section dont le TITRE n'est que cela : « Links », « Useful links », « Liens ».
_RX_LINK_TITLE = re.compile(
    r"\s*(your |useful |relevant |other |social |vos |tes )?(links?|urls?|liens?)\s*", re.I
)
# Ce qui a la forme d'une adresse : un domaine, avec ou sans « https:// », d'un seul tenant.
_RX_URL = re.compile(r"(https?://)?([\w-]+\.)+[a-z]{2,}(:\d+)?([/?#]\S*)?", re.I)


def wanted(label: str, help_text: str = "", section: str = "") -> Expected | None:
    """Ce que la question attend quand ce n'est pas un texte ordinaire — None sinon. Le libellé
    et le titre de la section passent devant l'aide et l'explication ; à force égale, une vidéo
    passe avant un lien (« YouTube URL »)."""
    title, _, explained = section.partition(" — ")
    for strong, texts in ((True, (label, title)), (False, (help_text, explained))):
        for kind, rx in ((VIDEO, _RX_VIDEO), (ACADEMIC, _RX_ACADEMIC), (LINK, _RX_LINK)):
            said = next((t for t in texts if t.strip() and rx.search(t)), None)
            if said is None and strong and kind == LINK and _RX_LINK_TITLE.fullmatch(title):
                said = title
            if said is not None:
                return Expected(kind, said, strong)
    return None


def is_link(value: object) -> bool:
    """Cette valeur a-t-elle la forme d'un lien (et rien d'autre) ?"""
    return isinstance(value, str) and bool(_RX_URL.fullmatch(value.strip()))


# Ce qui, cité dans une raison, enverrait la personne ailleurs : une adresse, un domaine, un
# e-mail, un numéro (même garde que `fill._RX_ELSEWHERE` pour les raisons d'un modèle).
_RX_ELSEWHERE = re.compile(
    r"https?://|www\.|@|\b[a-z0-9-]+\.[a-z]{2,}\b(?!\.)|\d[\d .-]{7,}\d", re.I
)


def why(asked: Expected) -> str:
    """Ce que la personne lit : ce qu'on attend d'elle, et ce qui, dans la page, le dit. Le
    passage de la page n'est cité que s'il n'envoie nulle part : cette phrase s'affiche comme la
    parole de Kairo, et c'est la page qui l'a écrite."""
    quoted = re.sub(r"\s+", " ", asked.said).strip()
    quoted = quoted if len(quoted) <= 90 else quoted[:89].rstrip() + "…"
    said = "" if _RX_ELSEWHERE.search(asked.said) else f" (« {quoted} »)"
    if asked.kind == VIDEO:
        return (
            f"Cette question attend une vidéo, pas un texte{said} : enregistre-la, "
            "puis colle son lien ici."
        )
    if asked.kind == ACADEMIC:
        what = next(
            (label for rx, label in _ACADEMIC_WHAT if rx.search(asked.said)), "un texte personnel"
        )
        return (
            f"Ce champ attend {what}{said} : une pièce du dossier que tu prépares toi-même "
            "(Kairo ne la rédige pas et n'y met rien)."
        )
    return f"Ce champ attend un lien, pas un texte{said} : colle-le ici."


def refused(q_type: str, asked: Expected | None, value: object) -> str | None:
    """La raison pour laquelle cette valeur n'a PAS sa place dans ce champ — None : elle l'a.
    Seulement pour un champ de saisie : une liste ou une case de la même section répond
    autrement."""
    if asked is None or q_type not in _TEXT_TYPES:
        return None
    if asked.kind == ACADEMIC and not asked.strong:
        return None  # une explication qui parle de lettres n'écarte rien d'autre
    return None if asked.kind == LINK and is_link(value) else why(asked)


# --------------------------------------------------------------------------- #
# Un EXERCICE à faire (test réel du 17/10, point 40 : « create a Perplexity thread… paste the
# shared URL »)
# --------------------------------------------------------------------------- #
class Exercise(NamedTuple):
    """Un exercice demandé par l'employeur : son nom (titre de section, sinon libellé), la durée
    que la page annonce (minutes, ou None), et ce qu'on colle ensuite (`LINK` ou None)."""

    name: str
    minutes: int | None
    expects: str | None


# Le NOM d'un exercice dans le libellé ou le titre de section…
_RX_EXERCISE = re.compile(
    r"\b(exercises?|assignments?|(coding |technical )?challenges?|take[- ]home|case stud(y|ies)|"
    r"puzzles?|quiz(zes)?|problem sets?)\b",
    re.I,
)
# … et ce qu'on y RENDS : un lien, un fichier, une solution (« paste the shared URL below »).
_RX_HANDED = re.compile(
    r"\bsubmission\b|"
    r"\b(paste|submit|share|upload|provide|enter|attach)\b[^.?!]{0,60}"
    r"\b(urls?|links?|thread|files?|repo(sitory)?|solution|answers?|notebook|document)\b|"
    r"\b(link|url) to (your|the) (repo(sitory)?|solution|thread|notebook|submission)\b",
    re.I,
)
# Une consigne qui fait FAIRE quelque chose puis en rendre le résultat, même sans le mot
# « exercice » (« Create a Perplexity thread and paste its URL below »).
_RX_TASK = re.compile(
    r"\b(create|build|record|write|make|complete|solve|design|code|implement)\b[^.?!]{0,80}"
    r"\b(paste|submit|share|upload|provide|enter|attach)\b[^.?!]{0,40}"
    r"\b(urls?|links?|files?|repo(sitory)?|solution|thread|notebook)\b",
    re.I,
)
# Une durée : « 2 minutes or less », « 30-45 minutes », « 1.5 hours », « 2 h ».
_RX_DURATION = re.compile(
    r"(\d+(?:[.,]\d+)?)(?:\s*(?:-|–|to)\s*(\d+(?:[.,]\d+)?))?\s*"
    r"(minutes?|mins?|hours?|hrs?|h)\b",
    re.I,
)
# … qui dit le TEMPS qu'il prend (« should take about », « expect … to take », « or less »),
# pas une échéance (« within 48 hours », « by Friday »).
_RX_EFFORT_BEFORE = re.compile(
    r"\b(take|takes|taking|spend|expect\w*|about|approximately|around|roughly|up to|"
    r"no more than|at most|plan for|allow|within|budget)\b[^.?!]{0,30}$",
    re.I,
)
_RX_EFFORT_AFTER = re.compile(r"^\s*(or less|max(imum)?|long|at most)\b", re.I)
# Au-delà, c'est un délai pour rendre, pas le temps de l'exercice.
_MAX_EFFORT_MINUTES = 8 * 60


def minutes(text: str) -> int | None:
    """Le temps que l'exercice prend, tel que la page l'annonce, en minutes (la borne haute d'une
    fourchette) ; None : elle ne le dit pas (une échéance n'en est pas un). Jamais supposé."""
    text = text or ""
    for m in _RX_DURATION.finditer(text):
        before, after = text[max(0, m.start() - 60) : m.start()], text[m.end() :]
        if not (_RX_EFFORT_BEFORE.search(before) or _RX_EFFORT_AFTER.search(after)):
            continue
        value = float((m.group(2) or m.group(1)).replace(",", "."))
        found = round(value * 60) if m.group(3).lower().startswith("h") else round(value)
        if 0 < found <= _MAX_EFFORT_MINUTES:
            return found
    return None


def exercise(label: str, help_text: str = "", section: str | None = None) -> Exercise | None:
    """L'exercice que cette question demande de RENDRE — None pour une question ordinaire (« Tell
    us about a challenge you overcame » parle d'un défi, n'en demande pas). Une vidéo à
    enregistrer garde sa propre raison (`why`)."""
    title = (section or "").split(" — ", 1)[0]
    asked = wanted(label, help_text or "", section or "")
    if asked is not None and asked.kind == VIDEO:
        return None
    said = " ".join(x for x in (label, help_text or "", section or "") if x)
    named = _RX_EXERCISE.search(label) or _RX_EXERCISE.search(title)
    handed = _RX_HANDED.search(said)
    if not ((named and handed) or _RX_TASK.search(said)):
        return None
    return Exercise(
        name=title if _RX_EXERCISE.search(title) else (title or label),
        minutes=minutes(said),
        expects=asked.kind if asked else None,
    )


def why_exercise(ex: Exercise) -> str:
    """Ce que la personne lit : une tâche à faire, avec la durée que la page annonce."""
    took = (
        f"environ {ex.minutes} min d'après la page"
        if ex.minutes is not None
        else "la page ne dit pas combien de temps"
    )
    then = "colle ici son lien" if ex.expects == LINK else "dépose ici ce qu'elle demande"
    # Le nom vient de la page : cité seulement s'il n'envoie nulle part (même garde que `why`).
    name = re.sub(r"\s+", " ", ex.name).strip()
    name = name if len(name) <= 90 else name[:89].rstrip() + "…"
    named = "" if _RX_ELSEWHERE.search(ex.name) or not name else f" (« {name} »)"
    return (
        f"Exercice demandé par l'employeur{named} : à faire toi-même, {took}. Fais-le, puis {then}."
    )
