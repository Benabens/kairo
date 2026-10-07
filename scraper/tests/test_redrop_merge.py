"""`db._merge` : qu'est-ce qui survit quand une offre déjà en base est re-DROPpée ?"""

from __future__ import annotations

from db import _merge

_LLM = {
    "score": 65,
    "score_reason": "Poste SWE pertinent mais séniorité imprécise.",
    "score_version": "global-v2-llm-abc",
    "kind": "job",
    "space": "job",
    "rule_action": "keep",
}
_HEURISTIC = {
    **_LLM,
    "score": 83,
    "score_reason": "[heuristique] coeur ML/SWE; firme prioritaire (Anthropic)",
    "score_version": "global-v2-mock-abc",
}
_DROPPED = {
    "score": 0,
    "score_reason": "[écarté par règles] séniorité explicite (senior)",
    "score_version": "",
    "kind": "job",
    "space": "job",
    "rule_action": "drop",
    "rule_flags": "séniorité:inaccessible",
}


def test_redrop_keeps_a_real_llm_score() -> None:
    merged = _merge(_LLM, dict(_DROPPED))
    assert merged["score"] == 65
    assert merged["score_reason"] == _LLM["score_reason"]
    assert merged["rule_action"] == "drop"  # le verdict des règles est tracé


def test_redrop_does_not_keep_a_heuristic_fallback_score() -> None:
    merged = _merge(_HEURISTIC, dict(_DROPPED))
    assert merged["score"] == 0
    assert merged["score_reason"].startswith("[écarté par règles]")
    assert merged["rule_action"] == "drop"


def test_run_without_llm_keeps_previous_score_even_heuristic() -> None:
    no_llm = {**_DROPPED, "score": None, "score_reason": None, "rule_action": "keep"}
    assert _merge(_HEURISTIC, dict(no_llm))["score"] == 83
    assert _merge(_LLM, dict(no_llm))["score"] == 65


def test_a_closed_source_text_does_not_follow_an_offer_that_opens() -> None:
    """LinkedIn → page carrière sans description : le texte repris de LinkedIn ne reste pas."""
    prev = {
        "source": "linkedin",
        "description": "texte repris de LinkedIn",
        "deadline": "2027-01-01",
    }
    merged = _merge(prev, {"source": "ats:greenhouse:acme", "description": None, "deadline": None})
    assert merged["description"] is None
    assert merged["deadline"] == "2027-01-01"


def test_a_known_text_is_kept_when_the_source_stays_on_the_same_side() -> None:
    for before, after in [
        ("ats:lever:acme", "ats:lever:acme"),
        ("linkedin", "indeed"),
        ("ats:x", "linkedin"),
    ]:
        merged = _merge(
            {"source": before, "description": "connu"}, {"source": after, "description": None}
        )
        assert merged["description"] == "connu"
