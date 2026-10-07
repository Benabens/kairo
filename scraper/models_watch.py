"""Veille des modèles Claude — un nouveau modèle ne passe plus inaperçu.

    uv run python models_watch.py check                      # que faire ? (none | issue | evaluate)
    uv run python models_watch.py evaluate --candidate <id>  # évaluation courte + rapport

Lancé chaque semaine par `.github/workflows/models-watch.yml`. `check` demande la liste des
modèles à l'API (`GET /v1/models`) et cherche, dans la LIGNE du modèle par défaut (Haiku
pour la notation), un modèle plus récent :

- s'il a un prix dans `scoring/models.py` : `evaluate` fait noter l'échantillon figé du dépôt
  (`eval/model_sample.json`, 50 annonces publiques) par le modèle en service et par le
  candidat, compare, écrit le rapport et change `DEFAULT_MODEL` (l'ancien modèle rejoint
  `NOTES_KEPT_FROM` : la bascule ne renote rien, sauf `--renote`) ; le workflow ouvre une PR.
  Rien ne bascule en production sans que cette PR soit fusionnée ;
- s'il n'en a pas : le workflow ouvre une issue « prix à renseigner », et rien d'autre.

Aucune base, aucun compte : l'évaluation ne lit que le dépôt et ne parle qu'à l'API Claude
(≈ 0,04 $ par évaluation, hors plafond global — c'est la clé de la CI, pas celle du worker).
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path

from scoring import account, llm, models

ROOT = Path(__file__).resolve().parent
SAMPLE_PATH = ROOT / "eval" / "model_sample.json"
MODELS_PATH = ROOT / "scoring" / "models.py"
REPORT_DIR = ROOT.parent / "docs" / "model-evals"
_BATCH = 20
_MODEL_ID = re.compile(r"^[a-z0-9][a-z0-9.-]{2,80}$")

# Profil de recherche FIXE de l'évaluation (fictif, jamais celui d'un compte) : le même d'une
# évaluation à l'autre, pour que deux rapports se comparent.
EVAL_PROFILE: dict = {
    "headline": "Stage d'été 2027 en ingénierie logicielle, data ou machine learning",
    "keywords": ["software", "data", "machine learning", "backend", "research"],
    "exclude_keywords": ["sales", "marketing"],
    "locations": ["zurich", "paris", "london"],
    "study_level": "msc",
    "earliest_start": "2027-06",
    "max_full_time_months": 6,
}


# --------------------------------------------------------------------------- #
# Que faire ?
# --------------------------------------------------------------------------- #
@dataclass(slots=True)
class Decision:
    action: str  # none | evaluate | issue
    current: str
    candidate: str | None = None
    reason: str = ""

    @property
    def issue_title(self) -> str:
        return f"Nouveau modèle {self.candidate} : prix à renseigner"

    @property
    def pr_title(self) -> str:
        return f"Passer à {self.candidate} (notation)"


def list_models(client) -> list[dict]:
    """La liste de l'API Models, réduite à ce que la veille lit."""
    return [
        {
            "id": str(m.id),
            "line": getattr(m, "line", None),
            "created_at": str(getattr(m, "created_at", "") or ""),
            "display_name": str(getattr(m, "display_name", "") or ""),
        }
        for m in client.models.list(limit=1000)
    ]


def decide(current: str, listed: list[dict]) -> Decision:
    newer = models.newer_in_line(current, listed)
    if newer is None:
        return Decision("none", current, reason="aucun modèle plus récent dans la ligne")
    candidate = str(newer["id"])
    if not models.is_known(candidate):
        return Decision("issue", current, candidate, "modèle plus récent, prix inconnu de la table")
    return Decision("evaluate", current, candidate, "modèle plus récent, prix connu")


# --------------------------------------------------------------------------- #
# Évaluation courte
# --------------------------------------------------------------------------- #
def load_sample(path: Path = SAMPLE_PATH) -> list[dict]:
    return json.loads(path.read_text(encoding="utf-8"))


def tier(score: int) -> str:
    """Les trois paliers qui changent ce que voit la personne : à regarder / peut-être / non."""
    return "haut" if score >= 70 else "milieu" if score >= 40 else "bas"


@dataclass(slots=True)
class Side:
    model: str
    scores: dict[str, int] = field(default_factory=dict)
    unscored: int = 0
    calls: int = 0
    input_tokens: int = 0
    output_tokens: int = 0
    cost_usd: float = 0.0
    errors: list[str] = field(default_factory=list)


@dataclass(slots=True)
class Evaluation:
    current: Side
    candidate: Side
    offers: int
    compared: int = 0
    mean_abs_diff: float = 0.0
    within_10: int = 0
    same_tier: int = 0
    largest: list[dict] = field(default_factory=list)

    @property
    def tier_agreement(self) -> float:
        return self.same_tier / self.compared if self.compared else 0.0

    @property
    def verdict(self) -> str:
        if self.compared < self.offers or self.candidate.unscored:
            return "ne pas basculer : le candidat n'a pas noté tout l'échantillon"
        if self.tier_agreement >= 0.8:
            return "accord suffisant pour basculer (à confirmer en lisant les plus grands écarts)"
        return "accord insuffisant : lire les écarts avant toute bascule"


def _score_side(sample: list[dict], client: llm.LLMClient) -> Side:
    """Fait noter l'échantillon par `client`, avec le prompt des comptes publics."""
    client.prompt_builder = account.build_prompt
    client.postprocess = lambda sc: sc
    client.failure_mode = "none"
    client.auto_degrade = False
    side = Side(client.model)
    for start in range(0, len(sample), _BATCH):
        lot = sample[start : start + _BATCH]
        scored = client.score_batch(EVAL_PROFILE, lot, [[] for _ in lot])
        for offer, sc in zip(lot, scored, strict=True):
            if sc is None or sc.reason.startswith("[heuristique]"):
                side.unscored += 1
            else:
                side.scores[offer["key"]] = sc.score
    st = client.stats
    side.calls, side.cost_usd = st.calls, st.cost_usd
    side.input_tokens, side.output_tokens = st.input_tokens, st.output_tokens
    # Le rapport est commité : le type de l'erreur et son début, pas un message brut entier.
    side.errors = [e[:160] for e in dict.fromkeys(st.errors)][:3]
    return side


def evaluate(sample: list[dict], current: llm.LLMClient, candidate: llm.LLMClient) -> Evaluation:
    """Même échantillon, même prompt, deux modèles : écart moyen, accord de palier, coût."""
    result = Evaluation(_score_side(sample, current), _score_side(sample, candidate), len(sample))
    diffs: list[dict] = []
    for offer in sample:
        a = result.current.scores.get(offer["key"])
        b = result.candidate.scores.get(offer["key"])
        if a is None or b is None:
            continue
        diffs.append(
            {"key": offer["key"], "title": offer["title"], "company": offer["company"],
             "current": a, "candidate": b, "diff": abs(a - b)}
        )  # fmt: skip
    result.compared = len(diffs)
    if diffs:
        result.mean_abs_diff = round(sum(d["diff"] for d in diffs) / len(diffs), 1)
        result.within_10 = sum(d["diff"] <= 10 for d in diffs)
        result.same_tier = sum(tier(d["current"]) == tier(d["candidate"]) for d in diffs)
        result.largest = sorted(diffs, key=lambda d: (-d["diff"], d["key"]))[:8]
    return result


def _usd(value: float) -> str:
    return f"{value:.4f} $".replace(".", ",")


def render_report(r: Evaluation, today: date | None = None) -> str:
    today = today or date.today()
    cur, cand = r.current, r.candidate
    ratio = "—"
    if cur.cost_usd and cand.cost_usd:
        if cand.cost_usd < cur.cost_usd:
            ratio = f"{cur.cost_usd / cand.cost_usd:.1f} fois moins cher".replace(".", ",")
        elif cand.cost_usd > cur.cost_usd:
            ratio = f"{cand.cost_usd / cur.cost_usd:.1f} fois plus cher".replace(".", ",")
        else:
            ratio = "même coût"
    lines = [
        f"# Évaluation de `{cand.model}` contre `{cur.model}` ({today:%d/%m/%Y})",
        "",
        f"**Verdict : {r.verdict}.**",
        "",
        f"Même échantillon figé ({r.offers} annonces publiques, `scraper/eval/model_sample.json`), "
        "même prompt (celui des comptes publics, profil fictif fixe), les deux modèles appelés "
        "le même jour.",
        "",
        "| | Modèle en service | Candidat |",
        "|---|---|---|",
        f"| Modèle | `{cur.model}` | `{cand.model}` |",
        f"| Annonces notées | {len(cur.scores)} / {r.offers} | {len(cand.scores)} / {r.offers} |",
        f"| Appels | {cur.calls} | {cand.calls} |",
        f"| Tokens entrée / sortie | {cur.input_tokens} / {cur.output_tokens} "
        f"| {cand.input_tokens} / {cand.output_tokens} |",
        f"| Coût de l'échantillon | {_usd(cur.cost_usd)} | {_usd(cand.cost_usd)} ({ratio}) |",
        "",
        "## Accord entre les deux modèles",
        f"- Annonces comparées : {r.compared} / {r.offers}",
        f"- Écart moyen de note : {str(r.mean_abs_diff).replace('.', ',')} point(s) sur 100",
        f"- Notes à 10 points près : {r.within_10} / {r.compared}",
        f"- Même palier (≥ 70, 40-69, < 40) : {r.same_tier} / {r.compared} "
        f"({r.tier_agreement:.0%})",
        "",
    ]
    if r.largest:
        lines += [
            "## Plus grands écarts",
            "| Annonce | En service | Candidat | Écart |",
            "|---|---|---|---|",
        ]
        lines += [
            f"| {d['title']} — {d['company']} | {d['current']} | {d['candidate']} | {d['diff']} |"
            for d in r.largest
        ]
        lines.append("")
    for side in (cur, cand):
        if side.errors:
            lines += [f"Erreurs de `{side.model}` : " + " · ".join(side.errors), ""]
    lines += [
        "## Ce que cette évaluation ne dit pas",
        "- Elle mesure l'ACCORD avec le modèle en service, pas la justesse : aucune note de "
        "référence humaine. Un écart peut être un progrès — lire le tableau ci-dessus.",
        f"- {r.offers} annonces, un seul profil : un ordre de grandeur, pas une preuve.",
        "- Elle ne couvre que la notation — ni les échéances, ni les exigences, ni les dossiers.",
        "",
        "## Si la PR est fusionnée",
        "- Rien n'est renoté : les notes de l'ancien modèle restent valables (il rejoint "
        "`NOTES_KEPT_FROM`). Seules les nouvelles offres, un profil modifié ou un barème "
        "changé déclenchent une notation, par le nouveau modèle. Pour tout renoter : "
        "relancer la veille avec l'option « renote », ou `KAIRO_RENOTE_ON_MODEL_CHANGE=1`.",
        "- `KAIRO_LLM_MODEL`, s'il est posé (Railway, `.env`), prime sur ce défaut : le retirer "
        "ou le mettre à jour.",
        "- Recalculer les coûts par compte dans `docs/PRICING-DECISIONS.md`.",
        "",
    ]
    return "\n".join(lines)


_DEFAULT_LINE = re.compile(r'^DEFAULT_MODEL = "([^"\n]*)"$', re.MULTILINE)
_KEPT_BLOCK = re.compile(
    r"^NOTES_KEPT_FROM: tuple\[str, \.\.\.\] = \((.*?)\)$", re.MULTILINE | re.DOTALL
)


def set_default_model(path: Path, model: str, *, keep_notes: bool = True) -> None:
    """La bascule, en deux lignes de la table : `DEFAULT_MODEL` devient `model`, et l'ancien
    défaut rejoint `NOTES_KEPT_FROM` — ses notes restent valables, rien n'est renoté.
    `keep_notes=False` (option explicite) vide cette liste : toutes les notes seront refaites."""
    if not _MODEL_ID.match(model):
        raise ValueError(f"identifiant de modèle invalide : {model!r}")
    text = path.read_text(encoding="utf-8")
    defaults, kept_blocks = _DEFAULT_LINE.findall(text), _KEPT_BLOCK.findall(text)
    if len(defaults) != 1 or len(kept_blocks) != 1:
        raise ValueError(f"{path} : DEFAULT_MODEL ou NOTES_KEPT_FROM introuvable ou en double")
    kept: list[str] = []
    if keep_notes:
        already = re.findall(r'"([^"\n]+)"', kept_blocks[0])
        kept = [m for m in dict.fromkeys([defaults[0], *already]) if m != model]
    block = "(\n" + "".join(f'    "{m}",\n' for m in kept) + ")" if kept else "()"
    text = _DEFAULT_LINE.sub(f'DEFAULT_MODEL = "{model}"', text)
    text = _KEPT_BLOCK.sub(lambda _m: f"NOTES_KEPT_FROM: tuple[str, ...] = {block}", text)
    path.write_text(text, encoding="utf-8")


# --------------------------------------------------------------------------- #
# Commandes
# --------------------------------------------------------------------------- #
def _output(**values: str) -> None:
    """Valeurs pour les étapes suivantes du workflow (`$GITHUB_OUTPUT`), et à l'écran."""
    target = os.environ.get("GITHUB_OUTPUT")
    for key, value in values.items():
        print(f"{key}={value}")
        if target:
            with open(target, "a", encoding="utf-8") as fh:
                fh.write(f"{key}={value}\n")


def cmd_check() -> None:
    import anthropic

    decision = decide(models.DEFAULT_MODEL, list_models(anthropic.Anthropic()))
    if decision.candidate and not _MODEL_ID.match(decision.candidate):
        # L'identifiant part dans un nom de branche et un titre : rien d'autre qu'un id.
        raise SystemExit(f"identifiant de modèle inattendu : {decision.candidate!r}")
    print(f"Modèle par défaut : {decision.current} — {decision.reason}.")
    _output(
        action=decision.action,
        candidate=decision.candidate or "",
        current=decision.current,
        title=(
            decision.issue_title
            if decision.action == "issue"
            else decision.pr_title
            if decision.action == "evaluate"
            else ""
        ),
    )


def cmd_evaluate(candidate: str, *, keep_notes: bool = True) -> None:
    models.spec_for(candidate)  # prix connu, sinon refus avant tout appel
    current = models.DEFAULT_MODEL
    result = evaluate(load_sample(), llm.SDKClient(current), llm.SDKClient(candidate))
    text = render_report(result)
    if result.compared < result.offers:
        # Candidat en panne ou réponses incomplètes : rien à proposer. Le run finit rouge,
        # le rapport reste dans son journal, DEFAULT_MODEL ne bouge pas, aucune PR.
        print(text)
        raise SystemExit(1)
    REPORT_DIR.mkdir(parents=True, exist_ok=True)
    report = REPORT_DIR / f"{candidate}.md"
    report.write_text(text, encoding="utf-8")
    set_default_model(MODELS_PATH, candidate, keep_notes=keep_notes)
    print(f"Rapport : docs/model-evals/{report.name} — {result.verdict}.")
    _output(verdict=result.verdict)


def main() -> None:
    ap = argparse.ArgumentParser(description="Veille des modèles Claude.")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("check", help="un modèle plus récent existe-t-il dans la ligne ?")
    ev = sub.add_parser("evaluate", help="évaluation courte + rapport + DEFAULT_MODEL")
    ev.add_argument("--candidate", required=True)
    ev.add_argument(
        "--renote",
        action="store_true",
        help="la PR périme les notes de l'ancien modèle (défaut : elles restent valables)",
    )
    args = ap.parse_args()
    if not os.environ.get("ANTHROPIC_API_KEY"):
        print("ANTHROPIC_API_KEY absente : veille impossible.", file=sys.stderr)
        raise SystemExit(2)
    if args.cmd == "check":
        cmd_check()
    else:
        cmd_evaluate(args.candidate, keep_notes=not args.renote)


if __name__ == "__main__":
    main()
