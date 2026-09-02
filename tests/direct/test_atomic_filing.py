"""
Regression tests for atomic filing.

A reverted GenVM transaction does NOT return the value attached to it: the
rollback undoes storage while the native value stays with the contract. So a
`raise` inside a payable method confiscates the caller's stake and leaves the
contract holding value it owes to nobody.

Every test here drives one rejection path and asserts the same three things:
the call was refused, the full amount came back, and the contract's books are
exactly what they were before.
"""

import json

import pytest

from conftest import (
    BOND,
    CONTRACT,
    CONTROL_URL,
    GEN,
    POLICY,
    REGISTRY_URL,
    REPO,
    STAKE,
    addr_hex,
    mock_compare,
    mock_identity,
    mock_policy_grade,
    mock_refs,
    mock_verdict,
    sha,
)

VALID = ("npm:widget", "v1.0.0", "v1.1.0", "parse() is gone and our build fails")

COMMITS_ANY = r".*api\.github\.com/repos/acme/widget/commits/.*"
COMPARE_ANY = r".*api\.github\.com/repos/acme/widget/compare/.*"


def books(contract):
    """Everything the contract believes it owes, plus what it has recorded."""
    s = contract.get_solvency()
    stats = contract.get_stats()
    return {
        "owed": int(s["owed_atto"]),
        "locked": int(s["locked_in_bonds_atto"]),
        "credited": int(s["owed_to_claimants_atto"]),
        "claims": int(stats["claims"]),
        "packages": int(stats["packages"]),
    }


def attempt(vm, contract, who, args, value=STAKE):
    vm.sender = who
    vm.deal(who, 100 * GEN)
    vm.value = value
    try:
        return contract.file_claim(*args)
    finally:
        vm.value = 0


def assert_refused(result, before, after, expect_reason, amount=STAKE):
    assert result["accepted"] is False, "the call must not be accepted"
    assert expect_reason in result["reason"], result["reason"]
    assert int(result["refunded_atto"]) == amount, "the whole amount goes back"
    assert after == before, "the books moved on a rejected call"


# ------------------------------------------------------- claim rejections


def test_invalid_package_id_refunds_and_writes_nothing(bond, direct_vm, direct_bob):
    before = books(bond)
    r = attempt(direct_vm, bond, direct_bob, ("npm:nope",) + VALID[1:])
    assert_refused(r, before, books(bond), "unknown package")


def test_self_claim_refunds(bond, direct_vm, direct_alice):
    """alice is the maintainer, so she cannot claim against her own package."""
    mock_refs(direct_vm)
    before = books(bond)
    r = attempt(direct_vm, bond, direct_alice, VALID)
    assert_refused(r, before, books(bond), "cannot claim on self")


def test_identical_refs_refund(bond, direct_vm, direct_bob):
    before = books(bond)
    r = attempt(
        direct_vm, bond, direct_bob, ("npm:widget", "v1.0.0", "v1.0.0", VALID[3])
    )
    assert_refused(r, before, books(bond), "refs must differ")


def test_empty_ref_refunds(bond, direct_vm, direct_bob):
    before = books(bond)
    r = attempt(direct_vm, bond, direct_bob, ("npm:widget", "", "v1.1.0", VALID[3]))
    assert_refused(r, before, books(bond), "both refs are required")


def test_refs_resolving_to_one_commit_refund(bond, direct_vm, direct_bob):
    """Two names, one commit: only discoverable after the network lookup."""
    direct_vm.mock_web(COMMITS_ANY, {"status": 200, "body": json.dumps({"sha": sha("a")})})
    before = books(bond)
    r = attempt(
        direct_vm, bond, direct_bob, ("npm:widget", "v1.0.0", "v1.0.0-alias", VALID[3])
    )
    assert_refused(r, before, books(bond), "same commit")


def test_insufficient_stake_refunds_that_stake(bond, direct_vm, direct_bob):
    dust = 1
    before = books(bond)
    r = attempt(direct_vm, bond, direct_bob, VALID, value=dust)
    assert_refused(r, before, books(bond), "stake below minimum", amount=dust)


def test_short_breakage_refunds(bond, direct_vm, direct_bob):
    before = books(bond)
    r = attempt(direct_vm, bond, direct_bob, ("npm:widget", "v1.0.0", "v1.1.0", "broke"))
    assert_refused(r, before, books(bond), "describe what actually broke")


def test_duplicate_claim_refunds_and_names_the_original(bond, direct_vm, direct_bob):
    mock_refs(direct_vm)
    first = attempt(direct_vm, bond, direct_bob, VALID)
    assert first["accepted"] is True

    before = books(bond)
    second = attempt(direct_vm, bond, direct_bob, VALID)
    assert_refused(second, before, books(bond), "duplicate")
    assert str(first["claim_id"]) in second["reason"]


def test_a_ref_lookup_failure_refunds(bond, direct_vm, direct_bob):
    """GitHub being down must not cost the claimant their stake."""
    direct_vm.mock_web(COMMITS_ANY, {"status": 503, "body": "upstream is unwell"})
    before = books(bond)
    r = attempt(direct_vm, bond, direct_bob, VALID)
    assert_refused(r, before, books(bond), "ref lookup failed")


# ------------------------------------------------ registration rejections


def register(vm, contract, who, value=BOND, ecosystem="npm", name="widget"):
    vm.sender = who
    vm.deal(who, 100 * GEN)
    vm.value = value
    try:
        return contract.register_package(ecosystem, name, REPO, POLICY)
    finally:
        vm.value = 0


def test_duplicate_registration_refunds_the_bond(bond, direct_vm, direct_alice):
    before = books(bond)
    r = register(direct_vm, bond, direct_alice)
    assert r["accepted"] is False
    assert "already registered" in r["reason"]
    assert int(r["refunded_atto"]) == BOND
    assert books(bond) == before


def test_failed_control_proof_refunds_the_bond(direct_vm, direct_deploy, direct_alice):
    contract = direct_deploy(CONTRACT)
    mock_policy_grade(direct_vm, strength=80)
    direct_vm.mock_web(CONTROL_URL, {"status": 404, "body": "Not Found"})

    before = books(contract)
    r = register(direct_vm, contract, direct_alice)
    assert r["accepted"] is False
    assert "verification failed" in r["reason"]
    assert int(r["refunded_atto"]) == BOND
    assert books(contract) == before, "a failed registration bonds nothing"


def test_registry_mismatch_refunds_the_bond(direct_vm, direct_deploy, direct_alice):
    contract = direct_deploy(CONTRACT)
    mock_policy_grade(direct_vm, strength=80)
    direct_vm.mock_web(
        CONTROL_URL, {"status": 200, "body": "maintainer = " + addr_hex(direct_alice)}
    )
    direct_vm.mock_web(
        REGISTRY_URL,
        {
            "status": 200,
            "body": json.dumps({"repository": {"url": "https://github.com/someone/else"}}),
        },
    )

    before = books(contract)
    r = register(direct_vm, contract, direct_alice)
    assert r["accepted"] is False
    assert int(r["refunded_atto"]) == BOND
    assert books(contract) == before


def test_bond_below_minimum_refunds(direct_vm, direct_deploy, direct_alice):
    contract = direct_deploy(CONTRACT)
    mock_identity(direct_vm, direct_alice)
    mock_policy_grade(direct_vm, strength=80)

    before = books(contract)
    r = register(direct_vm, contract, direct_alice, value=1)
    assert r["accepted"] is False
    assert "bond below minimum" in r["reason"]
    assert int(r["refunded_atto"]) == 1
    assert books(contract) == before


def test_demo_registration_by_non_owner_refunds(direct_vm, direct_deploy, direct_bob):
    contract = direct_deploy(CONTRACT)
    direct_vm.sender = direct_bob
    direct_vm.deal(direct_bob, 100 * GEN)
    direct_vm.value = BOND
    try:
        r = contract.register_demo_package("pypi", "requests", "psf/requests", POLICY)
    finally:
        direct_vm.value = 0

    assert r["accepted"] is False
    assert "owner only" in r["reason"]
    assert int(r["refunded_atto"]) == BOND


def test_top_up_by_a_stranger_refunds(bond, direct_vm, direct_bob):
    before = books(bond)
    direct_vm.sender = direct_bob
    direct_vm.deal(direct_bob, 100 * GEN)
    direct_vm.value = BOND
    try:
        r = bond.top_up_bond("npm:widget")
    finally:
        direct_vm.value = 0

    assert r["accepted"] is False
    assert "maintainer" in r["reason"]
    assert int(r["refunded_atto"]) == BOND
    assert books(bond) == before


# ------------------------------------------------------ adjudication paths


def test_a_failed_adjudication_leaves_the_claim_open(bond, direct_vm, direct_bob):
    """
    An evidence failure must not consume the claim.

    adjudicate is not payable, so a revert strands nothing, but it still has
    to leave the claim re-runnable rather than half-settled.
    """
    mock_refs(direct_vm)
    cid = attempt(direct_vm, bond, direct_bob, VALID)["claim_id"]

    before = books(bond)
    direct_vm.mock_web(COMPARE_ANY, {"status": 503, "body": "upstream is unwell"})
    with direct_vm.expect_revert():
        bond.adjudicate(cid)

    assert bond.get_claim(cid)["status"] == "OPEN"
    assert books(bond) == before


def test_claim_to_withdrawal_conserves_value(bond, direct_vm, direct_bob):
    """The full happy path: file, uphold, withdraw, books balance throughout."""
    mock_refs(direct_vm)
    cid = attempt(direct_vm, bond, direct_bob, VALID)["claim_id"]
    after_filing = books(bond)
    assert after_filing["owed"] == BOND + STAKE

    mock_compare(direct_vm)
    mock_verdict(direct_vm, breach=True, tier="major")
    bond.adjudicate(cid)

    settled = books(bond)
    assert settled["owed"] == after_filing["owed"], "settlement never mints"
    payout = BOND * 2000 // 10000
    assert settled["credited"] == payout + STAKE

    direct_vm.sender = direct_bob
    paid = int(bond.withdraw())
    assert paid == payout + STAKE

    final = books(bond)
    assert final["credited"] == 0
    assert final["owed"] == settled["owed"] - paid
