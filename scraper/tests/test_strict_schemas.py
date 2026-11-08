import json

from agenda_extract import SCHEMA as AGENDA_SCHEMA
from apply_policy import SCHEMA as APPLY_POLICY_SCHEMA
from capture_extract import SCHEMA as CAPTURE_SCHEMA
from deadlines_llm import DEADLINE_SCHEMA
from mail.read import FOUND_SCHEMA
from mail.read import SCHEMA as MAIL_SCHEMA
from requirements import REQUIREMENTS_SCHEMA
from scoring.backends import MAX_STRICT_SCHEMA_BYTES, SDKBackend, strict_schema_supported
from scoring.llm import SCORE_SCHEMA

STRICT_SCHEMAS = {
    "score": SCORE_SCHEMA,
    "deadlines": DEADLINE_SCHEMA,
    "capture": CAPTURE_SCHEMA,
    "agenda": AGENDA_SCHEMA,
    "apply_policy_read": APPLY_POLICY_SCHEMA,
    "mail": MAIL_SCHEMA,
    "mail_found": FOUND_SCHEMA,
}


def test_every_strict_worker_schema_stays_below_haiku_guard() -> None:
    for kind, schema in STRICT_SCHEMAS.items():
        size = len(json.dumps(schema, ensure_ascii=False, separators=(",", ":")).encode())
        assert strict_schema_supported(schema), f"{kind}: {size} > {MAX_STRICT_SCHEMA_BYTES}"


def test_backend_refuses_oversized_grammar_before_network() -> None:
    assert not strict_schema_supported(REQUIREMENTS_SCHEMA)
    backend = SDKBackend("claude-haiku-5-5", client=object())
    import pytest

    with pytest.raises(ValueError, match="schéma strict trop grand"):
        backend.request_params("system", "user", 1000, REQUIREMENTS_SCHEMA)
