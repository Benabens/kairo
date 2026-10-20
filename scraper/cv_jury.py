"""« Mon CV » adapté à une offre — le Jury (job `cv_jury`, migration 175).

L'app (Vercel) n'appelle aucun modèle : « Adapter mon CV à cette offre » copie le CV de base
dans `cv_adaptation.base` (RPC `cv_jury_request`) et ce module, appelé par `llm_worker.py`, fait
lire ce CV par trois Juges qui cherchent chacun une raison de rejeter la candidature :

  · le Filtre ATS (mots-clés de l'offre, intitulés, dates, format) ;
  · le Recruteur, dix secondes (ce qu'il voit d'abord, ce qui fait rejeter, ordre, densité) ;
  · le Manager technique (ce qu'il creusera, chiffres indéfendables, compétences sans preuve).

Chaque Objection cite une Ligne, sa Gravité, sa raison et UNE Correction : reformuler, préciser,
déplacer ou retirer. Ce que le modèle rend passe par `ground` avant d'être écrit :
  · une Correction qui avance un nombre, un lien ou une note scolaire absents des Sources
    (Lignes du CV, notes de la personne, son profil, sa Demande en plus) est écartée — l'Objection
    reste, sans Correction, avec la raison de l'écart ;
  · dans une ligne de compétences, un terme nouveau que rien ne prouve fait écarter la Correction
    (jamais une compétence ajoutée sans preuve) ; ailleurs, il la laisse « à confirmer » ;
  · un déplacement reste parmi les Lignes du même niveau (puces d'une entrée, entrées d'une
    rubrique), ou fait passer une rubrique entière avant une autre.
D'où vient chaque terme ajouté (`from`) est dit par le code, jamais par le modèle.

Le modèle ne lit jamais l'en-tête du CV, une coordonnée ni une note scolaire : une note est
remplacée par une marque (⟦G1⟧) qu'il recopie, et que le code remet. Jamais une Ligne du CV dans
un journal. La Demande en plus suit les mêmes règles ; sa parole vaut Source.
"""

from __future__ import annotations

import json
import re
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field

import cv_sheet
from apply import figures

KIND = "cv_jury"
JUDGES = ("ats", "recruiter", "manager")
# Repère du Juge dans sa consigne (les doublures de test s'en servent pour répondre en son nom).
JUDGE_TAG = {
    "ats": "[Juge : ATS]",
    "recruiter": "[Juge : recruteur]",
    "manager": "[Juge : manager]",
}
SEVERITIES = ("blocking", "important", "minor")
ACTIONS = ("rewrite", "clarify", "move", "remove")
REQUEST = "request"

MAX_OUTPUT_TOKENS = 2500
REQUEST_OUTPUT_TOKENS = 1500
# Un Juge : une minute ou deux avec `claude -p`. Les trois tournent en même temps.
CALL_TIMEOUT_S = 180.0
MAX_OBJECTIONS = 8
MAX_REQUEST_CORRECTIONS = 10
MAX_TEXT = 600
MAX_REASON = 300
MAX_OFFER_CHARS = 8000
MAX_NOTES_CHARS = 6000

# --- ce qui ne part jamais au modèle ---------------------------------------------------------

# Une note scolaire, où qu'elle soit (une rubrique « Coursework » hors de la formation, une note
# de la personne) : « 5.75/6 », « 18/20 », « GPA 3.9 », « 5.75 de moyenne », « Top 5% », une
# mention ou des honneurs (« Mention très bien », « First Class Honours », « cum laude »). Une
# fraction n'est une note que sur 4, 5, 6, 10, 20 ou 100 (« 42/42 testbenches », « 24/7 » ne le
# sont pas).
_NUM = r"\d{1,2}(?:[.,]\d{1,2})?"
_GRADE = rf"{_NUM}\s*/\s*(?:4(?:[.,]0)?|5|6|10|20|100)(?![\d.,]*\d)"
_GRADES = [
    re.compile(_GRADE),
    re.compile(
        rf"(?i)\b(?:c?gpa|grades?|notes?|moyenne|average|avg|mention|score)\b\s*[:=]?\s*{_NUM}"
    ),
    re.compile(rf"(?i){_NUM}\s+(?:de\s+|of\s+)?(?:moyenne|average|gpa)\b"),
    re.compile(r"(?i)\btop\s+\d{1,3}(?:[.,]\d+)?\s*%"),
    re.compile(r"(?i)\b(?:rank(?:ed)?|classement|class rank)\s*[:#]?\s*\d+(?:\s*/\s*\d+)?"),
    re.compile(r"(?i)\bmention\s+(?:tr[eè]s\s+bien|assez\s+bien|bien|passable)\b"),
    re.compile(r"(?i)\b(?:(?:summa|magna)\s+)?cum\s+laude\b"),
    re.compile(r"(?i)\bfirst[- ]class(?:\s+honou?rs)?\b|\bupper\s+second\b|\b2:1\b"),
    re.compile(r"(?i)\bdean'?s\s+list\b|\bwith\s+(?:high\s+)?(?:distinction|honou?rs)\b"),
]
GRADE_MARK = re.compile(r"⟦G(\d+)⟧")
NOTE_MASK = "[note retirée]"
# Une place sans chiffre (un chiffre serait relu par les motifs suivants).
_PLACE = re.compile("\x00([\ue000-\uf8ff])\x00")


def _grades_masked(text: str) -> tuple[str, list[str]]:
    """Le texte, chaque note remplacée par une place (dans l'ordre), et les notes."""
    found: list[str] = []

    def put(m: re.Match) -> str:
        found.append(m.group(0))
        return f"\x00{chr(0xE000 + len(found))}\x00"

    out = text
    for pattern in _GRADES:
        out = pattern.sub(put, out)
    # Les places dans l'ordre du texte (les motifs passent l'un après l'autre).
    order = [ord(m.group(1)) - 0xE000 for m in _PLACE.finditer(out)]
    grades = [found[k - 1] for k in order]
    seen = iter(range(1, len(order) + 1))
    return _PLACE.sub(lambda _m: f"\x00{chr(0xE000 + next(seen))}\x00", out), grades


def mask_notes_text(text: str) -> str:
    """Les notes de la personne et son profil : une note scolaire n'y est jamais recopiée."""
    out, _ = _grades_masked(text)
    return _PLACE.sub(NOTE_MASK, cv_sheet.scrub(out))


# --- les termes d'une Correction -------------------------------------------------------------

_TOKEN = re.compile(r"[\w][\w+#.'’-]*", re.UNICODE)


def _words(text: str) -> frozenset[str]:
    return frozenset(text.split())


_STOP = _words(
    """a an the and or of to in on for with by from at as into over via per than then that this these
    those it its is are was were be been being has have had do does did not no but so if while which who
    whom whose what when where how all any each every both either neither more most less least very
    also only just about across after before during until up down out off own same such too can could
    will would should may might must shall our their his her my your we they i me us them he she you
    le la les un une des du de d l et ou en au aux pour par avec sans sur sous dans chez entre vers
    que qui quoi dont où ce cet cette ces son sa ses leur leurs mon ma mes ton ta tes notre nos votre
    vos je tu il elle on nous vous ils elles se ne pas plus moins très aussi être avoir est sont été
    a ont fait faire comme mais donc car ni"""
)
# Les intitulés d'une ligne de compétences (« Languages: », « Tools: ») ne sont pas des
# compétences — seulement à cette place (devant « : ») et seulement ces mots-là, ou ceux que la
# ligne d'origine emploie déjà comme intitulé (« ML & AI: »). Ailleurs, « Cloud » est un terme.
_LABEL_WORDS = _words(
    """languages language libraries library frameworks framework tools tool skills skill technologies
    technology databases database spoken other others platforms platform methods software langages
    langues outils compétences competences logiciels bibliothèques bibliotheques autres"""
)
_LABEL = re.compile(r"(?:^|[;·\n])\s*([^:;·\n]{1,40}):")
_URL = cv_sheet.URL_RX


def _fold(text: str) -> str:
    text = unicodedata.normalize("NFD", text or "")
    return "".join(c for c in text if not unicodedata.combining(c)).lower().replace("’", "'")


def _tokens(text: str) -> list[str]:
    """Les mots d'un texte, tels qu'ils sont écrits (« C++ », « Node.js », « price-time »)."""
    out = []
    for raw in _TOKEN.findall((text or "").replace("/", " ")):
        word = raw.rstrip(".'’-")
        if word:
            out.append(word)
    return out


def _stems(word: str) -> list[str]:
    """Le radical d'un mot, et ceux de ses morceaux s'il a des traits d'union (« major-error »)."""
    parts = [p for p in word.split("-") if len(p) >= 2] if "-" in word else []
    return [_stem(word), *(_stem(p) for p in parts)]


def _stem(word: str) -> str:
    w = _fold(word)
    for suffix in ("ing", "ed", "es", "s", "e"):
        if len(w) - len(suffix) >= 3 and w.endswith(suffix):
            return w[: -len(suffix)]
    return w


def _counts(word: str) -> bool:
    """Un mot qui peut porter un fait : ni un mot outil, ni un nombre (« go », « C » comptent)."""
    f = _fold(word)
    return (
        f not in _STOP
        and not re.fullmatch(r"[\d.,%+]+", f)
        and (len(f) >= 2 or word.isupper() or bool(re.search(r"[+#]", f)))
    )


def _label_words(text: str, allowed: set[str]) -> set[str]:
    """Les mots d'intitulé d'un texte (devant « : »), s'ils sont des intitulés connus ou ceux de
    la ligne d'origine (`allowed`)."""
    out = set()
    for m in _LABEL.finditer(text or ""):
        words = [_fold(w) for w in _tokens(m.group(1))]
        if all(w in _LABEL_WORDS or w in allowed or w in _STOP or w == "&" for w in words):
            out.update(words)
    return out


# --- les Sources -----------------------------------------------------------------------------


@dataclass
class Sources:
    """Le CV de base étiqueté (L1…), ce que la personne a écrit (N…), son profil (P), sa
    Demande en plus, et l'offre — ce qu'un Juge lit, et ce contre quoi une Correction se vérifie."""

    lines: list[dict]
    label: dict[str, str]  # id de Ligne → « L3 »
    by_label: dict[str, dict]  # « L3 » → Ligne
    masked: dict[str, tuple[str, list[str]]]  # id → (texte où chaque note est ⟦Gk⟧, notes k)
    notes: dict[str, str]  # id → ce que la personne a écrit (sans note ni coordonnée)
    profile: str
    offer: dict
    request: str = ""
    _vocab: dict[str, str] = field(default_factory=dict)  # radical → première source qui le dit

    @classmethod
    def of(
        cls,
        base: list[dict],
        sheets: dict[str, dict],
        profile: str,
        offer: dict,
        *,
        request: str = "",
    ) -> Sources:
        lines = sorted(base, key=lambda r: r.get("position") or 0)
        label = {r["id"]: f"L{i + 1}" for i, r in enumerate(lines)}
        by_label = {label[r["id"]]: r for r in lines}
        masked: dict[str, tuple[str, list[str]]] = {}
        count = 0
        for r in lines:
            text, grades = _grades_masked(str(r["text"]))
            text = _PLACE.sub(lambda m, at=count: f"⟦G{at + ord(m.group(1)) - 0xE000}⟧", text)
            masked[r["id"]] = (text, grades)
            count += len(grades)
        notes = {}
        for r in lines:
            written = cv_sheet.person_text((sheets or {}).get(r["id"]))
            if written:
                notes[r["id"]] = mask_notes_text(written)
        src = cls(
            lines,
            label,
            by_label,
            masked,
            notes,
            mask_notes_text(profile or ""),
            offer or {},
            request,
        )
        src._index()
        return src

    def _index(self) -> None:
        def add(text: str, where: str) -> None:
            for word in _tokens(text):
                for stem in _stems(word):
                    self._vocab.setdefault(stem, where)

        for r in self.lines:
            add(str(r["text"]), r["id"])
        for lid, written in self.notes.items():
            add(written, f"notes:{lid}")
        add(self.profile, "profile")
        add(self.request, REQUEST)

    def where(self, word: str) -> str | None:
        """La première source qui dit ce mot (ou chacun de ses morceaux) ; None sinon."""
        whole, *parts = _stems(word)
        if whole in self._vocab:
            return self._vocab[whole]
        if parts and all(p in self._vocab for p in parts):
            return self._vocab[parts[0]]
        return None

    def known_texts(self) -> list[str]:
        """Les textes d'où un nombre ou un lien peut venir (jamais l'offre)."""
        return [str(r["text"]) for r in self.lines] + [
            *self.notes.values(),
            self.profile,
            self.request,
        ]

    def grade_marks(self, line_id: str) -> dict[str, str]:
        """« ⟦G2⟧ » → la note qu'il remplace, pour une Ligne."""
        text, grades = self.masked[line_id]
        marks = GRADE_MARK.findall(text)
        return {f"⟦G{k}⟧": grades[i] for i, k in enumerate(marks)}

    def section_head(self, line: dict) -> bool:
        """La première entrée de sa rubrique (la rubrique se déplace par elle)."""
        same = [
            r
            for r in self.lines
            if r.get("section") == line.get("section") and r["kind"] != "bullet"
        ]
        return bool(same) and same[0]["id"] == line["id"]


# --- les consignes ---------------------------------------------------------------------------

_READINGS = {
    "ats": (
        "Tu es le filtre automatique (ATS) de l'employeur, réglé sur CETTE offre. Tu cherches ce qui "
        "ferait écarter le CV avant qu'un humain le lise : mots-clés de l'offre (compétences, outils, "
        "intitulés de poste) absents ou écrits autrement que dans l'offre, intitulés de diplôme ou de "
        "poste flous, dates sans mois ou incohérentes, rubriques aux noms non standard."
    ),
    "recruiter": (
        "Tu es le recruteur qui lit ce CV en dix secondes pour CE poste. Tu dis ce que tu vois en "
        "premier, et ce qui te fait passer au suivant : une ligne hors sujet ou mal perçue dans CE "
        "secteur, l'ordre des rubriques et des entrées (le plus pertinent pour ce poste doit venir "
        "en premier), une densité qui noie l'essentiel, une phrase trop longue, du jargon."
    ),
    "manager": (
        "Tu es le manager technique qui recevra le candidat en entretien pour CE poste. Tu dis ce que "
        "tu vas creuser et ce qui te fera douter : un chiffre que le candidat ne pourra pas défendre, "
        "une compétence listée sans aucune preuve ailleurs dans le CV, un terme vague, un rôle flou "
        "(seul ou en équipe), une technologie citée sans ce qui a été fait avec."
    ),
}


def system_prompt(judge: str) -> str:
    return "\n".join(
        [
            f"{JUDGE_TAG[judge]} {_READINGS[judge]} Ton but : trouver les raisons de REJETER cette candidature, les plus graves d'abord.",
            "",
            "Sources : les lignes du CV (L1, L2…), ce que la personne a écrit sur certaines lignes (N…) et son profil candidat (P). L'offre n'est PAS une source sur la personne.",
            "",
            "Règles, sans exception :",
            "1. Chaque objection cite UNE ligne (« L4 »), ou null si elle porte sur tout le CV.",
            "2. Gravité : « blocking » (tu rejettes pour ça), « important », « minor ».",
            "3. La raison tient en UNE phrase, en français.",
            "4. UNE correction par objection, parmi quatre : « rewrite » (le nouveau texte de la ligne), « clarify » (la même ligne, plus précise : le nouveau texte), « move » (« before » ou « after » une autre ligne du même niveau : une puce parmi les puces de son entrée, une entrée parmi celles de sa rubrique ; la première entrée d'une rubrique avant la première d'une autre déplace toute la rubrique), « remove ».",
            "5. Une correction ne fait que reformuler, préciser, réordonner ou retirer ce que disent les sources. N'ajoute aucun fait, aucun nombre, aucun outil, aucun lien, aucun nom qui n'y soit pas. Ne propose jamais d'ajouter une compétence que rien ne prouve : si l'offre demande ce que le CV ne prouve pas, dis-le dans la raison et mets « correction » à null — tu peux en revanche proposer de RETIRER une compétence listée sans preuve.",
            "6. ⟦G1⟧, ⟦G2⟧… sont des notes scolaires masquées pour toi seul : le vrai CV les montre en clair, n'en fais jamais une objection ; si tu réécris leur ligne, recopie chaque marque telle quelle, à sa place.",
            "7. Écris le nouveau texte dans la langue de la ligne, au format d'un CV (pas de « je »).",
            f"8. {MAX_OBJECTIONS} objections au plus, les plus graves d'abord ; aucune si rien ne ferait rejeter.",
            "",
            "Réponds UNIQUEMENT avec UN objet JSON de cette forme, sans texte autour :",
            json.dumps(
                {
                    "objections": [
                        {
                            "line": "L4",
                            "severity": "blocking | important | minor",
                            "reason": "…",
                            "correction": {"action": "rewrite | clarify | move | remove", "text": "…", "before": None, "after": None},
                        }
                    ]
                },
                ensure_ascii=False,
                separators=(",", ":"),
            ),
        ]
    )  # fmt: skip


def request_system_prompt() -> str:
    return "\n".join(
        [
            "La personne dit ce qu'elle veut changer dans son CV pour cette offre. Traduis sa demande en corrections de lignes, sans rien y ajouter.",
            "",
            "Sources : les lignes du CV (L1, L2…), ce que la personne a écrit (N…), son profil (P) et sa demande (D). Rien d'autre.",
            "",
            "Règles, sans exception :",
            "1. Chaque correction porte sur UNE ligne (« L4 ») : « rewrite » ou « clarify » (le nouveau texte de la ligne), « move » (« before » ou « after » une ligne du même niveau ; la première entrée d'une rubrique avant la première d'une autre déplace toute la rubrique), « remove ».",
            "2. Fais ce que dit la demande, rien de plus. N'ajoute aucun fait, nombre, outil, lien ou nom absent des sources ; jamais une compétence que rien ne prouve.",
            "3. ⟦G1⟧, ⟦G2⟧… sont des notes scolaires masquées pour toi seul (le vrai CV les montre) : recopie chaque marque telle quelle si tu réécris sa ligne.",
            "4. « reason » : ce que tu as compris de la demande, en une phrase, en français.",
            "5. Ce que la demande dit et que tu ne peux pas faire avec ces règles : n'en fais pas de correction.",
            "",
            "Réponds UNIQUEMENT avec UN objet JSON de cette forme, sans texte autour :",
            json.dumps(
                {"corrections": [{"line": "L4", "action": "rewrite | clarify | move | remove", "text": "…", "before": None, "after": None, "reason": "…"}]},
                ensure_ascii=False,
                separators=(",", ":"),
            ),
        ]
    )  # fmt: skip


def _one_line(text: str) -> str:
    return re.sub(r"\s*\n\s*", " · ", str(text or "")).strip()


def cv_block(src: Sources) -> str:
    """Le CV étiqueté, les notes (N…) et le profil (P), sans en-tête, note ni coordonnée."""
    out = ["Le CV, une ligne par entrée (l'en-tête et les coordonnées n'en font pas partie) :"]
    for r in src.lines:
        parent = r.get("parent_id")
        if r["kind"] == "bullet":
            tag = f"puce de {src.label[parent]}" if parent in src.label else "puce"
        else:
            # La rubrique est dite à part : le modèle ne la recopie pas dans le texte de la ligne.
            tag = cv_sheet.KIND_LABEL.get(r["kind"], r["kind"])
            tag += f", rubrique {r['section']}" if r.get("section") else ""
        text = cv_sheet.scrub(_one_line(src.masked[r["id"]][0]))
        out.append(f"{src.label[r['id']]} [{tag}] {text}")
    notes, used = [], 0
    for r in src.lines:
        written = src.notes.get(r["id"])
        if written and used + len(written) <= MAX_NOTES_CHARS:
            used += len(written)
            label = src.label[r["id"]]
            notes.append(
                f"N{label[1:]} (ce que la personne a écrit pour {label}) : {_one_line(written)}"
            )
    if notes:
        out += ["", *notes]
    if src.profile.strip():
        out += ["", "P (le profil candidat que la personne a rempli dans Kairo) :", src.profile]
    return "\n".join(out)


def offer_block(offer: dict) -> str:
    head = " · ".join(
        str(offer.get(k) or "").strip()
        for k in ("title", "company", "location")
        if str(offer.get(k) or "").strip()
    )
    body = re.sub(r"\n{3,}", "\n\n", str(offer.get("description") or "").strip())[:MAX_OFFER_CHARS]
    return "\n".join(
        ["L'offre :", head, body or "(l'annonce n'a pas de texte : seul l'intitulé est connu)"]
    )


def user_prompt(src: Sources) -> str:
    return "\n".join([offer_block(src.offer), "", cv_block(src)])


def request_prompt(src: Sources) -> str:
    return "\n".join(
        [
            offer_block(src.offer),
            "",
            cv_block(src),
            "",
            f"D (la demande de la personne) : {src.request}",
        ]
    )


# --- l'ancrage -------------------------------------------------------------------------------


def _str(value: object, limit: int) -> str:
    return str(value)[:limit].strip() if isinstance(value, str) else ""


def _move(src: Sources, line: dict, raw: dict) -> dict | None:
    """Un déplacement admis, en identifiants ; None sinon."""
    before, after = _str(raw.get("before"), 8).upper(), _str(raw.get("after"), 8).upper()
    ref = before or after
    target = src.by_label.get(ref)
    if not target or target["id"] == line["id"] or (before and after):
        return None
    moved = {
        "action": "move",
        "before": target["id"] if before else None,
        "after": target["id"] if after else None,
    }
    if line["kind"] == "bullet" or target["kind"] == "bullet":
        same = line["kind"] == target["kind"] == "bullet" and line.get("parent_id") == target.get(
            "parent_id"
        )
        return {**moved, "scope": "line"} if same else None
    if line.get("section") == target.get("section"):
        return {**moved, "scope": "line"}
    if src.section_head(line) and src.section_head(target):
        return {**moved, "scope": "section"}
    return None


def _text_correction(src: Sources, line: dict, raw_text: str) -> tuple[dict | None, dict | None]:
    """(correction, écart) pour « rewrite » / « clarify » : la Correction ancrée, ou la raison
    pour laquelle elle est écartée. (None, None) : rien à corriger (texte vide ou inchangé)."""
    text = raw_text
    marks = src.grade_marks(line["id"])
    if set(GRADE_MARK.findall(text)) != {k[2:-1] for k in marks} or any(
        text.count(k) != 1 for k in marks
    ):
        return None, {"why": "grade", "terms": []}
    for mark, grade in marks.items():
        text = text.replace(mark, grade)
    if cv_sheet.CONTACT_MASK in text or cv_sheet.CONTACT_RX.search(text) or NOTE_MASK in text:
        return None, {"why": "contact", "terms": []}
    text = re.sub(r"\s+", " ", text).strip()
    if not text or _fold(text) == _fold(re.sub(r"\s+", " ", str(line["text"])).strip()):
        return None, None
    known = src.known_texts()
    numbers = figures.added(text, *known)
    if numbers:
        return None, {"why": "number", "terms": numbers}
    folded = _fold(" ".join(known))
    links = [u for u in _URL.findall(text) if _fold(u).rstrip(".,;:") not in folded]
    if links:
        return None, {"why": "link", "terms": links}
    own = {stem for w in _tokens(str(line["text"])) for stem in _stems(w)}
    labels = _label_words(
        text, {m for g in _LABEL.findall(str(line["text"])) for m in map(_fold, _tokens(g))}
    )
    unsourced: list[str] = []
    origin: dict[str, str] = {}
    for word in _tokens(text):
        whole, *parts = _stems(word)
        mine = whole in own or (parts and all(p in own for p in parts))
        if (
            mine
            or _fold(word) in labels
            or not _counts(word)
            or word in origin
            or word in unsourced
        ):
            continue
        where = src.where(word)
        if where is None:
            unsourced.append(word)
        elif where != line["id"]:
            origin[word] = where
    if unsourced and line["kind"] == "skills":
        return None, {"why": "skill", "terms": unsourced}
    return {"text": text, "unsourced": unsourced, "from": origin}, None


def _reason(value: object) -> str:
    return cv_sheet.scrub(_str(value, MAX_REASON))


def ground_one(raw: object, judge: str, src: Sources) -> tuple[dict | None, int]:
    """Une Objection du modèle → l'Objection ancrée (ou None), et le nombre d'écarts (0 ou 1)."""
    if not isinstance(raw, dict):
        return None, 1
    reason = _reason(raw.get("reason"))
    # Une raison qui parle des marques ⟦G…⟧ juge le masquage de Kairo, pas le CV (le vrai CV
    # montre les notes) : écartée (essai réel du 21/10, le Recruteur y voyait un CV inachevé).
    if not reason or "⟦" in reason:
        return None, 1
    severity = raw.get("severity") if raw.get("severity") in SEVERITIES else "minor"
    if judge == REQUEST:
        severity = None
    label = _str(raw.get("line"), 8).upper()
    line = src.by_label.get(label) if label else None
    if label and line is None:
        return None, 1
    corr_raw = raw.get("correction") if judge != REQUEST else raw
    out = {
        "line": line["id"] if line else None,
        "severity": severity,
        "judges": [judge],
        "reasons": [{"judge": judge, "reason": reason}],
        "correction": None,
    }
    if not isinstance(corr_raw, dict) or line is None:
        return (out, 0) if judge != REQUEST and corr_raw is None else (None, 1)
    action = corr_raw.get("action")
    if action not in ACTIONS:
        return None, 1
    if action == "remove":
        out["correction"] = {"action": "remove"}
        return out, 0
    if action == "move":
        moved = _move(src, line, corr_raw)
        if moved is None:
            return {**out, "dropped": {"why": "move", "terms": []}}, 1
        out["correction"] = moved
        return out, 0
    corrected, dropped = _text_correction(src, line, _str(corr_raw.get("text"), MAX_TEXT))
    if dropped:
        return {**out, "dropped": dropped}, 1
    if corrected is None:
        return None, 1
    out["correction"] = {"action": action, **corrected}
    return out, 0


def ground(answer: object, judge: str, src: Sources) -> tuple[list[dict], int]:
    """La réponse d'un Juge → ses Objections ancrées (sans identifiant), et les écarts."""
    key = "corrections" if judge == REQUEST else "objections"
    items = answer.get(key) if isinstance(answer, dict) else None
    limit = MAX_REQUEST_CORRECTIONS if judge == REQUEST else MAX_OBJECTIONS
    kept, rejected = [], 0
    for raw in (items if isinstance(items, list) else [])[:limit]:
        objection, dropped = ground_one(raw, judge, src)
        rejected += dropped
        if objection is not None:
            kept.append(objection)
    return kept, rejected


def _key(objection: dict) -> tuple:
    corr = objection.get("correction")
    if corr:
        # Reformuler et préciser sont le même geste : un nouveau texte pour la Ligne.
        gesture = "text" if corr["action"] in ("rewrite", "clarify") else corr["action"]
        return (objection["line"], gesture, corr.get("before"), corr.get("after"))
    return (objection["line"], None, _fold(objection["reasons"][0]["reason"]))


def merge(by_judge: dict[str, list[dict]], src: Sources) -> list[dict]:
    """Les Objections des trois Juges, dédoublonnées (même Ligne, même geste) : les Juges et
    leurs raisons s'additionnent, la Gravité la plus haute l'emporte, la Correction est celle du
    Juge le plus sévère. Rangées par Gravité, puis dans l'ordre du CV ; identifiants o1, o2…"""
    rank = {s: i for i, s in enumerate(SEVERITIES)}
    merged: dict[tuple, dict] = {}
    for judge in JUDGES:
        for item in by_judge.get(judge, []):
            key = _key(item)
            seen = merged.get(key)
            if seen is None:
                merged[key] = {
                    **item,
                    "judges": list(item["judges"]),
                    "reasons": list(item["reasons"]),
                }
                continue
            seen["judges"] += [j for j in item["judges"] if j not in seen["judges"]]
            seen["reasons"] += item["reasons"]
            if rank[item["severity"]] < rank[seen["severity"]]:
                seen["severity"] = item["severity"]
                seen["correction"] = item["correction"]
    position = {r["id"]: r.get("position") or 0 for r in src.lines}
    ordered = sorted(
        merged.values(),
        key=lambda o: (rank[o["severity"]], position.get(o["line"], -1) if o["line"] else -1),
    )
    return [{"id": f"o{i + 1}", **o} for i, o in enumerate(ordered)]


def _answer(comp) -> dict:
    return (
        comp.structured if isinstance(comp.structured, dict) else cv_sheet.parse_answer(comp.text)
    )


def run_jury(llm_client, src: Sources) -> tuple[list[dict], int]:
    """Les trois Juges, en même temps (un appel chacun) ; leurs Objections dédoublonnées. Un
    Juge qui échoue fait échouer la passe (une exception remonte) : un jury à deux voix n'est
    pas le jury demandé."""
    prompt = user_prompt(src)
    with ThreadPoolExecutor(max_workers=len(JUDGES)) as pool:
        futures = {
            judge: pool.submit(
                llm_client.complete_structured, system_prompt(judge), prompt, MAX_OUTPUT_TOKENS
            )
            for judge in JUDGES
        }
        answers = {judge: _answer(f.result()) for judge, f in futures.items()}
    by_judge, rejected = {}, 0
    for judge, answer in answers.items():
        by_judge[judge], dropped = ground(answer, judge, src)
        rejected += dropped
    return merge(by_judge, src), rejected


def run_request(llm_client, src: Sources, start: int) -> tuple[list[dict], int]:
    """La Demande en plus → des Corrections ancrées, numérotées d{start}, d{start+1}…"""
    comp = llm_client.complete_structured(
        request_system_prompt(), request_prompt(src), REQUEST_OUTPUT_TOKENS
    )
    kept, rejected = ground(_answer(comp), REQUEST, src)
    return [{"id": f"d{start + i}", **c} for i, c in enumerate(kept)], rejected
