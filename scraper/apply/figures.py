"""Copilote — les chiffres d'un texte rédigé (test réel du 13/10, point 23).

Constat : un brouillon collé dans un formulaire citait « 37k lines » et « 35 career boards »,
que la personne avait retirés de son CV — sa banque de réponses n'avait pas suivi. Un chiffre
est ce qu'un recruteur retient et vérifie : il ne doit pas sortir d'ailleurs que d'elle.

Deux garanties, par le code, pour tous les comptes :
- `added` : le modèle qui adapte un brouillon n'y ajoute aucun nombre (l'adaptation est jetée
  sinon — sa consigne le disait déjà, ici c'est vérifié) ;
- `why_draft` : un brouillon dit quels chiffres il cite, hors ceux que son profil confirme —
  « à vérifier » nomme ce qu'il y a à vérifier contre son CV.

Ce que ce module ne fait PAS : comparer au CV lui-même. Le code n'en a que le PDF, et le worker
du copilote n'ouvre pas les documents d'un compte.

Module pur : du texte, un profil. Un nombre collé à des lettres est un nom (« CS-233 », « x86 »),
pas un chiffre ; « 37k », « 37,000 » et « 37000 » sont le même.
"""

from __future__ import annotations

import re

# Un nombre tel qu'on l'écrit : milliers séparés ou non, décimales, « k » / « M », « % », « + ».
# Jamais au milieu d'un mot ni d'un identifiant (« CS-233 », « x86 », « v1.2 »).
_RX = re.compile(
    r"(?<![A-Za-z\d_.\-])"
    r"(?P<whole>\d{1,3}(?:[,'  ]\d{3})+|\d+)"
    r"(?:[.,](?P<part>\d+))?"
    r"(?:(?P<scale>k|m|bn)\b|(?P<mark>[%+]))?",
    re.I,
)
_SCALE = {"k": 1e3, "m": 1e6, "bn": 1e9}
# Les rubriques du profil dont les nombres sont des FAITS sur son parcours (jamais un numéro de
# téléphone, une adresse ni une réponse sensible).
_FACT_SECTIONS = ("education", "employment", "skills", "availability", "spoken_languages")
MAX_LISTED = 12


def _value(m: re.Match) -> str:
    """Le nombre, sous une seule écriture (« 37k » = « 37,000 » = « 37000 »)."""
    whole = re.sub(r"\D", "", m.group("whole"))
    number = float(f"{whole}.{m.group('part')}" if m.group("part") else whole)
    number *= _SCALE.get((m.group("scale") or "").lower(), 1)
    return str(int(number)) if number.is_integer() else str(number)


def _is_year(m: re.Match) -> bool:
    plain = m.group("part") is None and m.group("scale") is None and m.group("mark") is None
    return plain and re.fullmatch(r"(19|20)\d\d", m.group("whole")) is not None


def cited(text: str) -> list[str]:
    """Les nombres qu'un texte cite, comme il les écrit, dans l'ordre, sans doublon."""
    return list(dict.fromkeys(m.group(0) for m in _RX.finditer(text or "")))


def _values(*texts: str) -> set[str]:
    return {_value(m) for text in texts for m in _RX.finditer(text or "")}


def added(new: str, *known: str) -> list[str]:
    """Les nombres de `new` qui ne sont dans aucun des textes connus (le brouillon, l'offre)."""
    allowed = _values(*known)
    return list(
        dict.fromkeys(m.group(0) for m in _RX.finditer(new or "") if _value(m) not in allowed)
    )


def _facts(node: object) -> list[str]:
    if isinstance(node, dict):
        return [text for value in node.values() for text in _facts(value)]
    if isinstance(node, list | tuple):
        return [text for value in node for text in _facts(value)]
    return [] if node is None or isinstance(node, bool) else [str(node)]


def unbacked(text: str, profile: dict) -> list[str]:
    """Les chiffres d'un texte que le profil ne confirme pas (une année n'en est pas un)."""
    known = _values(*_facts({k: profile.get(k) for k in _FACT_SECTIONS}))
    return list(
        dict.fromkeys(
            m.group(0)
            for m in _RX.finditer(text or "")
            if not _is_year(m) and _value(m) not in known
        )
    )


def why_draft(text: str, profile: dict) -> str | None:
    """Ce que la personne lit sur un brouillon qui cite des chiffres : lesquels, et contre quoi
    les vérifier. None : il n'en cite aucun (hors ceux de son profil)."""
    left = unbacked(text, profile)
    if not left:
        return None
    shown = ", ".join(left[:MAX_LISTED]) + ("…" if len(left) > MAX_LISTED else "")
    return (
        "Texte rédigé depuis ta banque de réponses. Il cite des chiffres "
        f"({shown}) : vérifie qu'ils sont toujours ceux de ton CV."
    )
