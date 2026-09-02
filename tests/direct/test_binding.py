"""
The guarantees a verdict rests on: a claim is judged against the policy and
the commits that existed when it was filed, and identity is proven, not
asserted.
"""

import json

import pytest

from conftest import (
    BOND,
    addr_hex,
    CONTRACT,
    CONTROL_URL,
    GEN,
    POLICY,
    REGISTRY_URL,
    REPO,
    STAKE,
    WEAK_POLICY,
    mock_compare,
    mock_identity,
    mock_policy_grade,
    mock_refs,
    mock_verdict,
)


def file_claim(vm, contract, who):
    mock_refs(vm)
    vm.sender = who
    vm.deal(who, 100 * GEN)
    vm.value = STAKE
    result = contract.file_claim(
        "npm:widget", "v1.0.0", "v1.1.0", "parse() is gone and our build fails"
    )
    vm.value = 0
    assert result["accepted"] is True, result["reason"]
    return result["claim_id"]


# --------------------------------------------------------------- pinning


def test_claim_pins_commit_shas(bond, direct_vm, direct_bob):
    cid = file_claim(direct_vm, bond, direct_bob)
    claim = bond.get_claim(cid)
    assert len(claim["base_sha"]) == 40
    assert len(claim["head_sha"]) == 40


def test_claim_snapshots_the_policy(bond, direct_vm, direct_bob):
    cid = file_claim(direct_vm, bond, direct_bob)
    claim = bond.get_claim(cid)
    assert claim["policy_snapshot"][:40] == POLICY[:40]
    assert int(claim["policy_version_at_filing"]) == 1


def test_rewriting_the_policy_cannot_reach_a_filed_claim(
    bond, direct_vm, direct_alice, direct_bob
):
    cid = file_claim(direct_vm, bond, direct_bob)
    snapshot_before = bond.get_claim(cid)["policy_snapshot"]

    # The maintainer now rewrites the rule to exempt themselves.
    mock_policy_grade(direct_vm, strength=5)
    direct_vm.sender = direct_alice
    bond.update_policy("npm:widget", WEAK_POLICY)

    pkg = bond.get_package("npm:widget")
    assert int(pkg["policy_version"]) == 2, "the package moved on"

    claim = bond.get_claim(cid)
    assert claim["policy_snapshot"] == snapshot_before, "the claim did not"
    assert int(claim["policy_version_at_filing"]) == 1


def test_verified_package_records_its_proof(bond):
    pkg = bond.get_package("npm:widget")
    assert pkg["verified"] is True
    assert pkg["provenance"] == "verified"
    assert ".semverbond" in pkg["control_proof"]


def test_demo_package_is_stamped_unverified(direct_vm, direct_deploy, direct_owner):
    contract = direct_deploy(CONTRACT)
    mock_policy_grade(direct_vm, strength=80)
    direct_vm.sender = direct_owner
    direct_vm.deal(direct_owner, 100 * GEN)
    direct_vm.value = BOND
    result = contract.register_demo_package("pypi", "requests", "psf/requests", POLICY)
    direct_vm.value = 0
    assert result["accepted"] is True, result["reason"]

    pkg = contract.get_package("pypi:requests")
    assert pkg["verified"] is False
    assert pkg["provenance"] == "demo"
    assert "NOT PROVEN" in pkg["control_proof"]


def test_a_settled_claim_cannot_be_adjudicated_twice(bond, direct_vm, direct_bob):
    cid = file_claim(direct_vm, bond, direct_bob)
    mock_compare(direct_vm)
    mock_verdict(direct_vm, breach=True, tier="major")
    bond.adjudicate(cid)

    # adjudicate is not payable, so it still raises: nothing to strand.
    with direct_vm.expect_revert("already settled"):
        bond.adjudicate(cid)


def test_breach_without_a_cited_change_is_not_upheld(bond, direct_vm, direct_bob):
    """A verdict that cannot point at anything concrete must not move value."""
    cid = file_claim(direct_vm, bond, direct_bob)
    mock_compare(direct_vm)
    mock_verdict(direct_vm, breach=True, tier="major", change="none found")

    bond.adjudicate(cid)
    claim = bond.get_claim(cid)
    assert claim["status"] == "REJECTED"
    assert int(claim["payout_atto"]) == 0
