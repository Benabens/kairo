"""Éligibilité et écarts de compétences — déterministe, sans LLM, testé.

Confronte les exigences extraites d'une annonce (`requirements.py`, chaque
exigence dure citée mot pour mot) au profil réel (`me.yaml`). Deux sorties
QUI NE SE MÉLANGENT JAMAIS :

- **Éligibilité** — `fit_verdict` + `fit_gaps` : uniquement l'administratif
  et le calendaire, ce qu'aucun effort d'ici la deadline ne change : niveau
  de diplôme exigé au-dessus du sien, inscription universitaire impossible,
  temps plein pendant un semestre / fenêtre de début hors des étés.
  Verdict `bloquant` ou `ok`, rien d'autre.
- **Écarts de compétences** — `skill_gaps` : langages, domaines, outils,
  langues parlées, documents. Purement informatif : statut acquis / partiel /
  manquant avec la citation de l'annonce. Ne déclasse rien, ne masque rien —
  c'est la liste de ce qu'il y a à aller apprendre (et à mettre sur le CV).

Rien ici ne lit ni n'écrit `score` : le score mesure l'intérêt de l'offre.
"""

from __future__ import annotations

import re
from dataclasses import asdict, dataclass
from datetime import date
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent
ME_PATH = ROOT / "me.yaml"

LEVELS = {"highschool": 0, "bsc": 1, "bsc_final": 2, "msc": 3, "phd": 4}
LEVEL_LABEL = {
    "highschool": "lycée",
    "bsc": "bachelor",
    "bsc_final": "dernière année de bachelor",
    "msc": "master",
    "phd": "doctorat",
}
BLOQUANT, OK = "bloquant", "ok"
ACQUIS, PARTIEL, MANQUANT = "acquis", "partiel", "manquant"
_STATUS_RANK = {MANQUANT: 0, PARTIEL: 1, ACQUIS: 2}

_SPOKEN = {
    "english": "anglais",
    "anglais": "anglais",
    "french": "français",
    "français": "français",
    "francais": "français",
    "hebrew": "hébreu",
    "hébreu": "hébreu",
    "hebreu": "hébreu",
    "spanish": "espagnol",
    "espagnol": "espagnol",
    "dutch": "néerlandais",
    "nederlands": "néerlandais",
    "néerlandais": "néerlandais",
    "german": "allemand",
    "deutsch": "allemand",
    "allemand": "allemand",
    "italian": "italien",
    "italiano": "italien",
    "italien": "italien",
    "mandarin": "mandarin",
    "chinese": "mandarin",
    "chinois": "mandarin",
    "japanese": "japonais",
    "japonais": "japonais",
    "portuguese": "portugais",
    "portugais": "portugais",
    "arabic": "arabe",
    "arabe": "arabe",
}
_LEVEL_ACQUIS = re.compile(r"natif|native|courant|fluent|bilingu|c1|c2|professional|full", re.I)
_LEVEL_PARTIEL = re.compile(
    r"notion|basic|débutant|beginner|a1|a2|b1|intermédiaire|intermediate", re.I
)
_SOFT_RE = re.compile(
    r"\bplus\b|nice|beneficial|advantage|prefer|souhait|atout|bonus|appreciated", re.I
)
_DOC_KINDS: list[tuple[str, re.Pattern[str]]] = [
    ("transcript", re.compile(r"transcript|grade|relev|bulletin|notes|academic record", re.I)),
    ("cv", re.compile(r"\bcv\b|resume|résumé|curriculum", re.I)),
    ("cover_letter", re.compile(r"cover letter|motivation|lettre", re.I)),
]
_SPLIT_RE = re.compile(r"\s*(?:/|,|&|\bor\b|\band\b|\bou\b|\bet\b)\s*")


@dataclass(slots=True)
class Gap:
    """Une exigence confrontée au profil — toujours avec la phrase de l'annonce."""

    categorie: str
    exigence: str
    statut: str
    citation: str = ""
    dur: bool = True
    bloquant: bool = False
    note: str = ""

    def to_dict(self) -> dict:
        return asdict(self)


@dataclass(slots=True)
class Fit:
    verdict: str
    fit_gaps: list[Gap]
    skill_gaps: list[Gap]

    def to_columns(self) -> dict:
        """Colonnes `opportunity` à écrire — jamais `score`."""
        return {
            "fit_verdict": self.verdict,
            "fit_gaps": [g.to_dict() for g in self.fit_gaps],
            "skill_gaps": [g.to_dict() for g in self.skill_gaps],
        }


def load_me(path: Path = ME_PATH) -> dict:
    with path.open(encoding="utf-8") as fh:
        return yaml.safe_load(fh) or {}


# --------------------------------------------------------------------------- #
# Profil
# --------------------------------------------------------------------------- #
def _norm(s: str) -> str:
    s = (s or "").replace("’", "'").lower().strip()
    s = re.sub(r"\s+", " ", s)
    return s.strip(" .;:")


def _ym(raw: object) -> tuple[int, int] | None:
    m = re.fullmatch(r"\s*(20\d\d)-(0[1-9]|1[0-2])\s*", str(raw or ""))
    return (int(m.group(1)), int(m.group(2))) if m else None


def parse_window(raw: object) -> tuple[tuple[int, int], tuple[int, int]] | None:
    """« 2026-10..2026-11 » ou « 2026-10 » → ((2026, 10), (2026, 11)). Sinon None."""
    if raw in (None, ""):
        return None
    parts = str(raw).split("..")
    lo = _ym(parts[0])
    hi = _ym(parts[1]) if len(parts) > 1 else lo
    if lo is None or hi is None or hi < lo:
        return None
    return lo, hi


def _fmt_window(w: tuple[tuple[int, int], tuple[int, int]]) -> str:
    (y1, m1), (y2, m2) = w
    a = f"{y1}-{m1:02d}"
    return a if (y1, m1) == (y2, m2) else f"{a} → {y2}-{m2:02d}"


def _overlaps(a: tuple, b: tuple) -> bool:
    return a[0] <= b[1] and b[0] <= a[1]


class Profile:
    """Vue typée de me.yaml (tolérante : une clé absente = valeur neutre)."""

    def __init__(self, me: dict) -> None:
        ident = me.get("identity") or {}
        avail = me.get("availability") or {}
        skills = me.get("skills") or {}
        self.level: str = str(ident.get("study_level") or "bsc")
        self.level_now: str = str(ident.get("level_now") or "")
        self.final_year_from = _ym(ident.get("final_year_from"))
        self.enrolled: bool = bool(ident.get("enrolled", True))
        self.max_full_time_months: float = float(avail.get("max_full_time_months") or 3)
        self.part_time: bool = bool(avail.get("part_time", True))
        self.busy: list[tuple[tuple, tuple, str]] = []
        for b in avail.get("busy") or []:
            w = parse_window(f"{b.get('from')}..{b.get('to')}")
            if w:
                self.busy.append((w[0], w[1], str(b.get("what") or "")))
        self.full_time_windows: list[tuple] = []
        for b in avail.get("full_time_windows") or []:
            w = parse_window(f"{b.get('from')}..{b.get('to')}")
            if w:
                self.full_time_windows.append(w)
        self.acquired = {_norm(x) for x in skills.get("acquired") or []}
        self.not_yet = {_norm(x) for x in skills.get("not_yet") or []}
        self.aliases = {_norm(k): _norm(v) for k, v in (skills.get("aliases") or {}).items()}
        self.spoken: dict[str, str] = {}
        for item in me.get("spoken_languages") or []:
            name = _SPOKEN.get(_norm(item.get("name")), _norm(item.get("name")))
            self.spoken[name] = _norm(item.get("level"))
        self.documents: dict[str, dict] = {
            str(k): (v or {}) for k, v in (me.get("documents") or {}).items()
        }

    def alias(self, name: str) -> str:
        return self.aliases.get(name, name)

    def skill_status(self, name: str) -> tuple[str, str]:
        """(statut, note) pour un langage / domaine / outil demandé."""
        n = self.alias(_norm(name))
        if not n:
            return MANQUANT, "exigence vide"
        if n in self.acquired:
            return ACQUIS, ""
        if n in self.not_yet:
            return MANQUANT, "explicitement pas encore fait"
        for a in self.acquired:
            if a.startswith(n + " ") and re.search(r"basic|base", a):
                return PARTIEL, f"bases seulement ({a})"
        parts = [p for p in _SPLIT_RE.split(n) if p and p != n]
        if len(parts) > 1:
            sts = [self.skill_status(p)[0] for p in parts]
            if all(s == ACQUIS for s in sts):
                return ACQUIS, ""
            if any(s != MANQUANT for s in sts):
                detail = ", ".join(f"{p} : {s}" for p, s in zip(parts, sts, strict=True))
                return PARTIEL, f"en partie — {detail}"
        return MANQUANT, "absent de me.yaml"

    def spoken_status(self, name: str) -> tuple[str, str]:
        key = _SPOKEN.get(_norm(name), _norm(name))
        level = self.spoken.get(key)
        if level is None:
            return MANQUANT, "langue non parlée"
        if _LEVEL_ACQUIS.search(level):
            return ACQUIS, level
        if _LEVEL_PARTIEL.search(level):
            return PARTIEL, level
        return PARTIEL, level

    def document_status(self, kind: str) -> tuple[str, str]:
        doc = self.documents.get(kind)
        if not doc:
            return PARTIEL, "à préparer"
        return str(doc.get("statut") or PARTIEL), str(doc.get("note") or "")


def doc_kind(label: str) -> str:
    for kind, rx in _DOC_KINDS:
        if rx.search(label or ""):
            return kind
    return "autre"


# --------------------------------------------------------------------------- #
# Verdict
# --------------------------------------------------------------------------- #
def _engagement(req: dict, prof: Profile, today: date) -> Gap | None:
    com = req.get("commitment") or {}
    dur = req.get("duration_months") or {}
    st = req.get("start_window") or {}
    commitment = com.get("value")
    months = dur.get("value")
    try:
        months = float(months) if months is not None else None
    except (TypeError, ValueError):
        months = None
    window = parse_window(st.get("value"))
    if commitment is None and months is None and window is None:
        return None
    quotes = " ; ".join(q for q in (com.get("quote"), dur.get("quote"), st.get("quote")) if q)

    parts: list[str] = []
    if commitment == "full_time":
        parts.append("temps plein")
    elif commitment == "part_time":
        parts.append("temps partiel")
    if months is not None:
        parts.append(f"{months:g} mois")
    if window is not None:
        parts.append(f"début {_fmt_window(window)}")
    exigence = "Engagement : " + " · ".join(parts)

    too_long = months is not None and months > prof.max_full_time_months
    in_summer = window is not None and any(_overlaps(window, w) for w in prof.full_time_windows)
    busy_hits = [what for lo, hi, what in prof.busy if window and _overlaps(window, (lo, hi))]
    busy_note = f" ({busy_hits[0]})" if busy_hits else ""

    if commitment == "part_time":
        if prof.part_time:
            return Gap(
                "engagement", exigence, ACQUIS, quotes, note="temps partiel possible toute l'année"
            )
        return Gap(
            "engagement", exigence, MANQUANT, quotes, bloquant=True, note="pas de temps partiel"
        )

    if commitment == "full_time":
        reasons: list[str] = []
        if too_long:
            reasons.append(
                f"{months:g} mois à temps plein > {prof.max_full_time_months:g} mois d'été"
            )
        if window is not None and not in_summer:
            reasons.append(f"début {_fmt_window(window)} hors des étés{busy_note}")
        if reasons:
            return Gap(
                "engagement",
                exigence,
                MANQUANT,
                quotes,
                bloquant=True,
                note="temps plein pendant un semestre : " + " ; ".join(reasons),
            )
        if months is None and window is None:
            return Gap(
                "engagement",
                exigence,
                PARTIEL,
                quotes,
                note="temps plein : durée et début non précisés",
            )
        return Gap("engagement", exigence, ACQUIS, quotes, note="compatible avec un été")

    # Engagement non précisé : jamais bloquant (un temps partiel reste possible).
    notes: list[str] = []
    if too_long:
        notes.append(f"{months:g} mois : faisable seulement à temps partiel")
    if window is not None and not in_summer:
        notes.append(
            f"début {_fmt_window(window)} pendant le semestre{busy_note} : temps partiel seulement"
        )
    if notes:
        return Gap(
            "engagement",
            exigence,
            PARTIEL,
            quotes,
            note="temps plein non précisé — " + " ; ".join(notes),
        )
    return Gap("engagement", exigence, ACQUIS, quotes, note="compatible avec un été")


def assess(requirements: dict | None, me: dict, today: date | None = None) -> Fit:
    """Verdict d'éligibilité + écarts de compétences pour UNE annonce."""
    req = requirements or {}
    prof = Profile(me)
    today = today or date.today()
    fit_gaps: list[Gap] = []
    skill_gaps: list[Gap] = []

    # 1) Niveau d'études — au-dessus du sien = bloquant (rien ne le rattrape à temps).
    lvl = req.get("study_level") or {}
    mn = lvl.get("min")
    if mn in LEVELS:
        need, have = LEVELS[mn], LEVELS.get(prof.level, 1)
        if (
            mn == "bsc_final"
            and prof.level == "bsc"
            and prof.final_year_from
            and (today.year, today.month) >= prof.final_year_from
        ):
            have = need
        statut = ACQUIS if have >= need else MANQUANT
        me_label = LEVEL_LABEL.get(prof.level, prof.level)
        fit_gaps.append(
            Gap(
                "niveau",
                f"Niveau d'études : {LEVEL_LABEL[mn]} minimum",
                statut,
                lvl.get("quote") or "",
                bloquant=statut == MANQUANT,
                note=f"toi : {me_label}" + (f" ({prof.level_now})" if prof.level_now else ""),
            )
        )

    # 2) Inscription universitaire pendant le stage.
    enr = req.get("enrollment_required") or {}
    if enr.get("value") is True:
        fit_gaps.append(
            Gap(
                "inscription",
                "Inscription universitaire pendant le stage",
                ACQUIS if prof.enrolled else MANQUANT,
                enr.get("quote") or "",
                bloquant=not prof.enrolled,
                note="inscrit en continu" if prof.enrolled else "pas d'inscription possible",
            )
        )

    # 3) Engagement : temps plein / durée / fenêtre de début.
    eng = _engagement(req, prof, today)
    if eng is not None:
        fit_gaps.append(eng)

    # 4) Compétences — informatif, jamais dans le verdict.
    for categorie, key in (("langage", "languages"), ("domaine", "domains"), ("outil", "tools")):
        for item in req.get(key) or []:
            if not isinstance(item, dict):
                continue
            name = " ".join(str(item.get("name") or "").split())
            if not name:
                continue
            if (
                _norm(name) in _SPOKEN
            ):  # « Dutch » rangé par le LLM dans les langages : langue parlée
                statut, note = prof.spoken_status(name)
                quote = item.get("quote") or ""
                soft = bool(_SOFT_RE.search(quote))
                skill_gaps.append(
                    Gap(
                        "langue",
                        name,
                        statut,
                        quote,
                        dur=bool(item.get("hard")) and not soft,
                        note=note,
                    )
                )
                continue
            statut, note = prof.skill_status(name)
            skill_gaps.append(
                Gap(
                    categorie,
                    name,
                    statut,
                    item.get("quote") or "",
                    dur=bool(item.get("hard")),
                    note=note,
                )
            )
    for item in req.get("spoken_languages") or []:
        if not isinstance(item, dict):
            continue
        name = " ".join(str(item.get("name") or "").split())
        if not name:
            continue
        level = " ".join(str(item.get("level") or "").split())
        quote = item.get("quote") or ""
        statut, note = prof.spoken_status(name)
        soft = bool(_SOFT_RE.search(f"{level} {quote}"))
        skill_gaps.append(
            Gap(
                "langue",
                name + (f" ({level})" if level else ""),
                statut,
                quote,
                dur=not soft,
                note=note,
            )
        )
    for doc in req.get("documents") or []:
        label = " ".join(str(doc or "").split())
        if not label:
            continue
        statut, note = prof.document_status(doc_kind(label))
        skill_gaps.append(Gap("document", label, statut, note=note))

    fit_gaps.sort(key=lambda g: (not g.bloquant, _STATUS_RANK[g.statut]))
    skill_gaps.sort(key=lambda g: (not g.dur, _STATUS_RANK[g.statut]))
    verdict = BLOQUANT if any(g.bloquant for g in fit_gaps) else OK
    return Fit(verdict, fit_gaps, skill_gaps)


def blocking_reasons(fit_gaps: list[dict] | list[Gap]) -> list[str]:
    """Libellés courts des raisons bloquantes (pour les rapports)."""
    out: list[str] = []
    for g in fit_gaps:
        d = g.to_dict() if isinstance(g, Gap) else g
        if d.get("bloquant"):
            out.append(str(d.get("exigence") or ""))
    return out
