"""Adaptateur Greenhouse — schéma du formulaire via l'API PUBLIQUE des job boards
(pas de scraping DOM) :

    GET https://boards-api.greenhouse.io/v1/boards/{token}/jobs/{id}?questions=true

Le token de board vient de `opportunity.source` (`ats:greenhouse:<token>`) ou de
l'URL ; l'id du job vient de l'URL (`gh_jid=…`, `/jobs/<id>`, `/apply/<id>`).
L'envoi passe par le formulaire web (l'API d'envoi exige une clé employeur) :
`apply_url()` donne l'URL embed puis celle du job board.
"""

from __future__ import annotations

import json
import re
import urllib.parse
import urllib.request
from dataclasses import dataclass, field

API = "https://boards-api.greenhouse.io/v1/boards/{token}/jobs/{job_id}?questions=true"
_ID_RES = (
    re.compile(r"[?&]gh_jid=(\d+)"),
    re.compile(r"/jobs/(\d+)"),
    re.compile(r"/apply/(\d+)"),
    re.compile(r"[?&]token=(\d+)"),
)
_BOARD_RES = (
    re.compile(r"greenhouse\.io/(?:embed/job_app\?for=)?([a-z0-9_-]+)(?:/jobs/|&|$)", re.I),
    re.compile(r"job-boards\.greenhouse\.io/([a-z0-9_-]+)/", re.I),
)


@dataclass(slots=True)
class Question:
    label: str
    name: str  # nom du champ (first_name, question_123, question_456[])
    type: (
        str  # input_text, textarea, input_file, multi_value_single_select, multi_value_multi_select
    )
    required: bool
    options: list[str] = field(default_factory=list)
    description: str = ""
    block: str = "questions"  # questions | compliance | demographic | location
    # L'en-tête de la section où la page pose la question (relevé du copilote, `group`) : c'est
    # parfois lui seul qui dit ce qu'on attend (« VIDEO PROMPTS - URL », apply/expects.py).
    section: str = ""


def board_and_id(source: str | None, url: str | None) -> tuple[str | None, str | None]:
    token = None
    if source and source.startswith("ats:greenhouse:"):
        token = source.split(":", 2)[2].strip() or None
    job_id = None
    for rx in _ID_RES:
        m = rx.search(url or "")
        if m:
            job_id = m.group(1)
            break
    if token is None:
        for rx in _BOARD_RES:
            m = rx.search(url or "")
            if m:
                token = m.group(1)
                break
    return token, job_id


_TOKEN_RX = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{0,63}")


def valid_job(token: object, job_id: object) -> bool:
    """Un board et un identifiant d'annonce Greenhouse, rien d'autre (ni chemin, ni requête).
    Les deux peuvent venir d'un dossier, donc d'une donnée modifiable par son utilisateur."""
    return (
        bool(_TOKEN_RX.fullmatch(str(token or "")))
        and str(job_id or "").isascii()
        and str(job_id or "").isdigit()
    )


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_args, **_kwargs):
        return None


_OPENER = urllib.request.build_opener(_NoRedirect)


def fetch_schema(token: str, job_id: str, timeout: float = 20.0) -> dict:
    """Schéma du formulaire. Hôte fixe, identifiants validés, aucune redirection suivie : la
    requête ne peut aller qu'à l'API publique de Greenhouse."""
    if not valid_job(token, job_id):
        raise ValueError("board ou identifiant d'annonce Greenhouse invalide")
    req = urllib.request.Request(
        API.format(token=token, job_id=job_id), headers={"User-Agent": "kairo"}
    )
    with _OPENER.open(req, timeout=timeout) as res:  # noqa: S310 — hôte fixe Greenhouse
        return json.loads(res.read().decode("utf-8"))


EDUCATION_API = "https://boards-api.greenhouse.io/v1/boards/{token}/education/{what}"
MAX_SCHOOL_SEARCHES = 8
_MAX_PAGES = 5


def _get_json(url: str, timeout: float = 10.0) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": "kairo"})
    with _OPENER.open(req, timeout=timeout) as res:  # noqa: S310 — hôte fixe Greenhouse
        return json.loads(res.read().decode("utf-8"))


def _texts(get, url: str) -> list[str]:
    """Les libellés d'une liste du board, page après page (borné)."""
    out: list[str] = []
    for page in range(1, _MAX_PAGES + 1):
        sep = "&" if "?" in url else "?"
        data = get(url if page == 1 else f"{url}{sep}page={page}")
        items = data.get("items") if isinstance(data, dict) else None
        out += [str(i["text"]) for i in items or [] if isinstance(i, dict) and i.get("text")]
        meta = data.get("meta") if isinstance(data, dict) else None
        total = (meta or {}).get("total_count") or 0
        if not items or len(out) >= total:
            break
    return out


def fetch_education(
    token: str, school_names: list[str] | tuple[str, ...] = (), *, get=None
) -> dict:
    """Les listes du bloc « Education » d'un board : `degrees`, `disciplines`, et `schools` —
    les écoles que la recherche du board trouve pour les noms donnés (ceux du profil). Cette
    recherche est une sous-chaîne sensible aux accents : un sigle ou un nom accentué autrement
    ne trouve rien, d'où l'essai des mots du nom, un par un. Hôte fixe, board validé ; une
    liste qui ne répond pas est vide, les autres restent."""
    if not _TOKEN_RX.fullmatch(str(token or "")):
        raise ValueError("board Greenhouse invalide")
    get = get or _get_json
    base = EDUCATION_API.format(token=token, what="{what}")

    def listed(what: str, term: str | None = None) -> list[str]:
        url = base.format(what=what)
        if term is not None:
            url += "?" + urllib.parse.urlencode({"term": term})
        try:
            return _texts(get, url)
        except Exception:  # noqa: BLE001 — réseau, 404, JSON : cette liste manque, c'est tout
            return []

    names = [str(n).strip() for n in school_names if str(n or "").strip()]
    wanted = {" ".join(re.findall(r"\w+", n.lower())) for n in names}
    words = sorted(
        {w for n in names for w in re.findall(r"[^\W\d_]{5,}", n)},
        key=lambda w: (not w.isascii(), -len(w)),
    )
    schools: list[str] = []
    for term in list(dict.fromkeys([*names, *words]))[:MAX_SCHOOL_SEARCHES]:
        found = listed("schools", term)
        schools += [s for s in found if s not in schools]
        if any(" ".join(re.findall(r"\w+", s.lower())) in wanted for s in found):
            break  # un des noms EST une option : inutile de chercher plus loin
    return {
        "degrees": listed("degrees"),
        "disciplines": listed("disciplines"),
        "schools": schools[:200],
    }


def apply_urls(token: str, job_id: str) -> list[str]:
    return [
        f"https://boards.greenhouse.io/embed/job_app?for={token}&token={job_id}",
        f"https://job-boards.greenhouse.io/{token}/jobs/{job_id}",
    ]


def _question(q: dict, block: str) -> Question:
    fld = (q.get("fields") or [{}])[0]
    return Question(
        label=" ".join(str(q.get("label") or "").split()),
        name=str(fld.get("name") or ""),
        type=str(fld.get("type") or "input_text"),
        required=bool(q.get("required")),
        options=[
            str(v.get("label")) for v in fld.get("values") or [] if v.get("label") is not None
        ],
        description=" ".join(re.sub(r"<[^>]+>", " ", str(q.get("description") or "")).split()),
        block=block,
    )


def questions(schema: dict) -> list[Question]:
    """Toutes les questions du formulaire, blocs de conformité / démographiques inclus
    (marqués pour être traités comme SENSIBLES par le planificateur)."""
    out = [_question(q, "questions") for q in schema.get("questions") or []]
    out += [_question(q, "location") for q in schema.get("location_questions") or []]
    for block in schema.get("compliance") or []:
        out += [_question(q, "compliance") for q in block.get("questions") or []]
    demo = schema.get("demographic_questions") or {}
    for q in demo.get("questions") or []:
        answers = q.get("answer_options") or []
        out.append(
            Question(
                label=" ".join(str(q.get("label") or "").split()),
                name=f"demographic_{q.get('id')}",
                type="multi_value_single_select",
                required=bool(q.get("required")),
                options=[str(a.get("label")) for a in answers],
                block="demographic",
            )
        )
    return out


def job_summary(schema: dict) -> dict:
    meta = {str(m.get("name")): m.get("value") for m in schema.get("metadata") or []}
    return {
        "title": schema.get("title"),
        "company": schema.get("company_name"),
        "location": (schema.get("location") or {}).get("name"),
        "url": schema.get("absolute_url"),
        "employment_type": meta.get("Employment Type"),
        "duration": meta.get("Duration"),
        "deadline": schema.get("application_deadline"),
    }
