"""Moyenne : de l'échelle déclarée dans le profil vers celles que propose un formulaire.

Rien ici n'est propre à une école, à un pays ou à un employeur : la source est ce que la
personne a écrit (« 5.4 / 6 », « 16/20 », « 3.7 » + échelle 4), la cible est ce que le
formulaire offre (une question d'échelle : « 0.0 - 4.0 », « 0.0 - 5.0 » ; ou, à défaut, la plus
haute borne des tranches). La conversion est une PROPORTION (valeur × échelle cible ÷ échelle
source) : une convention parmi d'autres, qui sous-estime une échelle exigeante — c'est pourquoi
elle se dit et se propose toujours « à vérifier », avec les autres échelles en
alternative. La personne peut déclarer dans son profil la TABLE de conversion reconnue pour son
échelle (des points note d'origine → note convertie) : elle passe alors devant la proportion,
qui reste proposée.

Deux échelles ne se convertissent JAMAIS à la proportion (série du 13/10, point 18) : les
mentions britanniques (First, 2:1, 2:2, Third) et les pourcentages. Là, seule la table de la
personne parle — des seuils sur son échelle pour les mentions (`ClassTable`), des points pour
le pourcentage (`Table` vers 100). Sans table : rien n'est proposé, la question est à elle.

Module pur : ni profil, ni dossier — des nombres et des libellés d'options.

Gardé au retrait du copilote (02/12/2026) : règle de remplissage réutilisable par le
planificateur ou le MCP ; branché nulle part aujourd'hui.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

_NUM = r"\d+(?:[.,]\d+)?"
# « 5.4 / 6 », « 5,4 sur 6 », « 5.4 out of 6.0 ».
_WITH_SCALE = re.compile(rf"^\s*({_NUM})\s*(?:/|sur|out of|of|von)\s*({_NUM})\s*$", re.I)
# Tranche « 3.51 - 3.75 » (tiret, tiret demi-cadratin, « to », « à »).
_RANGE = re.compile(rf"^\s*({_NUM})\s*(?:-|–|—|to|à)\s*({_NUM})\s*$", re.I)
_BELOW = re.compile(rf"^\s*(?:<|≤|below|under|less than|moins de)\s*({_NUM})\s*$", re.I)
_ABOVE = re.compile(
    rf"^\s*(?:(?:>|≥|above|over|more than|plus de)\s*({_NUM})|"
    rf"({_NUM})\s*(?:\+|or above|and above|ou plus))\s*$",
    re.I,
)


def _number(text: str) -> float:
    return float(text.replace(",", "."))


def _plain(value: float) -> str:
    """« 5.4 », « 16 » : sans zéros de trop."""
    return f"{value:.2f}".rstrip("0").rstrip(".")


@dataclass(frozen=True, slots=True)
class Grade:
    value: float
    scale: float | None
    """Le maximum de l'échelle source ; None : la personne ne l'a pas dite."""

    def text(self) -> str:
        """Comme on l'écrit : « 5.4 / 6 » — ou la valeur seule sans échelle."""
        return (
            _plain(self.value)
            if self.scale is None
            else f"{_plain(self.value)} / {_plain(self.scale)}"
        )


@dataclass(frozen=True, slots=True)
class Proposal:
    scale_option: str | None
    """L'option de la question d'échelle à choisir avec ; None : le formulaire n'en a pas."""
    target: float
    converted: float
    option: str
    """La tranche du formulaire où tombe la moyenne convertie."""
    same_scale: bool = False
    method: str | None = None
    """Le nom de la table déclarée qui a servi ; None : la proportion (ou aucune conversion)."""


@dataclass(frozen=True, slots=True)
class Table:
    """Table de conversion déclarée par la personne, vers UNE échelle d'arrivée."""

    name: str
    to: float
    points: tuple[tuple[float, float], ...]
    """(note d'origine, note convertie), par note d'origine croissante."""

    def convert(self, value: float) -> float | None:
        """Entre deux points : la droite qui les relie. Hors des points déclarés : rien."""
        for (x0, y0), (x1, y1) in zip(self.points, self.points[1:], strict=False):
            if x0 <= value <= x1:
                return round(y0 + (value - x0) * (y1 - y0) / (x1 - x0), 2)
        return None


def tables(raw: object) -> list[Table]:
    """Les tables du profil (`education.gpa_tables` : `[{name, to, points: [[origine,
    convertie], …]}]`). Une table mal formée est ignorée, jamais réparée."""
    out: list[Table] = []
    for entry in raw if isinstance(raw, list) else []:
        if not isinstance(entry, dict) or not isinstance(entry.get("points"), list):
            continue
        try:
            to = _number(str(entry.get("to")))
            points = sorted({(_number(str(a)), _number(str(b))) for a, b in entry["points"]})
        except (TypeError, ValueError):
            continue
        sources = [x for x, _ in points]
        if to <= 0 or len(points) < 2 or len(set(sources)) != len(sources):
            continue
        if any(y < 0 or y > to for _, y in points):
            continue
        out.append(Table(str(entry.get("name") or "").strip(), to, tuple(points)))
    return out


PERCENT = 100.0
# Mentions britanniques, de la meilleure à la moins bonne, et comment un formulaire les écrit.
UK_CLASSES = ("first", "2:1", "2:2", "third")
_UK_RX = (
    ("2:1", r"\b2\s*[:.]\s*1\b|upper second|second[- ]class[^;]*\bupper\b|\b2i\b"),
    ("2:2", r"\b2\s*[:.]\s*2\b|lower second|second[- ]class[^;]*\blower\b|\b2ii\b"),
    ("first", r"^\s*(first|1st)\b(?!\s+(year|semester|term))|\bfirst[- ]class\b"),
    ("third", r"^\s*(third|3rd)\b(?!\s+(year|semester|term))|\bthird[- ]class\b"),
)


def uk_class(option: object) -> str | None:
    """La mention britannique que dit cette option (« Upper Second Class (2:1) » → « 2:1 »),
    ou None. Une tranche de nombres (« 2.1 - 2.5 ») n'est pas une mention."""
    text = str(option or "")
    if _bounds(text) is not None:
        return None
    return next((name for name, rx in _UK_RX if re.search(rx, text, re.I)), None)


def is_uk_list(options: list[str] | None) -> bool:
    """Cette liste propose-t-elle des mentions britanniques ? Au moins deux, différentes."""
    return len({c for o in options or [] if (c := uk_class(o)) is not None}) >= 2


def has_brackets(options: list[str] | None) -> bool:
    """Cette liste propose-t-elle des tranches de nombres (« 3.51 - 3.75 », « 80%+ ») ?"""
    return any(_bounds(str(o)) is not None for o in options or [])


def percent_scale(options: list[str] | None) -> float | None:
    """100 quand ces tranches sont des pourcentages : au moins deux le disent (« 60% - 69% »),
    ou leurs bornes montent au-delà de 20 sans dépasser 100 (« 60 - 69 », « 70+ ») — aucune
    échelle de notes ne va si haut sans en être un."""
    bounds = [b for o in options or [] if (b := _bounds(str(o))) is not None]
    marked = [o for o in options or [] if "%" in str(o) and _bounds(str(o)) is not None]
    finite = [edge for pair in bounds for edge in pair if abs(edge) != float("inf")]
    high = bool(finite) and 20 < max(finite) <= PERCENT
    return PERCENT if len(marked) >= 2 or (len(bounds) >= 2 and high) else None


@dataclass(frozen=True, slots=True)
class ClassTable:
    """Table de mentions déclarée par la personne : à partir de quelle note, sur SON échelle,
    elle a quelle mention."""

    name: str
    points: tuple[tuple[float, str], ...]
    """(seuil, mention), du seuil le plus haut au plus bas."""

    def grade_of(self, value: float) -> str | None:
        """La mention de cette note ; sous le plus bas seuil déclaré : rien."""
        return next((name for threshold, name in self.points if value >= threshold), None)


def class_tables(raw: object) -> list[ClassTable]:
    """Les tables de mentions du profil (`education.gpa_tables` : `{name, to: "uk", points:
    [[seuil, mention], …]}`). Une table mal formée — mention inconnue, deux mentions au même
    seuil, une meilleure mention à un seuil plus bas — est ignorée, jamais réparée."""
    out: list[ClassTable] = []
    for entry in raw if isinstance(raw, list) else []:
        if not isinstance(entry, dict) or str(entry.get("to") or "").strip().lower() != "uk":
            continue
        try:
            points = sorted(
                ((_number(str(a)), uk_class(b)) for a, b in entry.get("points") or []),
                key=lambda point: -point[0],
            )
        except (TypeError, ValueError):
            continue
        names = [name for _, name in points]
        thresholds = [threshold for threshold, _ in points]
        if len(points) < 2 or None in names or len(set(thresholds)) != len(thresholds):
            continue
        # Les seuils décroissent : les mentions doivent décroître avec eux, sans doublon.
        ranks = [UK_CLASSES.index(str(name)) for name in names]
        if ranks != sorted(set(ranks)):
            continue
        name = str(entry.get("name") or "").strip()
        out.append(ClassTable(name, tuple((t, str(n)) for t, n in points)))
    return out


def parse(raw: object, scale: object = None) -> Grade | None:
    """La moyenne du profil. `raw` porte son échelle (« 5.4 / 6 ») ou `scale` la donne (« 6 »,
    « 0 - 6 », « 1-6 » : son maximum). None : ce n'est pas une moyenne."""
    if raw is None or isinstance(raw, bool):
        return None
    text = str(raw).strip()
    both = _WITH_SCALE.match(text)
    try:
        if both:
            value, top = _number(both.group(1)), _number(both.group(2))
        else:
            if not re.fullmatch(_NUM, text):
                return None
            value = _number(text)
            numbers = re.findall(_NUM, str(scale)) if scale not in (None, "") else []
            top = max(_number(n) for n in numbers) if numbers else None
    except ValueError:
        return None
    if top is not None and (top <= 0 or value > top):
        return None
    return Grade(value, top) if value >= 0 else None


def scales(options: list[str] | None) -> list[tuple[str, float]]:
    """Les échelles numériques qu'une question d'échelle propose : (option, maximum).
    « UK Grading Scale », « Other » : pas un nombre, laissées de côté."""
    out: list[tuple[str, float]] = []
    for option in options or []:
        numbers = [_number(n) for n in re.findall(_NUM, str(option))]
        if numbers and max(numbers) > 0:
            out.append((str(option), max(numbers)))
    return out


def _bounds(option: str) -> tuple[float, float] | None:
    """Bornes d'une tranche ; None : l'option n'en est pas une (« First-Class Honours »)."""
    text = str(option).replace("%", " ")
    between = _RANGE.match(text)
    if between:
        low, high = _number(between.group(1)), _number(between.group(2))
        return (low, high) if low <= high else None
    below = _BELOW.match(text)
    if below:
        return (float("-inf"), _number(below.group(1)))
    above = _ABOVE.match(text)
    if above:
        return (_number(above.group(1) or above.group(2)), float("inf"))
    return None


def _place(value: float, brackets: list[tuple[str, float, float]]) -> str | None:
    """La tranche qui contient la valeur ; entre deux tranches : la plus proche."""
    best: tuple[float, str] | None = None
    for option, low, high in brackets:
        gap = 0.0 if low <= value <= high else min(abs(value - low), abs(value - high))
        if best is None or gap < best[0]:
            best = (gap, option)
    return best[1] if best else None


def propose(
    grade: Grade | None,
    options: list[str] | None,
    scale_options: list[str] | None,
    declared: list[Table] | tuple[Table, ...] = (),
) -> list[Proposal]:
    """Où tombe cette moyenne dans les tranches du formulaire, pour chaque échelle qu'il
    propose. Dans l'ordre : sa propre échelle si le formulaire la propose (pas de conversion),
    puis les tables déclarées par la personne, puis la proportion — l'échelle la plus proche
    de la source d'abord. Rien sans échelle source, ni sans tranches numériques."""
    if grade is None or grade.scale is None:
        return []
    numeric = [(o, *b) for o in options or [] if (b := _bounds(o)) is not None]
    if not numeric:
        return []
    targets: list[tuple[str | None, float]] = list(scales(scale_options))
    if not targets:
        # Pas de question d'échelle : les tranches disent la leur — un pourcentage, sinon leur
        # plus haute borne finie.
        tops = [high for _, _, high in numeric if high != float("inf")]
        percent = percent_scale(options)
        if percent is None and not tops:
            return []
        targets = [(None, percent if percent is not None else max(tops))]
    out: list[Proposal] = []
    for scale_option, target in targets:
        within = [(o, low, min(high, target)) for o, low, high in numeric if low <= target]
        same = target == grade.scale
        # Vers un pourcentage : jamais la proportion (4 sur 6 n'est pas 67 %). Sa table, ou rien.
        if same or target != PERCENT:
            converted = round(grade.value * target / grade.scale, 2)
            option = _place(converted, within)
            if option is not None:
                out.append(Proposal(scale_option, target, converted, option, same_scale=same))
        for table in declared if not same else ():
            via = table.convert(grade.value) if table.to == target else None
            placed = _place(via, within) if via is not None else None
            if placed is not None:
                out.append(
                    Proposal(scale_option, target, via, placed, method=table.name or "table")
                )
    return sorted(
        out, key=lambda p: (not p.same_scale, p.method is None, abs(p.target - grade.scale))
    )


def explain(
    grade: Grade | None, *, pass_mark: object = None, best: object = None, french: bool = False
) -> str | None:
    """La moyenne telle que la personne la donne, SANS conversion, avec ce que son profil dit
    pour la lire : note de passage, meilleures notes. Rien d'autre, rien de déduit."""
    if grade is None:
        return None
    out = grade.text()
    mark = parse(pass_mark)
    if mark is not None:
        out += f" ({'note de passage :' if french else 'pass mark:'} {_plain(mark.value)})"
    notes = str(best or "").strip().rstrip(".").strip()
    if notes:
        out += f". {'Meilleures notes :' if french else 'Best grades:'} {notes}"
    return out
