"""
Evidence selection decides what the judge is even allowed to see, so it is
tested directly rather than through consensus.

The helpers are pure, so they are pulled out of the contract source and
exercised as plain functions: importing the module would need the GenVM
runtime, and these have no need of it.
"""

import re
from pathlib import Path

import pytest

SOURCE = Path("contracts/semver_bond.py").read_text(encoding="utf-8")


def _load(*names):
    """Exec the helpers plus the module constants they close over."""
    ns = {}
    for const in (
        "_ENTRY_MARKERS",
        "_SOURCE_SUFFIXES",
        "_MANIFESTS",
        "_TEST_MARKERS",
        "_NOISE_PREFIXES",
        "_NOISE_SUFFIXES",
    ):
        match = re.search(rf"^{const} = \(.*?^\)$", SOURCE, re.S | re.M)
        assert match, f"{const} not found in contract source"
        exec(match.group(0), ns)

    for name in names:
        match = re.search(rf"^def {name}\(.*?(?=^def |\Z)", SOURCE, re.S | re.M)
        assert match, f"{name} not found in contract source"
        exec(match.group(0), ns)
    return ns


HELPERS = _load("_hints", "_clip", "_select_patch", "_relevance")
hints = HELPERS["_hints"]
select_patch = HELPERS["_select_patch"]
relevance = HELPERS["_relevance"]


# ------------------------------------------------------------------ hints


def test_hints_keep_code_shaped_tokens():
    found = hints("Our subclass overrides cert_verify and HTTPAdapter broke")
    assert "cert_verify" in found
    assert "httpadapter" in found


def test_hints_drop_prose():
    """
    Prose is dropped whenever the claim named anything code-shaped. Those
    words match nearly every hunk and would drown the real signal.
    """
    found = hints(
        "After upgrading, every request fails because cert_verify broke"
    )
    assert "cert_verify" in found
    for noise in ("after", "upgrading", "every", "because", "request", "fails"):
        assert noise not in found


def test_hints_are_sorted_and_bounded():
    text = " ".join(f"thing_{i}" for i in range(60))
    found = hints(text)
    assert list(found) == sorted(found), "validators must agree on order"
    assert len(found) <= 24


def test_hints_fall_back_when_nothing_looks_like_code():
    found = hints("the distribution format changed and builds started failing")
    assert found, "a claim with no identifiers still needs something to match on"


# --------------------------------------------------------------- ranking


def test_named_file_outranks_every_heuristic():
    named = relevance("src/deep/nested/cert_verify.py", ("cert_verify",))
    entry = relevance("src/index.js", ())
    assert named < entry


def test_source_outranks_noise():
    assert relevance("src/index.js", ()) < relevance("docs/guide.md", ())
    assert relevance("src/thing.py", ()) < relevance(".github/workflows/ci.yml", ())


def test_tests_rank_below_source():
    assert relevance("src/thing.py", ()) < relevance("tests/test_thing.py", ())


# -------------------------------------------------------- patch selection


HUNKS = (
    "@@ -1,4 +1,4 @@\n context one\n-old\n+new\n"
    + "x" * 900
    + "\n@@ -50,4 +50,4 @@ def cert_verify(self, conn, url, verify, cert):\n-        removed\n+        added\n"
)


def test_short_patch_is_returned_whole():
    assert select_patch("@@ -1 +1 @@\n-a\n+b", ("a",), 900) == "@@ -1 +1 @@\n-a\n+b"


def test_named_hunk_survives_when_a_head_clip_would_lose_it():
    clipped = HUNKS[:900]
    assert "cert_verify" not in clipped, "precondition: head clip loses it"

    selected = select_patch(HUNKS, ("cert_verify",), 900)
    assert "cert_verify" in selected


def test_selection_stays_within_budget():
    selected = select_patch(HUNKS, ("cert_verify",), 900)
    assert len(selected) <= 900 + 80  # allow the omission footer


def test_selection_reports_what_it_dropped():
    selected = select_patch(HUNKS, ("cert_verify",), 900)
    assert "omitted" in selected


def test_selection_is_deterministic():
    """Same inputs, same bytes: strict_eq depends on it."""
    a = select_patch(HUNKS, ("cert_verify",), 900)
    b = select_patch(HUNKS, ("cert_verify",), 900)
    assert a == b


def test_hunks_come_back_in_file_order():
    selected = select_patch(HUNKS, ("cert_verify",), 4000)
    assert selected.index("context one") < selected.index("cert_verify")
