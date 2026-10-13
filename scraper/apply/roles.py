"""Préférence de rôle : les mots du profil qui désignent les postes préférés, dans l'ordre.

Module pur. La personne écrit une fois ses préférences (`role_preference`, ex. « quant »,
« trading », « software ») ; devant une liste de programmes, d'équipes ou de postes :

- un seul choix admis → la première préférence que la liste sait dire. Un mot qui désigne
  plusieurs options est départagé par les suivants ; sinon rien n'est choisi, et les options
  en balance sont rendues — jamais un pari ;
- plusieurs choix admis → tout ce qui correspond, dans l'ordre de ses préférences.

Rien n'est déduit du poste, de l'employeur ni du reste du profil.
"""

from __future__ import annotations

import re
import unicodedata

_MAX_PREFERENCES = 12
_MIN_LENGTH = 3


def _plain(text: object) -> str:
    folded = unicodedata.normalize("NFD", str(text or "")).lower()
    letters = "".join(c for c in folded if unicodedata.category(c) != "Mn")
    return re.sub(r"[^a-z0-9]+", " ", letters).strip()


# Une préférence écrite sur une ligne : l'ordre est dit par « > », la virgule ou le point-virgule.
_ORDER = re.compile(r"\s*[>,;]\s*")


def preferences(raw: object) -> list[str]:
    """Les préférences du profil, telles qu'écrites : une liste de mots ou d'expressions — ou
    une ligne (« quant > software »), ou `{order: …}` — sans vide ni doublon. Toute autre forme :
    aucune."""
    if isinstance(raw, dict):
        raw = raw.get("order")
    if isinstance(raw, str):
        raw = _ORDER.split(raw)
    out: list[str] = []
    for entry in raw if isinstance(raw, list) else []:
        text = str(entry or "").strip()[:60]
        if text and _plain(text) not in {_plain(o) for o in out}:
            out.append(text)
    return out[:_MAX_PREFERENCES]


def says(option: str, word: str) -> bool:
    """Cette option dit-elle cette préférence ? Chacun de ses mots au début d'un mot de
    l'option (« quant » → « Quantitative Research » ; « quant research » ne désigne pas
    « Quantitative Trading »), jamais au milieu (« sign » ne désigne pas « Design »)."""
    wanted = _plain(word)
    if len(wanted) < _MIN_LENGTH:
        return False
    said = _plain(option)
    return all(re.search(rf"(?<![a-z0-9]){re.escape(part)}", said) for part in wanted.split())


def pick_one(options: list[str], prefs: list[str]) -> tuple[str | None, list[str]]:
    """(l'option, []) quand les préférences en désignent UNE ; (None, les options en balance)
    quand elles en désignent plusieurs sans les départager ; (None, []) quand aucune ne dit
    rien de cette liste."""
    pool, matched = [str(o) for o in options], False
    for word in prefs:
        hits = [o for o in pool if says(o, word)]
        if not hits:
            continue
        pool, matched = hits, True
        if len(pool) == 1:
            return pool[0], []
    return None, (pool if matched else [])


def pick_all(options: list[str], prefs: list[str]) -> list[str]:
    """Toutes les options que les préférences désignent, dans l'ordre des préférences."""
    out: list[str] = []
    for word in prefs:
        out += [str(o) for o in options if says(str(o), word) and str(o) not in out]
    return out
