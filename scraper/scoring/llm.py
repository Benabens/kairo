"""Notation LLM des offres restantes (après le pré-filtre à règles).

Ce module est l'INTERFACE des scripts (score.py, rescore.py, deadlines_llm.py,
requirements.py, apply_plan.py) : prompt de notation, parsing, repli
déterministe, client orchestrateur et fabrique. Le reste est découpé :

- `scoring/backends.py` — le TRANSPORT : `ClaudeCLIBackend` (Claude Code en
  session isolée, abonnement, non facturé) et `SDKBackend` (API officielle ou
  proxy compatible, facturé) ;
- `scoring/limiter.py` — le budget de concurrence GLOBAL (slots inter-processus,
  1 seul sur batterie) pris autour de chaque appel réel ;
- `scoring/routing.py` — quel backend pour quel utilisateur (`backend_for`,
  `resolve_for_user` avec ses garde-fous : le propriétaire attend si la CLI est
  indisponible, un externe ne passe jamais par l'abonnement).

Le backend d'un run se choisit par le routage (propriétaire → `claude-cli`,
externe → `sdk`). Si le backend retenu est indisponible, `resolve_client` retombe
en mock — signalé — et `routing.resolve_for_user` transforme ce mock en
`BackendUnavailable` (le job attend) ; en `failure_mode="none"` rien n'est jamais
inventé.

Chaque appel note ~20 offres à la fois (JSON contraint par schéma quand le
backend le permet, parsing tolérant sinon), et **re-catégorise le `kind` réel**
(un poste « Senior » étiqueté stage devient ``job``).
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import threading
import time
from collections.abc import Callable, Iterable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path

from . import limiter, models
from .backends import (
    Backend,
    BilledFailure,
    ClaudeCLIBackend,
    Completion,
    SDKBackend,
    _find_claude_binary,
)
from .batches import BatchItem, MessageBatchRunner
from .rules import _matches, _token_re

# Modèle en service : `scoring/models.py` (KAIRO_LLM_MODEL, sinon DEFAULT_MODEL de la table).
DEFAULT_MODEL = models.configured_model()


def default_model() -> str:
    """Modèle par défaut, lu au moment de l'appel (après chargement de `.env`)."""
    return models.configured_model()


def default_backend() -> str | None:
    """Surcharge explicite du backend par l'environnement (`KAIRO_LLM_BACKEND`), sinon
    None = routage par utilisateur (`scoring/routing.py`)."""
    raw = (os.environ.get("KAIRO_LLM_BACKEND") or "").strip().lower()
    return raw or None


VALID_KINDS = {"internship", "job", "program"}


@dataclass(slots=True)
class Scored:
    score: int
    reason: str
    kind: str  # kind_corrigé


# Plafond « type de contrat » (26/09) : un poste SALARIÉ (kind corrigé = job)
# ne dépasse jamais JOB_CEILING, même si le LLM s'est laissé séduire par une
# firme d'exception — ce n'est pas ce que le profil cherche. Déterministe et
# tracé dans la raison ; un vrai stage mal étiqueté sort du plafond parce que
# le LLM corrige son kind en « internship ».
JOB_CEILING = 49
JOB_CEILING_NOTE = "plafonné à 49 : poste salarié"


def apply_contract_ceiling(sc: Scored) -> Scored:
    if sc.kind == "job" and sc.score > JOB_CEILING:
        return Scored(JOB_CEILING, f"{sc.reason} · {JOB_CEILING_NOTE}", sc.kind)
    return sc


@dataclass(slots=True)
class Stats:
    calls: int = 0
    real_batches: int = 0
    mock_batches: int = 0
    # Lots laissés SANS score après échec LLM (failure_mode="none", CI).
    skipped_batches: int = 0
    # Tokens d'entrée TOTAUX (non cachés + lus en cache + écrits en cache).
    input_tokens: int = 0
    output_tokens: int = 0
    cache_read_tokens: int = 0
    cache_write_tokens: int = 0
    cost_usd: float = 0.0
    errors: list[str] = field(default_factory=list)


# --------------------------------------------------------------------------- #
# Prompt
# --------------------------------------------------------------------------- #
def _clip(text: str | None, n: int = 240) -> str:
    if not text:
        return "(vide)"
    s = re.sub(r"\s+", " ", text).strip()
    return (s[:n] + "…") if len(s) > n else s or "(vide)"


# Schéma de la réponse de notation (structured outputs SDK, `--json-schema` CLI) :
# un objet {"items": [...]} — les sorties contraintes exigent un objet racine.
SCORE_SCHEMA: dict = {
    "type": "object",
    "properties": {
        "items": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "i": {"type": "integer"},
                    "score": {"type": "integer"},
                    "reason": {"type": "string"},
                    "kind": {"type": "string", "enum": sorted(VALID_KINDS)},
                },
                "required": ["i", "score", "reason", "kind"],
                "additionalProperties": False,
            },
        }
    },
    "required": ["items"],
    "additionalProperties": False,
}


def build_prompt(profile: dict, offers: list[dict]) -> tuple[str, str]:
    """Construit (system, user) — toujours séparés, quel que soit le backend."""
    all_keywords = list(dict.fromkeys(
        [*profile.get("keywords", []), *profile.get("core_keywords", [])]
    ))
    kw = ", ".join(all_keywords[:35])
    domains = ", ".join(profile.get("domains", []))
    priority_companies = ", ".join(profile.get("priority_companies", [])[:40])
    avoid = ", ".join(profile.get("exclude_keywords", [])[:12])
    system = (
        "Tu es un filtre de pertinence pour un chercheur d'opportunités.\n\n"
        f"PROFIL : {' '.join(profile.get('headline', '').split())}\n"
        f"CONTEXTE GLOBAL : {' '.join(profile.get('global_context', '').split())}\n"
        f"DOMAINES : {domains}.\n"
        f"FIRMES PRIORITAIRES : {priority_companies}.\n"
        f"Recherche notamment : {kw}.\n"
        f"À éviter : {avoid}.\n"
        "Géographie : recherche MONDIALE. N'abaisse jamais une offre uniquement "
        "à cause de son pays ; utilise surtout l'adéquation du rôle et l'éligibilité.\n\n"
        "Pour CHAQUE offre numérotée, renvoie :\n"
        "- score : entier 0-100 de pertinence pour ce profil ;\n"
        "- reason : UNE phrase courte en français (le pourquoi du score) ;\n"
        "- kind : le VRAI type déduit du titre — \"internship\" (stage), "
        "\"job\" (poste salarié) ou \"program\" (graduate program / fellowship / "
        "résidence). Corrige l'étiquette annoncée si besoin : un poste "
        "« Senior »/« Lead »/« Manager » n'est PAS un stage → \"job\".\n\n"
        "Barème :\n"
        "- 80-100 : STAGE (ou programme court ouvert à un étudiant de bachelor) dans un "
        "des domaines ; le prestige d'une firme d'exception est un bonus POUR UN STAGE, "
        "jamais une raison suffisante pour sur-noter un métier non technique.\n"
        "- 50-79 : stage dans un domaine pertinent mais adéquation imparfaite, ou stage "
        "hors domaines dans une firme d'exception.\n"
        "- 0-49 : métier non technique sans rapport, séniorité clairement élevée, ou "
        "poste salarié (voir ci-dessous).\n"
        "TYPE DE CONTRAT (règle ferme) : un poste SALARIÉ — full-time, new-grad, "
        "graduate, campus full-time, entry-level, junior, PhD — n'est PAS ce que ce "
        "profil cherche : au plus 49, même dans une firme prioritaire ou d'exception, "
        "et la raison doit dire « poste salarié ». Seule exception : un vrai stage mal "
        "étiqueté « job ». Une techno ou une compétence manquante ne baisse JAMAIS une "
        "note : seuls comptent le type de contrat, le domaine et l'accessibilité.\n\n"
        "Réponds UNIQUEMENT par un objet JSON {\"items\": [...]} — un objet par offre, "
        "dans l'ordre, sans aucun texte autour :\n"
        '{"items":[{"i":1,"score":87,"reason":"…","kind":"internship"}, …]}'
    )

    lines: list[str] = []
    for i, o in enumerate(offers, start=1):
        lines.append(
            f"Offre {i}\n"
            f"Titre: {(o.get('title') or '').strip()}\n"
            f"Société: {(o.get('company') or '').strip() or '(inconnue)'}\n"
            f"Lieu: {(o.get('location') or '').strip() or '(inconnu)'}\n"
            f"Type annoncé: {(o.get('kind') or 'job').strip()}\n"
            f"Description: {_clip(o.get('description'))}"
        )
    user = f"{len(offers)} offres à noter :\n\n" + "\n\n".join(lines)
    return system, user


# --------------------------------------------------------------------------- #
# Parsing robuste de la réponse
# --------------------------------------------------------------------------- #
def _unwrap_items(data: object) -> list | None:
    """Un tableau, ou un objet {"items": [...]} (forme contrainte par schéma)."""
    if isinstance(data, list):
        return data
    if isinstance(data, dict) and isinstance(data.get("items"), list):
        return data["items"]
    return None


def items_of(comp: Completion) -> list:
    """Les objets d'une réponse : la forme structurée si le schéma a été honoré, sinon
    le texte (parsing tolérant). ValueError si rien n'est lisible."""
    items = _unwrap_items(comp.structured)
    return items if items is not None else _extract_json_array(comp.text)


def content_key(ids: Iterable[object]) -> str:
    """Identifiant STABLE d'un lot pour Message Batches (`custom_id`, ≤ 64 caractères) :
    empreinte des ids des lignes, jamais leur position — après une interruption, un lot
    ne reprend que si la sélection est exactement la même."""
    raw = ",".join(str(i) for i in ids)
    return "k" + hashlib.sha1(raw.encode("utf-8")).hexdigest()[:24]


def _extract_json_array(text: str) -> list:
    """Extrait le tableau JSON (tolère les ```fences```, le texte autour, et la
    forme {"items": [...]} produite sous schéma)."""
    t = text.strip()
    t = re.sub(r"^```(?:json)?\s*", "", t)
    t = re.sub(r"\s*```$", "", t).strip()
    try:
        items = _unwrap_items(json.loads(t))
        if items is not None:
            return items
    except json.JSONDecodeError:
        pass
    # Décode UN document depuis le premier « [ » ou « { » ; ignore le texte qui
    # suit (raw_decode ne se laisse pas piéger par un « ] » dans une phrase finale).
    starts = [p for p in (t.find("["), t.find("{")) if p != -1]
    for start in sorted(starts):
        try:
            data, _ = json.JSONDecoder().raw_decode(t[start:])
        except json.JSONDecodeError:
            continue
        items = _unwrap_items(data)
        if items is not None:
            return items
    raise ValueError("aucun tableau JSON dans la réponse")


def parse_items(
    data: list,
    offers: list[dict],
    profile: dict,
    flags: list[list[str]],
    on_missing: str = "mock",
    post: Callable[[Scored], Scored] = apply_contract_ceiling,
) -> list[Scored | None]:
    """Objets LLM (déjà décodés) → un `Scored` par offre, dans l'ordre. `post` : règle
    déterministe appliquée à chaque note (le plafond « poste salarié » de Ben par défaut)."""
    by_index: dict[int, dict] = {}
    for pos, obj in enumerate(data, start=1):
        if not isinstance(obj, dict):
            continue
        try:
            idx = int(obj.get("i", pos))
        except (TypeError, ValueError):
            idx = pos  # « i » malformé → on retombe sur l'ordre
        by_index[idx] = obj

    out: list[Scored | None] = []
    for i, offer in enumerate(offers, start=1):
        obj = by_index.get(i)
        if not obj:
            out.append(None if on_missing == "none" else mock_score(offer, profile, flags[i - 1]))
            continue
        try:
            score = max(0, min(100, int(round(float(obj["score"])))))
        except (KeyError, TypeError, ValueError):
            out.append(None if on_missing == "none" else mock_score(offer, profile, flags[i - 1]))
            continue
        reason = str(obj.get("reason") or "").strip() or "(sans raison)"
        kind = str(obj.get("kind") or "").strip().lower()
        if kind not in VALID_KINDS:
            kind = (offer.get("kind") or "job").strip()
        out.append(post(Scored(score, reason, kind)))
    return out


def parse_batch(
    text: str,
    offers: list[dict],
    profile: dict,
    flags: list[list[str]],
    on_missing: str = "mock",
) -> list[Scored | None]:
    """Réponse LLM (texte) → un `Scored` par offre, dans l'ordre.

    Une offre absente de la réponse (ou au score illisible) reçoit un score
    heuristique (`on_missing="mock"`, défaut local) ou `None`
    (`on_missing="none"`) — jamais un score inventé quand l'appelant l'interdit.
    """
    return parse_items(_extract_json_array(text), offers, profile, flags, on_missing)


# --------------------------------------------------------------------------- #
# Fallback mock déterministe (aucun réseau)
# --------------------------------------------------------------------------- #
_STRONG = (
    "machine learning", "deep learning", "research", "data scientist",
    "data engineer", "software engineer", "security engineer", "cybersecurity",
    "quantitative", "algorithmic trading", "financial engineering", "platform engineer",
    "distributed systems", "robotics", "ml", "ai", "nlp", "llm", "computer vision",
)
_INTERN = ("intern", "internship", "stage", "apprenti", "alternance", "graduate")

# Marqueur d'un score de repli : rescore.py, score.py et l'app (badge
# « provisoire », tri) s'appuient sur ce préfixe — ne pas le changer seul.
HEURISTIC_PREFIX = "[heuristique]"

# Plafond d'un score de repli. Une heuristique ne lit que le titre et la
# société : elle ne produit JAMAIS une note « Très bon » ou « Excellent »
# (80+), paliers réservés aux vraies évaluations LLM. Avant ce plafond, la
# somme des bonus montait à 107 (tronquée à 100) : 26 offres affichaient 100
# en tête de l'Inbox avec une note inventée — un repli ne doit pas produire
# la note maximale. Les poids ci-dessous totalisent exactement MOCK_CEILING.
MOCK_CEILING = 79


def mock_score(offer: dict, profile: dict, flags: list[str]) -> Scored:
    title = (offer.get("title") or "").strip()
    company = (offer.get("company") or "").strip()
    location = (offer.get("location") or "").strip()
    kind = (offer.get("kind") or "job").strip()
    hay = f"{title} {company}".lower()

    keywords = list(dict.fromkeys(
        [*profile.get("keywords", []), *profile.get("core_keywords", [])]
    ))
    positives = _matches(hay, keywords)
    score = 40 + min(len(positives) * 5, 15)  # 40-55 : signal mots-clés
    bits: list[str] = []

    if any(_token_re(s).search(hay) for s in _STRONG):
        score += 6
        bits.append("coeur ML/SWE")

    priority = _matches(company.lower(), profile.get("priority_companies", []))
    if priority:
        score += 8
        bits.append(f"firme prioritaire ({priority[0]})")

    intern_words = any(_token_re(w).search(title.lower()) for w in _INTERN)
    kind_corr = kind
    if intern_words:
        kind_corr = "internship"
    seniority = _matches(title, profile.get("seniority_terms", []))
    if seniority:
        score -= 25
        kind_corr = "job"
        bits.append(f"séniorité ({seniority[0]}) → poste, pas stage")
    elif kind == "internship" and intern_words:
        score += 6
        bits.append("stage confirmé")

    geo = _matches(location.lower(), profile.get("locations", []))
    if geo:
        score += 4
        bits.append(f"zone cible ({geo[0]})")

    if "aucun-signal-tech" in flags or not positives:
        score -= 15
        bits.append("peu de signal tech")

    score = max(0, min(MOCK_CEILING, score))
    reason = f"{HEURISTIC_PREFIX} " + ("; ".join(bits) if bits else "pertinence moyenne")
    return Scored(score, reason, kind_corr)


def mock_score_batch(
    profile: dict, offers: list[dict], flags: list[list[str]]
) -> list[Scored]:
    return [apply_contract_ceiling(mock_score(o, profile, flags[i])) for i, o in enumerate(offers)]


# --------------------------------------------------------------------------- #
# Client orchestrateur
# --------------------------------------------------------------------------- #
# Une requête de complétion : (system, user, max_out, schéma JSON ou None).
Request = tuple[str, str, int, dict | None]


class LLMClient:
    """Orchestre prompt → complétion → parse, par-dessus un backend de transport.

    - `backend` : adaptateur (`scoring/backends.py`). Sans backend, la sous-classe
      fournit `_complete(system, user, max_out)` → (texte, coût, in, out) — c'est
      le point d'entrée des clients simulés des tests.
    - chaque appel RÉEL (`backend.real`) prend un slot du limiteur global
      (`scoring/limiter.py`) — mock et clients de test n'en prennent jamais ;
    - `schema` : schéma JSON de la réponse de notation, transmis au backend
      (structured outputs SDK, `--json-schema` CLI) ; `None` = parsing tolérant.

    En cas d'échec d'un lot, le repli dépend de ``failure_mode`` :
    - ``"mock"`` (défaut, local) : scores heuristiques déterministes ;
    - ``"none"`` (CI) : le lot ressort en ``None`` par offre — AUCUN score
      inventé n'est jamais écrit en base, un run ultérieur les notera.
    """

    mode = "mock"
    name = "mock"
    # Appels facturés à l'usage (API officielle) — faux pour la CLI (abonnement) et le mock.
    billed = False
    # Appels réels (consomment un slot du limiteur global).
    real = False

    def __init__(
        self,
        model: str = DEFAULT_MODEL,
        failure_mode: str = "mock",
        backend: Backend | None = None,
        limiter_config: limiter.LimiterConfig | None = None,
    ) -> None:
        self.model = model
        self.failure_mode = failure_mode
        self.backend = backend
        if backend is not None:
            self.mode = backend.mode
            self.name = backend.name
            self.billed = backend.billed
            self.real = backend.real
        self.limiter_config = limiter_config  # None = ~/.kairo/locks, budget global
        self.schema: dict | None = SCORE_SCHEMA
        # Prompt et règle d'après-note : ceux du propriétaire par défaut. La notation d'un
        # autre compte (scoring/account.py) pose les siens — jamais le barème de Ben.
        self.prompt_builder: Callable[[dict, list[dict]], tuple[str, str]] = build_prompt
        self.postprocess: Callable[[Scored], Scored] = apply_contract_ceiling
        # Jobs de masse sdk : un `MessageBatchRunner` branché ici fait passer
        # `complete_many` / `score_batches` par l'API Message Batches (point 5).
        self.batch_runner: MessageBatchRunner | None = None
        self.stats = Stats()
        # Nouvelles tentatives d'un lot avant de le déclarer en échec (0 = aucune).
        self.retries = 0
        # Un backend qui échoue dès son premier lot est abandonné pour tout le
        # run (évite 50 timeouts d'affilée). `False` : l'appelant gère lui-même
        # l'arrêt (rescore.py compte les échecs consécutifs).
        self.auto_degrade = True
        self._had_success = False
        self._degraded = False
        self._lock = threading.Lock()  # score_batch peut tourner sur plusieurs threads

    # -- transport ---------------------------------------------------------- #
    def _complete(
        self, system: str, user: str, max_out: int
    ) -> tuple[str, float, int, int]:
        """Sans backend : (texte, coût_usd, input_tokens, output_tokens). À surcharger."""
        raise NotImplementedError

    def _call(self, system: str, user: str, max_out: int, schema: dict | None) -> Completion:
        if self.backend is None:
            text, cost, itok, otok = self._complete(system, user, max_out)
            return Completion(text=text, input_tokens=itok, output_tokens=otok, cost_usd=cost)
        if self.backend.real:
            with limiter.llm_slot(self.limiter_config):
                return self.backend.complete(system, user, max_out, schema)
        return self.backend.complete(system, user, max_out, schema)

    def record_error(self, exc: BaseException) -> None:
        """Journalise une exception (dédoublonnée dans le compte-rendu) — thread-safe.
        Une réponse facturée mais inutilisable (`BilledFailure`) est aussi COMPTÉE."""
        with self._lock:
            self.stats.errors.append(f"{type(exc).__name__}: {exc}")
        if isinstance(exc, BilledFailure):
            self._account_billed(exc.completion)

    def _account_billed(self, comp: Completion) -> None:
        """Appel payé sans résultat exploitable : son coût et ses tokens entrent dans
        l'usage (donc dans les plafonds du compte), pas dans les lots réussis."""
        with self._lock:
            self.stats.calls += 1
            self.stats.cost_usd += comp.cost_usd
            self.stats.input_tokens += comp.total_input_tokens
            self.stats.output_tokens += comp.output_tokens
            self.stats.cache_read_tokens += comp.cache_read_tokens
            self.stats.cache_write_tokens += comp.cache_write_tokens

    def _account(self, comp: Completion) -> None:
        with self._lock:
            self._had_success = True
            self.stats.calls += 1
            self.stats.real_batches += 1
            self.stats.cost_usd += comp.cost_usd
            self.stats.input_tokens += comp.total_input_tokens
            self.stats.output_tokens += comp.output_tokens
            self.stats.cache_read_tokens += comp.cache_read_tokens
            self.stats.cache_write_tokens += comp.cache_write_tokens

    @property
    def batch_mode(self) -> bool:
        return self.batch_runner is not None

    def _complete_one(self, request: Request) -> Completion | None:
        try:
            comp = self._call(*request)
        except Exception as exc:  # noqa: BLE001 — une requête qui plante ne bloque rien
            self.record_error(exc)
            return None
        self._account(comp)
        return comp

    def complete_many(
        self, requests: list[Request], keys: list[str] | None = None
    ) -> list[Completion | None]:
        """Complétions de requêtes INDÉPENDANTES (system, user, max_out, schéma) ;
        None = échec de cette requête (journalisé). Appels directs, un par un, sauf
        en `batch_mode` : un seul lot Message Batches, résultats réalignés par index.
        `keys` (facultatif) = `custom_id` STABLE par requête (`content_key`) : c'est
        ce qui rend la reprise d'un lot sûre après une interruption."""
        if self.batch_runner is None:
            return [self._complete_one(r) for r in requests]
        ids = keys if keys is not None else [str(i) for i in range(len(requests))]
        items = [
            BatchItem(cid, system, user, max_out, schema)
            for cid, (system, user, max_out, schema) in zip(ids, requests, strict=True)
        ]
        results = self.batch_runner.run(items)
        out: list[Completion | None] = []
        for cid in ids:
            res = results.get(cid)
            if isinstance(res, Completion):
                self._account(res)
                out.append(res)
            else:
                with self._lock:
                    self.stats.errors.append(
                        f"BatchError: {getattr(res, 'kind', '?')} {getattr(res, 'message', '')}"
                    )
                billed = getattr(res, "completion", None)
                if billed is not None:  # réponse du lot reçue et payée, mais inutilisable
                    self._account_billed(billed)
                out.append(None)
        return out

    def complete_each(
        self,
        requests: list[Request],
        keys: list[str] | None = None,
        pool: ThreadPoolExecutor | None = None,
    ) -> list[Completion | None]:
        """Une vague de requêtes : en `batch_mode` un seul lot Message Batches, sinon
        des appels directs en parallèle sur `pool` (ou un par un). None = échec."""
        if self.batch_runner is not None:
            return self.complete_many(requests, keys)
        if pool is None:
            return [self._complete_one(r) for r in requests]
        return list(pool.map(self._complete_one, requests))

    # -- usages hors notation ------------------------------------------------ #
    def complete_structured(
        self, system: str, user: str, max_out: int = 4096, schema: dict | None = None
    ) -> Completion:
        """Une complétion brute, comptabilisée dans `stats` ; `schema` contraint la
        réponse quand le backend le permet (`Completion.structured`). Aucune logique
        de repli — une exception remonte telle quelle à l'appelant."""
        try:
            comp = self._call(system, user, max_out, schema)
        except BilledFailure as exc:
            self._account_billed(exc.completion)  # payée même si elle remonte en erreur
            raise
        self._account(comp)
        return comp

    def complete(
        self, system: str, user: str, max_out: int = 4096, schema: dict | None = None
    ) -> str:
        """Texte d'une complétion brute (deadlines_llm.py, requirements.py, apply)."""
        return self.complete_structured(system, user, max_out, schema).text

    # -- notation ------------------------------------------------------------ #
    def _fallback(
        self, profile: dict, offers: list[dict], flags: list[list[str]]
    ) -> list[Scored | None]:
        with self._lock:
            if self.failure_mode == "none":
                self.stats.skipped_batches += 1
                return [None] * len(offers)
            self.stats.mock_batches += 1
        return mock_score_batch(profile, offers, flags)

    def score_batch(
        self, profile: dict, offers: list[dict], flags: list[list[str]]
    ) -> list[Scored | None]:
        if self._degraded:
            return self._fallback(profile, offers, flags)

        system, user = self.prompt_builder(profile, offers)
        # ~90 tokens/offre (JSON + raison FR) + marge ; borné pour éviter la troncature.
        max_out = min(8192, 512 + len(offers) * 90)
        # Sans repli heuristique autorisé, une offre absente de la réponse reste None.
        on_missing = "none" if self.failure_mode == "none" else "mock"
        for attempt in range(self.retries + 1):
            comp = None
            try:
                comp = self._call(system, user, max_out, self.schema)
                scored = parse_items(
                    items_of(comp), offers, profile, flags, on_missing, self.postprocess
                )
                break
            except Exception as exc:  # noqa: BLE001 — un lot qui plante ne bloque rien
                self.record_error(exc)
                if comp is not None:  # reçue (payée), mais illisible une fois analysée
                    self._account_billed(comp)
                if attempt < self.retries:
                    time.sleep(1.5 * (attempt + 1))  # court répit : CLI/API parfois capricieuses
        else:
            with self._lock:
                if self.auto_degrade and not self._had_success:
                    self._degraded = True  # backend indisponible dès le 1er appel
            return self._fallback(profile, offers, flags)

        self._account(comp)
        return scored

    def score_batches(
        self, profile: dict, batches: list[list[dict]], flags: list[list[list[str]]]
    ) -> list[list[Scored | None]]:
        """Plusieurs lots d'un coup (jobs de masse) : un seul lot Message Batches en
        `batch_mode`, sinon `score_batch` lot après lot. Un lot en échec suit
        `failure_mode` (None par offre, jamais rien d'inventé en « none »)."""
        if self.batch_runner is None:
            return [self.score_batch(profile, b, f) for b, f in zip(batches, flags, strict=True)]
        on_missing = "none" if self.failure_mode == "none" else "mock"
        requests: list[Request] = []
        keys: list[str] = []
        for i, offers in enumerate(batches):
            system, user = self.prompt_builder(profile, offers)
            requests.append((system, user, min(8192, 512 + len(offers) * 90), self.schema))
            ids = [o.get("id") for o in offers]
            keys.append(content_key(ids) if all(ids) else str(i))
        out: list[list[Scored | None]] = []
        comps = self.complete_many(requests, keys)
        for offers, fl, comp in zip(batches, flags, comps, strict=True):
            if comp is None:
                out.append(self._fallback(profile, offers, fl))
                continue
            try:
                out.append(
                    parse_items(items_of(comp), offers, profile, fl, on_missing, self.postprocess)
                )
            except Exception as exc:  # noqa: BLE001
                self.record_error(exc)
                out.append(self._fallback(profile, offers, fl))
        return out


class MockClient(LLMClient):
    mode = "mock déterministe (aucun LLM)"
    name = "mock"

    def score_batch(self, profile, offers, flags):  # type: ignore[override]
        self.stats.mock_batches += 1
        return mock_score_batch(profile, offers, flags)


class SDKClient(LLMClient):
    """API Claude officielle OU proxy compatible (backend `sdk`, facturé)."""

    def __init__(self, model: str = DEFAULT_MODEL, client: object = None) -> None:
        super().__init__(model, backend=SDKBackend(model, client=client))


class ClaudeCLIClient(LLMClient):
    """Binaire Claude Code en session isolée (backend `claude-cli`, abonnement)."""

    def __init__(self, model: str = DEFAULT_MODEL, binary: str | None = None) -> None:
        super().__init__(model, backend=ClaudeCLIBackend(model, binary=binary))
        self.binary = self.backend.binary  # type: ignore[union-attr]
        # Les workers claude-cli s'effacent devant le travail interactif (nice 10,
        # hérité par chaque `claude -p`).
        limiter.lower_priority()


# --------------------------------------------------------------------------- #
# Compte-rendu d'usage (worker de la file : --usage-json)
# --------------------------------------------------------------------------- #
def usage_summary(client: LLMClient, **extra: object) -> dict:
    """Compteurs d'un run (backend, modèle, tokens, coût) + compteurs propres au script."""
    st = client.stats
    return {
        "backend": client.name,
        "mode": client.mode,
        "model": client.model,
        "billed": bool(client.billed),
        "calls": st.calls,
        "input_tokens": st.input_tokens,
        "output_tokens": st.output_tokens,
        "cache_read_tokens": st.cache_read_tokens,
        "cache_write_tokens": st.cache_write_tokens,
        "cost_usd": round(st.cost_usd, 6),
        "errors": list(dict.fromkeys(st.errors))[:5],
        **extra,
    }


def write_usage_json(path: str | None, client: LLMClient | None, **extra: object) -> None:
    """Écrit le compte-rendu d'usage pour le worker (`llm_worker.py`) ; rien sans `path`."""
    if not path:
        return
    summary = usage_summary(client, **extra) if client is not None else {"backend": None, **extra}
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(summary, ensure_ascii=False, indent=1), encoding="utf-8")


# --------------------------------------------------------------------------- #
# Fabrique
# --------------------------------------------------------------------------- #
def resolve_client(
    backend: str | None = "auto",
    model: str = DEFAULT_MODEL,
    failure_mode: str = "mock",
    user: str | None = None,
) -> tuple[LLMClient, list[str]]:
    """Retourne (client, notes). ``notes`` explique le mode retenu.

    ``backend`` : ``"sdk"`` | ``"claude-cli"`` | ``"mock"`` (forçages explicites),
    ``None`` = routage par utilisateur (`routing.backend_for(user)`, cas nominal),
    ``"auto"`` = ancien mode « ce qui est disponible » (clé > proxy > CLI > mock).
    ``failure_mode="none"`` (CI) : un backend réel qui échoue laisse les lots
    sans score au lieu de retomber sur l'heuristique mock.
    """
    from . import routing  # import tardif : routing importe llm (pas de cycle au chargement)

    notes: list[str] = []
    backend = (backend or "").strip().lower() or None
    if backend is None:
        # Routage par utilisateur (routing.backend_for) : propriétaire → claude-cli,
        # externe → sdk. Les scripts passent normalement par routing.resolve_for_user(),
        # qui ajoute les garde-fous (BackendUnavailable, RoutingError).
        email = (user or routing.current_user_email() or "").strip().lower()
        backend = routing.backend_for(email)
        notes.append(f"Backend routé : {backend} ({email or 'propriétaire'}).")

    def _with_mode(client: LLMClient | None) -> LLMClient | None:
        if client is not None:
            client.failure_mode = failure_mode
        return client

    def _try_sdk() -> LLMClient | None:
        try:
            return SDKClient(model)
        except Exception as exc:  # noqa: BLE001
            notes.append(f"SDK anthropic indisponible ({exc}) → repli.")
            return None

    def _try_cli() -> LLMClient | None:
        try:
            return ClaudeCLIClient(model)
        except Exception as exc:  # noqa: BLE001
            notes.append(f"Claude CLI indisponible ({exc}) → repli.")
            return None

    if backend == "mock":
        return MockClient(model), [*notes, "Backend forcé : mock."]
    if backend == "sdk":
        return _with_mode(_try_sdk()) or MockClient(model), notes
    if backend == "claude-cli":
        return _with_mode(_try_cli()) or MockClient(model), notes
    if backend != "auto":
        raise ValueError(f"backend inconnu : {backend!r}")

    # auto : clé officielle > proxy > CLI locale > mock
    if os.environ.get("ANTHROPIC_API_KEY") or os.environ.get("ANTHROPIC_BASE_URL"):
        client = _with_mode(_try_sdk())
        if client:
            return client, notes
    if _find_claude_binary():
        client = _with_mode(_try_cli())
        if client:
            return client, notes
    notes.append("Aucun backend LLM disponible (ni clé, ni proxy, ni CLI) → mock.")
    return MockClient(model), notes
