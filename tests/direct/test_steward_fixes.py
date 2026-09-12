"""
The paths the steward asked to be corrected.

Each of these was a real hole: a dispute that could be filed twice from two
wallets, a credit destroyed by a payout that never arrived, and a compare
GitHub had already cut short being read as if it were complete.
"""

import json

import pytest

from conftest import (
    BOND,
    CONTRACT,
    GEN,
    POLICY,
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
COMPARE_ANY = r".*api\.github\.com/repos/acme/widget/compare/.*"


def file_as(vm, contract, who, args=VALID, value=STAKE):
    vm.sender = who
    vm.deal(who, 100 * GEN)
    vm.value = value
    try:
        return contract.file_claim(*args)
    finally:
        vm.value = 0


# ------------------------------------------ one dispute, across all wallets


def test_the_same_dispute_cannot_be_filed_from_a_second_wallet(
    bond, direct_vm, direct_bob, direct_charlie
):
    """
    The fingerprint deliberately excludes the claimant.

    Keying it per wallet meant the identical package and commit pair could
    be filed again from another address and adjudicated twice on the very
    same evidence.
    """
    mock_refs(direct_vm)
    first = file_as(direct_vm, bond, direct_bob)
    assert first["accepted"] is True

    second = file_as(direct_vm, bond, direct_charlie)
    assert second["accepted"] is False
    assert "duplicate" in second["reason"]
    assert str(first["claim_id"]) in second["reason"]
    assert int(second["refund_credited_atto"]) == STAKE


def test_the_second_wallet_gets_its_stake_credited(
    bond, direct_vm, direct_bob, direct_charlie
):
    mock_refs(direct_vm)
    file_as(direct_vm, bond, direct_bob)
    file_as(direct_vm, bond, direct_charlie)
    assert int(bond.get_credits(addr_hex(direct_charlie))) == STAKE


def test_a_different_commit_pair_is_not_a_duplicate(bond, direct_vm, direct_bob):
    """Uniqueness is per dispute, not per package."""
    mock_refs(direct_vm)
    first = file_as(direct_vm, bond, direct_bob)

    direct_vm.mock_web(
        r".*api\.github\.com/repos/acme/widget/commits/v2.0.0$",
        {"status": 200, "body": json.dumps({"sha": sha("c")})},
    )
    second = file_as(
        direct_vm, bond, direct_bob, ("npm:widget", "v1.0.0", "v2.0.0", VALID[3])
    )
    assert second["accepted"] is True
    assert second["claim_id"] != first["claim_id"]


# ------------------------------------------------- restoring a lost payout


def surplus(contract):
    return int(contract.get_solvency()["surplus_atto"])


def test_restore_is_refused_when_nothing_is_unowed(bond, direct_vm, direct_owner):
    """
    The invariant is the proof.

    If the payout actually succeeded there is no surplus, so there is
    nothing to restore and the call must refuse rather than mint.
    """
    direct_vm.sender = direct_owner
    with direct_vm.expect_revert("available to restore"):
        bond.restore_failed_payout(addr_hex(direct_owner), str(STAKE))


def test_restore_is_owner_only(bond, direct_vm, direct_bob):
    direct_vm.sender = direct_bob
    with direct_vm.expect_revert("owner only"):
        bond.restore_failed_payout(addr_hex(direct_bob), "1")


def test_restore_rejects_a_non_address(bond, direct_vm, direct_owner):
    direct_vm.sender = direct_owner
    with direct_vm.expect_revert("not an address"):
        bond.restore_failed_payout("nonsense", "1")


def test_restore_rejects_a_non_positive_amount(bond, direct_vm, direct_owner):
    direct_vm.sender = direct_owner
    with direct_vm.expect_revert("must be positive"):
        bond.restore_failed_payout(addr_hex(direct_owner), "0")


def test_solvency_reports_the_surplus(bond):
    """Surplus is what a restore is allowed to draw on, so it is published."""
    s = bond.get_solvency()
    assert "surplus_atto" in s
    assert "restored_to_date_atto" in s
    assert int(s["restored_to_date_atto"]) == 0


# ---------------------------------------------- incomplete compare results


def mock_capped_compare(vm, file_count=300, total_commits=900, returned_commits=2):
    """
    A compare the API itself cut short.

    GitHub caps files at 300 a page and commits at 250, and says so nowhere
    in the body, so a capped response is shaped exactly like a complete one.
    """
    payload = {
        "status": "ahead",
        "total_commits": total_commits,
        "files": [
            {
                "filename": f"src/mod_{i:04d}.py",
                "status": "modified",
                "additions": 1,
                "deletions": 1,
                "patch": "@@ -1 +1 @@\n-a\n+b",
            }
            for i in range(file_count)
        ],
        "commits": [{"commit": {"message": f"change {i}"}} for i in range(returned_commits)],
    }
    vm.mock_web(COMPARE_ANY, {"status": 200, "body": json.dumps(payload)})


def test_a_capped_file_list_is_flagged_incomplete(bond, direct_vm, direct_bob):
    mock_refs(direct_vm)
    cid = file_as(direct_vm, bond, direct_bob)["claim_id"]

    mock_capped_compare(direct_vm)
    mock_verdict(direct_vm, breach=False, tier="none", change="none found")
    bond.adjudicate(cid)

    claim = bond.get_claim(cid)
    assert claim["evidence_complete"] is False, (
        "a compare the API truncated must not be recorded as complete"
    )


def test_capped_commits_alone_flag_incompleteness(bond, direct_vm, direct_bob):
    """total_commits above the returned count means commits were cut."""
    mock_refs(direct_vm)
    cid = file_as(direct_vm, bond, direct_bob)["claim_id"]

    mock_capped_compare(direct_vm, file_count=3, total_commits=900, returned_commits=2)
    mock_verdict(direct_vm, breach=False, tier="none", change="none found")
    bond.adjudicate(cid)

    assert bond.get_claim(cid)["evidence_complete"] is False


def test_a_whole_compare_is_recorded_complete(bond, direct_vm, direct_bob):
    mock_refs(direct_vm)
    cid = file_as(direct_vm, bond, direct_bob)["claim_id"]

    mock_compare(direct_vm)  # small, and total_commits matches what it returns
    mock_verdict(direct_vm, breach=True, tier="major")
    bond.adjudicate(cid)

    assert bond.get_claim(cid)["evidence_complete"] is True


def test_an_incomplete_compare_still_settles(bond, direct_vm, direct_bob):
    """
    Incompleteness is reported, not fatal.

    A change that IS visible remains evidence whatever was cut, so the
    verdict still runs; what changes is that the claim records the gap.
    """
    mock_refs(direct_vm)
    cid = file_as(direct_vm, bond, direct_bob)["claim_id"]

    mock_capped_compare(direct_vm)
    mock_verdict(direct_vm, breach=True, tier="major", change="src/mod_0001.py changed")
    bond.adjudicate(cid)

    claim = bond.get_claim(cid)
    assert claim["status"] == "UPHELD"
    assert claim["evidence_complete"] is False


# ------------------------------------------- the UI offers what the contract takes


def test_the_frontend_ecosystem_list_matches_the_contract():
    """
    The select used to offer go, maven and nuget, which register_package
    refuses, and to omit github, which it accepts. Picking one of those meant
    sending a bond to be told "unsupported ecosystem".

    Both lists are literals in different languages, so nothing but a test
    keeps them in step.
    """
    import re
    from pathlib import Path

    contract = Path("contracts/semver_bond.py").read_text(encoding="utf-8")
    match = re.search(r"^ECOSYSTEMS = \(([^)]*)\)", contract, re.M)
    assert match, "ECOSYSTEMS not found in the contract"
    from_contract = set(re.findall(r'"([^"]+)"', match.group(1)))

    frontend = Path("src/lib/contract.js").read_text(encoding="utf-8")
    match = re.search(r"export const ECOSYSTEMS = \[([^\]]*)\]", frontend)
    assert match, "ECOSYSTEMS not found in the frontend"
    from_frontend = set(re.findall(r'"([^"]+)"', match.group(1)))

    assert from_frontend == from_contract, (
        f"the form offers {from_frontend - from_contract} which the contract "
        f"refuses, and omits {from_contract - from_frontend} which it accepts"
    )
