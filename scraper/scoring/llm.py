"""Notation LLM des offres restantes (après le pré-filtre à règles).

Le client est **configurable par variables d'environnement** — le code ne change
jamais entre le test local (gratuit) et la prod (API payante) :

1. ``ANTHROPIC_API_KEY``  → API Claude officielle (SDK ``anthropic``).
2. ``ANTHROPIC_BASE_URL`` (+ ``ANTHROPIC_AUTH_TOKEN``) → proxy compatible
   Anthropic (self-hosted / passerelle), toujours via le SDK ``anthropic``.
3. sinon, si le binaire **Claude Code** (déjà authentifié) est présent → on
   l'appelle en headless (`claude -p`), ce qui permet de tester en local **sans
   clé payante**.
4. sinon → **fallback mock déterministe** (aucun réseau), clairement signalé.

Le mode est choisi automatiquement (``--backend auto``) ou forcé
(``sdk`` | ``claude-cli`` | ``mock``). Si le backend choisi échoue dès le premier
appel, on bascule tout le run en mock et on le dit.

Chaque appel note ~20 offres à la fois (JSON strict), et **re-catégorise le
`kind` réel** (un poste « Senior » étiqueté stage devient ``job``).
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import threading
import time
from dataclasses import dataclass, field

from .rules import _matches, _token_re

# KAIRO_LLM_MODEL fait foi ; VIGIE_LLM_MODEL (ancien nom de travail) reste accepté.
DEFAULT_MODEL = (
    os.environ.get("KAIRO_LLM_MODEL") or os.environ.get("VIGIE_LLM_MODEL") or "claude-haiku-4-5"
)


def default_model() -> str:
    """Modèle par défaut, lu au moment de l'appel (après chargement de `.env`)."""
    return (
        os.environ.get("KAIRO_LLM_MODEL") or os.environ.get("VIGIE_LLM_MODEL") or DEFAULT_MODEL
    )


def default_backend() -> str:
    """Backend par défaut : `KAIRO_LLM_BACKEND` (ex. `claude-cli` en local), sinon `auto`."""
    return (os.environ.get("KAIRO_LLM_BACKEND") or "auto").strip().lower()


VALID_KINDS = {"internship", "job", "program"}

# Tarifs indicatifs (USD / million de tokens) pour estimer le coût du mode SDK.
# La CLI, elle, remonte le coût réel ; le mock est gratuit.
_PRICES: dict[str, tuple[float, float]] = {  # (input, output)
    "claude-haiku-4-5": (1.0, 5.0),
    "claude-sonnet-5": (3.0, 15.0),
    "claude-sonnet-4-6": (3.0, 15.0),
    "claude-opus-4-8": (5.0, 25.0),
    "claude-opus-4-7": (5.0, 25.0),
    "claude-fable-5": (10.0, 50.0),
}


def _price_for(model: str) -> tuple[float, float]:
    for prefix, price in _PRICES.items():
        if model.startswith(prefix):
            return price
    return 1.0, 5.0  # défaut Haiku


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
    input_tokens: int = 0
    output_tokens: int = 0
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


def build_prompt(profile: dict, offers: list[dict]) -> tuple[str, str]:
    """Construit (system, user). Concaténés pour la CLI, séparés pour le SDK."""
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
        "Réponds UNIQUEMENT par un tableau JSON, un objet par offre, dans l'ordre, "
        "sans aucun texte autour :\n"
        '[{"i":1,"score":87,"reason":"…","kind":"internship"}, …]'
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
def _extract_json_array(text: str) -> list:
    """Extrait le tableau JSON (tolère les ```fences``` et le texte autour)."""
    t = text.strip()
    t = re.sub(r"^```(?:json)?\s*", "", t)
    t = re.sub(r"\s*```$", "", t).strip()
    try:
        data = json.loads(t)
        if isinstance(data, list):
            return data
    except json.JSONDecodeError:
        pass
    # Décode UN tableau depuis le premier « [ » ; ignore le texte qui suit
    # (raw_decode ne se laisse pas piéger par un « ] » dans une phrase finale).
    start = t.find("[")
    if start != -1:
        try:
            data, _ = json.JSONDecoder().raw_decode(t[start:])
            if isinstance(data, list):
                return data
        except json.JSONDecodeError:
            pass
    raise ValueError("aucun tableau JSON dans la réponse")


def parse_batch(
    text: str,
    offers: list[dict],
    profile: dict,
    flags: list[list[str]],
    on_missing: str = "mock",
) -> list[Scored | None]:
    """Réponse LLM → un `Scored` par offre, dans l'ordre.

    Une offre absente de la réponse (ou au score illisible) reçoit un score
    heuristique (`on_missing="mock"`, défaut local) ou `None`
    (`on_missing="none"`) — jamais un score inventé quand l'appelant l'interdit.
    """
    data = _extract_json_array(text)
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
        out.append(apply_contract_ceiling(Scored(score, reason, kind)))
    return out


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
# Backends
# --------------------------------------------------------------------------- #
class LLMClient:
    """Base : orchestre prompt → complétion → parse.

    En cas d'échec d'un lot, le repli dépend de ``failure_mode`` :
    - ``"mock"`` (défaut, local) : scores heuristiques déterministes ;
    - ``"none"`` (CI) : le lot ressort en ``None`` par offre — AUCUN score
      inventé n'est jamais écrit en base, un run ultérieur les notera.
    """

    mode = "mock"
    # Appels facturés à l'usage (API officielle) — faux pour la CLI (abonnement) et le mock.
    billed = False

    def __init__(self, model: str = DEFAULT_MODEL, failure_mode: str = "mock") -> None:
        self.model = model
        self.failure_mode = failure_mode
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

    def _complete(
        self, system: str, user: str, max_out: int
    ) -> tuple[str, float, int, int]:
        """Retourne (texte, coût_usd, input_tokens, output_tokens)."""
        raise NotImplementedError

    def complete(self, system: str, user: str, max_out: int = 4096) -> str:
        """Une complétion brute (texte), comptabilisée dans `stats`.

        Point d'entrée des usages hors scoring (ex. relecture des deadlines,
        `deadlines_llm.py`) : même backend, mêmes compteurs, aucune logique de
        repli — une exception remonte telle quelle à l'appelant.
        """
        text, cost, itok, otok = self._complete(system, user, max_out)
        with self._lock:
            self._had_success = True
            self.stats.calls += 1
            self.stats.real_batches += 1
            self.stats.cost_usd += cost
            self.stats.input_tokens += itok
            self.stats.output_tokens += otok
        return text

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

        system, user = build_prompt(profile, offers)
        # ~90 tokens/offre (JSON + raison FR) + marge ; borné pour éviter la troncature.
        max_out = min(8192, 512 + len(offers) * 90)
        # Sans repli heuristique autorisé, une offre absente de la réponse reste None.
        on_missing = "none" if self.failure_mode == "none" else "mock"
        for attempt in range(self.retries + 1):
            try:
                text, cost, itok, otok = self._complete(system, user, max_out)
                scored = parse_batch(text, offers, profile, flags, on_missing=on_missing)
                break
            except Exception as exc:  # noqa: BLE001 — un lot qui plante ne bloque rien
                with self._lock:
                    self.stats.errors.append(f"{type(exc).__name__}: {exc}")
                if attempt < self.retries:
                    time.sleep(1.5 * (attempt + 1))  # court répit : CLI/API parfois capricieuses
        else:
            with self._lock:
                if self.auto_degrade and not self._had_success:
                    self._degraded = True  # backend indisponible dès le 1er appel
            return self._fallback(profile, offers, flags)

        with self._lock:
            self._had_success = True
            self.stats.calls += 1
            self.stats.real_batches += 1
            self.stats.cost_usd += cost
            self.stats.input_tokens += itok
            self.stats.output_tokens += otok
        return scored


class MockClient(LLMClient):
    mode = "mock déterministe (aucun LLM)"

    def score_batch(self, profile, offers, flags):  # type: ignore[override]
        self.stats.mock_batches += 1
        return mock_score_batch(profile, offers, flags)


class SDKClient(LLMClient):
    """API Claude officielle OU proxy compatible — via le SDK ``anthropic``.

    Le SDK lit tout seul l'environnement : ``ANTHROPIC_API_KEY`` (clé officielle),
    ``ANTHROPIC_BASE_URL`` (proxy) et ``ANTHROPIC_AUTH_TOKEN`` (bearer du proxy).
    """

    billed = True

    def __init__(self, model: str = DEFAULT_MODEL) -> None:
        super().__init__(model)
        import anthropic  # import tardif : ne casse pas si le SDK est absent

        base = os.environ.get("ANTHROPIC_BASE_URL")
        if base and not (
            os.environ.get("ANTHROPIC_API_KEY") or os.environ.get("ANTHROPIC_AUTH_TOKEN")
        ):
            # Proxy local sans auth : le SDK exige quand même un jeton.
            self._client = anthropic.Anthropic(auth_token="proxy-local")
        else:
            self._client = anthropic.Anthropic()
        self.mode = f"proxy Anthropic ({base})" if base else "API Claude officielle"

    def _complete(self, system, user, max_out):
        resp = self._client.messages.create(
            model=self.model,
            max_tokens=max_out,
            system=system,
            messages=[{"role": "user", "content": user}],
        )
        text = "".join(b.text for b in resp.content if getattr(b, "type", "") == "text")
        if getattr(resp, "stop_reason", None) == "max_tokens":
            raise RuntimeError("réponse tronquée (max_tokens) — réduire --batch-size")
        itok = getattr(resp.usage, "input_tokens", 0) or 0
        otok = getattr(resp.usage, "output_tokens", 0) or 0
        price_in, price_out = _price_for(self.model)
        cost = itok / 1e6 * price_in + otok / 1e6 * price_out
        return text, cost, itok, otok


class ClaudeCLIClient(LLMClient):
    """Binaire Claude Code (déjà authentifié) en mode headless — local, gratuit.

    C'est le backend de la démo quotidienne : abonnement Claude Code, aucun
    appel facturé. Le `total_cost_usd` remonté par la CLI est un coût NOMINAL
    (tarif public équivalent), pas une facture.
    """

    billed = False

    def __init__(self, model: str = DEFAULT_MODEL, binary: str | None = None) -> None:
        super().__init__(model)
        self.binary = binary or _find_claude_binary()
        if not self.binary:
            raise RuntimeError(
                "binaire Claude Code introuvable (PATH ou CLAUDE_CODE_EXECPATH) — "
                "installe Claude Code et connecte-toi une fois (`claude`)"
            )
        self.mode = "Claude Code CLI (local, abonnement)"

    def _complete(self, system, user, max_out):  # max_out : la CLI gère son propre plafond
        prompt = f"{system}\n\n{user}"
        # Environnement nettoyé : ce backend utilise l'auth PROPRE du binaire
        # (abonnement Claude Code). Or `db.load_dotenv()` injecte les variables
        # de `.env` — dont ANTHROPIC_BASE_URL (proxy local, route du backend
        # sdk) — que la CLI honorerait : le trafic partirait vers le proxy et
        # échouerait en 404 sur les modèles qu'il ne sert pas.
        env = {k: v for k, v in os.environ.items() if not k.startswith("ANTHROPIC_")}
        # Sans réflexion étendue, comme l'API (backend sdk) : sur ce barème,
        # Haiku « réfléchissait » ~7 000 tokens par lot pour des notes
        # équivalentes — 75 s le lot de 20 contre 13 s sans. Surchargeable.
        env.setdefault("MAX_THINKING_TOKENS", "0")
        proc = subprocess.run(
            [self.binary, "-p", prompt, "--output-format", "json", "--model", self.model],
            # stdin fermé : hérité d'un pipe vide, `claude` attend des données
            # 3 s puis sort en erreur (« no stdin data received »). Le prompt
            # passe entièrement par l'argument -p.
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            timeout=240,
            env=env,
        )
        if proc.returncode != 0:
            # stderr est souvent vide : l'erreur réelle (`result`) est dans
            # l'enveloppe JSON de stdout.
            detail = proc.stderr.strip() or proc.stdout.strip()
            raise RuntimeError(f"claude exit {proc.returncode}: {detail[:200]}")
        try:
            env = json.loads(proc.stdout)
        except json.JSONDecodeError as exc:
            raise RuntimeError(f"claude : sortie non JSON ({proc.stdout[:120]!r})") from exc
        if env.get("is_error"):
            detail = str(env.get("result", ""))[:160]
            raise RuntimeError(f"claude error: {env.get('subtype')} {detail}")
        text = env.get("result", "")
        if not str(text).strip():
            raise RuntimeError("claude : réponse vide")
        cost = float(env.get("total_cost_usd", 0.0) or 0.0)
        usage = env.get("usage", {}) or {}
        itok = int(usage.get("input_tokens", 0) or 0)
        otok = int(usage.get("output_tokens", 0) or 0)
        return text, cost, itok, otok


def _find_claude_binary() -> str | None:
    return os.environ.get("CLAUDE_CODE_EXECPATH") or shutil.which("claude")


# --------------------------------------------------------------------------- #
# Fabrique
# --------------------------------------------------------------------------- #
def resolve_client(
    backend: str = "auto", model: str = DEFAULT_MODEL, failure_mode: str = "mock"
) -> tuple[LLMClient, list[str]]:
    """Retourne (client, notes). ``notes`` explique le mode retenu.

    ``failure_mode="none"`` (CI) : un backend réel qui échoue laisse les lots
    sans score au lieu de retomber sur l'heuristique mock.
    """
    notes: list[str] = []
    backend = (backend or "auto").lower()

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
        return MockClient(model), ["Backend forcé : mock."]
    if backend == "sdk":
        return _with_mode(_try_sdk()) or MockClient(model), notes
    if backend == "claude-cli":
        return _with_mode(_try_cli()) or MockClient(model), notes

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
