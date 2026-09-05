"""
Settlement is value-backed, so these tests are about conservation: value
only ever changes owner, it is never created.

A note on what direct mode can and cannot show. The direct VM does not
credit the contract's native balance when a payable call carries value, so
`custodied_atto` reads 0 here no matter what was sent. That makes the
custodied-vs-owed comparison meaningless in-process, so these tests assert
the OWED side: that locked + credited is conserved across every operation
and that each atto has exactly one owner. Real custody is checked against
the deployed contract by scripts/verify-solvency.mjs.
"""

import pytest

from conftest import (
    BOND,
    addr_hex,
    GEN,
    STAKE,
    mock_compare,
    mock_refs,
    mock_verdict,
)


def owed(contract):
    """Total obligations, and the two owners it splits across."""
    s = contract.get_solvency()
    total = int(s["owed_atto"])
    locked = int(s["locked_in_bonds_atto"])
    credited = int(s["owed_to_claimants_atto"])
    assert total == locked + credited, "the two owners must account for the whole"
    return total, locked, credited


def file_claim(vm, contract, who, stake=STAKE):
    mock_refs(vm)
    vm.sender = who
    vm.deal(who, 100 * GEN)
    vm.value = stake
    result = contract.file_claim(
        "npm:widget", "v1.0.0", "v1.1.0", "parse() is gone and our build fails"
    )
    vm.value = 0
    assert result["accepted"] is True, result["reason"]
    return result["claim_id"]


def test_bond_is_the_value_sent(bond):
    pkg = bond.get_package("npm:widget")
    assert int(pkg["bond_atto"]) == BOND
    assert pkg["accounting"] == "value-backed"


def test_registration_locks_the_bond(bond):
    total, locked, credited = owed(bond)
    assert total == BOND
    assert locked == BOND
    assert credited == 0


def test_bond_below_minimum_is_refunded(direct_vm, direct_deploy, direct_alice):
    from conftest import CONTRACT, POLICY, REPO, mock_identity, mock_policy_grade

    contract = direct_deploy(CONTRACT)
    mock_identity(direct_vm, direct_alice)
    mock_policy_grade(direct_vm, strength=80)
    direct_vm.sender = direct_alice
    direct_vm.deal(direct_alice, 100 * GEN)
    direct_vm.value = 1  # one atto, far under the floor
    result = contract.register_package("npm", "widget", REPO, POLICY)
    direct_vm.value = 0

    # Payable methods credit a refund rather than reverting: a rollback
    # would keep the value. See test_atomic_filing.py for the full argument.
    assert result["accepted"] is False
    assert "bond below minimum" in result["reason"]
    assert int(result["refund_credited_atto"]) == 1


def test_stake_is_custodied_on_filing(bond, direct_vm, direct_bob):
    file_claim(direct_vm, bond, direct_bob)
    total, locked, credited = owed(bond)
    assert total == BOND + STAKE, "the stake joins what the contract owes"
    assert locked == BOND + STAKE, "and is held, not yet assigned to anyone"
    assert credited == 0


def test_upheld_claim_moves_value_without_minting(bond, direct_vm, direct_bob):
    claim_id = file_claim(direct_vm, bond, direct_bob)
    mock_compare(direct_vm)
    mock_verdict(direct_vm, breach=True, tier="major")

    before_total, _, _ = owed(bond)
    bond.adjudicate(claim_id)

    claim = bond.get_claim(claim_id)
    assert claim["status"] == "UPHELD"

    payout = BOND * 2000 // 10000  # major = 20%
    assert int(claim["payout_atto"]) == payout

    # Claimant is owed payout + their stake back.
    assert int(bond.get_credits(addr_hex(direct_bob))) == payout + STAKE

    total, locked, credited = owed(bond)
    assert total == before_total, "adjudication moves value, it never mints"
    assert credited == payout + STAKE, "the claimant now owns exactly that"
    assert locked == total - credited, "the rest stays in the bond"


def test_rejected_claim_folds_stake_into_bond(bond, direct_vm, direct_bob):
    claim_id = file_claim(direct_vm, bond, direct_bob)
    mock_compare(direct_vm)
    mock_verdict(direct_vm, breach=False, tier="none", change="none found")

    bond.adjudicate(claim_id)

    claim = bond.get_claim(claim_id)
    assert claim["status"] == "REJECTED"
    assert int(claim["payout_atto"]) == 0
    assert int(bond.get_credits(addr_hex(direct_bob))) == 0

    pkg = bond.get_package("npm:widget")
    assert int(pkg["bond_atto"]) == BOND + STAKE, "forfeited stake joins the bond"

    total, locked, credited = owed(bond)
    assert total == BOND + STAKE, "nothing left, nothing appeared"
    assert credited == 0, "the claimant is owed nothing"
    assert locked == BOND + STAKE


def test_withdraw_clears_the_balance_once(bond, direct_vm, direct_bob):
    claim_id = file_claim(direct_vm, bond, direct_bob)
    mock_compare(direct_vm)
    mock_verdict(direct_vm, breach=True, tier="major")
    bond.adjudicate(claim_id)

    direct_vm.sender = direct_bob
    owed_before = int(bond.get_credits(addr_hex(direct_bob)))
    assert owed_before > 0

    paid = int(bond.withdraw())
    assert paid == owed_before
    assert int(bond.get_credits(addr_hex(direct_bob))) == 0

    with direct_vm.expect_revert("nothing to withdraw"):
        bond.withdraw()


def test_withdraw_reduces_what_is_owed(bond, direct_vm, direct_bob):
    claim_id = file_claim(direct_vm, bond, direct_bob)
    mock_compare(direct_vm)
    mock_verdict(direct_vm, breach=True, tier="major")
    bond.adjudicate(claim_id)

    before, _, _ = owed(bond)
    direct_vm.sender = direct_bob
    paid = int(bond.withdraw())
    after, _, credited = owed(bond)

    assert after == before - paid, "withdrawing discharges the obligation"
    assert credited == 0


def test_payout_never_exceeds_the_bond(bond, direct_vm, direct_bob):
    claim_id = file_claim(direct_vm, bond, direct_bob)
    mock_compare(direct_vm)
    mock_verdict(direct_vm, breach=True, tier="severe")  # 50%
    bond.adjudicate(claim_id)

    pkg = bond.get_package("npm:widget")
    claim = bond.get_claim(claim_id)
    assert int(claim["payout_atto"]) <= BOND
    assert int(pkg["bond_atto"]) >= 0
