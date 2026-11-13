"""Adaptateurs de TRANSPORT vers un LLM — aucune logique de notation ici.

Un backend sait UNE chose : transformer (system, user[, schéma JSON]) en une
`Completion` (texte, objet structuré éventuel, tokens, coût). L'orchestration
(prompt, parsing, repli, statistiques, slots de concurrence) vit dans
`scoring/llm.py` ; le routage par utilisateur dans `scoring/routing.py`.

Deux adaptateurs réels :

- ``ClaudeCLIBackend`` — le binaire Claude Code déjà connecté (abonnement, non
  facturé), en session **isolée** : depuis le 26/09 un appel ne charge plus tout
  Claude Code. Mesuré sur un prompt minuscule (Haiku 4.5) :
    · avant : 41 939 tokens d'entrée (28 409 en création de cache + 13 527 lus),
      5,4 s, 0,058 $ nominal, 7 processus annexes lancés (hooks obs-send.sh ×3,
      send_event.py ×3, kairo-run-finished) — et le CLAUDE.md du projet lu par le
      modèle, qui répondait à côté du prompt ;
    · après : 1 220 tokens (1 894 avec `--json-schema`), 3,0 s, 0,0028 $, aucun
      processus annexe, `is_error: false` (l'auth abonnement fonctionne).
  Flags (noms vérifiés dans `claude --help`, 2.1.263) : `--system-prompt` + `-p`
  séparés, `--setting-sources project` (cwd vide dédié ⇒ aucun réglage, aucun
  hook, aucun CLAUDE.md), `--strict-mcp-config --mcp-config '{"mcpServers":{}}'`,
  `--tools ""`, `--no-session-persistence`, `--disable-slash-commands`,
  `--no-chrome`, et `--json-schema` quand un schéma est fourni (la CLI renvoie
  alors `structured_output`, déjà parsé). `--bare` est exclu : il ignore
  l'OAuth / le trousseau, donc l'abonnement.
- ``SDKBackend`` — l'API Claude officielle (ou un proxy compatible) via le SDK
  ``anthropic`` : facturé, réservé aux utilisateurs externes (routing.py).
"""

from __future__ import annotations

import json
import math
import os
import shutil
import subprocess
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, Protocol

from . import models

CLI_TIMEOUT_S = 240
CLI_CWD_ENV = "KAIRO_LLM_CWD"
DEFAULT_CLI_CWD = os.path.expanduser("~/.kairo/llm-cwd")
# Haiku 5.5 refuse les grammaires compilées trop grandes avant de lire le prompt.
# Les schémas au-delà de cette borne repassent en JSON guidé par le prompt ; leurs
# validateurs métier restent obligatoires (notamment citations des exigences).
MAX_STRICT_SCHEMA_BYTES = 3000


def strict_schema_supported(schema: dict | None) -> bool:
    if schema is None:
        return False
    encoded = json.dumps(schema, ensure_ascii=False, separators=(",", ":"))
    return len(encoded.encode("utf-8")) <= MAX_STRICT_SCHEMA_BYTES
# Flags d'isolement d'une session `claude -p` (voir le module).
CLI_ISOLATION_FLAGS: tuple[str, ...] = (
    "--setting-sources", "project",
    "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}',
    "--tools", "",
    "--no-session-persistence",
    "--disable-slash-commands",
    "--no-chrome",
)

def price_for(model: str) -> tuple[float, float]:
    """(entrée, sortie) en USD par million de tokens — `scoring/models.py` fait foi ; un
    modèle absent de la table lève `UnknownModel`, jamais un prix par défaut."""
    spec = models.spec_for(model)
    return spec.input, spec.output


# Minimum cacheable du prompt (tokens) des modèles HORS table de prix (anciens modèles,
# CLI) — doc Anthropic « Prompt caching » (24/06/2026) ; ceux de la table : models.py.
# Sous ce seuil un marqueur
# `cache_control` est ignoré en silence (`cache_creation_input_tokens: 0`), donc
# on ne le pose que si le system le dépasse. Non monotone entre générations.
CACHE_MIN_TOKENS: dict[str, int] = {
    "claude-opus-5": 512,
    "claude-fable-5": 512,
    "claude-mythos-5": 512,
    "claude-opus-4-8": 1024,
    "claude-sonnet-5": 1024,
    "claude-sonnet-4-6": 1024,
    "claude-sonnet-4-5": 1024,
    "claude-sonnet-4": 1024,
    "claude-opus-4-1": 1024,
    "claude-opus-4-7": 2048,
    "claude-haiku-3-5": 2048,
    "claude-opus-4-6": 4096,
    "claude-opus-4-5": 4096,
    "claude-haiku-4-5": 4096,
}


def cache_min_tokens(model: str) -> int:
    """Minimum cacheable du modèle : celui de la table (`scoring/models.py`), sinon le
    préfixe le plus long de la liste ci-dessus ; inconnu = le plus exigeant."""
    if models.is_known(model):
        return models.spec_for(model).cache_min_tokens
    best: tuple[int, int] | None = None
    for prefix, minimum in CACHE_MIN_TOKENS.items():
        if model.startswith(prefix) and (best is None or len(prefix) > best[0]):
            best = (len(prefix), minimum)
    return best[1] if best else max(CACHE_MIN_TOKENS.values())


def estimate_tokens(text: str) -> int:
    """Estimation BASSE (≈ 4 caractères par token) : on ne marque un system pour le
    cache que s'il dépasse nettement le minimum — jamais un marqueur inutile."""
    return len(text or "") // 4


@dataclass(slots=True)
class Completion:
    """Réponse brute d'un backend, avec ses compteurs."""

    text: str
    input_tokens: int = 0  # tokens d'entrée NON mis en cache
    output_tokens: int = 0
    cache_read_tokens: int = 0
    cache_write_tokens: int = 0
    cost_usd: float = 0.0  # nominal (CLI) ou estimé (SDK)
    structured: Any = None  # objet déjà validé par le schéma, quand un schéma a été demandé

    @property
    def total_input_tokens(self) -> int:
        return self.input_tokens + self.cache_read_tokens + self.cache_write_tokens


class BilledFailure(RuntimeError):
    """Réponse REÇUE — donc facturée — mais inutilisable : tronquée, refusée, hors schéma.
    Elle porte ses compteurs : l'appelant les ajoute à l'usage du compte, sinon un compte
    qui provoque ces échecs (profil démesuré, consigne glissée dans une offre) ferait
    payer des appels qu'aucun plafond ne verrait."""

    def __init__(self, message: str, completion: Completion) -> None:
        super().__init__(message)
        self.completion = completion


class Backend(Protocol):
    name: str  # "claude-cli" | "sdk" | …
    real: bool  # consomme un slot du limiteur global
    billed: bool  # facturé à l'usage
    mode: str  # libellé pour les comptes-rendus

    def complete(
        self, system: str, user: str, max_out: int, schema: dict | None = None
    ) -> Completion: ...


# --------------------------------------------------------------------------- #
# Claude Code CLI — session isolée
# --------------------------------------------------------------------------- #
def _find_claude_binary() -> str | None:
    return os.environ.get("CLAUDE_CODE_EXECPATH") or shutil.which("claude")


def build_cli_command(
    binary: str, model: str, system: str, user: str, schema: dict | None
) -> list[str]:
    cmd = [
        binary,
        "-p", user,
        "--output-format", "json",
        "--model", model,
        "--system-prompt", system,
        *CLI_ISOLATION_FLAGS,
    ]
    if schema is not None:
        cmd += ["--json-schema", json.dumps(schema, ensure_ascii=False, separators=(",", ":"))]
    return cmd


def isolated_env(env: dict[str, str] | os._Environ) -> dict[str, str]:
    """Environnement du binaire : auth PROPRE de Claude Code, jamais celle du SDK.

    `db.load_dotenv()` injecte `.env` — dont ANTHROPIC_BASE_URL (proxy local du
    backend sdk) — que la CLI honorerait : le trafic partirait vers le proxy et
    échouerait en 404. Sans réflexion étendue par défaut (Haiku « réfléchissait »
    ~7 000 tokens par lot pour des notes équivalentes) ; surchargeable.
    """
    out = {k: v for k, v in env.items() if not k.startswith("ANTHROPIC_")}
    out.setdefault("MAX_THINKING_TOKENS", "0")
    return out


def cli_cwd() -> str:
    """Dossier vide dédié (KAIRO_LLM_CWD, défaut ~/.kairo/llm-cwd) : aucun CLAUDE.md,
    aucun réglage projet ne peut y être découvert."""
    path = os.environ.get(CLI_CWD_ENV) or DEFAULT_CLI_CWD
    os.makedirs(path, exist_ok=True)
    return path


def parse_cli_envelope(stdout: str) -> Completion:
    """Enveloppe JSON de `claude -p --output-format json` → Completion."""
    try:
        envelope = json.loads(stdout)
    except (json.JSONDecodeError, TypeError) as exc:
        raise RuntimeError(f"claude : sortie non JSON ({str(stdout)[:120]!r})") from exc
    if not isinstance(envelope, dict):
        raise RuntimeError("claude : enveloppe inattendue")
    if envelope.get("is_error"):
        detail = str(envelope.get("result", ""))[:160]
        raise RuntimeError(f"claude error: {envelope.get('subtype')} {detail}")
    text = str(envelope.get("result") or "")
    structured = envelope.get("structured_output")
    if not text.strip() and structured is None:
        raise RuntimeError("claude : réponse vide")
    usage = envelope.get("usage") or {}
    return Completion(
        text=text,
        input_tokens=int(usage.get("input_tokens", 0) or 0),
        output_tokens=int(usage.get("output_tokens", 0) or 0),
        cache_read_tokens=int(usage.get("cache_read_input_tokens", 0) or 0),
        cache_write_tokens=int(usage.get("cache_creation_input_tokens", 0) or 0),
        cost_usd=float(envelope.get("total_cost_usd", 0.0) or 0.0),
        structured=structured,
    )


class ClaudeCLIBackend:
    """Binaire Claude Code (déjà authentifié) en headless, session isolée."""

    name = "claude-cli"
    real = True
    billed = False
    mode = "Claude Code CLI (local, abonnement, session isolée)"

    def __init__(
        self,
        model: str,
        binary: str | None = None,
        runner: Callable[..., subprocess.CompletedProcess] | None = None,
        timeout: float = CLI_TIMEOUT_S,
    ) -> None:
        self.model = model
        self.binary = binary or _find_claude_binary()
        if not self.binary:
            raise RuntimeError(
                "binaire Claude Code introuvable (PATH ou CLAUDE_CODE_EXECPATH) — "
                "installe Claude Code et connecte-toi une fois (`claude`)"
            )
        self._runner = runner or subprocess.run
        self.timeout = timeout

    def complete(
        self, system: str, user: str, max_out: int, schema: dict | None = None
    ) -> Completion:
        # max_out : la CLI gère son propre plafond de sortie.
        cmd = build_cli_command(self.binary, self.model, system, user, schema)
        proc = self._runner(
            cmd,
            # stdin fermé : hérité d'un pipe vide, `claude` attend des données 3 s
            # puis sort en erreur (« no stdin data received »).
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            timeout=self.timeout,
            env=isolated_env(os.environ),
            cwd=cli_cwd(),
        )
        if proc.returncode != 0:
            # stderr est souvent vide : l'erreur réelle est dans l'enveloppe JSON de stdout.
            detail = (proc.stderr or "").strip() or (proc.stdout or "").strip()
            raise RuntimeError(f"claude exit {proc.returncode}: {detail[:200]}")
        return parse_cli_envelope(proc.stdout)


# --------------------------------------------------------------------------- #
# SDK anthropic — API officielle ou proxy compatible
# --------------------------------------------------------------------------- #
class SDKBackend:
    """API Claude officielle OU proxy compatible, via le SDK ``anthropic``.

    Le SDK lit tout seul l'environnement : ``ANTHROPIC_API_KEY`` (clé
    officielle), ``ANTHROPIC_BASE_URL`` (proxy) et ``ANTHROPIC_AUTH_TOKEN``.
    `client` injectable (tests : faux client, aucun appel réel).
    """

    name = "sdk"
    real = True
    billed = True

    def __init__(self, model: str, client: Any = None) -> None:
        # Refus AVANT tout appel : un modèle sans prix connu ne se facture pas à l'aveugle.
        self.spec = models.spec_for(model)
        self.model = model
        base = os.environ.get("ANTHROPIC_BASE_URL")
        if client is None:
            import anthropic  # import tardif : ne casse pas si le SDK est absent

            if base and not (
                os.environ.get("ANTHROPIC_API_KEY") or os.environ.get("ANTHROPIC_AUTH_TOKEN")
            ):
                # Proxy local sans auth : le SDK exige quand même un jeton.
                client = anthropic.Anthropic(auth_token="proxy-local")
            else:
                client = anthropic.Anthropic()
        self.client = client
        self.mode = f"proxy Anthropic ({base})" if base else "API Claude officielle"

    def system_param(self, system: str) -> str | list[dict[str, Any]]:
        """Le system, marqué `cache_control` SEULEMENT s'il dépasse le minimum cacheable
        du modèle (`CACHE_MIN_TOKENS`) — sinon le marqueur serait ignoré en silence."""
        if estimate_tokens(system) >= cache_min_tokens(self.model):
            return [{"type": "text", "text": system, "cache_control": {"type": "ephemeral"}}]
        return system

    def request_params(
        self, system: str, user: str, max_out: int, schema: dict | None = None
    ) -> dict[str, Any]:
        """Paramètres d'un `messages.create` (aussi utilisés tels quels par les lots) :
        sortie STRUCTURÉE (`output_config.format`, schéma JSON) quand un schéma est fourni."""
        params: dict[str, Any] = {
            "model": self.model,
            # Les plafonds de sortie des scripts sont calibrés sur le tokenizer de Haiku 4.5.
            "max_tokens": min(
                math.ceil(max_out * self.spec.token_factor), self.spec.max_output_tokens
            ),
            "system": self.system_param(system),
            "messages": [{"role": "user", "content": user}],
        }
        if schema is not None and not strict_schema_supported(schema):
            raise ValueError(
                f"schéma strict trop grand ({len(json.dumps(schema, separators=(',', ':')).encode())} "
                f"octets > {MAX_STRICT_SCHEMA_BYTES})"
            )
        if schema is not None:
            params["output_config"] = {"format": {"type": "json_schema", "schema": schema}}
        if self.spec.disable_thinking:
            # Notation, extraction : pas de réflexion (elle se paie en tokens de sortie et
            # peut épuiser `max_tokens` avant le premier mot de la réponse).
            params["thinking"] = {"type": "disabled"}
        return params

    def complete(
        self, system: str, user: str, max_out: int, schema: dict | None = None
    ) -> Completion:
        resp = self.client.messages.create(**self.request_params(system, user, max_out, schema))
        return self.completion_from_message(resp, schema)

    def completion_from_message(
        self, resp: Any, schema: dict | None = None, discount: float = 1.0
    ) -> Completion:
        """Message de l'API → Completion ; `discount` = 0.5 pour un résultat de lot
        (Message Batches, moitié prix)."""
        text = "".join(b.text for b in resp.content if getattr(b, "type", "") == "text")
        # Les compteurs D'ABORD : une réponse reçue est facturée, exploitable ou non.
        usage = getattr(resp, "usage", None)
        itok = int(getattr(usage, "input_tokens", 0) or 0)
        otok = int(getattr(usage, "output_tokens", 0) or 0)
        cread = int(getattr(usage, "cache_read_input_tokens", 0) or 0)
        cwrite = int(getattr(usage, "cache_creation_input_tokens", 0) or 0)
        cost = discount * models.cost_usd(
            self.model,
            input_tokens=itok,
            output_tokens=otok,
            cache_read_tokens=cread,
            cache_write_tokens=cwrite,
        )
        comp = Completion(
            text=text,
            input_tokens=itok,
            output_tokens=otok,
            cache_read_tokens=cread,
            cache_write_tokens=cwrite,
            cost_usd=cost,
        )
        if getattr(resp, "stop_reason", None) == "max_tokens":
            raise BilledFailure("réponse tronquée (max_tokens) — réduire --batch-size", comp)
        if getattr(resp, "stop_reason", None) == "refusal":
            raise BilledFailure(
                "refus du modèle (stop_reason = refusal) — lot laissé sans note", comp
            )
        if schema is not None:
            # Sous `output_config.format`, le premier bloc texte est du JSON valide.
            try:
                comp.structured = json.loads(text)
            except ValueError as exc:
                raise BilledFailure(f"réponse hors schéma (JSON invalide) : {exc}", comp) from exc
        return comp
