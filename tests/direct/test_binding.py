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
    cid = contract.file_claim("npm:widget", "v1.0.0", "v1.1.0", "parse() is gone and our build fails")
    vm.value = 0
    return cid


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


def test_refs_resolving_to_one_commit_are_refused(bond, direct_vm, direct_bob):
    import json as _json

    from conftest import REPO, sha

    # A tag and an alias for it: two different names, one commit.
    mock_refs(direct_vm)
    direct_vm.mock_web(
        rf".*api\.github\.com/repos/{REPO}/commits/v1.0.0-alias$",
        {"status": 200, "body": _json.dumps({"sha": sha("a")})},
    )
    direct_vm.sender = direct_bob
    direct_vm.deal(direct_bob, 100 * GEN)
    direct_vm.value = STAKE
    with direct_vm.expect_revert("same commit"):
        bond.file_claim("npm:widget", "v1.0.0", "v1.0.0-alias", "parse() is gone and our build fails")
    direct_vm.value = 0


# -------------------------------------------------------------- identity


def test_registration_needs_the_control_file(direct_vm, direct_deploy, direct_alice):
    contract = direct_deploy(CONTRACT)
    mock_policy_grade(direct_vm, strength=80)
    direct_vm.mock_web(CONTROL_URL, {"status": 404, "body": "Not Found"})

    direct_vm.sender = direct_alice
    direct_vm.deal(direct_alice, 100 * GEN)
    direct_vm.value = BOND
    with direct_vm.expect_revert("semverbond"):
        contract.register_package("npm", "widget", REPO, POLICY)
    direct_vm.value = 0


def test_control_file_naming_someone_else_is_refused(
    direct_vm, direct_deploy, direct_alice, direct_bob
):
    contract = direct_deploy(CONTRACT)
    mock_policy_grade(direct_vm, strength=80)
    # The file exists but names bob, while alice is the one registering.
    direct_vm.mock_web(CONTROL_URL, {"status": 200, "body": f"maintainer = {addr_hex(direct_bob)}"})

    direct_vm.sender = direct_alice
    direct_vm.deal(direct_alice, 100 * GEN)
    direct_vm.value = BOND
    with direct_vm.expect_revert("does not name"):
        contract.register_package("npm", "widget", REPO, POLICY)
    direct_vm.value = 0


def test_registry_must_point_back_at_the_repo(direct_vm, direct_deploy, direct_alice):
    contract = direct_deploy(CONTRACT)
    mock_policy_grade(direct_vm, strength=80)
    direct_vm.mock_web(CONTROL_URL, {"status": 200, "body": f"maintainer = {addr_hex(direct_alice)}"})
    # Registry says this package lives somewhere else entirely.
    direct_vm.mock_web(
        REGISTRY_URL,
        {"status": 200, "body": json.dumps({"repository": {"url": "https://github.com/someone/else"}})},
    )

    direct_vm.sender = direct_alice
    direct_vm.deal(direct_alice, 100 * GEN)
    direct_vm.value = BOND
    with direct_vm.expect_revert("does not point at"):
        contract.register_package("npm", "widget", REPO, POLICY)
    direct_vm.value = 0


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
    contract.register_demo_package("pypi", "requests", "psf/requests", POLICY)
    direct_vm.value = 0

    pkg = contract.get_package("pypi:requests")
    assert pkg["verified"] is False
    assert pkg["provenance"] == "demo"
    assert "NOT PROVEN" in pkg["control_proof"]


def test_demo_registration_is_owner_only(direct_vm, direct_deploy, direct_bob):
    contract = direct_deploy(CONTRACT)
    direct_vm.sender = direct_bob
    direct_vm.deal(direct_bob, 100 * GEN)
    direct_vm.value = BOND
    with direct_vm.expect_revert("owner only"):
        contract.register_demo_package("pypi", "requests", "psf/requests", POLICY)
    direct_vm.value = 0


# ----------------------------------------------------------- claim rules


def test_maintainer_cannot_claim_against_themselves(bond, direct_vm, direct_alice):
    mock_refs(direct_vm)
    direct_vm.sender = direct_alice
    direct_vm.value = STAKE
    with direct_vm.expect_revert("cannot claim on self"):
        bond.file_claim("npm:widget", "v1.0.0", "v1.1.0", "parse() is gone and our build fails")
    direct_vm.value = 0


def test_a_settled_claim_cannot_be_adjudicated_twice(bond, direct_vm, direct_bob):
    cid = file_claim(direct_vm, bond, direct_bob)
    mock_compare(direct_vm)
    mock_verdict(direct_vm, breach=True, tier="major")
    bond.adjudicate(cid)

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
